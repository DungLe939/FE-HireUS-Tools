import {
  isSessionExpiringSoon,
  type AccessTokenOptions,
  type AuthSessionContext,
  type AuthStatus,
  type AuthUser,
  type SessionExpiredContext,
} from "@/lib/auth/auth-session";

// Tập phương thức tối thiểu của Supabase Auth cần cho đọc phiên và làm mới token.
export interface SupabaseSessionLike {
  access_token?: string | null;
  expires_at?: number;
  user?: {
    id?: string | null;
    email?: string | null;
  } | null;
}

export interface SupabaseAuthLike {
  getSession: () => Promise<{
    data: { session: SupabaseSessionLike | null };
    error: unknown;
  }>;
  refreshSession: () => Promise<{
    data: { session: SupabaseSessionLike | null };
    error: unknown;
  }>;
}

export interface AuthCoordinatorSnapshot {
  status: AuthStatus;
  user: AuthUser | null;
  accountEpoch: number;
}

interface CachedAccessToken {
  accessToken: string;
  userId: string;
  accountEpoch: number;
  expiresAt?: number;
}

interface InFlightRefresh {
  id: number;
  accountEpoch: number;
  userId: string;
  promise: Promise<string | null>;
}

// Điều phối token single-flight theo từng phiên và cô lập ranh giới tài khoản cho mọi HTTP adapter.
export class AuthTokenCoordinator {
  private accountEpoch = 0;
  private userId: string | null = null;
  private user: AuthUser | null = null;
  private status: AuthStatus;
  private _hadActiveSession = false;
  private latestToken: CachedAccessToken | null = null;
  private inFlightRefresh: InFlightRefresh | null = null;
  private refreshSequence = 0;

  // Khởi tạo trạng thái đồng bộ khớp với cấu hình Supabase hiện có của trình duyệt.
  constructor(
    authConfigured: boolean,
    private readonly onStateChange?: (snapshot: AuthCoordinatorSnapshot) => void,
  ) {
    this.status = authConfigured ? "checking" : "unconfigured";
  }

  // Cho biết phiên hiện tại đã từng đăng nhập hợp lệ trước khi nhận trạng thái rỗng từ Supabase hay chưa.
  get hadActiveSession(): boolean {
    return this._hadActiveSession;
  }

  // Trả snapshot đồng bộ về epoch, userId và trạng thái phiên để request bắt đầu kiểm tra ranh giới.
  getSessionContext(): AuthSessionContext {
    return {
      accountEpoch: this.accountEpoch,
      userId: this.userId,
      status: this.status,
    };
  }

  // Đồng bộ user và token mới nhất; giữ nguyên tham chiếu user và không emit lại nếu trạng thái hiển thị không đổi
  // để tránh hủy ngang các request đang chạy khi Supabase lặp INITIAL_SESSION / getSession / TOKEN_REFRESHED.
  syncSession(
    sessionUser: AuthUser | null,
    nextStatusWhenEmpty: "unauthenticated" | "expired",
    tokenMeta?: { accessToken?: string | null; expiresAt?: number },
  ): void {
    const previousStatus = this.status;
    const previousEpoch = this.accountEpoch;
    const previousUserId = this.userId;
    const previousEmail = this.user?.email ?? null;
    const nextUserId = sessionUser?.id ?? null;

    if (previousUserId !== nextUserId) {
      this.userId = nextUserId;
      // Tăng epoch khi chuyển tài khoản, đăng xuất hoặc rời phiên đang có để cô lập các request đang chạy.
      if (previousUserId !== null || nextUserId === null) {
        this.accountEpoch += 1;
      }
      // Không bao giờ chia sẻ promise refresh hay token cache giữa hai tài khoản khác nhau.
      this.inFlightRefresh = null;
      this.latestToken = null;
    }

    if (sessionUser) {
      this._hadActiveSession = true;
      // Chỉ tạo object user mới khi id hoặc email thực sự đổi để tránh re-render và abort request không cần thiết.
      if (
        !this.user ||
        this.user.id !== sessionUser.id ||
        this.user.email !== sessionUser.email
      ) {
        this.user = sessionUser;
      }
      this.status = "authenticated";
      if (typeof tokenMeta?.accessToken === "string" && tokenMeta.accessToken) {
        this.latestToken = {
          accessToken: tokenMeta.accessToken,
          userId: sessionUser.id,
          accountEpoch: this.accountEpoch,
          expiresAt: tokenMeta.expiresAt,
        };
      }
    } else {
      this._hadActiveSession = false;
      this.user = null;
      this.status = nextStatusWhenEmpty;
      this.latestToken = null;
      this.inFlightRefresh = null;
    }

    const nextEmail = this.user?.email ?? null;
    if (
      this.status !== previousStatus ||
      this.accountEpoch !== previousEpoch ||
      this.userId !== previousUserId ||
      nextEmail !== previousEmail
    ) {
      this.emitState();
    }
  }

