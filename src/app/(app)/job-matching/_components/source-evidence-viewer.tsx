// Đánh dấu Client Component vì trình xem bằng chứng quản lý tab CV/PDF/JD, tìm kiếm và cuộn tới thẻ `<mark>`.
"use client";

// Nhóm import React, icon Lucide, helper API/cache PDF, bộ định dạng tài liệu nguồn và CSS module.
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react"; // Hooks điều khiển tab, bộ đếm focus và highlight memoized.
import {
  AlertCircle,
  ExternalLink,
  Loader2,
  RotateCcw,
  Search,
  X,
} from "lucide-react";
import { formatJobMatchingError } from "../_lib/job-matching-api";
import {
  getCachedPdfBlobUrl,
  loadOrGetPdfBlobUrl,
  prefetchPdfBlobUrl,
} from "../_lib/job-matching-cache";
import {
  normalizeDisplayFragment,
  parseSourceDocumentBlocks,
  type TextSlice,
} from "../_lib/source-document-formatter";
import type { MatchingRequirement } from "../_lib/job-matching-types";
import { jobMatchingContent } from "../_content/vi";
import s from "../job-matching.module.css";

export type SourceViewerTab = "cv" | "pdf" | "jd";

interface SourceEvidenceViewerProps {
  cvTitle: string;
  cvRawText: string;
  uploadedCvId?: string | null;
  pdfUrlOverride?: string | null;
  cacheUserKey?: string | null;
  jdTitle: string;
  jdRawText: string;
  activeTab: SourceViewerTab;
  onChangeTab: (tab: SourceViewerTab) => void;
  selectedRequirement: MatchingRequirement | null;
  selectedRequirementTitle: string | null;
  primaryEvidenceId: string | null;
  focusNonce: number;
  isSearchOpen: boolean;
  onToggleSearch: () => void;
  searchFocusNonce: number;
  isMobileOpen: boolean;
  onCloseMobile: () => void;
}

interface HighlightTarget {
  start: number | null;
  end: number | null;
  quote: string;
  isPrimary: boolean;
  variant: "jd" | "cv";
}

interface ResolvedSpan {
  start: number;
  end: number;
  variant: "jd" | "cv" | "search";
  isPrimary: boolean;
  priority: number;
}

interface ResolvedHighlightsResult {
  accepted: ResolvedSpan[];
  scrollTargetSpan: ResolvedSpan | null;
  matchedCount: number;
  totalTargets: number;
  searchMatchCount: number;
}

// Ánh xạ lớp CSS cho từng loại đánh dấu trích dẫn / từ khóa tìm kiếm.
function getMarkClassName(span: ResolvedSpan): string {
  if (span.variant === "search") return s.sourceMarkSearch;
  if (span.variant === "jd") {
    return span.isPrimary ? s.sourceMarkJdPrimary : s.sourceMarkJd;
  }
  return span.isPrimary ? s.sourceMarkCvPrimary : s.sourceMarkCv;
}

// Số lượng kết quả tìm kiếm tối đa được tô sáng cùng lúc trong một tài liệu để tránh lag giao diện.
const MAX_SEARCH_HIGHLIGHTS = 80;

// Chuẩn hóa khoảng trắng và chữ thường để đối chiếu lỏng độ khớp trích dẫn theo span.
function normalizeLooseText(text: string): string {
  return text.trim().replace(/\s+/g, " ").toLowerCase();
}

