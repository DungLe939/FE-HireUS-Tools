"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import { getSupabaseBrowserClient, resetSupabaseBrowserClient } from "@/lib/supabase/client";
import { isSupabaseAuthConfigured } from "@/lib/supabase/config";
import {
  sanitizePostLoginPath,
  SessionReadGuard,
  type AccessTokenOptions,
  type AuthActionResult,
  type AuthContextValue,
  type AuthSessionContext,
  type AuthUser,
  type PasswordSignInInput,
  type SessionExpiredContext,
} from "@/lib/auth/auth-session";
import {
  AuthTokenCoordinator,
  type AuthCoordinatorSnapshot,
} from "@/lib/auth/auth-token-coordinator";

// Giá trị mặc định an toàn khi component được render độc lập trong test ngoài AuthProvider.
const FALLBACK_AUTH_CONTEXT: AuthContextValue = {
  status: "unconfigured",
  user: null,
  accountEpoch: 0,
  authConfigured: false,
  getSessionContext: () => ({
    accountEpoch: 0,
    userId: null,
    status: "unconfigured",
  }),
  getAccessToken: async () => null,
  signInWithPassword: async () => ({
    ok: false,
    message: "Hệ thống xác thực chưa được cấu hình.",
  }),
  signInWithGoogle: async () => ({
    ok: false,
    message: "Hệ thống xác thực chưa được cấu hình.",
  }),
  signOut: async () => undefined,
  notifySessionExpired: () => undefined,
};

const AuthContext = createContext<AuthContextValue>(FALLBACK_AUTH_CONTEXT);

// Chuyển đổi user từ Supabase Session sang cấu trúc gọn dùng cho UI và nhận diện chuyển tài khoản.
function mapSupabaseUser(user: { id: string; email?: string | null } | null | undefined): AuthUser | null {
  if (!user || typeof user.id !== "string" || !user.id) {
    return null;
  }
  return {
    id: user.id,
    email: typeof user.email === "string" ? user.email : null,
  };
}

