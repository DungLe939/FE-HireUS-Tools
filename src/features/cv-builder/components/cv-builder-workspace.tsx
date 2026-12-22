"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth/auth-provider";
import { createEmptyCv } from "@/features/cv-builder/data/empty-cv";
import { CvAiAssistantPanel } from "@/features/cv-builder/components/cv-ai-assistant-panel";
import { CvBuilderSidebar } from "@/features/cv-builder/components/cv-builder-sidebar";
import { CvEditorForm } from "@/features/cv-builder/components/cv-editor-form";
import { CvPreview } from "@/features/cv-builder/components/cv-preview";
import { CvPrintPreview } from "@/features/cv-builder/components/cv-print-preview";
import { cvBuilderMessages } from "@/features/cv-builder/i18n/vi";
import type { CvDocument, CvTemplateId } from "@/features/cv-builder/types/cv-document";
import { validateCvDocument } from "@/features/cv-builder/lib/cv-validation";
import { parseCvProfileData } from "@/features/cv-builder/lib/cv-profile-autofill";
import { CvProfileAutoFillSession } from "@/features/cv-builder/lib/cv-profile-autofill-session";
import {
  createCvProfileAdapter,
  isCvProfileAbortError,
} from "@/features/cv-builder/lib/cv-profile-adapter";
import { createCvProfileHttpAdapter } from "@/features/cv-builder/lib/cv-profile-http-adapter";
import type { DevelopmentProfileScenario } from "@/features/cv-builder/lib/cv-profile-settings";
import { readDevelopmentProfileScenario } from "@/features/cv-builder/lib/cv-profile-settings";
import {
  resolveCvStartingPointReplacement,
  type CvStartingPoint,
} from "@/features/cv-builder/lib/cv-starting-point";
import {
  canLeaveCvDraft,
  createCvDraftSnapshot,
  getCvDraftFingerprint,
  registerBeforeUnloadWarning,
} from "@/features/cv-builder/lib/cv-draft-state";
import {
  getCvRepository,
  readDevelopmentCvOptIn,
  writeDevelopmentCvOptIn,
} from "@/features/cv-builder/lib/cv-development-storage";
import { createHttpCvRepository } from "@/features/cv-builder/lib/cv-http-repository";
import {
  buildAccountScopeKey,
  buildAssistantScopeKey,
  resolveAchievementPersistenceMode,
  resolveCvPersistenceMode,
} from "@/features/cv-builder/lib/cv-persistence-mode";
import {
  getAchievementRepository,
  readDevelopmentAchievementOptIn,
} from "@/features/cv-builder/lib/achievement-development-storage";
import { createHttpAchievementRepository } from "@/features/cv-builder/lib/achievement-http-repository";
import type { AchievementRepository } from "@/features/cv-builder/lib/achievement-repository";
import {
  getCvRecordName,
  getCvRepositoryErrorMessage,
  isCvTemplateId,
  type CvRepository,
} from "@/features/cv-builder/lib/cv-repository";
import { isCvAsyncResultCurrent } from "@/features/cv-builder/lib/cv-async-guard";
import type {
  CvRecord,
  CvTemplateCatalogItem,
} from "@/features/cv-builder/types/cv-record";
import {
  appendCvAiInlineSuggestion,
  applyCvAiSuggestion,
  getCvAiTargetSnapshot,
  updateCvAiInlineSuggestion,
  type CvAiInlineSuggestion,
  type CvAiMode,
  type CvAiTargetRef,
  type CvAiApplyResult,
} from "@/features/cv-builder/lib/cv-ai-assistant";
import styles from "@/features/cv-builder/styles/cv-builder.module.css";

type WorkspacePanel = "editor" | "preview";
type WorkspaceView = "editor" | "print-preview";
type RecordLoadStatus =
  | "checking"
  | "loading"
  | "ready"
  | "error"
  | "auth-required"
  | "auth-expired"
  | "unavailable"
  | "not-found";
type SaveStatus = "idle" | "saving" | "saved" | "failed";

interface CvBuilderWorkspaceProps {
  recordId?: string;
}

const EDITOR_RATIO_MIN = 40;
const EDITOR_RATIO_MAX = 48;
// Đồng bộ phép tính kéo divider với khe 16px giữa hai panel trong CSS.
const SPLITTER_WIDTH = 16;

// Sao chép plain-data CvDocument để request lưu không bị thay đổi khi người dùng tiếp tục nhập.
function cloneCvDocument(document: CvDocument): CvDocument {
  return JSON.parse(JSON.stringify(document)) as CvDocument;
}