// Thoát ký tự đặc biệt trước khi ghép biểu thức chính quy từ trích dẫn gốc.
function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Tìm vị trí [start, end] của một trích dẫn trong văn bản gốc (ưu tiên spanStart..spanEnd nếu còn khớp).
function locateQuoteSpan(
  text: string,
  target: HighlightTarget,
): { start: number; end: number } | null {
  if (!text) return null;

  if (
    target.start !== null &&
    target.end !== null &&
    target.start >= 0 &&
    target.end > target.start &&
    target.end <= text.length
  ) {
    const slice = text.slice(target.start, target.end);
    if (!target.quote.trim()) {
      return { start: target.start, end: target.end };
    }
    const normSlice = normalizeLooseText(slice);
    const normQuote = normalizeLooseText(target.quote);
    if (
      normSlice === normQuote ||
      normSlice.includes(normQuote) ||
      normQuote.includes(normSlice)
    ) {
      return { start: target.start, end: target.end };
    }
  }

  const trimmedQuote = target.quote.trim();
  if (!trimmedQuote) return null;

  // Fallback 1: khớp trực tiếp không phân biệt hoa thường.
  const lowerText = text.toLowerCase();
  const directIdx = lowerText.indexOf(trimmedQuote.toLowerCase());
  if (directIdx !== -1) {
    return { start: directIdx, end: directIdx + trimmedQuote.length };
  }

  // Fallback 2: cho phép khoảng trắng/ngắt dòng (\n) linh hoạt giữa các từ khi trích xuất từ PDF.
  if (trimmedQuote.length <= 1500) {
    const tokens = trimmedQuote.split(/\s+/).filter(Boolean);
    if (tokens.length > 1 && tokens.length <= 120) {
      const pattern = tokens.map(escapeRegex).join("\\s+");
      const regex = new RegExp(pattern, "i");
      const match = regex.exec(text);
      if (match && match[0]) {
        return { start: match.index, end: match.index + match[0].length };
      }
    }
  }

  return null;
}

/**
 * Định vị toàn bộ khoảng tô sáng hợp lệ (`accepted`) theo thứ tự ưu tiên
 * (từ khóa tìm kiếm > trích dẫn chính > trích dẫn phụ) và xác định đúng 1 span cần cuộn tới.
 */
function buildResolvedSpans(
  text: string,
  targets: readonly HighlightTarget[],
  searchQuery: string,
): ResolvedHighlightsResult {
  if (!text) {
    return {
      accepted: [],
      scrollTargetSpan: null,
      matchedCount: 0,
      totalTargets: targets.length,
      searchMatchCount: 0,
    };
  }

  const candidates: ResolvedSpan[] = [];
  let matchedCount = 0;

  for (const target of targets) {
    const located = locateQuoteSpan(text, target);
    if (!located) continue;
    matchedCount += 1;
    candidates.push({
      start: located.start,
      end: located.end,
      variant: target.variant,
      isPrimary: target.isPrimary,
      priority: target.isPrimary ? 2 : 1,
    });
  }

  const trimmedQuery = searchQuery.trim();
  let searchMatchCount = 0;
  if (trimmedQuery.length > 0) {
    const lowerText = text.toLowerCase();
    const lowerQuery = trimmedQuery.toLowerCase();
    let fromIndex = 0;
    while (searchMatchCount < MAX_SEARCH_HIGHLIGHTS) {
      const found = lowerText.indexOf(lowerQuery, fromIndex);
      if (found === -1) break;
      searchMatchCount += 1;
      candidates.push({
        start: found,
        end: found + trimmedQuery.length,
        variant: "search",
        isPrimary: searchMatchCount === 1,
        priority: 3,
      });
      fromIndex = found + Math.max(1, trimmedQuery.length);
    }
  }

  if (candidates.length === 0) {
    return {
      accepted: [],
      scrollTargetSpan: null,
      matchedCount: 0,
      totalTargets: targets.length,
      searchMatchCount: 0,
    };
  }

  // Giữ các vùng tô sáng theo độ ưu tiên cao xuống thấp và loại bỏ vùng chồng lấn.
  const orderedByPriority = [...candidates].sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    return a.start - b.start;
  });

  const accepted: ResolvedSpan[] = [];
  for (const item of orderedByPriority) {
    const overlaps = accepted.some(
      (existing) => item.start < existing.end && item.end > existing.start,
    );
    if (!overlaps) {
      accepted.push(item);
    }
  }

  accepted.sort((a, b) => a.start - b.start);

  const hasSearchMatch = accepted.some((item) => item.variant === "search");
  const hasPrimaryTarget = accepted.some(
    (item) => item.variant !== "search" && item.isPrimary,
  );
  const scrollTargetSpan =
    accepted.find((span) => {
      if (hasSearchMatch) return span.variant === "search";
      if (hasPrimaryTarget) return span.variant !== "search" && span.isPrimary;
      return true;
    }) ?? null;

  return {
    accepted,
    scrollTargetSpan,
    matchedCount,
    totalTargets: targets.length,
    searchMatchCount,
  };
}

