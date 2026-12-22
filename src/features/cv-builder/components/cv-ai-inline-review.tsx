"use client";

import { AutoResizeTextarea } from "@/features/cv-builder/components/auto-resize-textarea";
import type { CvAiInlineSuggestion } from "@/features/cv-builder/lib/cv-ai-assistant";
import { cvBuilderMessages } from "@/features/cv-builder/i18n/vi";
import styles from "@/features/cv-builder/styles/cv-builder.module.css";

interface CvAiInlineReviewProps {
  suggestion: CvAiInlineSuggestion;
  isStale: boolean;
  onEdit: (id: string, value: string) => void;
  onAccept: (id: string) => void;
  onDismiss: (id: string) => void;
  onUndo: (id: string) => void;
}

/** So sánh giá trị gốc và đề xuất ngay dưới field, chỉ cập nhật CV sau nút Chấp nhận. */
export function CvAiInlineReview({
  suggestion,
  isStale,
  onEdit,
  onAccept,
  onDismiss,
  onUndo,
}: CvAiInlineReviewProps) {
  const messages = cvBuilderMessages.aiAssistant;
  const canReview = suggestion.status === "pending" || suggestion.status === "stale";

  return (
    <section
      className={styles.aiInlineReview}
      id={`ai-review-${suggestion.id}`}
      aria-labelledby={`ai-review-heading-${suggestion.id}`}
    >
      <h4 className={styles.aiInlineReviewHeading} id={`ai-review-heading-${suggestion.id}`}>
        {messages.reviewHeading}
      </h4>

      {canReview ? (
        <>
          <div className={`${styles.aiInlineValue} ${styles.aiInlineCurrent}`}>
            <div className={styles.aiInlineLabel}>
              <span className={styles.aiInlineMarker} aria-hidden="true">−</span>
              <strong>{isStale ? messages.originalAtRequest : messages.original}</strong>
            </div>
            <p className={styles.aiInlineText}>
              {suggestion.target.sourceText || messages.emptySource}
            </p>
          </div>

          <div className={`${styles.aiInlineValue} ${styles.aiInlineProposed}`}>
            <label className={styles.aiInlineLabel} htmlFor={`ai-review-proposal-${suggestion.id}`}>
              <span className={styles.aiInlineMarker} aria-hidden="true">+</span>
              <strong>{messages.proposedText}</strong>
            </label>
            <AutoResizeTextarea
              id={`ai-review-proposal-${suggestion.id}`}
              className={styles.aiInlineProposal}
              value={suggestion.editedText}
              rows={3}
              aria-describedby={`ai-review-help-${suggestion.id}`}
              onValueChange={(value) => onEdit(suggestion.id, value)}
            />
            <span className={styles.srOnly} id={`ai-review-help-${suggestion.id}`}>
              {messages.proposalHelp}
            </span>
          </div>

          {isStale || suggestion.status === "stale" ? (
            <p className={styles.aiInlineStale} role="alert">
              {suggestion.notice ?? messages.sourceChanged}
            </p>
          ) : null}

          <div className={styles.aiInlineActions}>
            <button
              className={styles.aiAssistantSecondaryButton}
              type="button"
              onClick={() => onDismiss(suggestion.id)}
            >
              {messages.dismiss}
            </button>
            <button
              className={styles.aiInlineAccept}
              type="button"
              disabled={isStale || suggestion.status === "stale" || !suggestion.editedText.trim()}
              onClick={() => onAccept(suggestion.id)}
            >
              {messages.applySuggestion}
            </button>
          </div>
        </>
      ) : null}

      {suggestion.status === "applied" ? (
        <div className={styles.aiInlineResolved} role="status">
          <p>{suggestion.notice ?? messages.applied}</p>
          <button
            className={styles.aiAssistantSecondaryButton}
            type="button"
            disabled={!suggestion.undoFingerprint}
            onClick={() => onUndo(suggestion.id)}
          >
            {messages.undo}
          </button>
        </div>
      ) : null}

      {suggestion.status === "dismissed" ? (
        <p className={styles.aiInlineResolved} role="status">{messages.dismissed}</p>
      ) : null}

      {suggestion.status === "undone" ? (
        <p className={styles.aiInlineResolved} role="status">
          {suggestion.notice ?? messages.undone}
        </p>
      ) : null}
    </section>
  );
}
