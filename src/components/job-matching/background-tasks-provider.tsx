"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AlertCircle, ArrowRight, CheckCircle2, Info, X } from "lucide-react";
import {
  createAnalysis,
  formatJobMatchingError,
  generateSkillGap,
  retryAnalysis,
} from "@/app/(app)/job-matching/_lib/job-matching-api";
import type {
  AnalysisDetailResponse,
  CreateAnalysisInput,
  GenerateSkillGapRequest,
  SkillGapRecommendation,
} from "@/app/(app)/job-matching/_lib/job-matching-types";
import s from "./background-tasks.module.css";
import { useAuth } from "@/lib/auth/auth-provider";
import { isAccountEpochCurrent } from "@/lib/auth/auth-session";

// Loại tác vụ chạy nền trong phân hệ Job Matching & Skill Gap.
export type BackgroundTaskKind = "create" | "retry" | "skillGap";

// Giai đoạn vòng đời của một tác vụ trong hàng xử lý nền.
export type BackgroundTaskPhase = "running" | "succeeded" | "failed";

// Tab đích khi mở phiên từ thông báo nổi hoặc từ URL ?tab=.
export type DetailTabKey = "result" | "skillGap";

// Thông tin một tiến trình đang chạy hoặc tạo mới thất bại cần hiển thị ở cột Lịch sử.
export interface BackgroundTask {
  taskId: string;
  analysisId: string | null;
  kind: BackgroundTaskKind;
  phase: BackgroundTaskPhase;
  stageLabel: string;
  jdTitle: string;
  jdCompany: string | null;
  cvTitle: string;
  startedAt: number;
  finishedAt: number | null;
  errorMessage: string | null;
  isAuthError: boolean;
  retryCreateInput?: CreateAnalysisInput;
}

// Sự kiện phát tới JobMatchingWorkspace ngay khi một tác vụ nền hoàn tất thành công.
export interface TaskCompletionEvent {
  seq: number;
  taskId: string;
  kind: BackgroundTaskKind;
  analysisId: string;
  detail?: AnalysisDetailResponse;
  recommendations?: SkillGapRecommendation[];
}

interface ToastItem {
  id: string;
  tone: "info" | "success" | "danger";
  title: string;
  description: string;
  analysisId?: string;
  tab?: DetailTabKey;
  actionLabel?: string;
  isAuthError?: boolean;
}

interface CreateTaskMeta {
  jdTitle: string;
  jdCompany: string | null;
  cvTitle: string;
}

type WorkspaceOpener = (analysisId: string, tab?: DetailTabKey) => void;
type CompletionListener = (event: TaskCompletionEvent) => void;

interface JobMatchingTasksContextValue {
  tasks: BackgroundTask[];
  activeTaskCount: number;
  latestEvent: TaskCompletionEvent | null;
  startCreateTask: (input: CreateAnalysisInput, meta: CreateTaskMeta) => string;
  startRetryTask: (detail: AnalysisDetailResponse) => string;
  startSkillGapTask: (
    detail: AnalysisDetailResponse,
    payload: GenerateSkillGapRequest,
  ) => string;
  retryFailedCreateTask: (taskId: string) => void;
  dismissTask: (taskId: string) => void;
  getActiveTaskForAnalysis: (analysisId: string) => BackgroundTask | undefined;
  getEphemeralDetail: (analysisId: string) => AnalysisDetailResponse | undefined;
  listEphemeralDetails: () => AnalysisDetailResponse[];
  registerWorkspaceOpener: (opener: WorkspaceOpener | null) => void;
  subscribeTaskCompletion: (listener: CompletionListener) => () => void;
}

const JobMatchingTasksContext =
  createContext<JobMatchingTasksContextValue | null>(null);

// Tạo mã định danh duy nhất ở trình duyệt cho từng tiến trình/toast.
function nextUniqueId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

