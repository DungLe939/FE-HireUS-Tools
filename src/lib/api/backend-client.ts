import { browserClient } from "@/lib/supabase/browser";

// Phân loại lỗi khi gọi NestJS backend để giao diện xử lý riêng từng tình huống.
export type BackendApiErrorKind =
  | "http"
  | "network"
  | "timeout"
  | "invalid_response"
  | "unauthenticated"
  | "invalid_request";

// Ngoại lệ chuẩn hóa cho các lời gọi HTTP tới NestJS backend.
export class BackendApiError extends Error {
  readonly kind: BackendApiErrorKind;
  readonly status: number | null;
  readonly details?: unknown;

  constructor(
    kind: BackendApiErrorKind,
    message: string,
    options?: { status?: number | null; details?: unknown; cause?: unknown },
  ) {
    super(message, { cause: options?.cause });
    this.name = "BackendApiError";
    this.kind = kind;
    this.status = options?.status ?? null;
    this.details = options?.details;
  }
}

// Tùy chọn gọi backend: hỗ trợ truyền JSON, Bearer token, timeout và kiểu đọc phản hồi.
export interface BackendFetchOptions extends Omit<RequestInit, "body"> {
  body?: BodyInit | null;
  json?: unknown;
  accessToken?: string | null;
  timeoutMs?: number;
  baseUrl?: string;
  parseAs?: "json" | "text" | "blob" | "void";
}

// Tùy chọn cho lời gọi từ Client Component tự gắn access token từ phiên Supabase trên trình duyệt.
export interface BrowserAuthFetchOptions
  extends Omit<BackendFetchOptions, "accessToken"> {
  requireAuth?: boolean;
}

// Chuẩn hóa địa chỉ gốc của NestJS backend từ biến môi trường công khai.
export function resolveApiBaseUrl(rawUrl?: string): string {
  const candidate = rawUrl?.trim() || "http://localhost:3001";
  return candidate.replace(/\/+$/, "");
}

// Địa chỉ mặc định của NestJS backend dùng chung ở cả client và server.
export const API_BASE_URL = resolveApiBaseUrl(
  process.env.NEXT_PUBLIC_API_BASE_URL,
);

// Chỉ cho phép đường dẫn tương đối để tránh lộ header Authorization: Bearer sang domain khác.
export function resolveBackendUrl(
  path: string,
  baseUrl: string = API_BASE_URL,
): string {
  const trimmed = path.trim();
  if (
    !trimmed ||
    /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) ||
    trimmed.startsWith("//") ||
    trimmed.includes("\\")
  ) {
    throw new BackendApiError(
      "invalid_request",
      "Đường dẫn API không hợp lệ: chỉ chấp nhận đường dẫn tương đối.",
    );
  }
  const normalizedBase = baseUrl.replace(/\/+$/, "");
  const normalizedPath = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  return `${normalizedBase}${normalizedPath}`;
}

// Trích thông báo lỗi ngắn gọn từ payload lỗi chuẩn của NestJS nếu có.
function extractErrorMessage(payload: unknown, fallback: string): string {
  if (typeof payload === "string" && payload.trim()) {
    return payload.trim();
  }
  if (payload && typeof payload === "object" && "message" in payload) {
    const rawMessage = (payload as { message?: unknown }).message;
    if (typeof rawMessage === "string" && rawMessage.trim()) {
      return rawMessage.trim();
    }
    if (Array.isArray(rawMessage)) {
      const items = rawMessage.filter(
        (item): item is string =>
          typeof item === "string" && item.trim().length > 0,
      );
      if (items.length > 0) return items.join("; ");
    }
  }
  return fallback;
}

