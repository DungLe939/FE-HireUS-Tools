import type { NextRequest } from "next/server";
import { updateSupabaseSession } from "@/lib/supabase/proxy";

// Next.js 16 Proxy chạy trước các route CV Builder và Auth để làm mới session cookie Supabase.
export async function proxy(request: NextRequest) {
  return updateSupabaseSession(request);
}

export const config = {
  matcher: ["/cv-builder/:path*", "/login", "/auth/callback"],
};