// Quản lý phiên đăng nhập Supabase Auth dùng chung cho CV Builder và các phân hệ khác.
export function AuthProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [sessionSyncRevision, setSessionSyncRevision] = useState(0);
  const authConfigured = isSupabaseAuthConfigured();
  const [authState, setAuthState] = useState<AuthCoordinatorSnapshot>(() => ({
    status: authConfigured ? "checking" : "unconfigured",
    user: null,
    accountEpoch: 0,
  }));
  // Coordinator dùng chung bảo đảm single-flight refresh và cô lập epoch theo từng tài khoản.
  const [coordinator] = useState(
    () =>
      new AuthTokenCoordinator(authConfigured, (snapshot) => {
        setAuthState(snapshot);
      }),
  );

  // Nạp lại cookie session khi route đổi hoặc tab hoạt động lại sau Server Action/OAuth.
  useEffect(() => {
    if (!authConfigured) {
      return;
    }
    resetSupabaseBrowserClient();
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      return;
    }

    let isMounted = true;
    const sessionReadGuard = new SessionReadGuard();

    // Cookie do Server Action hoặc tab khác có thể đổi ngoài BroadcastChannel của client.
    const syncFromCookie = async () => {
      const readVersion = sessionReadGuard.beginRead();
      try {
        const { data, error } = await supabase.auth.getSession();
        if (!isMounted || !sessionReadGuard.isCurrent(readVersion)) {
          return;
        }
        if (error) {
          coordinator.syncSession(null, "unauthenticated");
          return;
        }
        const sessionUser = mapSupabaseUser(data.session?.user);
        coordinator.syncSession(sessionUser, "unauthenticated", {
          accessToken: data.session?.access_token,
          expiresAt: data.session?.expires_at,
        });
      } catch {
        if (isMounted && sessionReadGuard.isCurrent(readVersion)) {
          coordinator.syncSession(null, "unauthenticated");
        }
      }
    };
    void syncFromCookie();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      sessionReadGuard.invalidate();
      if (!isMounted) {
        return;
      }
      const sessionUser = mapSupabaseUser(session?.user);
      if (event === "SIGNED_OUT") {
        coordinator.syncSession(null, "unauthenticated");
        return;
      }
      if (!sessionUser) {
        coordinator.syncSession(
          null,
          coordinator.hadActiveSession ? "expired" : "unauthenticated",
        );
        return;
      }
      coordinator.syncSession(sessionUser, "unauthenticated", {
        accessToken: session?.access_token,
        expiresAt: session?.expires_at,
      });
    });

    // Đồng bộ cookie khi người dùng quay lại tab sau khi đăng xuất hoặc đổi tài khoản ở tab khác.
    const syncWhenVisible = () => {
      if (document.visibilityState === "visible") {
        setSessionSyncRevision((revision) => revision + 1);
      }
    };
    window.addEventListener("focus", syncWhenVisible);
    document.addEventListener("visibilitychange", syncWhenVisible);

    return () => {
      isMounted = false;
      sessionReadGuard.invalidate();
      window.removeEventListener("focus", syncWhenVisible);
      document.removeEventListener("visibilitychange", syncWhenVisible);
      subscription.unsubscribe();
    };
  }, [authConfigured, coordinator, pathname, sessionSyncRevision]);

  // Trả snapshot đồng bộ về epoch và userId hiện tại để caller khóa phạm vi trước khi gửi request.
  const getSessionContext = useCallback((): AuthSessionContext => {
    return coordinator.getSessionContext();
  }, [coordinator]);

  // Luôn lấy access token hợp lệ từ Supabase session qua single-flight refresh theo đúng phiên ban đầu.
  const getAccessToken = useCallback(
    async (options?: AccessTokenOptions): Promise<string | null> => {
      const supabase = getSupabaseBrowserClient();
      if (!supabase) {
        return null;
      }
      return coordinator.getAccessToken(supabase.auth, options);
    },
    [coordinator],
  );

  // Đăng nhập email/password qua Supabase Auth; không tự lưu mật khẩu hay tự ký JWT.
  const signInWithPassword = useCallback(
    async (input: PasswordSignInInput): Promise<AuthActionResult> => {
      const supabase = getSupabaseBrowserClient();
      if (!supabase) {
        return {
          ok: false,
          message: "Supabase Auth chưa được cấu hình trên trình duyệt này.",
        };
      }

      const email = input.email.trim();
      if (!email || !input.password) {
        return {
          ok: false,
          message: "Vui lòng nhập đầy đủ email và mật khẩu.",
        };
      }

      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password: input.password,
      });

      if (error || !data.session) {
        return {
          ok: false,
          message:
            error?.message === "Email not confirmed"
              ? "Tài khoản chưa xác nhận email. Hãy xác nhận email trong Supabase Auth trước khi đăng nhập."
              : "Đăng nhập không thành công. Hãy kiểm tra lại email hoặc mật khẩu.",
        };
      }

      coordinator.syncSession(mapSupabaseUser(data.user), "unauthenticated", {
        accessToken: data.session.access_token,
        expiresAt: data.session.expires_at,
      });
      return { ok: true };
    },
    [coordinator],
  );

  // Bắt đầu OAuth Google PKCE, quay về /auth/callback kèm đích điều hướng hợp lệ.
  const signInWithGoogle = useCallback(
    async (nextPath = "/dashboard"): Promise<AuthActionResult> => {
      const supabase = getSupabaseBrowserClient();
      if (!supabase || typeof window === "undefined") {
        return {
          ok: false,
          message: "Supabase Auth chưa được cấu hình trên trình duyệt này.",
        };
      }

      const safeNext = sanitizePostLoginPath(nextPath, "/dashboard");
      const redirectTo = `${window.location.origin}/auth/callback?next=${encodeURIComponent(safeNext)}`;
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo },
      });

      if (error) {
        return {
          ok: false,
          message: "Không thể chuyển sang đăng nhập Google lúc này.",
        };
      }

      return { ok: true };
    },
    [],
  );

  // Đăng xuất phiên hiện tại cục bộ trên trình duyệt; tăng epoch trước khi await để hủy kết quả refresh cũ.
  const signOut = useCallback(async () => {
    coordinator.beginSignOut();
    const supabase = getSupabaseBrowserClient();
    if (supabase) {
      await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
    }
    router.push("/login");
  }, [coordinator, router]);

  // Đánh dấu phiên hết hạn chỉ khi 401 thuộc đúng tài khoản, epoch và access token hiện hành.
  const notifySessionExpired = useCallback(
    (context?: SessionExpiredContext) => {
      coordinator.notifySessionExpired(context);
    },
    [coordinator],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      status: authState.status,
      user: authState.user,
      accountEpoch: authState.accountEpoch,
      authConfigured,
      getSessionContext,
      getAccessToken,
      signInWithPassword,
      signInWithGoogle,
      signOut,
      notifySessionExpired,
    }),
    [
      authConfigured,
      authState.accountEpoch,
      authState.status,
      authState.user,
      getAccessToken,
      getSessionContext,
      notifySessionExpired,
      signInWithGoogle,
      signInWithPassword,
      signOut,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// Hook đọc trạng thái xác thực và access token dùng chung.
export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}
