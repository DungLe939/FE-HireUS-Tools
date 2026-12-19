"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  History,
  Loader2,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  Sparkles,
  X,
} from "lucide-react";
import {
  ElapsedTimerBadge,
  useJobMatchingTasks,
  type DetailTabKey,
} from "@/components/job-matching/background-tasks-provider";
import {
  AppShellColumns,
  AppShellDetail,
  AppShellList,
} from "@/components/shell/app-shell";
import {
  ANALYSIS_STATUS_LABELS,
  CLASSIFICATION_LABELS,
  formatDateTimeVi,
  jobMatchingContent,
} from "../_content/vi";
import {
  formatJobMatchingError,
  getAnalysisDetail,
  listAnalyses,
  listUploadedCvs,
} from "../_lib/job-matching-api";
import {
  type AnalysisDetailResponse,
  type AnalysisStatus,
  type AnalysisSummaryItem,
  getSpecializationLabel,
  type UploadedCvItem,
  type UploadedCvResponse,
} from "../_lib/job-matching-types";
import styles from "../job-matching.module.css";
import { AiProgressBanner } from "./ai-progress-banner";
import { AnalysisCreateForm } from "./analysis-create-form";
import { MatchingResultPanel } from "./matching-result-panel";
import { SkillGapPanel } from "./skill-gap-panel";

type HistoryFilterKey =
  (typeof jobMatchingContent.historyFilters)[number]["key"];

interface JobMatchingWorkspaceProps {
  initialAnalysisId?: string | null;
  initialTab?: DetailTabKey | null;
}

// Ánh xạ nhóm màu semantic từ Backend sang lớp CSS tương ứng.
function getToneClass(
  tone: "neutral" | "warning" | "success" | "danger",
): string {
  switch (tone) {
    case "danger":
      return styles.toneDanger;
    case "warning":
      return styles.toneWarning;
    case "success":
      return styles.toneSuccess;
    default:
      return styles.toneNeutral;
  }
}

// Ánh xạ màu phân loại Đỏ/Vàng/Xanh sang lớp CSS badge (chỉ dùng khi Backend đã có classification).
function getClassificationToneClass(
  classification: "red" | "yellow" | "green" | null,
): string {
  switch (classification) {
    case "green":
      return styles.toneSuccess;
    case "yellow":
      return styles.toneWarning;
    case "red":
      return styles.toneDanger;
    default:
      return styles.toneNeutral;
  }
}

// Kiểm tra một phiên trong DB có thuộc bộ lọc trạng thái lịch sử hay không.
function matchesHistoryFilter(
  status: AnalysisStatus,
  filter: HistoryFilterKey,
  hasRunningTask: boolean,
): boolean {
  if (filter === "all") return true;
  if (filter === "processing") {
    return hasRunningTask || status === "extracting" || status === "matching";
  }
  if (filter === "matched") return !hasRunningTask && status === "matched";
  if (filter === "incompatible") {
    return !hasRunningTask && status === "incompatible_domain";
  }
  return (
    !hasRunningTask &&
    (status === "extraction_failed" || status === "matching_failed")
  );
}

// Chuyển chi tiết phiên đầy đủ thành bản tóm tắt để đồng bộ ngay vào cột lịch sử bên trái.
function toAnalysisSummary(
  detail: AnalysisDetailResponse,
): AnalysisSummaryItem {
  return {
    id: detail.id,
    persisted: detail.persisted,
    status: detail.status,
    alignmentStatus: detail.alignmentStatus,
    cvTitle: detail.cvSnapshot.title,
    jdTitle: detail.jobDescription.title,
    jdCompany: detail.jobDescription.company,
    finalScore: detail.result?.finalScore ?? null,
    classification: detail.result?.classification ?? null,
    createdAt: detail.createdAt,
    updatedAt: detail.updatedAt,
  };
}

// Đồng bộ tham số ?id= (và ?tab= nếu có) trên URL mà không tải lại trang.
function syncUrlWithAnalysis(
  analysisId: string | null,
  tab?: DetailTabKey | null,
) {
  if (typeof window === "undefined") return;
  if (!analysisId) {
    window.history.replaceState(null, "", "/job-matching");
    return;
  }
  const query = new URLSearchParams({ id: analysisId });
  if (tab) {
    query.set("tab", tab);
  }
  window.history.replaceState(null, "", `/job-matching?${query.toString()}`);
}

// Chọn tab hiển thị hợp lệ theo trạng thái thực tế của phiên và tab được yêu cầu từ Toast/URL.
function resolveTargetTab(
  detail: AnalysisDetailResponse,
  preferredTab?: DetailTabKey | null,
): DetailTabKey {
  if (detail.status === "matched" && preferredTab === "skillGap") {
    return "skillGap";
  }
  return "result";
}

