import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { sanitizePostLoginPath } from "@/lib/auth/auth-session";
import { config as settings } from "@/lib/supabase/config";

const PROTECTED_PAGE_ROOTS = ["/dashboard", "/cv-builder", "/job-matching", "/vmi"] as const;

// Kiểm tra route trang thuộc khu vực authenticated; API vẫn tự xác minh quyền trong từng handler.
function isProtectedPage(pathname: string): boolean {
  if (pathname.startsWith("/api/")) return false;
  return PROTECTED_PAGE_ROOTS.some((root) => pathname === root || pathname.startsWith(root + "/"));
}

// Làm mới cookie Supabase, chuyển route trang chưa xác thực về login và giữ lại deep link nội bộ.
export async function proxy(request: NextRequest): Promise<NextResponse> {
  let response = NextResponse.next({ request });
  if (!settings) return response;

  const client = createServerClient(settings.url, settings.key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(items, headers) {
        for (const { name, value } of items) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of items) response.cookies.set(name, value, options);
        for (const [name, value] of Object.entries(headers)) response.headers.set(name, value);
      },
    },
  });

  // Làm mới claims/cookie; page layouts và API handler vẫn có boundary auth độc lập.
  try {
    await client.auth.getClaims();
  } catch {
    // Lỗi Supabase không làm sập trang public; route protected sẽ được từ chối phía server.
  }

  if (isProtectedPage(request.nextUrl.pathname)) {
    let authenticated = false;
    try {
      const { data, error } = await client.auth.getUser();
      authenticated = !error && Boolean(data.user);
    } catch {
      authenticated = false;
    }
    if (!authenticated) {
      const nextPath = sanitizePostLoginPath(request.nextUrl.pathname + request.nextUrl.search);
      const loginUrl = new URL("/login", request.url);
      loginUrl.searchParams.set("next", nextPath);
      const redirectResponse = NextResponse.redirect(loginUrl);
      for (const cookie of response.cookies.getAll()) redirectResponse.cookies.set(cookie);
      return redirectResponse;
    }
  }
  return response;
}

// Áp dụng refresh cho trang và API; loại static asset và callback PKCE để tránh đua ghi cookie.
export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|auth/callback|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|map)$).*)",
  ],
};
