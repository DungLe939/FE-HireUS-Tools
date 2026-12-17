import type { ReactNode } from "react";
import { signOut } from "@/lib/supabase/actions";
import { RailNav } from "./rail-nav";
import s from "./app-shell.module.css";

// Khung App Shell dùng chung cho mọi màn hình trong route group (app)/.
export function AppShell({
  userEmail,
  children,
}: {
  userEmail: string | null;
  children: ReactNode;
}) {
  return (
    <div className={s.frame}>
      <RailNav userEmail={userEmail} signOutAction={signOut} />
      <div className={s.workspace}>{children}</div>
    </div>
  );
}

// Khung chứa bố cục hai cột danh sách + chi tiết nối liền bằng đường kẻ hairline 1px.
export function AppShellColumns({ children }: { children: ReactNode }) {
  return <div className={s.columns}>{children}</div>;
}

// Cột danh sách (320px–420px) theo đặc tả App Shell trong ui_context.md.
export function AppShellList({ children }: { children: ReactNode }) {
  return <section className={s.listColumn}>{children}</section>;
}

// Cột chi tiết chiếm phần không gian còn lại bên phải cột danh sách.
export function AppShellDetail({ children }: { children: ReactNode }) {
  return <main className={s.detailColumn}>{children}</main>;
}

// Cột đơn toàn chiều rộng cho dashboard, bảng, biểu mẫu hoặc màn hình cài đặt.
export function AppShellPanel({ children }: { children: ReactNode }) {
  return <main className={s.panel}>{children}</main>;
}
