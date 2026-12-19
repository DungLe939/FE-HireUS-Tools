import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { config as settings } from "./lib/supabase/config";

// Làm mới cookie phiên Supabase trên các trang công khai và khu vực đã đăng nhập.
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

  try {
    await client.auth.getClaims();
  } catch {
    // Không làm sập trang nếu dịch vụ xác thực tạm thời không phản hồi.
  }

  return response;
}

// Áp dụng cho trang chủ, đăng nhập và các route ứng dụng; bỏ qua tài nguyên tĩnh và callback PKCE.
export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|auth/callback|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|map)$).*)",
  ],
};
