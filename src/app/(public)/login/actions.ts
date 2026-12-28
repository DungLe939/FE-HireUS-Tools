"use server";

import { redirect } from "next/navigation";
import { sanitizePostLoginPath } from "@/lib/auth/auth-session";
import { origin } from "@/lib/supabase/config";
import { serverClient } from "@/lib/supabase/server";
import { vi } from "../_content/vi";

// Kết quả không có lỗi giữ đích điều hướng để email xác nhận tiếp tục quay về deep link.
export type EmailResult = { email: string; error: string | null; nextPath: string };

// Chỉ nhận một hidden next duy nhất; giá trị thiếu, lặp hoặc không phải chuỗi dùng dashboard an toàn.
function readSingleSafeNextPath(form: FormData): string {
  const values = form.getAll("next");
  if (values.length !== 1 || typeof values[0] !== "string") {
    return sanitizePostLoginPath(null);
  }
  return sanitizePostLoginPath(values[0]);
}

// Lưu mã PKCE của Google và đích nội bộ an toàn vào callback do Supabase gọi lại.
export async function signIn(form: FormData): Promise<void> {
  const nextPath = readSingleSafeNextPath(form);
  const client = await serverClient();
  if (!client) redirect("/login?error=oauth");

  const callback = new URL("/auth/callback", origin);
  callback.searchParams.set("next", nextPath);
  const { data, error } = await client.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: callback.href },
  });
  if (error || !data.url) redirect("/login?error=oauth");
  redirect(data.url);
}

// Xử lý chung đăng nhập và đăng ký email, không đưa mật khẩu vào state hoặc URL.
async function authenticate(signup: boolean, form: FormData): Promise<EmailResult> {
  const input = form.get("email");
  const email = typeof input === "string" ? input.trim() : "";
  const password = form.get("password");
  const nextPath = readSingleSafeNextPath(form);
  const result = (error: string | null): EmailResult => ({ email, error, nextPath });

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return result(vi.invalidEmail);
  if (typeof password !== "string" || !password) return result(vi.requiredPassword);
  if (signup && form.get("confirm") !== password) return result(vi.mismatch);

  const client = await serverClient();
  if (!client) return result(vi.unavailable);

  // Giữ chính sách mật khẩu và yêu cầu xác nhận email tại Supabase Auth.
  const callback = new URL("/auth/callback", origin);
  callback.searchParams.set("next", nextPath);
  const { data, error } = signup
    ? await client.auth.signUp({
        email,
        password,
        options: { emailRedirectTo: callback.href },
      })
    : await client.auth.signInWithPassword({ email, password });

  if (error) {
    // Không chuyển tiếp lỗi thô hoặc tiết lộ email nào đã có tài khoản.
    if (error.status === 429) return result(vi.retry);
    if (error.code === "weak_password") return result(vi.weak);
    if (error.code === "email_not_confirmed") return result(vi.unconfirmed);
    if (error.code === "email_address_invalid") return result(vi.invalidEmail);
    if (!error.status || error.status >= 500) return result(vi.authError);
    return result(signup ? vi.signupError : vi.invalidLogin);
  }

  // Sau khi Supabase cấp phiên, tiếp tục đúng deep link đã chuẩn hóa.
  if (data.session) redirect(nextPath);
  return { email, error: signup ? null : vi.authError, nextPath };
}

// Server Action ổn định cho luồng đăng nhập bằng email để không cần .bind() trong render.
export async function signInWithEmail(_previous: EmailResult | null, form: FormData): Promise<EmailResult> {
  return authenticate(false, form);
}

// Server Action ổn định cho luồng tạo tài khoản bằng email để không cần .bind() trong render.
export async function signUpWithEmail(_previous: EmailResult | null, form: FormData): Promise<EmailResult> {
  return authenticate(true, form);
}
