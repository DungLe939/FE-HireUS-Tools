import Link from "next/link";
import type { MouseEvent } from "react";
import { cvBuilderMessages } from "@/features/cv-builder/i18n/vi";
import styles from "@/features/cv-builder/styles/cv-builder.module.css";

type WorkspaceNavIconName = "cv" | "match" | "interview" | "jobs";

interface CvBuilderSidebarProps {
  showSections?: boolean;
  onDashboardNavigationAttempt?: (event: MouseEvent<HTMLAnchorElement>) => void;
}

// Vẽ icon nét đơn cho thanh điều hướng mà không thêm thư viện chỉ dùng cho sidebar.
function WorkspaceNavIcon({ name }: { name: WorkspaceNavIconName }) {
  return (
    <svg aria-hidden="true" className={styles.sidebarIcon} fill="none" focusable="false" viewBox="0 0 24 24">
      {name === "cv" ? (
        <>
          <path d="M6 3.75h8l4 4v12.5H6z" />
          <path d="M14 3.75v4h4M9 12h6M9 15.5h6" />
        </>
      ) : null}
      {name === "match" ? (
        <>
          <circle cx="10" cy="10" r="5.75" />
          <circle cx="10" cy="10" r="2" />
          <path d="m14.25 14.25 5 5" />
        </>
      ) : null}
      {name === "interview" ? (
        <>
          <rect x="8" y="3.5" width="8" height="12" rx="4" />
          <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5m-3 0h6" />
        </>
      ) : null}
      {name === "jobs" ? (
        <>
          <rect x="3.75" y="7.5" width="16.5" height="12" rx="2" />
          <path d="M8.5 7.5v-2h7v2M4 12h16m-9 0v2h2v-2" />
        </>
      ) : null}
    </svg>
  );
}

// Dùng chung thanh nav mô phỏng cho Dashboard và Editor, giữ liên kết quay về Dashboard thật.
export function CvBuilderSidebar({
  showSections = false,
  onDashboardNavigationAttempt,
}: CvBuilderSidebarProps) {
  const messages = cvBuilderMessages.sidebar;
  const items: { id: WorkspaceNavIconName; label: string }[] = [
    { id: "cv", label: messages.cvBuilder },
    { id: "match", label: messages.jobMatching },
    { id: "interview", label: messages.interview },
    { id: "jobs", label: messages.jobTracking },
  ];
  const cvSections = [
    { id: "personal-info-heading", label: cvBuilderMessages.editor.sections.personalInfo },
    { id: "summary-heading", label: cvBuilderMessages.editor.sections.summary },
    { id: "education-heading", label: cvBuilderMessages.editor.collections.education.title },
    { id: "experience-heading", label: cvBuilderMessages.editor.collections.experience.title },
    { id: "projects-heading", label: cvBuilderMessages.editor.collections.projects.title },
    { id: "skills-heading", label: cvBuilderMessages.editor.collections.skills.title },
    { id: "links-heading", label: cvBuilderMessages.editor.collections.links.title },
  ];

  return (
    <aside className={styles.navigationReserve}>
      <div className={styles.sidebarBrand}>{cvBuilderMessages.header.brand}</div>
      <nav className={styles.sidebarNavigation} aria-label={messages.navigationLabel}>
        <p className={styles.sidebarSectionLabel}>{messages.sectionLabel}</p>
        <ul className={styles.sidebarList}>
          {items.map((item) => (
            <li key={item.id}>
              {item.id === "cv" ? (
                <Link
                  className={styles.sidebarNavItem}
                  href="/cv-builder"
                  aria-current="page"
                  aria-label={item.label}
                  onClick={onDashboardNavigationAttempt}
                >
                  <WorkspaceNavIcon name={item.id} />
                  <span className={styles.sidebarItemLabel}>{item.label}</span>
                </Link>
              ) : (
                <span className={`${styles.sidebarNavItem} ${styles.sidebarNavItemMuted}`}>
                  <WorkspaceNavIcon name={item.id} />
                  <span className={styles.sidebarItemLabel}>{item.label}</span>
                </span>
              )}
            </li>
          ))}
        </ul>
      </nav>
      {showSections ? (
        <nav className={styles.sidebarSectionNavigation} aria-label={messages.cvSectionsLabel}>
          <p className={styles.sidebarSectionLabel}>{messages.cvSectionsLabel}</p>
          <ul className={styles.sidebarSectionList}>
            {cvSections.map((section) => (
              <li key={section.id}>
                <a href={`#${section.id}`}>{section.label}</a>
              </li>
            ))}
          </ul>
        </nav>
      ) : null}
    </aside>
  );
}
