"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Copy,
  Sparkles,
} from "lucide-react";
import { useJobMatchingTasks } from "@/components/job-matching/background-tasks-provider";
import type {
  AnalysisDetailResponse,
  CapabilityStatus,
  ImportanceLevel,
  SkillGapRecommendation,
} from "../_lib/job-matching-types";
import {
  CAPABILITY_STATUS_OPTIONS,
  formatFulfillmentPercent,
  GENERATION_STATUS_LABELS,
  IMPORTANCE_LABELS,
  jobMatchingContent,
  REQUIREMENT_CATEGORY_LABELS,
} from "../_content/vi";
import s from "../job-matching.module.css";
import { AiProgressBanner } from "./ai-progress-banner";

interface SkillGapDraft {
  capabilityStatus: CapabilityStatus;
  userConfirmedContext: string;
}

interface SkillGapPanelProps {
  detail: AnalysisDetailResponse;
}

const IMPORTANCE_ORDER: Record<ImportanceLevel, number> = {
  required: 0,
  preferred: 1,
  unspecified: 2,
};

/**
 * Màn hình JM-F04: Xác nhận tình trạng năng lực thực tế (UC-JM-03) và xem gợi ý cải thiện CV
 * hoặc lộ trình học tập kèm tài liệu có nguồn.
 *
 * Khi bấm tạo/cập nhật gợi ý, tác vụ chạy ở hàng xử lý nền (`JobMatchingTasksProvider`)
 * nên người dùng có thể tự do xem phiên khác hoặc chuyển trang trong lúc chờ.
 */
