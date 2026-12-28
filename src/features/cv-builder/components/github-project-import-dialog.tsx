import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { cvBuilderMessages } from "@/features/cv-builder/i18n/vi";
import { AutoResizeTextarea } from "@/features/cv-builder/components/auto-resize-textarea";
import { GitHubReadmePreview } from "@/features/cv-builder/components/github-readme-preview";
import {
  GitHubRepositoryError,
  lookupGitHubRepository,
  parseGitHubRepositoryUrl,
  type GitHubRepositorySource,
} from "@/features/cv-builder/lib/github-repository-adapter";
import {
  GitHubProjectImportController,
  type GitHubProjectImportLookupResult,
} from "@/features/cv-builder/lib/github-project-import-controller";
import {
  createGitHubProjectAppendGuard,
  createGitHubProjectDraft,
  validateConfirmedGitHubProjectDraft,
  type GitHubProjectDraft,
} from "@/features/cv-builder/lib/github-project-draft";
import type { GitHubRepositoryMockScenario } from "@/features/cv-builder/lib/github-repository-development-mock";
import styles from "@/features/cv-builder/styles/cv-builder.module.css";

type GitHubDialogLookupState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; error: GitHubRepositoryError }
  | { status: "ready"; repository: GitHubRepositorySource; isMock: boolean };

interface GitHubProjectImportDialogProps {
  onClose: () => void;
  onAdd: (draft: GitHubProjectDraft) => void;
}

const MOCK_SCENARIOS: GitHubRepositoryMockScenario[] = [
  "success",
  "missing-readme",
  "missing-description",
  "not-found",
  "rate-limit",
  "timeout",
  "network-error",
  "invalid-response",
];

// Hiển thị trạng thái lỗi bằng thông điệp tiếng Việt, không đưa response thô ra giao diện.
function getGitHubImportErrorMessage(error: GitHubRepositoryError): string {
  const copy = cvBuilderMessages.editor.githubImport;
  switch (error.code) {
    case "invalid-url":
      return copy.invalidUrl;
    case "not-found":
      return copy.repositoryNotFound;
    case "rate-limit":
      return copy.rateLimit;
    case "forbidden":
      return copy.forbidden;
    case "server-error":
      return copy.serverError;
    case "timeout":
      return copy.timeout;
    case "too-large":
      return copy.tooLarge;
    case "invalid-response":
      return copy.invalidResponse;
    case "cancelled":
      return copy.cancel;
    case "network":
      return copy.networkError;
  }
}

