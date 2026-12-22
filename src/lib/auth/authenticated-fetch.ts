import type {
  AccessTokenOptions,
  AuthSessionContext,
  SessionExpiredContext,
} from "@/lib/auth/auth-session";

// Tùy chọn xác thực dùng chung cho mọi HTTP adapter/repository của Frontend.
export interface AuthenticatedRequestAuthOptions {
  getAccessToken?: (options?: AccessTokenOptions) => Promise<string | null>;
  onUnauthorized?: (context?: SessionExpiredContext) => void;
  getSessionContext?: () => AuthSessionContext;
  expectedAccountEpoch?: number;
  expectedUserId?: string | null;
}

export interface ExecuteAuthenticatedFetchConfig {
  url: string;
  method: "GET" | "POST" | "PATCH" | "DELETE";
  body?: unknown;
  timeoutMs: number;
  fetcher?: typeof fetch;
  signal?: AbortSignal;
  requireAuth: boolean;
  auth: AuthenticatedRequestAuthOptions;
}

export type AuthenticatedFetchResult =
  | { status: "ok"; response: Response }
  | { status: "unauthorized"; response: Response }
  | { status: "missing-token" }
  | { status: "stale-session" }
  | { status: "aborted" }
  | { status: "timeout" }
  | { status: "network-error" };

type AttemptOutcome =
  | { kind: "response"; response: Response }
  | { kind: "aborted" }
  | { kind: "timeout" }
  | { kind: "network-error" };

// Gửi request kèm Bearer token theo đúng phiên ban đầu; refresh tối đa 1 lần khi 401 và không retry lỗi mạng.
export async function executeAuthenticatedFetch(
  config: ExecuteAuthenticatedFetchConfig,
): Promise<AuthenticatedFetchResult> {
  const { url, method, body, timeoutMs, signal, requireAuth, auth } = config;
  const fetcher = config.fetcher ?? fetch;

  if (signal?.aborted) {
    return { status: "aborted" };
  }

  const initialContext = auth.getSessionContext?.();
  const expectedAccountEpoch = auth.expectedAccountEpoch ?? initialContext?.accountEpoch;
  const expectedUserId =
    auth.expectedUserId !== undefined ? auth.expectedUserId : initialContext?.userId;

  // Khẳng định tài khoản và epoch hiện hành vẫn khớp với lúc request được khởi tạo.
  const isSessionStillCurrent = (): boolean => {
    if (!auth.getSessionContext) {
      return true;
    }
    const current = auth.getSessionContext();
    if (expectedAccountEpoch !== undefined && current.accountEpoch !== expectedAccountEpoch) {
      return false;
    }
    if (expectedUserId !== undefined && current.userId !== expectedUserId) {
      return false;
    }
    return true;
  };

  // Xây dựng ngữ cảnh 401 để notifySessionExpired bỏ qua lỗi trễ từ phiên hoặc token cũ.
  const buildExpiredContext = (failedAccessToken?: string | null): SessionExpiredContext => ({
    ...(expectedAccountEpoch !== undefined ? { expectedAccountEpoch } : {}),
    ...(expectedUserId !== undefined ? { expectedUserId } : {}),
    ...(failedAccessToken ? { failedAccessToken } : {}),
  });

  if (!isSessionStillCurrent()) {
    return { status: "stale-session" };
  }

  let token: string | null = null;
  if (auth.getAccessToken) {
    token = await auth.getAccessToken({
      forceRefresh: false,
      ...(expectedAccountEpoch !== undefined ? { expectedAccountEpoch } : {}),
      ...(expectedUserId !== undefined ? { expectedUserId } : {}),
    });
    if (signal?.aborted) {
      return { status: "aborted" };
    }
    if (!isSessionStillCurrent()) {
      return { status: "stale-session" };
    }
    if (requireAuth && !token) {
      token = await auth.getAccessToken({
        forceRefresh: true,
        ...(expectedAccountEpoch !== undefined ? { expectedAccountEpoch } : {}),
        ...(expectedUserId !== undefined ? { expectedUserId } : {}),
      });
      if (signal?.aborted) {
        return { status: "aborted" };
      }
      if (!isSessionStillCurrent()) {
        return { status: "stale-session" };
      }
    }
  }

  if (requireAuth && !token) {
    auth.onUnauthorized?.(buildExpiredContext());
    return { status: "missing-token" };
  }

  // Thực thi đúng 1 lần gọi fetch kèm AbortSignal của caller và timeout riêng; tuyệt đối không tự retry lỗi mạng.
  const sendAttempt = async (accessToken: string | null): Promise<AttemptOutcome> => {
    const headers: Record<string, string> = {
      Accept: "application/json",
    };
    if (accessToken) {
      headers.Authorization = `Bearer ${accessToken}`;
    }
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
    }

    const timeoutController = new AbortController();
    let timedOut = false;
    const onCallerAbort = () => timeoutController.abort();
    signal?.addEventListener("abort", onCallerAbort, { once: true });
    const timer = globalThis.setTimeout(() => {
      timedOut = true;
      timeoutController.abort();
    }, timeoutMs);

    try {
      const response = await fetcher(url, {
        method,
        headers,
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        signal: timeoutController.signal,
      });
      return { kind: "response", response };
    } catch {
      if (signal?.aborted) {
        return { kind: "aborted" };
      }
      if (timedOut) {
        return { kind: "timeout" };
      }
      return { kind: "network-error" };
    } finally {
      globalThis.clearTimeout(timer);
      signal?.removeEventListener("abort", onCallerAbort);
    }
  };

  let attempt = await sendAttempt(token);
  if (attempt.kind !== "response") {
    return { status: attempt.kind };
  }
  if (signal?.aborted) {
    return { status: "aborted" };
  }
  if (!isSessionStillCurrent()) {
    return { status: "stale-session" };
  }

  let response = attempt.response;
  if (response.status === 401 && auth.getAccessToken) {
    const refreshedToken = await auth.getAccessToken({
      forceRefresh: true,
      ...(expectedAccountEpoch !== undefined ? { expectedAccountEpoch } : {}),
      ...(expectedUserId !== undefined ? { expectedUserId } : {}),
      ...(token ? { failedAccessToken: token } : {}),
    });

    if (signal?.aborted) {
      return { status: "aborted" };
    }
    // Phiên đã đổi sang tài khoản khác trong lúc chờ refresh: hủy hoàn toàn, không retry bằng token mới.
    if (!isSessionStillCurrent()) {
      return { status: "stale-session" };
    }
    if (!refreshedToken) {
      auth.onUnauthorized?.(buildExpiredContext(token));
      return { status: "unauthorized", response };
    }

    attempt = await sendAttempt(refreshedToken);
    if (attempt.kind !== "response") {
      return { status: attempt.kind };
    }
    if (signal?.aborted) {
      return { status: "aborted" };
    }
    if (!isSessionStillCurrent()) {
      return { status: "stale-session" };
    }

    response = attempt.response;
    if (response.status === 401) {
      auth.onUnauthorized?.(buildExpiredContext(refreshedToken));
      return { status: "unauthorized", response };
    }
  } else if (response.status === 401) {
    auth.onUnauthorized?.(buildExpiredContext(token));
    return { status: "unauthorized", response };
  }

  return { status: "ok", response };
}

