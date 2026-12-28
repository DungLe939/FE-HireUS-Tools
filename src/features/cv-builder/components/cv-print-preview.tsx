"use client";

import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/lib/auth/auth-provider";
import type { CvDocument, CvFieldErrors, CvTemplateId } from "@/features/cv-builder/types/cv-document";
import { getCvTemplateDefinition } from "@/features/cv-builder/components/cv-template-registry";
import { cvBuilderMessages } from "@/features/cv-builder/i18n/vi";
import { hasCvPreviewContent } from "@/features/cv-builder/lib/cv-document-utils";
import { getCvDraftFingerprint } from "@/features/cv-builder/lib/cv-draft-state";
import {
  getPrintPreviewErrorDiagnostic,
} from "@/features/cv-builder/lib/print-preview-diagnostics";
import {
  createCvPdfFileName,
  CvPdfExportError,
  exportCvPdfFromServer,
  getPdfExportBlockReason,
  isPagedPreviewCurrent,
} from "@/features/cv-builder/lib/cv-pdf-export";
import { splitPrintText } from "@/features/cv-builder/lib/print-preview-text";
import {
  cleanupPagedJsPreviewer,
  freezePagedJsPreviewer,
  loadPagedJsPreviewer,
  runPagedJsRender,
  type PagedJsPreviewerInstance,
} from "@/features/cv-builder/lib/pagedjs-loader";
import {
  adjustCvPreviewScale,
  getCvPreviewScale,
  type CvPreviewZoomMode,
} from "@/features/cv-builder/lib/cv-preview-zoom";
import templateStyles from "@/features/cv-builder/styles/cv-templates.module.css";
import styles from "@/features/cv-builder/styles/cv-builder.module.css";

interface CvPrintPreviewProps {
  cvDocument: CvDocument;
  selectedTemplate: CvTemplateId;
  validationErrors: CvFieldErrors;
  onBackToEditor: () => void;
}

type PrintPreviewStatus = "loading" | "ready" | "error";

interface PrintPreviewMeasurements {
  viewportWidth: number;
  viewportHeight: number;
  pageWidth: number;
  stackWidth: number;
  stackHeight: number;
}

const A4_WIDTH_PX = (210 / 25.4) * 96;

const initialMeasurements: PrintPreviewMeasurements = {
  viewportWidth: 0,
  viewportHeight: 0,
  pageWidth: A4_WIDTH_PX,
  stackWidth: 0,
  stackHeight: 0,
};

// Đặt lề trên trang A4 của Paged.js để fragment của template không lặp padding giữa các mục.
function createPrintStylesheet(): string {
  return `
    @page {
      /* Khai báo khổ và hướng thống nhất để Paged.js tạo trang dọc A4. */
      size: A4 portrait;
      margin: 15mm 15mm 18mm;
    }

    /* Paged.js đưa các section ra ngoài article, nên trang phải kế thừa lại token và typography của giấy. */
    .pagedjs_page {
      --paper-ink: var(--charred-ash);
      --paper-muted: var(--muted-ash);
      --paper-accent: var(--ember-core);
      --paper-border: var(--hairline);
      color: var(--paper-ink);
      font-family: var(--font-family-sans);
      font-size: var(--font-size-caption);
      line-height: 1.5;
      overflow-wrap: anywhere;
    }

    .${templateStyles.engineeringFocused} .pagedjs_page {
      --paper-accent: var(--charred-ash);
    }

    .${templateStyles.harvardClassic} .pagedjs_page {
      --paper-accent: var(--charred-ash);
    }

    .${templateStyles.paper} {
      display: block !important;
      box-sizing: border-box !important;
      width: 100% !important;
      max-width: none !important;
      min-height: 0 !important;
      margin: 0 !important;
      padding: 0 !important;
      border: 0 !important;
      gap: 0 !important;
      break-inside: auto;
    }

    .${templateStyles.paper} > * + * {
      margin-top: var(--space-24) !important;
    }

    .${templateStyles.engineeringFocused} > * + * {
      margin-top: var(--space-20) !important;
    }

    .${templateStyles.harvardClassic} > * + * {
      margin-top: var(--space-16) !important;
    }

    /* Section và danh sách được phép phân mảnh; chỉ giữ tiêu đề cạnh nội dung kế tiếp. */
    .${templateStyles.documentSection} {
      break-inside: auto;
    }

    .${templateStyles.entryList} {
      display: block;
    }

    .${templateStyles.documentEntry} + .${templateStyles.documentEntry} {
      margin-top: var(--space-16);
    }

    .${templateStyles.engineeringFocused} .${templateStyles.documentEntry} + .${templateStyles.documentEntry} {
      margin-top: var(--space-12);
    }

    .${templateStyles.documentSectionTitle} {
      break-after: avoid;
      page-break-after: avoid;
    }

    .${templateStyles.entryHeading} {
      break-after: avoid;
      page-break-after: avoid;
    }

    .${templateStyles.documentParagraph} {
      orphans: 3;
      widows: 3;
    }
  `;
}