  // Tăng epoch và xóa sạch phiên ngay trước khi gọi signOut bất đồng bộ để bỏ qua mọi refresh cũ đang chờ.
  beginSignOut(): void {
    this._hadActiveSession = false;
    this.userId = null;
    this.user = null;
    this.accountEpoch += 1;
    this.status = "unauthenticated";
    this.latestToken = null;
    this.inFlightRefresh = null;
    this.emitState();
  }

  // Chỉ đánh dấu hết phiên khi ngữ cảnh 401 vẫn khớp đúng tài khoản, epoch và token hiện hành.
  notifySessionExpired(context?: SessionExpiredContext): boolean {
    if (
      context?.expectedAccountEpoch !== undefined &&
      context.expectedAccountEpoch !== this.accountEpoch
    ) {
      return false;
    }
    if (
      context?.expectedUserId !== undefined &&
      context.expectedUserId !== this.userId
    ) {
      return false;
    }
    // Bỏ qua 401 đến muộn của token cũ nếu một request khác cùng phiên vừa refresh thành công token mới.
    if (
      context?.failedAccessToken &&
      this.latestToken &&
      this.latestToken.accountEpoch === this.accountEpoch &&
      this.latestToken.userId === this.userId &&
      this.latestToken.accessToken !== context.failedAccessToken
    ) {
      return false;
    }
    if (context !== undefined && this.status !== "authenticated") {
      return false;
    }
    if (context === undefined && this.status === "expired") {
      return false;
    }

    this._hadActiveSession = false;
    this.userId = null;
    this.user = null;
    this.accountEpoch += 1;
    this.status = "expired";
    this.latestToken = null;
    this.inFlightRefresh = null;
    this.emitState();
    return true;
  }

