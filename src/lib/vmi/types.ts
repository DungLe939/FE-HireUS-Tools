// Bộ kiểu dữ liệu TypeScript bám sát hợp đồng backend/contracts/vmi.openapi.yaml (v0.10.0+).

export type VmiPosition = "FRONTEND" | "BACKEND" | "FULLSTACK" | "MOBILE" | "AI_DATA";
export type VmiLevel = "INTERN" | "FRESHER";
export type VmiLanguage = "vi" | "en";
export type VmiSessionStatus = "SETUP" | "IN_PROGRESS" | "ENDED" | "EVALUATED" | "REPORT_FAILED";
export type VmiStage = "OPENING" | "TECHNICAL" | "CLOSING";
export type VmiBand = "RED" | "YELLOW" | "GREEN";

export interface VmiOptionsResponse {
  positions: VmiPosition[];
  levels: VmiLevel[];
  languages: VmiLanguage[];
  targetQuestionCount: {
    min: number;
    max: number;
    default: number;
  };
}

export interface VmiSessionSummaryItem {
  id: string;
  createdAt: string;
  position: VmiPosition;
  level: VmiLevel;
  language: VmiLanguage;
  status: VmiSessionStatus;
  overallScore?: number;
  band?: VmiBand;
}

export interface VmiSessionListResponse {
  items: VmiSessionSummaryItem[];
  total: number;
  limit: number;
  offset: number;
}

export interface VmiQuestion {
  questionId: string;
  questionText: string;
  // Câu dẫn ngắn theo ngữ cảnh từ câu trả lời trước (Giai đoạn 2, tùy chọn).
  leadInText?: string;
  stage: VmiStage;
  askedAt: string;
}

export interface VmiTranscriptTurn {
  questionId: string;
  questionText: string;
  // Câu dẫn ngắn AI nói trước câu hỏi chính để buổi phỏng vấn liền mạch (không dùng để chấm điểm).
  leadInText?: string;
  stage: VmiStage;
  askedAt?: string;
  answerText?: string;
  finalAnswerText?: string;
  answeredAt?: string;
  elapsedSeconds?: number;
  timedOut?: boolean;
}

export interface VmiReport {
  technical: number;
  problemSolving: number;
  communication: number;
  overallScore: number;
  band: VmiBand;
  strengths: string[];
  knowledgeGaps: string[];
  suggestedAnswers: string[];
  reviewTopics: string[];
  recommendation: string;
  disclaimer: string;
  createdAt: string;
}

export interface VmiSessionDetail {
  id: string;
  position: VmiPosition;
  level: VmiLevel;
  language: VmiLanguage;
  status: VmiSessionStatus;
  targetQuestionCount: number;
  cvId?: string;
  cvSnapshot?: {
    id: string;
    summary: string;
  };
  createdAt: string;
  updatedAt: string;
  startedAt?: string;
  endedAt?: string;
  transcript: VmiTranscriptTurn[];
  report?: VmiReport;
}

export interface CreateVmiSessionInput {
  position: VmiPosition;
  level: VmiLevel;
  language: VmiLanguage;
  targetQuestionCount?: number;
  cvId?: string;
}

export interface CreateVmiSessionResponse {
  id: string;
  position: VmiPosition;
  level: VmiLevel;
  language: VmiLanguage;
  status: "SETUP";
  targetQuestionCount: number;
  cvId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface StartVmiSessionResponse {
  id: string;
  status: "IN_PROGRESS";
  startedAt: string;
  question: VmiQuestion;
}

export interface TranscribeVmiResponse {
  text: string;
  language: VmiLanguage;
  rawText: string;
  refined: boolean;
}

export interface SubmitAnswerResponse {
  id: string;
  status: "IN_PROGRESS" | "ENDED";
  completed: boolean;
  acceptedAnswer: {
    questionId: string;
    elapsedSeconds: number;
    timedOut: boolean;
  };
  question?: VmiQuestion;
}

export interface FinishSessionResponse {
  id: string;
  status: "ENDED";
  completed: true;
  endedAt: string;
}

export interface ReportResultResponse {
  id: string;
  status: "EVALUATED";
  language: VmiLanguage;
  transcript: VmiTranscriptTurn[];
  report: VmiReport;
}

export interface VmiErrorBody {
  statusCode?: number;
  error?: string;
  code?: string;
  message?: string | string[];
  pendingNextQuestion?: boolean;
  sessionStatus?: VmiSessionStatus;
}