/**
 * Render một hoặc nhiều `TextSlice` (đã giữ nguyên offset gốc) kèm `<mark>` tô sáng
 * ở những đoạn giao với `acceptedSpans`; nối khoảng trắng giữa 2 dòng mềm mà không cắt đứt highlight.
 */
function renderSlicesWithMarks(
  rawText: string,
  slices: readonly TextSlice[],
  acceptedSpans: readonly ResolvedSpan[],
  scrollTargetSpan: ResolvedSpan | null,
  scrollTracker: { assigned: boolean },
  keyPrefix: string,
): ReactNode[] {
  const nodes: ReactNode[] = [];

  slices.forEach((slice, sliceIdx) => {
    // Nếu nối giữa 2 dòng mềm, đặt dấu cách vào trong cùng <mark> nếu highlight bắc cầu qua xuống dòng.
    if (sliceIdx > 0) {
      const prevEnd = slices[sliceIdx - 1].end;
      const bridgingSpan = acceptedSpans.find(
        (sp) => sp.start <= prevEnd && sp.end >= slice.start,
      );
      if (bridgingSpan) {
        nodes.push(
          <mark
            key={`${keyPrefix}-gap-${sliceIdx}`}
            className={getMarkClassName(bridgingSpan)}
          >
            {" "}
          </mark>,
        );
      } else {
        nodes.push(" ");
      }
    }

    if (acceptedSpans.length === 0) {
      nodes.push(
        normalizeDisplayFragment(rawText.slice(slice.start, slice.end)),
      );
      return;
    }

    let cursor = slice.start;
    for (let spIdx = 0; spIdx < acceptedSpans.length; spIdx += 1) {
      const span = acceptedSpans[spIdx];
      if (span.end <= slice.start) continue;
      if (span.start >= slice.end) break;

      const markStart = Math.max(slice.start, span.start);
      const markEnd = Math.min(slice.end, span.end);
      if (markStart >= markEnd) continue;

      if (markStart > cursor) {
        nodes.push(
          normalizeDisplayFragment(rawText.slice(cursor, markStart)),
        );
      }

      const isScrollTarget =
        !scrollTracker.assigned && span === scrollTargetSpan;
      if (isScrollTarget) {
        scrollTracker.assigned = true;
      }

      nodes.push(
        <mark
          key={`${keyPrefix}-${sliceIdx}-${spIdx}`}
          className={getMarkClassName(span)}
          data-scroll-target={isScrollTarget ? "true" : undefined}
        >
          {normalizeDisplayFragment(rawText.slice(markStart, markEnd))}
        </mark>,
      );
      cursor = markEnd;
    }

    if (cursor < slice.end) {
      nodes.push(normalizeDisplayFragment(rawText.slice(cursor, slice.end)));
    }
  });

  return nodes;
}

// Cuộn mượt bên trong chính khung chứa tài liệu đến thẻ <mark data-scroll-target="true"> đầu tiên.
function scrollContainerToMark(container: HTMLDivElement | null) {
  if (!container) return;
  const markEl = container.querySelector<HTMLElement>(
    'mark[data-scroll-target="true"]',
  );
  if (!markEl) return;

  const containerRect = container.getBoundingClientRect();
  const markRect = markEl.getBoundingClientRect();
  const targetTop = Math.max(
    0,
    container.scrollTop +
      (markRect.top - containerRect.top) -
      container.clientHeight / 2 +
      markRect.height / 2,
  );
  container.scrollTo({ top: targetTop, behavior: "smooth" });
}

/**
 * Khung xem tài liệu bên phải kiểu Resume Worded:
 * - Chuyển gọn giữa 3 tab toàn chiều cao: `CV` (tô sáng + cuộn) | `PDF gốc` | `JD` (tô sáng + cuộn).
 * - Chỉ tải tệp PDF gốc khi người dùng bấm tab `PDF gốc`.
 */
