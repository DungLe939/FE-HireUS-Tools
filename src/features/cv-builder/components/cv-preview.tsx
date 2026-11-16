import { EngineeringProjectFocusedTemplate } from "@/features/cv-builder/components/templates/engineering-project-focused-template";
import { ModernCleanTemplate } from "@/features/cv-builder/components/templates/modern-clean-template";
import type { CvDocument, CvTemplateId } from "@/features/cv-builder/types/cv-document";
import styles from "@/features/cv-builder/styles/cv-builder.module.css";

interface CvPreviewProps {
  document: CvDocument;
  selectedTemplate: CvTemplateId;
}

export function CvPreview({ document, selectedTemplate }: CvPreviewProps) {
  return (
    <div className={styles.previewStage}>
      {selectedTemplate === "engineering-project-focused" ? (
        <EngineeringProjectFocusedTemplate document={document} />
      ) : (
        <ModernCleanTemplate document={document} />
      )}
    </div>
  );
}
