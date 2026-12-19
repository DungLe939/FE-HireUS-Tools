import { NextResponse, type NextRequest } from "next/server";
import { origin } from "@/lib/supabase/config";
import { serverClient } from "@/lib/supabase/server";

// Đổi mã PKCE thành phiên cookie rồi chuyển người dùng về trang chủ (hoặc báo lỗi nếu thất bại).
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  const client = await serverClient();

  let success = false;
  if (code && client) {
    try {
      const { error } = await client.auth.exchangeCodeForSession(code);
      success = !error;
    } catch {
      success = false;
    }
  }

  const target = new URL(success ? "/" : "/login?error=oauth", origin);
  return NextResponse.redirect(target, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
