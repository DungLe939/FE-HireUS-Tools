import { Suspense } from "react";
import { AppShellPanel } from "@/components/shell/app-shell";
import { VmiWorkspaceClient } from "./VmiWorkspaceClient";
import styles from "./vmi.module.css";

// Tiêu đề trang cho phân hệ Luyện phỏng vấn giọng nói trong khung (app)/.
export const metadata = { title: "Luyện phỏng vấn" };

// Trang chính phân hệ Voice Mock Interview (/vmi), dùng khung AppShell của route group (app)/ và bố cục List + Detail.
export default function VmiPage() {
  return (
    <Suspense
      fallback={
        <AppShellPanel>
          <div className={styles.skeleton} />
        </AppShellPanel>
      }
    >
      <VmiWorkspaceClient />
    </Suspense>
  );
}
