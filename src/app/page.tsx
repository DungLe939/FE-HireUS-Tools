import Link from "next/link";
import { AppShell } from "@/components/app-shell/AppShell";
import { MicIcon } from "@/components/vmi/VmiIcons";
import styles from "./page.module.css";

// Trang cổng nội bộ của HireUS Tools cho phép vào thẳng phân hệ Voice Mock Interview (VMI) đang triển khai.
export default function HomePage() {
  return (
    <AppShell activeSection="home">
      <main className={styles.canvas}>
        <header className={styles.header}>
          <p className={styles.sectionLabel}>(00) HIREUS TOOLS WORKSPACE</p>
          <h1 className={styles.title}>Nền tảng chuẩn bị phỏng vấn &amp; ứng tuyển CNTT</h1>
          <p className={styles.subtitle}>
            Bản giao diện sơ bộ cho phân hệ Voice Mock Interview (VMI) theo quy chuẩn Warm-Minimal SaaS.
          </p>
        </header>

        <section id="modules" className={styles.grid} aria-label="Danh sách phân hệ">
          <article className={styles.featuredCard}>
            <div className={styles.featuredGlow} aria-hidden="true" />
            <div className={styles.featuredBody}>
              <span className={styles.featuredTag}>Sẵn sàng trải nghiệm</span>
              <h2 className={styles.featuredTitle}>Voice Mock Interview (VMI)</h2>
              <p className={styles.featuredDesc}>
                Thiết lập buổi phỏng vấn Việt/Anh, kiểm tra micro real-time, hỏi đáp giọng nói kèm chỉnh sửa bản chép nháp và báo cáo chấm điểm 50/30/20.
              </p>
              <div className={styles.cardActions}>
                <Link href="/vmi" className={styles.onGradientBtn}>
                  <MicIcon size={18} />
                  <span>Mở phòng phỏng vấn VMI</span>
                </Link>
              </div>
            </div>
          </article>

          <article className={styles.placeholderCard}>
            <p className={styles.cardLabel}>(01) PHÂN HỆ KHÁC</p>
            <h2 className={styles.cardTitle}>CV Builder &amp; SeekerBot</h2>
            <p className={styles.cardDesc}>[Đang phát triển ở nhánh riêng của nhóm — chưa tích hợp vào màn hình này]</p>
          </article>

          <article className={styles.placeholderCard}>
            <p className={styles.cardLabel}>(02) PHÂN HỆ KHÁC</p>
            <h2 className={styles.cardTitle}>Job Matching &amp; Skill Gap</h2>
            <p className={styles.cardDesc}>[Đang phát triển ở nhánh riêng của nhóm — chưa tích hợp vào màn hình này]</p>
          </article>

          <article className={styles.placeholderCard}>
            <p className={styles.cardLabel}>(03) PHÂN HỆ KHÁC</p>
            <h2 className={styles.cardTitle}>Job Tracking</h2>
            <p className={styles.cardDesc}>[Đang phát triển ở nhánh riêng của nhóm — chưa tích hợp vào màn hình này]</p>
          </article>
        </section>
      </main>
    </AppShell>
  );
}
