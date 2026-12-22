// Nhóm import Next.js và helper ghi nguyên tử feedback vào `${evalDir}/feedback.json`.
import { NextResponse } from "next/server"; // Tạo phản hồi JSON chuẩn cho Route Handler.
import {
  loadReviewBundle, // Kiểm chứng cvId thực sự tồn tại trong review_bundle.json trước khi lưu.
  requireDevEvalContext, // Chặn gọi API ngoài môi trường dev hoặc chưa đăng nhập.
  saveFeedbackEntry, // Ghi nguyên tử (file tạm -> rename) vào feedback.json cục bộ.
  type EvalFeedbackVerdict, // Kiểu union "ok" | "issue" | "skip".
} from "../_lib/eval-store";

// Type guard kiểm tra nhãn đánh giá nằm trong tập hợp lệ hoặc null (xóa nhãn).
function isValidVerdict(value: unknown): value is EvalFeedbackVerdict | null {
  return (
    value === null ||
    value === "ok" ||
    value === "issue" ||
    value === "skip"
  );
}

/**
 * `POST /api/job-matching/eval/feedback`
 * Lưu đánh giá thủ công (`ok` | `issue` | `skip` | `null`) và ghi chú tối đa 2000 ký tự
 * cho một CV trong tập review cục bộ.
 */
export async function POST(request: Request) {
  const ctx = await requireDevEvalContext();
  if ("errorResponse" in ctx) {
    return ctx.errorResponse;
  }

  // Kiểm tra cú pháp JSON của request body trước khi ép kiểu đọc các trường.
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { message: "Dữ liệu JSON không hợp lệ." },
      { status: 400 },
    );
  }

  // Từ chối giá trị nguyên thủy hoặc mảng JSON vì API mong đợi một object `{ cvId, verdict, note }`.
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json(
      { message: "Body yêu cầu phải là JSON object." },
      { status: 400 },
    );
  }

  const record = body as Record<string, unknown>;
  const cvId = Number(record.cvId);
  const verdict = record.verdict === undefined ? null : record.verdict;
  const note = typeof record.note === "string" ? record.note : "";

  // Kiểm tra đầy đủ 3 ràng buộc biên đầu vào (`cvId`, `verdict`, độ dài `note`).
  if (!Number.isSafeInteger(cvId) || cvId < 1) {
    return NextResponse.json(
      { message: "cvId phải là số nguyên dương." },
      { status: 400 },
    );
  }
  if (!isValidVerdict(verdict)) {
    return NextResponse.json(
      { message: "verdict chỉ chấp nhận ok, issue, skip hoặc null." },
      { status: 400 },
    );
  }
  if (note.length > 2000) {
    return NextResponse.json(
      { message: "Ghi chú không được vượt quá 2000 ký tự." },
      { status: 400 },
    );
  }

  // Đảm bảo mã `cvId` có thật trong `review_bundle.json` để tránh ghi rác vào `feedback.json`.
  const bundle = await loadReviewBundle(ctx.evalDir);
  if (!bundle || !bundle.items.some((item) => item.cvId === cvId)) {
    return NextResponse.json(
      { message: `Không tìm thấy CV số ${cvId} trong cache.` },
      { status: 404 },
    );
  }

  // Lưu nguyên tử (atomic write) và trả về toàn bộ map feedback mới nhất để UI đồng bộ bộ đếm.
  const result = await saveFeedbackEntry(ctx.evalDir, { cvId, verdict, note });
  return NextResponse.json({
    saved: result.saved,
    feedback: result.feedback,
    feedbackCount: Object.keys(result.feedback).length,
  });
}