// Hộp thoại chỉ giữ bản nháp tạm thời; CV chỉ đổi sau khi người dùng xác nhận thêm.
export function GitHubProjectImportDialog({
  onClose,
  onAdd,
}: GitHubProjectImportDialogProps) {
  const copy = cvBuilderMessages.editor.githubImport;
  const isDevelopment = process.env.NODE_ENV === "development";
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLElement>(null);
  const urlInputRef = useRef<HTMLInputElement>(null);
  const [controller] = useState(() => new GitHubProjectImportController());

  const [repositoryUrl, setRepositoryUrl] = useState("");
  const [lookupState, setLookupState] = useState<GitHubDialogLookupState>({ status: "idle" });
  const [draft, setDraft] = useState<GitHubProjectDraft | null>(null);
  const [contributionConfirmed, setContributionConfirmed] = useState(false);
  const [useDevelopmentMock, setUseDevelopmentMock] = useState(false);
  const [mockScenario, setMockScenario] = useState<GitHubRepositoryMockScenario>("success");
  const [claimProjectAppend] = useState(() => createGitHubProjectAppendGuard());
  const lookupSequenceRef = useRef(0);
  const lookupInProgressRef = useRef(false);

  // Đưa focus vào URL khi mở và hủy request nếu dialog đóng hoặc form rời workspace.
  useEffect(() => {
    urlInputRef.current?.focus();
    return () => controller.cancel();
  }, [controller]);

  // Xóa toàn bộ kết quả cũ mỗi khi URL hoặc chế độ nguồn thay đổi.
  function resetLookup(): void {
    lookupSequenceRef.current += 1;
    lookupInProgressRef.current = false;
    controller.cancel();
    setLookupState({ status: "idle" });
    setDraft(null);
    setContributionConfirmed(false);
  }

  // Chọn adapter mock bằng import động chỉ trong Development; chế độ này không chạm mạng.
  async function lookupWithSelectedSource(
    value: string,
    signal?: AbortSignal,
  ): Promise<GitHubRepositorySource> {
    if (isDevelopment && useDevelopmentMock) {
      const { createGitHubRepositoryDevelopmentMock } = await import(
        "@/features/cv-builder/lib/github-repository-development-mock"
      );
      return createGitHubRepositoryDevelopmentMock(mockScenario)(value, signal);
    }
    return lookupGitHubRepository(value, signal);
  }

  // Validate trước khi gọi adapter để URL sai không tạo request ra ngoài.
  async function handleLookup(): Promise<void> {
    if (
      lookupState.status === "loading" ||
      lookupState.status === "ready" ||
      lookupInProgressRef.current
    ) {
      return;
    }
    if (!parseGitHubRepositoryUrl(repositoryUrl.trim())) {
      resetLookup();
      setLookupState({
        status: "error",
        error: new GitHubRepositoryError("invalid-url", copy.invalidUrl),
      });
      return;
    }

    setLookupState({ status: "loading" });
    setDraft(null);
    setContributionConfirmed(false);
    const requestVersion = ++lookupSequenceRef.current;
    lookupInProgressRef.current = true;
    const isMock = isDevelopment && useDevelopmentMock;
    try {
      const result: GitHubProjectImportLookupResult = await controller.lookup(
        repositoryUrl.trim(),
        lookupWithSelectedSource,
      );
      if (requestVersion !== lookupSequenceRef.current || result.status === "cancelled") {
        return;
      }
      if (result.status === "error") {
        setLookupState({ status: "error", error: result.error });
        return;
      }

      setDraft(createGitHubProjectDraft(result.repository));
      setLookupState({ status: "ready", repository: result.repository, isMock });
    } finally {
      if (requestVersion === lookupSequenceRef.current) {
        lookupInProgressRef.current = false;
      }
    }
  }

  // Dừng request khi URL bị sửa để response của repository trước đó không còn tác dụng.
  function handleUrlChange(value: string): void {
    resetLookup();
    setRepositoryUrl(value);
  }

  // Thay đổi draft sẽ yêu cầu người dùng xác nhận lại phần mô tả sau lần chỉnh sửa đó.
  function updateDraft<K extends keyof GitHubProjectDraft>(
    field: K,
    value: GitHubProjectDraft[K],
  ): void {
    setDraft((current) => (current ? { ...current, [field]: value } : current));
    setContributionConfirmed(false);
  }

  // Đóng dialog bằng Escape và hủy request đang chạy để không giữ tác vụ nền.
  function handleDialogKeyDown(event: ReactKeyboardEvent<HTMLElement>): void {
    if (event.key === "Escape") {
      event.preventDefault();
      controller.cancel();
      onClose();
      return;
    }
    if (event.key !== "Tab") {
      return;
    }

    const focusable = dialogRef.current?.querySelectorAll<HTMLElement>(
      'button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])',
    );
    if (!focusable?.length) {
      event.preventDefault();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  // Chỉ chuyển ba trường của project model khi mô tả và checkbox đã được người dùng xác nhận.
  function handleAddProject(): void {
    if (!draft) {
      return;
    }
    const confirmedDraft = validateConfirmedGitHubProjectDraft(draft, contributionConfirmed);
    if (!confirmedDraft || !claimProjectAppend()) {
      return;
    }
    onAdd(confirmedDraft);
    onClose();
  }

  // Kết hợp lỗi tải README thành cảnh báo tham khảo; metadata thành công vẫn có thể tiếp tục.
  function getReadmeWarning(repository: GitHubRepositorySource): string | null {
    if (repository.readme.status === "missing") {
      return copy.readmeMissing;
    }
    if (repository.readme.status === "unavailable") {
      if (repository.readme.reason === "too-large") {
        return copy.readmeTooLarge;
      }
      if (repository.readme.reason === "invalid-response") {
        return copy.readmeInvalid;
      }
      return copy.readmeReasons[repository.readme.reason] ?? copy.readmeUnavailable;
    }
    return null;
  }

  const canAddProject = Boolean(
    lookupState.status === "ready" &&
      draft &&
      validateConfirmedGitHubProjectDraft(draft, contributionConfirmed),
  );
  return (
    <div
      className={styles.achievementDialogBackdrop}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          controller.cancel();
          onClose();
        }
      }}
    >
      <section
        ref={dialogRef}
        className={`${styles.achievementDialog} ${styles.githubImportDialog}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        aria-busy={lookupState.status === "loading"}
        onKeyDown={handleDialogKeyDown}
      >
        <header className={styles.githubImportHeader}>
          <div>
            <h3 id={titleId}>{copy.title}</h3>
            <p id={descriptionId}>{copy.description}</p>
          </div>
          <button
            className={styles.achievementDialogClose}
            type="button"
            aria-label={copy.cancel}
            onClick={() => {
              controller.cancel();
              onClose();
            }}
          >
            ×
          </button>
        </header>

        <div className={styles.githubImportBody}>
          {isDevelopment ? (
            <div className={styles.githubImportDeveloperControls}>
              <label className={styles.githubImportCheckbox}>
                <input
                  type="checkbox"
                  checked={useDevelopmentMock}
                  disabled={lookupState.status === "loading"}
                  onChange={(event) => {
                    resetLookup();
                    setUseDevelopmentMock(event.currentTarget.checked);
                  }}
                />
                <span>{copy.mockToggle}</span>
              </label>
              {useDevelopmentMock ? (
                <>
                  <span className={styles.githubImportMockBadge}>{copy.mockLabel}</span>
                  <label className={styles.githubImportField}>
                    <span>{copy.mockScenarioLabel}</span>
                    <select
                      className={styles.textInput}
                      value={mockScenario}
                      disabled={lookupState.status === "loading"}
                      onChange={(event) => {
                        resetLookup();
                        setMockScenario(event.currentTarget.value as GitHubRepositoryMockScenario);
                      }}
                    >
                      {MOCK_SCENARIOS.map((scenario) => (
                        <option value={scenario} key={scenario}>
                          {copy.mockScenarios[scenario]}
                        </option>
                      ))}
                    </select>
                  </label>
                </>
              ) : null}
            </div>
          ) : null}

          <div className={styles.githubImportLookupRow}>
            <label className={styles.githubImportField} htmlFor="github-project-url">
              <span>{copy.urlLabel}</span>
              <input
                ref={urlInputRef}
                id="github-project-url"
                className={styles.textInput}
                type="url"
                autoComplete="url"
                value={repositoryUrl}
                placeholder={copy.urlPlaceholder}
                aria-invalid={lookupState.status === "error" ? true : undefined}
                onChange={(event) => handleUrlChange(event.currentTarget.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    void handleLookup();
                  }
                }}
              />
            </label>
            <button
              className={styles.dashboardPrimaryButton}
              type="button"
              disabled={
                lookupState.status === "loading" ||
                lookupState.status === "ready" ||
                !repositoryUrl.trim()
              }
              onClick={() => void handleLookup()}
            >
              {lookupState.status === "loading"
                ? copy.loading
                : lookupState.status === "ready"
                  ? copy.loaded
                  : copy.lookup}
            </button>
          </div>

          {lookupState.status === "loading" ? (
            <p className={styles.githubImportStatus} role="status">
              {copy.loading}
            </p>
          ) : null}

          {lookupState.status === "error" ? (
            <div className={styles.githubImportError} role="alert">
              <p>{getGitHubImportErrorMessage(lookupState.error)}</p>
              {lookupState.error.code === "rate-limit" ? (
                <>
                  {lookupState.error.details.retryAfterSeconds !== undefined ? (
                    <p>{copy.rateLimitRetry(lookupState.error.details.retryAfterSeconds)}</p>
                  ) : null}
                  {lookupState.error.details.rateLimitResetAt !== undefined ? (
                    <p>
                      {copy.rateLimitReset(
                        new Date(lookupState.error.details.rateLimitResetAt * 1_000).toLocaleTimeString(
                          "vi-VN",
                          { hour: "2-digit", minute: "2-digit" },
                        ),
                      )}
                    </p>
                  ) : null}
                </>
              ) : null}
              {lookupState.error.code !== "invalid-url" && lookupState.error.code !== "cancelled" ? (
                <button
                  className={styles.dashboardSecondaryButton}
                  type="button"
                  onClick={() => void handleLookup()}
                >
                  {copy.retry}
                </button>
              ) : null}
            </div>
          ) : null}

          {lookupState.status === "ready" ? (
            <>
              {lookupState.isMock ? (
                <p className={styles.githubImportMockBadge} role="status">
                  {copy.mockLabel}
                </p>
              ) : null}
              <div className={styles.githubImportSections}>
                <section className={styles.githubImportSource} aria-labelledby={`${titleId}-source`}>
                  <div className={styles.githubImportSectionHeading}>
                    <h4 id={`${titleId}-source`}>{copy.sourceTitle}</h4>
                    <p>{copy.sourceDescription}</p>
                  </div>
                  <dl className={styles.githubImportMetadata}>
                    <div>
                      <dt>{copy.sourceName}</dt>
                      <dd>
                        <a href={lookupState.repository.htmlUrl} target="_blank" rel="noopener noreferrer">
                          {lookupState.repository.fullName}
                        </a>
                      </dd>
                    </div>
                    <div>
                      <dt>{copy.sourceDescriptionLabel}</dt>
                      <dd>{lookupState.repository.description || copy.sourceDescriptionMissing}</dd>
                    </div>
                    <div>
                      <dt>{copy.sourceLanguage}</dt>
                      <dd>{lookupState.repository.primaryLanguage || "—"}</dd>
                    </div>
                    <div>
                      <dt>{copy.sourceTopics}</dt>
                      <dd>{lookupState.repository.topics.length ? lookupState.repository.topics.join(", ") : "—"}</dd>
                    </div>
                  </dl>
                  {/* README là nguồn tham khảo riêng, không đi vào bản nháp hoặc CvDocument. */}
                  <GitHubReadmePreview
                    content={
                      lookupState.repository.readme.status === "available"
                        ? lookupState.repository.readme.content
                        : null
                    }
                    repositoryUrl={lookupState.repository.htmlUrl}
                    warning={getReadmeWarning(lookupState.repository)}
                  />
                </section>

                {draft ? (
                  <section className={styles.githubImportDraft} aria-labelledby={`${titleId}-draft`}>
                    <div className={styles.githubImportSectionHeading}>
                      <h4 id={`${titleId}-draft`}>{copy.draftTitle}</h4>
                      <p>{copy.draftDescription}</p>
                    </div>
                    <label className={styles.githubImportField}>
                      <span>{copy.draftName}</span>
                      <input
                        className={styles.textInput}
                        value={draft.name}
                          required
                          aria-required="true"
                        maxLength={200}
                        placeholder={copy.draftNamePlaceholder}
                        onChange={(event) => updateDraft("name", event.currentTarget.value)}
                      />
                        {!draft.name.trim() ? (
                          <span className={styles.githubImportFieldError}>{copy.nameRequired}</span>
                        ) : null}
                    </label>
                    <label className={styles.githubImportField}>
                      <span>{copy.draftTechnologies}</span>
                      <input
                        className={styles.textInput}
                        value={draft.technologies}
                        maxLength={500}
                        placeholder={copy.draftTechnologiesPlaceholder}
                        onChange={(event) => updateDraft("technologies", event.currentTarget.value)}
                      />
                    </label>
                    <label className={styles.githubImportField}>
                      <span>{copy.draftContribution}</span>
                      {/* Mô tả draft dài vẫn hiển thị đủ khi người dùng kiểm tra nội dung trước khi thêm. */}
                      <AutoResizeTextarea
                        className={styles.textArea}
                        value={draft.description}
                          required
                          aria-required="true"
                        maxLength={4_000}
                        rows={4}
                        placeholder={copy.draftContributionPlaceholder}
                        onValueChange={(value) => updateDraft("description", value)}
                      />
                        {!draft.description.trim() ? (
                          <span className={styles.githubImportFieldError}>
                            {copy.contributionRequired}
                          </span>
                        ) : null}
                    </label>
                    <p className={styles.githubImportContributionNotice}>{copy.contributionNotice}</p>
                    <label className={styles.githubImportCheckbox}>
                      <input
                        type="checkbox"
                        checked={contributionConfirmed}
                        disabled={!draft.name.trim() || !draft.description.trim()}
                        onChange={(event) => setContributionConfirmed(event.currentTarget.checked)}
                      />
                      <span>{copy.contributionConfirm}</span>
                    </label>
                  </section>
                ) : null}
              </div>
            </>
          ) : null}
        </div>

        <footer className={styles.githubImportActions}>
          <button
            className={styles.dashboardSecondaryButton}
            type="button"
            onClick={() => {
              controller.cancel();
              onClose();
            }}
          >
            {copy.cancel}
          </button>
          <button
            className={styles.dashboardPrimaryButton}
            type="button"
            disabled={!canAddProject}
            onClick={handleAddProject}
          >
            {copy.add}
          </button>
        </footer>
      </section>
    </div>
  );
}
