import { describe, expect, it, vi } from "vitest";
import {
  AuthTokenCoordinator,
  type SupabaseAuthLike,
  type SupabaseSessionLike,
} from "@/lib/auth/auth-token-coordinator";

// Tạo promise điều khiển thủ công để mô phỏng race condition khi refreshSession đang chờ phản hồi.
function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

// Tạo phiên giả lập tối thiểu khớp với cấu trúc Supabase Session.
function makeSession(userId: string, accessToken: string, expiresAt = 9_999_999_999): SupabaseSessionLike {
  return {
    access_token: accessToken,
    expires_at: expiresAt,
    user: { id: userId, email: `${userId}@example.com` },
  };
}

describe("AuthTokenCoordinator", () => {
  // Nhiều request đồng thời trong cùng phiên phải dùng chung một promise refreshSession duy nhất.
  it("dùng chung một refresh promise khi nhiều request đồng thời yêu cầu refresh", async () => {
    const coordinator = new AuthTokenCoordinator(true);
    coordinator.syncSession({ id: "user-a", email: "user-a@example.com" }, "unauthenticated", {
      accessToken: "token-a-old",
      expiresAt: 9_999_999_999,
    });

    const refreshDeferred = createDeferred<{
      data: { session: SupabaseSessionLike | null };
      error: unknown;
    }>();
    const authClient: SupabaseAuthLike = {
      getSession: vi.fn(async () => ({
        data: { session: makeSession("user-a", "token-a-old") },
        error: null,
      })),
      refreshSession: vi.fn(() => refreshDeferred.promise),
    };

    const req1 = coordinator.getAccessToken(authClient, {
      forceRefresh: true,
      expectedAccountEpoch: coordinator.getSessionContext().accountEpoch,
      expectedUserId: "user-a",
      failedAccessToken: "token-a-old",
    });
    const req2 = coordinator.getAccessToken(authClient, {
      forceRefresh: true,
      expectedAccountEpoch: coordinator.getSessionContext().accountEpoch,
      expectedUserId: "user-a",
      failedAccessToken: "token-a-old",
    });

    // Chờ cả hai request đi qua getSession() và nhập chung một refreshSession().
    await new Promise((r) => setTimeout(r, 0));
    expect(authClient.refreshSession).toHaveBeenCalledTimes(1);

    refreshDeferred.resolve({
      data: { session: makeSession("user-a", "token-a-fresh") },
      error: null,
    });

    const [t1, t2] = await Promise.all([req1, req2]);
    expect(t1).toBe("token-a-fresh");
    expect(t2).toBe("token-a-fresh");

    // Request đến sau mang token cũ đã hết hạn phải lấy ngay token mới vừa refresh, không gọi refreshSession() lại.
    const t3 = await coordinator.getAccessToken(authClient, {
      forceRefresh: true,
      expectedAccountEpoch: coordinator.getSessionContext().accountEpoch,
      expectedUserId: "user-a",
      failedAccessToken: "token-a-old",
    });
    expect(t3).toBe("token-a-fresh");
    expect(authClient.refreshSession).toHaveBeenCalledTimes(1);
  });

  // Khi chuyển tài khoản A -> B trong lúc refresh của A đang chờ, kết quả của A phải bị hủy và không chia sẻ sang B.
  it("hủy kết quả refresh cũ và không dùng chung refresh promise khi đổi tài khoản hoặc đăng xuất", async () => {
    const snapshots: Array<{ status: string; userId: string | null; accountEpoch: number }> = [];
    const coordinator = new AuthTokenCoordinator(true, (snapshot) => {
      snapshots.push({
        status: snapshot.status,
        userId: snapshot.user?.id ?? null,
        accountEpoch: snapshot.accountEpoch,
      });
    });
    coordinator.syncSession({ id: "user-a", email: "a@example.com" }, "unauthenticated", {
      accessToken: "token-a-old",
      expiresAt: 9_999_999_999,
    });
    const epochA = coordinator.getSessionContext().accountEpoch;

    const refreshA = createDeferred<{
      data: { session: SupabaseSessionLike | null };
      error: unknown;
    }>();
    const refreshB = createDeferred<{
      data: { session: SupabaseSessionLike | null };
      error: unknown;
    }>();

    let currentSession: SupabaseSessionLike = makeSession("user-a", "token-a-old");
    let refreshCallIndex = 0;
    const authClient: SupabaseAuthLike = {
      getSession: vi.fn(async () => ({ data: { session: currentSession }, error: null })),
      refreshSession: vi.fn(() => {
        refreshCallIndex += 1;
        return refreshCallIndex === 1 ? refreshA.promise : refreshB.promise;
      }),
    };

    const pendingA = coordinator.getAccessToken(authClient, {
      forceRefresh: true,
      expectedAccountEpoch: epochA,
      expectedUserId: "user-a",
      failedAccessToken: "token-a-old",
    });
    await new Promise((r) => setTimeout(r, 0));
    expect(authClient.refreshSession).toHaveBeenCalledTimes(1);

    // Chuyển tài khoản sang User B trong khi refresh của User A chưa hoàn tất.
    currentSession = makeSession("user-b", "token-b-old");
    coordinator.syncSession({ id: "user-b", email: "b@example.com" }, "unauthenticated", {
      accessToken: "token-b-old",
      expiresAt: 9_999_999_999,
    });
    const epochB = coordinator.getSessionContext().accountEpoch;
    expect(epochB).toBeGreaterThan(epochA);

    // User B yêu cầu refresh phải tạo lượt refresh riêng, không dùng chung promise cũ của A.
    const pendingB = coordinator.getAccessToken(authClient, {
      forceRefresh: true,
      expectedAccountEpoch: epochB,
      expectedUserId: "user-b",
      failedAccessToken: "token-b-old",
    });
    await new Promise((r) => setTimeout(r, 0));
    expect(authClient.refreshSession).toHaveBeenCalledTimes(2);

    // Refresh của A trả về lỗi trễ: tuyệt đối không được làm User B hết hạn hoặc trả token về cho A.
    refreshA.resolve({ data: { session: null }, error: new Error("rotated") });
    await expect(pendingA).resolves.toBeNull();
    expect(coordinator.getSessionContext()).toEqual({
      accountEpoch: epochB,
      userId: "user-b",
      status: "authenticated",
    });

    // Refresh của B thành công bình thường.
    refreshB.resolve({
      data: { session: makeSession("user-b", "token-b-fresh") },
      error: null,
    });
    await expect(pendingB).resolves.toBe("token-b-fresh");

    // Nếu người dùng đăng xuất trong lúc refresh của B đang chờ, kết quả đến muộn cũng bị bỏ qua.
    currentSession = makeSession("user-b", "token-b-fresh");
    const refreshB2 = createDeferred<{
      data: { session: SupabaseSessionLike | null };
      error: unknown;
    }>();
    authClient.refreshSession = vi.fn(() => refreshB2.promise);
    const pendingB2 = coordinator.getAccessToken(authClient, {
      forceRefresh: true,
      expectedAccountEpoch: epochB,
      expectedUserId: "user-b",
      failedAccessToken: "token-b-fresh",
    });
    await new Promise((r) => setTimeout(r, 0));

    coordinator.beginSignOut();
    refreshB2.resolve({
      data: { session: makeSession("user-b", "token-b-zombie") },
      error: null,
    });
    await expect(pendingB2).resolves.toBeNull();
    expect(coordinator.getSessionContext().status).toBe("unauthenticated");
    expect(snapshots.at(-1)?.status).toBe("unauthenticated");
  });

  // HTTP 401 đến muộn của phiên cũ hoặc token cũ không được làm hết hạn phiên hiện hành.
  it("chặn notifySessionExpired khi lệch accountEpoch, userId hoặc token đã được làm mới", () => {
    const coordinator = new AuthTokenCoordinator(true);
    coordinator.syncSession({ id: "user-a", email: "a@example.com" }, "unauthenticated", {
      accessToken: "token-a-1",
      expiresAt: 9_999_999_999,
    });
    const epochA = coordinator.getSessionContext().accountEpoch;

    // Cập nhật token mới cùng phiên A -> 401 đến muộn từ token-a-1 phải bị bỏ qua.
    coordinator.syncSession({ id: "user-a", email: "a@example.com" }, "unauthenticated", {
      accessToken: "token-a-2",
      expiresAt: 9_999_999_999,
    });
    expect(
      coordinator.notifySessionExpired({
        expectedAccountEpoch: epochA,
        expectedUserId: "user-a",
        failedAccessToken: "token-a-1",
      }),
    ).toBe(false);
    expect(coordinator.getSessionContext().status).toBe("authenticated");

    // Chuyển sang User B -> 401 đến muộn của User A phải bị bỏ qua.
    coordinator.syncSession({ id: "user-b", email: "b@example.com" }, "unauthenticated", {
      accessToken: "token-b-1",
      expiresAt: 9_999_999_999,
    });
    const epochB = coordinator.getSessionContext().accountEpoch;
    expect(
      coordinator.notifySessionExpired({
        expectedAccountEpoch: epochA,
        expectedUserId: "user-a",
        failedAccessToken: "token-a-2",
      }),
    ).toBe(false);
    expect(coordinator.getSessionContext().status).toBe("authenticated");
    expect(coordinator.getSessionContext().userId).toBe("user-b");

    // Chỉ khi 401 đúng phiên B và đúng token-b-1 mới đánh dấu phiên B hết hạn.
    expect(
      coordinator.notifySessionExpired({
        expectedAccountEpoch: epochB,
        expectedUserId: "user-b",
        failedAccessToken: "token-b-1",
      }),
    ).toBe(true);
    expect(coordinator.getSessionContext().status).toBe("expired");
  });

  // Lặp syncSession cùng user/email (INITIAL_SESSION -> getSession -> TOKEN_REFRESHED) không được emit lại gây abort request.
  it("không emit trạng thái dư thừa khi đồng bộ lại cùng tài khoản/email nhưng vẫn cập nhật token mới", async () => {
    const onStateChange = vi.fn();
    const coordinator = new AuthTokenCoordinator(true, onStateChange);
    const authClient: SupabaseAuthLike = {
      getSession: vi.fn(async () => ({
        data: { session: makeSession("user-a", "token-a-1") },
        error: null,
      })),
      refreshSession: vi.fn(),
    };

    coordinator.syncSession({ id: "user-a", email: "a@example.com" }, "unauthenticated", {
      accessToken: "token-a-1",
      expiresAt: 9_999_999_999,
    });
    const epochAfterFirstSync = coordinator.getSessionContext().accountEpoch;

    // Lần 2 và 3: cùng user.id và email, chỉ đổi accessToken như khi TOKEN_REFRESHED.
    coordinator.syncSession({ id: "user-a", email: "a@example.com" }, "unauthenticated", {
      accessToken: "token-a-1",
      expiresAt: 9_999_999_999,
    });
    coordinator.syncSession({ id: "user-a", email: "a@example.com" }, "unauthenticated", {
      accessToken: "token-a-2",
      expiresAt: 9_999_999_999,
    });

    expect(onStateChange).toHaveBeenCalledTimes(1);
    expect(coordinator.getSessionContext().accountEpoch).toBe(epochAfterFirstSync);

    // Token mới vừa cập nhật vẫn phải được trả về ngay khi request trước đó báo 401 với token cũ.
    const latestToken = await coordinator.getAccessToken(authClient, {
      forceRefresh: true,
      expectedAccountEpoch: epochAfterFirstSync,
      expectedUserId: "user-a",
      failedAccessToken: "token-a-1",
    });
    expect(latestToken).toBe("token-a-2");

    // Khi email thay đổi, chuyển tài khoản hoặc đăng xuất thì phải emit state mới.
    coordinator.syncSession({ id: "user-a", email: "a-new@example.com" }, "unauthenticated", {
      accessToken: "token-a-3",
      expiresAt: 9_999_999_999,
    });
    coordinator.syncSession({ id: "user-b", email: "b@example.com" }, "unauthenticated", {
      accessToken: "token-b-1",
      expiresAt: 9_999_999_999,
    });
    coordinator.syncSession(null, "unauthenticated");

    expect(onStateChange).toHaveBeenCalledTimes(4);
  });
});
