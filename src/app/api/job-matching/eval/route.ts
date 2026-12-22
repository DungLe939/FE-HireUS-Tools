// Nhóm import Next.js và các helper đọc cache review cục bộ từ đĩa server.
import { NextResponse } from "next/server"; // Tạo phản hồi HTTP JSON chuẩn cho App Router Route Handler.
import {
  loadFeedbackMap, // Đọc bảng đánh giá thủ công đã lưu trong feedback.json.
  loadReviewBundle, // Đọc dữ liệu review_bundle.json qua RAM cache có kiểm tra mtimeMs.
  requireDevEvalContext, // Chặn truy cập ngoài môi trường dev hoặc chưa đăng nhập Supabase.
  toReviewSummary, // Rút gọn từng CV thành bản tóm tắt nhẹ để tránh gửi toàn văn 100 CV.
} from "./_lib/eval-store";

/**
 * `GET /api/job-matching/eval`
 * Trả danh sách tóm tắt 100 CV đã cache kèm thống kê tổng hợp và bảng feedback cục bộ.
 * Mọi lỗi môi trường/xác thực (404 trên production hoặc 401 khi chưa đăng nhập) do
 * `requireDevEvalContext` trả sẵn qua `errorResponse`.
 */
export async function GET() {
  // Kiểm tra điều kiện bật chế độ eval cục bộ và phiên đăng nhập trước khi đọc tệp.
  const ctx = await requireDevEvalContext();
  if ("errorResponse" in ctx) {
    return ctx.errorResponse;
  }

  // Nạp `review_bundle.json` (từ RAM cache nếu tệp chưa đổi `mtimeMs`).
  const bundle = await loadReviewBundle(ctx.evalDir);
  if (!bundle) {
    return NextResponse.json(
      { message: "Chưa tìm thấy review_bundle.json trong thư mục eval." },
      { status: 404 },
    );
  }

  // Đọc song song hoặc ngay sau đó bảng feedback hiện có để gắn nhãn Đã duyệt/Có vấn đề trên danh sách.
  const feedback = await loadFeedbackMap(ctx.evalDir);
  return NextResponse.json({
    generatedAt: bundle.generatedAt,
    totalCount: bundle.totalCount,
    stats: bundle.stats,
    // Chỉ trả siêu dữ liệu tóm tắt (`toReviewSummary`) để payload danh sách tải nhanh.
    summaries: bundle.items.map(toReviewSummary),
    feedback,
  });
}
