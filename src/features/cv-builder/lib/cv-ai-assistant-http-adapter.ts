import type {
  AccessTokenOptions,
  AuthSessionContext,
  SessionExpiredContext,
} from "@/lib/auth/auth-session";
import { executeAuthenticatedFetch } from "@/lib/auth/authenticated-fetch";
import {
  CvAiAssistantHttpError,
  CvAiConnectionError,
  CvAiInvalidResponseError,
  CvAiRequestTimeoutError,
  type CvAiAssistantAdapter,
} from "@/features/cv-builder/lib/cv-ai-assistant-adapter";
import type { CvAiAssistantRequest } from "@/features/cv-builder/lib/cv-ai-assistant";

/** Cho phép kiểm thử timeout, xác thực Supabase JWT và response giả mà không gửi request ra mạng. */
export interface CvAiAssistantHttpAdapterOptions {
  baseUrl?: string;
  timeoutMs?: number;
  fetcher?: typeof fetch;
  getAccessToken?: (options?: AccessTokenOptions) => Promise<string | null>;
  onUnauthorized?: (context?: SessionExpiredContext) => void;
  getSessionContext?: () => AuthSessionContext;
  expectedAccountEpoch?: number;
  expectedUserId?: string | null;
}

// Chỉ giữ các mã lỗi được Backend công bố trong contract SeekerBot.
const SAFE_BACKEND_CODES = new Set([
  "VALIDATION_ERROR",
  "UNAUTHENTICATED",
  "FORBIDDEN",
  "SEEKERBOT_RATE_LIMITED",
  "SEEKERBOT_PROVIDER_AUTH_FAILED",
  "SEEKERBOT_PROVIDER_ACCESS_DENIED",
  "SEEKERBOT_PROVIDER_INSUFFICIENT_BALANCE",
  "SEEKERBOT_PROVIDER_INVALID_REQUEST",
  "SEEKERBOT_PROVIDER_INVALID_RESPONSE",
  "SEEKERBOT_PROVIDER_UNAVAILABLE",
  "SEEKERBOT_PROVIDER_RATE_LIMITED",
  "SEEKERBOT_PROVIDER_TIMEOUT",
  "INTERNAL_ERROR",
  "SERVICE_UNAVAILABLE",
  "REQUEST_ERROR",
]);

// Chỉ cho phép field và mã constraint thuộc DTO; mọi giá trị request đều bị loại bỏ.
const SAFE_VALIDATION_FIELDS = new Set([
  "mode",
  "targetType",
  "target",
  "target.section",
  "target.itemId",
  "target.field",
  "prompt",
  "context",
]);
const SAFE_VALIDATION_CONSTRAINTS = new Set([
  "isDefined",
  "isIn",
  "isObject",
  "isString",
  "maxLength",
  "minLength",
  "nestedValidation",
  "whitelistValidation",
]);

// Chỉ dựng chẩn đoán từ allowlist, kể cả khi Backend trả details lồng nhau.
function collectSafeValidationFields(details: unknown[], parentField = ""): string[] {
  return details.flatMap((detail) => {
    if (typeof detail !== "object" || detail === null || Array.isArray(detail)) {
      return [];
    }

    const item = detail as Record<string, unknown>;
    const rawField =
      typeof item.field === "string"
        ? item.field
        : typeof item.property === "string"
          ? item.property
          : "";
    const field =
      rawField.includes(".") || !parentField ? rawField : `${parentField}.${rawField}`;
    const constraints = Array.isArray(item.constraints)
      ? item.constraints.filter(
          (constraint): constraint is string =>
            typeof constraint === "string" && SAFE_VALIDATION_CONSTRAINTS.has(constraint),
        )
      : [];
    const current = SAFE_VALIDATION_FIELDS.has(field)
      ? [`${field}${constraints.length ? ` (${constraints.join(", ")})` : ""}`]
      : [];
    const children = Array.isArray(item.children)
      ? collectSafeValidationFields(item.children, field)
      : [];

    return [...current, ...children];
  });
}

/** Chọn thông báo tiếng Việt theo contract, gồm lỗi DeepSeek đã lọc; không dùng message thô. */
function getSafeBackendMessage(status: number, code: string): string {
  if (code === "VALIDATION_ERROR" || status === 400) {
    return "Yêu cầu SeekerBot chưa hợp lệ. Hãy kiểm tra nội dung rồi thử lại.";
  }
  if (code === "UNAUTHENTICATED" || status === 401) {
    return "Backend chưa xác thực được phiên hiện tại. Hãy đăng nhập lại rồi thử lại.";
  }
  if (code === "FORBIDDEN" || status === 403) {
    return "Tài khoản hiện tại chưa được phép dùng SeekerBot.";
  }
  if (code === "SEEKERBOT_RATE_LIMITED" || status === 429) {
    return "SeekerBot đang giới hạn số yêu cầu. Hãy chờ một lúc rồi thử lại.";
  }
  if (code === "SEEKERBOT_PROVIDER_AUTH_FAILED") {
    return "DeepSeek chưa xác thực được API key. Hãy kiểm tra key trong cấu hình Backend.";
  }
  if (code === "SEEKERBOT_PROVIDER_ACCESS_DENIED") {
    return "DeepSeek từ chối quyền truy cập. Hãy kiểm tra quyền của API key.";
  }
  if (code === "SEEKERBOT_PROVIDER_INSUFFICIENT_BALANCE") {
    return "Tài khoản DeepSeek không đủ số dư để xử lý yêu cầu. CV vẫn được giữ nguyên.";
  }
  if (code === "SEEKERBOT_PROVIDER_INVALID_REQUEST") {
    return "DeepSeek không chấp nhận model hoặc tham số yêu cầu. Hãy kiểm tra cấu hình rồi thử lại.";
  }
  if (code === "SEEKERBOT_PROVIDER_INVALID_RESPONSE") {
    return "Dịch vụ AI trả phản hồi không đúng định dạng. CV vẫn được giữ nguyên.";
  }
  if (code === "SEEKERBOT_PROVIDER_RATE_LIMITED") {
    return "Dịch vụ AI đang giới hạn yêu cầu. Hãy chờ một lúc rồi thử lại.";
  }
  if (code === "SEEKERBOT_PROVIDER_TIMEOUT") {
    return "Dịch vụ AI phản hồi quá thời gian chờ. CV vẫn được giữ nguyên.";
  }
  if (status === 502 || status === 503 || code === "SEEKERBOT_PROVIDER_UNAVAILABLE") {
    return "Dịch vụ AI hiện chưa khả dụng. CV vẫn được giữ nguyên.";
  }
  if (status === 504) {
    return "Dịch vụ AI phản hồi quá thời gian chờ. CV vẫn được giữ nguyên.";
  }
  return "Backend SeekerBot không thể xử lý yêu cầu này. CV vẫn được giữ nguyên.";
}

