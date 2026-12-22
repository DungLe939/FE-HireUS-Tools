import { getCvTemplateDefinition } from "@/features/cv-builder/components/cv-template-registry";
import type { CvRecord } from "@/features/cv-builder/types/cv-record";
import styles from "@/features/cv-builder/styles/cv-builder.module.css";

// Thu nhỏ renderer hiện có và đổi anchor nội dung thành text để card Dashboard giữ anchor duy nhất.
export function CvDocumentThumbnail({ record }: { record: CvRecord }) {
  const ThumbnailTemplate = getCvTemplateDefinition(record.selectedTemplate).Component;

  return (
    <div className={styles.dashboardThumbnail} aria-hidden="true">
      <div className={styles.dashboardThumbnailDocument}>
        <ThumbnailTemplate document={record.document} interactiveLinks={false} />
      </div>
    </div>
  );
}
