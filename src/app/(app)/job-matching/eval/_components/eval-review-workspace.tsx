// Đánh dấu Client Component của Next.js vì workspace dùng hooks trạng thái, localStorage/fetch và sự kiện bàn phím.
"use client";

// Nhóm import từ Next.js, React, thư viện icon Lucide, khung AppShell và các module Job Matching dùng chung.
import Link from "next/link"; // Điều hướng phía client quay lại trang `/job-matching` chính.
import { useCallback, useEffect, useMemo, useRef, useState } from "react"; // React hooks quản lý state, bộ lọc memoized và ref cuộn/hủy request.
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  FileText,
  Loader2,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  SkipForward,
  X,
} from "lucide-react";
import {
  AppShellColumns,
  AppShellDetail,
  AppShellList,
} from "@/components/shell/app-shell";
import type {
  EvalBundleStats,
  EvalFeedbackEntry,
  EvalFeedbackVerdict,
  EvalReviewItem,
  EvalReviewSummary,
} from "@/app/api/job-matching/eval/_lib/eval-store";
import {
  ALIGNMENT_STATUS_LABELS,
  ANALYSIS_STATUS_LABELS,
} from "../../_content/vi";
import { MatchingResultPanel } from "../../_components/matching-result-panel";
import {
  SourceEvidenceViewer,
  type SourceViewerTab,
} from "../../_components/source-evidence-viewer";
import s from "../../job-matching.module.css";

type StatusFilterKey =
  | "all"
  | "matched"
  | "incompatible_domain"
  | "extraction_failed";

type FeedbackFilterKey = "all" | "unreviewed" | "issue" | "ok" | "skip";

const STATUS_FILTER_OPTIONS: ReadonlyArray<{
  key: StatusFilterKey;
  label: string;
}> = [
  { key: "all", label: "Tất cả" },
  { key: "matched", label: "Đã chấm" },
  { key: "incompatible_domain", label: "Lệch ngành" },
  { key: "extraction_failed", label: "Lỗi bóc tách" },
];

const FEEDBACK_FILTER_OPTIONS: ReadonlyArray<{
  key: FeedbackFilterKey;
  label: string;
}> = [
  { key: "all", label: "Mọi đánh giá" },
  { key: "unreviewed", label: "Chưa duyệt" },
  { key: "issue", label: "Có vấn đề" },
  { key: "ok", label: "Ổn" },
  { key: "skip", label: "Bỏ qua" },
];

// Class màu semantic cho badge trạng thái danh sách 100 CV.
function getToneClass(
  tone: "neutral" | "warning" | "success" | "danger",
): string {
  switch (tone) {
    case "success":
      return s.toneSuccess;
    case "warning":
      return s.toneWarning;
    case "danger":
      return s.toneDanger;
    default:
      return s.toneNeutral;
  }
}

// Class màu semantic cho điểm phân loại Đỏ / Vàng / Xanh.
function getScoreToneClass(
  classification: "red" | "yellow" | "green" | null,
): string {
  if (classification === "green") return s.toneSuccess;
  if (classification === "yellow") return s.toneWarning;
  if (classification === "red") return s.toneDanger;
  return s.toneNeutral;
}

// Nhãn tiếng Việt ngắn cho verdict feedback.
function getVerdictBadge(verdict: EvalFeedbackVerdict | null | undefined): {
  label: string;
  toneClass: string;
} | null {
  if (verdict === "ok") return { label: "Ổn", toneClass: s.toneSuccess };
  if (verdict === "issue") return { label: "Lỗi", toneClass: s.toneDanger };
  if (verdict === "skip") return { label: "Bỏ qua", toneClass: s.toneNeutral };
  return null;
}

/**
 * Không gian review cục bộ toàn bộ 100 CV đã lưu cache (`$0` API):
 * - Cột trái (`AppShellList`): danh sách 100 CV + tìm kiếm + lọc theo trạng thái và tiến độ feedback.
 * - Cột chính (`AppShellMain`): thanh điều hướng `Trước / Sau`, thanh feedback nhanh (`Ổn` / `Có vấn đề` / `Bỏ qua` + ghi chú),
 *   tái sử dụng nguyên bố cục 2 cột Resume Worded (`MatchingResultPanel` + `SourceEvidenceViewer`) cho cả phiên đạt và phiên lệch/lỗi.
 */