// Tạo mã document cục bộ không chứa thông tin cá nhân; fallback dùng được trên browser cũ.
function createCvRecordId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `cv-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

// Giữ một CvDocument cho form và preview, đồng bộ Auth + Backend persistence thật khi người dùng đã đăng nhập.
export function CvBuilderWorkspace({ recordId }: CvBuilderWorkspaceProps) {
  const router = useRouter();
  const auth = useAuth();
  // Tách các callback ổn định từ AuthProvider để effect đọc CV/Profile không tự abort khi state auth đổi nhẹ.
  const {
    getAccessToken: getAuthAccessToken,
    getSessionContext: getAuthSessionContext,
    notifySessionExpired: notifyAuthSessionExpired,
  } = auth;
  const [document, setDocument] = useState<CvDocument>(createEmptyCv);
  const documentRef = useRef(document);
  const [startingPoint, setStartingPoint] = useState<CvStartingPoint>("empty");
  const [inlineSuggestions, setInlineSuggestions] = useState<CvAiInlineSuggestion[]>([]);
  const [developmentStorageEnabled, setDevelopmentStorageEnabled] = useState<boolean | null>(
    process.env.NODE_ENV === "development" ? null : false,
  );
  const [achievementStorageEnabled, setAchievementStorageEnabled] = useState<boolean | null>(
    process.env.NODE_ENV === "development" ? null : false,
  );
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
  const accountScopeKey = buildAccountScopeKey({
    persistenceMode,
    userId: auth.user?.id,
    accountEpoch: auth.accountEpoch,
  });
  const editorScopeKey = `${accountScopeKey}:${recordId ?? "new"}`;
  const assistantScopeKey = buildAssistantScopeKey({
    persistenceMode,
    userId: auth.user?.id,
    accountEpoch: auth.accountEpoch,
    recordId,
    startingPoint,
  });
  const assistantScopeKeyRef = useRef(assistantScopeKey);
  // Tính trạng thái stale từ CvDocument hiện tại, không cần đồng bộ state bằng effect.
  const currentInlineSuggestions = inlineSuggestions
    .filter((suggestion) => suggestion.scopeKey === assistantScopeKey)
    .map((suggestion) => {
      if (suggestion.status !== "pending") {
        return suggestion;
      }
      const currentTarget = getCvAiTargetSnapshot(
        document,
        suggestion.mode,
        suggestion.target.ref,
      );
      if (!currentTarget) {
        return {
          ...suggestion,
          status: "stale" as const,
          notice: cvBuilderMessages.aiAssistant.targetDeleted,
        };
      }
      if (currentTarget.fingerprint !== suggestion.target.fingerprint) {
        return {
          ...suggestion,
          status: "stale" as const,
          notice: cvBuilderMessages.aiAssistant.sourceChanged,
        };
      }
      return suggestion;
    });
  const [selectedTemplate, setSelectedTemplate] =
    useState<CvTemplateId>("modern-clean");
  const selectedTemplateRef = useRef<CvTemplateId>(selectedTemplate);
  const [savedFingerprint, setSavedFingerprint] = useState(() =>
    getCvDraftFingerprint(document, selectedTemplate),
  );
  const savedFingerprintRef = useRef(savedFingerprint);
  const isDirty = savedFingerprint !== getCvDraftFingerprint(document, selectedTemplate);
  const [developmentProfileScenario, setDevelopmentProfileScenario] =
    useState<DevelopmentProfileScenario | null>(
      process.env.NODE_ENV === "development" ? null : "off",
    );
  const [profileAutoFillEligible, setProfileAutoFillEligible] = useState(true);
  const [profileInitializationEpoch, setProfileInitializationEpoch] = useState(0);
  const profileAutoFillSessionRef = useRef(new CvProfileAutoFillSession());
  const [hasPersistedRecord, setHasPersistedRecord] = useState(Boolean(recordId));
  const [storageActionError, setStorageActionError] = useState<string | null>(null);
  const [recordLoadStatus, setRecordLoadStatus] = useState<RecordLoadStatus>(
    recordId ? "checking" : "ready",
  );
  const [recordLoadError, setRecordLoadError] = useState<string | null>(null);
  const [loadRetryVersion, setLoadRetryVersion] = useState(0);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [revisionConflict, setRevisionConflict] = useState(false);
  const [templateCatalog, setTemplateCatalog] =
    useState<Partial<Record<CvTemplateId, CvTemplateCatalogItem>> | undefined>(undefined);
  const saveStatusRef = useRef<SaveStatus>("idle");
  const persistedRecordRef = useRef(Boolean(recordId));
  const activeRecordIdRef = useRef<string | null>(recordId ?? null);
  const createdAtRef = useRef<string | null>(null);
  // Lưu nguyên chuỗi updatedAt có microsecond từ server để gửi expectedUpdatedAt chính xác.
  const updatedAtRef = useRef<string | null>(null);
  const lastOwnerBoundaryRef = useRef<string | null>(null);
  const mountedRef = useRef(true);
  const loadVersionRef = useRef(0);
  const saveVersionRef = useRef(0);
  const [recordName, setRecordName] = useState<string>(cvBuilderMessages.persistence.newTitle);
  const [activePanel, setActivePanel] = useState<WorkspacePanel>("editor");
  const [workspaceView, setWorkspaceView] = useState<WorkspaceView>("editor");
  const [touchedFields, setTouchedFields] = useState<string[]>([]);
  const [editorRatio, setEditorRatio] = useState(43);
  const workspaceGridRef = useRef<HTMLDivElement>(null);
  const activeEditorRatioRef = useRef(43);
  const fieldErrors = validateCvDocument(document);
  const persistenceCopy = cvBuilderMessages.persistence;
  const profileScopePrefix = `${persistenceMode}:${auth.user?.id ?? "guest"}:epoch-${auth.accountEpoch}`;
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
  // Đã đăng nhập bắt buộc dùng AchievementHttpRepository cho Picker; Development chỉ dùng khi opt-in.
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

  const effectiveRecordLoadStatus: RecordLoadStatus = !recordId
    ? "ready"
    : persistenceMode === "checking"
      ? "checking"
      : persistenceMode === "auth-required"
        ? "auth-required"
        : persistenceMode === "auth-expired"
          ? "auth-expired"
          : persistenceMode === "unavailable"
            ? "unavailable"
            : recordLoadStatus === "checking"
              ? "loading"
              : recordLoadStatus;
  const statusText =
    effectiveRecordLoadStatus === "checking" || effectiveRecordLoadStatus === "loading"
      ? persistenceCopy.loading
      : effectiveRecordLoadStatus === "auth-required"
        ? persistenceCopy.authRequiredLabel
        : effectiveRecordLoadStatus === "auth-expired"
          ? persistenceCopy.authExpiredLabel
          : effectiveRecordLoadStatus === "unavailable"
            ? persistenceCopy.unavailableLabel
            : effectiveRecordLoadStatus === "error" || effectiveRecordLoadStatus === "not-found"
              ? persistenceCopy.notReady
              : revisionConflict
                ? persistenceCopy.conflictLabel
                : saveStatus === "saving"
                  ? persistenceCopy.savingLabel
                  : saveStatus === "failed"
                    ? persistenceCopy.saveFailed
                    : isDirty
                      ? persistenceCopy.unsavedLabel
                      : saveStatus === "saved"
                        ? persistenceMode === "backend"
                          ? persistenceCopy.savedAccount
                          : persistenceCopy.saved
                        : recordId
                          ? persistenceMode === "backend"
                            ? persistenceCopy.savedAccount
                            : persistenceCopy.saved
                          : persistenceCopy.newDraftLabel;
  const persistenceLabel =
    persistenceMode === "checking"
      ? persistenceCopy.authCheckingLabel
      : persistenceMode === "backend"
        ? persistenceCopy.accountLabel
        : persistenceMode === "auth-expired"
          ? persistenceCopy.authExpiredLabel
          : persistenceMode === "auth-required"
            ? persistenceCopy.authRequiredLabel
            : persistenceMode === "development-local"
              ? persistenceCopy.storageLabel
              : process.env.NODE_ENV === "development"
                ? cvBuilderMessages.header.sessionOnly
                : persistenceCopy.unavailableLabel;

  // Đồng bộ ref trước setState để thao tác apply luôn xác thực trên document mới nhất.
  function updateDocument(nextDocument: CvDocument) {
    documentRef.current = nextDocument;
    setDocument(nextDocument);
  }

  // Ghi nhận chỉnh sửa cá nhân trước khi cập nhật CV để response chậm không điền lại ô đã xóa.
  function updateDocumentFromEditor(nextDocument: CvDocument) {
    profileAutoFillSessionRef.current.markUserChanges(
      documentRef.current,
      nextDocument,
    );
    updateDocument(nextDocument);
  }

  // Đổi template đồng thời cập nhật ref để snapshot Save luôn khớp với lựa chọn mới nhất.
  function updateSelectedTemplate(nextTemplate: CvTemplateId) {
    selectedTemplateRef.current = nextTemplate;
    setSelectedTemplate(nextTemplate);
  }

  // Cập nhật mốc đã lưu bằng snapshot thành công, không dùng document đang tiếp tục thay đổi.
  const updateSavedBaseline = useCallback((fingerprint: string) => {
    savedFingerprintRef.current = fingerprint;
    setSavedFingerprint(fingerprint);
  }, []);

  // Xóa sạch trạng thái CV khi đăng xuất hoặc đổi sang tài khoản khác để tránh rò rỉ dữ liệu giữa các user.
  const resetWorkspaceForAccountBoundary = useCallback(() => {
    const emptyDocument = createEmptyCv();
    const emptyTemplate: CvTemplateId = "modern-clean";
    const emptyFingerprint = getCvDraftFingerprint(emptyDocument, emptyTemplate);
    documentRef.current = emptyDocument;
    selectedTemplateRef.current = emptyTemplate;
    activeRecordIdRef.current = recordId ?? null;
    persistedRecordRef.current = Boolean(recordId);
    createdAtRef.current = null;
    updatedAtRef.current = null;
    loadVersionRef.current += 1;
    saveVersionRef.current += 1;
    saveStatusRef.current = "idle";
    profileAutoFillSessionRef.current = new CvProfileAutoFillSession();
    setDocument(emptyDocument);
    setSelectedTemplate(emptyTemplate);
    setStartingPoint("empty");
    setInlineSuggestions([]);
    setRecordName(cvBuilderMessages.persistence.newTitle);
    setHasPersistedRecord(Boolean(recordId));
    setRevisionConflict(false);
    setSaveError(null);
    setSaveStatus("idle");
    setTouchedFields([]);
    updateSavedBaseline(emptyFingerprint);
    if (recordId) {
      setRecordLoadStatus("loading");
      setRecordLoadError(null);
      setLoadRetryVersion((current) => current + 1);
    } else {
      setRecordLoadStatus("ready");
      setRecordLoadError(null);
    }
  }, [recordId, updateSavedBaseline]);

  // Cung cấp document mới nhất cho controller ngay cả trước khi React hoàn tất render kế tiếp.
  function getCurrentDocument(): CvDocument {
    return documentRef.current;
  }

  // Áp dụng nội dung đã duyệt đúng section và từ chối kết quả stale hoặc văn bản rỗng.
  function applyAssistantSuggestion(
    mode: CvAiMode,
    target: CvAiTargetRef,
    expectedFingerprint: string,
    editedText: string,
  ): CvAiApplyResult {
    const result = applyCvAiSuggestion(
      documentRef.current,
      mode,
      target,
      expectedFingerprint,
      editedText,
    );
    if (result.status === "applied") {
      documentRef.current = result.document;
      setDocument(result.document);
    }
    return result;
  }

  // Cập nhật ref phạm vi SeekerBot hiện hành để chặn pending suggestion đến muộn từ scope cũ.
  useEffect(() => {
    assistantScopeKeyRef.current = assistantScopeKey;
  }, [assistantScopeKey]);

  // Giữ nhiều phản hồi riêng theo ID để một prompt mới không ghi đè review đang chờ; bỏ qua nếu scope đã đổi.
  function addInlineSuggestion(suggestion: CvAiInlineSuggestion): void {
    if (suggestion.scopeKey !== assistantScopeKeyRef.current) {
      return;
    }
    setInlineSuggestions((current) => appendCvAiInlineSuggestion(current, suggestion));
  }

  // Lưu phần người dùng sửa trong bản đề xuất, không thay đổi CvDocument hoặc Dirty State.
  function editInlineSuggestion(id: string, editedText: string): void {
    setInlineSuggestions((current) =>
      updateCvAiInlineSuggestion(current, id, { editedText }),
    );
  }

  // Chỉ chép đề xuất vào CV sau khi fingerprint nguồn hiện tại vẫn khớp với lúc gửi.
  function acceptInlineSuggestion(id: string): void {
    const suggestion = currentInlineSuggestions.find(
      (item) => item.id === id && item.status === "pending",
    );
    if (!suggestion) {
      return;
    }

    const result = applyAssistantSuggestion(
      suggestion.mode,
      suggestion.target.ref,
      suggestion.target.fingerprint,
      suggestion.editedText,
    );
    if (result.status === "applied") {
      const appliedTarget = getCvAiTargetSnapshot(
        result.document,
        suggestion.mode,
        suggestion.target.ref,
      );
      setInlineSuggestions((current) =>
        updateCvAiInlineSuggestion(current, id, {
          status: "applied",
          undoFingerprint: appliedTarget?.fingerprint,
          notice: cvBuilderMessages.aiAssistant.applied,
        }),
      );
      return;
    }

    const notice =
      result.status === "empty-suggestion"
        ? cvBuilderMessages.aiAssistant.emptySuggestion
        : result.reason === "target-deleted"
          ? cvBuilderMessages.aiAssistant.targetDeleted
          : cvBuilderMessages.aiAssistant.sourceChanged;
    setInlineSuggestions((current) =>
      updateCvAiInlineSuggestion(current, id, {
        status: result.status === "stale" ? "stale" : "pending",
        notice,
      }),
    );
  }

  // Bỏ qua chỉ cập nhật trạng thái review; bản CV và mốc đã lưu không bị đụng tới.
  function dismissInlineSuggestion(id: string): void {
    setInlineSuggestions((current) =>
      updateCvAiInlineSuggestion(current, id, {
        status: "dismissed",
        notice: cvBuilderMessages.aiAssistant.dismissed,
      }),
    );
  }

  // Hoàn tác chỉ khi field vẫn mang đúng nội dung vừa được SeekerBot chấp nhận.
  function undoInlineSuggestion(id: string): void {
    const suggestion = currentInlineSuggestions.find(
      (item) => item.id === id && item.status === "applied" && item.undoFingerprint,
    );
    if (!suggestion?.undoFingerprint) {
      return;
    }

    const result = applyAssistantSuggestion(
      suggestion.mode,
      suggestion.target.ref,
      suggestion.undoFingerprint,
      suggestion.target.sourceText,
    );
    if (result.status === "applied") {
      setInlineSuggestions((current) =>
        updateCvAiInlineSuggestion(current, id, {
          status: "undone",
          undoFingerprint: undefined,
          notice: cvBuilderMessages.aiAssistant.undone,
        }),
      );
      return;
    }

    setInlineSuggestions((current) =>
      updateCvAiInlineSuggestion(current, id, {
        undoFingerprint: undefined,
        notice: cvBuilderMessages.aiAssistant.undoStale,
      }),
    );
  }

  // Cuộn tới field cụ thể từ hội thoại mà không tự áp dụng đề xuất.
  function viewInlineSuggestion(id: string): void {
    window.document.getElementById(`ai-review-${id}`)?.scrollIntoView({
      block: "center",
      behavior: "smooth",
    });
  }

  // Khôi phục opt-in từng adapter độc lập; production luôn để storage Development ở trạng thái tắt.
  useEffect(() => {
    if (process.env.NODE_ENV !== "development") {
      return;
    }
    // Đọc sessionStorage sau render đầu để tránh cập nhật state đồng bộ trong effect.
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

  // Vô hiệu hóa phản hồi bất đồng bộ sau khi Editor rời màn hình để không cập nhật CV khác.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      loadVersionRef.current += 1;
      saveVersionRef.current += 1;
    };
  }, []);

  // Bảo vệ dữ liệu khi đăng xuất, đổi tài khoản hoặc chuyển từ chế độ cục bộ sang tài khoản thật;
  // khi chỉ hết hạn phiên vẫn giữ bản nháp để người dùng đăng nhập lại đúng tài khoản không mất chữ.
  useEffect(() => {
    if (persistenceMode === "checking" || persistenceMode === "auth-expired") {
      return;
    }

    const nextOwnerBoundary =
      persistenceMode === "backend" && auth.user
        ? `backend:${auth.user.id}`
        : persistenceMode === "development-local"
          ? "development-local"
          : null;

    if (nextOwnerBoundary === null) {
      if (lastOwnerBoundaryRef.current !== null) {
        loadVersionRef.current += 1;
        saveVersionRef.current += 1;
        const timer = window.setTimeout(() => {
          if (mountedRef.current) {
            lastOwnerBoundaryRef.current = null;
            resetWorkspaceForAccountBoundary();
          }
        }, 0);
        return () => window.clearTimeout(timer);
      }
      return;
    }

    if (lastOwnerBoundaryRef.current === null) {
      const timer = window.setTimeout(() => {
        if (mountedRef.current) {
          lastOwnerBoundaryRef.current = nextOwnerBoundary;
        }
      }, 0);
      return () => window.clearTimeout(timer);
    }

    if (lastOwnerBoundaryRef.current !== nextOwnerBoundary) {
      loadVersionRef.current += 1;
      saveVersionRef.current += 1;
      const timer = window.setTimeout(() => {
        if (mountedRef.current) {
          lastOwnerBoundaryRef.current = nextOwnerBoundary;
          resetWorkspaceForAccountBoundary();
        }
      }, 0);
      return () => window.clearTimeout(timer);
    }
  }, [auth.accountEpoch, auth.user, persistenceMode, resetWorkspaceForAccountBoundary]);

  // Tải danh mục template từ Backend khi đã đăng nhập để khóa chọn mới các mẫu inactive nếu có.
  useEffect(() => {
    let isCurrent = true;
    if (persistenceMode !== "backend" || !activeCvRepository?.listTemplates) {
      const clearTimer = window.setTimeout(() => {
        if (isCurrent && mountedRef.current) {
          setTemplateCatalog(undefined);
        }
      }, 0);
      return () => {
        isCurrent = false;
        window.clearTimeout(clearTimer);
      };
    }

    activeCvRepository
      .listTemplates(false)
      .then((items) => {
        if (!isCurrent || !mountedRef.current) {
          return;
        }
        const nextCatalog: Partial<Record<CvTemplateId, CvTemplateCatalogItem>> = {};
        for (const item of items) {
          if (isCvTemplateId(item.code)) {
            nextCatalog[item.code] = item;
          }
        }
        setTemplateCatalog(nextCatalog);
      })
      .catch(() => {
        if (isCurrent && mountedRef.current) {
          setTemplateCatalog(undefined);
        }
      });

    return () => {
      isCurrent = false;
    };
  }, [activeCvRepository, persistenceMode]);

  // Tải đúng ID theo repository hiện hành; response cũ hoặc lệch phiên không được phép ghi đè bản đang mở.
  useEffect(() => {
    if (!recordId || !activeCvRepository) {
      return;
    }

    const sessionContext = getAuthSessionContext();
    const requestVersion = ++loadVersionRef.current;
    let isCurrent = true;
    activeCvRepository
      .get(recordId)
      .then((record) => {
        const liveContext = getAuthSessionContext();
        if (
          !isCurrent ||
          liveContext.accountEpoch !== sessionContext.accountEpoch ||
          liveContext.userId !== sessionContext.userId ||
          !isCvAsyncResultCurrent({
            requestedId: recordId,
            responseId: record.id,
            activeId: activeRecordIdRef.current,
            requestVersion,
            currentVersion: loadVersionRef.current,
            isMounted: mountedRef.current,
          })
        ) {
          return;
        }
        const restoredDocument = cloneCvDocument(record.document);
        const fingerprint = getCvDraftFingerprint(restoredDocument, record.selectedTemplate);
        documentRef.current = restoredDocument;
        selectedTemplateRef.current = record.selectedTemplate;
        setDocument(restoredDocument);
        setSelectedTemplate(record.selectedTemplate);
        setStartingPoint("empty");
        setRecordName(record.name);
        activeRecordIdRef.current = record.id;
        persistedRecordRef.current = true;
        setHasPersistedRecord(true);
        createdAtRef.current = record.createdAt;
        // Giữ nguyên chuỗi updatedAt có microsecond từ server để tránh 409 giả khi lưu lại.
        updatedAtRef.current = record.updatedAt;
        setRevisionConflict(false);
        setSaveError(null);
        updateSavedBaseline(fingerprint);
        setRecordLoadStatus("ready");
        setSaveStatus("saved");
        saveStatusRef.current = "saved";
      })
      .catch((error: unknown) => {
        const liveContext = getAuthSessionContext();
        if (
          !isCurrent ||
          !mountedRef.current ||
          requestVersion !== loadVersionRef.current ||
          liveContext.accountEpoch !== sessionContext.accountEpoch ||
          liveContext.userId !== sessionContext.userId
        ) {
          return;
        }
        const code = getCvRepositoryErrorMessage(error);
        setRecordLoadStatus(
          code === "not-found"
            ? "not-found"
            : code === "unauthenticated"
              ? "auth-expired"
              : code === "unavailable"
                ? "unavailable"
                : "error",
        );
        setRecordLoadError(cvBuilderMessages.dashboard.openErrors[code]);
      });
    return () => {
      isCurrent = false;
      loadVersionRef.current += 1;
    };
  }, [activeCvRepository, getAuthSessionContext, loadRetryVersion, recordId, updateSavedBaseline]);

  // Đọc Profile đúng một lần: ưu tiên GET /api/v1/me/profile khi đã đăng nhập, không fallback sang fixture.
  useEffect(() => {
    if (!profileAutoFillEligible) {
      return;
    }
    if (persistenceMode === "checking") {
      return;
    }
    if (persistenceMode !== "backend" && developmentProfileScenario === null) {
      return;
    }
    if (recordId && effectiveRecordLoadStatus !== "ready") {
      return;
    }
    if (!recordId && startingPoint !== "empty") {
      return;
    }

    const sessionContext = getAuthSessionContext();
    const targetKey = recordId
      ? `${profileScopePrefix}:record:${recordId}`
      : `${profileScopePrefix}:new:${profileInitializationEpoch}`;
    // Giữ đúng session của effect để callback và cleanup cùng vô hiệu hóa một request.
    const profileAutoFillSession = profileAutoFillSessionRef.current;
    const request = profileAutoFillSession.begin(targetKey);
    const controller = new AbortController();
    // Khi đã đăng nhập dùng adapter API thật; không tự chuyển về fixture khi Backend lỗi.
    const adapter =
      persistenceMode === "backend"
        ? createCvProfileHttpAdapter({
            getAccessToken: getAuthAccessToken,
            onUnauthorized: notifyAuthSessionExpired,
            getSessionContext: getAuthSessionContext,
            expectedAccountEpoch: sessionContext.accountEpoch,
            expectedUserId: sessionContext.userId,
          })
        : process.env.NODE_ENV === "development"
          ? createCvProfileAdapter(
              "development",
              developmentProfileScenario ?? "off",
              () => import("@/features/cv-builder/data/development-profile"),
            )
          : createCvProfileAdapter("production", developmentProfileScenario ?? "off");

    // Chỉ response của request, CV, phiên tài khoản và component còn hiện hành mới được áp dụng.
    function isCurrentRequest(): boolean {
      const liveContext = getAuthSessionContext();
      return (
        !controller.signal.aborted &&
        mountedRef.current &&
        liveContext.accountEpoch === sessionContext.accountEpoch &&
        liveContext.userId === sessionContext.userId &&
        profileAutoFillSession.isCurrent(request)
      );
    }

    adapter
      .load(controller.signal)
      .then((result) => {
        if (!isCurrentRequest() || result.status !== "ready") {
          return;
        }

        const profile = parseCvProfileData(result.profile);
        if (!profile) {
          return;
        }

        const autoFillResult = profileAutoFillSession.apply(
          request,
          documentRef.current,
          profile,
        );
        if (!autoFillResult || autoFillResult.filledFields.length === 0) {
          return;
        }

        updateDocument(autoFillResult.document);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted || isCvProfileAbortError(error)) {
          return;
        }
        // Lỗi nguồn Profile không khóa Editor; người dùng tiếp tục nhập tay mà CV vẫn nguyên vẹn.
      });

    return () => {
      controller.abort();
      profileAutoFillSession.invalidate(request);
    };
  }, [
    developmentProfileScenario,
    effectiveRecordLoadStatus,
    getAuthAccessToken,
    getAuthSessionContext,
    notifyAuthSessionExpired,
    persistenceMode,
    profileAutoFillEligible,
    profileInitializationEpoch,
    profileScopePrefix,
    recordId,
    startingPoint,
  ]);

  // Gắn listener khi bản nháp đổi và gỡ listener khi trạng thái đổi hoặc component unmount.
  useEffect(
    () => registerBeforeUnloadWarning(window, isDirty),
    [isDirty],
  );

  // Bật hoặc tắt cờ Development theo thao tác rõ ràng của người dùng trong tab hiện tại.
  function toggleDevelopmentStorage() {
    if (process.env.NODE_ENV !== "development") {
      return;
    }
    try {
      const nextEnabled = !developmentStorageEnabled;
      if (!nextEnabled && saveStatusRef.current === "saving") {
        window.alert(cvBuilderMessages.persistence.savingNavigationWarning);
        return;
      }
      if (
        !nextEnabled &&
        isDirty &&
        !window.confirm(cvBuilderMessages.persistence.disableStorageWarning)
      ) {
        return;
      }
      if (!writeDevelopmentCvOptIn(window.sessionStorage, nextEnabled)) {
        setStorageActionError(cvBuilderMessages.persistence.enableFailed);
        return;
      }
      setStorageActionError(null);
      if (recordId) {
        setRecordLoadStatus(nextEnabled ? "loading" : "unavailable");
        setRecordLoadError(null);
      }
      setSaveError(null);
      if (saveStatusRef.current === "failed") {
        saveStatusRef.current = "idle";
        setSaveStatus("idle");
      }
      setDevelopmentStorageEnabled(nextEnabled);
    } catch {
      setStorageActionError(cvBuilderMessages.persistence.enableFailed);
    }
  }

  // Lưu snapshot bất biến; ở chế độ tài khoản gửi Backend API thật và không fallback localStorage.
  async function saveCv() {
    if (saveStatusRef.current === "saving") {
      return;
    }
    if (!activeCvRepository || effectiveRecordLoadStatus !== "ready") {
      setSaveError(
        persistenceMode === "auth-expired"
          ? persistenceCopy.saveAuthExpired
          : persistenceCopy.saveUnavailable,
      );
      setSaveStatus("failed");
      saveStatusRef.current = "failed";
      return;
    }

    const saveSnapshot = createCvDraftSnapshot(documentRef.current, selectedTemplateRef.current);
    const documentSnapshot = saveSnapshot.document;
    const templateSnapshot = saveSnapshot.selectedTemplate;
    const fingerprintSnapshot = saveSnapshot.fingerprint;
    const now = new Date().toISOString();
    const wasPersisted = persistedRecordRef.current;
    const targetId =
      activeRecordIdRef.current ??
      (persistenceMode === "backend" ? "pending-server-id" : createCvRecordId());
    if (persistenceMode === "development-local") {
      activeRecordIdRef.current = targetId;
    }
    const recordSnapshot: CvRecord = {
      id: targetId,
      name: getCvRecordName(documentSnapshot),
      schemaVersion: 1,
      document: documentSnapshot,
      selectedTemplate: templateSnapshot,
      createdAt: createdAtRef.current ?? now,
      updatedAt: updatedAtRef.current ?? now,
    };
    const sessionContext = auth.getSessionContext();
    const repository = activeCvRepository;
    const requestVersion = ++saveVersionRef.current;
    saveStatusRef.current = "saving";
    setSaveStatus("saving");
    setSaveError(null);

    try {
      let savedRecord: CvRecord;
      if (wasPersisted) {
        savedRecord = await repository.save(recordSnapshot, {
          expectedUpdatedAt: updatedAtRef.current ?? undefined,
        });
      } else {
        savedRecord = await repository.create(recordSnapshot);
      }

      const liveContext = auth.getSessionContext();
      if (
        !mountedRef.current ||
        requestVersion !== saveVersionRef.current ||
        liveContext.accountEpoch !== sessionContext.accountEpoch ||
        liveContext.userId !== sessionContext.userId
      ) {
        return;
      }
      if (
        wasPersisted &&
        !isCvAsyncResultCurrent({
          requestedId: targetId,
          responseId: savedRecord.id,
          activeId: activeRecordIdRef.current,
          requestVersion,
          currentVersion: saveVersionRef.current,
          isMounted: mountedRef.current,
        })
      ) {
        return;
      }
      activeRecordIdRef.current = savedRecord.id;
      persistedRecordRef.current = true;
      setHasPersistedRecord(true);
      createdAtRef.current = savedRecord.createdAt;
      updatedAtRef.current = savedRecord.updatedAt;
      setRecordName(savedRecord.name);
      setRevisionConflict(false);
      updateSavedBaseline(fingerprintSnapshot);
      saveStatusRef.current = "saved";
      setSaveStatus("saved");

      // Chỉ chuyển URL sang /cv-builder/:id sau khi server cấp UUID và không còn ghi đè bản mới hơn.
      const liveFingerprint = getCvDraftFingerprint(documentRef.current, selectedTemplateRef.current);
      if (!recordId && liveFingerprint === fingerprintSnapshot) {
        router.replace(`/cv-builder/${encodeURIComponent(savedRecord.id)}`);
      }
    } catch (error: unknown) {
      const liveContext = auth.getSessionContext();
      if (
        !mountedRef.current ||
        requestVersion !== saveVersionRef.current ||
        liveContext.accountEpoch !== sessionContext.accountEpoch ||
        liveContext.userId !== sessionContext.userId
      ) {
        return;
      }
      const code = getCvRepositoryErrorMessage(error);
      if (code === "conflict") {
        // Giữ nguyên nội dung đang sửa và cho người dùng chọn tải lại bản mới, tuyệt đối không ghi đè âm thầm.
        setRevisionConflict(true);
        setSaveError(null);
      } else if (code === "unauthenticated") {
        setRevisionConflict(false);
        setSaveError(persistenceCopy.saveAuthExpired);
      } else {
        setRevisionConflict(false);
        setSaveError(cvBuilderMessages.dashboard.loadErrors[code]);
      }
      saveStatusRef.current = "failed";
      setSaveStatus("failed");
    }
  }

  // Tải lại bản mới nhất từ server sau khi người dùng xác nhận bỏ các thay đổi đang xung đột.
  function reloadLatestRevisionAfterConflict() {
    if (!activeRecordIdRef.current) {
      return;
    }
    if (isDirty && !window.confirm(persistenceCopy.reloadLatestConfirmation)) {
      return;
    }
    setRevisionConflict(false);
    setSaveError(null);
    retryOpeningRecord();
  }

  // Bảo vệ đăng xuất khi đang lưu hoặc đang có thay đổi chưa lưu trong workspace.
  async function handleSignOut() {
    if (saveStatusRef.current === "saving") {
      window.alert(cvBuilderMessages.persistence.savingNavigationWarning);
      return;
    }
    const userConfirmedDiscard =
      !isDirty || window.confirm(cvBuilderMessages.persistence.leaveWarning);
    if (!canLeaveCvDraft(isDirty, userConfirmedDiscard)) {
      return;
    }
    resetWorkspaceForAccountBoundary();
    await auth.signOut();
  }

  // Bảo vệ liên kết nội bộ Dashboard và không rời khi snapshot save vẫn đang được ghi.
  function handleDashboardNavigationAttempt(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }
    if (saveStatusRef.current === "saving") {
      event.preventDefault();
      window.alert(cvBuilderMessages.persistence.savingNavigationWarning);
      return;
    }
    const userConfirmedDiscard = !isDirty || window.confirm(cvBuilderMessages.persistence.leaveWarning);
    if (!canLeaveCvDraft(isDirty, userConfirmedDiscard)) {
      event.preventDefault();
    }
  }

  // Retry chỉ nạp lại cùng ID; không thay bản đang mở bằng một CV trống.
  function retryOpeningRecord() {
    setRecordLoadStatus("loading");
    setRecordLoadError(null);
    setLoadRetryVersion((current) => current + 1);
  }

  // Chỉ đánh dấu trường lỗi sau khi người dùng rời trường nhập đó.
  function markFieldTouched(fieldName: string) {
    setTouchedFields((current) =>
      current.includes(fieldName) ? current : [...current, fieldName],
    );
  }

  // Đổi nguồn bắt đầu sau khi xác nhận nếu bản nháp hiện tại có nội dung hoặc mục đã thêm.
  function selectStartingPoint(nextStartingPoint: CvStartingPoint) {
    const replacement = resolveCvStartingPointReplacement(
      document,
      startingPoint,
      nextStartingPoint,
      () => window.confirm(cvBuilderMessages.startingPoint.replacementWarning),
    );

    if (!replacement) {
      return;
    }

    // Thay nguồn CV là quyết định mới của người dùng; hủy response chờ để không trộn fixture vào CV ví dụ.
    const nextProfileEpoch = profileInitializationEpoch + 1;
    const profileTargetKey = recordId
      ? `${profileScopePrefix}:record:${recordId}`
      : `${profileScopePrefix}:new:${nextProfileEpoch}`;
    profileAutoFillSessionRef.current.reset(profileTargetKey);
    setProfileAutoFillEligible(false);
    setProfileInitializationEpoch(nextProfileEpoch);
    updateDocument(replacement.document);
    setStartingPoint(replacement.startingPoint);
    setTouchedFields([]);
  }

  // Giữ tỷ lệ hai panel trong khoảng sử dụng được để Preview luôn còn đủ chiều rộng.
  function clampEditorRatio(ratio: number): number {
    return Math.min(EDITOR_RATIO_MAX, Math.max(EDITOR_RATIO_MIN, ratio));
  }

  // Cập nhật CSS trực tiếp khi kéo để không render lại toàn bộ form theo từng pixel di chuyển.
  function updateEditorRatioFromPointer(clientX: number) {
    const grid = workspaceGridRef.current;
    if (!grid) {
      return;
    }

    const bounds = grid.getBoundingClientRect();
    const availableWidth = bounds.width - SPLITTER_WIDTH;
    if (availableWidth <= 0) {
      return;
    }

    const ratio = clampEditorRatio(
      ((clientX - bounds.left - SPLITTER_WIDTH / 2) / availableWidth) * 100,
    );
    activeEditorRatioRef.current = ratio;
    grid.style.setProperty("--editor-ratio", `${ratio}fr`);
    grid.style.setProperty("--preview-ratio", `${100 - ratio}fr`);
  }

  // Bắt con trỏ trên divider để người dùng kéo panel mà không làm đổi dữ liệu CV.
  function handleDividerPointerDown(event: PointerEvent<HTMLDivElement>) {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  // Theo dõi con trỏ chỉ khi divider đang giữ pointer capture.
  function handleDividerPointerMove(event: PointerEvent<HTMLDivElement>) {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      updateEditorRatioFromPointer(event.clientX);
    }
  }

  // Lưu tỷ lệ sau khi kéo xong; render một lần để đồng bộ CSS với state React.
  function handleDividerPointerUp(event: PointerEvent<HTMLDivElement>) {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }

    const nextRatio = activeEditorRatioRef.current;
    setEditorRatio(nextRatio);
  }

  // Cho phép bàn phím điều chỉnh divider và giữ giá trị trong giới hạn của hai panel.
  function handleDividerKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const direction =
      event.key === "ArrowLeft" ? -2 : event.key === "ArrowRight" ? 2 : 0;
    if (direction === 0) {
      return;
    }

    event.preventDefault();
    setEditorRatio((current) => {
      const nextRatio = clampEditorRatio(current + direction);
      activeEditorRatioRef.current = nextRatio;
      return nextRatio;
    });
  }

  // Chuyển chế độ trong cùng component để giữ nguyên document, mẫu và trạng thái dirty.
  function openPrintPreview() {
    setWorkspaceView("print-preview");
  }

  // Quay về đúng workspace đang có, không khởi tạo lại CV hoặc đánh dấu đã lưu.
  function returnToEditor() {
    setWorkspaceView("editor");
  }

  return (
    <main
      className={styles.workspace}
      data-active-panel={activePanel}
      data-view-mode={workspaceView}
      id="main-content"
    >
      <CvBuilderSidebar
        showSections={workspaceView === "editor"}
        onDashboardNavigationAttempt={handleDashboardNavigationAttempt}
      />
      <div className={styles.workspaceContent}>
        {/* Nhóm định danh và thao tác tách rõ ràng nhưng vẫn giữ header gọn cho workspace. */}
        <header className={styles.applicationHeader}>
          <div className={styles.workspaceHeaderIdentity}>
            <Link
              className={styles.workspaceDashboardLink}
              href="/cv-builder"
              onClick={handleDashboardNavigationAttempt}
            >
              <span aria-hidden="true">←</span>
              {persistenceCopy.dashboardLink}
            </Link>
            <h1 className={styles.workspaceName}>
              {workspaceView === "editor"
                ? hasPersistedRecord
                  ? recordName
                  : persistenceCopy.newTitle
                : cvBuilderMessages.page.printTitle}
            </h1>
          </div>
          <div className={styles.workspaceHeaderActions}>
            <div className={styles.workspaceStatus}>
              <p className={styles.draftStatus} aria-live="polite">
                <span className={styles.statusDot} aria-hidden="true" />
                {statusText}
              </p>
              <span className={styles.sessionOnly}>{persistenceLabel}</span>
            </div>
            {process.env.NODE_ENV === "development" &&
            persistenceMode !== "backend" &&
            !developmentStorageEnabled ? (
              <button className={styles.workspaceHeaderButton} type="button" onClick={toggleDevelopmentStorage}>
                {persistenceCopy.enableStorage}
              </button>
            ) : null}
            <button
              className={`${styles.workspaceHeaderButton} ${styles.workspaceSaveButton}`}
              type="button"
              onClick={saveCv}
              disabled={!activeCvRepository || effectiveRecordLoadStatus !== "ready" || saveStatus === "saving"}
            >
              {saveStatus === "saving" ? persistenceCopy.saving : persistenceCopy.save}
            </button>
            <div className={styles.accountBar}>
              {auth.status === "authenticated" && auth.user ? (
                <>
                  <span className={styles.accountIdentity} title={auth.user.email ?? auth.user.id}>
                    {auth.user.email ?? auth.user.id}
                  </span>
                  <button
                    className={styles.accountActionButton}
                    type="button"
                    onClick={() => void handleSignOut()}
                  >
                    {cvBuilderMessages.dashboard.signOut}
                  </button>
                </>
              ) : auth.authConfigured ? (
                <Link
                  className={styles.accountActionLink}
                  href={`/login?next=${encodeURIComponent(recordId ? `/cv-builder/${recordId}` : "/cv-builder/new")}`}
                >
                  {cvBuilderMessages.dashboard.signIn}
                </Link>
              ) : null}
            </div>
            <details className={styles.draftInfo}>
              <summary aria-label={cvBuilderMessages.page.draftNotice} title={cvBuilderMessages.page.draftNotice}>
                <span aria-hidden="true">i</span>
              </summary>
              <p role="note">{cvBuilderMessages.page.draftNotice}</p>
            </details>
          </div>
        </header>

        {revisionConflict ? (
          <div className={styles.workspaceConflictBanner} role="alert">
            <div className={styles.workspaceConflictCopy}>
              <strong>{persistenceCopy.conflictTitle}</strong>
              <p>{persistenceCopy.conflictDescription}</p>
            </div>
            <div className={styles.workspaceConflictActions}>
              {activeRecordIdRef.current ? (
                <button
                  className={styles.workspaceConflictReloadButton}
                  type="button"
                  onClick={reloadLatestRevisionAfterConflict}
                >
                  {persistenceCopy.reloadLatest}
                </button>
              ) : null}
              <button
                className={styles.workspaceConflictDismissButton}
                type="button"
                onClick={() => setRevisionConflict(false)}
              >
                {persistenceCopy.dismissNotice}
              </button>
            </div>
          </div>
        ) : null}

        {persistenceMode === "auth-expired" && auth.authConfigured ? (
          <div className={styles.workspaceConflictBanner} role="alert">
            <div className={styles.workspaceConflictCopy}>
              <strong>{persistenceCopy.authExpiredLabel}</strong>
              <p>{persistenceCopy.saveAuthExpired}</p>
            </div>
            <div className={styles.workspaceConflictActions}>
              <Link
                className={styles.workspaceConflictReloadButton}
                href={`/login?next=${encodeURIComponent(recordId ? `/cv-builder/${recordId}` : "/cv-builder/new")}`}
              >
                {cvBuilderMessages.dashboard.signIn}
              </Link>
            </div>
          </div>
        ) : null}

        {storageActionError || saveError ? (
          <p className={styles.workspaceAlert} role="alert">{storageActionError ?? saveError}</p>
        ) : null}

        {workspaceView === "editor" ? (
          <div
            className={styles.mobileSwitcher}
            role="group"
            aria-label={cvBuilderMessages.mobileSwitcher.label}
          >
            <button
              type="button"
              className={styles.mobileSwitcherButton}
              aria-pressed={activePanel === "editor"}
              onClick={() => setActivePanel("editor")}
            >
              {cvBuilderMessages.mobileSwitcher.editor}
            </button>
            <button
              type="button"
              className={styles.mobileSwitcherButton}
              aria-pressed={activePanel === "preview"}
              onClick={() => setActivePanel("preview")}
            >
              {cvBuilderMessages.mobileSwitcher.preview}
            </button>
          </div>
        ) : null}

        <div
          className={styles.workspaceGrid}
          data-view-mode={workspaceView}
          ref={workspaceGridRef}
          style={
            {
              "--editor-ratio": `${editorRatio}fr`,
              "--preview-ratio": `${100 - editorRatio}fr`,
            } as CSSProperties
          }
        >
          {recordId && effectiveRecordLoadStatus !== "ready" ? (
            <section className={styles.workspaceLoadState} role={effectiveRecordLoadStatus === "error" || effectiveRecordLoadStatus === "not-found" ? "alert" : "status"}>
              {(effectiveRecordLoadStatus === "checking" || effectiveRecordLoadStatus === "loading") ? (
                <>
                  <span className={styles.dashboardSpinner} aria-hidden="true" />
                  <h2>{persistenceCopy.loading}</h2>
                </>
              ) : (
                <>
                  <h2>{persistenceCopy.notReady}</h2>
                  <p>
                    {effectiveRecordLoadStatus === "auth-required"
                      ? persistenceCopy.openAuthRequired
                      : effectiveRecordLoadStatus === "auth-expired"
                        ? persistenceCopy.saveAuthExpired
                        : recordLoadError ?? persistenceCopy.openUnavailable}
                  </p>
                  {effectiveRecordLoadStatus === "auth-required" ||
                  effectiveRecordLoadStatus === "auth-expired" ? (
                    auth.authConfigured ? (
                      <Link
                        className={styles.dashboardPrimaryButton}
                        href={`/login?next=${encodeURIComponent(`/cv-builder/${recordId}`)}`}
                      >
                        {cvBuilderMessages.dashboard.signIn}
                      </Link>
                    ) : null
                  ) : effectiveRecordLoadStatus !== "unavailable" ? (
                    <button className={styles.dashboardSecondaryButton} type="button" onClick={retryOpeningRecord}>
                      {persistenceCopy.retry}
                    </button>
                  ) : null}
                  {process.env.NODE_ENV === "development" &&
                  persistenceMode !== "backend" &&
                  !developmentStorageEnabled ? (
                    <button className={styles.dashboardPrimaryButton} type="button" onClick={toggleDevelopmentStorage}>
                      {persistenceCopy.enableStorage}
                    </button>
                  ) : null}
                  <button className={styles.dashboardTextButton} type="button" onClick={() => router.push("/cv-builder")}>
                    {persistenceCopy.backToDashboard}
                  </button>
                </>
              )}
            </section>
          ) : (
            <>
              {/* Giữ Editor được mount khi mở Print Preview để hội thoại và request SeekerBot không bị hủy. */}
              <section
                id="editor-panel"
                className={`${styles.panel} ${styles.editorPanel} ${styles.workspacePanel}`}
                aria-labelledby="editor-heading"
                hidden={workspaceView !== "editor"}
              >
                <div className={styles.editorToolbar}>
                  <h2 id="editor-heading" className={styles.panelTitle}>
                    {cvBuilderMessages.editor.heading}
                  </h2>
                  {/* Nêu rõ nguồn khởi tạo; CV mẫu luôn được nhận diện là dữ liệu tổng hợp. */}
                  <div className={styles.startingPointControl}>
                    <label
                      className={styles.startingPointLabel}
                      htmlFor="cv-starting-point"
                    >
                      {cvBuilderMessages.startingPoint.label}
                    </label>
                    <select
                      id="cv-starting-point"
                      className={styles.compactSelect}
                      value={startingPoint}
                      aria-label={cvBuilderMessages.startingPoint.label}
                      aria-describedby={
                        startingPoint === "example" ? "cv-starting-point-hint" : undefined
                      }
                      onChange={(event) =>
                        selectStartingPoint(event.currentTarget.value as CvStartingPoint)
                      }
                    >
                      <option value="empty">{cvBuilderMessages.startingPoint.emptyName}</option>
                      <option value="example">{cvBuilderMessages.startingPoint.exampleName}</option>
                    </select>
                    {startingPoint === "example" ? (
                      <p className={styles.startingPointHint} id="cv-starting-point-hint">
                        {cvBuilderMessages.startingPoint.exampleDetail}
                      </p>
                    ) : null}
                  </div>
                </div>
                {/* Chỉ vùng form cuộn; composer luôn nằm bên dưới trong cùng panel. */}
                <div className={styles.editorFormScroll}>
                  {/* Đổi record hoặc tài khoản sẽ reset GitHub import + Achievement Picker để không lộ dữ liệu phiên cũ. */}
                  <CvEditorForm
                    document={document}
                    selectedTemplate={selectedTemplate}
                    errors={fieldErrors}
                    touchedFields={touchedFields}
                    achievementStorageEnabled={
                      achievementPersistenceMode === "backend" ||
                      achievementPersistenceMode === "development-local"
                    }
                    achievementPersistenceMode={achievementPersistenceMode}
                    achievementRepository={activeAchievementRepository}
                    authConfigured={auth.authConfigured}
                    loginHref={`/login?next=${encodeURIComponent(recordId ? `/cv-builder/${recordId}` : "/cv-builder/new")}`}
                    scopeKey={editorScopeKey}
                    inlineSuggestions={currentInlineSuggestions}
                    onEditInlineSuggestion={editInlineSuggestion}
                    onAcceptInlineSuggestion={acceptInlineSuggestion}
                    onDismissInlineSuggestion={dismissInlineSuggestion}
                    onUndoInlineSuggestion={undoInlineSuggestion}
                    onChange={updateDocumentFromEditor}
                    onFieldBlur={markFieldTouched}
                  />
                </div>
                {/* SeekerBot là phần cuối của Editor; form cuộn riêng để composer luôn ở đáy cột trái. */}
                <CvAiAssistantPanel
                  key={assistantScopeKey}
                  document={document}
                  getDocument={getCurrentDocument}
                  scopeKey={assistantScopeKey}
                  inlineSuggestions={currentInlineSuggestions}
                  onSuggestionReady={addInlineSuggestion}
                  onViewSuggestion={viewInlineSuggestion}
                />
              </section>

              {workspaceView === "editor" ? (
                <>
                  <section
                    id="preview-panel"
                    className={`${styles.panel} ${styles.previewPanel} ${styles.workspacePanel}`}
                    aria-labelledby="preview-heading"
                  >
                    <h2 className={styles.srOnly} id="preview-heading">
                      {cvBuilderMessages.preview.heading}
                    </h2>
                    <CvPreview
                      document={document}
                      selectedTemplate={selectedTemplate}
                      templateCatalog={templateCatalog}
                      onSelectTemplate={updateSelectedTemplate}
                      onOpenPrintPreview={openPrintPreview}
                    />
                  </section>
                  {/* Divider bàn phím/chuột đổi tỷ lệ; state chỉ commit sau khi kéo hoàn tất. */}
                  <div
                    className={styles.workspaceDivider}
                    role="separator"
                    tabIndex={0}
                    aria-label={cvBuilderMessages.workspace.resizePanels}
                    aria-orientation="vertical"
                    aria-controls="editor-panel preview-panel"
                    aria-valuemin={EDITOR_RATIO_MIN}
                    aria-valuemax={EDITOR_RATIO_MAX}
                    aria-valuenow={editorRatio}
                    aria-valuetext={`${editorRatio}% ${cvBuilderMessages.workspace.editorWidth}`}
                    onPointerDown={handleDividerPointerDown}
                    onPointerMove={handleDividerPointerMove}
                    onPointerUp={handleDividerPointerUp}
                    onPointerCancel={handleDividerPointerUp}
                    onKeyDown={handleDividerKeyDown}
                  />
                </>
              ) : (
                <CvPrintPreview
                  cvDocument={document}
                  selectedTemplate={selectedTemplate}
                  validationErrors={fieldErrors}
                  onBackToEditor={returnToEditor}
                />
              )}
            </>
          )}
        </div>
      </div>
    </main>
  );
}
