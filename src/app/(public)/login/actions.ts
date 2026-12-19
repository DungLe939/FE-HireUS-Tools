"use server";

import { redirect } from "next/navigation";
import { origin } from "@/lib/supabase/config";
import { serverClient } from "@/lib/supabase/server";
import { vi } from "../_content/vi";

// Kết quả không có lỗi chỉ dùng cho trường hợp đăng ký đang chờ xác nhận email.
export type EmailResult = { email: string; error: string | null };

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

// Xử lý chung cho đăng nhập và đăng ký bằng email; không đưa mật khẩu vào state hay URL.
async function authenticate(
  signup: boolean,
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

  // Đã có phiên hợp lệ thì chuyển thẳng người dùng về trang chủ.
  if (data.session) redirect("/");
  return { email, error: signup ? null : vi.authError };
}

// Server Action ổn định cho luồng đăng nhập bằng email để không cần .bind() trong render.
export async function signInWithEmail(
  _previous: EmailResult | null,
  form: FormData,
): Promise<EmailResult> {
  return authenticate(false, form);
}

// Server Action ổn định cho luồng tạo tài khoản bằng email để không cần .bind() trong render.
export async function signUpWithEmail(
  _previous: EmailResult | null,
  form: FormData,
): Promise<EmailResult> {
  return authenticate(true, form);
}