export function EvalReviewWorkspace() {
  const [summaries, setSummaries] = useState<EvalReviewSummary[]>([]);
  const [stats, setStats] = useState<EvalBundleStats | null>(null);
  const [feedbackMap, setFeedbackMap] = useState<
    Record<string, EvalFeedbackEntry>
  >({});
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  // Mặc định thu gọn cột danh sách để tập trung vào từng bản CV, bấm Next nhảy ngay sang bản kế tiếp.
  const [listCollapsed, setListCollapsed] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilterKey>("all");
  const [feedbackFilter, setFeedbackFilter] =
    useState<FeedbackFilterKey>("all");

  const [selectedCvId, setSelectedCvId] = useState<number | null>(null);
  const [fallbackCvId, setFallbackCvId] = useState<number | null>(null);
  const [detailCache, setDetailCache] = useState<
    Record<number, EvalReviewItem>
  >({});
  const [detailError, setDetailError] = useState<string | null>(null);
  const prefetchInFlightRef = useRef<Set<number>>(new Set());

  // State thanh ghi chú feedback của CV đang mở.
  const [draftNote, setDraftNote] = useState("");
  const [savingFeedback, setSavingFeedback] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [copiedIssues, setCopiedIssues] = useState(false);

  // State điều khiển SourceEvidenceViewer cho các CV lệch chuyên môn hoặc lỗi bóc tách.
  const [nonMatchedTab, setNonMatchedTab] = useState<SourceViewerTab>("cv");
  const [nonMatchedSearchOpen, setNonMatchedSearchOpen] = useState(false);
  const [nonMatchedMobileOpen, setNonMatchedMobileOpen] = useState(false);

  // Chuyển sang một CV khác, giữ tạm bản đang xem (fallbackCvId) nếu bản mới chưa kịp prefetch để không chớp spinner.
  const selectCv = useCallback(
    (
      cvId: number,
      feedbackSource: Record<string, EvalFeedbackEntry> = feedbackMap,
    ) => {
      if (selectedCvId && detailCache[selectedCvId]) {
        setFallbackCvId(selectedCvId);
      }
      setSelectedCvId(cvId);
      setDraftNote(feedbackSource[String(cvId)]?.note ?? "");
      setSaveMessage(null);
      setDetailError(null);
      setNonMatchedTab("cv");
      setNonMatchedSearchOpen(false);
      setNonMatchedMobileOpen(false);
    },
    [detailCache, feedbackMap, selectedCvId],
  );

  // Nạp danh sách 100 CV nhẹ và bản đồ feedback khi mở trang.
  useEffect(() => {
    let cancelled = false;
    async function loadInitial() {
      try {
        const res = await fetch("/api/job-matching/eval", {
          cache: "no-store",
        });
        const data = (await res.json()) as {
          stats?: EvalBundleStats;
          summaries?: EvalReviewSummary[];
          feedback?: Record<string, EvalFeedbackEntry>;
          message?: string;
        };
        if (!res.ok) {
          throw new Error(data.message || `HTTP ${res.status}`);
        }
        if (cancelled) return;
        const list = data.summaries ?? [];
        const fbMap = data.feedback ?? {};
        setSummaries(list);
        setStats(data.stats ?? null);
        setFeedbackMap(fbMap);
        if (list.length > 0) {
          const firstId = list[0].cvId;
          setSelectedCvId(firstId);
          setDraftNote(fbMap[String(firstId)]?.note ?? "");
        }
      } catch (err) {
        if (!cancelled) {
          setListError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (!cancelled) setLoadingList(false);
      }
    }
    void loadInitial();
    return () => {
      cancelled = true;
    };
  }, []);

  // Nạp chi tiết 1 CV khi chưa có trong cache phiên làm việc.
  useEffect(() => {
    if (!selectedCvId || detailCache[selectedCvId]) return;
    const targetId = selectedCvId;

    let cancelled = false;
    async function loadDetail() {
      try {
        const res = await fetch(`/api/job-matching/eval/${targetId}`, {
          cache: "no-store",
        });
        const data = (await res.json()) as {
          item?: EvalReviewItem;
          message?: string;
        };
        if (!res.ok || !data.item) {
          throw new Error(data.message || `HTTP ${res.status}`);
        }
        if (cancelled) return;
        setDetailCache((prev) => ({ ...prev, [targetId]: data.item! }));
        setFallbackCvId(targetId);
      } catch (err) {
        if (!cancelled) {
          setDetailError(err instanceof Error ? err.message : String(err));
        }
      }
    }
    void loadDetail();
    return () => {
      cancelled = true;
    };
  }, [detailCache, selectedCvId]);

  // Lọc danh sách 100 CV theo tìm kiếm, trạng thái xử lý và trạng thái feedback.
  const filteredSummaries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return summaries.filter((item) => {
      if (statusFilter !== "all" && item.status !== statusFilter) {
        return false;
      }
      const fb = feedbackMap[String(item.cvId)];
      const verdict = fb?.verdict ?? null;
      if (feedbackFilter === "unreviewed" && verdict !== null) {
        return false;
      }
      if (
        feedbackFilter !== "all" &&
        feedbackFilter !== "unreviewed" &&
        verdict !== feedbackFilter
      ) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        item.code,
        String(item.cvId),
        item.filename,
        item.jobTitle,
        item.company ?? "",
        item.roleCategory,
        item.university,
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [feedbackFilter, feedbackMap, searchQuery, statusFilter, summaries]);

  // Chỉ số tiến độ review.
  const reviewCounts = useMemo(() => {
    let reviewed = 0;
    let issues = 0;
    let ok = 0;
    for (const entry of Object.values(feedbackMap)) {
      if (entry.verdict || entry.note.trim()) reviewed++;
      if (entry.verdict === "issue") issues++;
      if (entry.verdict === "ok") ok++;
    }
    return { reviewed, issues, ok };
  }, [feedbackMap]);

  const currentIdxInFiltered = useMemo(() => {
    if (!selectedCvId) return -1;
    return filteredSummaries.findIndex((item) => item.cvId === selectedCvId);
  }, [filteredSummaries, selectedCvId]);

  const handleStep = useCallback(
    (delta: number) => {
      if (filteredSummaries.length === 0) return;
      if (currentIdxInFiltered === -1) {
        selectCv(filteredSummaries[0].cvId);
        return;
      }
      const nextIdx = currentIdxInFiltered + delta;
      if (nextIdx >= 0 && nextIdx < filteredSummaries.length) {
        selectCv(filteredSummaries[nextIdx].cvId);
      }
    },
    [currentIdxInFiltered, filteredSummaries, selectCv],
  );

  // Phím tắt ← / → (khi không gõ trong ô nhập) hoặc Alt+← / Alt+→ để chuyển nhanh từng CV.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isEditingInput =
        target !== null &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      if (isEditingInput && !event.altKey) return;

      if (event.key === "ArrowLeft") {
        event.preventDefault();
        handleStep(-1);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        handleStep(1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleStep]);

  // Nạp sẵn (prefetch) ngầm 3 CV kế tiếp và 1 CV liền trước để bấm Next chuyển tức thì 0 ms.
  useEffect(() => {
    if (currentIdxInFiltered < 0 || filteredSummaries.length === 0) return;
    const neighborOffsets = [1, 2, 3, -1];
    for (const offset of neighborOffsets) {
      const neighbor = filteredSummaries[currentIdxInFiltered + offset];
      if (!neighbor) continue;
      const targetId = neighbor.cvId;
      if (detailCache[targetId] || prefetchInFlightRef.current.has(targetId)) {
        continue;
      }
      prefetchInFlightRef.current.add(targetId);
      void (async () => {
        try {
          const res = await fetch(`/api/job-matching/eval/${targetId}`, {
            cache: "no-store",
          });
          if (!res.ok) return;
          const data = (await res.json()) as { item?: EvalReviewItem };
          if (data.item) {
            setDetailCache((prev) =>
              prev[targetId] ? prev : { ...prev, [targetId]: data.item! },
            );
          }
        } catch {
          // Bỏ qua lỗi mạng trong lúc prefetch nền.
        } finally {
          prefetchInFlightRef.current.delete(targetId);
        }
      })();
    }
  }, [currentIdxInFiltered, detailCache, filteredSummaries]);

  // Gửi và lưu feedback cục bộ xuống `${JOB_MATCHING_EVAL_DIR}/feedback.json` (hỗ trợ lưu nền khi bấm Next).
  async function submitFeedback(
    verdict: EvalFeedbackVerdict | null,
    noteText: string,
    targetCvId: number | null = selectedCvId,
  ) {
    if (!targetCvId) return;
    const isSameCurrent = targetCvId === selectedCvId;
    if (isSameCurrent) {
      setSavingFeedback(true);
      setSaveMessage(null);
    }
    try {
      const res = await fetch("/api/job-matching/eval/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cvId: targetCvId,
          verdict,
          note: noteText,
        }),
      });
      const data = (await res.json()) as {
        feedback?: Record<string, EvalFeedbackEntry>;
        message?: string;
      };
      if (!res.ok) {
        throw new Error(data.message || `HTTP ${res.status}`);
      }
      if (data.feedback) {
        setFeedbackMap(data.feedback);
      }
      if (isSameCurrent) {
        setSaveMessage("Đã lưu");
      }
    } catch (err) {
      if (isSameCurrent) {
        setSaveMessage(err instanceof Error ? err.message : "Lỗi lưu feedback");
      }
    } finally {
      if (isSameCurrent) {
        setSavingFeedback(false);
      }
    }
  }

  // Đánh dấu CV hiện tại là "Ổn", lưu nền và chuyển ngay sang CV kế tiếp không cần chờ phản hồi đĩa.
  function handleApproveAndNext() {
    if (!selectedCvId) return;
    const currentId = selectedCvId;
    const noteToSave = draftNote;
    setFeedbackMap((prev) => ({
      ...prev,
      [String(currentId)]: {
        cvId: currentId,
        verdict: "ok",
        note: noteToSave.trim(),
        updatedAt: new Date().toISOString(),
      },
    }));
    void submitFeedback("ok", noteToSave, currentId);
    handleStep(1);
  }

  // Sao chép toàn bộ các CV có đánh dấu "Có vấn đề" hoặc ghi chú để dán nhanh vào chat chỉnh sửa.
  async function handleCopyIssueSummary() {
    const lines: string[] = [];
    for (const summary of summaries) {
      const fb = feedbackMap[String(summary.cvId)];
      if (!fb || (fb.verdict !== "issue" && !fb.note.trim())) continue;
      if (fb.verdict === "ok" && !fb.note.trim()) continue;
      const tag =
        fb.verdict === "issue"
          ? "[LỖI]"
          : fb.verdict === "ok"
            ? "[ỔN]"
            : fb.verdict === "skip"
              ? "[BỎ QUA]"
              : "[GHI CHÚ]";
      lines.push(
        `- ${summary.code} (${summary.jobTitle || summary.filename} · ${summary.status} · mới ${summary.finalScore ?? "—"}%): ${tag} ${fb.note || "(chưa ghi chi tiết)"}`,
      );
    }
    const text =
      lines.length > 0
        ? lines.join("\n")
        : "Chưa có mục nào được đánh dấu Có vấn đề.";
    try {
      await navigator.clipboard.writeText(text);
      setCopiedIssues(true);
      window.setTimeout(() => setCopiedIssues(false), 2000);
    } catch {
      // Bỏ qua nếu trình duyệt chặn clipboard.
    }
  }

  const activeSummary = useMemo(
    () => summaries.find((x) => x.cvId === selectedCvId) ?? null,
    [selectedCvId, summaries],
  );
  const exactItem = selectedCvId ? (detailCache[selectedCvId] ?? null) : null;
  const fallbackItem =
    !exactItem && fallbackCvId ? (detailCache[fallbackCvId] ?? null) : null;
  const activeItem = exactItem ?? fallbackItem;
  const isSoftRefreshing = Boolean(selectedCvId && !exactItem && !detailError);
  const activeFeedback = selectedCvId
    ? (feedbackMap[String(selectedCvId)] ?? null)
    : null;
  const activeVerdict = activeFeedback?.verdict ?? null;

  return (
    <AppShellColumns>
      {/* Cột trái: Danh sách 100 CV cache với bộ lọc trạng thái & feedback */}
      <AppShellList collapsed={listCollapsed}>
        <div className={s.listHeader}>
          <div className={s.listHeaderTop}>
            <Link href="/job-matching" className={s.evalBackLink}>
              <ArrowLeft size={14} aria-hidden="true" />
              <span>Quay lại Đối chiếu</span>
            </Link>
            <button
              type="button"
              className={s.iconBtn}
              aria-expanded={!listCollapsed}
              aria-label="Thu gọn danh sách 100 CV"
              title="Thu gọn danh sách 100 CV"
              onClick={() => setListCollapsed(true)}
            >
              <PanelLeftClose size={16} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
          <div className={s.listTopRow}>
            <h1 className={s.listTitle}>Review 100 CV cache</h1>
          </div>
          <div className={s.evalProgressMeta}>
            <span>
              Đã duyệt {reviewCounts.reviewed}/{stats?.total ?? summaries.length}{" "}
              · Lỗi {reviewCounts.issues}
            </span>
            <button
              type="button"
              className={s.copyBtn}
              onClick={() => void handleCopyIssueSummary()}
            >
              {copiedIssues ? (
                <>
                  <Check size={12} aria-hidden="true" />
                  <span>Đã sao chép</span>
                </>
              ) : (
                <>
                  <Copy size={12} aria-hidden="true" />
                  <span>Chép lỗi ({reviewCounts.issues})</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Ô tìm kiếm nhanh theo mã, file, vị trí, công ty */}
        <div className={s.searchBox}>
          <Search
            size={15}
            strokeWidth={1.75}
            className={s.searchIcon}
            aria-hidden="true"
          />
          <input
            type="search"
            className={s.searchInput}
            aria-label="Tìm theo mã CV, vị trí, ngành hoặc tên tệp"
            placeholder="Tìm CV-001, vị trí, trường…"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
          />
          {searchQuery && (
            <button
              type="button"
              className={s.searchClearBtn}
              aria-label="Xóa từ khóa tìm kiếm"
              onClick={() => setSearchQuery("")}
            >
              <X size={14} aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Lọc theo trạng thái kết quả */}
        <div className={s.chipRow} role="group" aria-label="Lọc theo trạng thái">
          {STATUS_FILTER_OPTIONS.map((opt) => {
            const active = statusFilter === opt.key;
            const count =
              opt.key === "all"
                ? summaries.length
                : summaries.filter((x) => x.status === opt.key).length;
            return (
              <button
                key={opt.key}
                type="button"
                aria-pressed={active}
                className={`${s.chip} ${active ? s.chipActive : ""}`}
                onClick={() => setStatusFilter(opt.key)}
              >
                {opt.label} ({count})
              </button>
            );
          })}
        </div>

        {/* Lọc theo đánh giá review */}
        <select
          aria-label="Lọc theo đánh giá review"
          className={s.filterSelect}
          value={feedbackFilter}
          onChange={(event) =>
            setFeedbackFilter(event.target.value as FeedbackFilterKey)
          }
        >
          {FEEDBACK_FILTER_OPTIONS.map((opt) => (
            <option key={opt.key} value={opt.key}>
              {opt.label}
            </option>
          ))}
        </select>

        {loadingList ? (
          <div className={s.emptyState}>
            <Loader2 size={18} className={s.spinner} aria-hidden="true" />
            <p className={s.mutedText}>Đang nạp danh sách 100 CV cache…</p>
          </div>
        ) : listError ? (
          <div className={`${s.banner} ${s.toneDanger}`}>
            <div className={s.bannerContent}>
              <AlertCircle size={16} aria-hidden="true" />
              <span>{listError}</span>
            </div>
          </div>
        ) : (
          <div className={s.historyList}>
            {filteredSummaries.map((item) => {
              const selected = item.cvId === selectedCvId;
              const statusMeta = ANALYSIS_STATUS_LABELS[item.status];
              const verdictBadge = getVerdictBadge(
                feedbackMap[String(item.cvId)]?.verdict,
              );
              const scoreLabel =
                item.status === "matched" && item.finalScore !== null
                  ? `${item.finalScore}%`
                  : statusMeta.label;
              const scoreTone =
                item.status === "matched"
                  ? getScoreToneClass(item.classification)
                  : getToneClass(statusMeta.tone);

              return (
                <button
                  key={item.cvId}
                  type="button"
                  className={`${s.historyRow} ${selected ? s.historyRowSelected : ""}`}
                  onClick={() => selectCv(item.cvId)}
                >
                  <div className={s.historyRowTop}>
                    <span className={s.historyRowTitle}>
                      {item.code} · {item.jobTitle || item.filename}
                    </span>
                    <span className={`${s.badge} ${scoreTone}`}>
                      {scoreLabel}
                    </span>
                  </div>
                  <div className={s.historyRowMeta}>
                    <span>
                      {item.roleCategory} · {item.language.toUpperCase()}
                    </span>
                    {verdictBadge && (
                      <span className={`${s.badge} ${verdictBadge.toneClass}`}>
                        {verdictBadge.label}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </AppShellList>

      {/* Cột chính: Header gọn + thanh Feedback + bố cục 2 cột Resume Worded */}
      <AppShellDetail>
        {activeSummary ? (
          <div className={s.compactDetailBar}>
            <div className={s.compactDetailLeft}>
              {listCollapsed && (
                <button
                  type="button"
                  className={s.iconBtn}
                  aria-label="Mở danh sách 100 CV"
                  title="Mở danh sách 100 CV"
                  onClick={() => setListCollapsed(false)}
                >
                  <PanelLeftOpen
                    size={16}
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                </button>
              )}
              <div className={s.compactTitleWrap}>
                <h2 className={s.compactTitle}>
                  {activeSummary.code} ·{" "}
                  {activeSummary.jobTitle || activeSummary.filename}
                </h2>
                <p className={s.compactSubtitle}>
                  {activeSummary.filename}
                  {activeSummary.university
                    ? ` · ${activeSummary.university}`
                    : ""}
                  {activeSummary.gpa4 !== null
                    ? ` · GPA gốc ${activeSummary.gpa4}/4`
                    : ""}
                  {activeSummary.expectedAlignment
                    ? ` · Kỳ vọng: ${activeSummary.expectedAlignment}`
                    : ""}
                  {activeSummary.status === "matched" &&
                  activeSummary.legacyScore !== null
                    ? ` · Điểm cũ 1.0.0: ${activeSummary.legacyScore}%`
                    : ""}
                </p>
              </div>
            </div>

            <div className={s.evalNavRow}>
              <button
                type="button"
                className={s.evalNavBtn}
                disabled={currentIdxInFiltered <= 0}
                title="CV trước (Alt + ←)"
                onClick={() => handleStep(-1)}
              >
                <ChevronLeft size={14} aria-hidden="true" />
                <span>Trước</span>
              </button>
              <span className={s.evalSaveStatus}>
                {currentIdxInFiltered >= 0
                  ? `${currentIdxInFiltered + 1}/${filteredSummaries.length}`
                  : `0/${filteredSummaries.length}`}
              </span>
              <button
                type="button"
                className={s.evalNavBtn}
                disabled={
                  currentIdxInFiltered === -1 ||
                  currentIdxInFiltered >= filteredSummaries.length - 1
                }
                title="CV tiếp theo (Alt + →)"
                onClick={() => handleStep(1)}
              >
                <span>Sau</span>
                <ChevronRight size={14} aria-hidden="true" />
              </button>
            </div>
          </div>
        ) : null}

        {/* Thanh ghi Feedback 1 dòng ngay dưới header */}
        {activeSummary && (
          <form
            className={s.evalFeedbackBar}
            onSubmit={(event) => {
              event.preventDefault();
              void submitFeedback(activeVerdict, draftNote);
            }}
          >
            <div
              className={s.evalFeedbackVerdicts}
              role="group"
              aria-label="Đánh giá nhanh CV đang xem"
            >
              <button
                type="button"
                disabled={savingFeedback}
                aria-pressed={activeVerdict === "ok"}
                className={`${s.chip} ${activeVerdict === "ok" ? s.evalVerdictOk : ""}`}
                onClick={() =>
                  void submitFeedback(
                    activeVerdict === "ok" ? null : "ok",
                    draftNote,
                  )
                }
              >
                <CheckCircle2 size={13} aria-hidden="true" />
                <span>Ổn</span>
              </button>
              <button
                type="button"
                disabled={savingFeedback}
                aria-pressed={activeVerdict === "issue"}
                className={`${s.chip} ${activeVerdict === "issue" ? s.evalVerdictIssue : ""}`}
                onClick={() =>
                  void submitFeedback(
                    activeVerdict === "issue" ? null : "issue",
                    draftNote,
                  )
                }
              >
                <AlertTriangle size={13} aria-hidden="true" />
                <span>Có vấn đề</span>
              </button>
              <button
                type="button"
                disabled={savingFeedback}
                aria-pressed={activeVerdict === "skip"}
                className={`${s.chip} ${activeVerdict === "skip" ? s.evalVerdictSkip : ""}`}
                onClick={() =>
                  void submitFeedback(
                    activeVerdict === "skip" ? null : "skip",
                    draftNote,
                  )
                }
              >
                <SkipForward size={13} aria-hidden="true" />
                <span>Bỏ qua</span>
              </button>
            </div>

            <input
              type="text"
              className={s.evalFeedbackNoteInput}
              aria-label="Ghi chú feedback cho CV này"
              placeholder="Ghi chú lỗi bóc tách / chấm điểm / hiển thị cho CV này…"
              value={draftNote}
              maxLength={2000}
              onChange={(event) => {
                setDraftNote(event.target.value);
                setSaveMessage(null);
              }}
            />

              <button
                type="submit"
                className={s.btnSmall}
                disabled={savingFeedback}
              >
                {savingFeedback ? "Đang lưu…" : "Lưu ghi chú"}
              </button>

              <button
                type="button"
                className={s.btnSmall}
                disabled={
                  savingFeedback ||
                  currentIdxInFiltered === -1 ||
                  currentIdxInFiltered >= filteredSummaries.length - 1
                }
                title="Đánh dấu Ổn và nhảy sang CV tiếp theo"
                onClick={handleApproveAndNext}
              >
                <CheckCircle2 size={14} aria-hidden="true" />
                <span>Ổn &amp; Sau</span>
                <ChevronRight size={14} aria-hidden="true" />
              </button>

              {saveMessage && (
                <span className={s.evalSaveStatus}>{saveMessage}</span>
              )}
          </form>
        )}

        {isSoftRefreshing && (
          <div
            className={s.subtleLoadingBar}
            role="status"
            aria-label={`Đang tải nhanh ${activeSummary?.code ?? "CV"}`}
          />
        )}

        {/* Thân trang chính: giữ bản trước làm mờ nhẹ nếu chưa prefetch kịp, tránh hiện spinner xoay giữa màn hình */}
        {!activeItem && isSoftRefreshing ? (
          <div className={s.emptyState}>
            <Loader2 size={20} className={s.spinner} aria-hidden="true" />
            <p className={s.mutedText}>Đang mở chi tiết {activeSummary?.code}…</p>
          </div>
        ) : detailError && !exactItem ? (
          <div className={`${s.banner} ${s.toneDanger}`}>
            <div className={s.bannerContent}>
              <AlertCircle size={16} aria-hidden="true" />
              <span>{detailError}</span>
            </div>
          </div>
        ) : !activeItem ? (
          <div className={s.emptyState}>
            <p className={s.mutedText}>
              Chọn một CV ở cột bên trái để bắt đầu kiểm tra.
            </p>
          </div>
        ) : activeItem.detail.status === "matched" ? (
          <div className={isSoftRefreshing ? s.subtleRefreshing : undefined}>
            <MatchingResultPanel
              key={activeItem.detail.id}
              detail={activeItem.detail}
              pdfUrlOverride={
                activeItem.hasPdf
                  ? `/api/job-matching/eval/${activeItem.cvId}/pdf`
                  : null
              }
            />
          </div>
        ) : (
          <div
            className={`${s.rwWrap} ${isSoftRefreshing ? s.subtleRefreshing : ""}`}
          >
            <div className={s.rwSplit}>
              <div className={s.rwLeft}>
                <div
                  className={`${s.banner} ${
                    activeItem.detail.status === "incompatible_domain"
                      ? s.toneWarning
                      : s.toneDanger
                  }`}
                >
                  <div className={s.bannerContent}>
                    <AlertCircle size={18} aria-hidden="true" />
                    <div>
                      <strong>
                        {ANALYSIS_STATUS_LABELS[activeItem.detail.status].label}
                      </strong>
                      <p className={s.bodyText}>
                        {activeItem.detail.alignmentExplanation ||
                          "Không có giải thích bổ sung."}
                      </p>
                      {activeItem.replayedAlignmentNote && (
                        <p className={s.mutedText}>
                          {activeItem.replayedAlignmentNote}
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                <div className={s.card}>
                  <h3 className={s.cardTitle}>Thông tin đối chiếu gốc</h3>
                  <div className={s.evalMetaGrid}>
                    <div className={s.scoringMetaItem}>
                      <span className={s.mutedText}>Chuyên môn CV</span>
                      <strong>
                        {activeItem.detail.cvSnapshot.specialization ??
                          "Chưa xác định"}
                      </strong>
                    </div>
                    <div className={s.scoringMetaItem}>
                      <span className={s.mutedText}>Chuyên môn JD</span>
                      <strong>
                        {activeItem.detail.jobDescription.specialization ??
                          "Chưa xác định"}
                      </strong>
                    </div>
                    <div className={s.scoringMetaItem}>
                      <span className={s.mutedText}>Kỳ vọng benchmark</span>
                      <strong>
                        {activeItem.groundTruth?.expectedSpec ?? "—"} /{" "}
                        {activeItem.groundTruth?.targetJdSpec ?? "—"} (
                        {activeItem.groundTruth?.expectedAlignment ?? "—"})
                      </strong>
                    </div>
                    <div className={s.scoringMetaItem}>
                      <span className={s.mutedText}>Trạng thái alignment</span>
                      <strong>
                        {ALIGNMENT_STATUS_LABELS[
                          activeItem.detail.alignmentStatus
                        ]?.label ?? activeItem.detail.alignmentStatus}
                      </strong>
                    </div>
                  </div>
                </div>
              </div>

              <div className={s.rwRight}>
                <SourceEvidenceViewer
                  cvTitle={activeItem.detail.cvSnapshot.title}
                  cvRawText={activeItem.detail.cvSnapshot.rawText ?? ""}
                  pdfUrlOverride={
                    activeItem.hasPdf
                      ? `/api/job-matching/eval/${activeItem.cvId}/pdf`
                      : null
                  }
                  jdTitle={activeItem.detail.jobDescription.title ?? "JD"}
                  jdRawText={activeItem.detail.jobDescription.rawText ?? ""}
                  activeTab={nonMatchedTab}
                  onChangeTab={setNonMatchedTab}
                  selectedRequirement={null}
                  selectedRequirementTitle={null}
                  primaryEvidenceId={null}
                  focusNonce={0}
                  isSearchOpen={nonMatchedSearchOpen}
                  onToggleSearch={() => setNonMatchedSearchOpen((v) => !v)}
                  searchFocusNonce={0}
                  isMobileOpen={nonMatchedMobileOpen}
                  onCloseMobile={() => setNonMatchedMobileOpen(false)}
                />
              </div>
            </div>

            {!nonMatchedMobileOpen && (
              <button
                type="button"
                className={s.mobileSourceFab}
                onClick={() => setNonMatchedMobileOpen(true)}
              >
                <FileText size={16} aria-hidden="true" />
                <span>Xem CV / JD gốc</span>
              </button>
            )}
          </div>
        )}
      </AppShellDetail>
    </AppShellColumns>
  );
}
