import type { ComponentType } from "react";
import type { CvDocument, CvTemplateId } from "@/features/cv-builder/types/cv-document";

// Chia sẻ cùng hợp đồng render để preview, thumbnail và bản in luôn dùng chung khả năng liên kết.
export interface CvTemplateProps {
  document: CvDocument;
  interactiveLinks?: boolean;
}

// Mỗi mẫu khai báo component và class CSS để các bề mặt chọn cùng một renderer.
export interface CvTemplateDefinition {
  id: CvTemplateId;
  name: string;
  className: string;
  Component: ComponentType<CvTemplateProps>;
}
