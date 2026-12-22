import type { CvDocument, CvTemplateId } from "@/features/cv-builder/types/cv-document";
import type {
  CvRecord,
  CvTemplateCatalogItem,
} from "@/features/cv-builder/types/cv-record";

export type CvRepositoryErrorCode =
  | "unavailable"
  | "unauthenticated"
  | "not-found"
  | "corrupt-data"
  | "conflict"
  | "template-invalid"
  | "validation-error"
  | "write-failed";

// Lỗi có mã ổn định để UI phân biệt trạng thái chưa kết nối, hết phiên, xung đột revision và dữ liệu lỗi.
export class CvRepositoryError extends Error {
  // Giữ mã lỗi tách biệt với thông báo để UI ánh xạ trạng thái theo ngôn ngữ.
  constructor(
    public readonly code: CvRepositoryErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "CvRepositoryError";
  }
}

export interface SaveCvOptions {
  expectedUpdatedAt?: string;
}

// Hợp đồng nội bộ cho danh sách, đọc, tạo, cập nhật, xóa CV và đọc catalog template.
export interface CvRepository {
  list(): Promise<CvRecord[]>;
  get(id: string): Promise<CvRecord>;
  create(record: CvRecord): Promise<CvRecord>;
  save(record: CvRecord, options?: SaveCvOptions): Promise<CvRecord>;
  delete(id: string): Promise<void>;
  listTemplates?(activeOnly?: boolean): Promise<CvTemplateCatalogItem[]>;
  clearDevelopmentData(): Promise<void>;
}

// Cho phép đọc CV đã lưu trước khi achievements được thêm vào CvDocument.
export type LegacyCvDocument = Omit<CvDocument, "achievements">;
export type StoredCvRecord = Omit<CvRecord, "document"> & {
  document: CvDocument | LegacyCvDocument;
};

// Kiểm tra chuỗi bắt buộc trước khi dữ liệu được đưa vào editor hoặc template.
function isString(value: unknown): value is string {
  return typeof value === "string";
}

// Xác nhận từng hàng dữ liệu CV có đủ các trường chuỗi mà giao diện đang dùng.
function hasStringFields(value: unknown, fields: string[]): boolean {
  return (
    typeof value === "object" &&
    value !== null &&
    fields.every((field) => isString((value as Record<string, unknown>)[field]))
  );
}

// Xác thực các trường CV chung và cho phép reader nhận diện document legacy riêng.
function hasCvDocumentShape(value: unknown, allowLegacy: boolean): boolean {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  const candidate = value as Record<string, unknown>;
  const personalInfo = candidate.personalInfo;
  const hasArrayOf = (key: string, fields: string[]) =>
    Array.isArray(candidate[key]) &&
    (candidate[key] as unknown[]).every((item) => hasStringFields(item, fields));

  const hasCurrentAchievements = hasArrayOf("achievements", ["id", "title", "description"]);
  const isLegacyDocument = !Object.hasOwn(candidate, "achievements");

  return (
    hasStringFields(personalInfo, ["fullName", "headline", "email", "phone", "location"]) &&
    isString(candidate.summary) &&
    hasArrayOf("education", ["id", "school", "program", "period", "details"]) &&
    hasArrayOf("experience", ["id", "organization", "role", "period", "description"]) &&
    hasArrayOf("projects", ["id", "name", "technologies", "description"]) &&
    hasArrayOf("skills", ["id", "name"]) &&
    hasArrayOf("links", ["id", "label", "url"]) &&
    (hasCurrentAchievements || (allowLegacy && isLegacyDocument))
  );
}

// Kiểm tra CvDocument theo schema hiện tại; các record cũ được chuẩn hóa ở repository.
export function isCvDocument(value: unknown): value is CvDocument {
  return hasCvDocumentShape(value, false);
}

// Nhận diện record hiện tại hoặc legacy để adapter có thể thêm danh sách rỗng khi đọc.
export function isCvRecord(value: unknown): value is StoredCvRecord {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  const candidate = value as Record<string, unknown>;
  const isTemplate =
    candidate.selectedTemplate === "modern-clean" ||
    candidate.selectedTemplate === "engineering-project-focused" ||
    candidate.selectedTemplate === "harvard-classic";

  return (
    isString(candidate.id) &&
    candidate.id.length > 0 &&
    isString(candidate.name) &&
    hasCvDocumentShape(candidate.document, true) &&
    isTemplate &&
    isString(candidate.createdAt) &&
    !Number.isNaN(Date.parse(candidate.createdAt)) &&
    isString(candidate.updatedAt) &&
    !Number.isNaN(Date.parse(candidate.updatedAt))
  );
}

// Tạo thông báo ổn định theo nhóm lỗi mà không để exception từ storage lộ vào UI.
export function getCvRepositoryErrorMessage(error: unknown): CvRepositoryErrorCode {
  return error instanceof CvRepositoryError ? error.code : "unavailable";
}

// Tạo tên hiển thị tự động từ nội dung CV mà không thêm thao tác đổi tên riêng.
export function getCvRecordName(document: CvDocument): string {
  return (
    document.personalInfo.fullName.trim() ||
    document.personalInfo.headline.trim() ||
    "CV mới"
  );
}

// Giữ kiểu template trong miền CV ở một chỗ để validator dễ dùng lại.
export function isCvTemplateId(value: unknown): value is CvTemplateId {
  return (
    value === "modern-clean" ||
    value === "engineering-project-focused" ||
    value === "harvard-classic"
  );
}
