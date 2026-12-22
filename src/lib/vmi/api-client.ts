import type {
  CreateVmiSessionInput,
  CreateVmiSessionResponse,
  FinishSessionResponse,
  ReportResultResponse,
  StartVmiSessionResponse,
  SubmitAnswerResponse,
  TranscribeVmiResponse,
  VmiErrorBody,
  VmiLanguage,
  VmiOptionsResponse,
  VmiSessionDetail,
  VmiSessionListResponse,
} from "./types";

// Lớp lỗi có cấu trúc bọc mã lỗi HTTP và nghiệp vụ trả về từ Backend VMI.
export class VmiApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly pendingNextQuestion?: boolean;
  readonly sessionStatus?: string;

  constructor(status: number, body: VmiErrorBody) {
    const rawMsg = Array.isArray(body.message) ? body.message.join("; ") : body.message;
    super(rawMsg || body.error || `Yêu cầu thất bại (HTTP ${status}).`);
    this.name = "VmiApiError";
    this.status = status;
    this.code = body.code;
    this.pendingNextQuestion = body.pendingNextQuestion;
    this.sessionStatus = body.sessionStatus;
  }
}

// Hàm gọi JSON dùng chung qua Route Handler proxy /api/vmi/* để tránh lỗi CORS.
async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/vmi/${path.replace(/^\/+/, "")}`, {
    ...init,
    cache: "no-store",
    headers: {
      Accept: "application/json",
      ...(init?.body && !(init.body instanceof FormData) ? { "Content-Type": "application/json" } : {}),
      ...(init?.headers ?? {}),
    },
  });

  if (!response.ok) {
    let body: VmiErrorBody = {};
    try {
      body = (await response.json()) as VmiErrorBody;
    } catch {
      body = { statusCode: response.status, message: response.statusText };
    }
    throw new VmiApiError(response.status, body);
  }
  return (await response.json()) as T;
}

// Lấy danh sách tùy chọn vị trí, cấp độ, ngôn ngữ và số câu hỏi hợp lệ.
export function fetchVmiOptions(): Promise<VmiOptionsResponse> {
  return requestJson<VmiOptionsResponse>("options");
}

// Lấy danh sách lịch sử phiên phỏng vấn của người dùng hiện tại.
export function listVmiSessions(limit = 20, offset = 0): Promise<VmiSessionListResponse> {
  return requestJson<VmiSessionListResponse>(`sessions?limit=${limit}&offset=${offset}`);
}

// Lấy thông tin chi tiết một phiên phỏng vấn (cấu hình, transcript, báo cáo, bản chụp CV).
export function getVmiSession(sessionId: string): Promise<VmiSessionDetail> {
  return requestJson<VmiSessionDetail>(`sessions/${encodeURIComponent(sessionId)}`);
}

// Tạo mới phiên phỏng vấn ở trạng thái SETUP (hỗ trợ có hoặc không có cvId).
export function createVmiSession(input: CreateVmiSessionInput): Promise<CreateVmiSessionResponse> {
  return requestJson<CreateVmiSessionResponse>("sessions", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

// Xác nhận thiết bị sẵn sàng (deviceReady=true) để khởi chạy AI và nhận câu hỏi mở đầu.
export function startVmiSession(sessionId: string, deviceReady: boolean): Promise<StartVmiSessionResponse> {
  return requestJson<StartVmiSessionResponse>(`sessions/${encodeURIComponent(sessionId)}/start`, {
    method: "POST",
    body: JSON.stringify({ deviceReady }),
  });
}

// Đường dẫn phát âm thanh WAV của câu hỏi qua BFF proxy (hỗ trợ phát lại nhiều lần).
export function getQuestionAudioUrl(sessionId: string, questionId: string): string {
  return `/api/vmi/sessions/${encodeURIComponent(sessionId)}/questions/${encodeURIComponent(questionId)}/audio`;
}

// Đường dẫn phát âm thanh WAV câu đệm chuyển tiếp đã được backend cache theo ngôn ngữ và mã câu đệm.
export function getBridgeAudioUrl(language: VmiLanguage, bridgeId: string): string {
  return `/api/vmi/audio/bridges/${encodeURIComponent(language)}/${encodeURIComponent(bridgeId)}`;
}

// Gửi tệp ghi âm câu trả lời lên dịch vụ STT (SilverLotus VI / Whisper EN) để nhận bản nháp nội bộ (ẩn khỏi UI).
export function transcribeVmiAudio(sessionId: string, audioBlob: Blob, filename: string): Promise<TranscribeVmiResponse> {
  const form = new FormData();
  form.append("audio", audioBlob, filename);
  return requestJson<TranscribeVmiResponse>(`sessions/${encodeURIComponent(sessionId)}/transcribe`, {
    method: "POST",
    body: form,
  });
}

// Nộp câu trả lời đã nhận diện sang backend để sinh câu hỏi kế tiếp hoặc kết thúc phiên.
export function submitVmiAnswer(
  sessionId: string,
  questionId: string,
  answerText: string,
): Promise<SubmitAnswerResponse> {
  return requestJson<SubmitAnswerResponse>(`sessions/${encodeURIComponent(sessionId)}/answers`, {
    method: "POST",
    body: JSON.stringify({ questionId, answerText }),
  });
}

// Thử tạo lại câu hỏi tiếp theo sau khi AI gặp lỗi hoặc hết thời gian chờ (FR-VMI-27).
export function retryVmiNextQuestion(sessionId: string): Promise<SubmitAnswerResponse> {
  return requestJson<SubmitAnswerResponse>(`sessions/${encodeURIComponent(sessionId)}/next-question/retry`, {
    method: "POST",
  });
}

// Chủ động kết thúc buổi phỏng vấn sớm để chuyển sang bước chấm điểm (FR-VMI-16).
export function finishVmiSession(sessionId: string): Promise<FinishSessionResponse> {
  return requestJson<FinishSessionResponse>(`sessions/${encodeURIComponent(sessionId)}/finish`, {
    method: "POST",
  });
}

// Yêu cầu backend tổng hợp transcript (và chạy Qwen3-ASR 1.7B nếu bật), chấm điểm 50/30/20 và tạo báo cáo đánh giá.
export function evaluateVmiSession(sessionId: string): Promise<ReportResultResponse> {
  return requestJson<ReportResultResponse>(`sessions/${encodeURIComponent(sessionId)}/evaluate`, {
    method: "POST",
  });
}

// Tạo lại báo cáo khi phiên đang ở trạng thái REPORT_FAILED (FR-VMI-28).
export function retryVmiReport(sessionId: string): Promise<ReportResultResponse> {
  return requestJson<ReportResultResponse>(`sessions/${encodeURIComponent(sessionId)}/report/retry`, {
    method: "POST",
  });
}

// Lấy báo cáo đánh giá đã lưu của một phiên EVALUATED.
export function getVmiReport(sessionId: string): Promise<ReportResultResponse> {
  return requestJson<ReportResultResponse>(`sessions/${encodeURIComponent(sessionId)}/report`);
}
