"use client";

import {
  AlertCircle,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Eye,
  Loader2,
  RotateCcw,
} from "lucide-react";
import { jobMatchingContent } from "../_content/vi";
import s from "../job-matching.module.css";

interface PdfPreviewPanelProps {
  filename: string;
  previewUrl: string | null;
  expanded: boolean;
  loading?: boolean;
  error?: string | null;
  onToggleExpanded: () => void;
  onRetry?: () => void;
}

/**
 * Khung xem trước (overview) nội dung tệp CV PDF ngay trong bước chọn nguồn CV,
 * giúp người dùng kiểm tra nhanh đã chọn đúng tệp CV trước khi gửi AI phân tích.
 */
export function PdfPreviewPanel({
  filename,
  previewUrl,
  expanded,
  loading = false,
  error = null,
  onToggleExpanded,
  onRetry,
}: PdfPreviewPanelProps) {
  const c = jobMatchingContent.create;

  return (
    <div className={s.pdfPreviewPanel}>
      <div className={s.pdfPreviewHeader}>
        <div className={s.pdfPreviewHeading}>
          <Eye size={16} aria-hidden="true" />
          <span>{c.pdfOverviewLabel}</span>
        </div>

        <div className={s.actionRow}>
          {previewUrl && (
            <a
              href={previewUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={s.btnSmall}
            >
              <ExternalLink size={14} aria-hidden="true" />
              <span>{c.pdfOverviewOpenNewTab}</span>
            </a>
          )}
          <button
            type="button"
            className={s.btnSmall}
            aria-expanded={expanded}
            onClick={onToggleExpanded}
          >
            {expanded ? (
              <>
                <ChevronUp size={14} aria-hidden="true" />
                <span>{c.pdfOverviewToggleHide}</span>
              </>
            ) : (
              <>
                <ChevronDown size={14} aria-hidden="true" />
                <span>{c.pdfOverviewToggleShow}</span>
              </>
            )}
          </button>
        </div>
      </div>

      {expanded && (
        <>
          {loading ? (
            <div role="status" className={s.pdfPreviewState}>
              <Loader2 size={16} className={s.spinner} aria-hidden="true" />
              <span>{c.pdfOverviewLoading}</span>
            </div>
          ) : error ? (
            <div role="alert" className={s.pdfPreviewState}>
              <AlertCircle size={16} aria-hidden="true" />
              <span>{error}</span>
              {onRetry && (
                <button
                  type="button"
                  className={s.btnSmall}
                  onClick={onRetry}
                >
                  <RotateCcw size={14} aria-hidden="true" />
                  <span>{c.pdfOverviewRetry}</span>
                </button>
              )}
            </div>
          ) : previewUrl ? (
            <>
              <iframe
                src={`${previewUrl}#toolbar=0&navpanes=0&view=FitH`}
                title={`${c.pdfOverviewIframeTitlePrefix} ${filename}`}
                className={s.pdfPreviewFrame}
              />
              <p className={s.pdfPreviewFooter}>{c.pdfOverviewFallbackNote}</p>
            </>
          ) : null}
        </>
      )}
    </div>
  );
}
