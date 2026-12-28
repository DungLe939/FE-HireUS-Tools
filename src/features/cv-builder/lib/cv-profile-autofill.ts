import { createEmptyCv } from "@/features/cv-builder/data/empty-cv";
import { validateCvDocument } from "@/features/cv-builder/lib/cv-validation";
import type { CvDocument } from "@/features/cv-builder/types/cv-document";
import type { CvProfileData, CvProfileField } from "@/features/cv-builder/types/cv-profile";

// Tập trung mapping đã biết; location và các mục nội dung khác chờ schema Profile được xác nhận.
export const CV_PROFILE_FIELD_MAPPING = [
  { profileField: "fullName", cvField: "fullName" },
  { profileField: "email", cvField: "email" },
  { profileField: "phone", cvField: "phone" },
] as const satisfies ReadonlyArray<{
  profileField: CvProfileField;
  cvField: CvProfileField;
}>;

// Kết quả giữ rõ số field được điền để UI chỉ thông báo khi thực sự có thay đổi.
export interface CvProfileAutoFillResult {
  document: CvDocument;
  filledFields: CvProfileField[];
}

// Chỉ lấy chuỗi từ payload không tin cậy; field sai kiểu bị bỏ qua độc lập với field khác.
export function parseCvProfileData(value: unknown): CvProfileData | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }

  const candidate = value as Record<string, unknown>;
  const profile: CvProfileData = {};
  const validationDocument = createEmptyCv();

  for (const mapping of CV_PROFILE_FIELD_MAPPING) {
    const fieldValue = candidate[mapping.profileField];
    if (typeof fieldValue === "string") {
      profile[mapping.profileField] = fieldValue;
      validationDocument.personalInfo[mapping.cvField] = fieldValue;
    }
  }

  // Dùng validation hiện có để loại riêng field sai định dạng, không chặn các field Profile còn hợp lệ.
  const profileErrors = validateCvDocument(validationDocument);
  for (const mapping of CV_PROFILE_FIELD_MAPPING) {
    const fieldValue = profile[mapping.profileField];
    if (
      !fieldValue?.trim() ||
      profileErrors[mapping.cvField]
    ) {
      delete profile[mapping.profileField];
    }
  }

  return profile;
}

// Điền các trường Profile hợp lệ vào ô trống, đồng thời giữ nguyên mọi dữ liệu CV khác.
export function applyProfileToEmptyCvFields(
  document: CvDocument,
  profile: CvProfileData,
  protectedFields: readonly CvProfileField[] = [],
): CvProfileAutoFillResult {
  const profileCandidate = createEmptyCv();

  for (const mapping of CV_PROFILE_FIELD_MAPPING) {
    const value = profile[mapping.profileField];
    if (typeof value === "string") {
      profileCandidate.personalInfo[mapping.cvField] = value;
    }
  }

  const profileErrors = validateCvDocument(profileCandidate);
  const protectedFieldSet = new Set(protectedFields);
  const filledFields: CvProfileField[] = [];
  let nextDocument = document;
  let nextPersonalInfo = document.personalInfo;

  for (const mapping of CV_PROFILE_FIELD_MAPPING) {
    const profileValue = profile[mapping.profileField];
    const currentValue = document.personalInfo[mapping.cvField];

    if (
      typeof profileValue !== "string" ||
      !profileValue.trim() ||
      currentValue.trim() ||
      protectedFieldSet.has(mapping.cvField) ||
      profileErrors[mapping.cvField]
    ) {
      continue;
    }

    if (nextDocument === document) {
      nextPersonalInfo = { ...document.personalInfo };
      nextDocument = { ...document, personalInfo: nextPersonalInfo };
    }

    nextPersonalInfo[mapping.cvField] = profileValue;
    filledFields.push(mapping.cvField);
  }

  return { document: nextDocument, filledFields };
}
