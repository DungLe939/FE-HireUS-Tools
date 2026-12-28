import Link from "next/link";
import {
  ArrowRight,
  BriefcaseBusiness,
  CheckCircle2,
  FileText,
  Mic,
  ScanSearch,
} from "lucide-react";
import { AppShellPanel } from "@/components/shell/app-shell";
import { serverClient } from "@/lib/supabase/server";
import { dashboardContent } from "./_content/vi";
import s from "./dashboard.module.css";

// Tiêu đề trang cho không gian làm việc sau khi đăng nhập.
export const metadata = { title: dashboardContent.title };

// Ánh xạ biểu tượng lucide-react cho từng phân hệ theo đúng ID.
const MODULE_ICONS = {
  "job-matching": ScanSearch,
  "cv-builder": FileText,
  "job-tracking": BriefcaseBusiness,
  "voice-mock-interview": Mic,
} as const;

// Trang Bảng điều khiển (/dashboard): điểm vào sau khi đăng nhập từ Trang chủ, mở các phân hệ đã sẵn sàng.
export default async function DashboardPage() {
  const client = await serverClient(true);
  let userEmail: string | null = null;

  if (client) {
    try {
      const { data } = await client.auth.getUser();
      userEmail = data.user?.email ?? null;
    } catch {
      // Giữ giao diện ổn định nếu phiên đã được kiểm tra ở layout cha.
    }
  }

  return (
    <AppShellPanel>
      <header className={s.header}>
        <p className={s.sectionLabel}>{dashboardContent.sectionLabel}</p>
        <h1 className={s.title}>{dashboardContent.title}</h1>
        <p className={s.meta}>
          {dashboardContent.greetingPrefix}:{" "}
          <strong>{userEmail ?? dashboardContent.guestLabel}</strong>
        </p>
        <p className={s.intro}>{dashboardContent.description}</p>
      </header>

      <section aria-label={dashboardContent.title} className={s.grid}>
        {dashboardContent.modules.map((item) => {
          const Icon = MODULE_ICONS[item.id];
          return (
            <article
              key={item.id}
              className={
                item.active ? `${s.card} ${s.cardActive}` : s.card
              }
            >
              <div className={s.cardTop}>
                <span className={item.active ? s.iconBox : s.iconBoxMuted}>
                  <Icon size={20} aria-hidden={true} />
                </span>
                <span
                  className={
                    item.active
                      ? `${s.statusBadge} ${s.statusActive}`
                      : `${s.statusBadge} ${s.statusPending}`
                  }
                >
                  {item.active && (
                    <CheckCircle2 size={14} aria-hidden={true} />
                  )}
                  {item.active
                    ? dashboardContent.activeStatus
                    : dashboardContent.upcomingStatus}
                </span>
              </div>

              <h2 className={s.cardTitle}>{item.title}</h2>
              <p className={s.cardDesc}>{item.description}</p>

              {item.active && item.href && item.ctaLabel && (
                <div className={s.cardActions}>
                  <Link href={item.href} className={s.primaryLink}>
                    {item.ctaLabel}
                    <ArrowRight size={16} aria-hidden={true} />
                  </Link>
                </div>
              )}
            </article>
          );
        })}
      </section>
    </AppShellPanel>
  );
}