/** Lọc code và tên field; chỉ hiện chẩn đoán validation trong môi trường development. */
function readSafeBackendError(value: unknown): {
  code: string;
  validationFields: string[];
} {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { code: "", validationFields: [] };
  }

  const body = value as Record<string, unknown>;
  const rawCode = typeof body.code === "string" ? body.code : "";
  const code = SAFE_BACKEND_CODES.has(rawCode) ? rawCode : "";
  const rawDetails = Array.isArray(body.details) ? body.details : [];
  const validationFields =
    process.env.NODE_ENV === "development"
      ? Array.from(new Set(collectSafeValidationFields(rawDetails)))
      : [];

  return { code, validationFields };
}

/** Tạo adapter HTTP tới NestJS, không gửi credential AI hoặc toàn bộ CvDocument. */
export function createCvAiAssistantHttpAdapter(
  options: CvAiAssistantHttpAdapterOptions = {},
): CvAiAssistantAdapter {
  const baseUrl =
    options.baseUrl ??
    process.env.NEXT_PUBLIC_API_BASE_URL ??
    "http://localhost:3001";
  const timeoutMs = options.timeoutMs ?? 35_000;
  const fetcher = options.fetcher ?? fetch;

  return {
    /** Gửi đúng payload contract và phân biệt lỗi HTTP, mạng, timeout lẫn ranh giới tài khoản. */
    async suggest(request: CvAiAssistantRequest, signal: AbortSignal): Promise<unknown> {
      if (signal.aborted) {
        throw new Error("Yêu cầu SeekerBot đã bị hủy.");
      }

      // Payload tổng thể không có mode hoặc target; payload field giữ nguyên contract hiện hữu.
      const prompt =
        request.targetType === "general"
          ? request.prompt.trim()
          : request.prompt?.trim() ||
            (request.mode === "star"
              ? "Viết lại mô tả theo cấu trúc STAR, không thêm dữ kiện mới."
              : "Đưa ra gợi ý cải thiện mục CV này, không thêm dữ kiện mới.");
      const payload =
        request.targetType === "general"
          ? { prompt, context: { ...request.context } }
          : {
              mode: request.mode,
              targetType: request.targetType,
              target: request.target,
              prompt,
              context: { ...request.context },
            };
      const endpoint =
        request.targetType === "general" ? "/api/v1/seekerbot/advice" : "/api/v1/seekerbot/suggestions";

      const fetchResult = await executeAuthenticatedFetch({
        url: baseUrl.replace(/\/+$/, "") + endpoint,
        method: "POST",
        body: payload,
        timeoutMs,
        fetcher,
        signal,
        requireAuth: false,
        auth: {
          getAccessToken: options.getAccessToken,
          onUnauthorized: options.onUnauthorized,
          getSessionContext: options.getSessionContext,
          expectedAccountEpoch: options.expectedAccountEpoch,
          expectedUserId: options.expectedUserId,
        },
      });

      if (fetchResult.status === "aborted" || fetchResult.status === "stale-session") {
        throw new Error("Yêu cầu SeekerBot đã bị hủy.");
      }
      if (fetchResult.status === "timeout") {
        throw new CvAiRequestTimeoutError();
      }
      if (fetchResult.status === "network-error" || fetchResult.status === "missing-token") {
        throw new CvAiConnectionError();
      }

      const response = fetchResult.response;
      if (!response.ok) {
        let errorBody: unknown;
        try {
          errorBody = await response.json();
        } catch {
          if (signal.aborted) {
            throw new Error("Yêu cầu SeekerBot đã bị hủy.");
          }
        }
        const safeError = readSafeBackendError(errorBody);
        const code = safeError.code || `HTTP_${response.status}`;
        throw new CvAiAssistantHttpError(
          response.status,
          code,
          safeError.validationFields,
          getSafeBackendMessage(response.status, safeError.code),
        );
      }

      try {
        return await response.json();
      } catch {
        if (signal.aborted) {
          throw new Error("Yêu cầu SeekerBot đã bị hủy.");
        }
        throw new CvAiInvalidResponseError();
      }
    },
  };
}