  // Lấy token hợp lệ với cơ chế single-flight refresh; tuyệt đối không dùng token hoặc refresh của tài khoản khác.
  async getAccessToken(
    authClient: SupabaseAuthLike | null,
    options?: AccessTokenOptions,
  ): Promise<string | null> {
    if (!authClient) {
      return null;
    }

    if (
      options?.expectedAccountEpoch !== undefined &&
      options.expectedAccountEpoch !== this.accountEpoch
    ) {
      return null;
    }
    if (
      options?.expectedUserId !== undefined &&
      options.expectedUserId !== this.userId
    ) {
      return null;
    }

    const startEpoch = options?.expectedAccountEpoch ?? this.accountEpoch;
    const startUserId =
      options?.expectedUserId !== undefined ? options.expectedUserId : this.userId;

    // Nếu request khác trong cùng phiên vừa refresh xong token mới hơn token bị 401, trả ngay token mới.
    if (
      options?.forceRefresh &&
      options?.failedAccessToken &&
      this.latestToken &&
      this.latestToken.accountEpoch === startEpoch &&
      (startUserId === null || this.latestToken.userId === startUserId) &&
      this.latestToken.accessToken !== options.failedAccessToken &&
      !isSessionExpiringSoon(this.latestToken.expiresAt)
    ) {
      return this.latestToken.accessToken;
    }

    // Các request forceRefresh cùng phiên dùng chung một promise refresh đang chạy.
    if (
      options?.forceRefresh &&
      this.inFlightRefresh &&
      this.inFlightRefresh.accountEpoch === startEpoch &&
      (startUserId === null || this.inFlightRefresh.userId === startUserId)
    ) {
      return this.inFlightRefresh.promise;
    }

    let sessionData: { session: SupabaseSessionLike | null };
    let sessionError: unknown;
    try {
      const result = await authClient.getSession();
      sessionData = result.data;
      sessionError = result.error;
    } catch {
      return null;
    }

    // Hủy kết quả nếu tài khoản hoặc epoch đã thay đổi trong lúc chờ đọc session.
    if (
      this.accountEpoch !== startEpoch ||
      (startUserId !== null && this.userId !== startUserId)
    ) {
      return null;
    }
    if (sessionError) {
      return null;
    }

    const session = sessionData?.session ?? null;
    if (!session) {
      if (
        this._hadActiveSession &&
        this.accountEpoch === startEpoch &&
        (startUserId === null || this.userId === startUserId)
      ) {
        this.syncSession(null, "expired");
      }
      return null;
    }

    const sessionUserId =
      typeof session.user?.id === "string" && session.user.id ? session.user.id : null;
    if (
      !sessionUserId ||
      (startUserId !== null && sessionUserId !== startUserId) ||
      (this.userId !== null && sessionUserId !== this.userId)
    ) {
      return null;
    }

    // Kiểm tra lại token cache sau await getSession() phòng trường hợp request song song vừa refresh xong.
    if (
      this.latestToken &&
      this.latestToken.accountEpoch === this.accountEpoch &&
      this.latestToken.userId === sessionUserId &&
      !isSessionExpiringSoon(this.latestToken.expiresAt) &&
      (!options?.forceRefresh ||
        (options?.failedAccessToken !== undefined &&
          this.latestToken.accessToken !== options.failedAccessToken))
    ) {
      return this.latestToken.accessToken;
    }

    const sessionToken =
      typeof session.access_token === "string" && session.access_token
        ? session.access_token
        : null;
    const sessionExpiringSoon = isSessionExpiringSoon(session.expires_at);

    if (sessionToken && !sessionExpiringSoon) {
      this.latestToken = {
        accessToken: sessionToken,
        userId: sessionUserId,
        accountEpoch: this.accountEpoch,
        expiresAt: session.expires_at,
      };
      if (!options?.forceRefresh) {
        return sessionToken;
      }
      if (options.failedAccessToken && sessionToken !== options.failedAccessToken) {
        return sessionToken;
      }
    }

    const refreshEpoch = this.accountEpoch;
    const refreshUserId = sessionUserId;

    // Dùng chung refresh đang chạy nếu cùng phiên và cùng userId.
    if (
      this.inFlightRefresh &&
      this.inFlightRefresh.accountEpoch === refreshEpoch &&
      this.inFlightRefresh.userId === refreshUserId
    ) {
      return this.inFlightRefresh.promise;
    }

    const refreshId = ++this.refreshSequence;
    const refreshPromise: Promise<string | null> = (async () => {
      try {
        const { data: refreshed, error: refreshError } =
          await authClient.refreshSession();

        // Bỏ qua hoàn toàn kết quả refresh cũ nếu người dùng đã đăng xuất hoặc chuyển tài khoản.
        if (
          this.accountEpoch !== refreshEpoch ||
          (this.userId !== null && this.userId !== refreshUserId)
        ) {
          return null;
        }

        const refreshedSession = refreshed?.session ?? null;
        const refreshedUserId =
          typeof refreshedSession?.user?.id === "string" && refreshedSession.user.id
            ? refreshedSession.user.id
            : null;
        const nextToken =
          typeof refreshedSession?.access_token === "string" &&
          refreshedSession.access_token
            ? refreshedSession.access_token
            : null;

        if (refreshError || !refreshedSession || !refreshedUserId || !nextToken) {
          if (
            this.accountEpoch === refreshEpoch &&
            (this.userId === null || this.userId === refreshUserId)
          ) {
            this.syncSession(null, "expired");
          }
          return null;
        }

        // Chặn tuyệt đối trường hợp refreshSession trả về session của một user khác.
        if (refreshedUserId !== refreshUserId) {
          return null;
        }

        this.latestToken = {
          accessToken: nextToken,
          userId: refreshUserId,
          accountEpoch: refreshEpoch,
          expiresAt: refreshedSession.expires_at,
        };
        return nextToken;
      } catch {
        if (
          this.accountEpoch === refreshEpoch &&
          (this.userId === null || this.userId === refreshUserId)
        ) {
          this.syncSession(null, "expired");
        }
        return null;
      } finally {
        if (this.inFlightRefresh?.id === refreshId) {
          this.inFlightRefresh = null;
        }
      }
    })();

    this.inFlightRefresh = {
      id: refreshId,
      accountEpoch: refreshEpoch,
      userId: refreshUserId,
      promise: refreshPromise,
    };

    return refreshPromise;
  }

  // Phát snapshot trạng thái mới nhất cho AuthProvider đồng bộ React state.
  private emitState(): void {
    this.onStateChange?.({
      status: this.status,
      user: this.user,
      accountEpoch: this.accountEpoch,
    });
  }
}
