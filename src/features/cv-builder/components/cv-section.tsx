import type { ReactNode } from "react";
import styles from "@/features/cv-builder/styles/cv-templates.module.css";

interface CvSectionProps {
  title: string;
  children: ReactNode;
}

export function CvSection({ title, children }: CvSectionProps) {
  return (
    <section className={styles.documentSection}>
      <h4 className={styles.documentSectionTitle}>{title}</h4>
      <div className={styles.documentSectionBody}>{children}</div>
    </section>
  );
}
