// Nhóm import Next.js và các helper tra cứu chi tiết CV theo chỉ mục RAM.
import { NextResponse } from "next/server"; // Tạo phản hồi JSON chuẩn kèm mã trạng thái HTTP.
import {
  loadFeedbackMap, // Đọc feedback đã lưu để gắn kèm trạng thái đánh giá của CV hiện tại.
  loadReviewItemById, // Tra nhanh O(1) chi tiết 1 CV theo cvId từ Map trong RAM cache.
  parseEvalCvId, // Kiểm tra cvId trên URL là số nguyên dương hợp lệ.
  requireDevEvalContext, // Xác minh đang chạy dev, có JOB_MATCHING_EVAL_DIR và đã đăng nhập.
} from "../_lib/eval-store";

/**
 * `GET /api/job-matching/eval/:cvId`
 * Trả đầy đủ dữ liệu đối chiếu (toàn văn CV/JD, danh sách tiêu chí, bằng chứng và điểm)
 * cho đúng 1 CV trong RAM cache.
 * Lưu ý Next.js 15/16: `context.params` là một `Promise` nên phải `await` trước khi đọc `cvId`.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ cvId: string }> },
) {
  const ctx = await requireDevEvalContext();
  if ("errorResponse" in ctx) {
    return ctx.errorResponse;
  }

  // Giải nén `params` bất đồng bộ và kiểm tra `cvId` chỉ gồm chữ số nguyên dương.
  const { cvId: rawCvId } = await context.params;
  const cvId = parseEvalCvId(rawCvId);
  if (!cvId) {
    return NextResponse.json(
      { message: "Mã cvId không hợp lệ." },
      { status: 400 },
    );
  }

  // Đọc chi tiết CV từ chỉ mục RAM (O(1) khi người dùng bấm Tiếp/Trước liên tục).
  const item = await loadReviewItemById(ctx.evalDir, cvId);
  if (!item) {
    return NextResponse.json(
      { message: `Không tìm thấy CV số ${cvId} trong cache.` },
      { status: 404 },
    );
  }

  const feedbackMap = await loadFeedbackMap(ctx.evalDir);
  return NextResponse.json({
    item,
    // Trả `null` nếu CV này chưa từng được người dùng gắn nhãn/ghi chú đánh giá.
    feedback: feedbackMap[String(cvId)] ?? null,
  });
}
