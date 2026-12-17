import { NextResponse, type NextRequest } from "next/server";
import { origin } from "@/lib/supabase/config";
import { serverClient } from "@/lib/supabase/server";

// Chỉ quay về trang tài khoản cố định sau khi đổi mã PKCE thành phiên.
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  const client = await serverClient();
  const success =
    code && client && !(await client.auth.exchangeCodeForSession(code)).error;
  const target = new URL(success ? "/login" : "/login?error=oauth", origin);
  return NextResponse.redirect(target, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
