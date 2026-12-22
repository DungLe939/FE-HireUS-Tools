import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { AutoResizeTextarea } from "@/features/cv-builder/components/auto-resize-textarea";
import { CvAiInlineReview } from "@/features/cv-builder/components/cv-ai-inline-review";
import type {
  CvAchievementItem,
  CvDocument,
  CvFieldErrors,
  CvPersonalInfo,
  EducationItem,
  ExperienceItem,
  LinkItem,
  ProjectItem,
  SkillItem,
  CvTemplateId,
} from "@/features/cv-builder/types/cv-document";
import { cvBuilderMessages } from "@/features/cv-builder/i18n/vi";
import {
  appendCvItem,
  createCvItemId,
  removeCvItem,
  updateCvItem,
} from "@/features/cv-builder/lib/cv-document-operations";
import {
  getAchievementRepository,
} from "@/features/cv-builder/lib/achievement-development-storage";
import {
  getAchievementRepositoryErrorCode,
  type AchievementRepository,
} from "@/features/cv-builder/lib/achievement-repository";
import type { CvPersistenceMode } from "@/features/cv-builder/lib/cv-persistence-mode";
import { createCvAchievementSnapshot } from "@/features/cv-builder/lib/cv-achievement-snapshot";
import type { AchievementRecord } from "@/features/cv-builder/types/achievement";
import {
  getCvAiTargetKey,
  getCvAiTargetSnapshot,
  type CvAiInlineSuggestion,
  type CvAiTargetRef,
} from "@/features/cv-builder/lib/cv-ai-assistant";
import { GitHubProjectImportDialog } from "@/features/cv-builder/components/github-project-import-dialog";
import {
  validateConfirmedGitHubProjectDraft,
  type GitHubProjectDraft,
} from "@/features/cv-builder/lib/github-project-draft";
import styles from "@/features/cv-builder/styles/cv-builder.module.css";

interface CvEditorFormProps {
  document: CvDocument;
  selectedTemplate: CvTemplateId;
  errors: CvFieldErrors;
  touchedFields: string[];
  onChange: (document: CvDocument) => void;
  onFieldBlur: (fieldName: string) => void;
  achievementStorageEnabled?: boolean;
  achievementPersistenceMode?: CvPersistenceMode;
  achievementRepository?: AchievementRepository | null;
  authConfigured?: boolean;
  loginHref?: string;
  scopeKey: string;
  inlineSuggestions?: CvAiInlineSuggestion[];
  onEditInlineSuggestion?: (id: string, value: string) => void;
  onAcceptInlineSuggestion?: (id: string) => void;
  onDismissInlineSuggestion?: (id: string) => void;
  onUndoInlineSuggestion?: (id: string) => void;
}

type AchievementPickerStatus =
  | "idle"
  | "checking"
  | "loading"
  | "ready"
  | "error"
  | "auth-required"
  | "auth-expired"
  | "unavailable";

interface TextFieldProps {
  id: string;
  label: string;
  value: string;
  placeholder?: string;
  type?: "text" | "email" | "url";
  required?: boolean;
  helperText?: string;
  error?: string;
  afterField?: ReactNode;
  onChange: (value: string) => void;
  onBlur?: () => void;
}

interface TextAreaFieldProps {
  id: string;
  label: string;
  value: string;
  placeholder?: string;
  rows?: number;
  helperText?: string;
  afterField?: ReactNode;
  onChange: (value: string) => void;
}

// Gom nhãn phụ trợ, lỗi và input để khoảng cách giữ nguyên cả khi có thông báo.
function TextField({
  id,
  label,
  value,
  placeholder,
  type = "text",
  required = false,
  helperText,
  error,
  afterField,
  onChange,
  onBlur,
}: TextFieldProps) {
  const errorId = `${id}-error`;
  const helperId = `${id}-help`;
  const describedBy = [helperText ? helperId : null, error ? errorId : null]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={styles.formField}>
      <label className={styles.fieldLabel} htmlFor={id}>
        {label}
        {required ? (
          <span className={styles.requiredLabel}>
            {cvBuilderMessages.editor.required}
          </span>
        ) : null}
      </label>
      <div className={styles.fieldControl}>
        <input
          id={id}
          className={styles.textInput}
          type={type}
          value={value}
          placeholder={placeholder}
          required={required}
          aria-required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy || undefined}
          onChange={(event) => onChange(event.currentTarget.value)}
          onBlur={onBlur}
        />
        {helperText ? (
          <p id={helperId} className={styles.fieldHelp}>
            {helperText}
          </p>
        ) : null}
        {error ? (
          <p id={errorId} className={styles.fieldError} role="alert">
            {error}
          </p>
        ) : null}
        {afterField}
      </div>
    </div>
  );
}

// Giữ nội dung nhiều dòng luôn nhìn thấy, gắn hướng dẫn và inline review với đúng field.
function TextAreaField({
  id,
  label,
  value,
  placeholder,
  rows = 3,
  helperText,
  afterField,
  onChange,
}: TextAreaFieldProps) {
  const helperId = `${id}-help`;

  return (
    <div className={styles.formFieldVertical}>
      <label className={styles.fieldLabel} htmlFor={id}>
        {label}
      </label>
      <div className={styles.fieldControl}>
        <AutoResizeTextarea
          id={id}
          className={styles.textArea}
          value={value}
          placeholder={placeholder}
          rows={rows}
          aria-describedby={helperText ? helperId : undefined}
          onValueChange={onChange}
        />
        {helperText ? (
          <p id={helperId} className={styles.fieldHelp}>
            {helperText}
          </p>
        ) : null}
        {afterField}
      </div>
    </div>
  );
}