export function SkillGapPanel({ detail }: SkillGapPanelProps) {
  const c = jobMatchingContent.skillGap;
  const p = jobMatchingContent.progress;
  const q = jobMatchingContent.processQueue;
  const { startSkillGapTask, getActiveTaskForAnalysis } = useJobMatchingTasks();

  // Lấy toàn bộ yêu cầu chưa đạt mức 100%, ưu tiên yêu cầu bắt buộc lên trước (FR-JM-19).
  const gapRequirements = useMemo(() => {
    return detail.requirements
      .filter((req) => req.fulfillment === null || req.fulfillment < 1)
      .slice()
      .sort(
        (a, b) =>
          IMPORTANCE_ORDER[a.importance] - IMPORTANCE_ORDER[b.importance] ||
          a.sortOrder - b.sortOrder,
      );
  }, [detail.requirements]);

  const recommendationByReqId = useMemo(() => {
    const map = new Map<string, SkillGapRecommendation>();
    for (const rec of detail.recommendations) {
      map.set(rec.requirementItemId, rec);
    }
    return map;
  }, [detail.recommendations]);

  const [drafts, setDrafts] = useState<Record<string, SkillGapDraft>>(() => {
    const initial: Record<string, SkillGapDraft> = {};
    for (const rec of detail.recommendations) {
      initial[rec.requirementItemId] = {
        capabilityStatus: rec.capabilityStatus,
        userConfirmedContext: rec.userConfirmedContext ?? "",
      };
    }
    return initial;
  });

  const [copiedReqId, setCopiedReqId] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  const activeTask = getActiveTaskForAnalysis(detail.id);
  const isGeneratingBackground = activeTask?.kind === "skillGap";

  // Dọn timer thông báo sao chép khi component unmount.
  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  function getDraft(requirementId: string): SkillGapDraft {
    return (
      drafts[requirementId] ?? {
        capabilityStatus: "undetermined",
        userConfirmedContext: "",
      }
    );
  }

  function updateDraft(requirementId: string, patch: Partial<SkillGapDraft>) {
    setDrafts((prev) => {
      const current = prev[requirementId] ?? {
        capabilityStatus: "undetermined" as CapabilityStatus,
        userConfirmedContext: "",
      };
      return {
        ...prev,
        [requirementId]: { ...current, ...patch },
      };
    });
  }

  // Đếm số mục đã được người dùng phân loại tình trạng năng lực thực tế và số mục đang lỗi.
  const classifiedCount = gapRequirements.filter(
    (req) => getDraft(req.id).capabilityStatus !== "undetermined",
  ).length;
  const failedCount = detail.recommendations.filter(
    (rec) => rec.generationStatus === "failed",
  ).length;

  // Sao chép nhanh gợi ý trình bày CV vào clipboard để dán sang trình soạn CV.
  async function handleCopyAdvice(reqId: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedReqId(reqId);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedReqId(null);
      }, 2000);
    } catch {
      // Bỏ qua lặng lẽ nếu trình duyệt hạn chế quyền clipboard.
    }
  }

  // Đẩy tác vụ tạo/cập nhật gợi ý Skill Gap sang hàng xử lý nền.
  function handleGenerate() {
    if (isGeneratingBackground || detail.status !== "matched") return;

    const confirmations = gapRequirements.map((req) => {
      const draft = getDraft(req.id);
      return {
        requirementId: req.id,
        capabilityStatus: draft.capabilityStatus,
        userConfirmedContext: draft.userConfirmedContext.trim() || null,
      };
    });

    startSkillGapTask(detail, { confirmations });
  }

  if (detail.status !== "matched") {
    return (
      <div className={s.emptyState}>
        <p className={s.mutedText}>{jobMatchingContent.result.emptyResult}</p>
      </div>
    );
  }

  if (gapRequirements.length === 0) {
    return (
      <div className={`${s.banner} ${s.toneSuccess}`}>
        <div className={s.bannerContent}>
          <CheckCircle2 size={18} aria-hidden="true" />
          <div>
            <strong>{c.noGapsTitle}</strong>
            <p className={s.bodyText}>{c.noGapsDesc}</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={s.formStack}>
      <div>
        <p className={s.sectionLabel}>{c.sectionLabel}</p>
        <h3 className={s.cardTitle}>{c.title}</h3>
        <p className={s.mutedText}>{c.subtitle}</p>
      </div>

      <AiProgressBanner
        active={isGeneratingBackground}
        title={p.skillGapTitle}
        description={q.backgroundRunningNotice}
      />

      {detail.recommendations.length === 0 && !isGeneratingBackground && (
        <p className={s.mutedText}>{c.emptyPromptHint}</p>
      )}

      <div className={s.reqList}>
        {gapRequirements.map((req) => {
          const draft = getDraft(req.id);
          const rec = recommendationByReqId.get(req.id);

          return (
            <article key={req.id} className={s.card}>
              <div className={s.reqCardTop}>
                <div>
                  <h4 className={s.cardTitle}>{req.displayLabel}</h4>
                  <div className={s.chipRow}>
                    <span className={s.tagChip}>
                      {REQUIREMENT_CATEGORY_LABELS[req.category]}
                    </span>
                    <span className={`${s.badge} ${s.toneNeutral}`}>
                      {IMPORTANCE_LABELS[req.importance]}
                    </span>
                    <span className={`${s.badge} ${s.toneWarning}`}>
                      Đang đạt: {formatFulfillmentPercent(req.fulfillment)}
                    </span>
                  </div>
                </div>

                {rec && (
                  <span
                    className={`${s.badge} ${
                      rec.generationStatus === "completed"
                        ? s.toneSuccess
                        : rec.generationStatus === "failed"
                          ? s.toneDanger
                          : s.toneNeutral
                    }`}
                  >
                    {GENERATION_STATUS_LABELS[rec.generationStatus]}
                  </span>
                )}
              </div>

              {/* Nhóm 3 nút bấm một chạm chọn tình trạng năng lực (UC-JM-03) */}
              <div className={s.field}>
                <span className={s.label}>{c.capabilityLabel}</span>
                <div
                  className={s.segmentedGroup}
                  role="group"
                  aria-label={`${c.capabilityLabel}: ${req.displayLabel}`}
                >
                  {CAPABILITY_STATUS_OPTIONS.map((opt) => {
                    const active = draft.capabilityStatus === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={active}
                        disabled={isGeneratingBackground}
                        className={`${s.segmentedBtn} ${
                          active ? s.segmentedBtnActive : ""
                        }`}
                        onClick={() =>
                          updateDraft(req.id, { capabilityStatus: opt.value })
                        }
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className={s.field}>
                <label className={s.label} htmlFor={`sg-ctx-${req.id}`}>
                  {c.contextLabel}
                </label>
                <textarea
                  id={`sg-ctx-${req.id}`}
                  className={s.textareaSmall}
                  maxLength={2000}
                  disabled={isGeneratingBackground}
                  placeholder={c.contextPlaceholder}
                  value={draft.userConfirmedContext}
                  onChange={(event) =>
                    updateDraft(req.id, {
                      userConfirmedContext: event.target.value,
                    })
                  }
                />
                <span className={s.mutedText}>
                  {draft.userConfirmedContext.length} / 2000
                </span>
              </div>

              {rec && (
                <div className={s.formStack}>
                  {rec.profileEvidenceNote && (
                    <p className={s.mutedText}>
                      <strong>{c.profileNotePrefix}</strong>{" "}
                      {rec.profileEvidenceNote}
                    </p>
                  )}

                  {rec.generationStatus === "failed" && rec.errorMessage && (
                    <div role="alert" className={`${s.banner} ${s.toneDanger}`}>
                      <div className={s.bannerContent}>
                        <AlertCircle size={18} aria-hidden="true" />
                        <span>
                          {c.itemFailedPrefix} {rec.errorMessage}
                        </span>
                      </div>
                    </div>
                  )}

                  {rec.cvPresentationAdvice && (
                    <div className={s.evidenceItem}>
                      <div className={s.reqCardTop}>
                        <strong>{c.cvAdviceTitle}</strong>
                        <button
                          type="button"
                          className={s.copyBtn}
                          onClick={() =>
                            void handleCopyAdvice(
                              req.id,
                              rec.cvPresentationAdvice ?? "",
                            )
                          }
                        >
                          {copiedReqId === req.id ? (
                            <Check size={13} aria-hidden="true" />
                          ) : (
                            <Copy size={13} aria-hidden="true" />
                          )}
                          {copiedReqId === req.id ? c.copiedAdvice : c.copyAdvice}
                        </button>
                      </div>
                      <p className={s.bodyText}>{rec.cvPresentationAdvice}</p>
                    </div>
                  )}

                  {rec.learningPlanAdvice && (
                    <div className={s.evidenceItem}>
                      <strong>{c.learningAdviceTitle}</strong>
                      <p className={s.bodyText}>{rec.learningPlanAdvice}</p>
                    </div>
                  )}

                  {rec.links.length > 0 && (
                    <div>
                      <p className={s.label}>{c.linksTitle}</p>
                      <ul className={s.linkList}>
                        {rec.links.map((link) => (
                          <li key={link.id} className={s.linkItem}>
                            <a
                              href={link.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={s.externalLink}
                            >
                              {link.title}
                              <ArrowUpRight size={15} aria-hidden="true" />
                            </a>
                            <span className={s.mutedText}>
                              {link.providerName}
                              {link.relevanceNote
                                ? ` · ${link.relevanceNote}`
                                : ""}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </div>

      {/* Thanh hành động dính ở cuối danh sách (chỉ giữ duy nhất 1 CTA nhiệt trên màn hình JM-F04) */}
      <div className={s.stickyActionBar}>
        <div className={s.fileCardText}>
          <span className={s.bodyText}>
            Đã phân loại <strong>{classifiedCount}</strong>/
            {gapRequirements.length} mục
          </span>
          {failedCount > 0 && (
            <span className={s.inlineErrorText}>
              Có {failedCount} mục bị lỗi, bấm tạo lại để thử riêng phần gợi ý.
            </span>
          )}
        </div>
        <button
          type="button"
          className={s.btnThermal}
          disabled={isGeneratingBackground}
          aria-busy={isGeneratingBackground}
          onClick={handleGenerate}
        >
          <Sparkles size={16} aria-hidden="true" />
          {isGeneratingBackground ? c.generatingButton : c.generateButton}
        </button>
      </div>
    </div>
  );
}
