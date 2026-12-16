"use server";

import { vi } from "../vi";
import { redirect } from "next/navigation";
import { serverClient } from "@/lib/supabase/server";
import { origin } from "@/lib/supabase/config";

// Kết quả không có lỗi chỉ dùng cho trường hợp chờ xác nhận email.
type EmailResult = { email: string; error: string | null };

// Supabase lưu mã kiểm chứng PKCE vào cookie trước khi chuyển sang Google.
export async function signIn() {
  const client = await serverClient();
  if (!client) redirect("/login?error=oauth");
  const { data, error } = await client.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: new URL("/auth/callback", origin).href },
  });
  if (error || !data.url) redirect("/login?error=oauth");
  redirect(data.url);
}

// Chỉ kết thúc phiên trên trình duyệt này.
export async function signOut() {
  const client = await serverClient();
  if (!client) redirect("/login?error=logout");
  const { error } = await client.auth.signOut({ scope: "local" });
  redirect(error ? "/login?error=logout" : "/login");
}

// Chỉ trả thông báo và email về giao diện, không đưa mật khẩu vào state hay URL.
export async function authenticate(
  signup: boolean,
  _previous: EmailResult | null,
  form: FormData,
): Promise<EmailResult> {
  const input = form.get("email");
  const email = typeof input === "string" ? input.trim() : "";
  const password = form.get("password");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    return { email, error: vi.invalidEmail };
  if (typeof password !== "string" || !password)
    return { email, error: vi.requiredPassword };
  if (signup && form.get("confirm") !== password)
    return { email, error: vi.mismatch };

  const client = await serverClient();
  if (!client) return { email, error: vi.unavailable };

  // Để Supabase áp dụng chính sách mật khẩu và yêu cầu xác nhận của dự án.
  const { data, error } = signup
    ? await client.auth.signUp({
        email,
        password,
        options: { emailRedirectTo: new URL("/auth/callback", origin).href },
      })
    : await client.auth.signInWithPassword({ email, password });

  if (error) {
    // Không chuyển tiếp lỗi thô hay tiết lộ email nào đã có tài khoản.
    if (error.status === 429) return { email, error: vi.retry };
    if (error.code === "weak_password") return { email, error: vi.weak };
    if (error.code === "email_not_confirmed")
      return { email, error: vi.unconfirmed };
    if (error.code === "email_address_invalid")
      return { email, error: vi.invalidEmail };
    if (!error.status || error.status >= 500)
      return { email, error: vi.authError };
    return { email, error: signup ? vi.signupError : vi.invalidLogin };
  }

  // Khi cần mở thư xác nhận, chưa có phiên để hiển thị tài khoản.
  if (data.session) redirect("/login");
  return { email, error: signup ? null : vi.authError };
}
