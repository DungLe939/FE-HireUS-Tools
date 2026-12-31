import {
  BackendApiError,
  fetchBackendWithBrowserAuth,
} from "@/lib/api/backend-client";
import type {
  AnalysisDetailResponse,
  CreateAnalysisInput,
  GenerateSkillGapRequest,
  GenerateSkillGapResponse,
  ListAnalysesResponse,
  ListUploadedCvsResponse,
  UploadedCvResponse,
} from "./job-matching-types";

// Giới hạn dung lượng tệp PDF tối đa (10 MB), khớp cấu hình bucket Storage và Backend Controller.
export const MAX_PDF_BYTES = 10 * 1024 * 1024;

// Các thao tác có gọi AI (bóc tách, đối chiếu, Skill Gap) cần timeout 120 giây thay vì mặc định 15 giây.
const AI_REQUEST_TIMEOUT_MS = 120_000;
// Tăng timeout tải CV lên 90 giây để tránh ngắt sớm khi truyền tệp PDF lên Supabase Storage qua mạng chậm.
const UPLOAD_TIMEOUT_MS = 90_000;
// Thời gian chờ tải tệp PDF từ kho lưu trữ để hiển thị xem trước trên trình duyệt.
const PREVIEW_TIMEOUT_MS = 60_000;
const READ_TIMEOUT_MS = 15_000;

// Kiểm tra tệp PDF hợp lệ ở phía trình duyệt trước khi gửi lên Backend.
export function validatePdfFile(file: File | null | undefined): string | null {
  if (!file) return "Vui lòng chọn tệp PDF hợp lệ.";
  if (file.size <= 0) return "Tệp PDF đang rỗng, không thể đọc nội dung.";
  if (file.size > MAX_PDF_BYTES) {
    return "Dung lượng tệp PDF vượt quá giới hạn tối đa 10 MB.";
  }
  const hasPdfExtension = file.name.toLowerCase().endsWith(".pdf");
  const hasPdfMime =
    file.type === "" || file.type.toLowerCase() === "application/pdf";
  if (!hasPdfExtension && !hasPdfMime) {
    return "Chỉ hỗ trợ tệp định dạng PDF (.pdf).";
  }
  return null;
}

// Chuẩn hóa thông báo lỗi trả về từ BackendApiError để hiển thị gọn gàng, phân biệt rõ lỗi phiên đăng nhập.
export function formatJobMatchingError(error: unknown): {
  message: string;
  isAuthError: boolean;
} {
  if (error instanceof BackendApiError) {
    if (error.kind === "unauthenticated" || error.status === 401) {
      return {
        message:
          "Phiên đăng nhập đã hết hạn hoặc chưa hợp lệ. Vui lòng đăng nhập lại rồi thử lại.",
        isAuthError: true,
      };
    }
    return {
      message: error.message,
      isAuthError: false,
    };
  }

  if (error instanceof Error && error.message.trim()) {
    return { message: error.message, isAuthError: false };
  }

  return {
    message: "Đã xảy ra lỗi không xác định khi giao tiếp với máy chủ.",
    isAuthError: false,
  };
}

// Lấy danh sách tệp CV PDF đã tải lên của tài khoản hiện tại (GET /job-matching/cvs).
export async function listUploadedCvs(): Promise<ListUploadedCvsResponse> {
  return fetchBackendWithBrowserAuth<ListUploadedCvsResponse>(
    "/job-matching/cvs",
    {
      method: "GET",
      timeoutMs: READ_TIMEOUT_MS,
    },
  );
}

// Tải nhị phân tệp CV PDF đã lưu để hiển thị khung xem trước trong trình duyệt (GET /job-matching/cvs/:id/file).
export async function fetchUploadedCvBlob(
  cvId: string,
  signal?: AbortSignal,
): Promise<Blob> {
  return fetchBackendWithBrowserAuth<Blob>(
    `/job-matching/cvs/${encodeURIComponent(cvId)}/file`,
    {
      method: "GET",
      parseAs: "blob",
      timeoutMs: PREVIEW_TIMEOUT_MS,
      signal,
    },
  );
}
export type AnalysisExportFormat = "md" | "json";

