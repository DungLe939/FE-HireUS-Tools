"use server";

import { redirect } from "next/navigation";
import { serverClient } from "./server";

// Kết thúc phiên đăng nhập trên trình duyệt hiện tại và đưa người dùng về trang đăng nhập.
export async function signOut() {
  const client = await serverClient();
  if (!client) redirect("/login?error=logout");
  const { error } = await client.auth.signOut({ scope: "local" });
  redirect(error ? "/login?error=logout" : "/login");
}
