import { NextResponse, type NextRequest } from "next/server";
import { sanitizePostLoginPath } from "@/lib/auth/auth-session";
import { origin } from "@/lib/supabase/config";
import { serverClient } from "@/lib/supabase/server";

// Đổi mã PKCE thành phiên cookie SSR; chỉ một next được phép và luôn qua sanitizer.
export async function GET(request: NextRequest): Promise<NextResponse> {
  const code = request.nextUrl.searchParams.get("code");
  const nextValues = request.nextUrl.searchParams.getAll("next");
  const nextPath = nextValues.length === 1 ? sanitizePostLoginPath(nextValues[0]) : sanitizePostLoginPath(null);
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

  const target = success ? new URL(nextPath, origin) : new URL("/login?error=oauth", origin);
  return NextResponse.redirect(target, { headers: { "Cache-Control": "private, no-store" } });
}
