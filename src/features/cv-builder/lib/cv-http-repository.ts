import type {
  AccessTokenOptions,
  AuthSessionContext,
  SessionExpiredContext,
} from "@/lib/auth/auth-session";
import { executeAuthenticatedFetch } from "@/lib/auth/authenticated-fetch";
import {
  CvRepositoryError,
  isCvDocument,
  isCvTemplateId,
  type CvRepository,
  type SaveCvOptions,
} from "@/features/cv-builder/lib/cv-repository";
import type {
  CvRecord,
  CvTemplateCatalogItem,
} from "@/features/cv-builder/types/cv-record";

export interface CvHttpRepositoryOptions {
  baseUrl?: string;
  timeoutMs?: number;
  fetcher?: typeof fetch;
  getAccessToken: (options?: AccessTokenOptions) => Promise<string | null>;
  onUnauthorized?: (context?: SessionExpiredContext) => void;
  getSessionContext?: () => AuthSessionContext;
  expectedAccountEpoch?: number;
  expectedUserId?: string | null;
}

// Chuẩn hóa bản ghi từ Backend contract cv-v1.md; giữ nguyên chuỗi updatedAt có microsecond từ PostgreSQL.
function mapApiRecordToCvRecord(raw: unknown): CvRecord {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new CvRepositoryError("corrupt-data", "Dữ liệu CV từ Backend không hợp lệ.");
  }

  const candidate = raw as Record<string, unknown>;
  const id = candidate.id;
  const title = candidate.title;
  const selectedTemplate = candidate.selectedTemplate;
  const schemaVersion = candidate.schemaVersion;
  const document = candidate.document;
  const createdAt = candidate.createdAt;
  const updatedAt = candidate.updatedAt;

  if (
    typeof id !== "string" ||
    !id ||
    typeof title !== "string" ||
    !isCvTemplateId(selectedTemplate) ||
    schemaVersion !== 1 ||
    !isCvDocument(document) ||
    typeof createdAt !== "string" ||
    Number.isNaN(Date.parse(createdAt)) ||
    typeof updatedAt !== "string" ||
    Number.isNaN(Date.parse(updatedAt))
  ) {
    throw new CvRepositoryError("corrupt-data", "Dữ liệu CV từ Backend không đúng contract v1.");
  }

  return {
    id,
    name: title,
    schemaVersion,
    document,
    selectedTemplate,
    createdAt,
    updatedAt,
  };
}

// Đọc mã lỗi nghiệp vụ an toàn từ response JSON của Backend mà không lộ SQL hoặc stack nội bộ.
function readBackendErrorCode(body: unknown): string {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return "";
  }
  const raw = (body as Record<string, unknown>).code;
  return typeof raw === "string" ? raw : "";
}

// Ánh xạ HTTP status + mã contract sang mã lỗi ổn định cho UI CV Builder.
function mapHttpFailureToRepositoryError(
  status: number,
  body: unknown,
  fallbackWrite = false,
): CvRepositoryError {
  const code = readBackendErrorCode(body);

  if (status === 401 || code === "UNAUTHENTICATED") {
    return new CvRepositoryError("unauthenticated", "Phiên đăng nhập đã hết hạn hoặc không hợp lệ.");
  }
  if (status === 409 || code === "CV_REVISION_CONFLICT") {
    return new CvRepositoryError("conflict", "CV đã được cập nhật ở một phiên hoặc tab khác.");
  }
  if (code === "CV_TEMPLATE_INVALID") {
    return new CvRepositoryError("template-invalid", "Mẫu CV không tồn tại hoặc đã ngừng kích hoạt cho lựa chọn mới.");
  }
  if (status === 404 || code === "CV_NOT_FOUND") {
    return new CvRepositoryError("not-found", "Không tìm thấy CV thuộc tài khoản hiện tại.");
  }
  if (status === 400 || code === "VALIDATION_ERROR") {
    return new CvRepositoryError("validation-error", "Dữ liệu CV chưa hợp lệ theo quy chuẩn lưu trữ.");
  }
  if (status >= 500 || code === "CV_STORAGE_UNAVAILABLE") {
    return new CvRepositoryError("unavailable", "Dịch vụ lưu trữ CV tạm thời không khả dụng.");
  }
  return new CvRepositoryError(
    fallbackWrite ? "write-failed" : "unavailable",
    "Không thể xử lý yêu cầu lưu trữ CV lúc này.",
  );
}