// Không gian làm việc 2 cột (Hàng xử lý nền + Lịch sử JM-F05 bên trái, 3 màn hình luồng 1 bước bên phải).
export function JobMatchingWorkspace({
  initialAnalysisId = null,
  initialTab = null,
}: JobMatchingWorkspaceProps) {
  const {
    tasks,
    activeTaskCount,
    startRetryTask,
    retryFailedCreateTask,
    dismissTask,
    getActiveTaskForAnalysis,
    getEphemeralDetail,
    listEphemeralDetails,
    registerWorkspaceOpener,
    subscribeTaskCompletion,
  } = useJobMatchingTasks();

  const q = jobMatchingContent.processQueue;
  const sp = jobMatchingContent.statusPanel;

  const [history, setHistory] = useState<AnalysisSummaryItem[]>([]);
  const [savedCvs, setSavedCvs] = useState<UploadedCvItem[]>([]);
  const [loadingList, setLoadingList] = useState<boolean>(true);
  const [listError, setListError] = useState<string | null>(null);
  const [listAuthError, setListAuthError] = useState<boolean>(false);
  const [historyFilter, setHistoryFilter] = useState<HistoryFilterKey>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  // Cho phép thu gọn cột Lịch sử bên trái để mở rộng tối đa vùng xem kết quả đối chiếu.
  const [historyCollapsed, setHistoryCollapsed] = useState<boolean>(false);

  const [mode, setMode] = useState<"create" | "detail" | "pendingTask">(
    initialAnalysisId ? "detail" : "create",
  );
  const [selectedPendingTaskId, setSelectedPendingTaskId] = useState<
    string | null
  >(null);
  const [selectedId, setSelectedId] = useState<string | null>(
    initialAnalysisId,
  );
  const [selectedDetail, setSelectedDetail] =
    useState<AnalysisDetailResponse | null>(null);
  const [loadingDetail, setLoadingDetail] = useState<boolean>(
    Boolean(initialAnalysisId),
  );
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailAuthError, setDetailAuthError] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<DetailTabKey>(
    initialTab ?? "result",
  );
  const [authNotice, setAuthNotice] = useState<boolean>(false);

  // Giữ trạng thái chọn hiện tại trong ref để callback từ hàng xử lý nền cập nhật đúng màn hình.
  const activeDetailRequestRef = useRef<string | null>(initialAnalysisId);
  const detailTopRef = useRef<HTMLDivElement | null>(null);
  const modeRef = useRef(mode);
  const selectedIdRef = useRef(selectedId);
  const selectedPendingTaskIdRef = useRef(selectedPendingTaskId);

  useEffect(() => {
    modeRef.current = mode;
    selectedIdRef.current = selectedId;
    selectedPendingTaskIdRef.current = selectedPendingTaskId;
  }, [mode, selectedId, selectedPendingTaskId]);

  // Cuộn mượt tới cột chi tiết trên màn hình hẹp (mobile/tablet) khi đổi phiên hoặc tạo mới.
  const scrollToDetailOnMobile = useCallback(() => {
    if (
      typeof window !== "undefined" &&
      window.matchMedia("(max-width: 900px)").matches
    ) {
      requestAnimationFrame(() => {
        detailTopRef.current?.scrollIntoView({
          behavior: "smooth",
          block: "start",
        });
      });
    }
  }, []);

  // Cập nhật hoặc chèn mới tóm tắt phiên vào đầu danh sách lịch sử bên trái.
  const upsertHistorySummary = useCallback((detail: AnalysisDetailResponse) => {
    const summary = toAnalysisSummary(detail);
    setHistory((prev) => {
      const exists = prev.some((item) => item.id === summary.id);
      if (exists) {
        return prev.map((item) => (item.id === summary.id ? summary : item));
      }
      return [summary, ...prev];
    });
  }, []);

  // Mở chi tiết một phiên từ lịch sử bên trái hoặc từ nút Toast (JM-F05 -> GET /analyses/:id).
  const handleSelectAnalysis = useCallback(
    async (analysisId: string, preferredTab?: DetailTabKey | null) => {
      activeDetailRequestRef.current = analysisId;
      setMode("detail");
      setSelectedPendingTaskId(null);
      setSelectedId(analysisId);
      setDetailError(null);
      setDetailAuthError(false);
      scrollToDetailOnMobile();

      const ephemeral = getEphemeralDetail(analysisId);
      if (ephemeral) {
        syncUrlWithAnalysis(null);
        setSelectedDetail(ephemeral);
        setLoadingDetail(false);
        setActiveTab("result");
        return;
      }

      setLoadingDetail(true);
      syncUrlWithAnalysis(analysisId, preferredTab ?? null);

      try {
        const detail = await getAnalysisDetail(analysisId);
        if (activeDetailRequestRef.current !== analysisId) return;
        setSelectedDetail(detail);
        setActiveTab(resolveTargetTab(detail, preferredTab));
        upsertHistorySummary(detail);
      } catch (error) {
        if (activeDetailRequestRef.current !== analysisId) return;
        const formatted = formatJobMatchingError(error);
        setSelectedDetail(null);
        setDetailError(formatted.message);
        setDetailAuthError(formatted.isAuthError);
        if (formatted.isAuthError) {
          setAuthNotice(true);
        }
      } finally {
        if (activeDetailRequestRef.current === analysisId) {
          setLoadingDetail(false);
        }
      }
    },
    [scrollToDetailOnMobile, upsertHistorySummary, getEphemeralDetail],
  );

  // Đăng ký trình mở phiên cho Toast dock để bấm nút trên Toast chuyển ngay tab/phiên khi đang ở đây.
  useEffect(() => {
    registerWorkspaceOpener((analysisId, tab) => {
      void handleSelectAnalysis(analysisId, tab ?? null);
    });
    return () => {
      registerWorkspaceOpener(null);
    };
  }, [registerWorkspaceOpener, handleSelectAnalysis]);

  // Lắng nghe sự kiện hoàn tất từ các tác vụ chạy nền để đồng bộ tức thì cột trái và cột chi tiết.
  useEffect(() => {
    return subscribeTaskCompletion((event) => {
      if (event.detail) {
        upsertHistorySummary(event.detail);

        const isViewingThisPendingTask =
          event.kind === "create" &&
          modeRef.current === "pendingTask" &&
          selectedPendingTaskIdRef.current === event.taskId;
        const isViewingThisAnalysis =
          modeRef.current === "detail" &&
          selectedIdRef.current === event.analysisId;

        if (isViewingThisPendingTask || isViewingThisAnalysis) {
          activeDetailRequestRef.current = event.detail.id;
          setMode("detail");
          setSelectedPendingTaskId(null);
          setSelectedId(event.detail.id);
          setSelectedDetail(event.detail);
          setLoadingDetail(false);
          setDetailError(null);
          setDetailAuthError(false);
          setActiveTab(resolveTargetTab(event.detail));
          syncUrlWithAnalysis(
            event.detail.persisted === false ? null : event.detail.id,
          );
        }
        return;
      }

      if (event.kind === "skillGap" && event.recommendations) {
        if (selectedIdRef.current === event.analysisId) {
          setSelectedDetail((prev) =>
            prev
              ? {
                  ...prev,
                  recommendations: event.recommendations ?? prev.recommendations,
                }
              : prev,
          );
        }
      }
    });
  }, [subscribeTaskCompletion, upsertHistorySummary]);

  // Nạp lịch sử phân tích, kho CV và mở sẵn chi tiết nếu URL có tham số ?id= (và ?tab=).
  useEffect(() => {
    let cancelled = false;

    async function loadInitialWorkspace() {
      const initialEphemeral = initialAnalysisId
        ? getEphemeralDetail(initialAnalysisId)
        : undefined;
      const listPromise = Promise.all([listAnalyses(50, 0), listUploadedCvs()]);
      const detailPromise =
        initialAnalysisId && !initialEphemeral
          ? getAnalysisDetail(initialAnalysisId)
          : Promise.resolve(initialEphemeral ?? null);

      try {
        const [analysesRes, cvsRes] = await listPromise;
        if (!cancelled) {
          const ephemeralSummaries =
            listEphemeralDetails().map(toAnalysisSummary);
          const ephemeralIds = new Set(ephemeralSummaries.map((s) => s.id));
          setHistory([
            ...ephemeralSummaries,
            ...analysesRes.items.filter((item) => !ephemeralIds.has(item.id)),
          ]);
          setSavedCvs(cvsRes.items);
          setListError(null);
          setListAuthError(false);
        }
      } catch (error) {
        if (!cancelled) {
          const formatted = formatJobMatchingError(error);
          setListError(formatted.message);
          setListAuthError(formatted.isAuthError);
          if (formatted.isAuthError) {
            setAuthNotice(true);
          }
        }
      } finally {
        if (!cancelled) {
          setLoadingList(false);
        }
      }

      if (initialAnalysisId) {
        try {
          const detail = await detailPromise;
          if (
            !cancelled &&
            detail &&
            activeDetailRequestRef.current === initialAnalysisId
          ) {
            setSelectedDetail(detail);
            setActiveTab(resolveTargetTab(detail, initialTab));
            setDetailError(null);
          }
        } catch (error) {
          if (!cancelled && activeDetailRequestRef.current === initialAnalysisId) {
            const formatted = formatJobMatchingError(error);
            setSelectedDetail(null);
            setDetailError(formatted.message);
            setDetailAuthError(formatted.isAuthError);
            if (formatted.isAuthError) {
              setAuthNotice(true);
            }
          }
        } finally {
          if (!cancelled && activeDetailRequestRef.current === initialAnalysisId) {
            setLoadingDetail(false);
          }
        }
      }
    }

    void loadInitialWorkspace();

    return () => {
      cancelled = true;
    };
  }, [initialAnalysisId, initialTab, getEphemeralDetail, listEphemeralDetails]);

  // Tự động thăm dò lại mỗi 3 giây nếu sau khi F5 vẫn còn phiên phía máy chủ ở trạng thái extracting/matching.
  const hasServerProcessingItems =
    history.some(
      (item) => item.status === "extracting" || item.status === "matching",
    ) ||
    selectedDetail?.status === "extracting" ||
    selectedDetail?.status === "matching";

  useEffect(() => {
    if (!hasServerProcessingItems) return;
    let cancelled = false;

    const timer = window.setInterval(() => {
      void (async () => {
        try {
          const analysesRes = await listAnalyses(50, 0);
          if (!cancelled) {
            setHistory((prev) => {
              const ephem = prev.filter((item) => item.persisted === false);
              const ephemIds = new Set(ephem.map((item) => item.id));
              return [
                ...ephem,
                ...analysesRes.items.filter((item) => !ephemIds.has(item.id)),
              ];
            });
          }
          const currentSelected = selectedIdRef.current;
          if (
            currentSelected &&
            modeRef.current === "detail" &&
            !getEphemeralDetail(currentSelected)
          ) {
            const detail = await getAnalysisDetail(currentSelected);
            if (!cancelled && selectedIdRef.current === currentSelected) {
              setSelectedDetail(detail);
              setActiveTab((prevTab) =>
                prevTab === "skillGap" ? "skillGap" : "result",
              );
            }
          }
        } catch {
          // Bỏ qua lỗi mạng thoáng qua trong lúc polling nền.
        }
      })();
    }, 3000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [hasServerProcessingItems, getEphemeralDetail]);

  // Tải lại danh sách lịch sử và kho CV khi người dùng bấm nút Thử lại.
  async function handleReloadList() {
    setLoadingList(true);
    setListError(null);
    setListAuthError(false);
    try {
      const [analysesRes, cvsRes] = await Promise.all([
        listAnalyses(50, 0),
        listUploadedCvs(),
      ]);
      setHistory(analysesRes.items);
      setSavedCvs(cvsRes.items);
    } catch (error) {
      const formatted = formatJobMatchingError(error);
      setListError(formatted.message);
      setListAuthError(formatted.isAuthError);
      if (formatted.isAuthError) {
        setAuthNotice(true);
      }
    } finally {
      setLoadingList(false);
    }
  }

  // Chuyển cột phải sang màn hình tạo phiên phân tích mới (JM-F01).
  function handleOpenCreateMode() {
    activeDetailRequestRef.current = null;
    setMode("create");
    setSelectedPendingTaskId(null);
    setSelectedId(null);
    setSelectedDetail(null);
    setDetailError(null);
    setDetailAuthError(false);
    syncUrlWithAnalysis(null);
    scrollToDetailOnMobile();
  }

  // Mở chế độ xem chi tiết một tiến trình tạo mới đang chạy ở cột phải.
  function handleSelectPendingTask(taskId: string) {
    activeDetailRequestRef.current = null;
    setMode("pendingTask");
    setSelectedPendingTaskId(taskId);
    setSelectedId(null);
    setSelectedDetail(null);
    setDetailError(null);
    setDetailAuthError(false);
    syncUrlWithAnalysis(null);
    scrollToDetailOnMobile();
  }

  // Khi tải lên kho CV thành công, đưa CV vừa lưu vào danh sách chọn nhanh.
  function handleCvUploaded(uploaded: UploadedCvResponse) {
    setSavedCvs((prev) => {
      const rest = prev.filter((item) => item.id !== uploaded.id);
      return [
        {
          id: uploaded.id,
          filename: uploaded.filename,
          fileSizeBytes: uploaded.fileSizeBytes,
          fileSha256: uploaded.fileSha256,
          createdAt: uploaded.createdAt,
        },
        ...rest,
      ];
    });
  }

  // Tách danh sách tác vụ tạo mới cục bộ (chưa có ID bản ghi trong history).
  const localCreateTasks = useMemo(
    () =>
      tasks.filter(
        (task) =>
          task.kind === "create" &&
          (task.phase === "running" || task.phase === "failed"),
      ),
    [tasks],
  );

  const normalizedQuery = searchQuery.trim().toLowerCase();

  // Lọc thẻ tác vụ cục bộ theo từ khóa tìm kiếm hiện tại.
  const searchedLocalTasks = useMemo(() => {
    if (!normalizedQuery) return localCreateTasks;
    return localCreateTasks.filter(
      (task) =>
        task.jdTitle.toLowerCase().includes(normalizedQuery) ||
        (task.jdCompany ?? "").toLowerCase().includes(normalizedQuery) ||
        task.cvTitle.toLowerCase().includes(normalizedQuery),
    );
  }, [localCreateTasks, normalizedQuery]);

  // Lọc lịch sử DB theo từ khóa tìm kiếm hiện tại.
  const searchedHistory = useMemo(() => {
    if (!normalizedQuery) return history;
    return history.filter((item) => {
      const titleText = (item.jdTitle ?? "").toLowerCase();
      const companyText = (item.jdCompany ?? "").toLowerCase();
      const cvText = item.cvTitle.toLowerCase();
      return (
        titleText.includes(normalizedQuery) ||
        companyText.includes(normalizedQuery) ||
        cvText.includes(normalizedQuery)
      );
    });
  }, [history, normalizedQuery]);

  const filterCounts = useMemo(() => {
    const counts: Record<HistoryFilterKey, number> = {
      all: searchedLocalTasks.length + searchedHistory.length,
      processing: 0,
      matched: 0,
      incompatible: 0,
      failed: 0,
    };
    for (const task of searchedLocalTasks) {
      if (task.phase === "running") {
        counts.processing += 1;
      } else if (task.phase === "failed") {
        counts.failed += 1;
      }
    }
    for (const item of searchedHistory) {
      const hasRunningTask = Boolean(getActiveTaskForAnalysis(item.id));
      if (matchesHistoryFilter(item.status, "processing", hasRunningTask)) {
        counts.processing += 1;
      } else if (matchesHistoryFilter(item.status, "matched", hasRunningTask)) {
        counts.matched += 1;
      } else if (
        matchesHistoryFilter(item.status, "incompatible", hasRunningTask)
      ) {
        counts.incompatible += 1;
      } else if (matchesHistoryFilter(item.status, "failed", hasRunningTask)) {
        counts.failed += 1;
      }
    }
    return counts;
  }, [searchedLocalTasks, searchedHistory, getActiveTaskForAnalysis]);

  const visibleLocalTasks = useMemo(() => {
    return searchedLocalTasks.filter((task) => {
      if (historyFilter === "all") return true;
      if (historyFilter === "processing") return task.phase === "running";
      if (historyFilter === "failed") return task.phase === "failed";
      return false;
    });
  }, [searchedLocalTasks, historyFilter]);

  const filteredHistory = useMemo(
    () =>
      searchedHistory.filter((item) =>
        matchesHistoryFilter(
          item.status,
          historyFilter,
          Boolean(getActiveTaskForAnalysis(item.id)),
        ),
      ),
    [searchedHistory, historyFilter, getActiveTaskForAnalysis],
  );

  const selectedPendingTask =
    mode === "pendingTask" && selectedPendingTaskId
      ? (localCreateTasks.find(
          (item) => item.taskId === selectedPendingTaskId,
        ) ?? null)
      : null;

  const isMatched = selectedDetail?.status === "matched";
  const gapCount = selectedDetail
    ? selectedDetail.requirements.filter(
        (r) => r.fulfillment === null || r.fulfillment < 1,
      ).length
    : 0;

  // Đếm tổng số tiến trình đang chạy (từ hàng xử lý nền + DB) để hiển thị ở dải trên cột trái.
  const totalProcessingCount =
    activeTaskCount +
    history.filter(
      (item) =>
        !getActiveTaskForAnalysis(item.id) &&
        (item.status === "extracting" || item.status === "matching"),
    ).length;

  // Tính chỉ số bước hiện tại (0..2) cho thanh hành trình 3 bước.
  const currentStepIndex =
    mode === "create" || mode === "pendingTask"
      ? 0
      : isMatched && activeTab === "skillGap"
        ? 2
        : 1;

  return (
    <AppShellColumns>
      {/* Cột danh sách tiến trình đang chạy & lịch sử phiên (JM-F05) bên trái, có thể thu gọn để mở rộng vùng xem kết quả */}
      {!historyCollapsed && (
        <AppShellList>
          <div className={styles.listHeader}>
            <div className={styles.listHeaderTop}>
              <span className={styles.sectionLabel}>
                {jobMatchingContent.historySectionLabel}
              </span>
              <button
                type="button"
                className={styles.iconBtn}
                aria-label={jobMatchingContent.collapseHistoryLabel}
                title={jobMatchingContent.collapseHistoryLabel}
                onClick={() => setHistoryCollapsed(true)}
              >
                <PanelLeftClose size={16} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>
          <div className={styles.listTopRow}>
            <h1 className={styles.listTitle}>
              {jobMatchingContent.historyTitle}
            </h1>
            <button
              type="button"
              className={styles.btnSmall}
              onClick={handleOpenCreateMode}
            >
              <Plus size={16} strokeWidth={1.75} aria-hidden="true" />
              {jobMatchingContent.newAnalysisButton}
            </button>
          </div>
        </div>

        {/* Dải báo hiệu số tiến trình đang chạy nền */}
        {totalProcessingCount > 0 && (
          <div className={styles.activeProcessStrip} role="status">
            <Loader2 size={15} className={styles.spinner} aria-hidden="true" />
            <span>
              {totalProcessingCount} {q.activeStripLabel}
            </span>
          </div>
        )}

        {/* Ô tìm kiếm nhanh theo vị trí, công ty hoặc tên CV */}
        <div className={styles.searchBox}>
          <Search
            size={15}
            strokeWidth={1.75}
            className={styles.searchIcon}
            aria-hidden="true"
          />
          <input
            type="search"
            className={styles.searchInput}
            aria-label={jobMatchingContent.searchPlaceholder}
            placeholder={jobMatchingContent.searchPlaceholder}
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
          />
          {searchQuery && (
            <button
              type="button"
              className={styles.searchClearBtn}
              aria-label={jobMatchingContent.clearSearchLabel}
              title={jobMatchingContent.clearSearchLabel}
              onClick={() => setSearchQuery("")}
            >
              <X size={14} aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Bộ lọc trạng thái lịch sử kèm số lượng thực tế */}
        <div
          className={styles.chipRow}
          role="group"
          aria-label="Lọc lịch sử theo trạng thái"
        >
          {jobMatchingContent.historyFilters.map((filterItem) => {
            const active = historyFilter === filterItem.key;
            return (
              <button
                key={filterItem.key}
                type="button"
                aria-pressed={active}
                className={`${styles.chip} ${active ? styles.chipActive : ""}`}
                onClick={() => setHistoryFilter(filterItem.key)}
              >
                {filterItem.label} ({filterCounts[filterItem.key]})
              </button>
            );
          })}
        </div>

        {/* Trạng thái đang tải / lỗi / danh sách tiến trình + lịch sử */}
        {loadingList && visibleLocalTasks.length === 0 ? (
          <div
            className={styles.skeletonList}
            aria-label={jobMatchingContent.loadingList}
          >
            <div className={styles.skeletonRow} />
            <div className={styles.skeletonRow} />
            <div className={styles.skeletonRow} />
          </div>
        ) : listError && visibleLocalTasks.length === 0 ? (
          <div className={`${styles.banner} ${styles.toneDanger}`} role="alert">
            <div className={styles.bannerContent}>
              <AlertCircle size={18} strokeWidth={1.75} aria-hidden="true" />
              <span>{listError}</span>
            </div>
            <div className={styles.actionRow}>
              <button
                type="button"
                className={styles.btnSmall}
                onClick={() => void handleReloadList()}
              >
                <RefreshCw size={14} strokeWidth={1.75} aria-hidden="true" />
                {jobMatchingContent.retryLoadList}
              </button>
              {listAuthError && (
                <Link href="/login" className={styles.btnSmall}>
                  {jobMatchingContent.loginAgainLink}
                </Link>
              )}
            </div>
          </div>
        ) : visibleLocalTasks.length === 0 && filteredHistory.length === 0 ? (
          <div className={styles.emptyState}>
            <History size={20} strokeWidth={1.75} aria-hidden="true" />
            <p className={styles.mutedText}>
              {history.length === 0 && localCreateTasks.length === 0
                ? jobMatchingContent.emptyHistory
                : jobMatchingContent.emptyFilteredHistory}
            </p>
            <div className={styles.actionRow}>
              {(searchQuery || historyFilter !== "all") && (
                <button
                  type="button"
                  className={styles.btnSmall}
                  onClick={() => {
                    setSearchQuery("");
                    setHistoryFilter("all");
                  }}
                >
                  Đặt lại bộ lọc
                </button>
              )}
              <button
                type="button"
                className={styles.btnSmall}
                onClick={handleOpenCreateMode}
              >
                <Plus size={14} strokeWidth={1.75} aria-hidden="true" />
                {jobMatchingContent.newAnalysisButton}
              </button>
            </div>
          </div>
        ) : (
          <div className={styles.historyList}>
            {/* Các thẻ tiến trình tạo mới đang chạy hoặc lỗi cục bộ */}
            {visibleLocalTasks.map((task) => {
              if (task.phase === "failed") {
                return (
                  <div key={task.taskId} className={styles.historyRow}>
                    <div className={styles.historyRowTop}>
                      <span className={styles.historyRowTitle}>
                        {task.jdTitle}
                      </span>
                      <span className={`${styles.badge} ${styles.toneDanger}`}>
                        {task.stageLabel}
                      </span>
                    </div>
                    <div className={styles.historyRowMeta}>
                      <span>
                        {task.jdCompany
                          ? `${task.jdCompany} · ${task.cvTitle}`
                          : task.cvTitle}
                      </span>
                    </div>
                    {task.errorMessage && (
                      <p className={styles.inlineErrorText}>
                        {task.errorMessage}
                      </p>
                    )}
                    <div className={styles.actionRow}>
                      {task.retryCreateInput && (
                        <button
                          type="button"
                          className={styles.btnSmall}
                          onClick={() => retryFailedCreateTask(task.taskId)}
                        >
                          <RotateCcw size={13} aria-hidden="true" />
                          {q.retryLocalFailed}
                        </button>
                      )}
                      <button
                        type="button"
                        className={styles.btnSmall}
                        onClick={() => dismissTask(task.taskId)}
                      >
                        <X size={13} aria-hidden="true" />
                        {q.dismissLocalFailed}
                      </button>
                    </div>
                  </div>
                );
              }

              const isViewingPending =
                mode === "pendingTask" && selectedPendingTaskId === task.taskId;
              return (
                <button
                  key={task.taskId}
                  type="button"
                  className={`${styles.historyRow} ${styles.historyRowProcessing} ${
                    isViewingPending ? styles.historyRowActive : ""
                  }`}
                  onClick={() => handleSelectPendingTask(task.taskId)}
                  aria-current={isViewingPending ? "true" : undefined}
                >
                  <div className={styles.historyRowTop}>
                    <span className={styles.historyRowTitle}>
                      {task.jdTitle}
                    </span>
                    <span className={`${styles.badge} ${styles.toneWarning}`}>
                      <Loader2
                        size={12}
                        className={styles.spinner}
                        aria-hidden="true"
                      />
                      <ElapsedTimerBadge startedAt={task.startedAt} />
                    </span>
                  </div>

                  <div className={styles.historyRowMeta}>
                    <span>
                      {task.jdCompany
                        ? `${task.jdCompany} · ${task.cvTitle}`
                        : task.cvTitle}
                    </span>
                  </div>

                  <div className={styles.progressTrack} aria-hidden="true">
                    <div className={styles.progressBarIndeterminate} />
                  </div>

                  <div className={styles.historyRowMeta}>
                    <span className={`${styles.badge} ${styles.toneNeutral}`}>
                      {task.stageLabel}
                    </span>
                    <span>{q.openProcessHint}</span>
                  </div>
                </button>
              );
            })}

            {/* Danh sách các phiên đã lưu trong DB (có kết hợp trạng thái chạy nền nếu có) */}
            {filteredHistory.map((item) => {
              const runningTask = getActiveTaskForAnalysis(item.id);
              const isServerRunning =
                Boolean(runningTask) ||
                item.status === "extracting" ||
                item.status === "matching";
              const statusMeta = ANALYSIS_STATUS_LABELS[item.status];
              const isActive = mode === "detail" && selectedId === item.id;

              return (
                <button
                  key={item.id}
                  type="button"
                  className={[
                    styles.historyRow,
                    isServerRunning ? styles.historyRowProcessing : "",
                    isActive ? styles.historyRowActive : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  onClick={() => void handleSelectAnalysis(item.id)}
                  aria-current={isActive ? "true" : undefined}
                >
                  <div className={styles.historyRowTop}>
                    <span className={styles.historyRowTitle}>
                      {item.jdTitle || jobMatchingContent.untitledJob}
                    </span>
                    {runningTask ? (
                      <span className={`${styles.badge} ${styles.toneWarning}`}>
                        <Loader2
                          size={12}
                          className={styles.spinner}
                          aria-hidden="true"
                        />
                        <ElapsedTimerBadge startedAt={runningTask.startedAt} />
                      </span>
                    ) : isServerRunning ? (
                      <span className={`${styles.badge} ${styles.toneWarning}`}>
                        <Loader2
                          size={12}
                          className={styles.spinner}
                          aria-hidden="true"
                        />
                        <ElapsedTimerBadge
                          startedAt={
                            Number.isFinite(
                              Date.parse(item.updatedAt || item.createdAt),
                            )
                              ? Date.parse(item.updatedAt || item.createdAt)
                              : undefined
                          }
                        />
                      </span>
                    ) : (
                      /* Chỉ hiển thị điểm % khi phiên đã chấm xong; không dùng màu đỏ 0% cho trạng thái chờ/lỗi. */
                      item.finalScore !== null && (
                        <span
                          className={`${styles.badge} ${getClassificationToneClass(
                            item.classification,
                          )}`}
                          title={
                            item.classification
                              ? CLASSIFICATION_LABELS[item.classification].title
                              : undefined
                          }
                        >
                          {item.finalScore}%
                        </span>
                      )
                    )}
                  </div>

                  <div className={styles.historyRowMeta}>
                    <span>
                      {item.jdCompany
                        ? `${item.jdCompany} · ${item.cvTitle}`
                        : item.cvTitle}
                    </span>
                  </div>

                  {isServerRunning && (
                    <div className={styles.progressTrack} aria-hidden="true">
                      <div className={styles.progressBarIndeterminate} />
                    </div>
                  )}

                  <div className={styles.historyRowMeta}>
                    <div className={styles.actionRow}>
                      <span
                        className={`${styles.badge} ${
                          isServerRunning
                            ? styles.toneWarning
                            : getToneClass(statusMeta.tone)
                        }`}
                      >
                        {runningTask ? runningTask.stageLabel : statusMeta.label}
                      </span>
                      {item.persisted === false && (
                        <span
                          className={`${styles.badge} ${styles.toneNeutral}`}
                        >
                          {jobMatchingContent.ephemeralBadge}
                        </span>
                      )}
                    </div>
                    <span>{formatDateTimeVi(item.updatedAt)}</span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
        </AppShellList>
      )}

      {/* Cột chi tiết bên phải: Form tạo mới / Tiến trình đang chạy / các tab chi tiết phiên */}
      <AppShellDetail>
        <div
          id="job-matching-detail"
          ref={detailTopRef}
          className={styles.formStack}
        >
          {/* Thanh điều khiển đóng/mở cột lịch sử kết hợp thanh hành trình 3 bước */}
          <div className={styles.detailTopBar}>
            <button
              type="button"
              className={styles.toggleHistoryBtn}
              aria-expanded={!historyCollapsed}
              onClick={() => setHistoryCollapsed((prev) => !prev)}
            >
              {historyCollapsed ? (
                <>
                  <PanelLeftOpen
                    size={16}
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span>
                    {jobMatchingContent.expandHistoryLabel} (
                    {localCreateTasks.length + history.length})
                  </span>
                  {totalProcessingCount > 0 && (
                    <span className={`${styles.badge} ${styles.toneWarning}`}>
                      <Loader2
                        size={12}
                        className={styles.spinner}
                        aria-hidden="true"
                      />
                      {totalProcessingCount}
                    </span>
                  )}
                </>
              ) : (
                <>
                  <PanelLeftClose
                    size={16}
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span>{jobMatchingContent.collapseHistoryLabel}</span>
                </>
              )}
            </button>

            <nav className={styles.stepper} aria-label="Tiến trình phân tích">
              {jobMatchingContent.stepperSteps.map((stepLabel, idx) => {
                const isDone = idx < currentStepIndex;
                const isCurrent = idx === currentStepIndex;
                return (
                  <span
                    key={stepLabel}
                    aria-current={isCurrent ? "step" : undefined}
                    className={[
                      styles.stepItem,
                      isDone ? styles.stepDone : "",
                      isCurrent ? styles.stepCurrent : "",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                  >
                    {isDone && <Check size={12} aria-hidden="true" />}
                    {stepLabel}
                  </span>
                );
              })}
            </nav>
          </div>

          {authNotice && (
            <div
              className={`${styles.banner} ${styles.toneWarning}`}
              role="alert"
            >
              <div className={styles.bannerContent}>
                <AlertCircle size={18} strokeWidth={1.75} aria-hidden="true" />
                <span>
                  Phiên đăng nhập đã hết hạn hoặc không còn hợp lệ. Vui lòng
                  đăng nhập lại để tiếp tục thao tác với máy chủ.
                </span>
              </div>
              <Link href="/login" className={styles.btnSmall}>
                {jobMatchingContent.loginAgainLink}
              </Link>
            </div>
          )}

          {mode === "pendingTask" ? (
            selectedPendingTask ? (
              <section className={styles.card}>
                <div className={styles.reqCardTop}>
                  <div>
                    <p className={styles.sectionLabel}>{q.processCardSection}</p>
                    <h2 className={styles.detailTitle}>
                      {selectedPendingTask.jdTitle}
                    </h2>
                    <p className={styles.mutedText}>
                      {selectedPendingTask.jdCompany
                        ? `${selectedPendingTask.jdCompany} · `
                        : ""}
                      CV: {selectedPendingTask.cvTitle}
                    </p>
                  </div>
                  <span className={`${styles.badge} ${styles.toneWarning}`}>
                    <Loader2
                      size={14}
                      className={styles.spinner}
                      aria-hidden="true"
                    />
                    {q.processStatusRunning} ·{" "}
                    <ElapsedTimerBadge
                      startedAt={selectedPendingTask.startedAt}
                    />
                  </span>
                </div>

                <div className={styles.progressTrack} aria-hidden="true">
                  <div className={styles.progressBarIndeterminate} />
                </div>

                <div>
                  <h3 className={styles.cardTitle}>{q.processCardTitle}</h3>
                  <p className={styles.bodyText}>{q.processCardHint}</p>
                </div>

                <div className={styles.actionRow}>
                  <button
                    type="button"
                    className={styles.btnThermal}
                    onClick={handleOpenCreateMode}
                  >
                    <Plus size={16} aria-hidden="true" />
                    {q.createAnotherWhileWaiting}
                  </button>
                  <Link href="/dashboard" className={styles.btnSecondary}>
                    {q.backToDashboard}
                  </Link>
                </div>
              </section>
            ) : (
              <AnalysisCreateForm
                savedCvs={savedCvs}
                onCvUploaded={handleCvUploaded}
                onTaskQueued={handleSelectPendingTask}
                onAuthError={() => setAuthNotice(true)}
              />
            )
          ) : mode === "create" ? (
            <AnalysisCreateForm
              savedCvs={savedCvs}
              onCvUploaded={handleCvUploaded}
              onTaskQueued={handleSelectPendingTask}
              onAuthError={() => setAuthNotice(true)}
            />
          ) : loadingDetail ? (
            <div className={styles.formStack}>
              <p className={styles.mutedText}>
                {jobMatchingContent.loadingDetail}
              </p>
              <div className={styles.skeletonCard} />
              <div className={styles.skeletonCard} />
            </div>
          ) : detailError || !selectedDetail ? (
            <div
              className={`${styles.banner} ${styles.toneDanger}`}
              role="alert"
            >
              <div className={styles.bannerContent}>
                <AlertCircle size={18} strokeWidth={1.75} aria-hidden="true" />
                <span>
                  {detailError ?? "Không tìm thấy chi tiết phiên phân tích."}
                </span>
              </div>
              <div className={styles.actionRow}>
                {selectedId && (
                  <button
                    type="button"
                    className={styles.btnSmall}
                    onClick={() => void handleSelectAnalysis(selectedId)}
                  >
                    <RefreshCw size={14} strokeWidth={1.75} aria-hidden="true" />
                    {jobMatchingContent.retryLoadDetail}
                  </button>
                )}
                {detailAuthError && (
                  <Link href="/login" className={styles.btnSmall}>
                    {jobMatchingContent.loginAgainLink}
                  </Link>
                )}
                <button
                  type="button"
                  className={styles.btnSmall}
                  onClick={handleOpenCreateMode}
                >
                  {jobMatchingContent.newAnalysisButton}
                </button>
              </div>
            </div>
          ) : (
            <div className={styles.formStack}>
              {/* Phần đầu chi tiết phiên */}
              <div className={styles.detailHeader}>
                <div className={styles.detailHeaderMeta}>
                  <span className={styles.sectionLabel}>
                    KB {selectedDetail.kbVersion} ·{" "}
                    {formatDateTimeVi(selectedDetail.updatedAt)}
                  </span>
                  <h2 className={styles.detailTitle}>
                    {selectedDetail.jobDescription.title ||
                      jobMatchingContent.untitledJob}
                  </h2>
                  <p className={styles.mutedText}>
                    {selectedDetail.jobDescription.company
                      ? `${selectedDetail.jobDescription.company} · `
                      : ""}
                    CV: {selectedDetail.cvSnapshot.title}
                  </p>
                </div>

                <div className={styles.actionRow}>
                  <span
                    className={`${styles.badge} ${getToneClass(
                      ANALYSIS_STATUS_LABELS[selectedDetail.status].tone,
                    )}`}
                  >
                    {getActiveTaskForAnalysis(selectedDetail.id)?.stageLabel ??
                      ANALYSIS_STATUS_LABELS[selectedDetail.status].label}
                  </span>
                  <button
                    type="button"
                    className={styles.btnSecondary}
                    onClick={handleOpenCreateMode}
                  >
                    <Plus size={16} strokeWidth={1.75} aria-hidden="true" />
                    {jobMatchingContent.newAnalysisButton}
                  </button>
                </div>
              </div>

              {selectedDetail.persisted === false && (
                <div
                  role="status"
                  className={`${styles.banner} ${styles.toneNeutral}`}
                >
                  <div className={styles.bannerContent}>
                    <Shield size={18} strokeWidth={1.75} aria-hidden="true" />
                    <span>{jobMatchingContent.ephemeralBanner}</span>
                  </div>
                </div>
              )}

              {isMatched ? (
                <>
                  {/* Thanh chuyển 2 tab (Kết quả đối chiếu & Hướng cải thiện) khi phiên đã chấm điểm */}
                  <div
                    className={styles.tabs}
                    role="tablist"
                    aria-label="Các bước phân tích"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeTab === "result"}
                      className={`${styles.tabBtn} ${
                        activeTab === "result" ? styles.tabBtnActive : ""
                      }`}
                      onClick={() => setActiveTab("result")}
                    >
                      <CheckCircle2
                        size={16}
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      {jobMatchingContent.tabs.result}
                      {selectedDetail.result
                        ? ` · ${selectedDetail.result.finalScore}%`
                        : ""}
                    </button>

                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeTab === "skillGap"}
                      className={`${styles.tabBtn} ${
                        activeTab === "skillGap" ? styles.tabBtnActive : ""
                      }`}
                      onClick={() => setActiveTab("skillGap")}
                    >
                      <Sparkles size={16} strokeWidth={1.75} aria-hidden="true" />
                      {jobMatchingContent.tabs.skillGap} ({gapCount})
                    </button>
                  </div>

                  {activeTab === "result" ? (
                    <MatchingResultPanel
                      detail={selectedDetail}
                      onOpenSkillGap={() => setActiveTab("skillGap")}
                    />
                  ) : selectedDetail.persisted === false ? (
                    <section className={styles.card}>
                      <div
                        role="status"
                        className={`${styles.banner} ${styles.toneNeutral}`}
                      >
                        <div className={styles.bannerContent}>
                          <Shield
                            size={18}
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                          <span>
                            {jobMatchingContent.ephemeralSkillGapNotice}
                          </span>
                        </div>
                      </div>
                    </section>
                  ) : (
                    <SkillGapPanel
                      key={selectedDetail.id}
                      detail={selectedDetail}
                    />
                  )}
                </>
              ) : getActiveTaskForAnalysis(selectedDetail.id) ||
                selectedDetail.status === "extracting" ||
                selectedDetail.status === "matching" ? (
                <AiProgressBanner
                  active
                  startedAt={
                    getActiveTaskForAnalysis(selectedDetail.id)?.startedAt ??
                    selectedDetail.updatedAt ??
                    selectedDetail.createdAt
                  }
                  title={
                    selectedDetail.status === "matching"
                      ? jobMatchingContent.progress.confirmingTitle
                      : jobMatchingContent.progress.extractingTitle
                  }
                  description={q.backgroundRunningNotice}
                />
              ) : selectedDetail.status === "incompatible_domain" ? (
                /* Dừng cảnh báo lệch hướng chuyên môn theo BR-JM-01 để người dùng chọn lại CV/JD phù hợp. */
                <section className={styles.card}>
                  <div>
                    <span className={styles.sectionLabel}>
                      {sp.incompatibleSectionLabel}
                    </span>
                    <h3 className={styles.cardTitle}>{sp.incompatibleTitle}</h3>
                  </div>

                  <div
                    className={`${styles.banner} ${styles.toneWarning}`}
                    role="alert"
                  >
                    <div className={styles.bannerContent}>
                      <AlertTriangle
                        size={18}
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <span>
                        {selectedDetail.alignmentExplanation ||
                          sp.incompatibleDesc}
                      </span>
                    </div>
                  </div>

                  <div className={styles.fieldRow}>
                    <div className={styles.field}>
                      <span className={styles.label}>{sp.cvSpecLabel}</span>
                      <p className={styles.bodyText}>
                        <strong>
                          {getSpecializationLabel(
                            selectedDetail.cvSnapshot.specialization,
                          )}
                        </strong>
                      </p>
                    </div>
                    <div className={styles.field}>
                      <span className={styles.label}>{sp.jdSpecLabel}</span>
                      <p className={styles.bodyText}>
                        <strong>
                          {getSpecializationLabel(
                            selectedDetail.jobDescription.specialization,
                          )}
                        </strong>
                      </p>
                    </div>
                  </div>

                  <div className={styles.actionRow}>
                    <button
                      type="button"
                      className={styles.btnThermal}
                      onClick={handleOpenCreateMode}
                    >
                      <Plus size={16} strokeWidth={1.75} aria-hidden="true" />
                      {sp.chooseAnotherButton}
                    </button>
                  </div>
                </section>
              ) : selectedDetail.status === "extraction_failed" ||
                selectedDetail.status === "matching_failed" ? (
                /* Cô lập lỗi xử lý theo FR-JM-30 và cho phép bấm thử lại đúng bước lỗi. */
                <section className={styles.card}>
                  <div>
                    <span className={styles.sectionLabel}>
                      {sp.failedSectionLabel}
                    </span>
                    <h3 className={styles.cardTitle}>
                      {selectedDetail.status === "extraction_failed"
                        ? sp.extractionFailedTitle
                        : sp.matchingFailedTitle}
                    </h3>
                  </div>

                  <div
                    className={`${styles.banner} ${styles.toneDanger}`}
                    role="alert"
                  >
                    <div className={styles.bannerContent}>
                      <AlertCircle
                        size={18}
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <span>
                        {selectedDetail.alignmentExplanation || sp.failedDesc}
                      </span>
                    </div>
                  </div>

                  <div className={styles.actionRow}>
                    {selectedDetail.persisted !== false && (
                      <button
                        type="button"
                        className={styles.btnThermal}
                        onClick={() => startRetryTask(selectedDetail)}
                      >
                        <RotateCcw
                          size={16}
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        {sp.retryButton}
                      </button>
                    )}
                    <button
                      type="button"
                      className={styles.btnSecondary}
                      onClick={handleOpenCreateMode}
                    >
                      <Plus size={16} strokeWidth={1.75} aria-hidden="true" />
                      {jobMatchingContent.newAnalysisButton}
                    </button>
                  </div>
                </section>
              ) : (
                /* Tương thích hiển thị nếu DB còn phiên lịch sử ở trạng thái awaiting_confirmation cũ. */
                <section className={styles.card}>
                  <div>
                    <span className={styles.sectionLabel}>
                      {sp.legacySectionLabel}
                    </span>
                    <h3 className={styles.cardTitle}>{sp.legacyTitle}</h3>
                  </div>
                  <p className={styles.bodyText}>{sp.legacyDesc}</p>
                  <div className={styles.actionRow}>
                    <button
                      type="button"
                      className={styles.btnThermal}
                      onClick={handleOpenCreateMode}
                    >
                      <Plus size={16} strokeWidth={1.75} aria-hidden="true" />
                      {jobMatchingContent.newAnalysisButton}
                    </button>
                  </div>
                </section>
              )}
            </div>
          )}
        </div>
      </AppShellDetail>
    </AppShellColumns>
  );
}
