"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/lib/auth/auth-provider";
import { CvDocumentThumbnail } from "@/features/cv-builder/components/cv-document-thumbnail";
import { CvBuilderSidebar } from "@/features/cv-builder/components/cv-builder-sidebar";
import { cvBuilderMessages } from "@/features/cv-builder/i18n/vi";
import { getCvRepository, readDevelopmentCvOptIn, writeDevelopmentCvOptIn } from "@/features/cv-builder/lib/cv-development-storage";
import { createHttpCvRepository } from "@/features/cv-builder/lib/cv-http-repository";
import { resolveCvPersistenceMode } from "@/features/cv-builder/lib/cv-persistence-mode";
import { getCvRepositoryErrorMessage, type CvRepository } from "@/features/cv-builder/lib/cv-repository";
import {
  getAchievementRepository,
  readDevelopmentAchievementOptIn,
  writeDevelopmentAchievementOptIn,
} from "@/features/cv-builder/lib/achievement-development-storage";
import { createHttpAchievementRepository } from "@/features/cv-builder/lib/achievement-http-repository";
import {
  buildAchievementFormPatch,
  countUnicodeCodePoints,
  getAchievementRepositoryErrorCode,
  type AchievementRepository,
  type AchievementRepositoryErrorCode,
} from "@/features/cv-builder/lib/achievement-repository";
import { resolveAchievementPersistenceMode } from "@/features/cv-builder/lib/cv-persistence-mode";
import {
  readDevelopmentProfileScenario,
  writeDevelopmentProfileScenario,
  type DevelopmentProfileScenario,
} from "@/features/cv-builder/lib/cv-profile-settings";
import type { CvRecord } from "@/features/cv-builder/types/cv-record";
import {
  ACHIEVEMENT_LIMITS,
  type AchievementInput,
  type AchievementRecord,
} from "@/features/cv-builder/types/achievement";
import styles from "@/features/cv-builder/styles/cv-builder.module.css";

type DashboardStatus =
  | "checking"
  | "loading"
  | "ready"
  | "error"
  | "auth-required"
  | "auth-expired"
  | "unavailable";
type DashboardTab = "cvs" | "achievements";
type AchievementDialogState =
  | {
      mode: "create";
      title: string;
      description: string;
      error: string | null;
      saving: boolean;
      openedAccountEpoch: number;
      openedUserId: string | null;
    }
  | {
      mode: "edit";
      achievement: AchievementRecord;
      title: string;
      description: string;
      error: string | null;
      saving: boolean;
      openedAccountEpoch: number;
      openedUserId: string | null;
    }
  | {
      mode: "details";
      achievement: AchievementRecord;
      openedAccountEpoch: number;
      openedUserId: string | null;
    }
  | null;

// Hiển thị thời gian theo ngôn ngữ giao diện, đồng thời chịu được metadata ngày lỗi.
function formatUpdatedAt(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return cvBuilderMessages.dashboard.unknownDate;
  }
  return new Intl.DateTimeFormat("vi-VN", { dateStyle: "medium", timeStyle: "short" }).format(date);
}

