import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { serverAccessToken } from "@/lib/supabase/server";

// Địa chỉ máy chủ NestJS phía server; ưu tiên BACKEND_URL/VMI_BACKEND_URL, sau đó dùng NEXT_PUBLIC_API_BASE_URL của main (mặc định 3001).
const DEFAULT_BACKEND_URL = "http://127.0.0.1:3001";

// Xác định URL đích hợp lệ cho backend và ghép nối path + query an toàn.
function buildUpstreamUrl(segments: string[], search: string): string {
  const base = (
    process.env.BACKEND_URL ||
    process.env.VMI_BACKEND_URL ||
    process.env.NEXT_PUBLIC_API_BASE_URL ||
    DEFAULT_BACKEND_URL
  ).replace(/\/+$/, "");
  const cleanSegments = segments.map((seg) => encodeURIComponent(seg)).join("/");
  return `${base}/vmi/${cleanSegments}${search}`;
}

// Chuyển tiếp request GET/POST từ trình duyệt sang NestJS để giữ cùng origin (cấp quyền mic, tránh CORS, giữ binary WAV/audio).
async function forwardToBackend(
  request: NextRequest,
  segments: string[],
): Promise<NextResponse> {
  const upstreamUrl = buildUpstreamUrl(segments, request.nextUrl.search);
  const headers = new Headers();

  const contentType = request.headers.get("content-type");
  if (contentType) headers.set("content-type", contentType);

  const accept = request.headers.get("accept");
  if (accept) headers.set("accept", accept);

  // Ưu tiên header Authorization truyền sẵn; nếu chưa có thì tự đính kèm Supabase access token của phiên đã đăng nhập trên server.
  const auth = request.headers.get("authorization");
  if (auth) {
    headers.set("authorization", auth);
  } else {
    const token = await serverAccessToken();
    if (token) headers.set("authorization", `Bearer ${token}`);
  }

  const mockUser = request.headers.get("x-mock-user-id");
  if (mockUser) headers.set("x-mock-user-id", mockUser);

  const init: RequestInit = {
    method: request.method,
    headers,
    cache: "no-store",
  };

  if (request.method !== "GET" && request.method !== "HEAD") {
    const rawBody = await request.arrayBuffer();
    if (rawBody.byteLength > 0) {
      init.body = rawBody;
    }
  }

  try {
    const upstream = await fetch(upstreamUrl, init);
    const responseHeaders = new Headers();
    const resContentType = upstream.headers.get("content-type");
    if (resContentType) responseHeaders.set("content-type", resContentType);
    const cacheControl = upstream.headers.get("cache-control");
    if (cacheControl) responseHeaders.set("cache-control", cacheControl);

    const payload = await upstream.arrayBuffer();
    return new NextResponse(payload, {
      status: upstream.status,
      headers: responseHeaders,
    });
  } catch {
    // Trả JSON 502 có cấu trúc để UI hiển thị hướng dẫn khởi chạy backend thay vì trang lỗi mặc định.
    return NextResponse.json(
      {
        statusCode: 502,
        error: "Bad Gateway",
        code: "VMI_BACKEND_UNREACHABLE",
        message:
          "Không kết nối được tới máy chủ Backend VMI. Hãy kiểm tra NestJS đang chạy đúng cổng NEXT_PUBLIC_API_BASE_URL/BACKEND_URL.",
      },
      { status: 502 },
    );
  }
}

// Xử lý mọi yêu cầu GET tới /api/vmi/* (options, danh sách phiên, chi tiết phiên, audio WAV, báo cáo).
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
): Promise<NextResponse> {
  const { path } = await context.params;
  return forwardToBackend(request, path);
}

// Xử lý mọi yêu cầu POST tới /api/vmi/* (tạo phiên, bắt đầu, transcribe audio, nộp đáp án, retry, kết thúc, chấm điểm).
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
): Promise<NextResponse> {
  const { path } = await context.params;
  return forwardToBackend(request, path);
}
