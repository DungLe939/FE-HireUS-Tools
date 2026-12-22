import { NextResponse, type NextRequest } from "next/server";
import { sanitizePostLoginPath } from "@/lib/auth/auth-session";
import { createSupabaseServerClient } from "@/lib/supabase/server";

// Đổi mã PKCE từ Google/Email Auth lấy phiên Supabase và lưu cookie SSR rồi điều hướng về ứng dụng.
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  const nextPath = sanitizePostLoginPath(
    request.nextUrl.searchParams.get("next"),
    "/cv-builder",
  );

  if (code) {
    const supabase = await createSupabaseServerClient();
    if (supabase) {
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (!error) {
        return NextResponse.redirect(new URL(nextPath, request.url));
      }
    }
  }

  return NextResponse.redirect(new URL("/login?error=oauth", request.url));
}
