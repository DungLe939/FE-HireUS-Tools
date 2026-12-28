// Trạng thái phiên xác thực dùng chung trong Frontend; email/id lấy từ Supabase Auth session.
export type AuthStatus = "checking" | "authenticated" | "unauthenticated" | "expired" | "unconfigured";
export interface AuthUser { id: string; email: string | null; }
export interface AccessTokenOptions { forceRefresh?: boolean; expectedAccountEpoch?: number; expectedUserId?: string | null; failedAccessToken?: string; }
// Ngữ cảnh phiên đồng bộ giúp HTTP adapter khóa request theo đúng tài khoản và epoch ban đầu.
export interface AuthSessionContext { accountEpoch: number; userId: string | null; status: AuthStatus; }
// Ngữ cảnh lỗi 401 để chặn phản hồi trễ của phiên cũ hoặc token cũ làm hết hạn phiên mới.
export interface SessionExpiredContext { expectedAccountEpoch?: number; expectedUserId?: string | null; failedAccessToken?: string; }
export interface PasswordSignInInput { email: string; password: string; }
export interface AuthActionResult { ok: boolean; message?: string; }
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
// Chặn slash hoặc backslash mã hóa để parser khác nhau không diễn giải URL theo host ngoài.
const ENCODED_PATH_SEPARATOR_PATTERN = /%(?:2f|5c)/i;
const POST_LOGIN_ROUTE_ROOTS = ["/dashboard", "/cv-builder", "/job-matching", "/vmi"] as const;

// Phát hiện dấu phân tách, ký tự điều khiển hoặc escape hỏng sau nhiều lượt giải mã URL.
function hasUnsafeEncodedPath(pathname: string): boolean {
  let candidate = pathname;
  for (let layer = 0; layer < 8; layer += 1) {
    if (
      candidate.startsWith("//") ||
      candidate.includes("\\") ||
      CONTROL_CHAR_PATTERN.test(candidate) ||
      ENCODED_PATH_SEPARATOR_PATTERN.test(candidate)
    ) {
      return true;
    }
    try {
      const decoded = decodeURIComponent(candidate);
      if (decoded === candidate) return false;
      candidate = decoded;
    } catch {
      return true;
    }
  }
  return true;
}

// Chuẩn hóa chuỗi thành URL nội bộ an toàn; trả null nếu có thể đổi origin hoặc thoát khỏi tuyến ứng dụng.
function normalizeSafeInternalPath(rawPath: string | null | undefined): string | null {
  if (!rawPath || CONTROL_CHAR_PATTERN.test(rawPath)) return null;
  const trimmed = rawPath.trim();
  if (!trimmed || !trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) return null;

  try {
    const parsed = new URL(trimmed, "http://localhost");
    if (parsed.origin !== "http://localhost" || hasUnsafeEncodedPath(parsed.pathname)) return null;
    const normalized = parsed.pathname + parsed.search + parsed.hash;
    if (CONTROL_CHAR_PATTERN.test(normalized)) return null;
    const reparsed = new URL(normalized, "http://localhost");
    if (reparsed.origin !== "http://localhost" || reparsed.pathname.startsWith("//")) return null;
    return normalized;
  } catch {
    return null;
  }
}

// Chỉ cho phép đích thuộc route đã có trong App Shell.
function isAllowedPostLoginPath(pathname: string): boolean {
  return POST_LOGIN_ROUTE_ROOTS.some((root) => pathname === root || pathname.startsWith(root + "/"));
}

// Bảo đảm fallback luôn là route nội bộ hợp lệ kể cả khi caller truyền giá trị ngoài dự kiến.
function resolveSafeFallback(fallback: string): string {
  const normalized = normalizeSafeInternalPath(fallback);
  if (!normalized) return "/dashboard";
  const pathname = new URL(normalized, "http://localhost").pathname;
  return isAllowedPostLoginPath(pathname) ? normalized : "/dashboard";
}

// Chỉ cho phép route đã xác thực và từ chối path đổi nghĩa sau giải mã để tránh open redirect hoặc loop.
export function sanitizePostLoginPath(rawPath: string | string[] | null | undefined, fallback = "/dashboard"): string {
  const safeFallback = resolveSafeFallback(fallback);
  if (typeof rawPath !== "string") return safeFallback;
  const normalized = normalizeSafeInternalPath(rawPath);
  if (!normalized) return safeFallback;
  const pathname = new URL(normalized, "http://localhost").pathname;
  return isAllowedPostLoginPath(pathname) ? normalized : safeFallback;
}

// Chặn kết quả getSession cũ ghi đè session mới khi nhiều lần đọc cookie hoàn tất sai thứ tự.
export class SessionReadGuard {
  private version = 0;

  // Mở một lượt đọc mới và trả mã để đối chiếu khi Promise hoàn tất.
  beginRead(): number {
    this.version += 1;
    return this.version;
  }

  // Vô hiệu hóa lượt đọc đang chờ khi auth event hoặc cleanup thay đổi trạng thái.
  invalidate(): void {
    this.version += 1;
  }

  // Chỉ lượt đọc mới nhất còn hiệu lực mới được cập nhật AuthProvider.
  isCurrent(version: number): boolean {
    return version === this.version;
  }
}

// Xác nhận tác vụ vẫn thuộc đúng account epoch sau khi request bất đồng bộ hoàn tất.
export function isAccountEpochCurrent(startEpoch: number, currentEpoch: number): boolean {
  return startEpoch === currentEpoch;
}

// Kiểm tra access token sắp hết hạn (trước 60 giây) để chủ động làm mới trước khi gọi Backend.
export function isSessionExpiringSoon(expiresAtSeconds: number | undefined, nowSeconds = Math.floor(Date.now() / 1000), leewaySeconds = 60): boolean {
  if (typeof expiresAtSeconds !== "number" || !Number.isFinite(expiresAtSeconds)) return false;
  return expiresAtSeconds - nowSeconds <= leewaySeconds;
}
