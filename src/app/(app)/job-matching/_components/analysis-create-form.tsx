"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  FileText,
  FileUp,
  Sparkles,
  X,
} from "lucide-react";
import { useJobMatchingTasks } from "@/components/job-matching/background-tasks-provider";
import {
  fetchUploadedCvBlob,
  formatJobMatchingError,
  uploadCvPdf,
  validatePdfFile,
} from "../_lib/job-matching-api";
import type {
  PersistenceMode,
  UploadedCvItem,
  UploadedCvResponse,
} from "../_lib/job-matching-types";
import { formatDateTimeVi, jobMatchingContent } from "../_content/vi";
import s from "../job-matching.module.css";
import { AiProgressBanner } from "./ai-progress-banner";
import { PdfDropzone } from "./pdf-dropzone";
import { PdfPreviewPanel } from "./pdf-preview-panel";

interface AnalysisCreateFormProps {
  savedCvs: UploadedCvItem[];
  onCvUploaded: (uploaded: UploadedCvResponse) => void;
  onTaskQueued: (taskId: string) => void;
  onAuthError: () => void;
}

// Rút một dòng ngắn từ nội dung JD làm tên tạm hiển thị ở hàng tiến trình khi chưa nhập tiêu đề.
function deriveFallbackJdTitle(
  jdMode: "text" | "pdf",
  jdText: string,
  jdFile: File | null,
): string {
  if (jdMode === "pdf") {
    return jdFile?.name || jobMatchingContent.untitledJob;
  }
  const firstLine = jdText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean);
  if (!firstLine) return jobMatchingContent.untitledJob;
  return firstLine.length > 72 ? `${firstLine.slice(0, 72)}…` : firstLine;
}

/**
 * Màn hình JM-F01: Chọn CV (từ kho đã tải lên hoặc tải tệp PDF mới) và nhập JD (dán chữ hoặc tệp PDF).
 *
 * Khi bấm gửi, yêu cầu phân tích & chấm điểm trực tiếp được đưa vào hàng xử lý nền (`JobMatchingTasksProvider`)
 * ở cột trái; form mở khóa ngay để người dùng có thể tiếp tục dán job khác, xem phiên cũ hoặc chuyển trang.
 */
