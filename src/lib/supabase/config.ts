// Chỉ nhận khóa công khai, không dùng khóa quản trị thay thế khi thiếu cấu hình.
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
export const config = url && key ? { url, key } : null;

// Dùng cùng một origin đã đăng ký với Supabase cho cả hai chiều OAuth.
export const origin = process.env.SITE_URL || "http://localhost:3000";