// Hàm gọi HTTP dùng chung tới NestJS backend, không phụ thuộc next/headers để dùng được cả ở client lẫn server.
export async function backendFetch<T = unknown>(
  path: string,
  options: BackendFetchOptions = {},
): Promise<T> {
  const {
    body,
    json,
    accessToken,
    timeoutMs = 15_000,
    baseUrl = API_BASE_URL,
    parseAs = "json",
    headers: rawHeaders,
    signal: callerSignal,
    ...restInit
  } = options;

  if (json !== undefined && body !== undefined) {
    throw new BackendApiError(
      "invalid_request",
      "Không truyền đồng thời cả json và body trong cùng một request.",
    );
  }

  const url = resolveBackendUrl(path, baseUrl);
  const headers = new Headers(rawHeaders);

  if (parseAs === "json" && !headers.has("Accept")) {
    headers.set("Accept", "application/json");
  }

  const trimmedToken = accessToken?.trim();
  if (trimmedToken) {
    headers.set("Authorization", `Bearer ${trimmedToken}`);
  }

  let requestBody: BodyInit | null | undefined = body;
  if (json !== undefined) {
    if (!headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    requestBody = JSON.stringify(json);
  }

  // Kết hợp tín hiệu hủy từ caller và bộ đếm timeout để tránh treo request.
  const controller = new AbortController();
  let timedOut = false;

  const onCallerAbort = () => controller.abort(callerSignal?.reason);
  if (callerSignal) {
    if (callerSignal.aborted) {
      controller.abort(callerSignal.reason);
    } else {
      callerSignal.addEventListener("abort", onCallerAbort, { once: true });
    }
  }

  const timer =
    timeoutMs > 0
      ? setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, timeoutMs)
      : null;

  let response: Response;
  try {
    response = await fetch(url, {
      ...restInit,
      headers,
      body: requestBody,
      signal: controller.signal,
    });
  } catch (error) {
    if (timedOut) {
      throw new BackendApiError(
        "timeout",
        "Yêu cầu tới máy chủ quá thời gian chờ. Vui lòng thử lại.",
        { cause: error },
      );
    }
    throw new BackendApiError(
      "network",
      "Không thể kết nối tới máy chủ backend. Vui lòng kiểm tra mạng và thử lại.",
      { cause: error },
    );
  } finally {
    if (timer) clearTimeout(timer);
    if (callerSignal) {
      callerSignal.removeEventListener("abort", onCallerAbort);
    }
  }

  if (!response.ok) {
    let errorPayload: unknown;
    const rawText = await response.text().catch(() => "");
    if (rawText) {
      try {
        errorPayload = JSON.parse(rawText) as unknown;
      } catch {
        errorPayload = rawText;
      }
    }

    const fallbackMessage =
      response.status === 401
        ? "Phiên đăng nhập không hợp lệ hoặc đã hết hạn."
        : `Máy chủ trả về lỗi HTTP ${response.status}.`;
    const message = extractErrorMessage(errorPayload, fallbackMessage);

    throw new BackendApiError(
      response.status === 401 ? "unauthenticated" : "http",
      message,
      { status: response.status, details: errorPayload },
    );
  }

  if (parseAs === "void" || response.status === 204) {
    return undefined as T;
  }

  if (parseAs === "text") {
    return (await response.text()) as T;
  }

  if (parseAs === "blob") {
    return (await response.blob()) as T;
  }

  const text = await response.text();
  if (!text) {
    return undefined as T;
  }

  try {
    return JSON.parse(text) as T;
  } catch (error) {
    throw new BackendApiError(
      "invalid_response",
      "Phản hồi từ máy chủ không đúng định dạng JSON.",
      { status: response.status, details: text, cause: error },
    );
  }
}

// Đọc Supabase access token hiện tại trên trình duyệt để đính kèm vào header Authorization: Bearer.
export async function getBrowserAccessToken(): Promise<string | null> {
  const client = browserClient();
  if (!client) return null;
  const { data, error } = await client.auth.getSession();
  if (error) return null;
  return data.session?.access_token ?? null;
}

// Gọi endpoint NestJS từ Client Component và tự động gắn Authorization: Bearer từ phiên Supabase.
export async function fetchBackendWithBrowserAuth<T = unknown>(
  path: string,
  options: BrowserAuthFetchOptions = {},
): Promise<T> {
  const { requireAuth = true, ...fetchOptions } = options;
  const accessToken = await getBrowserAccessToken();

  if (requireAuth && !accessToken) {
    throw new BackendApiError(
      "unauthenticated",
      "Vui lòng đăng nhập trước khi thực hiện thao tác này.",
      { status: 401 },
    );
  }

  return backendFetch<T>(path, {
    ...fetchOptions,
    accessToken,
  });
}
