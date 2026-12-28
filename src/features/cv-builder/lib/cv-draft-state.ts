import type { CvDocument, CvTemplateId } from "@/features/cv-builder/types/cv-document";

// Tạo dấu vân tay từ nội dung và mẫu để so sánh trạng thái mà không mutate dữ liệu.
export function getCvDraftFingerprint(
  document: CvDocument,
  selectedTemplate: CvTemplateId,
): string {
  return JSON.stringify({ document, selectedTemplate });
}

// Chụp bản sao document và template tại thời điểm bấm Lưu để thao tác bất đồng bộ không bị mutate.
export function createCvDraftSnapshot(
  document: CvDocument,
  selectedTemplate: CvTemplateId,
): { document: CvDocument; selectedTemplate: CvTemplateId; fingerprint: string } {
  const snapshotDocument = JSON.parse(JSON.stringify(document)) as CvDocument;
  return {
    document: snapshotDocument,
    selectedTemplate,
    fingerprint: getCvDraftFingerprint(snapshotDocument, selectedTemplate),
  };
}

// Xác định thay đổi chưa lưu bằng cách so sánh với mốc khởi tạo của bản nháp.
export function isCvDraftDirty(
  initialFingerprint: string,
  document: CvDocument,
  selectedTemplate: CvTemplateId,
): boolean {
  return initialFingerprint !== getCvDraftFingerprint(document, selectedTemplate);
}

// Cho phép rời workspace khi CV sạch hoặc người dùng đã xác nhận bỏ thay đổi chưa lưu.
export function canLeaveCvDraft(isDirty: boolean, userConfirmedDiscard: boolean): boolean {
  return !isDirty || userConfirmedDiscard;
}

// Cảnh báo khi rời trang đầy đủ; trình duyệt sẽ tự chọn nội dung hộp thoại.
export function registerBeforeUnloadWarning(
  target: Pick<Window, "addEventListener" | "removeEventListener">,
  isDirty: boolean,
): () => void {
  if (!isDirty) {
    return () => undefined;
  }

  // Ngăn đóng tab hoặc tải lại khi bản nháp khác dữ liệu khởi tạo.
  const handleBeforeUnload = (event: BeforeUnloadEvent) => {
    event.preventDefault();
    event.returnValue = "";
  };

  target.addEventListener("beforeunload", handleBeforeUnload);

  return () => target.removeEventListener("beforeunload", handleBeforeUnload);
}
