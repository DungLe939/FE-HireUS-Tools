// Trạng thái phiên xác thực dùng chung trong Frontend; email/id lấy từ Supabase Auth session.
export type AuthStatus =
  | "checking"
  | "authenticated"
  | "unauthenticated"
  | "expired"
  | "unconfigured";

export interface AuthUser {
  id: string;
  email: string | null;
}

export interface AccessTokenOptions {
  forceRefresh?: boolean;
  expectedAccountEpoch?: number;
  expectedUserId?: string | null;
  failedAccessToken?: string;
}

// Ngữ cảnh phiên đồng bộ giúp HTTP adapter khóa request theo đúng tài khoản và epoch ban đầu.
export interface AuthSessionContext {
  accountEpoch: number;
  userId: string | null;
  status: AuthStatus;
}

// Ngữ cảnh lỗi 401 để chặn phản hồi trễ của phiên cũ hoặc token cũ làm hết hạn phiên mới.
export interface SessionExpiredContext {
  expectedAccountEpoch?: number;
  expectedUserId?: string | null;
  failedAccessToken?: string;
}

export interface PasswordSignInInput {
  email: string;
  password: string;
}

export interface AuthActionResult {
  ok: boolean;
  message?: string;
}

export interface AuthContextValue {
  status: AuthStatus;
  user: AuthUser | null;
  accountEpoch: number;
  authConfigured: boolean;
  getSessionContext: () => AuthSessionContext;
  getAccessToken: (options?: AccessTokenOptions) => Promise<string | null>;
  signInWithPassword: (input: PasswordSignInInput) => Promise<AuthActionResult>;
  signInWithGoogle: (nextPath?: string) => Promise<AuthActionResult>;
  signOut: () => Promise<void>;
  notifySessionExpired: (context?: SessionExpiredContext) => void;
}

// Ký tự điều khiển ASCII bị cấm tuyệt đối kể cả trước khi trim() trong đường dẫn chuyển hướng sau đăng nhập.
const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/;
// Chặn dạng slash hoặc backslash được mã hóa ngay đầu đường dẫn (ví dụ /%2f/evil.test).
const ENCODED_SLASH_PREFIX_PATTERN = /^\/(?:%2f|%5c)/i;

// Chuẩn hóa và kiểm tra chuỗi đường dẫn nội bộ thuần túy; trả null nếu không an toàn.
function normalizeSafeInternalPath(rawPath: string | null | undefined): string | null {
  if (!rawPath || CONTROL_CHAR_PATTERN.test(rawPath)) {
    return null;
  }

  const trimmed = rawPath.trim();
  if (
    !trimmed ||
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.includes("\\")
  ) {
    return null;
  }

  try {
    const parsed = new URL(trimmed, "http://localhost");
    if (parsed.origin !== "http://localhost") {
      return null;
    }

    // Kiểm tra lại pathname sau bước chuẩn hóa URL để chặn biến thể dot-segment như /a/..//evil.test hoặc /a/%2e%2e//evil.test.
    if (
      !parsed.pathname.startsWith("/") ||
      parsed.pathname.startsWith("//") ||
      parsed.pathname.includes("\\") ||
      ENCODED_SLASH_PREFIX_PATTERN.test(parsed.pathname)
    ) {
      return null;
    }

    const normalized = `${parsed.pathname}${parsed.search}${parsed.hash}`;
    if (CONTROL_CHAR_PATTERN.test(normalized)) {
      return null;
    }

    // Parse lại lần hai để chắc chắn chuỗi trả về không đổi origin sang host khác khi truyền vào new URL(..., base).
    const reparsed = new URL(normalized, "http://localhost");
    if (
      reparsed.origin !== "http://localhost" ||
      !reparsed.pathname.startsWith("/") ||
      reparsed.pathname.startsWith("//")
    ) {
      return null;
    }

    return normalized;
  } catch {
    return null;
  }
}

// Bảo đảm fallback luôn là đường dẫn nội bộ an toàn ngay cả khi caller truyền giá trị ngoài dự kiến.
function resolveSafeFallback(fallback: string): string {
  if (fallback === "/cv-builder") {
    return "/cv-builder";
  }
  return normalizeSafeInternalPath(fallback) ?? "/cv-builder";
}

// Chỉ cho phép redirect nội bộ sau đăng nhập để tránh open redirect sang domain khác.
export function sanitizePostLoginPath(
  rawPath: string | null | undefined,
  fallback = "/cv-builder",
): string {
  const safeFallback = resolveSafeFallback(fallback);
  return normalizeSafeInternalPath(rawPath) ?? safeFallback;
}

// Kiểm tra access token sắp hết hạn (trước 60 giây) để chủ động làm mới trước khi gọi Backend.
export function isSessionExpiringSoon(
  expiresAtSeconds: number | undefined,
  nowSeconds = Math.floor(Date.now() / 1000),
  leewaySeconds = 60,
): boolean {
  if (typeof expiresAtSeconds !== "number" || !Number.isFinite(expiresAtSeconds)) {
    return false;
  }
  return expiresAtSeconds - nowSeconds <= leewaySeconds;
}
