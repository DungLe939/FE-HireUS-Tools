import "server-only";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { CvPdfError } from "@/features/cv-builder/lib/server/cv-pdf-types";

export interface PdfExportAuthResult {
  userId: string | null;
  mode: "supabase" | "development-opt-in";
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

// Xác định tập Origin hợp lệ từ request.url và header Host (tránh Next.js next start gán localhost thay cho 127.0.0.1/domain thật).
function resolveExpectedRequestOrigins(request: Pick<Request, "headers" | "url">): Set<string> {
  const allowed = new Set<string>();
  const parsedUrl = new URL(request.url);
  allowed.add(parsedUrl.origin);

  const rawHost = request.headers.get("host")?.trim().toLowerCase();
  if (rawHost && !rawHost.includes("/") && !rawHost.includes("\\") && !rawHost.includes("@")) {
    try {
      const hostUrl = new URL(`${parsedUrl.protocol}//${rawHost}`);
      if (hostUrl.host === rawHost) {
        allowed.add(hostUrl.origin);
      }
      const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
      if ((forwardedProto === "https" || forwardedProto === "http") && hostUrl.host === rawHost) {
        allowed.add(`${forwardedProto}://${rawHost}`);
      }
    } catch {
      // Bỏ qua Host header không hợp lệ.
    }
  }

  return allowed;
}

// Kiểm tra Origin/Sec-Fetch-Site/Referer cho endpoint POST dùng cookie nhằm chặn CSRF chéo site.
export function verifySameOriginPdfRequest(
  request: Pick<Request, "headers" | "url">,
): void {
  const secFetchSite = request.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (secFetchSite && secFetchSite !== "same-origin" && secFetchSite !== "none") {
    throw new CvPdfError(
      "FORBIDDEN_ORIGIN",
      403,
      "Yêu cầu xuất PDF không đến từ cùng nguồn ứng dụng.",
    );
  }

  let expectedOrigins: Set<string>;
  try {
    expectedOrigins = resolveExpectedRequestOrigins(request);
  } catch {
    throw new CvPdfError(
      "FORBIDDEN_ORIGIN",
      403,
      "Không xác định được nguồn yêu cầu hợp lệ.",
    );
  }

  const originHeader = request.headers.get("origin")?.trim();
  if (originHeader) {
    if (originHeader === "null" || !expectedOrigins.has(originHeader)) {
      throw new CvPdfError(
        "FORBIDDEN_ORIGIN",
        403,
        "Origin không khớp với nguồn ứng dụng HireUS.",
      );
    }
    return;
  }

  const refererHeader = request.headers.get("referer")?.trim();
  if (refererHeader) {
    try {
      if (!expectedOrigins.has(new URL(refererHeader).origin)) {
        throw new CvPdfError(
          "FORBIDDEN_ORIGIN",
          403,
          "Referer không khớp với nguồn ứng dụng HireUS.",
        );
      }
      return;
    } catch (error) {
      if (error instanceof CvPdfError) {
        throw error;
      }
      throw new CvPdfError("FORBIDDEN_ORIGIN", 403, "Referer không hợp lệ.");
    }
  }

  // Chặn POST thiếu cả Origin lẫn Referer vì đây là endpoint cookie-authenticated dùng trực tiếp từ trình duyệt.
  throw new CvPdfError(
    "FORBIDDEN_ORIGIN",
    403,
    "Thiếu thông tin Origin hợp lệ cho thao tác xuất PDF.",
  );
}

// Xác thực phiên Supabase Auth phía máy chủ; production bắt buộc đăng nhập và không có bất kỳ bypass nào từ client.
export async function authenticatePdfExportRequest(
  request: Pick<Request, "headers" | "url">,
  options?: {
    nodeEnv?: string;
    allowDevNoAuth?: string;
    getSupabaseClient?: typeof createSupabaseServerClient;
  },
): Promise<PdfExportAuthResult> {
  const nodeEnv = options?.nodeEnv ?? process.env.NODE_ENV;
  const allowDevNoAuth = options?.allowDevNoAuth ?? process.env.HIREUS_PDF_ALLOW_DEV_NO_AUTH;
  const getSupabaseClient = options?.getSupabaseClient ?? createSupabaseServerClient;

  const supabase = await getSupabaseClient();
  if (supabase) {
    try {
      const { data, error } = await supabase.auth.getUser();
      if (!error && data?.user?.id) {
        return {
          userId: data.user.id,
          mode: "supabase",
        };
      }
    } catch {
      // Xem như chưa xác thực nếu đọc phiên thất bại.
    }
  }

  // Chỉ cho phép xuất không đăng nhập trong development loopback khi cấu hình env phía server; production luôn bị chặn.
  if (nodeEnv === "development" && allowDevNoAuth === "true") {
    try {
      const hostname = new URL(request.url).hostname.toLowerCase();
      if (LOOPBACK_HOSTS.has(hostname)) {
        return {
          userId: null,
          mode: "development-opt-in",
        };
      }
    } catch {
      // Bỏ qua và từ chối bên dưới.
    }
  }

  throw new CvPdfError(
    "UNAUTHENTICATED",
    401,
    "Bạn cần đăng nhập tài khoản HireUS hợp lệ để xuất PDF.",
  );
}