// Chuẩn hóa thời lượng giây thành văn bản ngắn gọn tiếng Việt.
function formatElapsedLabel(seconds: number): string {
  if (seconds < 60) return `${seconds} giây`;
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins} phút ${secs} giây`;
}

/**
 * Huy hiệu hiển thị thời gian đã chạy của một tiến trình nền.
 * Chỉ cập nhật bộ đếm bên trong `setInterval` để tuân thủ quy tắc React 19 (không gọi Date.now() khi render).
 */
export function ElapsedTimerBadge({ startedAt }: { startedAt?: number }) {
  const [elapsedSeconds, setElapsedSeconds] = useState<number | null>(null);

  useEffect(() => {
    const anchorMs =
      typeof startedAt === "number" && Number.isFinite(startedAt)
        ? startedAt
        : Date.now();
    const updateElapsed = () => {
      setElapsedSeconds(Math.max(0, Math.floor((Date.now() - anchorMs) / 1000)));
    };
    const immediate = window.setTimeout(updateElapsed, 0);
    const timer = window.setInterval(updateElapsed, 1000);
    return () => {
      window.clearTimeout(immediate);
      window.clearInterval(timer);
    };
  }, [startedAt]);

  return (
    <span>
      {elapsedSeconds === null ? "…" : formatElapsedLabel(elapsedSeconds)}
    </span>
  );
}

/**
 * Provider toàn ứng dụng quản lý hàng xử lý nền cho Job Matching & Skill Gap.
 * Cho phép người dùng tiếp tục thao tác ở bất kỳ route nào và nhận Toast dẫn thẳng tới kết quả khi xong.
 */
export function JobMatchingTasksProvider({
  children,
}: {
  children: ReactNode;
}) {
  const router = useRouter();
  const { accountEpoch } = useAuth();
  const [tasks, setTasks] = useState<BackgroundTask[]>([]);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [latestEvent, setLatestEvent] = useState<TaskCompletionEvent | null>(
    null,
  );

  // Giữ trạng thái nội bộ trong ref để tránh trùng lệnh và giao tiếp mượt với subscriber/workspace.
  const tasksRef = useRef<BackgroundTask[]>([]);
  const runningAnalysisIdsRef = useRef<Set<string>>(new Set());
  // Lưu tạm kết quả các phiên chạy ở chế độ riêng tư (persisted=false) trong bộ nhớ trình duyệt.
  const ephemeralDetailsRef = useRef<Map<string, AnalysisDetailResponse>>(
    new Map(),
  );
  const eventSeqRef = useRef<number>(0);
  const openerRef = useRef<WorkspaceOpener | null>(null);
  const completionListenersRef = useRef<Set<CompletionListener>>(new Set());
  const toastTimersRef = useRef<Map<string, number>>(new Map());
  const currentAccountEpochRef = useRef(accountEpoch);
  const previousAccountEpochRef = useRef(accountEpoch);

  // Đồng bộ epoch ở layout phase để request cũ bị chặn ngay sau commit trước khi vẽ giao diện.
  useLayoutEffect(() => {
    currentAccountEpochRef.current = accountEpoch;
  }, [accountEpoch]);
  // Xóa tác vụ, kết quả tạm và toast khi tài khoản đổi để không lộ dữ liệu của phiên trước.
  useEffect(() => {
    if (previousAccountEpochRef.current === accountEpoch) return;
    previousAccountEpochRef.current = accountEpoch;
    tasksRef.current = [];
    runningAnalysisIdsRef.current.clear();
    ephemeralDetailsRef.current.clear();
    setTasks([]);
    setToasts([]);
    setLatestEvent(null);
    for (const timer of toastTimersRef.current.values()) window.clearTimeout(timer);
    toastTimersRef.current.clear();
    openerRef.current = null;
  }, [accountEpoch]);

  // Cập nhật đồng thời state hiển thị và ref tra cứu nhanh danh sách tác vụ.
  const commitTasks = useCallback(
    (updater: (prev: BackgroundTask[]) => BackgroundTask[]) => {
      const next = updater(tasksRef.current);
      tasksRef.current = next;
      setTasks(next);
    },
    [],
  );

  // Đẩy một thông báo nổi mới và tự động đóng sau 12 giây nếu không phải lỗi nghiêm trọng.
  const pushToast = useCallback((toast: Omit<ToastItem, "id">) => {
    const id = nextUniqueId("toast");
    setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);

    if (toast.tone !== "danger") {
      const timer = window.setTimeout(() => {
        setToasts((prev) => prev.filter((item) => item.id !== id));
        toastTimersRef.current.delete(id);
      }, 12_000);
      toastTimersRef.current.set(id, timer);
    }
  }, []);

  const dismissToast = useCallback((id: string) => {
    const timer = toastTimersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  // Dọn toàn bộ timer toast khi Provider bị unmount.
  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => {
      for (const timer of timers.values()) {
        window.clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  // Phát sự kiện hoàn tất để JobMatchingWorkspace đồng bộ lại lịch sử và màn hình đang xem.
  const emitCompletion = useCallback(
    (payload: Omit<TaskCompletionEvent, "seq">) => {
      eventSeqRef.current += 1;
      const event: TaskCompletionEvent = {
        ...payload,
        seq: eventSeqRef.current,
      };
      setLatestEvent(event);
      for (const listener of completionListenersRef.current) {
        listener(event);
      }
    },
    [],
  );

  const subscribeTaskCompletion = useCallback(
    (listener: CompletionListener) => {
      completionListenersRef.current.add(listener);
      return () => {
        completionListenersRef.current.delete(listener);
      };
    },
    [],
  );

  const registerWorkspaceOpener = useCallback((opener: WorkspaceOpener | null) => {
    openerRef.current = opener;
  }, []);

  // Điều hướng trực tiếp tới đúng phiên (và tab) khi người dùng bấm nút trên Toast.
  const openTargetFromToast = useCallback(
    (toastId: string, analysisId: string, tab?: DetailTabKey) => {
      dismissToast(toastId);
      if (openerRef.current) {
        openerRef.current(analysisId, tab);
        return;
      }
      const query = new URLSearchParams({ id: analysisId });
      if (tab) query.set("tab", tab);
      router.push(`/job-matching?${query.toString()}`);
    },
    [dismissToast, router],
  );

  // Chạy tác vụ phân tích & chấm điểm CV–JD mới ở nền (JM-F01 -> POST /job-matching/analyses).
  const startCreateTask = useCallback(
    (input: CreateAnalysisInput, meta: CreateTaskMeta): string => {
      const taskId = nextUniqueId("create");
      const taskEpoch = accountEpoch;
      const newTask: BackgroundTask = {
        taskId,
        analysisId: null,
        kind: "create",
        phase: "running",
        stageLabel: "Đang phân tích & chấm điểm CV–JD",
        jdTitle: meta.jdTitle,
        jdCompany: meta.jdCompany,
        cvTitle: meta.cvTitle,
        startedAt: Date.now(),
        finishedAt: null,
        errorMessage: null,
        isAuthError: false,
        retryCreateInput: input,
      };

      commitTasks((prev) => [newTask, ...prev]);

      void (async () => {
        try {
          const detail = await createAnalysis(input);
          if (!isAccountEpochCurrent(taskEpoch, currentAccountEpochRef.current)) return;
          if (detail.persisted === false) {
            ephemeralDetailsRef.current.set(detail.id, detail);
          }
          commitTasks((prev) => prev.filter((item) => item.taskId !== taskId));
          emitCompletion({
            taskId,
            kind: "create",
            analysisId: detail.id,
            detail,
          });

          const resolvedTitle =
            detail.jobDescription.title || meta.jdTitle || "Phiên mới";
          if (detail.status === "extraction_failed") {
            pushToast({
              tone: "danger",
              title: `Bóc tách chưa thành công: ${resolvedTitle}`,
              description:
                detail.alignmentExplanation ||
                "Phiên đã được lưu lại. Bạn có thể mở để thử lại bước bóc tách.",
              analysisId: detail.id,
              tab: "result",
              actionLabel: "Mở để thử lại",
            });
          } else if (detail.status === "matching_failed") {
            pushToast({
              tone: "danger",
              title: `Chấm điểm chưa hoàn tất: ${resolvedTitle}`,
              description:
                "Đã bóc tách xong yêu cầu nhưng bước đối chiếu AI gặp lỗi. Bạn có thể mở để thử lại.",
              analysisId: detail.id,
              tab: "result",
              actionLabel: "Mở để thử lại",
            });
          } else if (detail.status === "incompatible_domain") {
            pushToast({
              tone: "info",
              title: `Lệch hướng chuyên môn: ${resolvedTitle}`,
              description:
                detail.alignmentExplanation ||
                "CV và JD đang khác hướng chuyên môn hoàn toàn. Vui lòng chọn lại CV hoặc JD phù hợp.",
              analysisId: detail.id,
              tab: "result",
              actionLabel: "Xem chi tiết",
            });
          } else if (detail.status === "matched") {
            pushToast({
              tone: "success",
              title: `Đã chấm điểm xong: ${resolvedTitle}`,
              description: detail.result
                ? `Điểm phù hợp đạt ${detail.result.finalScore}%. Bấm để xem bảng bằng chứng chi tiết.`
                : "Đã hoàn tất đối chiếu phiên phân tích.",
              analysisId: detail.id,
              tab: "result",
              actionLabel: "Xem kết quả",
            });
          } else {
            pushToast({
              tone: "info",
              title: `Đã cập nhật phiên: ${resolvedTitle}`,
              description: "Bấm để mở chi tiết phiên phân tích.",
              analysisId: detail.id,
              tab: "result",
              actionLabel: "Xem chi tiết",
            });
          }
        } catch (error) {
          if (!isAccountEpochCurrent(taskEpoch, currentAccountEpochRef.current)) return;
          const formatted = formatJobMatchingError(error);
          commitTasks((prev) =>
            prev.map((item) =>
              item.taskId === taskId
                ? {
                    ...item,
                    phase: "failed",
                    stageLabel: "Khởi tạo thất bại",
                    finishedAt: Date.now(),
                    errorMessage: formatted.message,
                    isAuthError: formatted.isAuthError,
                  }
                : item,
            ),
          );
          pushToast({
            tone: "danger",
            title: `Không thể phân tích: ${meta.jdTitle}`,
            description: formatted.message,
            isAuthError: formatted.isAuthError,
          });
        }
      })();

      return taskId;
    },
    [accountEpoch, commitTasks, emitCompletion, pushToast],
  );

  // Chạy tác vụ thử lại bước lỗi ở nền (POST /job-matching/analyses/:id/retry).
  const startRetryTask = useCallback(
    (detail: AnalysisDetailResponse): string => {
      const existing = tasksRef.current.find(
        (item) =>
          item.analysisId === detail.id && item.phase === "running",
      );
      if (existing) return existing.taskId;

      const taskId = nextUniqueId("retry");
      const taskEpoch = accountEpoch;
      runningAnalysisIdsRef.current.add(detail.id);
      const jdTitle =
        detail.jobDescription.title || "Tin tuyển dụng chưa đặt tiêu đề";
      const stageLabel =
        detail.status === "extraction_failed"
          ? "Đang chạy lại phân tích & chấm điểm"
          : "Đang chạy lại chấm điểm";

      commitTasks((prev) => [
        {
          taskId,
          analysisId: detail.id,
          kind: "retry",
          phase: "running",
          stageLabel,
          jdTitle,
          jdCompany: detail.jobDescription.company,
          cvTitle: detail.cvSnapshot.title,
          startedAt: Date.now(),
          finishedAt: null,
          errorMessage: null,
          isAuthError: false,
        },
        ...prev,
      ]);

      void (async () => {
        try {
          const updated = await retryAnalysis(detail.id);
          if (!isAccountEpochCurrent(taskEpoch, currentAccountEpochRef.current)) return;
          emitCompletion({
            taskId,
            kind: "retry",
            analysisId: updated.id,
            detail: updated,
          });
          if (updated.status === "incompatible_domain") {
            pushToast({
              tone: "info",
              title: `Lệch hướng chuyên môn: ${updated.jobDescription.title || jdTitle}`,
              description:
                updated.alignmentExplanation ||
                "CV và JD đang khác hướng chuyên môn hoàn toàn. Vui lòng chọn lại CV hoặc JD phù hợp.",
              analysisId: updated.id,
              tab: "result",
              actionLabel: "Xem chi tiết",
            });
          } else {
            pushToast({
              tone: "success",
              title: `Đã chạy lại thành công: ${updated.jobDescription.title || jdTitle}`,
              description:
                updated.status === "matched" && updated.result
                  ? `Điểm phù hợp đạt ${updated.result.finalScore}%.`
                  : "Đã hoàn tất xử lý phiên phân tích.",
              analysisId: updated.id,
              tab: "result",
              actionLabel: "Xem kết quả",
            });
          }
        } catch (error) {
          if (!isAccountEpochCurrent(taskEpoch, currentAccountEpochRef.current)) return;
          const formatted = formatJobMatchingError(error);
          pushToast({
            tone: "danger",
            title: `Thử lại chưa thành công: ${jdTitle}`,
            description: formatted.message,
            analysisId: detail.id,
            tab: "result",
            actionLabel: formatted.isAuthError ? undefined : "Kiểm tra lại",
            isAuthError: formatted.isAuthError,
          });
        } finally {
          if (isAccountEpochCurrent(taskEpoch, currentAccountEpochRef.current)) {
            runningAnalysisIdsRef.current.delete(detail.id);
            commitTasks((prev) => prev.filter((item) => item.taskId !== taskId));
          }
        }
      })();

      return taskId;
    },
    [accountEpoch, commitTasks, emitCompletion, pushToast],
  );

  // Chạy tác vụ sinh gợi ý Skill Gap ở nền (JM-F04 -> POST /job-matching/analyses/:id/skill-gap).
  const startSkillGapTask = useCallback(
    (
      detail: AnalysisDetailResponse,
      payload: GenerateSkillGapRequest,
    ): string => {
      const existing = tasksRef.current.find(
        (item) =>
          item.analysisId === detail.id && item.phase === "running",
      );
      if (existing) return existing.taskId;

      const taskId = nextUniqueId("skillgap");
      const taskEpoch = accountEpoch;
      runningAnalysisIdsRef.current.add(detail.id);
      const jdTitle =
        detail.jobDescription.title || "Tin tuyển dụng chưa đặt tiêu đề";

      commitTasks((prev) => [
        {
          taskId,
          analysisId: detail.id,
          kind: "skillGap",
          phase: "running",
          stageLabel: "Đang tạo gợi ý Skill Gap",
          jdTitle,
          jdCompany: detail.jobDescription.company,
          cvTitle: detail.cvSnapshot.title,
          startedAt: Date.now(),
          finishedAt: null,
          errorMessage: null,
          isAuthError: false,
        },
        ...prev,
      ]);

      void (async () => {
        try {
          const response = await generateSkillGap(detail.id, payload);
          if (!isAccountEpochCurrent(taskEpoch, currentAccountEpochRef.current)) return;
          emitCompletion({
            taskId,
            kind: "skillGap",
            analysisId: detail.id,
            recommendations: response.recommendations,
          });
          const failedCount = response.recommendations.filter(
            (r) => r.generationStatus === "failed",
          ).length;
          pushToast({
            tone: failedCount > 0 ? "info" : "success",
            title: `Đã tạo xong gợi ý Skill Gap: ${jdTitle}`,
            description:
              failedCount > 0
                ? `Đã cập nhật ${response.recommendations.length} mục (có ${failedCount} mục cần thử lại).`
                : `Đã hoàn tất gợi ý cải thiện CV và tài liệu học tập cho ${response.recommendations.length} mục.`,
            analysisId: detail.id,
            tab: "skillGap",
            actionLabel: "Xem hướng cải thiện",
          });
        } catch (error) {
          if (!isAccountEpochCurrent(taskEpoch, currentAccountEpochRef.current)) return;
          const formatted = formatJobMatchingError(error);
          pushToast({
            tone: "danger",
            title: `Lỗi tạo gợi ý Skill Gap: ${jdTitle}`,
            description: formatted.message,
            analysisId: detail.id,
            tab: "skillGap",
            actionLabel: formatted.isAuthError ? undefined : "Mở lại tab",
            isAuthError: formatted.isAuthError,
          });
        } finally {
          if (isAccountEpochCurrent(taskEpoch, currentAccountEpochRef.current)) {
            runningAnalysisIdsRef.current.delete(detail.id);
            commitTasks((prev) => prev.filter((item) => item.taskId !== taskId));
          }
        }
      })();

      return taskId;
    },
    [accountEpoch, commitTasks, emitCompletion, pushToast],
  );

  // Thử lại một tác vụ tạo mới bị lỗi ngay từ thẻ tiến trình ở cột trái.
  const retryFailedCreateTask = useCallback(
    (taskId: string) => {
      const target = tasksRef.current.find((item) => item.taskId === taskId);
      if (!target || !target.retryCreateInput) return;

      commitTasks((prev) => prev.filter((item) => item.taskId !== taskId));
      startCreateTask(target.retryCreateInput, {
        jdTitle: target.jdTitle,
        jdCompany: target.jdCompany,
        cvTitle: target.cvTitle,
      });
    },
    [commitTasks, startCreateTask],
  );

  const dismissTask = useCallback(
    (taskId: string) => {
      commitTasks((prev) => prev.filter((item) => item.taskId !== taskId));
    },
    [commitTasks],
  );

  const getActiveTaskForAnalysis = useCallback(
    (analysisId: string) =>
      tasks.find(
        (item) => item.analysisId === analysisId && item.phase === "running",
      ),
    [tasks],
  );

  // Truy xuất kết quả phiên chạy ở chế độ riêng tư đang giữ trong RAM trình duyệt.
  const getEphemeralDetail = useCallback((analysisId: string) => {
    return ephemeralDetailsRef.current.get(analysisId);
  }, []);

  // Liệt kê các phiên riêng tư gần nhất đang mở trong phiên trình duyệt hiện tại.
  const listEphemeralDetails = useCallback(() => {
    return Array.from(ephemeralDetailsRef.current.values()).reverse();
  }, []);

  const activeTaskCount = useMemo(
    () => tasks.filter((item) => item.phase === "running").length,
    [tasks],
  );

  const contextValue = useMemo<JobMatchingTasksContextValue>(
    () => ({
      tasks,
      activeTaskCount,
      latestEvent,
      startCreateTask,
      startRetryTask,
      startSkillGapTask,
      retryFailedCreateTask,
      dismissTask,
      getActiveTaskForAnalysis,
      getEphemeralDetail,
      listEphemeralDetails,
      registerWorkspaceOpener,
      subscribeTaskCompletion,
    }),
    [
      tasks,
      activeTaskCount,
      latestEvent,
      startCreateTask,
      startRetryTask,
      startSkillGapTask,
      retryFailedCreateTask,
      dismissTask,
      getActiveTaskForAnalysis,
      getEphemeralDetail,
      listEphemeralDetails,
      registerWorkspaceOpener,
      subscribeTaskCompletion,
    ],
  );

  return (
    <JobMatchingTasksContext.Provider value={contextValue}>
      {children}

      {/* Khay thông báo nổi xuyên trang khi tác vụ chạy nền hoàn tất hoặc báo lỗi */}
      {toasts.length > 0 && (
        <aside
          className={s.toastDock}
          aria-label="Thông báo tiến trình xử lý nền"
        >
          {toasts.map((toast) => {
            const toneCardClass =
              toast.tone === "success"
                ? s.toastSuccess
                : toast.tone === "danger"
                  ? s.toastDanger
                  : s.toastInfo;

            return (
              <div
                key={toast.id}
                role={toast.tone === "danger" ? "alert" : "status"}
                className={`${s.toastCard} ${toneCardClass}`}
              >
                <div className={s.toastHeader}>
                  <div className={s.toastTitleWrap}>
                    {toast.tone === "success" ? (
                      <CheckCircle2
                        size={18}
                        className={s.toastIconSuccess}
                        aria-hidden="true"
                      />
                    ) : toast.tone === "danger" ? (
                      <AlertCircle
                        size={18}
                        className={s.toastIconDanger}
                        aria-hidden="true"
                      />
                    ) : (
                      <Info
                        size={18}
                        className={s.toastIconInfo}
                        aria-hidden="true"
                      />
                    )}
                    <div>
                      <p className={s.toastTitle}>{toast.title}</p>
                      <p className={s.toastDesc}>{toast.description}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    className={s.toastCloseBtn}
                    aria-label="Đóng thông báo"
                    onClick={() => dismissToast(toast.id)}
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                </div>

                {(toast.analysisId || toast.isAuthError) && (
                  <div className={s.toastActions}>
                    {toast.isAuthError ? (
                      <Link
                        href="/login"
                        className={s.toastActionBtn}
                        onClick={() => dismissToast(toast.id)}
                      >
                        Đăng nhập lại
                        <ArrowRight size={14} aria-hidden="true" />
                      </Link>
                    ) : (
                      toast.analysisId && (
                        <button
                          type="button"
                          className={s.toastActionBtn}
                          onClick={() =>
                            openTargetFromToast(
                              toast.id,
                              toast.analysisId!,
                              toast.tab,
                            )
                          }
                        >
                          {toast.actionLabel || "Mở phiên"}
                          <ArrowRight size={14} aria-hidden="true" />
                        </button>
                      )
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </aside>
      )}
    </JobMatchingTasksContext.Provider>
  );
}

// Hook lấy hàng xử lý nền của phân hệ Job Matching & Skill Gap.
export function useJobMatchingTasks(): JobMatchingTasksContextValue {
  const ctx = useContext(JobMatchingTasksContext);
  if (!ctx) {
    throw new Error(
      "useJobMatchingTasks phải được sử dụng bên trong JobMatchingTasksProvider.",
    );
  }
  return ctx;
}
