import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/shell/app-shell";
import { serverClient } from "@/lib/supabase/server";

// Bảo vệ mọi trang trong route group app bằng phiên Supabase đã xác minh phía server.
export default async function AppGroupLayout({ children }: { children: ReactNode }) {
  const client = await serverClient(true);
  if (!client) redirect("/login?next=%2Fdashboard");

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

  // Đặt redirect ngoài try/catch để không bắt nhầm cơ chế điều hướng nội bộ của Next.js.
  if (!authenticated) redirect("/login?next=%2Fdashboard");
  return <AppShell userEmail={userEmail}>{children}</AppShell>;
}