interface CollectionHeadingProps {
  id: string;
  title: string;
  description: string;
  addLabel: string;
  onAdd: () => void;
  importLabel?: string;
  onImport?: () => void;
  importButtonRef?: Ref<HTMLButtonElement>;
}

// Hiển thị thao tác thêm chính và thao tác nhập phụ cạnh nhau mà không đổi heading các collection.
function CollectionHeading({
  id,
  title,
  description,
  addLabel,
  onAdd,
  importLabel,
  onImport,
  importButtonRef,
}: CollectionHeadingProps) {
  return (
    <div className={styles.collectionHeading}>
      <div>
        <h3 id={id} className={styles.sectionTitle}>
          {title}
        </h3>
        <p className={styles.sectionDescription}>{description}</p>
      </div>
      <div className={styles.collectionHeadingActions}>
        {importLabel && onImport ? (
          <button
            className={`${styles.addButton} ${styles.githubImportTrigger}`}
            ref={importButtonRef}
            type="button"
            onClick={onImport}
          >
            {importLabel}
          </button>
        ) : null}
        <button className={styles.addButton} type="button" onClick={onAdd}>
          <span aria-hidden="true">+</span>
          {addLabel}
        </button>
      </div>
    </div>
  );
}

interface CollectionItemHeadingProps {
  title: string;
  removeLabel: string;
  onRemove: () => void;
}

function CollectionItemHeading({
  title,
  removeLabel,
  onRemove,
}: CollectionItemHeadingProps) {
  return (
    <div className={styles.collectionItemHeading}>
      <h4 className={styles.collectionItemTitle}>{title}</h4>
      <button
        className={styles.removeButton}
        type="button"
        aria-label={removeLabel}
        onClick={onRemove}
      >
        {cvBuilderMessages.editor.remove}
      </button>
    </div>
  );
}

