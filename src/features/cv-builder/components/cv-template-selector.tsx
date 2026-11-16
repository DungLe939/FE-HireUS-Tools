import type { CvTemplateId } from "@/features/cv-builder/types/cv-document";
import { cvBuilderMessages } from "@/features/cv-builder/i18n/vi";
import styles from "@/features/cv-builder/styles/cv-builder.module.css";

interface CvTemplateSelectorProps {
  selectedTemplate: CvTemplateId;
  onSelect: (template: CvTemplateId) => void;
}

const templates: { id: CvTemplateId; name: string; detail: string }[] = [
  {
    id: "modern-clean",
    name: cvBuilderMessages.templates.modernClean.name,
    detail: cvBuilderMessages.templates.modernClean.detail,
  },
  {
    id: "engineering-project-focused",
    name: cvBuilderMessages.templates.engineeringProjectFocused.name,
    detail: cvBuilderMessages.templates.engineeringProjectFocused.detail,
  },
];

export function CvTemplateSelector({
  selectedTemplate,
  onSelect,
}: CvTemplateSelectorProps) {
  return (
    <div
      className={styles.templateSelector}
      role="group"
      aria-label={cvBuilderMessages.preview.templateSelectorLabel}
    >
      {templates.map((template) => {
        const isSelected = selectedTemplate === template.id;

        return (
          <button
            key={template.id}
            type="button"
            className={styles.templateOption}
            aria-pressed={isSelected}
            onClick={() => onSelect(template.id)}
          >
            <span className={styles.templateOptionTopline}>
              <span className={styles.templateOptionName}>{template.name}</span>
              <span
                className={styles.templateOptionMark}
                aria-hidden="true"
              >
                {isSelected
                  ? cvBuilderMessages.templates.selected
                  : cvBuilderMessages.templates.choose}
              </span>
            </span>
            <span className={styles.templateOptionDetail}>{template.detail}</span>
          </button>
        );
      })}
    </div>
  );
}