// Tải nội dung tệp từ phiên đã lưu.
export function fetchAnalysisReport(
  analysisId: string,
  format: AnalysisExportFormat,
): Promise<Blob> {
  return fetchBackendWithBrowserAuth<Blob>(
    `/job-matching/analyses/${encodeURIComponent(analysisId)}/export?format=${format}`,
    {
      method: "GET",
      parseAs: "blob",
      timeoutMs: READ_TIMEOUT_MS,
    },
  );
}

// Tải lên một tệp CV PDF mới vào bucket riêng tư cv-uploads (POST /job-matching/cvs).
export async function uploadCvPdf(file: File): Promise<UploadedCvResponse> {
  const formData = new FormData();
  formData.append("file", file);

  return fetchBackendWithBrowserAuth<UploadedCvResponse>("/job-matching/cvs", {
    method: "POST",
    body: formData,
    timeoutMs: UPLOAD_TIMEOUT_MS,
  });
}

// Khởi tạo phiên phân tích mới và chạy bóc tách song song JD–CV (POST /job-matching/analyses).
export async function createAnalysis(
  input: CreateAnalysisInput,
): Promise<AnalysisDetailResponse> {
  const formData = new FormData();

  if (input.uploadedCvId) {
    formData.append("uploadedCvId", input.uploadedCvId);
  }
  if (input.cvFile) {
    formData.append("cvFile", input.cvFile);
  }
  if (input.jdText && input.jdText.trim()) {
    formData.append("jdText", input.jdText);
  }
  if (input.jdFile) {
    formData.append("jdFile", input.jdFile);
  }
  if (input.title && input.title.trim()) {
    formData.append("title", input.title.trim());
  }
  if (input.company && input.company.trim()) {
    formData.append("company", input.company.trim());
  }
  if (input.persistenceMode) {
    formData.append("persistenceMode", input.persistenceMode);
  }

  return fetchBackendWithBrowserAuth<AnalysisDetailResponse>(
    "/job-matching/analyses",
    {
      method: "POST",
      body: formData,
      timeoutMs: AI_REQUEST_TIMEOUT_MS,
    },
  );
}

// Lấy danh sách lịch sử các phiên phân tích của tài khoản hiện tại (GET /job-matching/analyses).
export async function listAnalyses(
  limit = 30,
  offset = 0,
): Promise<ListAnalysesResponse> {
  const query = new URLSearchParams({
    limit: String(limit),
    offset: String(offset),
  });
  return fetchBackendWithBrowserAuth<ListAnalysesResponse>(
    `/job-matching/analyses?${query.toString()}`,
    {
      method: "GET",
      timeoutMs: READ_TIMEOUT_MS,
    },
  );
}

// Lấy chi tiết đầy đủ của một phiên phân tích đã lưu (GET /job-matching/analyses/:id).
export async function getAnalysisDetail(
  id: string,
): Promise<AnalysisDetailResponse> {
  return fetchBackendWithBrowserAuth<AnalysisDetailResponse>(
    `/job-matching/analyses/${encodeURIComponent(id)}`,
    {
      method: "GET",
      timeoutMs: READ_TIMEOUT_MS,
    },
  );
}

// Thử lại bước đang lỗi ('extraction_failed' hoặc 'matching_failed') theo FR-JM-30.
export async function retryAnalysis(
  id: string,
): Promise<AnalysisDetailResponse> {
  return fetchBackendWithBrowserAuth<AnalysisDetailResponse>(
    `/job-matching/analyses/${encodeURIComponent(id)}/retry`,
    {
      method: "POST",
      timeoutMs: AI_REQUEST_TIMEOUT_MS,
    },
  );
}

// Sinh hoặc cập nhật gợi ý cải thiện trình bày CV và lộ trình học Skill Gap (UC-JM-03).
export async function generateSkillGap(
  id: string,
  payload: GenerateSkillGapRequest,
): Promise<GenerateSkillGapResponse> {
  return fetchBackendWithBrowserAuth<GenerateSkillGapResponse>(
    `/job-matching/analyses/${encodeURIComponent(id)}/skill-gap`,
    {
      method: "POST",
      json: payload,
      timeoutMs: AI_REQUEST_TIMEOUT_MS,
    },
  );
}
