import type { AuthenticatedRequestAuthOptions } from "@/lib/auth/authenticated-fetch";
import type { AuthSessionContext, SessionExpiredContext } from "@/lib/auth/auth-session";
import type { CvDocument, CvTemplateId } from "@/features/cv-builder/types/cv-document";

export type PdfExportStatus = "loading" | "ready" | "error";

export type PdfExportBlockReason =
  | "empty-cv"
  | "preview-not-ready"
  | "validation-errors";

/** Chỉ cung cấp bề mặt cần thiết của canvas và PDF để logic xuất có thể kiểm thử độc lập. */
export interface CvPdfExportDependencies {
  renderPage?: (page: HTMLElement, pageIndex: number) => Promise<HTMLCanvasElement>;
  createDocument?: () => Promise<CvPdfDocumentWriter>;
}

/** Giới hạn API PDF được dùng để tạo trang ảnh A4 và kích hoạt tải tệp trong trình duyệt. */
export interface CvPdfDocumentWriter {
  addPage(format: "a4", orientation: "portrait"): unknown;
  addImage(
    imageData: string,
    format: "JPEG",
    x: number,
    y: number,
    width: number,
    height: number,
    alias: string,
    compression: "MEDIUM",
  ): unknown;
  save(fileName: string): unknown;
}

const A4_WIDTH_MM = 210;
const A4_HEIGHT_MM = 297;
const PDF_CAPTURE_SCALE = 2;

// Không cho xuất khi CV hoặc kết quả phân trang chưa khớp trạng thái hiện hành.
export function isPagedPreviewCurrent(
  status: PdfExportStatus,
  renderedFingerprint: string | null,
  currentFingerprint: string,
): boolean {
  return status === "ready" && renderedFingerprint !== null && renderedFingerprint === currentFingerprint;
}

// Chỉ cho phép xuất CV có nội dung, Paged.js sẵn sàng và không có lỗi validation hiện tại.
export function getPdfExportBlockReason({
  hasContent,
  status,
  hasValidationErrors,
}: {
  hasContent: boolean;
  status: PdfExportStatus;
  hasValidationErrors: boolean;
}): PdfExportBlockReason | null {
  if (!hasContent) {
    return "empty-cv";
  }
  if (status !== "ready") {
    return "preview-not-ready";
  }
  if (hasValidationErrors) {
    return "validation-errors";
  }
  return null;
}

// Tạo tên tệp an toàn, dễ đọc từ họ tên đã có trong CV mà không gửi nội dung ra máy chủ.
export function createCvPdfFileName(fullName: string): string {
  const slug = fullName
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return `${slug || "hireus-cv"}.pdf`;
}

// Vẽ trang Paged.js ở tỷ lệ ổn định; bỏ zoom của preview trong bản DOM clone của html2canvas.
async function renderPagedPage(page: HTMLElement, pageIndex: number): Promise<HTMLCanvasElement> {
  const { default: html2canvas } = await import("html2canvas");
  const marker = `cv-pdf-page-${pageIndex}`;
  page.dataset.cvPdfExportPage = marker;
  try {
    return await html2canvas(page, {
      scale: PDF_CAPTURE_SCALE,
      useCORS: true,
      backgroundColor: "#FFFBF7",
      logging: false,
      onclone: (clonedDocument) => {
        const clonedPage = clonedDocument.querySelector<HTMLElement>(
          `[data-cv-pdf-export-page="${marker}"]`,
        );
        if (!clonedPage) {
          return;
        }
        clonedPage.style.boxShadow = "none";
        let ancestor: HTMLElement | null = clonedPage;
        while (ancestor && ancestor !== clonedDocument.documentElement) {
          ancestor.style.transform = "none";
          ancestor.style.zoom = "1";
          ancestor = ancestor.parentElement;
        }
      },
    });
  } finally {
    delete page.dataset.cvPdfExportPage;
  }
}

// Tải PDF A4 trực tiếp; mỗi trang Paged.js được raster hóa độc lập để giữ nguyên ngắt trang.
export async function downloadPagedCvPdf(
  pages: readonly HTMLElement[],
  fileName: string,
  dependencies: CvPdfExportDependencies = {},
): Promise<void> {
  if (pages.length === 0) {
    throw new Error("Không có trang Paged.js để xuất PDF.");
  }

  const createDocument =
    dependencies.createDocument ??
    (async () => {
      const { jsPDF } = await import("jspdf");
      return new jsPDF({ unit: "mm", format: "a4", orientation: "portrait", compress: true });
    });
  const pdf = await createDocument();
  const renderPage = dependencies.renderPage ?? renderPagedPage;

  for (let index = 0; index < pages.length; index += 1) {
    const canvas = await renderPage(pages[index], index);
    if (canvas.width <= 0 || canvas.height <= 0) {
      throw new Error(`Trang CV thứ ${index + 1} không thể kết xuất thành ảnh.`);
    }
    if (index > 0) {
      pdf.addPage("a4", "portrait");
    }
    pdf.addImage(
      canvas.toDataURL("image/jpeg", 0.96),
      "JPEG",
      0,
      0,
      A4_WIDTH_MM,
      A4_HEIGHT_MM,
      `cv-page-${index + 1}`,
      "MEDIUM",
    );
    // Giải phóng bộ nhớ từng trang trước khi raster hóa trang kế tiếp.
    canvas.width = 0;
    canvas.height = 0;
  }

  pdf.save(fileName);
}

