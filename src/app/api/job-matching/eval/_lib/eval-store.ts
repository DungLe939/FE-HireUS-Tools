// Nhóm import Node.js, Next.js, xác thực Supabase và kiểu dữ liệu Job Matching dùng chung.
import fs from "node:fs/promises"; // Đọc/ghi tệp review_bundle.json và feedback.json cục bộ bất đồng bộ.
import path from "node:path"; // Chuẩn hóa đường dẫn tuyệt đối an toàn trên mọi hệ điều hành.
import { NextResponse } from "next/server"; // Tạo phản hồi lỗi HTTP JSON chuẩn cho Route Handler.
import { serverClient } from "@/lib/supabase/server"; // Khởi tạo Supabase client phía server để xác minh phiên đăng nhập.
import type {
  AnalysisDetailResponse, // Kiểu chi tiết 1 phiên phân tích dùng chung với giao diện chính.
  AnalysisStatus, // Trạng thái phiên (matched, incompatible_domain, extraction_failed...).
  ClassificationLevel, // Nhãn mức phù hợp theo màu phân loại (cao/trung bình/thấp).
} from "@/app/(app)/job-matching/_lib/job-matching-types";

// Trạng thái đánh giá thủ công của người dùng cho từng CV trong tập 100 CV cache.
export type EvalFeedbackVerdict = "ok" | "issue" | "skip";

// Bản ghi feedback lưu cục bộ trong `${JOB_MATCHING_EVAL_DIR}/feedback.json`.
export interface EvalFeedbackEntry {
  cvId: number;
  verdict: EvalFeedbackVerdict | null;
  note: string;
  updatedAt: string;
}

// Siêu dữ liệu rút gọn của một cặp CV–JD dùng cho danh sách bên trái (tránh truyền toàn văn 100 CV một lúc).
export interface EvalReviewSummary {
  cvId: number;
  code: string;
  filename: string;
  hasPdf: boolean;
  roleCategory: string;
  jobTitle: string;
  company: string | null;
  seniority: string;
  yearsExperience: number | null;
  language: string;
  university: string;
  gpa4: number | null;
  englishCert: string;
  status: AnalysisStatus;
  finalScore: number | null;
  classification: ClassificationLevel | null;
  legacyScore: number | null;
  legacyClassification: ClassificationLevel | null;
  expectedAlignment: string | null;
  alignmentStatus: string;
}

// Toàn bộ dữ liệu chi tiết cho một cặp CV–JD trong `review_bundle.json`.
export interface EvalReviewItem {
  cvId: number;
  code: string;
  filename: string;
  cvPath: string;
  hasPdf: boolean;
  roleCategory: string;
  jobTitle: string;
  company: string | null;
  seniority: string;
  yearsExperience: number | null;
  language: string;
  university: string;
  gpa4: number | null;
  englishCert: string;
  groundTruth: {
    expectedSpec?: string;
    expectedInst?: string;
    expectedGpaScore?: number;
    expectedCertType?: string;
    expectedCertScore?: number;
    expectedAlignment?: string;
    expectedAlignmentGroup?: string;
    targetJdSpec?: string;
  } | null;
  latencyMs: number | null;
  totalCostUsd: number | null;
  legacyScore: number | null;
  legacyClassification: ClassificationLevel | null;
  replayedAlignmentNote: string | null;
  detail: AnalysisDetailResponse;
}

// Thống kê tổng hợp được sinh sẵn trong `review_bundle.json`.
export interface EvalBundleStats {
  total: number;
  matched: number;
  incompatible_domain: number;
  extraction_failed: number;
  pdfAvailable: number;
  gpaConvertedCount: number;
  fallbackMatchedCount: number;
  replayedAlignmentChangedCount: number;
}

// Cấu trúc tệp `review_bundle.json` do `build_review_cache.cjs` xuất ra.
export interface EvalReviewBundle {
  generatedAt: string;
  totalCount: number;
  stats: EvalBundleStats;
  items: EvalReviewItem[];
}

// Đọc đường dẫn thư mục cache 100 CV từ biến môi trường; khóa hoàn toàn trên production hoặc khi chưa cấu hình.
export function getEvalDir(): string | null {
  if (process.env.NODE_ENV === "production") {
    return null;
  }
  const raw = process.env.JOB_MATCHING_EVAL_DIR?.trim();
  if (!raw) {
    return null;
  }
  return path.resolve(raw);
}

// Kiểm tra chế độ dev, biến môi trường và phiên đăng nhập Supabase trước khi phục vụ Route Handler cục bộ.
export async function requireDevEvalContext(): Promise<
  { evalDir: string } | { errorResponse: NextResponse }
> {
  const evalDir = getEvalDir();
  if (!evalDir) {
    return {
      errorResponse: NextResponse.json(
        { message: "Chế độ review cache 100 CV chưa được bật ở môi trường này." },
        { status: 404 },
      ),
    };
  }

  const client = await serverClient(true);
  if (!client) {
    return {
      errorResponse: NextResponse.json(
        { message: "Thiếu cấu hình xác thực." },
        { status: 401 },
      ),
    };
  }

  try {
    const { data, error } = await client.auth.getUser();
    if (error || !data.user) {
      return {
        errorResponse: NextResponse.json(
          { message: "Vui lòng đăng nhập trước khi xem dữ liệu review." },
          { status: 401 },
        ),
      };
    }
  } catch {
    return {
      errorResponse: NextResponse.json(
        { message: "Không xác minh được phiên đăng nhập." },
        { status: 401 },
      ),
    };
  }

  return { evalDir };
}

