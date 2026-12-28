// Cấu hình công khai Supabase phía Frontend; tuyệt đối không chứa secret hay service-role key.
export interface SupabasePublicConfig { url: string; publishableKey: string; }

// Đọc URL và Publishable Key từ biến NEXT_PUBLIC_*; trả null nếu môi trường chưa cấu hình đúng.
export function getSupabasePublicConfig(): SupabasePublicConfig | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!url || !publishableKey) return null;
  try {
    const parsed = new URL(url);
    if ((parsed.protocol !== "https:" && parsed.protocol !== "http:") || parsed.username || parsed.password || parsed.search || parsed.hash) return null;
  } catch { return null; }
  return { url: url.replace(/\/+$/, ""), publishableKey };
}

// Cho biết Frontend đã đủ thông số để khởi tạo Supabase Auth hay chưa.
export function isSupabaseAuthConfigured(): boolean {
  return getSupabasePublicConfig() !== null;
}

// Chỉ nhận khóa công khai; tương thích với cấu hình mà Server Components và Proxy đang dùng.
const publicConfig = getSupabasePublicConfig();
export const config = publicConfig ? { url: publicConfig.url, key: publicConfig.publishableKey } : null;

// Chuẩn hóa origin frontend dùng chung cho redirect OAuth và loại bỏ path/query tùy ý.
export function resolveOrigin(siteUrl?: string, publicAppUrl?: string): string {
  const candidate = siteUrl?.trim() || publicAppUrl?.trim() || "http://localhost:3000";
  try {
    const parsed = new URL(candidate);
    if ((parsed.protocol !== "https:" && parsed.protocol !== "http:") || parsed.username || parsed.password ||
      (parsed.pathname !== "/" && parsed.pathname !== "") || parsed.search || parsed.hash) return "http://localhost:3000";
    return parsed.origin;
  } catch { return "http://localhost:3000"; }
}

// Dùng cùng origin đã cấu hình với Supabase cho cả hai chiều OAuth.
export const origin = resolveOrigin(process.env.SITE_URL, process.env.NEXT_PUBLIC_APP_URL);
