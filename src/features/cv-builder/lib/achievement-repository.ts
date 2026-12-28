import type { GitHubRepositorySource } from "@/features/cv-builder/lib/github-repository-adapter";
import {
  ACHIEVEMENT_ITEM_TYPES,
  ACHIEVEMENT_LIMITS,
  ACHIEVEMENT_SOURCE_TYPES,
  type AchievementCreateInput,
  type AchievementItemType,
  type AchievementListFilter,
  type AchievementPatchInput,
  type AchievementRecord,
  type AchievementSourceType,
} from "@/features/cv-builder/types/achievement";

export type AchievementRepositoryErrorCode =
  | "unavailable"
  | "unauthenticated"
  | "not-found"
  | "corrupt-data"
  | "invalid-data"
  | "conflict"
  | "read-failed"
  | "write-failed"
  | "quota-exceeded";

const ITEM_TYPE_SET = new Set<string>(ACHIEVEMENT_ITEM_TYPES);
const SOURCE_TYPE_SET = new Set<string>(ACHIEVEMENT_SOURCE_TYPES);
const CALENDAR_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const HTTP_URL_PATTERN = /^https?:\/\/[^\s/?#]+([/?#][^\s]*)?$/i;

// Lỗi có mã ổn định để giao diện phân biệt phiên hết hạn, lỗi dữ liệu, không tìm thấy hoặc dịch vụ không khả dụng.
export class AchievementRepositoryError extends Error {
  // Giữ mã lỗi ổn định để UI hiển thị đúng thông báo và nút thử lại phù hợp.
  constructor(
    public readonly code: AchievementRepositoryErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "AchievementRepositoryError";
  }
}

// Hợp đồng frontend cho Achievement Library dùng chung giữa HTTP Repository thật và Development Storage.
export interface AchievementRepository {
  list(filter?: AchievementListFilter): Promise<AchievementRecord[]>;
  get(id: string): Promise<AchievementRecord>;
  create(input: AchievementCreateInput): Promise<AchievementRecord>;
  update(id: string, input: AchievementPatchInput): Promise<AchievementRecord>;
  delete(id: string): Promise<void>;
  clearDevelopmentData(): Promise<void>;
}

// Kiểm tra ngày lịch YYYY-MM-DD có tồn tại thật trên lịch UTC (chặn ngày sai như 2026-02-30).
export function isValidCalendarDate(value: unknown): value is string {
  if (typeof value !== "string") {
    return false;
  }
  const match = CALENDAR_DATE_PATTERN.exec(value);
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

// Kiểm tra URL http/https hợp lệ theo cùng chuẩn contract achievements-v1.md.
export function isValidAchievementHttpUrl(value: string): boolean {
  const trimmed = value.trim();
  if (
    !trimmed ||
    trimmed.length > ACHIEVEMENT_LIMITS.githubRepoUrlMaxLength ||
    !HTTP_URL_PATTERN.test(trimmed)
  ) {
    return false;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

// Đếm số Unicode code points để đồng bộ với length() trong PostgreSQL và Array.from() của Backend.
export function countUnicodeCodePoints(value: string): number {
  return Array.from(value).length;
}

// Cắt chuỗi an toàn theo số Unicode code points tối đa để không cắt đôi cặp surrogate emoji.
function sliceByCodePoints(value: string, maxCodePoints: number): string {
  const points = Array.from(value);
  return points.length <= maxCodePoints ? value : points.slice(0, maxCodePoints).join("");
}

// Kiểm tra trường itemType hợp lệ khi có mặt.
export function isAchievementItemType(value: unknown): value is AchievementItemType {
  return typeof value === "string" && ITEM_TYPE_SET.has(value);
}

// Kiểm tra trường sourceType hợp lệ khi có mặt.
export function isAchievementSourceType(value: unknown): value is AchievementSourceType {
  return typeof value === "string" && SOURCE_TYPE_SET.has(value);
}

// Kiểm tra cấu trúc bản ghi thành tựu; hỗ trợ cả record tối giản cục bộ lẫn record đầy đủ từ Backend.
export function isAchievementRecord(value: unknown): value is AchievementRecord {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const item = value as Record<string, unknown>;
  if (
    typeof item.id !== "string" ||
    item.id.trim().length === 0 ||
    typeof item.title !== "string" ||
    item.title.trim().length === 0 ||
    typeof item.description !== "string"
  ) {
    return false;
  }

  if (
    item.itemType !== undefined &&
    item.itemType !== null &&
    !isAchievementItemType(item.itemType)
  ) {
    return false;
  }
  if (item.sourceType !== undefined && !isAchievementSourceType(item.sourceType)) {
    return false;
  }
  if (
    item.githubRepoUrl !== undefined &&
    item.githubRepoUrl !== null &&
    typeof item.githubRepoUrl !== "string"
  ) {
    return false;
  }
  if (
    item.repoDescriptionRaw !== undefined &&
    item.repoDescriptionRaw !== null &&
    typeof item.repoDescriptionRaw !== "string"
  ) {
    return false;
  }
  if (item.role !== undefined && item.role !== null && typeof item.role !== "string") {
    return false;
  }
  if (
    item.techStack !== undefined &&
    (!Array.isArray(item.techStack) || !item.techStack.every((entry) => typeof entry === "string"))
  ) {
    return false;
  }
  if (
    item.personalContribution !== undefined &&
    item.personalContribution !== null &&
    typeof item.personalContribution !== "string"
  ) {
    return false;
  }
  if (
    item.startDate !== undefined &&
    item.startDate !== null &&
    !isValidCalendarDate(item.startDate)
  ) {
    return false;
  }
  if (
    item.endDate !== undefined &&
    item.endDate !== null &&
    !isValidCalendarDate(item.endDate)
  ) {
    return false;
  }
  if (
    item.createdAt !== undefined &&
    (typeof item.createdAt !== "string" || Number.isNaN(Date.parse(item.createdAt)))
  ) {
    return false;
  }
  if (
    item.updatedAt !== undefined &&
    (typeof item.updatedAt !== "string" || Number.isNaN(Date.parse(item.updatedAt)))
  ) {
    return false;
  }

  return true;
}

// Chuẩn hóa và kiểm tra chuỗi nullable; chuỗi chỉ có khoảng trắng sẽ chuẩn hóa thành null.
function normalizeNullableTextInput(
  value: unknown,
  field: string,
  maxCodePoints: number,
): string | null {
  if (value === null) {
    return null;
  }
  if (typeof value !== "string") {
    throw new AchievementRepositoryError("invalid-data", `Trường ${field} không hợp lệ.`);
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  if (countUnicodeCodePoints(trimmed) > maxCodePoints) {
    throw new AchievementRepositoryError(
      "invalid-data",
      `Trường ${field} vượt quá giới hạn ${maxCodePoints} ký tự.`,
    );
  }
  return trimmed;
}

// Chuẩn hóa và kiểm tra URL GitHub nullable; chuỗi rỗng trở thành null, URL sai bị từ chối rõ ràng.
function normalizeGithubUrlInput(value: unknown): string | null {
  if (value === null) {
    return null;
  }
  if (typeof value !== "string") {
    throw new AchievementRepositoryError("invalid-data", "Đường dẫn GitHub không hợp lệ.");
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  if (!isValidAchievementHttpUrl(trimmed)) {
    throw new AchievementRepositoryError(
      "invalid-data",
      "Đường dẫn GitHub phải là URL http hoặc https hợp lệ.",
    );
  }
  return trimmed;
}

// Chuẩn hóa mảng techStack: không cho phép null, trim từng mục, loại trùng giữ nguyên thứ tự.
function normalizeTechStackInput(value: unknown): string[] {
  if (!Array.isArray(value)) {
    throw new AchievementRepositoryError("invalid-data", "Danh sách techStack không hợp lệ.");
  }
  const seen = new Set<string>();
  const normalized: string[] = [];

  for (const item of value) {
    if (typeof item !== "string") {
      throw new AchievementRepositoryError("invalid-data", "Tên công nghệ trong techStack phải là chuỗi.");
    }
    const trimmed = item.trim();
    if (!trimmed) {
      throw new AchievementRepositoryError("invalid-data", "Tên công nghệ trong techStack không được rỗng.");
    }
    if (countUnicodeCodePoints(trimmed) > ACHIEVEMENT_LIMITS.techStackItemMaxCodePoints) {
      throw new AchievementRepositoryError(
        "invalid-data",
        `Mỗi mục techStack tối đa ${ACHIEVEMENT_LIMITS.techStackItemMaxCodePoints} ký tự.`,
      );
    }
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      normalized.push(trimmed);
    }
  }

  if (normalized.length > ACHIEVEMENT_LIMITS.techStackMaxItems) {
    throw new AchievementRepositoryError(
      "invalid-data",
      `Danh sách techStack tối đa ${ACHIEVEMENT_LIMITS.techStackMaxItems} mục.`,
    );
  }

  return normalized;
}

// Chuẩn hóa trường ngày YYYY-MM-DD hoặc null.
function normalizeNullableDateInput(value: unknown, field: string): string | null {
  if (value === null) {
    return null;
  }
  if (!isValidCalendarDate(value)) {
    throw new AchievementRepositoryError(
      "invalid-data",
      `Trường ${field} phải có định dạng ngày YYYY-MM-DD hợp lệ.`,
    );
  }
  return value;
}

// Kiểm tra ràng buộc chéo giữa sourceType/githubRepoUrl và thứ tự startDate/endDate.
export function assertAchievementCrossFieldRules(input: {
  sourceType?: AchievementSourceType;
  githubRepoUrl?: string | null;
  startDate?: string | null;
  endDate?: string | null;
}): void {
  if (input.sourceType === "github" && !input.githubRepoUrl) {
    throw new AchievementRepositoryError(
      "invalid-data",
      "Thành tựu nhập từ GitHub bắt buộc phải có githubRepoUrl.",
    );
  }
  if (
    input.startDate !== undefined &&
    input.startDate !== null &&
    input.endDate !== undefined &&
    input.endDate !== null &&
    input.endDate < input.startDate
  ) {
    throw new AchievementRepositoryError(
      "invalid-data",
      "Ngày kết thúc không được nhỏ hơn ngày bắt đầu.",
    );
  }
}

// Kiểm tra và chuẩn hóa payload tạo mới thành tựu theo contract Backend; từ chối null ở trường non-nullable.
export function validateAchievementInput(
  input: AchievementCreateInput,
): AchievementCreateInput & { title: string; description: string } {
  if (typeof input.title !== "string" || !input.title.trim()) {
    throw new AchievementRepositoryError("invalid-data", "Tiêu đề thành tựu không được để trống.");
  }
  const title = input.title.trim();
  if (countUnicodeCodePoints(title) > ACHIEVEMENT_LIMITS.titleMaxCodePoints) {
    throw new AchievementRepositoryError(
      "invalid-data",
      `Tiêu đề thành tựu không được vượt quá ${ACHIEVEMENT_LIMITS.titleMaxCodePoints} ký tự.`,
    );
  }

  const rawDescription = input.description === undefined ? "" : input.description;
  if (typeof rawDescription !== "string") {
    throw new AchievementRepositoryError("invalid-data", "Mô tả thành tựu không hợp lệ.");
  }
  const description = rawDescription.trim();
  if (countUnicodeCodePoints(description) > ACHIEVEMENT_LIMITS.descriptionMaxCodePoints) {
    throw new AchievementRepositoryError(
      "invalid-data",
      `Mô tả thành tựu không được vượt quá ${ACHIEVEMENT_LIMITS.descriptionMaxCodePoints} ký tự.`,
    );
  }

  const normalized: AchievementCreateInput & { title: string; description: string } = {
    title,
    description,
  };

  if (input.itemType !== undefined) {
    if (input.itemType !== null && !isAchievementItemType(input.itemType)) {
      throw new AchievementRepositoryError("invalid-data", "Loại thành tựu không hợp lệ.");
    }
    normalized.itemType = input.itemType;
  }

  if (input.sourceType !== undefined) {
    if (!isAchievementSourceType(input.sourceType)) {
      throw new AchievementRepositoryError("invalid-data", "Nguồn thành tựu không hợp lệ.");
    }
    normalized.sourceType = input.sourceType;
  }

  if (input.githubRepoUrl !== undefined) {
    normalized.githubRepoUrl = normalizeGithubUrlInput(input.githubRepoUrl);
  }
  if (input.repoDescriptionRaw !== undefined) {
    normalized.repoDescriptionRaw = normalizeNullableTextInput(
      input.repoDescriptionRaw,
      "repoDescriptionRaw",
      ACHIEVEMENT_LIMITS.repoDescriptionRawMaxCodePoints,
    );
  }
  if (input.role !== undefined) {
    normalized.role = normalizeNullableTextInput(
      input.role,
      "role",
      ACHIEVEMENT_LIMITS.roleMaxCodePoints,
    );
  }
  if (input.techStack !== undefined) {
    normalized.techStack = normalizeTechStackInput(input.techStack);
  }
  if (input.personalContribution !== undefined) {
    normalized.personalContribution = normalizeNullableTextInput(
      input.personalContribution,
      "personalContribution",
      ACHIEVEMENT_LIMITS.personalContributionMaxCodePoints,
    );
  }
  if (input.startDate !== undefined) {
    normalized.startDate = normalizeNullableDateInput(input.startDate, "startDate");
  }
  if (input.endDate !== undefined) {
    normalized.endDate = normalizeNullableDateInput(input.endDate, "endDate");
  }

  assertAchievementCrossFieldRules({
    sourceType: normalized.sourceType ?? "manual",
    githubRepoUrl: normalized.githubRepoUrl ?? null,
    startDate: normalized.startDate ?? null,
    endDate: normalized.endDate ?? null,
  });

  return normalized;
}

// Chuẩn hóa payload PATCH: chỉ giữ trường được sửa, từ chối {} và từ chối null vào trường non-nullable.
export function validateAchievementPatchInput(
  input: AchievementPatchInput,
): AchievementPatchInput {
  const changes: AchievementPatchInput = {};

  if (input.title !== undefined) {
    if (typeof input.title !== "string" || !input.title.trim()) {
      throw new AchievementRepositoryError("invalid-data", "Tiêu đề thành tựu không được để trống.");
    }
    const title = input.title.trim();
    if (countUnicodeCodePoints(title) > ACHIEVEMENT_LIMITS.titleMaxCodePoints) {
      throw new AchievementRepositoryError(
        "invalid-data",
        `Tiêu đề thành tựu không được vượt quá ${ACHIEVEMENT_LIMITS.titleMaxCodePoints} ký tự.`,
      );
    }
    changes.title = title;
  }

  if (input.description !== undefined) {
    if (typeof input.description !== "string") {
      throw new AchievementRepositoryError("invalid-data", "Mô tả thành tựu không hợp lệ.");
    }
    const description = input.description.trim();
    if (countUnicodeCodePoints(description) > ACHIEVEMENT_LIMITS.descriptionMaxCodePoints) {
      throw new AchievementRepositoryError(
        "invalid-data",
        `Mô tả thành tựu không được vượt quá ${ACHIEVEMENT_LIMITS.descriptionMaxCodePoints} ký tự.`,
      );
    }
    changes.description = description;
  }

  if (input.itemType !== undefined) {
    if (input.itemType !== null && !isAchievementItemType(input.itemType)) {
      throw new AchievementRepositoryError("invalid-data", "Loại thành tựu không hợp lệ.");
    }
    changes.itemType = input.itemType;
  }

  if (input.sourceType !== undefined) {
    if (!isAchievementSourceType(input.sourceType)) {
      throw new AchievementRepositoryError("invalid-data", "Nguồn thành tựu không hợp lệ.");
    }
    changes.sourceType = input.sourceType;
  }

  if (input.githubRepoUrl !== undefined) {
    changes.githubRepoUrl = normalizeGithubUrlInput(input.githubRepoUrl);
  }
  if (input.repoDescriptionRaw !== undefined) {
    changes.repoDescriptionRaw = normalizeNullableTextInput(
      input.repoDescriptionRaw,
      "repoDescriptionRaw",
      ACHIEVEMENT_LIMITS.repoDescriptionRawMaxCodePoints,
    );
  }
  if (input.role !== undefined) {
    changes.role = normalizeNullableTextInput(
      input.role,
      "role",
      ACHIEVEMENT_LIMITS.roleMaxCodePoints,
    );
  }
  if (input.techStack !== undefined) {
    changes.techStack = normalizeTechStackInput(input.techStack);
  }
  if (input.personalContribution !== undefined) {
    changes.personalContribution = normalizeNullableTextInput(
      input.personalContribution,
      "personalContribution",
      ACHIEVEMENT_LIMITS.personalContributionMaxCodePoints,
    );
  }
  if (input.startDate !== undefined) {
    changes.startDate = normalizeNullableDateInput(input.startDate, "startDate");
  }
  if (input.endDate !== undefined) {
    changes.endDate = normalizeNullableDateInput(input.endDate, "endDate");
  }

  if (Object.keys(changes).length === 0) {
    throw new AchievementRepositoryError("invalid-data", "Cần ít nhất một trường dữ liệu để cập nhật.");
  }

  assertAchievementCrossFieldRules({
    sourceType: changes.sourceType,
    githubRepoUrl: changes.githubRepoUrl,
    startDate: changes.startDate,
    endDate: changes.endDate,
  });

  return changes;
}

// Tạo payload PATCH chỉ chứa các trường thực sự thay đổi trên form tối giản; tuyệt đối không ghi đè metadata ẩn.
export function buildAchievementFormPatch(
  original: AchievementRecord,
  formValues: { title: string; description: string },
): AchievementPatchInput {
  const nextTitle = formValues.title.trim();
  const nextDescription = formValues.description.trim();
  const patch: AchievementPatchInput = {};

  if (nextTitle !== original.title) {
    patch.title = nextTitle;
  }
  if (nextDescription !== original.description) {
    patch.description = nextDescription;
  }

  return patch;
}

// Ánh xạ repository GitHub sang payload tạo Achievement theo đúng contract và quy tắc BR-CV-06.
// Tuyệt đối không tự sao chép mô tả hoặc README của repository thành personalContribution khi chưa xác nhận.
export function createGitHubAchievementInput(
  repository: GitHubRepositorySource,
  options?: {
    title?: string;
    description?: string;
    role?: string | null;
    techStack?: string[];
    personalContribution?: string | null;
    contributionConfirmed?: boolean;
    startDate?: string | null;
    endDate?: string | null;
  },
): AchievementCreateInput {
  const rawSegments: string[] = [];
  if (typeof repository.description === "string" && repository.description.trim()) {
    rawSegments.push(repository.description.trim());
  }
  if (repository.readme.status === "available" && repository.readme.content.trim()) {
    rawSegments.push(repository.readme.content.trim());
  }
  const combinedRaw = rawSegments.join("\n\n").trim();
  const repoDescriptionRaw = combinedRaw
    ? sliceByCodePoints(combinedRaw, ACHIEVEMENT_LIMITS.repoDescriptionRawMaxCodePoints)
    : null;

  const confirmedContribution =
    options?.contributionConfirmed === true &&
    typeof options.personalContribution === "string" &&
    options.personalContribution.trim().length > 0
      ? options.personalContribution.trim()
      : null;

  return validateAchievementInput({
    title: options?.title?.trim() || repository.name,
    description: options?.description ?? "",
    itemType: "project",
    sourceType: "github",
    githubRepoUrl: repository.htmlUrl,
    repoDescriptionRaw,
    role: options?.role ?? null,
    techStack: options?.techStack ?? [],
    personalContribution: confirmedContribution,
    startDate: options?.startDate ?? null,
    endDate: options?.endDate ?? null,
  });
}

// Ánh xạ lỗi repository sang khóa để UI hiển thị câu chữ đã bản địa hóa.
export function getAchievementRepositoryErrorCode(
  error: unknown,
): AchievementRepositoryErrorCode {
  return error instanceof AchievementRepositoryError ? error.code : "unavailable";
}
