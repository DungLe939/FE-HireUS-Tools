import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { config } from "./config";

// Giữ một thực thể dùng chung trên trình duyệt để tránh tạo nhiều listener phiên trùng lặp.
let cachedBrowserClient: SupabaseClient | null = null;

// Khởi tạo Supabase browser client từ khóa công khai; trả về null nếu chưa cấu hình môi trường.
export function browserClient(): SupabaseClient | null {
  if (!config) return null;
  // Không giữ singleton ở phía server khi Next.js prerender Client Component.
  if (typeof window === "undefined") {
    return createBrowserClient(config.url, config.key);
  }
  if (!cachedBrowserClient) {
    cachedBrowserClient = createBrowserClient(config.url, config.key);
  }
  return cachedBrowserClient;
}