// Alias giữ hàm raster cũ cho kịch bản rollback kỹ thuật; tuyệt đối không tự động fallback trong luồng xuất chuẩn.
export const downloadLegacyRasterCvPdf = downloadPagedCvPdf;

export type CvPdfExportErrorCode =
  | "unauthenticated"
  | "forbidden"
  | "payload-too-large"
  | "too-many-pages"
  | "invalid-payload"
  | "busy"
  | "timeout"
  | "aborted"
  | "stale-session"
  | "unavailable";

// Lỗi có mã phân loại rõ ràng khi gọi endpoint tạo PDF phía máy chủ, giúp giữ nguyên dữ liệu Editor.
export class CvPdfExportError extends Error {
  constructor(
    public readonly code: CvPdfExportErrorCode,
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "CvPdfExportError";
  }
}

export interface ServerCvPdfExportInput {
  templateId: CvTemplateId;
  document: CvDocument;
  fileName?: string;
  signal?: AbortSignal;
  auth?: AuthenticatedRequestAuthOptions;
}

export interface ServerCvPdfExportDependencies {
  endpoint?: string;
  timeoutMs?: number;
  fetcher?: typeof fetch;
  downloadBlob?: (blob: Blob, fileName: string) => void;
}

const DEFAULT_EXPORT_ENDPOINT = "/api/cv-builder/export-pdf";
const DEFAULT_EXPORT_TIMEOUT_MS = 18_000;

// Kích hoạt tải trực tiếp tệp PDF nhị phân trong trình duyệt mà không mở hộp thoại in hệ thống.
function triggerBrowserPdfDownload(blob: Blob, fileName: string): void {
  const objectUrl = window.URL.createObjectURL(blob);
  const anchor = window.document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = fileName;
  anchor.rel = "noopener";
  anchor.style.display = "none";
  window.document.body.appendChild(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
    window.setTimeout(() => {
      window.URL.revokeObjectURL(objectUrl);
    }, 1000);
  }
}

// Ánh xạ mã lỗi HTTP từ /api/cv-builder/export-pdf sang mã lỗi ổn định ở UI.
function mapServerPdfErrorCode(status: number, serverCode?: string): CvPdfExportErrorCode {
  if (status === 401 || serverCode === "UNAUTHENTICATED") {
    return "unauthenticated";
  }
  if (status === 403 || serverCode === "FORBIDDEN_ORIGIN") {
    return "forbidden";
  }
  if (status === 413 || serverCode === "PAYLOAD_TOO_LARGE") {
    return "payload-too-large";
  }
  if (status === 422 || serverCode === "TOO_MANY_PAGES") {
    return "too-many-pages";
  }
  if (
    status === 400 ||
    serverCode === "INVALID_CV_PAYLOAD" ||
    serverCode === "INVALID_TEMPLATE_ID"
  ) {
    return "invalid-payload";
  }
  if (status === 429 || serverCode === "PDF_RENDER_BUSY") {
    return "busy";
  }
  if (status === 504 || serverCode === "PDF_RENDER_TIMEOUT") {
    return "timeout";
  }
  return "unavailable";
}

// Kiểm tra ranh giới tài khoản/epoch hiện hành có khớp với thời điểm người dùng bấm Xuất PDF hay không.
function isExportSessionCurrent(
  getSessionContext: (() => AuthSessionContext) | undefined,
  expectedAccountEpoch: number | undefined,
  expectedUserId: string | null | undefined,
): boolean {
  if (!getSessionContext) {
    return true;
  }
  const current = getSessionContext();
  if (expectedAccountEpoch !== undefined && current.accountEpoch !== expectedAccountEpoch) {
    return false;
  }
  if (expectedUserId !== undefined && current.userId !== expectedUserId) {
    return false;
  }
  return true;
}