// Repository gọi trực tiếp REST API Backend v1 theo access token của tài khoản đang đăng nhập.
export function createHttpCvRepository(options: CvHttpRepositoryOptions): CvRepository {
  const baseUrl = (
    options.baseUrl ??
    process.env.NEXT_PUBLIC_API_BASE_URL ??
    "http://localhost:3001"
  ).replace(/\/+$/, "");
  const timeoutMs = options.timeoutMs ?? 15_000;
  const fetcher = options.fetcher ?? fetch;

  // Gửi HTTP kèm Bearer token theo đúng phiên ban đầu; refresh tối đa 1 lần khi 401 và không retry lỗi mạng.
  async function requestWithAuth(
    path: string,
    init: { method: "GET" | "POST" | "PATCH" | "DELETE"; body?: unknown },
    fallbackWrite = false,
  ): Promise<Response> {
    const fetchResult = await executeAuthenticatedFetch({
      url: `${baseUrl}${path}`,
      method: init.method,
      body: init.body,
      timeoutMs,
      fetcher,
      requireAuth: true,
      auth: {
        getAccessToken: options.getAccessToken,
        onUnauthorized: options.onUnauthorized,
        getSessionContext: options.getSessionContext,
        expectedAccountEpoch: options.expectedAccountEpoch,
        expectedUserId: options.expectedUserId,
      },
    });

    if (
      fetchResult.status === "stale-session" ||
      fetchResult.status === "missing-token" ||
      fetchResult.status === "unauthorized"
    ) {
      throw new CvRepositoryError(
        "unauthenticated",
        fetchResult.status === "missing-token"
          ? "Cần đăng nhập để thao tác với CV."
          : "Phiên đăng nhập đã hết hạn hoặc đã chuyển tài khoản.",
      );
    }

    if (
      fetchResult.status === "aborted" ||
      fetchResult.status === "timeout" ||
      fetchResult.status === "network-error"
    ) {
      throw new CvRepositoryError(
        "unavailable",
        "Không thể kết nối máy chủ lưu trữ CV. Dữ liệu đang nhập vẫn được giữ.",
      );
    }

    const response = fetchResult.response;
    if (!response.ok) {
      const errorBody = await response.json().catch(() => null);
      throw mapHttpFailureToRepositoryError(response.status, errorBody, fallbackWrite);
    }

    return response;
  }

  return {
    // Lấy catalog mẫu CV từ PostgreSQL để biết trạng thái isActive và isAtsFriendly thực tế.
    async listTemplates(activeOnly = false): Promise<CvTemplateCatalogItem[]> {
      const query = activeOnly ? "?activeOnly=true" : "?activeOnly=false";
      const response = await requestWithAuth(`/api/v1/cv-templates${query}`, { method: "GET" });
      const payload = (await response.json().catch(() => null)) as { items?: unknown } | null;
      if (!payload || !Array.isArray(payload.items)) {
        throw new CvRepositoryError("corrupt-data", "Danh mục mẫu CV trả về không hợp lệ.");
      }

      return payload.items.map((item) => {
        if (typeof item !== "object" || item === null || Array.isArray(item)) {
          throw new CvRepositoryError("corrupt-data", "Mẫu CV trong danh mục không hợp lệ.");
        }
        const row = item as Record<string, unknown>;
        if (
          typeof row.code !== "string" ||
          typeof row.name !== "string" ||
          (row.isAtsFriendly !== null && typeof row.isAtsFriendly !== "boolean") ||
          typeof row.isActive !== "boolean"
        ) {
          throw new CvRepositoryError("corrupt-data", "Thông tin mẫu CV không đúng contract.");
        }
        return {
          code: row.code,
          name: row.name,
          isAtsFriendly: row.isAtsFriendly,
          isActive: row.isActive,
        };
      });
    },

    // Lấy toàn bộ CV thuộc tài khoản đang đăng nhập (chỉ sử dụng owner từ JWT ở Backend).
    async list(): Promise<CvRecord[]> {
      const response = await requestWithAuth("/api/v1/cvs", { method: "GET" });
      const payload = (await response.json().catch(() => null)) as { items?: unknown } | null;
      if (!payload || !Array.isArray(payload.items)) {
        throw new CvRepositoryError("corrupt-data", "Danh sách CV trả về không đúng định dạng.");
      }
      return payload.items.map(mapApiRecordToCvRecord);
    },

    // Đọc chi tiết một CV từ Backend theo UUID.
    async get(id: string): Promise<CvRecord> {
      const response = await requestWithAuth(`/api/v1/cvs/${encodeURIComponent(id)}`, {
        method: "GET",
      });
      const payload = await response.json().catch(() => null);
      return mapApiRecordToCvRecord(payload);
    },

    // Tạo mới CV trên Backend; không gửi id/userId/ownerId để server tự cấp UUID và ownership.
    async create(record: CvRecord): Promise<CvRecord> {
      const response = await requestWithAuth(
        "/api/v1/cvs",
        {
          method: "POST",
          body: {
            title: record.name,
            selectedTemplate: record.selectedTemplate,
            schemaVersion: 1,
            document: record.document,
          },
        },
        true,
      );
      const payload = await response.json().catch(() => null);
      return mapApiRecordToCvRecord(payload);
    },

    // Cập nhật CV kèm chuỗi expectedUpdatedAt nguyên văn từ server để phát hiện xung đột giữa nhiều tab.
    async save(record: CvRecord, saveOptions?: SaveCvOptions): Promise<CvRecord> {
      const expectedUpdatedAt = saveOptions?.expectedUpdatedAt ?? record.updatedAt;
      const response = await requestWithAuth(
        `/api/v1/cvs/${encodeURIComponent(record.id)}`,
        {
          method: "PATCH",
          body: {
            title: record.name,
            selectedTemplate: record.selectedTemplate,
            schemaVersion: 1,
            document: record.document,
            expectedUpdatedAt,
          },
        },
        true,
      );
      const payload = await response.json().catch(() => null);
      return mapApiRecordToCvRecord(payload);
    },

    // Xóa CV sở hữu trên Backend; chỉ hoàn tất khi server trả HTTP thành công.
    async delete(id: string): Promise<void> {
      await requestWithAuth(
        `/api/v1/cvs/${encodeURIComponent(id)}`,
        { method: "DELETE" },
        true,
      );
    },

    // Không cho phép xóa localStorage từ HTTP Repository.
    async clearDevelopmentData(): Promise<void> {
      throw new CvRepositoryError("unavailable", "Không hỗ trợ xóa dữ liệu cục bộ ở chế độ tài khoản.");
    },
  };
}