// Tải danh sách CV qua Backend thật khi đã đăng nhập hoặc Development Storage khi bật rõ ràng.
export function CvBuilderDashboard() {
  const copy = cvBuilderMessages.dashboard;
  const auth = useAuth();
  // Tách riêng hàm ổn định để effect tải dữ liệu không bị hủy lại khi object auth cập nhật tham chiếu.
  const getAuthSessionContext = auth.getSessionContext;
  const [developmentStorageEnabled, setDevelopmentStorageEnabled] = useState<boolean | null>(
    process.env.NODE_ENV === "development" ? null : false,
  );
  const [status, setStatus] = useState<DashboardStatus>("checking");
  const [records, setRecords] = useState<CvRecord[]>([]);
  const [deletingRecordId, setDeletingRecordId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<DashboardTab>("cvs");
  const [retryVersion, setRetryVersion] = useState(0);
  const [actionError, setActionError] = useState<string | null>(null);
  const [developmentProfileScenario, setDevelopmentProfileScenario] =
    useState<DevelopmentProfileScenario>("off");
  const [achievementStorageEnabled, setAchievementStorageEnabled] = useState<boolean | null>(
    process.env.NODE_ENV === "development" ? null : false,
  );
  const [achievementStatus, setAchievementStatus] = useState<DashboardStatus>("checking");
  const [achievements, setAchievements] = useState<AchievementRecord[]>([]);
  const [achievementRetryVersion, setAchievementRetryVersion] = useState(0);
  const [achievementActionError, setAchievementActionError] = useState<string | null>(null);
  const [achievementDialog, setAchievementDialog] = useState<AchievementDialogState>(null);
  const [busyAchievementId, setBusyAchievementId] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const requestVersionRef = useRef(0);
  const cvDeleteRequestVersionRef = useRef(0);
  const achievementRequestVersionRef = useRef(0);
  const achievementDetailRequestVersionRef = useRef(0);
  const achievementMutationVersionRef = useRef(0);
  const persistenceMode = resolveCvPersistenceMode({
    authStatus: auth.status,
    developmentStorageOptIn: developmentStorageEnabled,
    nodeEnv: process.env.NODE_ENV,
  });
  const achievementPersistenceMode = resolveAchievementPersistenceMode({
    authStatus: auth.status,
    developmentStorageOptIn: achievementStorageEnabled,
    nodeEnv: process.env.NODE_ENV,
  });
  const activeCvRepository = useMemo<CvRepository | null>(() => {
    if (persistenceMode === "backend") {
      return createHttpCvRepository({
        getAccessToken: auth.getAccessToken,
        onUnauthorized: auth.notifySessionExpired,
        getSessionContext: auth.getSessionContext,
        expectedAccountEpoch: auth.accountEpoch,
        expectedUserId: auth.user?.id ?? null,
      });
    }
    if (persistenceMode === "development-local") {
      return getCvRepository(true);
    }
    return null;
  }, [
    auth.accountEpoch,
    auth.getAccessToken,
    auth.getSessionContext,
    auth.notifySessionExpired,
    auth.user?.id,
    persistenceMode,
  ]);
  // Đã đăng nhập bắt buộc dùng AchievementHttpRepository; chỉ dùng Development Storage khi chưa đăng nhập và đã opt-in.
  const activeAchievementRepository = useMemo<AchievementRepository | null>(() => {
    if (achievementPersistenceMode === "backend") {
      return createHttpAchievementRepository({
        getAccessToken: auth.getAccessToken,
        onUnauthorized: auth.notifySessionExpired,
        getSessionContext: auth.getSessionContext,
        expectedAccountEpoch: auth.accountEpoch,
        expectedUserId: auth.user?.id ?? null,
      });
    }
    if (achievementPersistenceMode === "development-local") {
      return getAchievementRepository(true);
    }
    return null;
  }, [
    achievementPersistenceMode,
    auth.accountEpoch,
    auth.getAccessToken,
    auth.getSessionContext,
    auth.notifySessionExpired,
    auth.user?.id,
  ]);

  const dashboardStatus: DashboardStatus =
    persistenceMode === "checking"
      ? "checking"
      : persistenceMode === "auth-required"
        ? "auth-required"
        : persistenceMode === "auth-expired"
          ? "auth-expired"
          : persistenceMode === "unavailable"
            ? "unavailable"
            : status === "checking"
              ? "loading"
              : status;
  const storageStatusLabel =
    persistenceMode === "checking"
      ? copy.authCheckingShort
      : persistenceMode === "backend"
        ? copy.accountStatusShort
        : persistenceMode === "auth-expired"
          ? copy.authExpiredShort
          : persistenceMode === "auth-required"
            ? copy.authRequiredShort
            : persistenceMode === "development-local"
              ? copy.developmentStatusShort
              : process.env.NODE_ENV === "development"
                ? copy.sessionStatusShort
                : copy.backendStatusShort;
  const shouldShowHeaderCreate =
    dashboardStatus === "error" ||
    dashboardStatus === "unavailable" ||
    dashboardStatus === "auth-required" ||
    dashboardStatus === "auth-expired" ||
    (dashboardStatus === "ready" && records.length > 0);
  const achievementDashboardStatus: DashboardStatus =
    achievementPersistenceMode === "checking"
      ? "checking"
      : achievementPersistenceMode === "auth-required"
        ? "auth-required"
        : achievementPersistenceMode === "auth-expired"
          ? "auth-expired"
          : achievementPersistenceMode === "unavailable"
            ? "unavailable"
            : achievementStatus === "checking"
              ? "loading"
              : achievementStatus;

  // Khẳng định component còn mount và phiên tài khoản hiện hành chưa bị chuyển hoặc hết hạn.
  const isDashboardSessionCurrent = useCallback(
    (expectedEpoch: number, expectedUserId: string | null): boolean => {
      const live = getAuthSessionContext();
      return (
        mountedRef.current &&
        live.accountEpoch === expectedEpoch &&
        live.userId === expectedUserId
      );
    },
    [getAuthSessionContext],
  );

  // Vô hiệu hóa mọi request đang chờ khi Dashboard unmount.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestVersionRef.current += 1;
      cvDeleteRequestVersionRef.current += 1;
      achievementRequestVersionRef.current += 1;
      achievementDetailRequestVersionRef.current += 1;
      achievementMutationVersionRef.current += 1;
    };
  }, []);

  // Vô hiệu hóa ngay mọi thao tác xóa/modal/chi tiết đang mở khi đổi tài khoản hoặc hết hạn phiên.
  useEffect(() => {
    cvDeleteRequestVersionRef.current += 1;
    achievementDetailRequestVersionRef.current += 1;
    achievementMutationVersionRef.current += 1;
    const timer = window.setTimeout(() => {
      if (!mountedRef.current) {
        return;
      }
      setDeletingRecordId(null);
      setAchievementDialog(null);
      setBusyAchievementId(null);
      setAchievementActionError(null);
      setAchievements([]);
    }, 0);
    return () => {
      window.clearTimeout(timer);
    };
  }, [auth.accountEpoch, auth.user?.id]);

  // Chỉ khôi phục opt-in đã bật thủ công trong tab hiện tại; mặc định storage luôn tắt.
  useEffect(() => {
    if (process.env.NODE_ENV !== "development") {
      return;
    }
    // Đọc sessionStorage sau khi render đầu để tránh cập nhật state đồng bộ bên trong effect.
    const timer = window.setTimeout(() => {
      try {
        setDevelopmentStorageEnabled(readDevelopmentCvOptIn(window.sessionStorage));
        setDevelopmentProfileScenario(
          readDevelopmentProfileScenario(window.sessionStorage),
        );
        setAchievementStorageEnabled(
          readDevelopmentAchievementOptIn(window.sessionStorage),
        );
      } catch {
        setDevelopmentStorageEnabled(false);
        setDevelopmentProfileScenario("off");
        setAchievementStorageEnabled(false);
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  // Xóa danh sách ngay khi đăng xuất hoặc đổi tài khoản, và tải đúng danh sách từ repository hiện hành.
  useEffect(() => {
    const requestVersion = ++requestVersionRef.current;
    const sessionContext = getAuthSessionContext();
    if (!activeCvRepository) {
      const clearTimer = window.setTimeout(() => {
        if (requestVersion === requestVersionRef.current && mountedRef.current) {
          setRecords([]);
          setDeletingRecordId(null);
          setStatus("checking");
          setActionError(null);
        }
      }, 0);
      return () => {
        window.clearTimeout(clearTimer);
        requestVersionRef.current += 1;
      };
    }

    let isCurrent = true;
    const resetTimer = window.setTimeout(() => {
      if (isCurrent && requestVersion === requestVersionRef.current && mountedRef.current) {
        setRecords([]);
        setStatus("loading");
        setActionError(null);
      }
    }, 0);

    activeCvRepository
      .list()
      .then((nextRecords) => {
        window.clearTimeout(resetTimer);
        if (
          isCurrent &&
          requestVersion === requestVersionRef.current &&
          isDashboardSessionCurrent(sessionContext.accountEpoch, sessionContext.userId)
        ) {
          setRecords(nextRecords);
          setStatus("ready");
          setActionError(null);
        }
      })
      .catch((error: unknown) => {
        window.clearTimeout(resetTimer);
        if (
          isCurrent &&
          requestVersion === requestVersionRef.current &&
          isDashboardSessionCurrent(sessionContext.accountEpoch, sessionContext.userId)
        ) {
          setStatus("error");
          setActionError(copy.loadErrors[getCvRepositoryErrorMessage(error)]);
        }
      });
    return () => {
      window.clearTimeout(resetTimer);
      isCurrent = false;
      requestVersionRef.current += 1;
    };
  }, [activeCvRepository, copy.loadErrors, getAuthSessionContext, isDashboardSessionCurrent, retryVersion]);

  // Chỉ tải Achievement Library khi tab được mở và luôn gắn chặt với ranh giới tài khoản hiện tại.
  useEffect(() => {
    const requestVersion = ++achievementRequestVersionRef.current;
    const sessionContext = getAuthSessionContext();
    if (!activeAchievementRepository) {
      const clearTimer = window.setTimeout(() => {
        if (requestVersion === achievementRequestVersionRef.current && mountedRef.current) {
          setAchievements([]);
          setAchievementDialog(null);
          setBusyAchievementId(null);
          setAchievementStatus("checking");
          setAchievementActionError(null);
        }
      }, 0);
      return () => {
        window.clearTimeout(clearTimer);
        achievementRequestVersionRef.current += 1;
      };
    }

    if (activeTab !== "achievements") {
      return;
    }

    let isCurrent = true;
    const resetTimer = window.setTimeout(() => {
      if (isCurrent && requestVersion === achievementRequestVersionRef.current && mountedRef.current) {
        setAchievements([]);
        setAchievementStatus("loading");
        setAchievementActionError(null);
      }
    }, 0);

    activeAchievementRepository
      .list()
      .then((items) => {
        window.clearTimeout(resetTimer);
        if (
          isCurrent &&
          requestVersion === achievementRequestVersionRef.current &&
          isDashboardSessionCurrent(sessionContext.accountEpoch, sessionContext.userId)
        ) {
          setAchievements(items);
          setAchievementStatus("ready");
          setAchievementActionError(null);
        }
      })
      .catch((error: unknown) => {
        window.clearTimeout(resetTimer);
        if (
          isCurrent &&
          requestVersion === achievementRequestVersionRef.current &&
          isDashboardSessionCurrent(sessionContext.accountEpoch, sessionContext.userId)
        ) {
          setAchievementStatus("error");
          const code: AchievementRepositoryErrorCode = getAchievementRepositoryErrorCode(error);
          setAchievementActionError(copy.achievements.loadErrors[code]);
        }
      });
    return () => {
      window.clearTimeout(resetTimer);
      isCurrent = false;
      achievementRequestVersionRef.current += 1;
    };
  }, [
    activeAchievementRepository,
    activeTab,
    achievementRetryVersion,
    copy.achievements.loadErrors,
    getAuthSessionContext,
    isDashboardSessionCurrent,
  ]);

  // Ghi rõ opt-in vào sessionStorage trước khi cho màn hình dùng adapter Development.
  function toggleDevelopmentStorage() {
    if (process.env.NODE_ENV !== "development") {
      return;
    }
    try {
      const nextEnabled = !developmentStorageEnabled;
      if (!writeDevelopmentCvOptIn(window.sessionStorage, nextEnabled)) {
        setActionError(copy.enableFailed);
        return;
      }
      setActionError(null);
      setStatus(nextEnabled ? "loading" : "unavailable");
      if (!nextEnabled) {
        setRecords([]);
      }
      setDevelopmentStorageEnabled(nextEnabled);
    } catch {
      setActionError(copy.enableFailed);
    }
  }

  // Bật/tắt Achievement Library riêng bằng sessionStorage, không đổi trạng thái lưu CV.
  function toggleAchievementStorage() {
    if (process.env.NODE_ENV !== "development") {
      return;
    }
    const nextEnabled = !achievementStorageEnabled;
    if (!writeDevelopmentAchievementOptIn(window.sessionStorage, nextEnabled)) {
      setAchievementActionError(copy.achievementSettingsFailed);
      return;
    }
    setAchievementActionError(null);
    if (!nextEnabled && achievementPersistenceMode !== "backend") {
      achievementDetailRequestVersionRef.current += 1;
      achievementMutationVersionRef.current += 1;
      setAchievements([]);
      setAchievementStatus("unavailable");
      setAchievementDialog(null);
    } else if (nextEnabled && achievementPersistenceMode !== "backend") {
      setAchievementStatus("loading");
    }
    setAchievementStorageEnabled(nextEnabled);
  }

  // Xóa riêng namespace Achievement Library sau xác nhận và giữ nguyên mọi bản sao trong CV.
  async function clearDevelopmentAchievementData() {
    if (
      achievementPersistenceMode !== "development-local" ||
      !activeAchievementRepository ||
      !window.confirm(copy.clearAchievementConfirmation)
    ) {
      return;
    }
    const sessionContext = auth.getSessionContext();
    const mutationVersion = ++achievementMutationVersionRef.current;
    try {
      await activeAchievementRepository.clearDevelopmentData();
      if (
        mutationVersion === achievementMutationVersionRef.current &&
        isDashboardSessionCurrent(sessionContext.accountEpoch, sessionContext.userId)
      ) {
        setAchievements([]);
        setAchievementStatus("ready");
        setAchievementActionError(null);
      }
    } catch {
      if (
        mutationVersion === achievementMutationVersionRef.current &&
        isDashboardSessionCurrent(sessionContext.accountEpoch, sessionContext.userId)
      ) {
        setAchievementActionError(copy.achievementClearFailed);
      }
    }
  }

  // Mở form rỗng gắn chặt với phiên hiện tại để tránh ghi nhầm sang tài khoản khác sau khi chuyển phiên.
  function openCreateAchievement() {
    const sessionContext = auth.getSessionContext();
    setAchievementDialog({
      mode: "create",
      title: "",
      description: "",
      error: null,
      saving: false,
      openedAccountEpoch: sessionContext.accountEpoch,
      openedUserId: sessionContext.userId,
    });
  }

  // Đọc chi tiết qua repository đang hoạt động và loại bỏ phản hồi nếu phiên hoặc request đã đổi.
  async function openAchievementDetails(id: string) {
    if (!activeAchievementRepository) {
      return;
    }
    const sessionContext = auth.getSessionContext();
    const requestVersion = ++achievementDetailRequestVersionRef.current;
    setBusyAchievementId(id);
    setAchievementActionError(null);
    try {
      const achievement = await activeAchievementRepository.get(id);
      if (
        requestVersion === achievementDetailRequestVersionRef.current &&
        isDashboardSessionCurrent(sessionContext.accountEpoch, sessionContext.userId)
      ) {
        setAchievementDialog({
          mode: "details",
          achievement,
          openedAccountEpoch: sessionContext.accountEpoch,
          openedUserId: sessionContext.userId,
        });
      }
    } catch (error) {
      if (
        requestVersion === achievementDetailRequestVersionRef.current &&
        isDashboardSessionCurrent(sessionContext.accountEpoch, sessionContext.userId)
      ) {
        const code = getAchievementRepositoryErrorCode(error);
        setAchievementActionError(copy.achievements.loadErrors[code]);
      }
    } finally {
      if (
        requestVersion === achievementDetailRequestVersionRef.current &&
        isDashboardSessionCurrent(sessionContext.accountEpoch, sessionContext.userId)
      ) {
        setBusyAchievementId(null);
      }
    }
  }

  // Mở bản sao form chỉnh sửa gắn với đúng epoch/userId hiện tại để giữ nguyên metadata ẩn khi PATCH.
  function openEditAchievement(achievement: AchievementRecord) {
    const sessionContext = auth.getSessionContext();
    setAchievementDialog({
      mode: "edit",
      achievement,
      title: achievement.title,
      description: achievement.description,
      error: null,
      saving: false,
      openedAccountEpoch: sessionContext.accountEpoch,
      openedUserId: sessionContext.userId,
    });
  }

  // Cập nhật draft của modal bất biến và xóa lỗi cũ khi người dùng sửa lại dữ liệu.
  function updateAchievementDraft(field: keyof AchievementInput, value: string) {
    setAchievementDialog((current) =>
      current && current.mode !== "details"
        ? { ...current, [field]: value, error: null }
        : current,
    );
  }

  // Chỉ đóng modal sau khi repository xác nhận ghi thành công; bảo đảm chỉ gửi trường đã sửa và chặn lệch tài khoản.
  async function saveAchievement() {
    const current = achievementDialog;
    if (!current || current.mode === "details" || current.saving || !activeAchievementRepository) {
      return;
    }
    const liveContext = auth.getSessionContext();
    // Khóa an toàn: modal mở ở tài khoản/phiên trước tuyệt đối không được lưu dưới tài khoản mới.
    if (
      current.openedAccountEpoch !== liveContext.accountEpoch ||
      current.openedUserId !== liveContext.userId
    ) {
      setAchievementDialog(null);
      return;
    }

    const trimmedTitle = current.title.trim();
    const trimmedDescription = current.description.trim();
    if (!trimmedTitle) {
      setAchievementDialog({ ...current, error: copy.achievements.titleRequired });
      return;
    }
    if (countUnicodeCodePoints(trimmedTitle) > ACHIEVEMENT_LIMITS.titleMaxCodePoints) {
      setAchievementDialog({ ...current, error: copy.achievements.titleTooLong });
      return;
    }
    if (countUnicodeCodePoints(trimmedDescription) > ACHIEVEMENT_LIMITS.descriptionMaxCodePoints) {
      setAchievementDialog({ ...current, error: copy.achievements.descriptionTooLong });
      return;
    }

    let editPatch: ReturnType<typeof buildAchievementFormPatch> | null = null;
    if (current.mode === "edit") {
      editPatch = buildAchievementFormPatch(current.achievement, {
        title: current.title,
        description: current.description,
      });
      if (Object.keys(editPatch).length === 0) {
        setAchievementDialog(null);
        setAchievementActionError(null);
        return;
      }
    }

    const mutationVersion = ++achievementMutationVersionRef.current;
    const repository = activeAchievementRepository;
    setAchievementDialog({ ...current, saving: true, error: null });
    try {
      const saved =
        current.mode === "create"
          ? await repository.create({
              title: trimmedTitle,
              description: trimmedDescription,
            })
          : await repository.update(current.achievement.id, editPatch!);
      if (
        mutationVersion !== achievementMutationVersionRef.current ||
        !isDashboardSessionCurrent(liveContext.accountEpoch, liveContext.userId)
      ) {
        return;
      }
      setAchievements((items) =>
        current.mode === "create"
          ? [saved, ...items]
          : items.map((item) => (item.id === saved.id ? saved : item)),
      );
      setAchievementStatus("ready");
      setAchievementDialog(null);
      setAchievementActionError(null);
    } catch (error) {
      if (
        mutationVersion !== achievementMutationVersionRef.current ||
        !isDashboardSessionCurrent(liveContext.accountEpoch, liveContext.userId)
      ) {
        return;
      }
      const code = getAchievementRepositoryErrorCode(error);
      setAchievementDialog((dialog) =>
        dialog && dialog.mode !== "details"
          ? { ...dialog, saving: false, error: copy.achievements.loadErrors[code] }
          : dialog,
      );
    }
  }

  // Xác nhận trước khi xóa và kiểm tra phiên sau await để không xóa nhầm UI của tài khoản khác.
  async function deleteAchievement(achievement: AchievementRecord) {
    if (!activeAchievementRepository || busyAchievementId !== null) {
      return;
    }
    const sessionContext = auth.getSessionContext();
    const repository = activeAchievementRepository;
    if (!window.confirm(copy.achievements.deleteConfirmation)) {
      return;
    }
    if (!isDashboardSessionCurrent(sessionContext.accountEpoch, sessionContext.userId)) {
      return;
    }
    achievementDetailRequestVersionRef.current += 1;
    const mutationVersion = ++achievementMutationVersionRef.current;
    setBusyAchievementId(achievement.id);
    setAchievementActionError(null);
    try {
      await repository.delete(achievement.id);
      if (
        mutationVersion !== achievementMutationVersionRef.current ||
        !isDashboardSessionCurrent(sessionContext.accountEpoch, sessionContext.userId)
      ) {
        return;
      }
      setAchievements((items) => items.filter((item) => item.id !== achievement.id));
      setAchievementDialog((dialog) =>
        dialog?.mode === "details" && dialog.achievement.id === achievement.id ? null : dialog,
      );
    } catch (error) {
      if (
        mutationVersion === achievementMutationVersionRef.current &&
        isDashboardSessionCurrent(sessionContext.accountEpoch, sessionContext.userId)
      ) {
        const code = getAchievementRepositoryErrorCode(error);
        setAchievementActionError(
          copy.achievements.loadErrors[code] ?? copy.achievements.deleteFailed,
        );
      }
    } finally {
      if (
        mutationVersion === achievementMutationVersionRef.current &&
        isDashboardSessionCurrent(sessionContext.accountEpoch, sessionContext.userId)
      ) {
        setBusyAchievementId(null);
      }
    }
  }

  // Tải lại thư viện từ cùng nguồn thay vì xóa dữ liệu hiển thị hiện tại khi request lỗi.
  function retryAchievementLoading() {
    setAchievementStatus("loading");
    setAchievementActionError(null);
    setAchievementRetryVersion((version) => version + 1);
  }

  // Chuẩn bị trạng thái tải ngay từ thao tác điều hướng để tab không hiện dữ liệu cũ.
  function selectDashboardTab(tab: DashboardTab) {
    if (tab === activeTab) {
      return;
    }
    if (tab === "cvs") {
      setAchievementActionError(null);
    }
    if (
      tab === "achievements" &&
      (achievementPersistenceMode === "backend" ||
        achievementPersistenceMode === "development-local")
    ) {
      setAchievementStatus("loading");
      setAchievementActionError(null);
    }
    setActiveTab(tab);
  }

  // Đóng dialog khi không có thao tác ghi đang chạy để tránh bỏ dở một yêu cầu đang lưu.
  function closeAchievementDialog() {
    if (achievementDialog && achievementDialog.mode !== "details" && achievementDialog.saving) {
      return;
    }
    setAchievementDialog(null);
  }

  // Chọn fixture Profile riêng biệt; thao tác này không bật hoặc xóa dữ liệu CV.
  function updateDevelopmentProfileScenario(scenario: DevelopmentProfileScenario) {
    if (process.env.NODE_ENV !== "development") {
      return;
    }
    try {
      if (!writeDevelopmentProfileScenario(window.sessionStorage, scenario)) {
        setActionError(copy.profileSettingsFailed);
        return;
      }
    } catch {
      setActionError(copy.profileSettingsFailed);
      return;
    }
    setActionError(null);
    setDevelopmentProfileScenario(scenario);
  }

  // Xóa riêng namespace CV sau xác nhận để dữ liệu của tính năng khác vẫn nguyên vẹn.
  async function clearDevelopmentData() {
    if (!developmentStorageEnabled || !window.confirm(copy.clearConfirmation)) {
      return;
    }
    try {
      await getCvRepository(true).clearDevelopmentData();
      setRecords([]);
      setStatus("ready");
      setActionError(null);
    } catch {
      setActionError(copy.clearFailed);
    }
  }

  // Tạo trạng thái đang tải khi tải lại để không hiển thị danh sách cũ như dữ liệu mới.
  function retryLoading() {
    setStatus("loading");
    setActionError(null);
    setRetryVersion((current) => current + 1);
  }

  // Đăng xuất và dọn ngay cả danh sách CV lẫn Achievement Library để không lộ dữ liệu tài khoản cũ.
  async function handleSignOut() {
    requestVersionRef.current += 1;
    cvDeleteRequestVersionRef.current += 1;
    achievementRequestVersionRef.current += 1;
    achievementDetailRequestVersionRef.current += 1;
    achievementMutationVersionRef.current += 1;
    setRecords([]);
    setDeletingRecordId(null);
    setActionError(null);
    setAchievements([]);
    setAchievementDialog(null);
    setBusyAchievementId(null);
    setAchievementActionError(null);
    await auth.signOut();
  }

  // Xóa CV theo ID kèm kiểm tra epoch và userId sau await để lỗi/phản hồi cũ không chạm tới tài khoản mới.
  async function deleteCvRecord(record: CvRecord) {
    if (!activeCvRepository || deletingRecordId !== null) {
      return;
    }
    const sessionContext = auth.getSessionContext();
    const repository = activeCvRepository;
    if (!window.confirm(copy.deleteCvConfirmation(record.name))) {
      return;
    }
    if (!isDashboardSessionCurrent(sessionContext.accountEpoch, sessionContext.userId)) {
      return;
    }
    const deleteVersion = ++cvDeleteRequestVersionRef.current;
    setDeletingRecordId(record.id);
    setActionError(null);
    try {
      await repository.delete(record.id);
      if (
        deleteVersion === cvDeleteRequestVersionRef.current &&
        isDashboardSessionCurrent(sessionContext.accountEpoch, sessionContext.userId)
      ) {
        setRecords((current) => current.filter((item) => item.id !== record.id));
      }
    } catch (error: unknown) {
      if (
        deleteVersion === cvDeleteRequestVersionRef.current &&
        isDashboardSessionCurrent(sessionContext.accountEpoch, sessionContext.userId)
      ) {
        const code = getCvRepositoryErrorMessage(error);
        setActionError(copy.loadErrors[code] ?? copy.deleteCvFailed);
      }
    } finally {
      if (
        deleteVersion === cvDeleteRequestVersionRef.current &&
        isDashboardSessionCurrent(sessionContext.accountEpoch, sessionContext.userId)
      ) {
        setDeletingRecordId((current) => (current === record.id ? null : current));
      }
    }
  }

  return (
    <main className={`${styles.workspace} ${styles.dashboardWorkspace}`} id="main-content">
      <CvBuilderSidebar />
      <div className={styles.workspaceContent}>
        <header className={styles.applicationHeader}>
          <h1 className={styles.workspaceName}>{copy.breadcrumb}</h1>
          <div className={styles.accountBar}>
            {auth.status === "authenticated" && auth.user ? (
              <>
                <span className={styles.accountIdentity} title={auth.user.email ?? auth.user.id}>
                  {copy.signedInAs(auth.user.email ?? auth.user.id)}
                </span>
                <button
                  className={styles.accountActionButton}
                  type="button"
                  onClick={() => void handleSignOut()}
                >
                  {copy.signOut}
                </button>
              </>
            ) : auth.authConfigured ? (
              <Link className={styles.accountActionLink} href="/login?next=/cv-builder">
                {copy.signIn}
              </Link>
            ) : null}
          </div>
        </header>

        <section className={styles.dashboardMain} aria-labelledby="cv-dashboard-title">
          <div className={styles.dashboardHeading}>
            <div>
              <h2 id="cv-dashboard-title">{copy.builderTitle}</h2>
              <p className={styles.dashboardDescription}>{copy.builderDescription}</p>
            </div>
            <div className={styles.dashboardHeaderActions}>
              <span className={styles.dashboardStorageLabel} role="status">
                <span
                  className={`${styles.dashboardStorageDot} ${
                    persistenceMode === "backend" || persistenceMode === "development-local"
                      ? styles.dashboardStorageDotActive
                      : ""
                  }`}
                  aria-hidden="true"
                />
                {storageStatusLabel}
              </span>
              {process.env.NODE_ENV === "development" ? (
                /* Các thao tác lưu thử nghiệm nằm trong menu đóng mặc định, không cạnh tranh CTA tạo CV. */
                <details className={styles.dashboardDeveloperMenu}>
                  <summary className={styles.dashboardDeveloperMenuSummary}>
                    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" focusable="false">
                      <path d="M12 8.4a3.6 3.6 0 1 0 0 7.2 3.6 3.6 0 0 0 0-7.2Z" />
                      <path d="m19.4 13.5 1.1.9-1.4 2.4-1.4-.5a7.6 7.6 0 0 1-1.7 1l-.2 1.5h-2.8l-.3-1.5a7.6 7.6 0 0 1-1.7-1l-1.4.5-1.4-2.4 1.1-.9a7.3 7.3 0 0 1 0-2l-1.1-.9 1.4-2.4 1.4.5a7.6 7.6 0 0 1 1.7-1l.3-1.5h2.8l.2 1.5a7.6 7.6 0 0 1 1.7 1l1.4-.5 1.4 2.4-1.1.9a7.3 7.3 0 0 1 0 2Z" />
                    </svg>
                    <span>{copy.developerMenu}</span>
                  </summary>
                  <div className={styles.dashboardDeveloperPopover}>
                    <p className={styles.dashboardDeveloperTitle}>{copy.developerControlsTitle}</p>
                    <p className={styles.dashboardDeveloperDescription}>
                      {copy.developerControlsDescription}
                    </p>
                    <p className={styles.dashboardDeveloperStatus} role="status">
                      {achievementPersistenceMode === "backend"
                        ? copy.achievementAccountLabel
                        : achievementStorageEnabled
                          ? copy.achievementStorageLabel
                          : copy.achievementStorageOffLabel}
                    </p>
                    {achievementActionError && activeTab !== "achievements" ? (
                      <p className={styles.dashboardActionError} role="alert">
                        {achievementActionError}
                      </p>
                    ) : null}
                    <label className={styles.dashboardDeveloperSetting}>
                      <span>{copy.profileScenarioLabel}</span>
                      <select
                        className={styles.dashboardDeveloperSelect}
                        value={developmentProfileScenario}
                        onChange={(event) =>
                          updateDevelopmentProfileScenario(
                            event.currentTarget.value as DevelopmentProfileScenario,
                          )
                        }
                      >
                        <option value="off">{copy.profileScenarios.off}</option>
                        <option value="complete">{copy.profileScenarios.complete}</option>
                        <option value="incomplete">{copy.profileScenarios.incomplete}</option>
                        <option value="invalid">{copy.profileScenarios.invalid}</option>
                        <option value="delayed">{copy.profileScenarios.delayed}</option>
                        <option value="unavailable">{copy.profileScenarios.unavailable}</option>
                        <option value="error">{copy.profileScenarios.error}</option>
                      </select>
                    </label>
                    <button
                      className={styles.dashboardDeveloperAction}
                      type="button"
                      onClick={toggleDevelopmentStorage}
                    >
                      {developmentStorageEnabled ? copy.disableStorage : copy.enableStorage}
                    </button>
                    {developmentStorageEnabled ? (
                      <button
                        className={styles.dashboardDeveloperDanger}
                        type="button"
                        onClick={clearDevelopmentData}
                      >
                        {copy.clearData}
                      </button>
                    ) : null}
                    <button
                      className={styles.dashboardDeveloperAction}
                      type="button"
                      onClick={toggleAchievementStorage}
                    >
                      {achievementStorageEnabled
                        ? copy.disableAchievementStorage
                        : copy.enableAchievementStorage}
                    </button>
                    {achievementPersistenceMode === "development-local" ? (
                      <button
                        className={styles.dashboardDeveloperDanger}
                        type="button"
                        onClick={clearDevelopmentAchievementData}
                      >
                        {copy.clearAchievementData}
                      </button>
                    ) : null}
                  </div>
                </details>
              ) : null}
              {activeTab === "cvs" && shouldShowHeaderCreate ? (
                <Link className={styles.dashboardCreateButton} href="/cv-builder/new">
                  {copy.create}
                </Link>
              ) : null}
            </div>
          </div>

          <nav className={styles.dashboardTabs} aria-label={copy.title}>
            <button
              className={styles.dashboardTab}
              type="button"
              aria-current={activeTab === "cvs" ? "page" : undefined}
              onClick={() => selectDashboardTab("cvs")}
            >
              {copy.tabs.cvs}
            </button>
            <button
              className={styles.dashboardTab}
              type="button"
              aria-current={activeTab === "achievements" ? "page" : undefined}
              onClick={() => selectDashboardTab("achievements")}
            >
              {copy.tabs.achievements}
            </button>
          </nav>

          {activeTab === "cvs" && actionError ? (
            <p className={styles.dashboardActionError} role="alert">{actionError}</p>
          ) : null}

          {activeTab === "cvs" && (dashboardStatus === "checking" || dashboardStatus === "loading") ? (
            <div className={styles.dashboardState} role="status" aria-live="polite">
              <span className={styles.dashboardSpinner} aria-hidden="true" />
              <p>
                {persistenceMode === "checking" ? copy.authCheckingTitle : copy.loading}
              </p>
            </div>
          ) : null}

          {activeTab === "cvs" && dashboardStatus === "auth-required" ? (
            <div className={styles.dashboardState}>
              <h3>{copy.authRequiredTitle}</h3>
              <p>{copy.authRequiredDescription}</p>
              {auth.authConfigured ? (
                <Link className={styles.dashboardPrimaryButton} href="/login?next=/cv-builder">
                  {copy.signIn}
                </Link>
              ) : null}
            </div>
          ) : null}

          {activeTab === "cvs" && dashboardStatus === "auth-expired" ? (
            <div className={styles.dashboardState} role="alert">
              <h3>{copy.authExpiredTitle}</h3>
              <p>{copy.authExpiredDescription}</p>
              {auth.authConfigured ? (
                <Link className={styles.dashboardPrimaryButton} href="/login?next=/cv-builder">
                  {copy.signIn}
                </Link>
              ) : null}
            </div>
          ) : null}

          {activeTab === "cvs" && dashboardStatus === "unavailable" ? (
            <div className={styles.dashboardState}>
              <h3>{process.env.NODE_ENV === "development" ? copy.storageOffTitle : copy.backendUnavailable}</h3>
              <p>
                {process.env.NODE_ENV === "development"
                  ? copy.storageOffDescription
                  : copy.backendUnavailableDescription}
              </p>
            </div>
          ) : null}

          {activeTab === "cvs" && dashboardStatus === "error" ? (
            <div className={styles.dashboardState} role="alert">
              <h3>{copy.errorTitle}</h3>
              <p>{actionError ?? copy.loadErrors.unavailable}</p>
              <button className={styles.dashboardSecondaryButton} type="button" onClick={retryLoading}>
                {copy.retry}
              </button>
            </div>
          ) : null}

          {activeTab === "cvs" && dashboardStatus === "ready" && records.length === 0 ? (
            <div className={`${styles.dashboardState} ${styles.dashboardEmptyState}`}>
              <span className={styles.dashboardEmptyIcon} aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" focusable="false">
                  <path d="M6.5 3.75h7.3l4.2 4.2v12.3h-11.5z" />
                  <path d="M13.5 3.75v4.4H18M9 12h6m-6 3.5h6" />
                </svg>
              </span>
              <h3>{copy.emptyTitle}</h3>
              <p>{copy.emptyDescription}</p>
              <Link className={styles.dashboardPrimaryButton} href="/cv-builder/new">
                {copy.create}
              </Link>
            </div>
          ) : null}

          {activeTab === "cvs" && dashboardStatus === "ready" && records.length > 0 ? (
            <>
              <div className={styles.dashboardListHeading}>
                <p>{copy.listCount(records.length)}</p>
              </div>
              <ul className={styles.dashboardGrid}>
                {records.map((record) => (
                  <li key={record.id}>
                    <article className={styles.dashboardCard}>
                      <Link className={styles.dashboardCardLink} href={`/cv-builder/${encodeURIComponent(record.id)}`}>
                        <CvDocumentThumbnail record={record} />
                        <div className={styles.dashboardCardDetails}>
                          <div className={styles.dashboardCardTitleRow}>
                            <h3 title={record.name}>{record.name}</h3>
                          </div>
                          <p>{copy.templateNames[record.selectedTemplate]}</p>
                          <div className={styles.dashboardCardFooter}>
                            <time dateTime={record.updatedAt}>
                              {copy.updated(formatUpdatedAt(record.updatedAt))}
                            </time>
                            <span className={styles.dashboardCardEdit}>
                              {copy.edit}
                              <span aria-hidden="true"> →</span>
                            </span>
                          </div>
                        </div>
                      </Link>
                      <div className={styles.dashboardCardActions}>
                        <button
                          className={styles.dashboardCardDeleteButton}
                          type="button"
                          disabled={deletingRecordId !== null}
                          onClick={() => void deleteCvRecord(record)}
                        >
                          {deletingRecordId === record.id ? copy.deletingCv : copy.deleteCv}
                        </button>
                      </div>
                    </article>
                  </li>
                ))}
              </ul>
            </>
          ) : null}

          {/* Achievement Library nằm trong cùng Dashboard với CV của tôi, không thêm sidebar hệ thống. */}
          {activeTab === "achievements" ? (
            <section className={styles.achievementLibrary} aria-labelledby="achievement-library-title">
              <div className={styles.achievementLibraryHeading}>
                <div>
                  <h3 id="achievement-library-title">{copy.achievements.title}</h3>
                  <p>{copy.achievements.description}</p>
                </div>
                <button
                  className={styles.dashboardCreateButton}
                  type="button"
                  onClick={openCreateAchievement}
                  disabled={achievementDashboardStatus !== "ready"}
                >
                  {copy.achievements.add}
                </button>
              </div>

              {achievementActionError ? (
                <p className={styles.dashboardActionError} role="alert">{achievementActionError}</p>
              ) : null}

              {achievementDashboardStatus === "checking" || achievementDashboardStatus === "loading" ? (
                <div className={styles.dashboardState} role="status" aria-live="polite">
                  <span className={styles.dashboardSpinner} aria-hidden="true" />
                  <p>
                    {achievementPersistenceMode === "checking"
                      ? copy.achievements.authCheckingTitle
                      : copy.achievements.loading}
                  </p>
                </div>
              ) : null}

              {achievementDashboardStatus === "auth-required" ? (
                <div className={styles.dashboardState}>
                  <h3>{copy.achievements.authRequiredTitle}</h3>
                  <p>{copy.achievements.authRequiredDescription}</p>
                  {auth.authConfigured ? (
                    <Link className={styles.dashboardPrimaryButton} href="/login?next=/cv-builder">
                      {copy.signIn}
                    </Link>
                  ) : null}
                </div>
              ) : null}

              {achievementDashboardStatus === "auth-expired" ? (
                <div className={styles.dashboardState} role="alert">
                  <h3>{copy.achievements.authExpiredTitle}</h3>
                  <p>{copy.achievements.authExpiredDescription}</p>
                  {auth.authConfigured ? (
                    <Link className={styles.dashboardPrimaryButton} href="/login?next=/cv-builder">
                      {copy.signIn}
                    </Link>
                  ) : null}
                </div>
              ) : null}

              {achievementDashboardStatus === "unavailable" ? (
                <div className={styles.dashboardState}>
                  <h3>
                    {process.env.NODE_ENV === "development"
                      ? copy.achievements.storageOffTitle
                      : copy.achievements.unavailableTitle}
                  </h3>
                  <p>
                    {process.env.NODE_ENV === "development"
                      ? copy.achievements.storageOffDescription
                      : copy.achievements.unavailableDescription}
                  </p>
                </div>
              ) : null}

              {achievementDashboardStatus === "error" ? (
                <div className={styles.dashboardState} role="alert">
                  <h3>{copy.achievements.errorTitle}</h3>
                  <p>{achievementActionError ?? copy.achievements.loadErrors.unavailable}</p>
                  <button
                    className={styles.dashboardSecondaryButton}
                    type="button"
                    onClick={retryAchievementLoading}
                  >
                    {copy.achievements.retry}
                  </button>
                </div>
              ) : null}

              {achievementDashboardStatus === "ready" && achievements.length === 0 ? (
                <div className={`${styles.dashboardState} ${styles.achievementEmptyState}`}>
                  <h3>{copy.achievements.emptyTitle}</h3>
                  <p>{copy.achievements.emptyDescription}</p>
                  <button
                    className={styles.dashboardPrimaryButton}
                    type="button"
                    onClick={openCreateAchievement}
                  >
                    {copy.achievements.add}
                  </button>
                </div>
              ) : null}

              {achievementDashboardStatus === "ready" && achievements.length > 0 ? (
                <>
                  <div className={styles.dashboardListHeading}>
                    <p>{copy.achievements.listCount(achievements.length)}</p>
                  </div>
                  <ul className={styles.achievementList}>
                    {achievements.map((achievement) => (
                      <li className={styles.achievementListItem} key={achievement.id}>
                        <article className={styles.achievementRow}>
                          <button
                            className={styles.achievementDetailsButton}
                            type="button"
                            aria-label={`${copy.achievements.viewDetails}: ${achievement.title}`}
                            disabled={busyAchievementId === achievement.id}
                            onClick={() => openAchievementDetails(achievement.id)}
                          >
                            <strong>{achievement.title}</strong>
                            <span>{achievement.description}</span>
                          </button>
                          <div className={styles.achievementActions}>
                            <button
                              className={styles.dashboardSecondaryButton}
                              type="button"
                              disabled={busyAchievementId === achievement.id}
                              onClick={() => openEditAchievement(achievement)}
                            >
                              {copy.achievements.edit}
                            </button>
                            <button
                              className={styles.achievementDeleteButton}
                              type="button"
                              disabled={busyAchievementId === achievement.id}
                              onClick={() => deleteAchievement(achievement)}
                            >
                              {copy.achievements.delete}
                            </button>
                          </div>
                        </article>
                      </li>
                    ))}
                  </ul>
                </>
              ) : null}
            </section>
          ) : null}

          {achievementDialog ? (
            <div className={styles.achievementDialogBackdrop}>
              {/* Escape đóng dialog khi không có thao tác lưu đang chạy. */}
              <section
                className={styles.achievementDialog}
                role="dialog"
                aria-modal="true"
                aria-labelledby="achievement-dialog-title"
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    closeAchievementDialog();
                  }
                }}
              >
                {achievementDialog.mode === "details" ? (
                  <>
                    <div className={styles.achievementDialogHeading}>
                      <h3 id="achievement-dialog-title">{copy.achievements.detailsTitle}</h3>
                      <button
                        className={styles.achievementDialogClose}
                        type="button"
                        aria-label={copy.achievements.cancel}
                        autoFocus
                        onClick={closeAchievementDialog}
                      >
                        ×
                      </button>
                    </div>
                    <h4 className={styles.achievementDetailTitle}>
                      {achievementDialog.achievement.title}
                    </h4>
                    <p className={styles.achievementDetailDescription}>
                      {achievementDialog.achievement.description || "—"}
                    </p>
                    {/* Hiển thị thông tin mở rộng chỉ đọc nếu bản ghi từ Backend có sẵn metadata. */}
                    {achievementDialog.achievement.role ? (
                      <p className={styles.achievementDetailDescription}>
                        <strong>{copy.achievements.metadataRole}:</strong> {achievementDialog.achievement.role}
                      </p>
                    ) : null}
                    {achievementDialog.achievement.techStack?.length ? (
                      <p className={styles.achievementDetailDescription}>
                        <strong>{copy.achievements.metadataTechStack}:</strong>{" "}
                        {achievementDialog.achievement.techStack.join(", ")}
                      </p>
                    ) : null}
                    {achievementDialog.achievement.personalContribution ? (
                      <p className={styles.achievementDetailDescription}>
                        <strong>{copy.achievements.metadataContribution}:</strong>{" "}
                        {achievementDialog.achievement.personalContribution}
                      </p>
                    ) : null}
                    {achievementDialog.achievement.startDate || achievementDialog.achievement.endDate ? (
                      <p className={styles.achievementDetailDescription}>
                        <strong>{copy.achievements.metadataPeriod}:</strong>{" "}
                        {[achievementDialog.achievement.startDate, achievementDialog.achievement.endDate]
                          .filter(Boolean)
                          .join(" — ")}
                      </p>
                    ) : null}
                    {achievementDialog.achievement.githubRepoUrl ? (
                      <p className={styles.achievementDetailDescription}>
                        <strong>{copy.achievements.metadataGithubUrl}:</strong>{" "}
                        {achievementDialog.achievement.githubRepoUrl}
                      </p>
                    ) : null}
                    <div className={styles.achievementDialogActions}>
                      <button
                        className={styles.dashboardSecondaryButton}
                        type="button"
                        onClick={() => openEditAchievement(achievementDialog.achievement)}
                      >
                        {copy.achievements.edit}
                      </button>
                      <button
                        className={styles.achievementDeleteButton}
                        type="button"
                        disabled={busyAchievementId === achievementDialog.achievement.id}
                        onClick={() => deleteAchievement(achievementDialog.achievement)}
                      >
                        {copy.achievements.delete}
                      </button>
                    </div>
                  </>
                ) : (
                  <form
                    onSubmit={(event) => {
                      event.preventDefault();
                      void saveAchievement();
                    }}
                  >
                    <div className={styles.achievementDialogHeading}>
                      <h3 id="achievement-dialog-title">
                        {achievementDialog.mode === "create"
                          ? copy.achievements.createTitle
                          : copy.achievements.editTitle}
                      </h3>
                      <button
                        className={styles.achievementDialogClose}
                        type="button"
                        aria-label={copy.achievements.cancel}
                        disabled={achievementDialog.saving}
                        onClick={closeAchievementDialog}
                      >
                        ×
                      </button>
                    </div>
                    <label className={styles.achievementFormField} htmlFor="achievement-title">
                      <span>{copy.achievements.titleLabel}</span>
                      <input
                        id="achievement-title"
                        className={styles.dashboardDeveloperSelect}
                        value={achievementDialog.title}
                        placeholder={copy.achievements.titlePlaceholder}
                        required
                        autoFocus
                        onChange={(event) =>
                          updateAchievementDraft("title", event.currentTarget.value)
                        }
                      />
                    </label>
                    <label className={styles.achievementFormField} htmlFor="achievement-description">
                      <span>{copy.achievements.descriptionLabel}</span>
                      <textarea
                        id="achievement-description"
                        className={styles.achievementTextarea}
                        value={achievementDialog.description}
                        placeholder={copy.achievements.descriptionPlaceholder}
                        rows={4}
                        onChange={(event) =>
                          updateAchievementDraft("description", event.currentTarget.value)
                        }
                      />
                    </label>
                    {achievementDialog.error ? (
                      <p className={styles.dashboardActionError} role="alert">
                        {achievementDialog.error}
                      </p>
                    ) : null}
                    <div className={styles.achievementDialogActions}>
                      <button
                        className={styles.dashboardSecondaryButton}
                        type="button"
                        disabled={achievementDialog.saving}
                        onClick={closeAchievementDialog}
                      >
                        {copy.achievements.cancel}
                      </button>
                      <button
                        className={styles.dashboardPrimaryButton}
                        type="submit"
                        disabled={achievementDialog.saving}
                      >
                        {achievementDialog.saving
                          ? copy.achievements.saving
                          : achievementDialog.mode === "create"
                            ? copy.achievements.saveCreate
                            : copy.achievements.saveUpdate}
                      </button>
                    </div>
                  </form>
                )}
              </section>
            </div>
          ) : null}
        </section>
      </div>
    </main>
  );
}
