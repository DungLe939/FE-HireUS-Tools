"use client";

import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabasePublicConfig } from "@/lib/supabase/config";

let browserClient: SupabaseClient | null = null;

// Trả về một browser client Supabase dùng chung; trả null khi thiếu cấu hình công khai.
export function getSupabaseBrowserClient(): SupabaseClient | null {
  if (typeof window === "undefined") {
    return null;
  }

  const config = getSupabasePublicConfig();
  if (!config) {
    return null;
  }

  if (!browserClient) {
    // Tắt cache toàn cục của thư viện để reset có thể đọc cookie mới sau chuyển tài khoản đa tab.
    browserClient = createBrowserClient(config.url, config.publishableKey, { isSingleton: false });
  }

  return browserClient;
}

// Hủy singleton để lần đồng bộ kế tiếp nạp lại cookie Supabase mới nhất từ trình duyệt.
export function resetSupabaseBrowserClient(): void {
  browserClient = null;
}