// Nhận một CvDocument duy nhất và phát các bản cập nhật bất biến lên workspace.
export function CvEditorForm({
  document,
  selectedTemplate,
  errors,
  touchedFields,
  onChange,
  onFieldBlur,
  achievementStorageEnabled = false,
  achievementPersistenceMode,
  achievementRepository,
  authConfigured = false,
  loginHref = "/login?next=/cv-builder",
  scopeKey,
  inlineSuggestions = [],
  onEditInlineSuggestion = () => undefined,
  onAcceptInlineSuggestion = () => undefined,
  onDismissInlineSuggestion = () => undefined,
  onUndoInlineSuggestion = () => undefined,
}: CvEditorFormProps) {
  const copy = cvBuilderMessages.editor;
  // Chọn hướng dẫn tóm tắt theo mục tiêu template mà không thêm trường vào CvDocument.
  const summaryLabel = copy.fields.summaryByTemplate[selectedTemplate];
  const summaryHelp = copy.fields.summaryHelpByTemplate[selectedTemplate];
  const [isAchievementPickerOpen, setIsAchievementPickerOpen] = useState(false);
  const [isGitHubImportOpen, setIsGitHubImportOpen] = useState(false);
  const [achievementItems, setAchievementItems] = useState<AchievementRecord[]>([]);
  const [selectedAchievement, setSelectedAchievement] = useState<AchievementRecord | null>(null);
  const [isSelectingAchievement, setIsSelectingAchievement] = useState(false);
  const [achievementPickerStatus, setAchievementPickerStatus] =
    useState<AchievementPickerStatus>("idle");
  const [achievementPickerError, setAchievementPickerError] = useState<string | null>(null);
  const [achievementPickerRetry, setAchievementPickerRetry] = useState(0);
  const mountedRef = useRef(true);
  const achievementPickerRequestRef = useRef(0);
  const achievementSelectionRequestRef = useRef(0);
  const gitHubImportTriggerRef = useRef<HTMLButtonElement>(null);
  const hadGitHubImportOpenRef = useRef(false);
  const previousScopeKeyRef = useRef(scopeKey);
  const currentScopeKeyRef = useRef(scopeKey);
  const resolvedAchievementMode: CvPersistenceMode =
    achievementPersistenceMode ??
    (achievementStorageEnabled ? "development-local" : "unavailable");
  const canLoadAchievements =
    resolvedAchievementMode === "backend" ||
    resolvedAchievementMode === "development-local";
  const resolvedAchievementRepository =
    achievementRepository !== undefined
      ? achievementRepository
      : canLoadAchievements
        ? getAchievementRepository(true)
        : null;
  const effectiveAchievementPickerStatus: AchievementPickerStatus = !isAchievementPickerOpen
    ? achievementPickerStatus
    : resolvedAchievementMode === "checking"
      ? "checking"
      : resolvedAchievementMode === "auth-required"
        ? "auth-required"
        : resolvedAchievementMode === "auth-expired"
          ? "auth-expired"
          : resolvedAchievementMode === "unavailable" || !resolvedAchievementRepository
            ? "unavailable"
            : achievementPickerStatus;
  const effectiveAchievementPickerError =
    effectiveAchievementPickerStatus === "auth-required"
      ? copy.achievementPicker.authRequired
      : effectiveAchievementPickerStatus === "auth-expired"
        ? achievementPickerError ?? copy.achievementPicker.authExpired
        : effectiveAchievementPickerStatus === "unavailable"
          ? process.env.NODE_ENV === "development"
            ? copy.achievementPicker.storageOff
            : copy.achievementPicker.unavailable
          : achievementPickerError;

  // Đặt các review đúng field bằng target ID; fingerprint khóa thao tác chấp nhận nếu nguồn đã đổi.
  function renderInlineSuggestions(targetRef: CvAiTargetRef): ReactNode {
    const targetKey = getCvAiTargetKey(targetRef);
    return inlineSuggestions
      .filter((suggestion) => getCvAiTargetKey(suggestion.target.ref) === targetKey)
      .map((suggestion) => {
        const currentTarget = getCvAiTargetSnapshot(
          document,
          suggestion.mode,
          suggestion.target.ref,
        );
        const isStale =
          !currentTarget ||
          currentTarget.fingerprint !== suggestion.target.fingerprint ||
          suggestion.status === "stale";

        return (
          <CvAiInlineReview
            key={suggestion.id}
            suggestion={suggestion}
            isStale={isStale}
            onEdit={onEditInlineSuggestion}
            onAccept={onAcceptInlineSuggestion}
            onDismiss={onDismissInlineSuggestion}
            onUndo={onUndoInlineSuggestion}
          />
        );
      });
  }

  // Chỉ khôi phục focus về nút mở sau khi người dùng đóng dialog đã mở trước đó.
  useEffect(() => {
    if (isGitHubImportOpen) {
      hadGitHubImportOpenRef.current = true;
    } else if (hadGitHubImportOpenRef.current) {
      gitHubImportTriggerRef.current?.focus();
      hadGitHubImportOpenRef.current = false;
    }
  }, [isGitHubImportOpen]);

  // Vô hiệu hóa mọi request picker còn chờ khi form unmount.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      achievementPickerRequestRef.current += 1;
      achievementSelectionRequestRef.current += 1;
    };
  }, []);

  // Đóng import và reset sạch Achievement Picker khi đổi CV, đổi tài khoản hoặc đổi epoch phiên.
  useEffect(() => {
    currentScopeKeyRef.current = scopeKey;
    if (previousScopeKeyRef.current !== scopeKey) {
      previousScopeKeyRef.current = scopeKey;
      achievementPickerRequestRef.current += 1;
      achievementSelectionRequestRef.current += 1;
      setIsGitHubImportOpen(false);
      setIsAchievementPickerOpen(false);
      setAchievementItems([]);
      setSelectedAchievement(null);
      setIsSelectingAchievement(false);
      setAchievementPickerStatus("idle");
      setAchievementPickerError(null);
    }
  }, [scopeKey]);

  // Nạp thư viện qua repository hiện hành; bỏ qua mọi response cũ nếu picker đóng, tải lại hoặc đổi tài khoản.
  useEffect(() => {
    if (!isAchievementPickerOpen || !canLoadAchievements || !resolvedAchievementRepository) {
      return;
    }

    const requestScope = scopeKey;
    const requestVersion = ++achievementPickerRequestRef.current;
    const repository = resolvedAchievementRepository;
    let isCurrent = true;
    repository
      .list()
      .then((items) => {
        if (
          isCurrent &&
          mountedRef.current &&
          requestVersion === achievementPickerRequestRef.current &&
          currentScopeKeyRef.current === requestScope
        ) {
          setAchievementItems(items);
          setSelectedAchievement(null);
          setAchievementPickerStatus("ready");
          setAchievementPickerError(null);
        }
      })
      .catch((error: unknown) => {
        if (
          isCurrent &&
          mountedRef.current &&
          requestVersion === achievementPickerRequestRef.current &&
          currentScopeKeyRef.current === requestScope
        ) {
          const code = getAchievementRepositoryErrorCode(error);
          setAchievementPickerStatus(
            code === "unauthenticated"
              ? "auth-expired"
              : code === "unavailable"
                ? "unavailable"
                : "error",
          );
          setAchievementPickerError(
            cvBuilderMessages.dashboard.achievements.loadErrors[code],
          );
        }
      });
    return () => {
      isCurrent = false;
      achievementPickerRequestRef.current += 1;
    };
  }, [
    achievementPickerRetry,
    canLoadAchievements,
    isAchievementPickerOpen,
    resolvedAchievementRepository,
    scopeKey,
  ]);

  // Cập nhật một trường cá nhân bằng object mới, giữ nguyên các trường còn lại.
  function updatePersonalInfo<K extends keyof CvPersonalInfo>(
    field: K,
    value: CvPersonalInfo[K],
  ) {
    onChange({
      ...document,
      personalInfo: { ...document.personalInfo, [field]: value },
    });
  }

  // Cập nhật học vấn theo ID, không đổi ID hoặc sửa mảng đang nằm trong state.
  function updateEducation(
    itemId: string,
    updates: Partial<Omit<EducationItem, "id">>,
  ) {
    onChange({
      ...document,
      education: updateCvItem(document.education, itemId, updates),
    });
  }

  // Cập nhật kinh nghiệm đúng mục và giữ nguyên các mục khác.
  function updateExperience(
    itemId: string,
    updates: Partial<Omit<ExperienceItem, "id">>,
  ) {
    onChange({
      ...document,
      experience: updateCvItem(document.experience, itemId, updates),
    });
  }

  // Cập nhật dự án theo ID mà không làm thay đổi dữ liệu gốc.
  function updateProject(
    itemId: string,
    updates: Partial<Omit<ProjectItem, "id">>,
  ) {
    onChange({
      ...document,
      projects: updateCvItem(document.projects, itemId, updates),
    });
  }

  // Cập nhật một kỹ năng và giữ nguyên định danh của mục.
  function updateSkill(
    itemId: string,
    updates: Partial<Omit<SkillItem, "id">>,
  ) {
    onChange({
      ...document,
      skills: updateCvItem(document.skills, itemId, updates),
    });
  }

  // Cập nhật nhãn hoặc URL của một liên kết mà không sửa các liên kết khác.
  function updateLink(
    itemId: string,
    updates: Partial<Omit<LinkItem, "id">>,
  ) {
    onChange({
      ...document,
      links: updateCvItem(document.links, itemId, updates),
    });
  }

  // Cập nhật bản sao thành tựu trong đúng CV, không ghi thay đổi ngược vào thư viện.
  function updateAchievement(
    itemId: string,
    updates: Partial<Omit<CvAchievementItem, "id">>,
  ) {
    onChange({
      ...document,
      achievements: updateCvItem(document.achievements, itemId, updates),
    });
  }

  // Xóa một bản sao khỏi CV mà không xóa thành tựu gốc trong Achievement Library.
  function removeAchievement(itemId: string) {
    onChange({
      ...document,
      achievements: removeCvItem(document.achievements, itemId),
    });
  }

  // Sao chép snapshot sau khi người dùng xác nhận; thao tác hủy không sửa CvDocument.
  function addSelectedAchievement() {
    if (!selectedAchievement || isSelectingAchievement) {
      return;
    }
    const snapshot = createCvAchievementSnapshot(selectedAchievement);
    onChange({
      ...document,
      achievements: appendCvItem(document.achievements, snapshot),
    });
    setIsAchievementPickerOpen(false);
    setSelectedAchievement(null);
  }

  // Tải lại đúng mục khi người dùng chọn để snapshot phản ánh giá trị tại thời điểm chọn và đúng tài khoản.
  async function selectAchievement(id: string) {
    if (!resolvedAchievementRepository) {
      return;
    }
    const requestScope = currentScopeKeyRef.current;
    const requestVersion = ++achievementSelectionRequestRef.current;
    const repository = resolvedAchievementRepository;
    setIsSelectingAchievement(true);
    setSelectedAchievement(null);
    setAchievementPickerError(null);
    try {
      const item = await repository.get(id);
      if (
        mountedRef.current &&
        requestVersion === achievementSelectionRequestRef.current &&
        currentScopeKeyRef.current === requestScope
      ) {
        setSelectedAchievement(item);
      }
    } catch (error: unknown) {
      if (
        mountedRef.current &&
        requestVersion === achievementSelectionRequestRef.current &&
        currentScopeKeyRef.current === requestScope
      ) {
        const code = getAchievementRepositoryErrorCode(error);
        setAchievementPickerStatus(code === "unauthenticated" ? "auth-expired" : "error");
        setAchievementPickerError(
          cvBuilderMessages.dashboard.achievements.loadErrors[code],
        );
      }
    } finally {
      if (
        mountedRef.current &&
        requestVersion === achievementSelectionRequestRef.current &&
        currentScopeKeyRef.current === requestScope
      ) {
        setIsSelectingAchievement(false);
      }
    }
  }

  // Cho phép hủy picker mà không chạm vào nội dung CV hiện tại.
  function closeAchievementPicker() {
    achievementSelectionRequestRef.current += 1;
    setIsSelectingAchievement(false);
    setIsAchievementPickerOpen(false);
    setSelectedAchievement(null);
  }

  // Thử lại đúng thao tác đọc thư viện và giữ nguyên mọi nội dung CV đang nhập.
  function retryAchievementPicker() {
    setAchievementPickerStatus("loading");
    setAchievementPickerError(null);
    setAchievementPickerRetry((version) => version + 1);
  }

  // Mở picker với trạng thái tải nếu có repository khả dụng; ngược lại hiển thị trạng thái auth/unavailable rõ ràng.
  function openAchievementPicker() {
    setSelectedAchievement(null);
    if (canLoadAchievements && resolvedAchievementRepository) {
      setAchievementPickerStatus("loading");
      setAchievementPickerError(null);
    }
    setIsAchievementPickerOpen(true);
  }

  // Tạo mục học vấn rỗng với ID ổn định cho lần render tiếp theo.
  function addEducation() {
    onChange({
      ...document,
      education: appendCvItem(document.education, {
        id: createCvItemId("education"),
        school: "",
        program: "",
        period: "",
        details: "",
      }),
    });
  }

  // Tạo mục kinh nghiệm mới mà không thay đổi các mục đang nhập.
  function addExperience() {
    onChange({
      ...document,
      experience: appendCvItem(document.experience, {
        id: createCvItemId("experience"),
        organization: "",
        role: "",
        period: "",
        description: "",
      }),
    });
  }

  // Dùng cùng operation cho mục rỗng và draft GitHub đã được người dùng xác nhận.
  function addProject(importedDraft?: GitHubProjectDraft) {
    onChange({
      ...document,
      projects: appendCvItem(document.projects, {
        id: createCvItemId("project"),
        name: importedDraft?.name ?? "",
        technologies: importedDraft?.technologies ?? "",
        description: importedDraft?.description ?? "",
      }),
    });
  }

  // Mở dialog tạm thời; thao tác này không chạm vào CvDocument hoặc Dirty State.
  function openGitHubImport(): void {
    setIsGitHubImportOpen(true);
  }

  // Đưa bản nháp đã xác nhận qua cùng operation thêm project đang dùng cho nhập thủ công.
  function addConfirmedGitHubProject(draft: GitHubProjectDraft): void {
    const confirmedDraft = validateConfirmedGitHubProjectDraft(draft, true);
    if (!confirmedDraft) {
      return;
    }
    addProject(confirmedDraft);
    setIsGitHubImportOpen(false);
  }

  // Tạo mục kỹ năng rỗng bằng một ID mới.
  function addSkill() {
    onChange({
      ...document,
      skills: appendCvItem(document.skills, {
        id: createCvItemId("skill"),
        name: "",
      }),
    });
  }

  // Tạo mục liên kết rỗng để người dùng tự điền nhãn và URL.
  function addLink() {
    onChange({
      ...document,
      links: appendCvItem(document.links, {
        id: createCvItemId("link"),
        label: "",
        url: "",
      }),
    });
  }

  // Xóa đúng mục học vấn và tạo lại mảng mới.
  function removeEducation(itemId: string) {
    onChange({ ...document, education: removeCvItem(document.education, itemId) });
  }

  // Xóa đúng mục kinh nghiệm và giữ nguyên các mục còn lại.
  function removeExperience(itemId: string) {
    onChange({ ...document, experience: removeCvItem(document.experience, itemId) });
  }

  // Xóa đúng dự án khỏi bản nháp hiện tại.
  function removeProject(itemId: string) {
    onChange({ ...document, projects: removeCvItem(document.projects, itemId) });
  }

  // Xóa đúng kỹ năng khỏi bản nháp hiện tại.
  function removeSkill(itemId: string) {
    onChange({ ...document, skills: removeCvItem(document.skills, itemId) });
  }

  // Xóa đúng liên kết khỏi bản nháp hiện tại.
  function removeLink(itemId: string) {
    onChange({ ...document, links: removeCvItem(document.links, itemId) });
  }

  return (
    <form className={styles.editorForm} noValidate onSubmit={(event) => event.preventDefault()}>
      <section className={styles.formSection} aria-labelledby="personal-info-heading">
        <h3 id="personal-info-heading" className={styles.sectionTitle}>
          {copy.sections.personalInfo}
        </h3>
        <div className={styles.formGrid}>
          <div className={styles.formFieldWide}>
            <TextField
              id="cv-full-name"
              label={copy.fields.fullName}
              value={document.personalInfo.fullName}
              placeholder={copy.fields.fullNamePlaceholder}
              required
              error={
                touchedFields.includes("fullName") ? errors.fullName : undefined
              }
              onChange={(value) => updatePersonalInfo("fullName", value)}
              onBlur={() => onFieldBlur("fullName")}
            />
          </div>
          <div className={styles.formFieldWide}>
            <TextField
              id="cv-headline"
              label={copy.fields.headline}
              value={document.personalInfo.headline}
              placeholder={copy.fields.headlinePlaceholder}
              helperText={copy.fields.headlineHelp}
              onChange={(value) => updatePersonalInfo("headline", value)}
            />
          </div>
          <TextField
            id="cv-email"
            label={copy.fields.email}
            type="email"
            value={document.personalInfo.email}
            placeholder={copy.fields.emailPlaceholder}
            error={touchedFields.includes("email") ? errors.email : undefined}
            onChange={(value) => updatePersonalInfo("email", value)}
            onBlur={() => onFieldBlur("email")}
          />
          <TextField
            id="cv-phone"
            label={copy.fields.phone}
            value={document.personalInfo.phone}
            placeholder={copy.fields.phonePlaceholder}
            onChange={(value) => updatePersonalInfo("phone", value)}
          />
          <div className={styles.formFieldWide}>
            <TextField
              id="cv-location"
              label={copy.fields.location}
              value={document.personalInfo.location}
              placeholder={copy.fields.locationPlaceholder}
              onChange={(value) => updatePersonalInfo("location", value)}
            />
          </div>
        </div>
      </section>

      {/* Tóm tắt luôn tùy chọn; hướng dẫn thay đổi theo template nhưng nội dung vẫn lưu ở cùng trường. */}
      <section className={styles.formSection} aria-labelledby="summary-heading">
        <h3 id="summary-heading" className={styles.sectionTitle}>
          {copy.sections.summary}
        </h3>
        <div className={styles.formGrid}>
          <div className={`${styles.formFieldWide} ${styles.summaryField}`}>
            <TextAreaField
              id="cv-summary"
              label={summaryLabel}
              value={document.summary}
              placeholder={copy.fields.summaryPlaceholder}
              helperText={summaryHelp}
              rows={4}
              afterField={renderInlineSuggestions({ type: "summary" })}
              onChange={(value) => onChange({ ...document, summary: value })}
            />
          </div>
        </div>
      </section>

      <section className={styles.formSection} aria-labelledby="education-heading">
        <CollectionHeading
          id="education-heading"
          title={copy.collections.education.title}
          description={copy.collections.education.description}
          addLabel={copy.collections.education.add}
          onAdd={addEducation}
        />
        {document.education.length === 0 ? (
          <p className={styles.emptyFormHint}>{copy.collections.education.empty}</p>
        ) : null}
        <div className={styles.collectionList}>
          {document.education.map((item, index) => (
            <div className={styles.collectionItem} key={item.id}>
              <CollectionItemHeading
                title={copy.collections.education.item(index + 1)}
                removeLabel={copy.collections.education.removeItem(index + 1)}
                onRemove={() => removeEducation(item.id)}
              />
              <div className={styles.formGrid}>
                <TextField
                  id={`education-school-${item.id}`}
                  label={copy.fields.school}
                  value={item.school}
                  placeholder={copy.fields.schoolPlaceholder}
                  onChange={(value) => updateEducation(item.id, { school: value })}
                />
                <TextField
                  id={`education-program-${item.id}`}
                  label={copy.fields.program}
                  value={item.program}
                  placeholder={copy.fields.programPlaceholder}
                  onChange={(value) => updateEducation(item.id, { program: value })}
                />
                <div className={styles.formFieldWide}>
                  <TextField
                    id={`education-period-${item.id}`}
                    label={copy.fields.educationPeriod}
                    value={item.period}
                    placeholder={copy.fields.educationPeriodPlaceholder}
                    helperText={copy.fields.educationPeriodHelp}
                    onChange={(value) => updateEducation(item.id, { period: value })}
                  />
                </div>
                <div className={styles.formFieldWide}>
                  <TextAreaField
                    id={`education-details-${item.id}`}
                    label={copy.fields.educationDetails}
                    value={item.details}
                    placeholder={copy.fields.educationDetailsPlaceholder}
                    afterField={renderInlineSuggestions({ type: "education", id: item.id })}
                    onChange={(value) => updateEducation(item.id, { details: value })}
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className={styles.formSection} aria-labelledby="experience-heading">
        <CollectionHeading
          id="experience-heading"
          title={copy.collections.experience.title}
          description={copy.collections.experience.description}
          addLabel={copy.collections.experience.add}
          onAdd={addExperience}
        />
        {document.experience.length === 0 ? (
          <p className={styles.emptyFormHint}>{copy.collections.experience.empty}</p>
        ) : null}
        <div className={styles.collectionList}>
          {document.experience.map((item, index) => (
            <div className={styles.collectionItem} key={item.id}>
              <CollectionItemHeading
                title={copy.collections.experience.item(index + 1)}
                removeLabel={copy.collections.experience.removeItem(index + 1)}
                onRemove={() => removeExperience(item.id)}
              />
              <div className={styles.formGrid}>
                <TextField
                  id={`experience-organization-${item.id}`}
                  label={copy.fields.organization}
                  value={item.organization}
                  placeholder={copy.fields.organizationPlaceholder}
                  onChange={(value) => updateExperience(item.id, { organization: value })}
                />
                <TextField
                  id={`experience-role-${item.id}`}
                  label={copy.fields.role}
                  value={item.role}
                  placeholder={copy.fields.rolePlaceholder}
                  onChange={(value) => updateExperience(item.id, { role: value })}
                />
                <div className={styles.formFieldWide}>
                  <TextField
                    id={`experience-period-${item.id}`}
                    label={copy.fields.experiencePeriod}
                    value={item.period}
                    placeholder={copy.fields.experiencePeriodPlaceholder}
                    helperText={copy.fields.experiencePeriodHelp}
                    onChange={(value) => updateExperience(item.id, { period: value })}
                  />
                </div>
                <div className={styles.formFieldWide}>
                  <TextAreaField
                    id={`experience-description-${item.id}`}
                    label={copy.fields.experienceDescription}
                    value={item.description}
                    placeholder={copy.fields.experienceDescriptionPlaceholder}
                    helperText={copy.fields.experienceDescriptionHelp}
                    afterField={renderInlineSuggestions({ type: "experience", id: item.id })}
                    onChange={(value) => updateExperience(item.id, { description: value })}
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className={styles.formSection} aria-labelledby="projects-heading">
        <CollectionHeading
          id="projects-heading"
          title={copy.collections.projects.title}
          description={copy.collections.projects.description}
          addLabel={copy.collections.projects.add}
          onAdd={addProject}
          importLabel={copy.githubImport.trigger}
          onImport={openGitHubImport}
          importButtonRef={gitHubImportTriggerRef}
        />
        {document.projects.length === 0 ? (
          <p className={styles.emptyFormHint}>{copy.collections.projects.empty}</p>
        ) : null}
        <div className={styles.collectionList}>
          {document.projects.map((item, index) => (
            <div className={styles.collectionItem} key={item.id}>
              <CollectionItemHeading
                title={copy.collections.projects.item(index + 1)}
                removeLabel={copy.collections.projects.removeItem(index + 1)}
                onRemove={() => removeProject(item.id)}
              />
              <div className={styles.formGrid}>
                <div className={styles.formFieldWide}>
                  <TextField
                    id={`project-name-${item.id}`}
                    label={copy.fields.projectName}
                    value={item.name}
                    placeholder={copy.fields.projectNamePlaceholder}
                    onChange={(value) => updateProject(item.id, { name: value })}
                  />
                </div>
                <div className={styles.formFieldWide}>
                  <TextField
                    id={`project-technologies-${item.id}`}
                    label={copy.fields.technologies}
                    value={item.technologies}
                    placeholder={copy.fields.technologiesPlaceholder}
                    onChange={(value) => updateProject(item.id, { technologies: value })}
                  />
                </div>
                <div className={styles.formFieldWide}>
                  <TextAreaField
                    id={`project-description-${item.id}`}
                    label={copy.fields.projectDescription}
                    value={item.description}
                    placeholder={copy.fields.projectDescriptionPlaceholder}
                    helperText={copy.fields.projectDescriptionHelp}
                    afterField={renderInlineSuggestions({ type: "project", id: item.id })}
                    onChange={(value) => updateProject(item.id, { description: value })}
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className={styles.formSection} aria-labelledby="skills-heading">
        <CollectionHeading
          id="skills-heading"
          title={copy.collections.skills.title}
          description={copy.collections.skills.description}
          addLabel={copy.collections.skills.add}
          onAdd={addSkill}
        />
        {document.skills.length === 0 ? (
          <p className={styles.emptyFormHint}>{copy.collections.skills.empty}</p>
        ) : null}
        <div className={styles.collectionList}>
          {document.skills.map((item, index) => (
            <div className={styles.skillInputRow} key={item.id}>
              <TextField
                id={`skill-name-${item.id}`}
                label={copy.collections.skills.item(index + 1)}
                value={item.name}
                placeholder={copy.fields.skillPlaceholder}
                afterField={renderInlineSuggestions({ type: "skill", id: item.id })}
                onChange={(value) => updateSkill(item.id, { name: value })}
              />
              <button
                className={styles.removeButton}
                type="button"
                aria-label={copy.collections.skills.removeItem(index + 1)}
                onClick={() => removeSkill(item.id)}
              >
                {copy.remove}
              </button>
            </div>
          ))}
        </div>
      </section>

      <section className={styles.formSection} aria-labelledby="links-heading">
        <CollectionHeading
          id="links-heading"
          title={copy.collections.links.title}
          description={copy.collections.links.description}
          addLabel={copy.collections.links.add}
          onAdd={addLink}
        />
        {document.links.length === 0 ? (
          <p className={styles.emptyFormHint}>{copy.collections.links.empty}</p>
        ) : null}
        <div className={styles.collectionList}>
          {document.links.map((item, index) => {
            const fieldName = `linkUrl:${item.id}`;
            const error = touchedFields.includes(fieldName)
              ? errors[fieldName]
              : undefined;

            return (
              <div className={styles.collectionItem} key={item.id}>
                <CollectionItemHeading
                  title={copy.collections.links.item(index + 1)}
                  removeLabel={copy.collections.links.removeItem(index + 1)}
                  onRemove={() => removeLink(item.id)}
                />
                <div className={styles.formGrid}>
                  <TextField
                    id={`link-label-${item.id}`}
                    label={copy.fields.linkLabel}
                    value={item.label}
                    placeholder={copy.fields.linkLabelPlaceholder}
                    onChange={(value) => updateLink(item.id, { label: value })}
                  />
                  <TextField
                    id={`link-url-${item.id}`}
                    label={copy.fields.linkUrl}
                    type="url"
                    value={item.url}
                    placeholder={copy.fields.linkUrlPlaceholder}
                    helperText={copy.fields.linkUrlHelp}
                    error={error}
                    onChange={(value) => updateLink(item.id, { url: value })}
                    onBlur={() => onFieldBlur(fieldName)}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Các bản sao thành tựu được sửa như nội dung CV thông thường, không sửa thư viện gốc. */}
      <section className={styles.formSection} aria-labelledby="achievements-heading">
        <CollectionHeading
          id="achievements-heading"
          title={copy.collections.achievements.title}
          description={copy.collections.achievements.description}
          addLabel={copy.collections.achievements.add}
          onAdd={openAchievementPicker}
        />
        {document.achievements.length === 0 ? (
          <p className={styles.emptyFormHint}>{copy.collections.achievements.empty}</p>
        ) : null}
        <div className={styles.collectionList}>
          {document.achievements.map((item, index) => (
            <div className={styles.collectionItem} key={item.id}>
              <CollectionItemHeading
                title={copy.collections.achievements.item(index + 1)}
                removeLabel={copy.collections.achievements.removeItem(index + 1)}
                onRemove={() => removeAchievement(item.id)}
              />
              <div className={styles.formGrid}>
                <div className={styles.formFieldWide}>
                  <TextField
                    id={`achievement-title-${item.id}`}
                    label={copy.fields.achievementTitle}
                    value={item.title}
                    placeholder={copy.fields.achievementTitlePlaceholder}
                    onChange={(value) => updateAchievement(item.id, { title: value })}
                  />
                </div>
                <div className={styles.formFieldWide}>
                  <TextAreaField
                    id={`achievement-description-${item.id}`}
                    label={copy.fields.achievementDescription}
                    value={item.description}
                    placeholder={copy.fields.achievementDescriptionPlaceholder}
                    onChange={(value) => updateAchievement(item.id, { description: value })}
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Dialog chỉ cập nhật CvDocument sau nút xác nhận; nút hủy giữ nguyên bản nháp. */}
      {isAchievementPickerOpen ? (
        <div className={styles.achievementDialogBackdrop}>
          {/* Đặt focus vào nút đóng để keyboard luôn có điểm bắt đầu trong dialog. */}
          <section
            className={`${styles.achievementDialog} ${styles.achievementPickerDialog}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby="achievement-picker-title"
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                closeAchievementPicker();
              }
            }}
          >
            <div className={styles.achievementDialogHeading}>
              <div>
                <h3 id="achievement-picker-title">{copy.achievementPicker.title}</h3>
                <p className={styles.achievementPickerDescription}>
                  {copy.achievementPicker.description}
                </p>
              </div>
              <button
                className={styles.achievementDialogClose}
                type="button"
                aria-label={copy.achievementPicker.cancel}
                autoFocus
                onClick={closeAchievementPicker}
              >
                ×
              </button>
            </div>

            {effectiveAchievementPickerStatus === "checking" ||
            effectiveAchievementPickerStatus === "loading" ? (
              <p className={styles.achievementPickerState} role="status">
                {effectiveAchievementPickerStatus === "checking"
                  ? copy.achievementPicker.checking
                  : copy.achievementPicker.loading}
              </p>
            ) : null}
            {effectiveAchievementPickerStatus === "auth-required" ? (
              <div className={styles.achievementPickerState}>
                <p>{effectiveAchievementPickerError ?? copy.achievementPicker.authRequired}</p>
                {authConfigured ? (
                  <Link className={styles.dashboardPrimaryButton} href={loginHref}>
                    {cvBuilderMessages.dashboard.signIn}
                  </Link>
                ) : null}
              </div>
            ) : null}
            {effectiveAchievementPickerStatus === "auth-expired" ? (
              <div className={styles.achievementPickerState} role="alert">
                <p>{effectiveAchievementPickerError ?? copy.achievementPicker.authExpired}</p>
                {authConfigured ? (
                  <Link className={styles.dashboardPrimaryButton} href={loginHref}>
                    {cvBuilderMessages.dashboard.signIn}
                  </Link>
                ) : null}
              </div>
            ) : null}
            {effectiveAchievementPickerStatus === "unavailable" ? (
              <p className={styles.achievementPickerState} role="status">
                {effectiveAchievementPickerError ?? copy.achievementPicker.unavailable}
              </p>
            ) : null}
            {effectiveAchievementPickerStatus === "error" ? (
              <div className={styles.achievementPickerState} role="alert">
                <p>{achievementPickerError ?? copy.achievementPicker.error}</p>
                <button
                  className={styles.dashboardSecondaryButton}
                  type="button"
                  onClick={retryAchievementPicker}
                >
                  {copy.achievementPicker.retry}
                </button>
              </div>
            ) : null}
            {effectiveAchievementPickerStatus === "ready" && achievementItems.length === 0 ? (
              <p className={styles.achievementPickerState}>{copy.achievementPicker.empty}</p>
            ) : null}

            {effectiveAchievementPickerStatus === "ready" && achievementItems.length > 0 ? (
              <div className={styles.achievementPickerGrid}>
                <div>
                  <p className={styles.achievementPickerLabel}>
                    {copy.achievementPicker.select}
                  </p>
                  <ul className={styles.achievementPickerList}>
                    {achievementItems.map((item) => (
                      <li key={item.id}>
                        <button
                          className={styles.achievementPickerOption}
                          type="button"
                          aria-pressed={selectedAchievement?.id === item.id}
                          onClick={() => void selectAchievement(item.id)}
                        >
                          <strong>{item.title}</strong>
                          <span>{item.description}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
                <div className={styles.achievementPickerPreview} aria-live="polite">
                  <p className={styles.achievementPickerLabel}>
                    {copy.achievementPicker.preview}
                  </p>
                  {effectiveAchievementPickerError && effectiveAchievementPickerStatus === "ready" ? (
                    <p role="alert">{effectiveAchievementPickerError}</p>
                  ) : isSelectingAchievement ? (
                    <p role="status">{copy.achievementPicker.loading}</p>
                  ) : selectedAchievement ? (
                    <>
                      <h4>{selectedAchievement.title}</h4>
                      <p>{selectedAchievement.description || "—"}</p>
                    </>
                  ) : (
                    <p>{copy.achievementPicker.noSelection}</p>
                  )}
                </div>
              </div>
            ) : null}

            <div className={styles.achievementDialogActions}>
              <button
                className={styles.dashboardSecondaryButton}
                type="button"
                onClick={closeAchievementPicker}
              >
                {copy.achievementPicker.cancel}
              </button>
              <button
                className={styles.dashboardPrimaryButton}
                type="button"
                disabled={
                  effectiveAchievementPickerStatus !== "ready" ||
                  !selectedAchievement ||
                  isSelectingAchievement
                }
                onClick={addSelectedAchievement}
              >
                {copy.achievementPicker.add}
              </button>
            </div>
          </section>
        </div>
      ) : null}
      {isGitHubImportOpen ? (
        <GitHubProjectImportDialog
          key={scopeKey}
          onClose={() => setIsGitHubImportOpen(false)}
          onAdd={addConfirmedGitHubProject}
        />
      ) : null}
    </form>
  );
}
