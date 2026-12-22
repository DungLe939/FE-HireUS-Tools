import { EngineeringProjectFocusedTemplate } from "@/features/cv-builder/components/templates/engineering-project-focused-template";
import { HarvardClassicTemplate } from "@/features/cv-builder/components/templates/harvard-classic-template";
import { ModernCleanTemplate } from "@/features/cv-builder/components/templates/modern-clean-template";
import { cvBuilderMessages } from "@/features/cv-builder/i18n/vi";
import templateStyles from "@/features/cv-builder/styles/cv-templates.module.css";
import type { CvTemplateId } from "@/features/cv-builder/types/cv-document";
import type { CvTemplateDefinition } from "@/features/cv-builder/types/cv-template";

// Tập trung renderer, tên hiển thị và class mẫu để mọi chế độ render chọn nhất quán.
export const cvTemplateRegistry: Record<CvTemplateId, CvTemplateDefinition> = {
  "modern-clean": {
    id: "modern-clean",
    name: cvBuilderMessages.templates.modernClean.name,
    className: templateStyles.modernClean,
    Component: ModernCleanTemplate,
  },
  "engineering-project-focused": {
    id: "engineering-project-focused",
    name: cvBuilderMessages.templates.engineeringProjectFocused.name,
    className: templateStyles.engineeringFocused,
    Component: EngineeringProjectFocusedTemplate,
  },
  "harvard-classic": {
    id: "harvard-classic",
    name: cvBuilderMessages.templates.harvardClassic.name,
    className: templateStyles.harvardClassic,
    Component: HarvardClassicTemplate,
  },
};

// Trả về renderer đã đăng ký cho selector, preview trực tiếp, thumbnail và bản in.
export function getCvTemplateDefinition(templateId: CvTemplateId): CvTemplateDefinition {
  return cvTemplateRegistry[templateId];
}
