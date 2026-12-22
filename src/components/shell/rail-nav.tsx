"use client";

import { useEffect, type ComponentType } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useFormStatus } from "react-dom";
import { LayoutDashboard, LogOut, Mic, ScanSearch, User } from "lucide-react";
import {
  clearJobMatchingCache,
  prefetchJobMatchingWorkspace,
} from "@/app/(app)/job-matching/_lib/job-matching-cache";
import { useJobMatchingTasks } from "@/components/job-matching/background-tasks-provider";
import { shellContent } from "./shell-content";
import s from "./app-shell.module.css";

// Mô tả một mục điều hướng cấp cao nhất trong Icon Rail.
export interface RailNavItem {
  href: string;
  label: string;
  icon: ComponentType<{ size?: number; "aria-hidden"?: boolean }>;
}

// Danh sách các phân hệ đã triển khai trong route group (app)/; chỉ thêm route có thật để không tạo liên kết chết.
const RAIL_ITEMS: readonly RailNavItem[] = [
  {
    href: "/dashboard",
    label: shellContent.dashboardLabel,
    icon: LayoutDashboard,
  },
  {
    href: "/job-matching",
    label: shellContent.jobMatchingLabel,
    icon: ScanSearch,
  },
  {
    href: "/vmi",
    label: shellContent.vmiLabel,
    icon: Mic,
  },
];

// Nút đăng xuất dạng icon trong Icon Rail, tự khóa trong lúc Server Action đang chạy.
function RailSignOutButton() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      className={s.railButton}
      aria-label={
        pending ? shellContent.signingOutLabel : shellContent.signOutLabel
      }
      title={pending ? shellContent.signingOutLabel : shellContent.signOutLabel}
      disabled={pending}
      aria-busy={pending}
    >
      <LogOut size={20} aria-hidden={true} />
    </button>
  );
}

// Thanh Icon Rail 72px: đánh dấu trang hiện tại bằng aria-current="page" và gắn lối tắt tài khoản/đăng xuất.
export function RailNav({
  userEmail,
  signOutAction,
}: {
  userEmail: string | null;
  signOutAction: () => Promise<void>;
}) {
  const pathname = usePathname();
  const { activeTaskCount } = useJobMatchingTasks();
  const accountLabel = userEmail
    ? shellContent.accountWithEmail(userEmail)
    : shellContent.accountLabel;

  // Khi người dùng đứng ở trang khác (vd `/dashboard`), warm-up nhẹ dữ liệu Job Matching sau 800ms
  // để khi bấm chuyển mục thì danh sách lịch sử/CV đã sẵn sàng trong RAM cache (không chắn render trang đầu).
  useEffect(() => {
    if (!userEmail) return;
    // Bỏ qua nếu đang đứng ngay trong `/job-matching` vì workspace đã tự nạp dữ liệu riêng.
    if (pathname === "/job-matching" || pathname.startsWith("/job-matching/")) {
      return;
    }
    const timer = window.setTimeout(() => {
      void prefetchJobMatchingWorkspace(userEmail);
    }, 800);
    // Hủy timer nếu người dùng rời trang trước mốc 800ms để tránh gọi nền dư thừa.
    return () => window.clearTimeout(timer);
  }, [pathname, userEmail]);

  return (
    <aside className={s.rail}>
      <Link
        href="/"
        className={s.logoLink}
        aria-label={shellContent.homeLabel}
        title={shellContent.homeLabel}
      >
        <svg width="26" height="26" viewBox="0 0 32 32" aria-hidden="true">
          <path
            fill="currentColor"
            d="M6 2h8l-2 11h8l2-11h8l-5 28h-8l2-11h-8L9 30H1Z"
          />
        </svg>
      </Link>

      {RAIL_ITEMS.length > 0 && (
        <nav className={s.railNav} aria-label={shellContent.navLabel}>
          {RAIL_ITEMS.map(({ href, label, icon: Icon }) => {
            const active = pathname === href || pathname.startsWith(`${href}/`);
            const badgeCount = href === "/job-matching" ? activeTaskCount : 0;
            const accessibleLabel =
              badgeCount > 0
                ? `${label} (đang xử lý ${badgeCount} tiến trình)`
                : label;
            return (
              <Link
                key={href}
                href={href}
                className={s.railButton}
                aria-label={accessibleLabel}
                title={accessibleLabel}
                aria-current={active ? "page" : undefined}
                // Tải trước dữ liệu Job Matching ngay khi người dùng rê chuột hoặc focus phím vào biểu tượng.
                onMouseEnter={() => {
                  if (href === "/job-matching" && userEmail) {
                    void prefetchJobMatchingWorkspace(userEmail);
                  }
                }}
                onFocus={() => {
                  if (href === "/job-matching" && userEmail) {
                    void prefetchJobMatchingWorkspace(userEmail);
                  }
                }}
              >
                <Icon size={20} aria-hidden={true} />
                {badgeCount > 0 && (
                  <span className={s.railBadge} aria-hidden="true">
                    {badgeCount}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>
      )}

      <div className={s.railFooter}>
        <Link
          href="/login"
          className={s.railButton}
          aria-label={accountLabel}
          title={accountLabel}
          aria-current={pathname === "/login" ? "page" : undefined}
        >
          <User size={20} aria-hidden={true} />
        </Link>
        <form action={signOutAction} onSubmit={() => clearJobMatchingCache()}>
          <RailSignOutButton />
        </form>
      </div>
    </aside>
  );
}
