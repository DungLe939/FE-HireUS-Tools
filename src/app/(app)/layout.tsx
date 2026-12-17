import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/shell/app-shell";
import { serverClient } from "@/lib/supabase/server";

// Layout bảo vệ chung cho toàn bộ các trang cần đăng nhập trong route group (app)/.
// Xác minh phiên bằng Supabase auth.getUser() trên server rồi bọc nội dung trong AppShell.
export default async function AppGroupLayout({
  children,
}: {
  children: ReactNode;
}) {
  const client = await serverClient(true);
  if (!client) redirect("/login");

  let userEmail: string | null = null;
  let authenticated = false;

  try {
    const { data, error } = await client.auth.getUser();
    if (!error && data.user) {
      authenticated = true;
      userEmail = data.user.email ?? null;
    }
  } catch {
    authenticated = false;
  }

  // Đặt redirect ngoài khối try/catch để không chặn cơ chế điều hướng nội bộ của Next.js.
  if (!authenticated) redirect("/login");

  return <AppShell userEmail={userEmail}>{children}</AppShell>;
}
