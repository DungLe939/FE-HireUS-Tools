// Nhóm import Next.js navigation, helper kiểm tra môi trường eval và component giao diện chính.
import { notFound } from "next/navigation"; // Trả trang 404 chuẩn của Next.js khi route bị khóa.
import { getEvalDir } from "@/app/api/job-matching/eval/_lib/eval-store"; // Đọc đường dẫn eval cục bộ (luôn null trên production).
import { EvalReviewWorkspace } from "./_components/eval-review-workspace"; // Client Component hiển thị giao diện duyệt 100 CV.

// Ép Next.js render động theo mỗi request (không prerender tĩnh lúc `next build`) để luôn đọc đúng `NODE_ENV`/`JOB_MATCHING_EVAL_DIR`.
export const dynamic = "force-dynamic";

/**
 * Trang Server Component `/job-matching/eval` dùng duyệt tập 100 CV đã cache ở máy local.
 * Bị khóa hoàn toàn (trả 404) trên production hoặc khi chưa cấu hình biến môi trường `JOB_MATCHING_EVAL_DIR`.
 */
export default function JobMatchingEvalPage() {
  if (!getEvalDir()) {
    notFound();
  }

  return <EvalReviewWorkspace />;
}
