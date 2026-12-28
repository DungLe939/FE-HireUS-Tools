import type { CvDocument } from "@/features/cv-builder/types/cv-document";
import { createDemoCv } from "@/features/cv-builder/data/demo-cv";
import { createEmptyCv } from "@/features/cv-builder/data/empty-cv";
import { hasCvDocumentData } from "@/features/cv-builder/lib/cv-document-utils";

export type CvStartingPoint = "empty" | "example";

export interface CvStartingPointReplacement {
  startingPoint: CvStartingPoint;
  document: CvDocument;
}

// Tách CV ví dụ khỏi Profile Auto-fill để fixture minh họa không nhận dữ liệu tài khoản.
export function createCvFromStartingPoint(
  startingPoint: CvStartingPoint,
): CvDocument {
  return startingPoint === "example" ? createDemoCv() : createEmptyCv();
}

// Chỉ tạo document thay thế sau khi người dùng xác nhận mất nội dung hiện tại.
export function resolveCvStartingPointReplacement(
  currentDocument: CvDocument,
  currentStartingPoint: CvStartingPoint,
  nextStartingPoint: CvStartingPoint,
  confirmReplacement: () => boolean,
): CvStartingPointReplacement | null {
  const hasCurrentData = hasCvDocumentData(currentDocument);

  if (currentStartingPoint === nextStartingPoint && !hasCurrentData) {
    return null;
  }

  if (hasCurrentData && !confirmReplacement()) {
    return null;
  }

  return {
    startingPoint: nextStartingPoint,
    document: createCvFromStartingPoint(nextStartingPoint),
  };
}
