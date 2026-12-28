import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { origin } from "@/lib/supabase/config";
import { serverAccessToken } from "@/lib/supabase/server";

// Địa chỉ Backend ưu tiên biến server-only, sau đó dùng URL chung của ứng dụng.
const DEFAULT_BACKEND_URL = "http://127.0.0.1:3001";

// Xác định URL đích và encode từng segment để dữ liệu route không thay đổi cấu trúc path.
function buildUpstreamUrl(segments: string[], search: string): string {
  const base = (
    process.env.BACKEND_URL ||
    process.env.VMI_BACKEND_URL ||
    process.env.NEXT_PUBLIC_API_BASE_URL ||
    DEFAULT_BACKEND_URL
  ).replace(/\/+$/, "");
  const cleanSegments = segments.map((segment) => encodeURIComponent(segment)).join("/");
  return base + "/vmi/" + cleanSegments + search;
}

// Kiểm tra Origin/Referer theo origin cấu hình và từ chối request ghi dữ liệu cross-site.
function hasValidMutationOrigin(request: NextRequest): boolean {
  if (request.headers.get("sec-fetch-site") === "cross-site") return false;
  const requestOrigin = request.headers.get("origin");
  const referer = request.headers.get("referer");
  const source = requestOrigin || referer;
  if (!source) return false;
  try {
    return new URL(source).origin === origin;
  } catch {
    return false;
  }
}

// Chuyển tiếp request chỉ sau khi xác thực phiên và gắn token Supabase đã được server kiểm tra.
async function forwardToBackend(request: NextRequest, segments: string[]): Promise<NextResponse> {
  const token = await serverAccessToken();
  const testMode = process.env.NODE_ENV === "test";
  const testMockUser = testMode ? request.headers.get("x-mock-user-id")?.trim() : undefined;
  if (!token && !testMode) {
    return NextResponse.json(
      { statusCode: 401, error: "Unauthorized", message: "Cần đăng nhập để sử dụng VMI." },
      { status: 401, headers: { "Cache-Control": "private, no-store" } },
    );
  }
  if (request.method === "POST" && !hasValidMutationOrigin(request)) {
    return NextResponse.json(
      { statusCode: 403, error: "Forbidden", message: "Nguồn gửi yêu cầu không hợp lệ." },
      { status: 403, headers: { "Cache-Control": "private, no-store" } },
    );
  }

  const headers = new Headers();
  const contentType = request.headers.get("content-type");
  const accept = request.headers.get("accept");
  if (contentType) headers.set("content-type", contentType);
  if (accept) headers.set("accept", accept);
  // Bỏ Authorization từ trình duyệt; production chỉ dùng token đã xác minh phía server.
  if (token) headers.set("authorization", "Bearer " + token);
  // Chỉ giữ x-mock-user-id trong NODE_ENV=test theo contract test hiện hữu của Backend.
  if (testMockUser) headers.set("x-mock-user-id", testMockUser);

  const init: RequestInit = { method: request.method, headers, cache: "no-store" };
  if (request.method !== "GET" && request.method !== "HEAD") {
    const rawBody = await request.arrayBuffer();
    if (rawBody.byteLength > 0) init.body = rawBody;
  }

  try {
    const upstream = await fetch(buildUpstreamUrl(segments, request.nextUrl.search), init);
    const responseHeaders = new Headers();
    const responseType = upstream.headers.get("content-type");
    const cacheControl = upstream.headers.get("cache-control");
    if (responseType) responseHeaders.set("content-type", responseType);
    if (cacheControl) responseHeaders.set("cache-control", cacheControl);
    const payload = await upstream.arrayBuffer();
    return new NextResponse(payload, { status: upstream.status, headers: responseHeaders });
  } catch {
    // Trả 502 có cấu trúc để UI hướng dẫn kiểm tra backend thay vì lộ chi tiết mạng nội bộ.
    return NextResponse.json(
      {
        statusCode: 502,
        error: "Bad Gateway",
        code: "VMI_BACKEND_UNREACHABLE",
        message: "Không kết nối được tới máy chủ Backend VMI. Hãy kiểm tra cấu hình URL Backend.",
      },
      { status: 502, headers: { "Cache-Control": "private, no-store" } },
    );
  }
}

// Xử lý GET cho options, danh sách phiên, chi tiết, audio WAV và báo cáo.
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
): Promise<NextResponse> {
  const { path } = await context.params;
  return forwardToBackend(request, path);
}

// Xử lý POST có xác minh session và same-origin cho mọi thao tác ghi của VMI.
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
): Promise<NextResponse> {
  const { path } = await context.params;
  return forwardToBackend(request, path);
}
