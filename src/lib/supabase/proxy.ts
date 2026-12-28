import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getSupabasePublicConfig } from "@/lib/supabase/config";

// Làm mới cookie phiên Supabase Auth qua Next.js Proxy và bảo vệ route CV trong production.
export async function updateSupabaseSession(request: NextRequest): Promise<NextResponse> {
  let response = NextResponse.next({
    request,
  });

  const config = getSupabasePublicConfig();
  if (!config) {
    return response;
  }

  const supabase = createServerClient(config.url, config.publishableKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        response = NextResponse.next({
          request,
        });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
      },
    },
  });

  // Gọi getUser() để Supabase SSR tự làm mới access token hết hạn và đồng bộ cookie mới.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const pathname = request.nextUrl.pathname;
  const isProtectedCvRoute =
    pathname === "/cv-builder" || pathname.startsWith("/cv-builder/");

  // Trong production, mọi truy cập chưa đăng nhập vào CV Builder đều chuyển về /login kèm đường dẫn quay lại;
  // trong development vẫn cho đi tiếp để chế độ Development Storage opt-in (nếu bật) hoạt động bình thường.
  if (
    process.env.NODE_ENV === "production" &&
    isProtectedCvRoute &&
    !user
  ) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/login";
    loginUrl.searchParams.set("next", `${pathname}${request.nextUrl.search}`);
    return NextResponse.redirect(loginUrl);
  }

  return response;
}