export function AnalysisCreateForm({
  savedCvs,
  onCvUploaded,
  onTaskQueued,
  onAuthError,
}: AnalysisCreateFormProps) {
  const c = jobMatchingContent.create;
  const p = jobMatchingContent.progress;
  const q = jobMatchingContent.processQueue;
  const { startCreateTask } = useJobMatchingTasks();

  // Chỉ ghi đè chế độ chọn CV khi người dùng chủ động bấm; mặc định tự theo kho CV vừa tải về.
  const [cvModeOverride, setCvModeOverride] = useState<
    "saved" | "upload" | null
  >(null);
  const cvMode = cvModeOverride ?? (savedCvs.length > 0 ? "saved" : "upload");

  const [selectedCvId, setSelectedCvId] = useState<string>(
    savedCvs[0]?.id ?? "",
  );
  const [directCvFile, setDirectCvFile] = useState<File | null>(null);
  const [libraryFile, setLibraryFile] = useState<File | null>(null);
  const [uploadedPreview, setUploadedPreview] =
    useState<UploadedCvResponse | null>(null);

  const [jdMode, setJdMode] = useState<"text" | "pdf">("text");
  const [jdText, setJdText] = useState("");
  const [jdFile, setJdFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [company, setCompany] = useState("");
  // Cho phép người dùng chọn giữ lại PDF/lịch sử hay chạy ở chế độ riêng tư nhanh hơn.
  const [persistenceMode, setPersistenceMode] =
    useState<PersistenceMode>("full");

  const [uploadingCv, setUploadingCv] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);
  const [queuedNotice, setQueuedNotice] = useState<{
    taskId: string;
    jdTitle: string;
  } | null>(null);

  // Quản lý bộ nhớ cache blob URL cho tính năng xem trước CV đã lưu theo yêu cầu người dùng.
  const [savedPreviewUrls, setSavedPreviewUrls] = useState<
    Record<string, string>
  >({});
  const savedPreviewUrlsRef = useRef<Record<string, string>>({});
  const [savedPreviewExpandedId, setSavedPreviewExpandedId] = useState<
    string | null
  >(null);
  const [savedPreviewLoadingId, setSavedPreviewLoadingId] = useState<
    string | null
  >(null);
  const [savedPreviewError, setSavedPreviewError] = useState<{
    cvId: string;
    message: string;
  } | null>(null);
  const savedPreviewAbortRef = useRef<AbortController | null>(null);

  const errorRef = useRef<HTMLDivElement | null>(null);

  // Thu hồi toàn bộ blob URL xem trước và hủy tải dở khi rời màn hình tạo phiên phân tích.
  useEffect(() => {
    const urlsRef = savedPreviewUrlsRef;
    const abortRef = savedPreviewAbortRef;
    return () => {
      abortRef.current?.abort();
      for (const url of Object.values(urlsRef.current)) {
        URL.revokeObjectURL(url);
      }
      urlsRef.current = {};
    };
  }, []);

  const effectiveSelectedCvId =
    selectedCvId && savedCvs.some((item) => item.id === selectedCvId)
      ? selectedCvId
      : (savedCvs[0]?.id ?? "");

  const selectedSavedCv =
    savedCvs.find((item) => item.id === effectiveSelectedCvId) ?? null;

  // Hiển thị thông báo lỗi và cuộn mượt tới đầu biểu mẫu để người dùng nhìn thấy ngay.
  function showError(message: string) {
    setErrorMessage(message);
    setQueuedNotice(null);
    requestAnimationFrame(() => {
      errorRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
    });
  }

  // Tải tệp CV PDF từ kho lưu trữ theo nhu cầu để hiển thị khung xem trước trong trình duyệt.
  async function loadSavedCvPreview(cvId: string, forceReload = false) {
    if (!forceReload && savedPreviewUrlsRef.current[cvId]) {
      setSavedPreviewError(null);
      return;
    }

    savedPreviewAbortRef.current?.abort();
    const controller = new AbortController();
    savedPreviewAbortRef.current = controller;
    setSavedPreviewLoadingId(cvId);
    setSavedPreviewError(null);

    try {
      const blob = await fetchUploadedCvBlob(cvId, controller.signal);
      if (controller.signal.aborted) return;

      const prevUrl = savedPreviewUrlsRef.current[cvId];
      if (prevUrl) {
        URL.revokeObjectURL(prevUrl);
      }
      const nextUrl = URL.createObjectURL(blob);
      savedPreviewUrlsRef.current = {
        ...savedPreviewUrlsRef.current,
        [cvId]: nextUrl,
      };
      setSavedPreviewUrls(savedPreviewUrlsRef.current);
    } catch (error) {
      if (
        controller.signal.aborted ||
        (error instanceof DOMException && error.name === "AbortError")
      ) {
        return;
      }
      const formatted = formatJobMatchingError(error);
      setSavedPreviewError({ cvId, message: formatted.message });
      if (formatted.isAuthError) onAuthError();
    } finally {
      if (savedPreviewAbortRef.current === controller) {
        savedPreviewAbortRef.current = null;
      }
      setSavedPreviewLoadingId((curr) => (curr === cvId ? null : curr));
    }
  }

  // Bật/tắt khung xem trước CV đã lưu; chỉ tải nhị phân PDF từ server ở lần mở đầu tiên.
  function handleToggleSavedPreview(cvId: string) {
    if (savedPreviewExpandedId === cvId) {
      savedPreviewAbortRef.current?.abort();
      setSavedPreviewExpandedId(null);
      return;
    }
    setSavedPreviewExpandedId(cvId);
    void loadSavedCvPreview(cvId);
  }

  // Tải riêng một tệp CV PDF vào kho lưu trữ để xem trước nội dung đọc được trước khi đối chiếu.
  async function handleUploadToLibrary() {
    setErrorMessage(null);
    setUploadNotice(null);

    const fileError = validatePdfFile(libraryFile);
    if (fileError || !libraryFile) {
      showError(fileError ?? c.missingCvError);
      return;
    }

    setUploadingCv(true);
    try {
      const uploaded = await uploadCvPdf(libraryFile);
      onCvUploaded(uploaded);
      // Tái sử dụng ngay tệp PDF cục bộ vừa chọn để mở sẵn bản xem trước, tránh tải lại từ server.
      const prevUrl = savedPreviewUrlsRef.current[uploaded.id];
      if (prevUrl) {
        URL.revokeObjectURL(prevUrl);
      }
      const localUrl = URL.createObjectURL(libraryFile);
      savedPreviewUrlsRef.current = {
        ...savedPreviewUrlsRef.current,
        [uploaded.id]: localUrl,
      };
      setSavedPreviewUrls(savedPreviewUrlsRef.current);
      setSavedPreviewExpandedId(uploaded.id);
      setSavedPreviewError(null);

      setUploadedPreview(uploaded);
      setSelectedCvId(uploaded.id);
      setCvModeOverride("saved");
      setLibraryFile(null);
      setUploadNotice(`${c.uploadSuccessPrefix} ${uploaded.filename}`);
    } catch (error) {
      const formatted = formatJobMatchingError(error);
      showError(formatted.message);
      if (formatted.isAuthError) onAuthError();
    } finally {
      setUploadingCv(false);
    }
  }

  // Kiểm tra đủ 1 nguồn CV + 1 nguồn JD rồi đẩy vào hàng xử lý nền, không khóa màn hình chờ.
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (uploadingCv) return;
    setErrorMessage(null);

    if (cvMode === "saved") {
      if (!effectiveSelectedCvId) {
        showError(c.missingCvError);
        return;
      }
    } else {
      const cvErr = validatePdfFile(directCvFile);
      if (cvErr) {
        showError(cvErr);
        return;
      }
    }

    if (jdMode === "text") {
      if (!jdText.trim()) {
        showError(c.missingJdError);
        return;
      }
    } else {
      const jdErr = validatePdfFile(jdFile);
      if (jdErr) {
        showError(jdErr);
        return;
      }
    }

    const trimmedTitle = title.trim();
    const trimmedCompany = company.trim();
    const resolvedJdTitle =
      trimmedTitle || deriveFallbackJdTitle(jdMode, jdText, jdFile);
    const resolvedCvTitle =
      cvMode === "saved"
        ? (selectedSavedCv?.filename ?? "CV đã lưu")
        : (directCvFile?.name ?? "CV PDF mới");

    const taskId = startCreateTask(
      {
        uploadedCvId: cvMode === "saved" ? effectiveSelectedCvId : undefined,
        cvFile: cvMode === "upload" ? directCvFile : undefined,
        jdText: jdMode === "text" ? jdText : undefined,
        jdFile: jdMode === "pdf" ? jdFile : undefined,
        title: trimmedTitle || undefined,
        company: trimmedCompany || undefined,
        persistenceMode,
      },
      {
        jdTitle: resolvedJdTitle,
        jdCompany: trimmedCompany || null,
        cvTitle: resolvedCvTitle,
      },
    );

    // Xóa nhanh phần JD vừa gửi để người dùng tiếp tục dán job khác ngay; giữ nguyên CV đang chọn.
    setJdText("");
    setJdFile(null);
    setTitle("");
    setCompany("");
    if (cvMode === "upload") {
      setDirectCvFile(null);
    }
    setQueuedNotice({ taskId, jdTitle: resolvedJdTitle });
  }

  const cvReadyLabel =
    cvMode === "saved"
      ? selectedSavedCv
        ? selectedSavedCv.filename
        : null
      : directCvFile
        ? directCvFile.name
        : null;

  const trimmedJdLength = jdText.trim().length;
  const jdReadyLabel =
    jdMode === "text"
      ? trimmedJdLength > 0
        ? `JD văn bản (${trimmedJdLength} ${c.jdCharCountSuffix})`
        : null
      : jdFile
        ? jdFile.name
        : null;

  return (
    <form className={s.formStack} onSubmit={handleSubmit}>
      <div>
        <p className={s.sectionLabel}>{c.sectionLabel}</p>
        <h2 className={s.detailTitle}>{c.title}</h2>
        <p className={s.mutedText}>{c.subtitle}</p>
      </div>

      {errorMessage && (
        <div
          ref={errorRef}
          role="alert"
          className={`${s.banner} ${s.toneDanger}`}
        >
          <div className={s.bannerContent}>
            <AlertCircle size={18} aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
        </div>
      )}

      {queuedNotice && (
        <div role="status" className={`${s.banner} ${s.toneSuccess}`}>
          <div className={s.bannerContent}>
            <CheckCircle2 size={18} aria-hidden="true" />
            <span>
              <strong>{queuedNotice.jdTitle}</strong>: {q.queuedSuccessNotice}
            </span>
          </div>
          <button
            type="button"
            className={s.btnSmall}
            onClick={() => onTaskQueued(queuedNotice.taskId)}
          >
            {q.viewQueuedProcess}
          </button>
        </div>
      )}

      {uploadNotice && (
        <div role="status" className={`${s.banner} ${s.toneSuccess}`}>
          <div className={s.bannerContent}>
            <CheckCircle2 size={18} aria-hidden="true" />
            <span>{uploadNotice}</span>
          </div>
        </div>
      )}

      <AiProgressBanner
        active={uploadingCv}
        title={p.uploadingCvTitle}
        description={p.uploadingCvDesc}
      />

      {/* Khối 1: Chọn nguồn CV PDF */}
      <section className={s.card}>
        <h3 className={s.cardTitle}>{c.cvGroupLabel}</h3>

        <div className={s.chipRow} role="group" aria-label={c.cvGroupLabel}>
          <button
            type="button"
            aria-pressed={cvMode === "saved"}
            className={
              cvMode === "saved" ? `${s.chip} ${s.chipActive}` : s.chip
            }
            onClick={() => {
              setCvModeOverride("saved");
              setErrorMessage(null);
            }}
          >
            {c.cvModeSaved} ({savedCvs.length})
          </button>
          <button
            type="button"
            aria-pressed={cvMode === "upload"}
            className={
              cvMode === "upload" ? `${s.chip} ${s.chipActive}` : s.chip
            }
            onClick={() => {
              setCvModeOverride("upload");
              setErrorMessage(null);
            }}
          >
            {c.cvModeUpload}
          </button>
        </div>

        {cvMode === "saved" ? (
          <div className={s.formStack}>
            {savedCvs.length > 0 ? (
              <div className={s.field}>
                <label className={s.label} htmlFor="saved-cv-select">
                  {c.savedCvSelectLabel}
                </label>
                <select
                  id="saved-cv-select"
                  className={s.select}
                  disabled={uploadingCv}
                  value={effectiveSelectedCvId}
                  onChange={(event) => {
                    setSelectedCvId(event.target.value);
                    setSavedPreviewExpandedId(null);
                    setSavedPreviewError(null);
                    setErrorMessage(null);
                  }}
                >
                  {savedCvs.map((cv) => (
                    <option key={cv.id} value={cv.id}>
                      {cv.filename} ({Math.round(cv.fileSizeBytes / 1024)} KB ·{" "}
                      {formatDateTimeVi(cv.createdAt)})
                    </option>
                  ))}
                </select>

                {selectedSavedCv && (
                  <>
                    <div className={s.fileCard}>
                      <div className={s.fileCardMeta}>
                        <FileText size={18} aria-hidden="true" />
                        <div className={s.fileCardText}>
                          <strong className={s.fileCardName}>
                            {selectedSavedCv.filename}
                          </strong>
                          <span className={s.mutedText}>
                            {Math.max(
                              1,
                              Math.round(selectedSavedCv.fileSizeBytes / 1024),
                            )}{" "}
                            KB · {formatDateTimeVi(selectedSavedCv.createdAt)}
                          </span>
                        </div>
                      </div>
                      <div className={s.actionRow}>
                        <button
                          type="button"
                          className={s.btnSmall}
                          aria-expanded={
                            savedPreviewExpandedId === selectedSavedCv.id
                          }
                          onClick={() =>
                            handleToggleSavedPreview(selectedSavedCv.id)
                          }
                        >
                          {savedPreviewExpandedId === selectedSavedCv.id ? (
                            <>
                              <EyeOff size={14} aria-hidden="true" />
                              <span>{c.savedCvHidePreviewButton}</span>
                            </>
                          ) : (
                            <>
                              <Eye size={14} aria-hidden="true" />
                              <span>{c.savedCvPreviewButton}</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>

                    {savedPreviewExpandedId === selectedSavedCv.id && (
                      <PdfPreviewPanel
                        filename={selectedSavedCv.filename}
                        previewUrl={
                          savedPreviewUrls[selectedSavedCv.id] ?? null
                        }
                        expanded
                        loading={savedPreviewLoadingId === selectedSavedCv.id}
                        error={
                          savedPreviewError?.cvId === selectedSavedCv.id
                            ? savedPreviewError.message
                            : null
                        }
                        onToggleExpanded={() =>
                          setSavedPreviewExpandedId(null)
                        }
                        onRetry={() =>
                          void loadSavedCvPreview(selectedSavedCv.id, true)
                        }
                      />
                    )}
                  </>
                )}
              </div>
            ) : (
              <p className={s.mutedText}>{c.noSavedCvs}</p>
            )}

            <div className={s.fileBox}>
              <PdfDropzone
                id="library-cv-file"
                label={c.uploadToLibraryTitle}
                file={libraryFile}
                disabled={uploadingCv}
                showPreview
                defaultPreviewOpen={false}
                onFileChange={(file) => {
                  setLibraryFile(file);
                  setErrorMessage(null);
                }}
              />
              <div className={s.actionRow}>
                <button
                  type="button"
                  className={s.btnSecondary}
                  disabled={uploadingCv || !libraryFile}
                  onClick={handleUploadToLibrary}
                >
                  <FileUp size={16} aria-hidden="true" />
                  {uploadingCv ? c.uploadingCv : c.uploadToLibraryButton}
                </button>
              </div>
            </div>
          </div>
        ) : (
          <PdfDropzone
            id="direct-cv-file"
            label={c.cvDirectFileLabel}
            file={directCvFile}
            disabled={uploadingCv}
            showPreview
            onFileChange={(file) => {
              setDirectCvFile(file);
              setErrorMessage(null);
            }}
          />
        )}

        {uploadedPreview && (
          <div>
            <p className={s.label}>
              {c.cvPreviewTitle} ({uploadedPreview.pageCount} trang ·{" "}
              {uploadedPreview.charCount} {c.jdCharCountSuffix})
            </p>
            <div className={s.previewBox}>
              {uploadedPreview.extractedTextPreview}
            </div>
          </div>
        )}
      </section>

      {/* Khối 2: Nhập hoặc tải tệp JD */}
      <section className={s.card}>
        <h3 className={s.cardTitle}>{c.jdGroupLabel}</h3>

        <div className={s.chipRow} role="group" aria-label={c.jdGroupLabel}>
          <button
            type="button"
            aria-pressed={jdMode === "text"}
            className={
              jdMode === "text" ? `${s.chip} ${s.chipActive}` : s.chip
            }
            onClick={() => {
              setJdMode("text");
              setErrorMessage(null);
            }}
          >
            {c.jdModeText}
          </button>
          <button
            type="button"
            aria-pressed={jdMode === "pdf"}
            className={jdMode === "pdf" ? `${s.chip} ${s.chipActive}` : s.chip}
            onClick={() => {
              setJdMode("pdf");
              setErrorMessage(null);
            }}
          >
            {c.jdModePdf}
          </button>
        </div>

        <div className={s.fieldRow}>
          <div className={s.field}>
            <label className={s.label} htmlFor="jd-title-input">
              {c.titleLabel}
            </label>
            <input
              id="jd-title-input"
              type="text"
              className={s.input}
              maxLength={500}
              placeholder={c.titlePlaceholder}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
          </div>
          <div className={s.field}>
            <label className={s.label} htmlFor="jd-company-input">
              {c.companyLabel}
            </label>
            <input
              id="jd-company-input"
              type="text"
              className={s.input}
              maxLength={255}
              placeholder={c.companyPlaceholder}
              value={company}
              onChange={(event) => setCompany(event.target.value)}
            />
          </div>
        </div>

        {jdMode === "text" ? (
          <div className={s.field}>
            <label className={s.label} htmlFor="jd-raw-textarea">
              {c.jdTextLabel}
            </label>
            <textarea
              id="jd-raw-textarea"
              className={s.textarea}
              placeholder={c.jdTextPlaceholder}
              value={jdText}
              onChange={(event) => {
                setJdText(event.target.value);
                setErrorMessage(null);
              }}
            />
            <div className={s.charCountRow}>
              <span className={s.mutedText}>
                {jdText.length} {c.jdCharCountSuffix}
              </span>
              {jdText.length > 0 && (
                <button
                  type="button"
                  className={s.btnSmall}
                  onClick={() => {
                    setJdText("");
                    setErrorMessage(null);
                  }}
                >
                  <X size={14} aria-hidden="true" />
                  {c.clearJdText}
                </button>
              )}
            </div>
          </div>
        ) : (
          <PdfDropzone
            id="jd-pdf-file"
            label={c.jdFileLabel}
            file={jdFile}
            onFileChange={(file) => {
              setJdFile(file);
              setErrorMessage(null);
            }}
          />
        )}
      </section>

      {/* Khối 3: Tùy chọn quyền riêng tư và lưu trữ tệp PDF / DB */}
      <section className={s.card}>
        <h3 className={s.cardTitle}>{c.privacyGroupLabel}</h3>

        <div
          className={s.chipRow}
          role="group"
          aria-label={c.privacyGroupLabel}
        >
          <button
            type="button"
            aria-pressed={persistenceMode === "full"}
            className={
              persistenceMode === "full" ? `${s.chip} ${s.chipActive}` : s.chip
            }
            onClick={() => setPersistenceMode("full")}
          >
            {c.privacyModeFull}
          </button>
          <button
            type="button"
            aria-pressed={persistenceMode === "result_only"}
            className={
              persistenceMode === "result_only"
                ? `${s.chip} ${s.chipActive}`
                : s.chip
            }
            onClick={() => setPersistenceMode("result_only")}
          >
            {c.privacyModeResultOnly}
          </button>
          <button
            type="button"
            aria-pressed={persistenceMode === "none"}
            className={
              persistenceMode === "none" ? `${s.chip} ${s.chipActive}` : s.chip
            }
            onClick={() => setPersistenceMode("none")}
          >
            {c.privacyModeNone}
          </button>
        </div>

        <p className={s.mutedText}>
          {persistenceMode === "full"
            ? c.privacyDescFull
            : persistenceMode === "result_only"
              ? c.privacyDescResultOnly
              : c.privacyDescNone}
        </p>
      </section>

      {/* Tóm tắt trạng thái sẵn sàng đầu vào ngay trước nút đưa vào hàng xử lý nền */}
      <div className={s.readinessRow}>
        <span>
          <strong>{c.readinessPrefix}</strong>{" "}
          {cvReadyLabel ?? c.readinessCvMissing} ·{" "}
          {jdReadyLabel ?? c.readinessJdMissing}
        </span>
      </div>

      <div className={s.actionRow}>
        <button
          type="submit"
          className={s.btnThermal}
          disabled={uploadingCv}
        >
          <Sparkles size={16} aria-hidden="true" />
          {c.submitButton}
        </button>
      </div>
    </form>
  );
}
