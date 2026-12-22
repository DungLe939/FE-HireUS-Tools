import type { NextRequest } from "next/server";
import { handleExportPdfPost } from "@/features/cv-builder/lib/server/cv-pdf-route-handler";

// Bắt buộc chạy trên Node.js runtime để điều khiển Chromium headless và đọc tệp font tĩnh nội bộ.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Điểm vào HTTP chính thức cho luồng xuất PDF chuẩn lớp văn bản từ bản nháp CV hiện hành.
export async function POST(request: NextRequest): Promise<Response> {
  return handleExportPdfPost(request);
}
