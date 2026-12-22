import type {
  AccessTokenOptions,
  AuthSessionContext,
  SessionExpiredContext,
} from "@/lib/auth/auth-session";
import { executeAuthenticatedFetch } from "@/lib/auth/authenticated-fetch";
import {
  AchievementRepositoryError,
  isAchievementItemType,
  isAchievementSourceType,
  isValidCalendarDate,
  validateAchievementInput,
  validateAchievementPatchInput,
  type AchievementRepository,
} from "@/features/cv-builder/lib/achievement-repository";
import type {
  AchievementCreateInput,
  AchievementListFilter,
  AchievementPatchInput,
  AchievementRecord,
} from "@/features/cv-builder/types/achievement";

export interface AchievementHttpRepositoryOptions {
  baseUrl?: string;
  timeoutMs?: number;
  fetcher?: typeof fetch;
  getAccessToken: (options?: AccessTokenOptions) => Promise<string | null>;
  onUnauthorized?: (context?: SessionExpiredContext) => void;
  getSessionContext?: () => AuthSessionContext;
  expectedAccountEpoch?: number;
  expectedUserId?: string | null;
}

// Đọc chuỗi nullable đúng kiểu từ response JSON của Backend.
function readNullableStringField(value: unknown): string | null | undefined {
  if (value === null || typeof value === "string") {
    return value;
  }
  return undefined;
}

