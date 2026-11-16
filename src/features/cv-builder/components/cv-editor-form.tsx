import type {
  CvDocument,
  CvFieldErrors,
  CvPersonalInfo,
  EducationItem,
  ExperienceItem,
  LinkItem,
  ProjectItem,
  SkillItem,
} from "@/features/cv-builder/types/cv-document";
import { cvBuilderMessages } from "@/features/cv-builder/i18n/vi";
import styles from "@/features/cv-builder/styles/cv-builder.module.css";

interface CvEditorFormProps {
  document: CvDocument;
  errors: CvFieldErrors;
  touchedFields: string[];
  onChange: (document: CvDocument) => void;
  onFieldBlur: (fieldName: string) => void;
}

interface TextFieldProps {
  id: string;
  label: string;
  value: string;
  placeholder?: string;
  type?: "text" | "email" | "url";
  required?: boolean;
  error?: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
}

interface TextAreaFieldProps {
  id: string;
  label: string;
  value: string;
  placeholder?: string;
  rows?: number;
  onChange: (value: string) => void;
}

function TextField({
  id,
  label,
  value,
  placeholder,
  type = "text",
  required = false,
  error,
  onChange,
  onBlur,
}: TextFieldProps) {
  const errorId = `${id}-error`;

  return (
    <div className={styles.formField}>
      <label className={styles.fieldLabel} htmlFor={id}>
        {label}
        {required ? (
          <span className={styles.requiredLabel}>
            {cvBuilderMessages.editor.required}
          </span>
        ) : null}
      </label>
      <input
        id={id}
        className={styles.textInput}
        type={type}
        value={value}
        placeholder={placeholder}
        required={required}
        aria-required={required}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        onChange={(event) => onChange(event.currentTarget.value)}
        onBlur={onBlur}
      />
      {error ? (
        <p id={errorId} className={styles.fieldError} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function TextAreaField({
  id,
  label,
  value,
  placeholder,
  rows = 3,
  onChange,
}: TextAreaFieldProps) {
  return (
    <div className={styles.formField}>
      <label className={styles.fieldLabel} htmlFor={id}>
        {label}
      </label>
      <textarea
        id={id}
        className={styles.textArea}
        value={value}
        placeholder={placeholder}
        rows={rows}
        onChange={(event) => onChange(event.currentTarget.value)}
      />
    </div>
  );
}

function createItemId(prefix: string) {
  return `${prefix}-${crypto.randomUUID()}`;
}

function updateListItem<T extends { id: string }>(
  items: T[],
  itemId: string,
  updates: Partial<T>,
) {
  return items.map((item) =>
    item.id === itemId ? { ...item, ...updates } : item,
  );
}

function removeListItem<T extends { id: string }>(items: T[], itemId: string) {
  return items.filter((item) => item.id !== itemId);
}

interface CollectionHeadingProps {
  id: string;
  title: string;
  description: string;
  addLabel: string;
  onAdd: () => void;
}

function CollectionHeading({
  id,
  title,
  description,
  addLabel,
  onAdd,
}: CollectionHeadingProps) {
  return (
    <div className={styles.collectionHeading}>
      <div>
        <h3 id={id} className={styles.sectionTitle}>
          {title}
        </h3>
        <p className={styles.sectionDescription}>{description}</p>
      </div>
      <button className={styles.addButton} type="button" onClick={onAdd}>
        <span aria-hidden="true">+</span>
        {addLabel}
      </button>
    </div>
  );
}

interface CollectionItemHeadingProps {
  title: string;
  removeLabel: string;
  onRemove: () => void;
}

function CollectionItemHeading({
  title,
  removeLabel,
  onRemove,
}: CollectionItemHeadingProps) {
  return (
    <div className={styles.collectionItemHeading}>
      <h4 className={styles.collectionItemTitle}>{title}</h4>
      <button
        className={styles.removeButton}
        type="button"
        aria-label={removeLabel}
        onClick={onRemove}
      >
        {cvBuilderMessages.editor.remove}
      </button>
    </div>
  );
}

export function CvEditorForm({
  document,
  errors,
  touchedFields,
  onChange,
  onFieldBlur,
}: CvEditorFormProps) {
  const copy = cvBuilderMessages.editor;

  function updatePersonalInfo<K extends keyof CvPersonalInfo>(
    field: K,
    value: CvPersonalInfo[K],
  ) {
    onChange({
      ...document,
      personalInfo: { ...document.personalInfo, [field]: value },
    });
  }

  function updateEducation(itemId: string, updates: Partial<EducationItem>) {
    onChange({
      ...document,
      education: updateListItem(document.education, itemId, updates),
    });
  }

  function updateExperience(itemId: string, updates: Partial<ExperienceItem>) {
    onChange({
      ...document,
      experience: updateListItem(document.experience, itemId, updates),
    });
  }

  function updateProject(itemId: string, updates: Partial<ProjectItem>) {
    onChange({
      ...document,
      projects: updateListItem(document.projects, itemId, updates),
    });
  }

  function updateSkill(itemId: string, updates: Partial<SkillItem>) {
    onChange({
      ...document,
      skills: updateListItem(document.skills, itemId, updates),
    });
  }

  function updateLink(itemId: string, updates: Partial<LinkItem>) {
    onChange({
      ...document,
      links: updateListItem(document.links, itemId, updates),
    });
  }

  function addEducation() {
    onChange({
      ...document,
      education: [
        ...document.education,
        {
          id: createItemId("education"),
          school: "",
          program: "",
          period: "",
          details: "",
        },
      ],
    });
  }

  function addExperience() {
    onChange({
      ...document,
      experience: [
        ...document.experience,
        {
          id: createItemId("experience"),
          organization: "",
          role: "",
          period: "",
          description: "",
        },
      ],
    });
  }

  function addProject() {
    onChange({
      ...document,
      projects: [
        ...document.projects,
        { id: createItemId("project"), name: "", technologies: "", description: "" },
      ],
    });
  }

  function addSkill() {
    onChange({
      ...document,
      skills: [...document.skills, { id: createItemId("skill"), name: "" }],
    });
  }

  function addLink() {
    onChange({
      ...document,
      links: [
        ...document.links,
        { id: createItemId("link"), label: "", url: "" },
      ],
    });
  }

  return (
    <form className={styles.editorForm} noValidate onSubmit={(event) => event.preventDefault()}>
      <section className={styles.formSection} aria-labelledby="personal-info-heading">
        <h3 id="personal-info-heading" className={styles.sectionTitle}>
          Thông tin cá nhân
        </h3>
        <div className={styles.formGrid}>
          <div className={styles.formFieldWide}>
            <TextField
              id="cv-full-name"
              label={copy.fields.fullName}
              value={document.personalInfo.fullName}
              placeholder={copy.fields.fullNamePlaceholder}
              required
              error={
                touchedFields.includes("fullName") ? errors.fullName : undefined
              }
              onChange={(value) => updatePersonalInfo("fullName", value)}
              onBlur={() => onFieldBlur("fullName")}
            />
          </div>
          <div className={styles.formFieldWide}>
            <TextField
              id="cv-headline"
              label={copy.fields.headline}
              value={document.personalInfo.headline}
              placeholder={copy.fields.headlinePlaceholder}
              onChange={(value) => updatePersonalInfo("headline", value)}
            />
          </div>
          <TextField
            id="cv-email"
            label={copy.fields.email}
            type="email"
            value={document.personalInfo.email}
            placeholder={copy.fields.emailPlaceholder}
            error={touchedFields.includes("email") ? errors.email : undefined}
            onChange={(value) => updatePersonalInfo("email", value)}
            onBlur={() => onFieldBlur("email")}
          />
          <TextField
            id="cv-phone"
            label={copy.fields.phone}
            value={document.personalInfo.phone}
            placeholder={copy.fields.phonePlaceholder}
            onChange={(value) => updatePersonalInfo("phone", value)}
          />
          <div className={styles.formFieldWide}>
            <TextField
              id="cv-location"
              label={copy.fields.location}
              value={document.personalInfo.location}
              placeholder={copy.fields.locationPlaceholder}
              onChange={(value) => updatePersonalInfo("location", value)}
            />
          </div>
        </div>
      </section>

      <section className={styles.formSection} aria-labelledby="summary-heading">
        <h3 id="summary-heading" className={styles.sectionTitle}>
          Giới thiệu
        </h3>
        <div className={styles.formGrid}>
          <div className={styles.formFieldWide}>
            <TextAreaField
              id="cv-summary"
              label={copy.fields.summary}
              value={document.summary}
              placeholder={copy.fields.summaryPlaceholder}
              rows={4}
              onChange={(value) => onChange({ ...document, summary: value })}
            />
          </div>
        </div>
      </section>

      <section className={styles.formSection} aria-labelledby="education-heading">
        <CollectionHeading
          id="education-heading"
          title={copy.collections.education.title}
          description={copy.collections.education.description}
          addLabel={copy.collections.education.add}
          onAdd={addEducation}
        />
        {document.education.length === 0 ? (
          <p className={styles.emptyFormHint}>{copy.collections.education.empty}</p>
        ) : null}
        <div className={styles.collectionList}>
          {document.education.map((item, index) => (
            <div className={styles.collectionItem} key={item.id}>
              <CollectionItemHeading
                title={copy.collections.education.item(index + 1)}
                removeLabel={copy.collections.education.removeItem(index + 1)}
                onRemove={() =>
                  onChange({
                    ...document,
                    education: removeListItem(document.education, item.id),
                  })
                }
              />
              <div className={styles.formGrid}>
                <TextField
                  id={`education-school-${item.id}`}
                  label={copy.fields.school}
                  value={item.school}
                  onChange={(value) => updateEducation(item.id, { school: value })}
                />
                <TextField
                  id={`education-program-${item.id}`}
                  label={copy.fields.program}
                  value={item.program}
                  onChange={(value) => updateEducation(item.id, { program: value })}
                />
                <div className={styles.formFieldWide}>
                  <TextField
                    id={`education-period-${item.id}`}
                    label={copy.fields.period}
                    value={item.period}
                    placeholder={copy.fields.educationPeriodPlaceholder}
                    onChange={(value) => updateEducation(item.id, { period: value })}
                  />
                </div>
                <div className={styles.formFieldWide}>
                  <TextAreaField
                    id={`education-details-${item.id}`}
                    label={copy.fields.extraInformation}
                    value={item.details}
                    onChange={(value) => updateEducation(item.id, { details: value })}
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className={styles.formSection} aria-labelledby="experience-heading">
        <CollectionHeading
          id="experience-heading"
          title={copy.collections.experience.title}
          description={copy.collections.experience.description}
          addLabel={copy.collections.experience.add}
          onAdd={addExperience}
        />
        {document.experience.length === 0 ? (
          <p className={styles.emptyFormHint}>{copy.collections.experience.empty}</p>
        ) : null}
        <div className={styles.collectionList}>
          {document.experience.map((item, index) => (
            <div className={styles.collectionItem} key={item.id}>
              <CollectionItemHeading
                title={copy.collections.experience.item(index + 1)}
                removeLabel={copy.collections.experience.removeItem(index + 1)}
                onRemove={() =>
                  onChange({
                    ...document,
                    experience: removeListItem(document.experience, item.id),
                  })
                }
              />
              <div className={styles.formGrid}>
                <TextField
                  id={`experience-organization-${item.id}`}
                  label={copy.fields.organization}
                  value={item.organization}
                  onChange={(value) => updateExperience(item.id, { organization: value })}
                />
                <TextField
                  id={`experience-role-${item.id}`}
                  label={copy.fields.role}
                  value={item.role}
                  onChange={(value) => updateExperience(item.id, { role: value })}
                />
                <div className={styles.formFieldWide}>
                  <TextField
                    id={`experience-period-${item.id}`}
                    label={copy.fields.period}
                    value={item.period}
                    placeholder={copy.fields.experiencePeriodPlaceholder}
                    onChange={(value) => updateExperience(item.id, { period: value })}
                  />
                </div>
                <div className={styles.formFieldWide}>
                  <TextAreaField
                    id={`experience-description-${item.id}`}
                    label={copy.fields.description}
                    value={item.description}
                    onChange={(value) => updateExperience(item.id, { description: value })}
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className={styles.formSection} aria-labelledby="projects-heading">
        <CollectionHeading
          id="projects-heading"
          title={copy.collections.projects.title}
          description={copy.collections.projects.description}
          addLabel={copy.collections.projects.add}
          onAdd={addProject}
        />
        {document.projects.length === 0 ? (
          <p className={styles.emptyFormHint}>{copy.collections.projects.empty}</p>
        ) : null}
        <div className={styles.collectionList}>
          {document.projects.map((item, index) => (
            <div className={styles.collectionItem} key={item.id}>
              <CollectionItemHeading
                title={copy.collections.projects.item(index + 1)}
                removeLabel={copy.collections.projects.removeItem(index + 1)}
                onRemove={() =>
                  onChange({
                    ...document,
                    projects: removeListItem(document.projects, item.id),
                  })
                }
              />
              <div className={styles.formGrid}>
                <div className={styles.formFieldWide}>
                  <TextField
                    id={`project-name-${item.id}`}
                    label={copy.fields.projectName}
                    value={item.name}
                    onChange={(value) => updateProject(item.id, { name: value })}
                  />
                </div>
                <div className={styles.formFieldWide}>
                  <TextField
                    id={`project-technologies-${item.id}`}
                    label={copy.fields.technologies}
                    value={item.technologies}
                    placeholder={copy.fields.technologiesPlaceholder}
                    onChange={(value) => updateProject(item.id, { technologies: value })}
                  />
                </div>
                <div className={styles.formFieldWide}>
                  <TextAreaField
                    id={`project-description-${item.id}`}
                    label={copy.fields.description}
                    value={item.description}
                    onChange={(value) => updateProject(item.id, { description: value })}
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className={styles.formSection} aria-labelledby="skills-heading">
        <CollectionHeading
          id="skills-heading"
          title={copy.collections.skills.title}
          description={copy.collections.skills.description}
          addLabel={copy.collections.skills.add}
          onAdd={addSkill}
        />
        {document.skills.length === 0 ? (
          <p className={styles.emptyFormHint}>{copy.collections.skills.empty}</p>
        ) : null}
        <div className={styles.collectionList}>
          {document.skills.map((item, index) => (
            <div className={styles.skillInputRow} key={item.id}>
              <TextField
                id={`skill-name-${item.id}`}
                label={copy.collections.skills.item(index + 1)}
                value={item.name}
                onChange={(value) => updateSkill(item.id, { name: value })}
              />
              <button
                className={styles.removeButton}
                type="button"
                aria-label={copy.collections.skills.removeItem(index + 1)}
                onClick={() =>
                  onChange({
                    ...document,
                    skills: removeListItem(document.skills, item.id),
                  })
                }
              >
                {copy.remove}
              </button>
            </div>
          ))}
        </div>
      </section>

      <section className={styles.formSection} aria-labelledby="links-heading">
        <CollectionHeading
          id="links-heading"
          title={copy.collections.links.title}
          description={copy.collections.links.description}
          addLabel={copy.collections.links.add}
          onAdd={addLink}
        />
        {document.links.length === 0 ? (
          <p className={styles.emptyFormHint}>{copy.collections.links.empty}</p>
        ) : null}
        <div className={styles.collectionList}>
          {document.links.map((item, index) => {
            const fieldName = `linkUrl:${item.id}`;
            const error = touchedFields.includes(fieldName)
              ? errors[fieldName]
              : undefined;

            return (
              <div className={styles.collectionItem} key={item.id}>
                <CollectionItemHeading
                  title={copy.collections.links.item(index + 1)}
                  removeLabel={copy.collections.links.removeItem(index + 1)}
                  onRemove={() =>
                    onChange({
                      ...document,
                      links: removeListItem(document.links, item.id),
                    })
                  }
                />
                <div className={styles.formGrid}>
                  <TextField
                    id={`link-label-${item.id}`}
                    label={copy.fields.linkLabel}
                    value={item.label}
                    placeholder={copy.fields.linkLabelPlaceholder}
                    onChange={(value) => updateLink(item.id, { label: value })}
                  />
                  <TextField
                    id={`link-url-${item.id}`}
                    label={copy.fields.linkUrl}
                    type="url"
                    value={item.url}
                    placeholder={copy.fields.linkUrlPlaceholder}
                    error={error}
                    onChange={(value) => updateLink(item.id, { url: value })}
                    onBlur={() => onFieldBlur(fieldName)}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </form>
  );
}