// Phân tích tham số `cvId` trên URL (chỉ chấp nhận số nguyên dương).
export function parseEvalCvId(raw: string): number | null {
  if (!/^\d+$/.test(raw)) {
    return null;
  }
  const num = Number(raw);
  return Number.isSafeInteger(num) && num >= 1 ? num : null;
}

// Bộ nhớ đệm RAM phía server cho tệp review_bundle.json (làm mới tự động khi mtimeMs thay đổi).
let cachedBundleState: {
  evalDir: string;
  mtimeMs: number;
  bundle: EvalReviewBundle;
  byCvId: Map<number, EvalReviewItem>;
} | null = null;

// Nạp và lập chỉ mục Map<cvId, EvalReviewItem> cho review_bundle.json trong RAM để đọc O(1).
async function ensureBundleState(evalDir: string) {
  const bundlePath = path.join(evalDir, "review_bundle.json");
  try {
    const stat = await fs.stat(bundlePath);
    if (
      cachedBundleState &&
      cachedBundleState.evalDir === evalDir &&
      cachedBundleState.mtimeMs === stat.mtimeMs
    ) {
      return cachedBundleState;
    }

    const raw = await fs.readFile(bundlePath, "utf8");
    const bundle = JSON.parse(raw) as EvalReviewBundle;
    const byCvId = new Map<number, EvalReviewItem>();
    for (const item of bundle.items) {
      byCvId.set(item.cvId, item);
    }

    cachedBundleState = {
      evalDir,
      mtimeMs: stat.mtimeMs,
      bundle,
      byCvId,
    };
    return cachedBundleState;
  } catch {
    return null;
  }
}

// Đọc tệp `review_bundle.json` từ RAM cache hoặc đĩa cục bộ.
export async function loadReviewBundle(
  evalDir: string,
): Promise<EvalReviewBundle | null> {
  const state = await ensureBundleState(evalDir);
  return state ? state.bundle : null;
}

// Tra nhanh chi tiết một CV theo `cvId` từ chỉ mục RAM (O(1) khi bấm Next/Trước).
export async function loadReviewItemById(
  evalDir: string,
  cvId: number,
): Promise<EvalReviewItem | null> {
  const state = await ensureBundleState(evalDir);
  if (!state) return null;
  return state.byCvId.get(cvId) ?? null;
}

// Rút gọn một `EvalReviewItem` thành bản tóm tắt nhẹ để hiển thị danh sách 100 CV.
export function toReviewSummary(item: EvalReviewItem): EvalReviewSummary {
  return {
    cvId: item.cvId,
    code: item.code,
    filename: item.filename,
    hasPdf: item.hasPdf,
    roleCategory: item.roleCategory,
    jobTitle: item.jobTitle,
    company: item.company,
    seniority: item.seniority,
    yearsExperience: item.yearsExperience,
    language: item.language,
    university: item.university,
    gpa4: item.gpa4,
    englishCert: item.englishCert,
    status: item.detail.status,
    finalScore: item.detail.result?.finalScore ?? null,
    classification: item.detail.result?.classification ?? null,
    legacyScore: item.legacyScore,
    legacyClassification: item.legacyClassification,
    expectedAlignment:
      item.groundTruth?.expectedAlignmentGroup ??
      item.groundTruth?.expectedAlignment ??
      null,
    alignmentStatus: item.detail.alignmentStatus,
  };
}

// Đọc bản đồ feedback đã lưu từ `${evalDir}/feedback.json` (trả về `{}` nếu chưa có tệp).
export async function loadFeedbackMap(
  evalDir: string,
): Promise<Record<string, EvalFeedbackEntry>> {
  try {
    const raw = await fs.readFile(path.join(evalDir, "feedback.json"), "utf8");
    const parsed = JSON.parse(raw) as unknown;
    if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, EvalFeedbackEntry>;
    }
    return {};
  } catch {
    return {};
  }
}

// Ghi nguyên tử (atomic write qua tệp tạm rồi `rename`) một bản ghi feedback xuống `${evalDir}/feedback.json`.
// Lý do: nếu tiến trình bị dừng giữa chừng khi đang ghi đè, tệp gốc `feedback.json` vẫn nguyên vẹn không bị rỗng/hỏng JSON.
export async function saveFeedbackEntry(
  evalDir: string,
  input: {
    cvId: number; // Mã CV cần cập nhật đánh giá.
    verdict: EvalFeedbackVerdict | null; // Nhãn đánh giá; null để gỡ bỏ nhãn hiện tại.
    note: string; // Ghi chú review do người kiểm thử nhập tay.
  },
): Promise<{ saved: EvalFeedbackEntry | null; feedback: Record<string, EvalFeedbackEntry> }> {
  const feedbackPath = path.join(evalDir, "feedback.json");
  // Gắn PID và timestamp vào tên tệp tạm để tránh xung đột khi có hai request POST sát nhau.
  const tempPath = path.join(evalDir, `.feedback.tmp-${process.pid}-${Date.now()}.json`);
  const current = await loadFeedbackMap(evalDir);
  const key = String(input.cvId);
  const trimmedNote = input.note.trim();

  // Nếu cả nhãn lẫn ghi chú đều trống thì xóa hẳn khóa khỏi map cho tệp gọn sạch.
  let saved: EvalFeedbackEntry | null = null;
  if (input.verdict === null && !trimmedNote) {
    delete current[key];
  } else {
    saved = {
      cvId: input.cvId,
      verdict: input.verdict,
      note: trimmedNote,
      updatedAt: new Date().toISOString(),
    };
    current[key] = saved;
  }

  await fs.writeFile(tempPath, JSON.stringify(current, null, 2), "utf8");
  await fs.rename(tempPath, feedbackPath);
  return { saved, feedback: current };
}