// Kiểm tra và ánh xạ đầy đủ 14 trường theo contract AchievementRecordResponse trong achievements-v1.md.
function mapApiRecordToAchievementRecord(raw: unknown): AchievementRecord {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new AchievementRepositoryError("corrupt-data", "Dữ liệu thành tựu từ Backend không hợp lệ.");
  }

  const candidate = raw as Record<string, unknown>;
  const id = candidate.id;
  const title = candidate.title;
  const description = candidate.description;
  const itemType = candidate.itemType;
  const sourceType = candidate.sourceType;
  const githubRepoUrl = readNullableStringField(candidate.githubRepoUrl);
  const repoDescriptionRaw = readNullableStringField(candidate.repoDescriptionRaw);
  const role = readNullableStringField(candidate.role);
  const techStack = candidate.techStack;
  const personalContribution = readNullableStringField(candidate.personalContribution);
  const startDate = candidate.startDate;
  const endDate = candidate.endDate;
  const createdAt = candidate.createdAt;
  const updatedAt = candidate.updatedAt;

  if (
    typeof id !== "string" ||
    !id ||
    typeof title !== "string" ||
    !title.trim() ||
    typeof description !== "string" ||
    (itemType !== null && !isAchievementItemType(itemType)) ||
    !isAchievementSourceType(sourceType) ||
    githubRepoUrl === undefined ||
    repoDescriptionRaw === undefined ||
    role === undefined ||
    !Array.isArray(techStack) ||
    !techStack.every((entry) => typeof entry === "string") ||
    personalContribution === undefined ||
    (startDate !== null && !isValidCalendarDate(startDate)) ||
    (endDate !== null && !isValidCalendarDate(endDate)) ||
    typeof createdAt !== "string" ||
    Number.isNaN(Date.parse(createdAt)) ||
    typeof updatedAt !== "string" ||
    Number.isNaN(Date.parse(updatedAt))
  ) {
    throw new AchievementRepositoryError(
      "corrupt-data",
      "Dữ liệu thành tựu từ Backend không đúng contract v1.",
    );
  }

  return {
    id,
    title,
    description,
    itemType,
    sourceType,
    githubRepoUrl,
    repoDescriptionRaw,
    role,
    techStack: [...techStack],
    personalContribution,
    startDate,
    endDate,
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

// Ánh xạ HTTP status + mã lỗi Backend sang AchievementRepositoryErrorCode ổn định cho UI.
function mapHttpFailureToAchievementError(
  status: number,
  body: unknown,
): AchievementRepositoryError {
  const code = readBackendErrorCode(body);

  if (status === 401 || code === "UNAUTHENTICATED") {
    return new AchievementRepositoryError(
      "unauthenticated",
      "Phiên đăng nhập đã hết hạn hoặc không hợp lệ.",
    );
  }
  if (status === 404 || code === "ACHIEVEMENT_NOT_FOUND") {
    return new AchievementRepositoryError(
      "not-found",
      "Không tìm thấy mục thành tựu thuộc tài khoản hiện tại.",
    );
  }
  if (status === 400 || code === "VALIDATION_ERROR") {
    return new AchievementRepositoryError(
      "invalid-data",
      "Dữ liệu thành tựu chưa hợp lệ theo quy chuẩn lưu trữ.",
    );
  }
  if (status >= 500 || code === "ACHIEVEMENT_STORAGE_UNAVAILABLE") {
    return new AchievementRepositoryError(
      "unavailable",
      "Dịch vụ Achievement Library tạm thời không khả dụng.",
    );
  }

  return new AchievementRepositoryError(
    "unavailable",
    "Không thể xử lý yêu cầu Achievement Library lúc này.",
  );
}

// Repository gọi trực tiếp REST API /api/v1/achievements kèm Bearer token; tuyệt đối không fallback sang localStorage.
export function createHttpAchievementRepository(
  options: AchievementHttpRepositoryOptions,
): AchievementRepository {
  const baseUrl = (
    options.baseUrl ??
    process.env.NEXT_PUBLIC_API_BASE_URL ??
    "http://localhost:3001"
  ).replace(/\/+$/, "");
  const timeoutMs = options.timeoutMs ?? 15_000;
  const fetcher = options.fetcher ?? fetch;

  // Gửi request đã gắn phiên tài khoản; refresh tối đa 1 lần khi 401 và không retry thao tác ghi khi lỗi mạng.
  async function requestWithAuth(
    path: string,
    init: { method: "GET" | "POST" | "PATCH" | "DELETE"; body?: unknown },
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
      throw new AchievementRepositoryError(
        "unauthenticated",
        fetchResult.status === "missing-token"
          ? "Cần đăng nhập để truy cập Achievement Library."
          : "Phiên đăng nhập đã hết hạn hoặc đã chuyển tài khoản.",
      );
    }

    if (
      fetchResult.status === "aborted" ||
      fetchResult.status === "timeout" ||
      fetchResult.status === "network-error"
    ) {
      throw new AchievementRepositoryError(
        "unavailable",
        "Không thể kết nối máy chủ Achievement Library.",
      );
    }

    const response = fetchResult.response;
    if (!response.ok) {
      const errorBody = await response.json().catch(() => null);
      throw mapHttpFailureToAchievementError(response.status, errorBody);
    }

    return response;
  }

  return {
    // Lấy danh sách thành tựu thuộc tài khoản hiện tại, hỗ trợ bộ lọc itemType và sourceType.
    async list(filter?: AchievementListFilter): Promise<AchievementRecord[]> {
      const searchParams = new URLSearchParams();
      if (filter?.itemType !== undefined) {
        searchParams.set("itemType", filter.itemType);
      }
      if (filter?.sourceType !== undefined) {
        searchParams.set("sourceType", filter.sourceType);
      }
      const query = searchParams.toString();
      const response = await requestWithAuth(
        `/api/v1/achievements${query ? `?${query}` : ""}`,
        { method: "GET" },
      );

      const payload = (await response.json().catch(() => null)) as { items?: unknown } | null;
      if (!payload || !Array.isArray(payload.items)) {
        throw new AchievementRepositoryError(
          "corrupt-data",
          "Danh sách Achievement Library trả về không đúng định dạng.",
        );
      }

      return payload.items.map(mapApiRecordToAchievementRecord);
    },

    // Đọc chi tiết một mục thành tựu theo UUID thuộc quyền sở hữu người dùng hiện tại.
    async get(id: string): Promise<AchievementRecord> {
      const response = await requestWithAuth(
        `/api/v1/achievements/${encodeURIComponent(id)}`,
        { method: "GET" },
      );
      const payload = await response.json().catch(() => null);
      return mapApiRecordToAchievementRecord(payload);
    },

    // Tạo mới mục thành tựu; không gửi id/userId/ownerId để server cấp và khóa sở hữu qua JWT.
    async create(input: AchievementCreateInput): Promise<AchievementRecord> {
      const validInput = validateAchievementInput(input);
      const response = await requestWithAuth("/api/v1/achievements", {
        method: "POST",
        body: validInput,
      });
      const payload = await response.json().catch(() => null);
      return mapApiRecordToAchievementRecord(payload);
    },

    // Cập nhật từng phần chỉ những trường được sửa; không gửi null vào trường non-nullable và không gửi {}.
    async update(id: string, input: AchievementPatchInput): Promise<AchievementRecord> {
      const validPatch = validateAchievementPatchInput(input);
      const response = await requestWithAuth(
        `/api/v1/achievements/${encodeURIComponent(id)}`,
        {
          method: "PATCH",
          body: validPatch,
        },
      );
      const payload = await response.json().catch(() => null);
      return mapApiRecordToAchievementRecord(payload);
    },

    // Xóa mục thành tựu; HTTP 204 No Content trả về rỗng nên tuyệt đối không parse JSON.
    async delete(id: string): Promise<void> {
      await requestWithAuth(`/api/v1/achievements/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
    },

    // Không cho phép xóa localStorage từ HTTP Repository.
    async clearDevelopmentData(): Promise<void> {
      throw new AchievementRepositoryError(
        "unavailable",
        "Không hỗ trợ xóa dữ liệu cục bộ ở chế độ tài khoản.",
      );
    },
  };
}

