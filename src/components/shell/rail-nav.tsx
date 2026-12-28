"use client";

import type { ComponentType } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useFormStatus } from "react-dom";
import { FileText, LayoutDashboard, LogOut, Mic, ScanSearch, User } from "lucide-react";
import { useJobMatchingTasks } from "@/components/job-matching/background-tasks-provider";
import { shellContent } from "./shell-content";
import s from "./app-shell.module.css";

// Mô tả một mục điều hướng cấp cao nhất trong Icon Rail.
export interface RailNavItem {
  href: string;
  label: string;
  icon: ComponentType<{ size?: number; "aria-hidden"?: boolean }>;
}

// Chỉ đưa vào thanh điều hướng các route ứng dụng đã tồn tại và được bảo vệ.
const RAIL_ITEMS: readonly RailNavItem[] = [
  { href: "/dashboard", label: shellContent.dashboardLabel, icon: LayoutDashboard },
  { href: "/cv-builder", label: "CV Builder", icon: FileText },
  { href: "/job-matching", label: shellContent.jobMatchingLabel, icon: ScanSearch },
  { href: "/vmi", label: shellContent.vmiLabel, icon: Mic },
];

// Nút đăng xuất tự khóa trong lúc Server Action đang chạy.
function RailSignOutButton() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={s.railButton}
      aria-label={pending ? shellContent.signingOutLabel : shellContent.signOutLabel}
      title={pending ? shellContent.signingOutLabel : shellContent.signOutLabel}
      disabled={pending} aria-busy={pending}>
      <LogOut size={20} aria-hidden={true} />
    </button>
  );
}

// Thanh Icon Rail đánh dấu trang hiện tại và mở các phân hệ trong App Shell dùng chung.
export function RailNav({ userEmail, signOutAction }: { userEmail: string | null; signOutAction: () => Promise<void> }) {
  const pathname = usePathname();
  const { activeTaskCount } = useJobMatchingTasks();
  const accountLabel = userEmail ? shellContent.accountWithEmail(userEmail) : shellContent.accountLabel;

  return (
    <aside className={s.rail}>
      <Link href="/" className={s.logoLink} aria-label={shellContent.homeLabel} title={shellContent.homeLabel}>
        <svg width="26" height="26" viewBox="0 0 32 32" aria-hidden="true">
          <path fill="currentColor" d="M6 2h8l-2 11h8l2-11h8l-5 28h-8l2-11h-8L9 30H1Z" />
        </svg>
      </Link>
      <nav className={s.railNav} aria-label={shellContent.navLabel}>
        {RAIL_ITEMS.map(({ href, label, icon: Icon }) => {
          const active = pathname === href || pathname.startsWith(href + "/");
          const badgeCount = href === "/job-matching" ? activeTaskCount : 0;
          const accessibleLabel = badgeCount > 0 ? label + " (đang xử lý " + badgeCount + " tiến trình)" : label;
          return (
            <Link key={href} href={href} className={s.railButton} aria-label={accessibleLabel}
              title={accessibleLabel} aria-current={active ? "page" : undefined}>
              <Icon size={20} aria-hidden={true} />
              {badgeCount > 0 && <span className={s.railBadge} aria-hidden="true">{badgeCount}</span>}
            </Link>
          );
        })}
      </nav>
      <div className={s.railFooter}>
        <Link href="/login" className={s.railButton} aria-label={accountLabel} title={accountLabel}
          aria-current={pathname === "/login" ? "page" : undefined}>
          <User size={20} aria-hidden={true} />
        </Link>
        <form action={signOutAction}><RailSignOutButton /></form>
      </div>
    </aside>
  );
}
