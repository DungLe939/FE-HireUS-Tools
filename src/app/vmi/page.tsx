import { Suspense } from "react";
import { AppShell } from "@/components/app-shell/AppShell";
import { VmiWorkspaceClient } from "./VmiWorkspaceClient";
import styles from "./vmi.module.css";

// Trang chính phân hệ Voice Mock Interview (/vmi) dùng App Shell List + Detail (VMI-F01 + VMI-F06).
export default function VmiPage() {
  return (
    <AppShell activeSection="vmi">
      <Suspense
        fallback={
          <main className={styles.singleColumn}>
            <div className={styles.skeleton} />
          </main>
        }
      >
        <VmiWorkspaceClient />
      </Suspense>
    </AppShell>
  );
}