// Chia text node quá dài thành các span inline để Paged.js có điểm ngắt ổn định mà không đổi nội dung CV.
function preparePrintSource(source: HTMLElement): HTMLElement {
  const clone = source.cloneNode(true) as HTMLElement;

  for (const paragraph of clone.querySelectorAll<HTMLElement>(
    `.${templateStyles.documentParagraph}`,
  )) {
    // Các paragraph hiện là text thuần; bỏ qua markup lồng nhau để không làm mất cấu trúc tương lai.
    const textNode = paragraph.firstChild;
    if (paragraph.childNodes.length !== 1 || textNode?.nodeType !== Node.TEXT_NODE) {
      continue;
    }

    const content = textNode.textContent ?? "";
    if (content.length <= 240) {
      continue;
    }

    paragraph.replaceChildren(
      ...splitPrintText(content).map((chunk) => {
        const span = window.document.createElement("span");
        span.textContent = chunk;
        return span;
      }),
    );
  }

  return clone;
}

// Dựng các trang in từ template thật, giữ cùng document và mẫu với Editor/Live Preview.
export function CvPrintPreview({
  cvDocument,
  selectedTemplate,
  validationErrors,
  onBackToEditor,
}: CvPrintPreviewProps) {
  const sourceRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const onBackToEditorRef = useRef(onBackToEditor);
  const previewHostRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<PrintPreviewStatus>("loading");
  const [pageCount, setPageCount] = useState(0);
  const [renderedFingerprint, setRenderedFingerprint] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  // Mở với Fit Page để một trang A4 vừa vùng xem ngay từ đầu.
  const [zoomMode, setZoomMode] = useState<CvPreviewZoomMode>("fit-page");
  const [manualScale, setManualScale] = useState(1);
  // Thu sidebar về icon rail mặc định để ưu tiên diện tích tài liệu.
  const [toolsCollapsed, setToolsCollapsed] = useState(true);
  const [pdfExportError, setPdfExportError] = useState<string | null>(null);
  const [isPdfExporting, setIsPdfExporting] = useState(false);
  const [pdfExportComplete, setPdfExportComplete] = useState(false);
  const exportInFlightRef = useRef(false);
  const exportAbortRef = useRef<AbortController | null>(null);
  const auth = useAuth();
  const [measurements, setMeasurements] =
    useState<PrintPreviewMeasurements>(initialMeasurements);
  const messages = cvBuilderMessages.printPreview;
  const hasContent = hasCvPreviewContent(cvDocument);
  const currentFingerprint = getCvDraftFingerprint(cvDocument, selectedTemplate);
  const hasCurrentPagedPreview = isPagedPreviewCurrent(
    status,
    renderedFingerprint,
    currentFingerprint,
  );
  const visibleStatus: PrintPreviewStatus =
    status === "error" ? "error" : hasCurrentPagedPreview ? "ready" : "loading";
  const issues = Object.values(validationErrors).filter(
    (message): message is string => Boolean(message),
  );
  const pdfExportBlockReason = getPdfExportBlockReason({
    hasContent,
    status: visibleStatus,
    hasValidationErrors: issues.length > 0,
  });
  const scale = getCvPreviewScale(zoomMode, measurements, manualScale);
  const frameWidth = measurements.stackWidth * scale;
  const frameHeight = measurements.stackHeight * scale;
  const PreviewTemplate = getCvTemplateDefinition(selectedTemplate).Component;

  // Cập nhật callback quay lại mà không đóng rồi mở lại hộp thoại khi workspace render.
  useEffect(() => {
    onBackToEditorRef.current = onBackToEditor;
  }, [onBackToEditor]);

  // Dùng dialog modal của trình duyệt để khóa focus và nền; sau khi đóng trả focus về Editor.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }

    // Khi nút mở viewer bị gỡ cùng workspace, body không phải đích focus có thể phục hồi.
    const activeElement = window.document.activeElement;
    const previousFocus =
      activeElement instanceof HTMLElement && activeElement !== window.document.body
        ? activeElement
        : null;
    if (!dialog.open) {
      dialog.showModal();
    }

    return () => {
      if (dialog.open) {
        dialog.close();
      }
      window.requestAnimationFrame(() => {
        if (previousFocus?.isConnected) {
          previousFocus.focus({ preventScroll: true });
          return;
        }
        window.document.getElementById("cv-full-name")?.focus({ preventScroll: true });
      });
    };
  }, []);

  // Phân trang khi mở màn hình hoặc khi CV/mẫu đổi; output cũ bị gỡ trước lần dựng mới.
  useEffect(() => {
    if (!hasContent) {
      // Không cập nhật state đồng bộ trong effect; fingerprint hiện tại đã chặn export output cũ.
      return;
    }

    const source = sourceRef.current?.firstElementChild;
    const host = previewHostRef.current;

    if (!(source instanceof HTMLElement) || !host) {
      setStatus("error");
      return;
    }

    const sourceElement: HTMLElement = source;
    const outputHost: HTMLDivElement = host;

    let cancelled = false;
    let activePreviewer: PagedJsPreviewerInstance | null = null;
    let renderPending = false;
    let cleanupRequested = false;
    let previewerDestroyed = false;
    const pageOutput = window.document.createElement("div");
    // Giữ class biến thể trên host để CSS Modules còn nhận diện template sau khi Paged.js tách article.
    pageOutput.className = `${styles.printPaginationOutput} ${
      getCvTemplateDefinition(selectedTemplate).className
    }`;
    // Gắn staging ra ngoài cây React để Paged.js tiếp tục thấy DOM trong lúc React chuyển màn hình.
    pageOutput.style.position = "fixed";
    pageOutput.style.top = "0";
    pageOutput.style.left = "-10000px";
    pageOutput.style.width = "210mm";
    pageOutput.style.visibility = "hidden";
    pageOutput.style.pointerEvents = "none";
    window.document.body.appendChild(pageOutput);
    setStatus("loading");
    setPageCount(0);
    setMeasurements(initialMeasurements);

    // Chờ Paged.js dùng xong stylesheet trước khi gỡ tài nguyên khi component đóng.
    function destroyPreviewer() {
      if (renderPending) {
        cleanupRequested = true;
        return;
      }

      if (activePreviewer && !previewerDestroyed) {
        cleanupPagedJsPreviewer(activePreviewer);
        previewerDestroyed = true;
      }
      pageOutput.remove();
    }

    async function paginateCv() {
      try {
        // Đợi Inter tải xong để phép đo chiều cao và vị trí ngắt trang ổn định.
        await window.document.fonts.ready;
        if (cancelled) {
          return;
        }

        const Previewer = await loadPagedJsPreviewer();
        const stylesheet = {
          [window.location.href]: createPrintStylesheet(),
        };
        // Truyền CSS riêng và tuần tự hóa preview để hai lần render không tranh nhau stylesheet Paged.js.
        const flow = await runPagedJsRender(async () => {
          if (cancelled) {
            return null;
          }

          const previewer = new Previewer();
          activePreviewer = previewer;
          renderPending = true;
          try {
            return await previewer.preview(
              preparePrintSource(sourceElement),
              [stylesheet],
              pageOutput,
            );
          } finally {
            renderPending = false;
            if (cleanupRequested) {
              destroyPreviewer();
            }
          }
        });

        if (cancelled || !flow) {
          return;
        }

        if (flow.total < 1) {
          throw new Error("Paged.js không tạo trang nào cho CV hiện tại.");
        }

        // Ngắt ResizeObserver của Paged.js trước khi chuyển trang sang khung xem có CSS và zoom riêng.
        if (activePreviewer) {
          freezePagedJsPreviewer(activePreviewer);
        }

        // Chỉ chuyển các trang đã hoàn tất vào vùng trống do React render; Paged.js không sửa cây React.
        pageOutput.style.removeProperty("position");
        pageOutput.style.removeProperty("top");
        pageOutput.style.removeProperty("left");
        pageOutput.style.removeProperty("width");
        pageOutput.style.removeProperty("visibility");
        pageOutput.style.removeProperty("pointer-events");
        outputHost.replaceChildren(pageOutput);
        setPageCount(flow.total);
        setRenderedFingerprint(getCvDraftFingerprint(cvDocument, selectedTemplate));
        setStatus("ready");
      } catch (error) {
        // Nếu dựng thất bại, gỡ stylesheet của lượt này để lần thử lại bắt đầu sạch.
        destroyPreviewer();
        if (!cancelled) {
          // Chỉ ghi loại lỗi và frame stack trong development, không đưa thông điệp CV vào log.
          if (process.env.NODE_ENV === "development") {
            console.error(
              "[CV Builder] Không dựng được Print Preview.",
              getPrintPreviewErrorDiagnostic(error),
            );
          }
          setRenderedFingerprint(null);
          setStatus("error");
        }
      }
    }

    void paginateCv();

    return () => {
      cancelled = true;
      destroyPreviewer();
    };
  }, [cvDocument, hasContent, retryCount, selectedTemplate]);

  // Đo khổ trang và viewport để áp dụng zoom chỉ cho phần nhìn thấy.
  useEffect(() => {
    if (status !== "ready") {
      return;
    }

    const viewport = viewportRef.current;
    const host = previewHostRef.current;
    const pageStack = host?.querySelector<HTMLElement>(".pagedjs_pages");
    const firstPage = host?.querySelector<HTMLElement>(".pagedjs_page");

    if (!viewport || !pageStack || !firstPage) {
      return;
    }

    const previewViewport: HTMLDivElement = viewport;
    const previewPageStack: HTMLElement = pageStack;
    const previewFirstPage: HTMLElement = firstPage;

    let measurementFrame = 0;
    let disposed = false;

    function measure() {
      if (disposed) {
        return;
      }

      const viewportStyle = window.getComputedStyle(previewViewport);
      const viewportWidth = Math.max(
        0,
        previewViewport.clientWidth -
          Number.parseFloat(viewportStyle.paddingLeft) -
          Number.parseFloat(viewportStyle.paddingRight),
      );
      const viewportHeight = Math.max(
        0,
        previewViewport.clientHeight -
          Number.parseFloat(viewportStyle.paddingTop) -
          Number.parseFloat(viewportStyle.paddingBottom),
      );
      const pageWidth = previewFirstPage.offsetWidth;
      const stackWidth = previewPageStack.offsetWidth;
      const stackHeight = previewPageStack.offsetHeight;

      // Chỉ cập nhật sau khi Flexbox cấp kích thước thật cho vùng Preview.
      if (
        viewportWidth <= 0 ||
        viewportHeight <= 0 ||
        pageWidth <= 0 ||
        stackWidth <= 0 ||
        stackHeight <= 0
      ) {
        return;
      }

      const nextMeasurements = {
        viewportWidth,
        viewportHeight,
        pageWidth,
        stackWidth,
        stackHeight,
      };

      setMeasurements((current) => {
        const unchanged = Object.keys(nextMeasurements).every((key) => {
          const measurementKey = key as keyof PrintPreviewMeasurements;
          return Math.abs(
            current[measurementKey] - nextMeasurements[measurementKey],
          ) < 1;
        });

        return unchanged ? current : nextMeasurements;
      });
    }

    // Gom nhiều ResizeObserver callback vào một frame để tránh đo dồn và không tự lặp layout.
    function scheduleMeasure() {
      if (disposed) {
        return;
      }

      if (measurementFrame) {
        window.cancelAnimationFrame(measurementFrame);
      }

      measurementFrame = window.requestAnimationFrame(() => {
        measurementFrame = 0;
        measure();
      });
    }

    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(scheduleMeasure);
      observer.observe(previewViewport);
      observer.observe(previewPageStack);
      scheduleMeasure();

      return () => {
        disposed = true;
        observer.disconnect();
        if (measurementFrame) {
          window.cancelAnimationFrame(measurementFrame);
        }
      };
    }

    scheduleMeasure();
    window.addEventListener("resize", scheduleMeasure);
    return () => {
      disposed = true;
      window.removeEventListener("resize", scheduleMeasure);
      if (measurementFrame) {
        window.cancelAnimationFrame(measurementFrame);
      }
    };
  }, [pageCount, status]);

  // Bắt đầu zoom thủ công từ tỷ lệ hiện tại để thao tác cộng/trừ không nhảy mức.
  function adjustManualZoom(direction: -1 | 1) {
    setManualScale(adjustCvPreviewScale(scale, direction));
    setZoomMode("manual");
  }

  // Hủy ngay yêu cầu xuất PDF đang chạy khi đóng Print Preview hoặc khi tài khoản/phiên thay đổi.
  useEffect(() => {
    return () => {
      exportAbortRef.current?.abort();
    };
  }, [auth.accountEpoch, auth.user?.id]);

  // Kết xuất trực tiếp tệp PDF có lớp văn bản thật qua máy chủ từ bản nháp hiện hành, không mở Print dialog và không tự lưu CV.
  async function handlePdfExport() {
    if (pdfExportBlockReason || isPdfExporting || exportInFlightRef.current) {
      return;
    }

    const host = previewHostRef.current;
    const pageOutput = host?.querySelector<HTMLElement>(`.${styles.printPaginationOutput}`);
    const pages = pageOutput
      ? Array.from(pageOutput.querySelectorAll<HTMLElement>(".pagedjs_page"))
      : [];
    if (!host || pages.length === 0 || !hasCurrentPagedPreview) {
      setPdfExportError(messages.exportPdfError);
      setPdfExportComplete(false);
      return;
    }

    const sessionContext = auth.getSessionContext();
    const controller = new AbortController();
    exportAbortRef.current?.abort();
    exportAbortRef.current = controller;
    exportInFlightRef.current = true;

    setIsPdfExporting(true);
    setPdfExportError(null);
    setPdfExportComplete(false);
    try {
      await exportCvPdfFromServer({
        templateId: selectedTemplate,
        document: cvDocument,
        fileName: createCvPdfFileName(cvDocument.personalInfo.fullName),
        signal: controller.signal,
        auth: {
          getAccessToken: auth.getAccessToken,
          onUnauthorized: auth.notifySessionExpired,
          getSessionContext: auth.getSessionContext,
          expectedAccountEpoch: sessionContext.accountEpoch,
          expectedUserId: sessionContext.userId,
        },
      });
      if (!controller.signal.aborted) {
        setPdfExportComplete(true);
      }
    } catch (error) {
      if (error instanceof CvPdfExportError && (error.code === "aborted" || error.code === "stale-session")) {
        return;
      }
      // Chỉ ghi chẩn đoán đã lọc, không ghi nội dung CV, JWT hoặc thông tin cá nhân.
      if (process.env.NODE_ENV === "development") {
        console.error(
          "[CV Builder] Không thể tạo tệp PDF.",
          getPrintPreviewErrorDiagnostic(error),
        );
      }
      let mappedMessage: string = messages.exportPdfError;
      if (error instanceof CvPdfExportError) {
        switch (error.code) {
          case "unauthenticated":
          case "forbidden":
          case "payload-too-large":
          case "too-many-pages":
          case "invalid-payload":
          case "busy":
          case "timeout":
            mappedMessage = messages.exportErrors[error.code];
            break;
          default:
            mappedMessage = messages.exportPdfError;
        }
      }
      setPdfExportError(mappedMessage);
    } finally {
      if (exportAbortRef.current === controller) {
        exportAbortRef.current = null;
        exportInFlightRef.current = false;
      }
      setIsPdfExporting(false);
    }
  }
  return (
    <dialog
      ref={dialogRef}
      className={styles.printPreviewDialog}
      aria-labelledby="print-preview-heading"
      aria-modal="true"
      // Giữ thao tác Escape trong cùng luồng quay lại Editor để React đóng dialog an toàn.
      onCancel={(event) => {
        event.preventDefault();
        onBackToEditorRef.current();
      }}
    >
      <section className={styles.printViewerShell}>
        <header className={styles.printViewerHeader}>
          <div className={styles.printViewerIdentity}>
            <button
              type="button"
              className={styles.printViewerToolsToggle}
              aria-label={
                toolsCollapsed
                  ? cvBuilderMessages.preview.expandPrintTools
                  : cvBuilderMessages.preview.collapsePrintTools
              }
              aria-controls="print-preview-tools"
              aria-expanded={!toolsCollapsed}
              title={
                toolsCollapsed
                  ? cvBuilderMessages.preview.expandPrintTools
                  : cvBuilderMessages.preview.collapsePrintTools
              }
              onClick={() => setToolsCollapsed((collapsed) => !collapsed)}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <rect x="4" y="5" width="16" height="14" rx="2" />
                <path d="M9 5v14M13 9h4M13 12h4" />
              </svg>
            </button>
            <div>
              <h2 id="print-preview-heading" className={styles.printViewerTitle}>
                {messages.title}
              </h2>
              <p className={styles.srOnly}>{messages.description}</p>
            </div>
          </div>

          <div className={styles.printViewerActions}>
            {hasCurrentPagedPreview ? (
              <span className={styles.printPageCount} aria-live="polite">
                {messages.pageCount(pageCount)}
              </span>
            ) : null}
            <output className={styles.printViewerZoomReadout} aria-live="polite">
              {Math.round(scale * 100)}%
            </output>
            {/* Tải trực tiếp PDF từ đúng các trang Paged.js đang xem. */}
            <button
              type="button"
              className={styles.printViewerExportButton}
              onClick={handlePdfExport}
              disabled={pdfExportBlockReason !== null || isPdfExporting}
              aria-busy={isPdfExporting}
              aria-describedby={
                issues.length > 0
                  ? "print-preview-validation"
                  : pdfExportError
                    ? "print-preview-pdf-error"
                    : "print-preview-pdf-hint"
              }
            >
              {isPdfExporting
                ? messages.exportPdfProcessing
                : pdfExportError
                  ? messages.exportPdfRetry
                  : messages.exportPdf}
            </button>
            <button
              type="button"
              className={styles.printViewerCloseButton}
              aria-label={messages.backToEditor}
              title={messages.backToEditor}
              onClick={() => onBackToEditorRef.current()}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="m6 6 12 12M18 6 6 18" />
              </svg>
            </button>
          </div>
        </header>

        <div
          className={styles.printViewerLayout}
          data-tools-expanded={!toolsCollapsed}
        >
          <aside
            className={styles.printViewerTools}
            id="print-preview-tools"
            aria-label={cvBuilderMessages.preview.printToolsLabel}
          >
            {!toolsCollapsed ? (
              <p className={styles.printViewerToolsHeading}>
                {cvBuilderMessages.preview.printToolsLabel}
              </p>
            ) : null}
            <div
              className={styles.printViewerToolGroup}
              role="group"
              aria-label={cvBuilderMessages.preview.zoomModeLabel}
            >
              <button
                type="button"
                className={styles.printViewerToolButton}
                aria-label={cvBuilderMessages.preview.fitPage}
                aria-pressed={zoomMode === "fit-page"}
                title={cvBuilderMessages.preview.fitPage}
                disabled={!hasCurrentPagedPreview}
                onClick={() => setZoomMode("fit-page")}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <rect x="6" y="3.5" width="12" height="17" rx="1.5" />
                  <path d="M9 7h6M9 10h6" />
                </svg>
                <span>{cvBuilderMessages.preview.fitPage}</span>
              </button>
              <button
                type="button"
                className={styles.printViewerToolButton}
                aria-label={cvBuilderMessages.preview.fitWidth}
                aria-pressed={zoomMode === "fit-width"}
                title={cvBuilderMessages.preview.fitWidth}
                disabled={!hasCurrentPagedPreview}
                onClick={() => setZoomMode("fit-width")}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M4 7h16M4 17h16M7 4 4 7l3 3M17 14l3 3-3 3" />
                </svg>
                <span>{cvBuilderMessages.preview.fitWidth}</span>
              </button>
            </div>
            <div
              className={styles.printViewerToolGroup}
              role="group"
              aria-label={cvBuilderMessages.preview.zoomControlsLabel}
            >
              <button
                type="button"
                className={styles.printViewerToolButton}
                aria-label={cvBuilderMessages.preview.zoomOut}
                title={cvBuilderMessages.preview.zoomOut}
                disabled={scale <= 0.35 || !hasCurrentPagedPreview}
                onClick={() => adjustManualZoom(-1)}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <circle cx="10.5" cy="10.5" r="6.5" />
                  <path d="m15.5 15.5 4 4M7.5 10.5h6" />
                </svg>
                <span>{cvBuilderMessages.preview.zoomOut}</span>
              </button>
              <button
                type="button"
                className={styles.printViewerToolButton}
                aria-label={cvBuilderMessages.preview.zoomIn}
                title={cvBuilderMessages.preview.zoomIn}
                disabled={scale >= 1.5 || !hasCurrentPagedPreview}
                onClick={() => adjustManualZoom(1)}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <circle cx="10.5" cy="10.5" r="6.5" />
                  <path d="m15.5 15.5 4 4M7.5 10.5h6M10.5 7.5v6" />
                </svg>
                <span>{cvBuilderMessages.preview.zoomIn}</span>
              </button>
            </div>
          </aside>

          <div className={styles.printViewerContent}>
            {issues.length > 0 ? (
              <div className={styles.printValidationNotice} role="alert">
                <p>{messages.validationSummary}</p>
                <ul>
                  {issues.map((issue, index) => (
                    <li key={`${issue}-${index}`}>{issue}</li>
                  ))}
                </ul>
              </div>
            ) : null}

            {!hasContent ? (
              <div className={styles.printEmptyState} role="status">
                <h3>{messages.emptyTitle}</h3>
                <p>{messages.emptyDescription}</p>
                <button
                  type="button"
                  className={styles.printViewerExportButton}
                  onClick={() => onBackToEditorRef.current()}
                >
                  {messages.backToEditor}
                </button>
              </div>
            ) : (
              <>
                {visibleStatus === "loading" ? (
                  <p className={styles.printStatusMessage} role="status">
                    {messages.loading}
                  </p>
                ) : null}

                {visibleStatus === "error" ? (
                  <div className={styles.printErrorState} role="alert">
                    <p>{messages.renderError}</p>
                    <button
                      type="button"
                      className={styles.printViewerExportButton}
                      onClick={() => setRetryCount((count) => count + 1)}
                    >
                      {messages.retry}
                    </button>
                  </div>
                ) : null}

                {issues.length > 0 ? (
                  <p className={styles.printStatusMessage} id="print-preview-validation">
                    {messages.exportPdfValidation}
                  </p>
                ) : null}

                {pdfExportError ? (
                  <p className={styles.printErrorState} id="print-preview-pdf-error" role="alert">
                    {pdfExportError}
                  </p>
                ) : null}

                {pdfExportComplete ? (
                  <p className={styles.printStatusMessage} role="status" aria-live="polite">
                    {messages.exportPdfSuccess}
                  </p>
                ) : null}

                {issues.length === 0 ? (
                  <p className={styles.pdfExportHint} id="print-preview-pdf-hint">
                    {messages.exportPdfHint}
                  </p>
                ) : null}

                <div className={styles.printViewerStage} ref={viewportRef}>
                  <div
                    className={styles.printPreviewFrame}
                    style={{ width: frameWidth, height: frameHeight }}
                  >
                    <div
                      className={styles.printPreviewScaledContent}
                      style={{ transform: `translateX(-50%) scale(${scale})` }}
                      ref={previewHostRef}
                    />
                  </div>
                </div>
              </>
            )}
          </div>
        </div>

        {hasContent ? (
          <div ref={sourceRef} className={styles.printSource} aria-hidden="true">
            <PreviewTemplate document={cvDocument} />
          </div>
        ) : null}
      </section>
    </dialog>
  );
}
