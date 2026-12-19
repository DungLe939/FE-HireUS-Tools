// Chỉ nhận khóa công khai, không dùng khóa quản trị thay thế khi thiếu cấu hình.
const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
export const config = url && key ? { url, key } : null;

// Chuẩn hóa origin frontend dùng chung cho redirect OAuth;
// ưu tiên SITE_URL phía server, fallback sang NEXT_PUBLIC_APP_URL rồi localhost:3000.
export function resolveOrigin(
  siteUrl?: string,
  publicAppUrl?: string,
): string {
  const candidate =
    siteUrl?.trim() || publicAppUrl?.trim() || "http://localhost:3000";
  return candidate.replace(/\/+$/, "");
}

// Dùng cùng một origin đã đăng ký với Supabase cho cả hai chiều OAuth.
export const origin = resolveOrigin(
  process.env.SITE_URL,
  process.env.NEXT_PUBLIC_APP_URL,
);