// Gọi POST /api/cv-builder/export-pdf để tạo PDF có lớp văn bản thật; không tự động lưu CV và không fallback sang raster khi lỗi.
export async function exportCvPdfFromServer(
  input: ServerCvPdfExportInput,
  dependencies: ServerCvPdfExportDependencies = {},
): Promise<{ fileName: string; byteLength: number }> {
  const { templateId, document, signal, auth } = input;
  const fetcher = dependencies.fetcher ?? fetch;
  const endpoint = dependencies.endpoint ?? DEFAULT_EXPORT_ENDPOINT;
  const timeoutMs = dependencies.timeoutMs ?? DEFAULT_EXPORT_TIMEOUT_MS;
  const downloadBlob = dependencies.downloadBlob ?? triggerBrowserPdfDownload;

  if (signal?.aborted) {
    throw new CvPdfExportError("aborted", 0, "Thao tác xuất PDF đã bị hủy.");
  }

  const initialSession = auth?.getSessionContext?.();
  const expectedAccountEpoch = auth?.expectedAccountEpoch ?? initialSession?.accountEpoch;
  const expectedUserId =
    auth?.expectedUserId !== undefined ? auth.expectedUserId : initialSession?.userId;

  const ensureCurrentSession = () => {
    if (signal?.aborted) {
      throw new CvPdfExportError("aborted", 0, "Thao tác xuất PDF đã bị hủy.");
    }
    if (!isExportSessionCurrent(auth?.getSessionContext, expectedAccountEpoch, expectedUserId)) {
      throw new CvPdfExportError(
        "stale-session",
        0,
        "Tài khoản đã thay đổi trong lúc tạo PDF; thao tác của phiên cũ đã được hủy.",
      );
    }
  };

  const buildExpiredContext = (failedAccessToken?: string | null): SessionExpiredContext => ({
    ...(expectedAccountEpoch !== undefined ? { expectedAccountEpoch } : {}),
    ...(expectedUserId !== undefined ? { expectedUserId } : {}),
    ...(failedAccessToken ? { failedAccessToken } : {}),
  });

  ensureCurrentSession();

  // Chụp bản sao dữ liệu bất biến tại thời điểm bấm xuất để sửa tiếp trong lúc chờ không làm lệch payload gửi đi.
  const payloadJson = JSON.stringify({
    templateId,
    document: JSON.parse(JSON.stringify(document)) as CvDocument,
  });

  // Đọc token hiện tại (nếu đang đăng nhập) để Supabase SSR đồng bộ cookie phiên mới trước khi gọi Route Handler.
  let syncedToken: string | null = null;
  if (auth?.getAccessToken && expectedUserId) {
    syncedToken = await auth.getAccessToken({
      forceRefresh: false,
      ...(expectedAccountEpoch !== undefined ? { expectedAccountEpoch } : {}),
      ...(expectedUserId !== undefined ? { expectedUserId } : {}),
    });
    ensureCurrentSession();
  }

  const sendRequest = async (): Promise<Response> => {
    const controller = new AbortController();
    let timedOut = false;
    const onCallerAbort = () => controller.abort();
    signal?.addEventListener("abort", onCallerAbort, { once: true });
    const timer = globalThis.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    try {
      return await fetcher(endpoint, {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/pdf",
        },
        body: payloadJson,
        signal: controller.signal,
      });
    } catch {
      if (signal?.aborted) {
        throw new CvPdfExportError("aborted", 0, "Thao tác xuất PDF đã bị hủy.");
      }
      if (timedOut) {
        throw new CvPdfExportError("timeout", 504, "Quá thời gian chờ tạo PDF từ máy chủ.");
      }
      throw new CvPdfExportError("unavailable", 503, "Không thể kết nối dịch vụ xuất PDF.");
    } finally {
      globalThis.clearTimeout(timer);
      signal?.removeEventListener("abort", onCallerAbort);
    }
  };

  let response = await sendRequest();
  ensureCurrentSession();

  if (response.status === 401 && auth?.getAccessToken && expectedUserId) {
    const refreshedToken = await auth.getAccessToken({
      forceRefresh: true,
      ...(expectedAccountEpoch !== undefined ? { expectedAccountEpoch } : {}),
      ...(expectedUserId !== undefined ? { expectedUserId } : {}),
      ...(syncedToken ? { failedAccessToken: syncedToken } : {}),
    });
    ensureCurrentSession();

    if (!refreshedToken) {
      auth.onUnauthorized?.(buildExpiredContext(syncedToken));
      throw new CvPdfExportError("unauthenticated", 401, "Phiên đăng nhập đã hết hạn.");
    }

    response = await sendRequest();
    ensureCurrentSession();
  }

  if (!response.ok) {
    let serverCode: string | undefined;
    try {
      const errorBody = (await response.json()) as { code?: unknown };
      if (typeof errorBody?.code === "string") {
        serverCode = errorBody.code;
      }
    } catch {
      // Bỏ qua nếu body lỗi không phải JSON.
    }
    const mappedCode = mapServerPdfErrorCode(response.status, serverCode);
    if (mappedCode === "unauthenticated") {
      auth?.onUnauthorized?.(buildExpiredContext(syncedToken));
    }
    throw new CvPdfExportError(
      mappedCode,
      response.status,
      "Không thể tạo tệp PDF từ máy chủ.",
    );
  }

  const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
  if (!contentType.includes("application/pdf")) {
    throw new CvPdfExportError(
      "unavailable",
      response.status,
      "Phản hồi xuất PDF không đúng định dạng application/pdf.",
    );
  }

  const pdfBlob = await response.blob();
  ensureCurrentSession();

  if (pdfBlob.size === 0) {
    throw new CvPdfExportError("unavailable", 503, "Tệp PDF trả về bị rỗng.");
  }

  const targetFileName = input.fileName || createCvPdfFileName(document.personalInfo.fullName);
  downloadBlob(pdfBlob, targetFileName);
  return {
    fileName: targetFileName,
    byteLength: pdfBlob.size,
  };
}
