import type { CvTemplateId } from "@/features/cv-builder/types/cv-document";
import type { CvTemplateCatalogItem } from "@/features/cv-builder/types/cv-record";
import { cvTemplateRegistry } from "@/features/cv-builder/components/cv-template-registry";
import { cvBuilderMessages } from "@/features/cv-builder/i18n/vi";
import styles from "@/features/cv-builder/styles/cv-builder.module.css";

interface CvTemplateSelectorProps {
  selectedTemplate: CvTemplateId;
  onSelect: (template: CvTemplateId) => void;
  // Catalog tùy chọn từ Backend; không hiển thị nhãn ATS khi trường isAtsFriendly còn null.
  templateCatalog?: Partial<Record<CvTemplateId, CvTemplateCatalogItem>>;
}

// Giữ lựa chọn mẫu thành dữ liệu trình bày, không thay đổi CvDocument khi người dùng đổi mẫu.
export function CvTemplateSelector({
  selectedTemplate,
  onSelect,
  templateCatalog,
}: CvTemplateSelectorProps) {
  return (
    <label className={styles.templateSelector}>
      <span>{cvBuilderMessages.preview.templateShortLabel}</span>
      <select
        className={styles.compactSelect}
        value={selectedTemplate}
        aria-label={cvBuilderMessages.preview.templateSelectorLabel}
        onChange={(event) => onSelect(event.currentTarget.value as CvTemplateId)}
      >
        {Object.values(cvTemplateRegistry).map((template) => {
          const catalogEntry = templateCatalog?.[template.id];
          const isInactive = catalogEntry ? !catalogEntry.isActive : false;
          // Chỉ khóa chọn mới mẫu đã ngừng kích hoạt; vẫn giữ tùy chọn hiện tại cho CV cũ đang mở.
          const isDisabled = isInactive && selectedTemplate !== template.id;
          const displayName = catalogEntry?.name?.trim() || template.name;

          return (
            <option key={template.id} value={template.id} disabled={isDisabled}>
              {isInactive ? `${displayName} (Ngừng chọn mới)` : displayName}
            </option>
          );
        })}
      </select>
    </label>
  );
}
