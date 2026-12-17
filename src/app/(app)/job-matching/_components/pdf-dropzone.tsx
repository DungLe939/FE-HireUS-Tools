"use client";

import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { AlertCircle, FileText, FileUp, X } from "lucide-react";
import { validatePdfFile } from "../_lib/job-matching-api";
import s from "../job-matching.module.css";
import { PdfPreviewPanel } from "./pdf-preview-panel";

interface PdfDropzoneProps {
  id: string;
  label: string;
  hint?: string;
  file: File | null;
  disabled?: boolean;
  externalError?: string | null;
  showPreview?: boolean;
  defaultPreviewOpen?: boolean;
  onFileChange: (file: File | null) => void;
}

// Định dạng dung lượng tệp sang KB hoặc MB dễ đọc cho người dùng.
function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/**
 * Vùng kéo-thả hoặc chọn tệp PDF có kiểm tra định dạng/dung lượng ngay tại trình duyệt
 * và hiển thị thẻ tệp đã chọn kèm nút gỡ bỏ.
 */
export function PdfDropzone({
  id,
  label,
  hint = "Hỗ trợ kéo-thả hoặc chọn tệp .pdf tối đa 10 MB",
  file,
  disabled = false,
  externalError = null,
  showPreview = false,
  defaultPreviewOpen = true,
  onFileChange,
}: PdfDropzoneProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  // Lưu object URL của tệp đang chọn theo từng File object để xem trước tức thì không cần gọi API.
  const [previewEntry, setPreviewEntry] = useState<{
    file: File;
    url: string;
  } | null>(null);
  const previewRef = useRef<{ file: File; url: string } | null>(null);
  const [previewExpanded, setPreviewExpanded] = useState(defaultPreviewOpen);

  // Dọn dẹp object URL cuối cùng khi component bị hủy để tránh rò rỉ bộ nhớ trình duyệt.
  useEffect(() => {
    return () => {
      if (previewRef.current) {
        URL.revokeObjectURL(previewRef.current.url);
        previewRef.current = null;
      }
    };
  }, []);

  const visibleError = localError ?? externalError;
  const activePreviewUrl =
    showPreview && file && previewEntry?.file === file
      ? previewEntry.url
      : null;

  // Cập nhật hoặc giải phóng blob URL xem trước đồng bộ với thao tác chọn/gỡ tệp của người dùng.
  function syncPreviewForFile(nextFile: File | null) {
    if (previewRef.current) {
      URL.revokeObjectURL(previewRef.current.url);
      previewRef.current = null;
    }
    if (nextFile && showPreview) {
      const nextEntry = {
        file: nextFile,
        url: URL.createObjectURL(nextFile),
      };
      previewRef.current = nextEntry;
      setPreviewEntry(nextEntry);
      setPreviewExpanded(defaultPreviewOpen);
    } else {
      setPreviewEntry(null);
    }
  }

  // Xác thực tệp PDF ngay lúc người dùng chọn hoặc thả vào vùng dropzone.
  function applyCandidate(candidate: File | null) {
    if (!candidate) return;
    const validationError = validatePdfFile(candidate);
    if (validationError) {
      setLocalError(validationError);
      if (inputRef.current) {
        inputRef.current.value = "";
      }
      return;
    }
    setLocalError(null);
    syncPreviewForFile(candidate);
    onFileChange(candidate);
  }

  function handleInputChange(event: ChangeEvent<HTMLInputElement>) {
    const picked = event.target.files?.[0] ?? null;
    applyCandidate(picked);
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    if (disabled) return;
    setDragging(true);
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    if (disabled) return;
    const dropped = event.dataTransfer.files?.[0] ?? null;
    applyCandidate(dropped);
  }

  // Xóa tệp hiện tại và reset giá trị input để có thể chọn lại cùng một tệp nếu cần.
  function handleClearFile() {
    setLocalError(null);
    syncPreviewForFile(null);
    if (inputRef.current) {
      inputRef.current.value = "";
    }
    onFileChange(null);
  }

  const dropzoneClass = [
    s.dropzone,
    dragging ? s.dropzoneActive : "",
    visibleError ? s.dropzoneError : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={s.field}>
      <label className={s.label} htmlFor={id}>
        {label}
      </label>

      <input
        ref={inputRef}
        id={id}
        type="file"
        accept=".pdf,application/pdf"
        disabled={disabled}
        onChange={handleInputChange}
        className={s.srOnlyInput}
      />

      {file ? (
        <div
          className={s.fileCard}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          <div className={s.fileCardMeta}>
            <FileText size={18} aria-hidden="true" />
            <div className={s.fileCardText}>
              <strong className={s.fileCardName}>{file.name}</strong>
              <span className={s.mutedText}>{formatFileSize(file.size)}</span>
            </div>
          </div>
          <div className={s.actionRow}>
            <button
              type="button"
              className={s.btnSmall}
              disabled={disabled}
              onClick={() => inputRef.current?.click()}
            >
              Đổi tệp
            </button>
            <button
              type="button"
              className={s.iconBtn}
              disabled={disabled}
              aria-label={`Gỡ tệp ${file.name}`}
              title={`Gỡ tệp ${file.name}`}
              onClick={handleClearFile}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : (
        <div
          className={dropzoneClass}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          <FileUp size={20} aria-hidden="true" />
          <div className={s.fileCardText}>
            <p className={s.bodyText}>{hint}</p>
          </div>
          <button
            type="button"
            className={s.btnSecondary}
            disabled={disabled}
            onClick={() => inputRef.current?.click()}
          >
            Chọn tệp PDF
          </button>
        </div>
      )}

      {showPreview && file && activePreviewUrl && (
        <PdfPreviewPanel
          filename={file.name}
          previewUrl={activePreviewUrl}
          expanded={previewExpanded}
          onToggleExpanded={() => setPreviewExpanded((prev) => !prev)}
        />
      )}

      {visibleError && (
        <p role="alert" className={s.inlineErrorText}>
          <AlertCircle size={14} aria-hidden="true" />
          <span>{visibleError}</span>
        </p>
      )}
    </div>
  );
}
