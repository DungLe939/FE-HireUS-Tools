import type { ReactNode } from "react";
import Link from "next/link";
import styles from "./AppShell.module.css";

export type AppSectionKey = "home" | "vmi" | "cv" | "matching" | "tracking";

interface AppShellProps {
  activeSection: AppSectionKey;
  children: ReactNode;
}

// Khung App Shell nối liền toàn màn hình theo ui_context.md: Icon Rail 72px bên trái + các cột nội dung ngăn cách bằng đường 1px --hairline.
export function AppShell({ activeSection, children }: AppShellProps) {
  return (
    <div className={styles.frame}>
      <nav className={styles.rail} aria-label="Điều hướng phân hệ chính">
        <Link href="/" className={styles.logoMark} aria-label="Trang chủ HireUS Tools">
          H
        </Link>

        <div className={styles.railItems}>
          <Link
            href="/vmi"
            className={`${styles.railBtn} ${activeSection === "vmi" ? styles.railBtnActive : ""}`}
            aria-label="Phỏng vấn thử bằng giọng nói (VMI)"
            aria-current={activeSection === "vmi" ? "page" : undefined}
            title="Phỏng vấn giọng nói (VMI)"
          >
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
              <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
              <line x1="12" y1="19" x2="12" y2="22" />
            </svg>
          </Link>

          <Link
            href="/#modules"
            className={`${styles.railBtn} ${activeSection === "cv" ? styles.railBtnActive : ""}`}
            aria-label="CV Builder và SeekerBot"
            title="CV Builder (phân hệ khác)"
          >
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
              <polyline points="14 2 14 8 20 8" />
              <line x1="8" y1="13" x2="16" y2="13" />
              <line x1="8" y1="17" x2="13" y2="17" />
            </svg>
          </Link>

          <Link
            href="/#modules"
            className={`${styles.railBtn} ${activeSection === "matching" ? styles.railBtnActive : ""}`}
            aria-label="Job Matching và Skill Gap"
            title="Job Matching (phân hệ khác)"
          >
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="9" />
              <circle cx="12" cy="12" r="5" />
              <circle cx="12" cy="12" r="1.5" />
            </svg>
          </Link>

          <Link
            href="/#modules"
            className={`${styles.railBtn} ${activeSection === "tracking" ? styles.railBtnActive : ""}`}
            aria-label="Job Tracking"
            title="Job Tracking (phân hệ khác)"
          >
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="3" y="4" width="18" height="16" rx="2" />
              <line x1="3" y1="10" x2="21" y2="10" />
              <line x1="9" y1="4" x2="9" y2="20" />
            </svg>
          </Link>
        </div>
      </nav>

      {children}
    </div>
  );
}
