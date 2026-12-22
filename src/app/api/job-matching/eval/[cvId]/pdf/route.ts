// Nhóm import module Node.js xử lý tệp đĩa, Next.js response và helper eval cục bộ.
import fs from "node:fs/promises"; // Đọc nội dung byte tệp PDF bất đồng bộ từ đĩa cục bộ.
import path from "node:path"; // Chuẩn hóa đường dẫn, tách phần mở rộng .pdf và tên tệp an toàn.
import { NextResponse } from "next/server"; // Tạo phản hồi JSON cho các trường hợp lỗi 400/401/404.
import {
  loadReviewItemById, // Tra thông tin cvPath gốc của CV theo cvId (không nhận đường dẫn từ client).
  parseEvalCvId, // Kiểm tra mã cvId là số nguyên dương.
  requireDevEvalContext, // Khóa route ngoài môi trường dev hoặc khi chưa đăng nhập.
} from "../../_lib/eval-store";

/**
 * `GET /api/job-matching/eval/:cvId/pdf`
 * Đọc và trả tệp PDF gốc của CV dạng `inline` để trình duyệt hiển thị trực tiếp trong iframe.
 * Đường dẫn tệp chỉ lấy từ `item.cvPath` bên trong `review_bundle.json` (không nhận query path
 * từ client) và bắt buộc phần mở rộng `.pdf` để tránh đọc nhầm tệp ngoài ý muốn.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ cvId: string }> },
) {
  const ctx = await requireDevEvalContext();
  if ("errorResponse" in ctx) {
    return ctx.errorResponse;
  }

  // Next.js 15/16 truyền `params` dạng Promise nên cần `await`.
  const { cvId: rawCvId } = await context.params;
  const cvId = parseEvalCvId(rawCvId);
  if (!cvId) {
    return NextResponse.json(
      { message: "Mã cvId không hợp lệ." },
      { status: 400 },
    );
  }

  // Chỉ lấy đường dẫn PDF từ bundle đã kiểm duyệt, không cho client tự truyền path tùy ý.
  const item = await loadReviewItemById(ctx.evalDir, cvId);
  if (!item || !item.cvPath) {
    return NextResponse.json(
      { message: `Không có đường dẫn PDF cho CV số ${cvId}.` },
      { status: 404 },
    );
  }

  // Khóa cứng định dạng `.pdf` sau khi chuẩn hóa đường dẫn tuyệt đối.
  const resolvedPath = path.resolve(item.cvPath);
  if (path.extname(resolvedPath).toLowerCase() !== ".pdf") {
    return NextResponse.json(
      { message: "Tệp nguồn không phải định dạng PDF." },
      { status: 400 },
    );
  }

  try {
    const buffer = await fs.readFile(resolvedPath);
    // Loại bỏ ký tự lạ/dấu ngoặc kép khỏi tên tệp để an toàn trong header Content-Disposition.
    const safeFilename = (item.filename || path.basename(resolvedPath)).replace(
      /[^a-zA-Z0-9._-]/g,
      "_",
    );
    return new Response(buffer, {
      status: 200,
      headers: {
        // Đặt Content-Type chuẩn PDF và `inline` để trình duyệt mở xem trước thay vì ép tải xuống.
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${safeFilename}"`,
        // Cache riêng phía trình duyệt 5 phút khi người dùng chuyển qua lại giữa các tab CV/PDF/JD.
        "Cache-Control": "private, max-age=300",
      },
    });
  } catch {
    return NextResponse.json(
      { message: "Không đọc được tệp PDF gốc trên đĩa." },
      { status: 404 },
    );
  }
}
