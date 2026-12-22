import type { CvDocument, CvTemplateId } from "@/features/cv-builder/types/cv-document";

// Metadata nội bộ gom nội dung, mẫu và mốc thời gian của một CV đã lưu.
export interface CvRecord {
  id: string;
  name: string;
  schemaVersion?: number;
  document: CvDocument;
  selectedTemplate: CvTemplateId;
  createdAt: string;
  updatedAt: string;
}

// Metadata mẫu CV từ Backend catalog; isAtsFriendly là null khi chưa kiểm chứng ATS (PDF raster).
export interface CvTemplateCatalogItem {
  code: string;
  name: string;
  isAtsFriendly: boolean | null;
  isActive: boolean;
}