export function SourceEvidenceViewer({
  cvTitle,
  cvRawText,
  uploadedCvId,
  pdfUrlOverride,
  cacheUserKey,
  jdTitle,
  jdRawText,
  activeTab,
  onChangeTab,
  selectedRequirement,
  selectedRequirementTitle,
  primaryEvidenceId,
  focusNonce,
  isSearchOpen,
  onToggleSearch,
  searchFocusNonce,
  isMobileOpen,
  onCloseMobile,
}: SourceEvidenceViewerProps) {
  const c = jobMatchingContent.result;
  const [searchQuery, setSearchQuery] = useState("");
  const docScrollRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Quản lý trạng thái tải PDF gốc thông qua RAM cache dùng chung (`job-matching-cache.ts`) để không tải lại khi chuyển phiên.
  const [pdfUrls, setPdfUrls] = useState<Record<string, string>>({});
  const [pdfLoadingId, setPdfLoadingId] = useState<string | null>(null);
  const [pdfError, setPdfError] = useState<{
    cvId: string;
    message: string;
  } | null>(null);

  // Sau 700ms mở phiên, tải ngầm trước tệp PDF gốc để người dùng bấm sang tab `PDF gốc` là hiện ngay.
  useEffect(() => {
    if (pdfUrlOverride || !uploadedCvId || !cacheUserKey) return;
    if (getCachedPdfBlobUrl(cacheUserKey, uploadedCvId)) return;
    const timer = window.setTimeout(() => {
      prefetchPdfBlobUrl(cacheUserKey, uploadedCvId);
    }, 700);
    return () => window.clearTimeout(timer);
  }, [cacheUserKey, pdfUrlOverride, uploadedCvId]);

  // Tải nhị phân tệp PDF gốc của phiên qua lớp cache chung (tái sử dụng Blob URL giữa các lần xem).
  async function loadPdfForCv(cvId: string, forceReload = false) {
    if (!forceReload) {
      const cached =
        pdfUrls[cvId] ?? getCachedPdfBlobUrl(cacheUserKey, cvId) ?? null;
      if (cached) {
        setPdfUrls((prev) => (prev[cvId] ? prev : { ...prev, [cvId]: cached }));
        setPdfError(null);
        return;
      }
    }

    setPdfLoadingId(cvId);
    setPdfError(null);

    try {
      const nextUrl = await loadOrGetPdfBlobUrl(cacheUserKey, cvId, forceReload);
      setPdfUrls((prev) => ({ ...prev, [cvId]: nextUrl }));
    } catch (error) {
      setPdfError({
        cvId,
        message: formatJobMatchingError(error).message,
      });
    } finally {
      setPdfLoadingId((curr) => (curr === cvId ? null : curr));
    }
  }

  const hasPdfSource = Boolean(pdfUrlOverride || uploadedCvId);

  // Khi chuyển sang tab PDF gốc, chủ động nạp PDF nếu chưa có trong cache (bỏ qua nếu dùng pdfUrlOverride trực tiếp).
  const handleSelectTab = (tab: SourceViewerTab) => {
    onChangeTab(tab);
    if (tab === "pdf" && !pdfUrlOverride && uploadedCvId) {
      void loadPdfForCv(uploadedCvId);
    }
  };

  // Chuẩn bị trích dẫn JD của tiêu chí đang chọn.
  const jdTargets = useMemo<HighlightTarget[]>(() => {
    if (!selectedRequirement?.jdQuote) return [];
    return [
      {
        start: selectedRequirement.jdSpanStart,
        end: selectedRequirement.jdSpanEnd,
        quote: selectedRequirement.jdQuote,
        isPrimary: true,
        variant: "jd",
      },
    ];
  }, [selectedRequirement]);

  // Chuẩn bị trích dẫn CV của tiêu chí đang chọn, ưu tiên evidenceId vừa bấm.
  const cvTargets = useMemo<HighlightTarget[]>(() => {
    if (!selectedRequirement) return [];
    const evidences = selectedRequirement.conditions.flatMap(
      (cond) => cond.evidences,
    );
    return evidences.map((ev, idx) => ({
      start: ev.spanStart,
      end: ev.spanEnd,
      quote: ev.cvQuote,
      isPrimary: primaryEvidenceId ? ev.id === primaryEvidenceId : idx === 0,
      variant: "cv",
    }));
  }, [primaryEvidenceId, selectedRequirement]);

  const effectiveTab: SourceViewerTab =
    activeTab === "pdf" && !hasPdfSource ? "cv" : activeTab;

  const activeRawText =
    effectiveTab === "jd"
      ? jdRawText
      : effectiveTab === "cv"
        ? cvRawText
        : "";

  // Phân tích cấu trúc tài liệu (thẻ metadata, tiêu đề, đoạn nối câu, danh sách) theo đúng offset gốc.
  const formattedBlocks = useMemo(() => {
    if (effectiveTab === "pdf" || !activeRawText.trim()) return [];
    return parseSourceDocumentBlocks(activeRawText, effectiveTab);
  }, [activeRawText, effectiveTab]);

  const activeHighlight = useMemo(() => {
    if (effectiveTab === "jd") {
      return buildResolvedSpans(jdRawText, jdTargets, searchQuery);
    }
    if (effectiveTab === "cv") {
      return buildResolvedSpans(cvRawText, cvTargets, searchQuery);
    }
    return null;
  }, [cvRawText, cvTargets, effectiveTab, jdRawText, jdTargets, searchQuery]);

  // Đóng drawer trên màn hình nhỏ khi nhấn phím Escape.
  useEffect(() => {
    if (!isMobileOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onCloseMobile();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isMobileOpen, onCloseMobile]);

  // Cuộn mượt tới thẻ tô sáng đầu tiên trong tài liệu đang mở khi chọn mục hoặc đổi tab.
  useEffect(() => {
    if (effectiveTab === "pdf") return;
    const rafId = window.requestAnimationFrame(() => {
      scrollContainerToMark(docScrollRef.current);
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [
    effectiveTab,
    focusNonce,
    primaryEvidenceId,
    searchQuery,
    selectedRequirement?.id,
  ]);

  // Focus ô tìm từ khóa khi người dùng bấm "Tìm trong CV →".
  useEffect(() => {
    if (searchFocusNonce === 0) return;
    const rafId = window.requestAnimationFrame(() => {
      searchInputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [searchFocusNonce]);

  const activePdfUrl = pdfUrlOverride
    ? pdfUrlOverride
    : uploadedCvId
      ? (pdfUrls[uploadedCvId] ??
        getCachedPdfBlobUrl(cacheUserKey, uploadedCvId) ??
        null)
      : null;
  const activePdfLoading = Boolean(
    !pdfUrlOverride && uploadedCvId && pdfLoadingId === uploadedCvId,
  );
  const activePdfError =
    !pdfUrlOverride && uploadedCvId && pdfError?.cvId === uploadedCvId
      ? pdfError.message
      : null;
  const showSearchInput = isSearchOpen || searchQuery.trim().length > 0;

  return (
    <div
      className={`${s.sourceDrawerBackdrop} ${
        isMobileOpen ? s.sourceDrawerBackdropOpen : ""
      }`}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onCloseMobile();
        }
      }}
    >
      <aside className={s.sourceViewerPanel} aria-label={c.sourceViewerTitle}>
        {/* Thanh điều khiển tài liệu gọn: chuyển CV / PDF gốc / JD + kính lúp tìm nhanh */}
        <div className={s.sourceViewerHeader}>
          <div
            className={s.chipRow}
            role="tablist"
            aria-label={c.sourceViewerTitle}
          >
            <button
              type="button"
              role="tab"
              aria-selected={effectiveTab === "cv"}
              className={
                effectiveTab === "cv" ? `${s.chip} ${s.chipActive}` : s.chip
              }
              onClick={() => handleSelectTab("cv")}
            >
              {c.sourceTabCv}
            </button>
            {hasPdfSource && (
              <button
                type="button"
                role="tab"
                aria-selected={effectiveTab === "pdf"}
                className={
                  effectiveTab === "pdf" ? `${s.chip} ${s.chipActive}` : s.chip
                }
                onClick={() => handleSelectTab("pdf")}
              >
                {c.sourceTabPdf}
              </button>
            )}
            <button
              type="button"
              role="tab"
              aria-selected={effectiveTab === "jd"}
              className={
                effectiveTab === "jd" ? `${s.chip} ${s.chipActive}` : s.chip
              }
              onClick={() => handleSelectTab("jd")}
            >
              {c.sourceTabJd}
            </button>
          </div>

          <div className={s.sourceViewerControls}>
            {effectiveTab === "pdf" && activePdfUrl && (
              <a
                href={activePdfUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={s.btnSmall}
              >
                <ExternalLink size={14} aria-hidden="true" />
                <span>{c.sourcePdfOpenNewTab}</span>
              </a>
            )}
            {effectiveTab !== "pdf" && (
              <button
                type="button"
                className={`${s.iconBtn} ${
                  showSearchInput ? s.btnSmallActive : ""
                }`}
                aria-expanded={showSearchInput}
                aria-label={c.sourceSearchToggle}
                title={c.sourceSearchToggle}
                onClick={onToggleSearch}
              >
                <Search size={15} strokeWidth={1.75} aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              className={`${s.iconBtn} ${s.sourceMobileCloseBtn}`}
              aria-label={c.sourceViewerClose}
              title={c.sourceViewerClose}
              onClick={onCloseMobile}
            >
              <X size={16} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Dải trạng thái 1 dòng báo rõ tiêu chí đang soi và có tô sáng được trích dẫn hay không */}
        {selectedRequirementTitle && effectiveTab !== "pdf" && activeHighlight && (
          <div className={s.sourceStatusBar}>
            <span className={s.sourceStatusText}>
              <span className={s.mutedText}>{c.sourceActiveReqPrefix}</span>{" "}
              <strong>{selectedRequirementTitle}</strong>
            </span>
            <span
              className={
                activeHighlight.matchedCount > 0 ? s.kpiTextSuccess : s.mutedText
              }
            >
              {activeHighlight.matchedCount > 0
                ? c.sourceMatchedShort
                : effectiveTab === "cv"
                  ? c.sourceNoMatchShort
                  : c.sourceQuoteNotFound}
            </span>
          </div>
        )}

        {/* Ô tìm từ khóa nhanh trong CV / JD (ẩn gọn mặc định, mở khi bấm kính lúp) */}
        {effectiveTab !== "pdf" && showSearchInput && (
          <div className={s.sourceSearchWrap}>
            <div className={s.searchBox}>
              <Search
                size={15}
                strokeWidth={1.75}
                aria-hidden="true"
                className={s.searchIcon}
              />
              <input
                ref={searchInputRef}
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={c.sourceSearchPlaceholder}
                aria-label={c.sourceSearchPlaceholder}
                className={s.searchInput}
              />
              {searchQuery && (
                <button
                  type="button"
                  className={s.searchClearBtn}
                  aria-label={c.sourceClearSearch}
                  onClick={() => setSearchQuery("")}
                >
                  <X size={14} strokeWidth={1.75} aria-hidden="true" />
                </button>
              )}
            </div>
            {searchQuery.trim() && activeHighlight && (
              <p className={s.mutedText}>
                Khớp trong {effectiveTab === "cv" ? "CV" : "JD"}:{" "}
                {activeHighlight.searchMatchCount} vị trí
              </p>
            )}
          </div>
        )}

        {/* Thân đọc tài liệu toàn chiều cao */}
        {effectiveTab === "pdf" ? (
          <div className={s.sourcePdfWrap}>
            {activePdfLoading ? (
              <div role="status" className={s.pdfPreviewState}>
                <Loader2 size={18} className={s.spinner} aria-hidden="true" />
                <span>{c.sourcePdfLoading}</span>
              </div>
            ) : activePdfError ? (
              <div role="alert" className={s.pdfPreviewState}>
                <AlertCircle size={18} aria-hidden="true" />
                <span>{activePdfError}</span>
                {uploadedCvId && (
                  <button
                    type="button"
                    className={s.btnSmall}
                    onClick={() => void loadPdfForCv(uploadedCvId, true)}
                  >
                    <RotateCcw size={14} aria-hidden="true" />
                    <span>{c.sourcePdfRetry}</span>
                  </button>
                )}
              </div>
            ) : activePdfUrl ? (
              <iframe
                src={`${activePdfUrl}#toolbar=1&navpanes=0&view=FitH`}
                title={`${c.sourceTabPdf}: ${cvTitle}`}
                className={s.sourcePdfFrame}
              />
            ) : null}
          </div>
        ) : (
          <div ref={docScrollRef} className={s.sourceDocScroll}>
            <div className={s.sourceDocBody}>
              <p className={s.sourceDocTitle}>
                {effectiveTab === "cv" ? `CV · ${cvTitle}` : `JD · ${jdTitle}`}
              </p>
              {effectiveTab === "cv" && !cvRawText.trim() ? (
                <p className={s.mutedText}>{c.sourceNoCvText}</p>
              ) : effectiveTab === "jd" && !jdRawText.trim() ? (
                <p className={s.mutedText}>{c.sourceNoJdText}</p>
              ) : (
                (() => {
                  // Theo dõi cờ đánh dấu scroll target duy nhất qua toàn bộ khối tài liệu đã định dạng.
                  const scrollTracker = { assigned: false };
                  const accepted = activeHighlight?.accepted ?? [];
                  const scrollTargetSpan =
                    activeHighlight?.scrollTargetSpan ?? null;

                  return formattedBlocks.map((block, bIdx) => {
                    if (block.type === "metadata") {
                      return (
                        <dl key={`meta-${bIdx}`} className={s.sourceDocMetaCard}>
                          {block.entries.map((entry, eIdx) => (
                            <div
                              key={`meta-${bIdx}-${eIdx}`}
                              className={s.sourceDocMetaRow}
                            >
                              <dt className={s.sourceDocMetaKey}>
                                {renderSlicesWithMarks(
                                  activeRawText,
                                  [entry.labelSlice],
                                  accepted,
                                  scrollTargetSpan,
                                  scrollTracker,
                                  `m-k-${bIdx}-${eIdx}`,
                                )}
                              </dt>
                              {entry.valueSlice && (
                                <dd className={s.sourceDocMetaVal}>
                                  {renderSlicesWithMarks(
                                    activeRawText,
                                    [entry.valueSlice],
                                    accepted,
                                    scrollTargetSpan,
                                    scrollTracker,
                                    `m-v-${bIdx}-${eIdx}`,
                                  )}
                                </dd>
                              )}
                            </div>
                          ))}
                        </dl>
                      );
                    }

                    if (block.type === "heading") {
                      if (block.level === 2) {
                        return (
                          <h3
                            key={`h2-${bIdx}`}
                            className={
                              bIdx === 0
                                ? `${s.sourceDocH2} ${s.sourceDocH2First}`
                                : s.sourceDocH2
                            }
                          >
                            {renderSlicesWithMarks(
                              activeRawText,
                              [block.slice],
                              accepted,
                              scrollTargetSpan,
                              scrollTracker,
                              `h2-${bIdx}`,
                            )}
                          </h3>
                        );
                      }
                      return (
                        <h4
                          key={`h3-${bIdx}`}
                          className={
                            block.isSubtitle
                              ? s.sourceDocH3Subtitle
                              : s.sourceDocH3
                          }
                        >
                          {renderSlicesWithMarks(
                            activeRawText,
                            [block.slice],
                            accepted,
                            scrollTargetSpan,
                            scrollTracker,
                            `h3-${bIdx}`,
                          )}
                        </h4>
                      );
                    }

                    if (block.type === "list") {
                      return (
                        <ul
                          key={`ul-${bIdx}`}
                          className={
                            block.style === "implicit"
                              ? `${s.sourceDocList} ${s.sourceDocListImplicit}`
                              : s.sourceDocList
                          }
                        >
                          {block.items.map((itemSlices, itemIdx) => (
                            <li
                              key={`li-${bIdx}-${itemIdx}`}
                              className={s.sourceDocListItem}
                            >
                              {renderSlicesWithMarks(
                                activeRawText,
                                itemSlices,
                                accepted,
                                scrollTargetSpan,
                                scrollTracker,
                                `li-${bIdx}-${itemIdx}`,
                              )}
                            </li>
                          ))}
                        </ul>
                      );
                    }

                    return (
                      <p key={`p-${bIdx}`} className={s.sourceDocP}>
                        {renderSlicesWithMarks(
                          activeRawText,
                          block.slices,
                          accepted,
                          scrollTargetSpan,
                          scrollTracker,
                          `p-${bIdx}`,
                        )}
                      </p>
                    );
                  });
                })()
              )}
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
