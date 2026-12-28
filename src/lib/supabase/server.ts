import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { config } from "@/lib/supabase/config";

// Tạo client riêng theo request; Server Component bật readOnly để không ghi cookie trong lúc render.
export async function serverClient(readOnly = false): Promise<SupabaseClient | null> {
  if (!config) return null;
  const cookieJar = await cookies();
  return createServerClient(config.url, config.key, {
    cookies: {
      getAll: () => cookieJar.getAll(),
      setAll(items) {
        if (readOnly) return;
        try {
          for (const { name, value, options } of items) cookieJar.set(name, value, options);
        } catch {
          // Server Component chỉ đọc cookie; Proxy và Route Handler chịu trách nhiệm ghi phiên mới.
        }
      },
    },
  });
}

// Tương thích tên client cũ trong CV Builder trong khi cả ứng dụng chuyển sang serverClient dùng chung.
export async function createSupabaseServerClient(): Promise<SupabaseClient | null> {
  return serverClient();
}

// Xác minh phiên bằng auth.getUser() rồi chỉ trả access token cùng user đã được Supabase xác minh.
export async function serverAccessToken(): Promise<string | null> {
  const client = await serverClient(true);
  if (!client) return null;
  try {
    const { data: userData, error: userError } = await client.auth.getUser();
    if (userError || !userData.user) return null;
    const { data: sessionData, error: sessionError } = await client.auth.getSession();
    const session = sessionData.session;
    if (sessionError || !session?.access_token || session.user.id !== userData.user.id) return null;
    return session.access_token;
  } catch { return null; }
}
