// Cấu hình công khai Supabase phía Frontend; tuyệt đối không chứa secret hay service-role key.
export interface SupabasePublicConfig {
  url: string;
  publishableKey: string;
}

// Đọc URL và Publishable Key từ biến NEXT_PUBLIC_*; trả null nếu môi trường chưa cấu hình.
export function getSupabasePublicConfig(): SupabasePublicConfig | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();

  if (!url || !publishableKey) {
    return null;
  }

  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
  } catch {
    return null;
  }

  return {
    url: url.replace(/\/+$/, ""),
    publishableKey,
  };
}

// Cho biết Frontend đã đủ thông số để khởi tạo Supabase Auth hay chưa.
export function isSupabaseAuthConfigured(): boolean {
  return getSupabasePublicConfig() !== null;
}
