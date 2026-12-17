import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { config } from "./config";

// Tách client theo request để cookie PKCE và phiên không dùng chung giữa người dùng.
export async function serverClient(readOnly = false) {
  if (!config) return null;
  const jar = await cookies();
  return createServerClient(config.url, config.key, {
    cookies: {
      getAll: () => jar.getAll(),
      setAll(items) {
        // Server Component chỉ đọc cookie đã được proxy làm mới.
        if (readOnly) return;
        for (const { name, value, options } of items)
          jar.set(name, value, options);
      },
    },
  });
}
