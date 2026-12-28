import "server-only";
import type { CvDocument, CvTemplateId } from "@/features/cv-builder/types/cv-document";

export const MAX_CV_PDF_REQUEST_BODY_BYTES = 262_144;
export const MAX_CV_PDF_DOCUMENT_BYTES = 200_000;
export const MAX_CV_PDF_PAYLOAD_BYTES = MAX_CV_PDF_DOCUMENT_BYTES;
export const MAX_CV_PDF_PAGES = 10;
export const DEFAULT_PDF_BODY_READ_TIMEOUT_MS = 10_000;
export const DEFAULT_PDF_RENDER_DEADLINE_MS = 15_000;
export const DEFAULT_PDF_MAX_CONCURRENT = 2;
export const DEFAULT_PDF_MAX_QUEUE_SIZE = 4;
export const DEFAULT_PDF_MAX_OUTSTANDING_PER_USER = 2;

export type CvPdfErrorCode =
  | "INVALID_TEMPLATE_ID"
  | "INVALID_CV_PAYLOAD"
  | "UNAUTHENTICATED"
  | "FORBIDDEN_ORIGIN"
  | "PAYLOAD_TOO_LARGE"
  | "TOO_MANY_PAGES"
  | "PDF_RENDER_BUSY"
  | "PDF_RENDERER_UNAVAILABLE"
  | "PDF_RENDER_TIMEOUT";

// Lỗi có cấu trúc và HTTP status cố định cho luồng kết xuất PDF máy chủ, không lộ stack trace ra client.
export class CvPdfError extends Error {
  constructor(
    public readonly code: CvPdfErrorCode,
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "CvPdfError";
  }
}

export type SandboxVerificationStatus = "requested-only" | "disabled-by-opt-in";

export interface CvPdfRenderRequest {
  templateId: CvTemplateId;
  document: CvDocument;
  ownerId?: string | null;
  signal?: AbortSignal;
}

export interface CvPdfRenderTelemetry {
  totalMs: number;
  queueWaitMs: number;
  ssrMs: number;
  pdfEngineMs: number;
  pageCount: number;
  pdfBytes: number;
  externalRequestsBlocked: number;
  recoveredFromCrash: boolean;
  sandboxRequested: boolean;
  sandboxVerificationStatus: SandboxVerificationStatus;
}

export interface CvPdfRenderResult {
  pdfBuffer: Uint8Array;
  fileName: string;
  pageCount: number;
  telemetry: CvPdfRenderTelemetry;
}

// Giao diện adapter tách biệt việc sinh PDF để dễ thay đổi hạ tầng thực thi (local Node hoặc worker riêng).
export interface CvPdfServerRenderer {
  render(request: CvPdfRenderRequest): Promise<CvPdfRenderResult>;
  dispose?(): Promise<void>;
}
