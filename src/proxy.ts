import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { config as settings } from "./lib/supabase/config";

// Làm mới phiên trước khi trang tài khoản đọc thông tin người dùng.
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  if (!settings) return response;
  const client = createServerClient(settings.url, settings.key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(items, headers) {
        // Đồng bộ cookie giữa request hiện tại và các lần truy cập sau.
        for (const { name, value } of items) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of items)
          response.cookies.set(name, value, options);
        for (const [name, value] of Object.entries(headers))
          response.headers.set(name, value);
      },
    },
  });
  await client.auth.getClaims();
  return response;
}

// Chỉ trang đăng nhập cần đọc phiên, trang giới thiệu giữ nguyên dạng tĩnh.
export const config = { matcher: "/login" };
