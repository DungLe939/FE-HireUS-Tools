import { CvSection } from "@/features/cv-builder/components/cv-section";
import { getSafeExternalHref } from "@/features/cv-builder/lib/cv-validation";
import { getCvPreviewContent } from "@/features/cv-builder/lib/cv-document-utils";
import { cvBuilderMessages } from "@/features/cv-builder/i18n/vi";
import type { CvDocument } from "@/features/cv-builder/types/cv-document";
import styles from "@/features/cv-builder/styles/cv-templates.module.css";

interface CvTemplateProps {
  document: CvDocument;
}

export function EngineeringProjectFocusedTemplate({ document }: CvTemplateProps) {
  const { personalInfo } = document;
  const { contacts, education, experience, projects, skills, links } =
    getCvPreviewContent(document);

  return (
    <article
      className={`${styles.paper} ${styles.engineeringFocused}`}
      aria-label={cvBuilderMessages.templates.engineeringProjectFocused.documentLabel}
    >
      <header className={styles.engineeringHeader}>
        <div className={styles.engineeringHeaderLine}>
          <p className={styles.documentEyebrow}>
            {cvBuilderMessages.templates.engineeringProjectFocused.documentEyebrow}
          </p>
          <span className={styles.engineeringHeaderRule} aria-hidden="true" />
        </div>
        <h3 className={styles.documentName}>
          {personalInfo.fullName.trim() || cvBuilderMessages.document.namePlaceholder}
        </h3>
        {personalInfo.headline.trim() ? (
          <p className={styles.documentHeadline}>{personalInfo.headline}</p>
        ) : null}
        {contacts.length > 0 ? (
          <ul
            className={styles.contactList}
            aria-label={cvBuilderMessages.document.contactLabel}
          >
            {contacts.map((contact) => (
              <li key={contact.id}>{contact.value}</li>
            ))}
          </ul>
        ) : null}
      </header>

      {document.summary.trim() ? (
        <CvSection title={cvBuilderMessages.document.engineeringSummary}>
          <p className={styles.documentParagraph}>{document.summary}</p>
        </CvSection>
      ) : null}

      {projects.length > 0 ? (
        <CvSection title={cvBuilderMessages.document.engineeringProjects}>
          <ul className={styles.entryList}>
            {projects.map((item) => (
              <li className={styles.documentEntry} key={item.id}>
                <div className={styles.entryHeading}>
                  <h5 className={styles.entryTitle}>
                    {item.name || cvBuilderMessages.document.projectPlaceholder}
                  </h5>
                  {item.technologies.trim() ? (
                    <span className={styles.entryPeriod}>{item.technologies}</span>
                  ) : null}
                </div>
                {item.description.trim() ? (
                  <p className={styles.documentParagraph}>{item.description}</p>
                ) : null}
              </li>
            ))}
          </ul>
        </CvSection>
      ) : null}

      {experience.length > 0 ? (
        <CvSection title={cvBuilderMessages.document.experience}>
          <ul className={styles.entryList}>
            {experience.map((item) => (
              <li className={styles.documentEntry} key={item.id}>
                <div className={styles.entryHeading}>
                  <div>
                    {item.role.trim() ? (
                      <h5 className={styles.entryTitle}>{item.role}</h5>
                    ) : null}
                    {item.organization.trim() ? (
                      <p className={styles.entryOrganization}>{item.organization}</p>
                    ) : null}
                  </div>
                  {item.period.trim() ? (
                    <span className={styles.entryPeriod}>{item.period}</span>
                  ) : null}
                </div>
                {item.description.trim() ? (
                  <p className={styles.documentParagraph}>{item.description}</p>
                ) : null}
              </li>
            ))}
          </ul>
        </CvSection>
      ) : null}

      {skills.length > 0 ? (
        <CvSection title={cvBuilderMessages.document.engineeringSkills}>
          <ul className={styles.skillList}>
            {skills.map((item) => (
              <li className={styles.skillItem} key={item.id}>
                {item.name}
              </li>
            ))}
          </ul>
        </CvSection>
      ) : null}

      {education.length > 0 ? (
        <CvSection title={cvBuilderMessages.document.education}>
          <ul className={styles.entryList}>
            {education.map((item) => (
              <li className={styles.documentEntry} key={item.id}>
                <div className={styles.entryHeading}>
                  <div>
                    {item.program.trim() ? (
                      <h5 className={styles.entryTitle}>{item.program}</h5>
                    ) : null}
                    {item.school.trim() ? (
                      <p className={styles.entryOrganization}>{item.school}</p>
                    ) : null}
                  </div>
                  {item.period.trim() ? (
                    <span className={styles.entryPeriod}>{item.period}</span>
                  ) : null}
                </div>
                {item.details.trim() ? (
                  <p className={styles.documentParagraph}>{item.details}</p>
                ) : null}
              </li>
            ))}
          </ul>
        </CvSection>
      ) : null}

      {links.length > 0 ? (
        <CvSection title={cvBuilderMessages.document.links}>
          <ul className={styles.linkList}>
            {links.map((item) => {
              const safeHref = getSafeExternalHref(item.url);
              const label = item.label.trim() || item.url;

              return (
                <li key={item.id}>
                  {safeHref ? (
                    <a href={safeHref} target="_blank" rel="noopener noreferrer">
                      {label}
                    </a>
                  ) : (
                    <span>{label}</span>
                  )}
                </li>
              );
            })}
          </ul>
        </CvSection>
      ) : null}
    </article>
  );
}
