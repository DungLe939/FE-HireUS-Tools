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
  MatchingRequirement,
  SkillGapRecommendation,
} from "../_lib/job-matching-types";
import {
  GENERATION_STATUS_LABELS,
  IMPORTANCE_LABELS,
  jobMatchingContent,
  REQUIREMENT_CATEGORY_LABELS,
} from "../_content/vi";
import s from "../job-matching.module.css";
import {
  formatRequirementDisplay,
  isLowSignalLegacyRequirement,
} from "../_lib/requirement-display";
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
 * Màn hình JM-F04 tối giản thao tác nhanh:
 * - Bỏ các thẻ textarea lớn mở sẵn mặc định; gom từng mục thành hàng gọn 3 nút 1 chạm (`Đã biết` / `Cần học` / `Chưa rõ`).
 * - Hỗ trợ "Chọn nhanh" toàn bộ nhóm trọng tâm và chỉ mở ô ghi chú khi người dùng bấm `+ Ghi chú`.
 */
export function SkillGapPanel({ detail }: SkillGapPanelProps) {
  const c = jobMatchingContent.skillGap;
  const p = jobMatchingContent.progress;
  const q = jobMatchingContent.processQueue;
  const { startSkillGapTask, getActiveTaskForAnalysis } = useJobMatchingTasks();

  // Lấy toàn bộ yêu cầu chưa đạt 100% và tách riêng nhóm trọng tâm với các mục cũ.
  const { gapRequirements, focusGaps, legacyGaps } = useMemo(() => {
    const allGaps = detail.requirements
      .filter((req) => req.fulfillment === null || req.fulfillment < 1)
      .slice()
      .sort(
        (a, b) =>
          IMPORTANCE_ORDER[a.importance] - IMPORTANCE_ORDER[b.importance] ||
          a.sortOrder - b.sortOrder,
      );

    const focus: MatchingRequirement[] = [];
    const legacy: MatchingRequirement[] = [];
    for (const req of allGaps) {
      if (isLowSignalLegacyRequirement(req)) {
        legacy.push(req);
      } else {
        focus.push(req);
      }
    }

    return { gapRequirements: allGaps, focusGaps: focus, legacyGaps: legacy };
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

  // Chỉ mở ô ghi chú ngữ cảnh cho các mục user chủ động bấm "+ Ghi chú" (hoặc đã có sẵn chữ).
  const [openNoteIds, setOpenNoteIds] = useState<Set<string>>(
    () => new Set(),
  );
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

  // Đánh dấu nhanh toàn bộ các mục trọng tâm sang một trạng thái (giữ nguyên ghi chú đã gõ).
  function handleBulkSelectFocus(status: CapabilityStatus) {
    setDrafts((prev) => {
      const next = { ...prev };
      for (const req of focusGaps) {
        const current = next[req.id] ?? {
          capabilityStatus: "undetermined" as CapabilityStatus,
          userConfirmedContext: "",
        };
        next[req.id] = { ...current, capabilityStatus: status };
      }
      return next;
    });
  }

  function toggleNote(reqId: string) {
    setOpenNoteIds((prev) => {
      const next = new Set(prev);
      if (next.has(reqId)) {
        next.delete(reqId);
      } else {
        next.add(reqId);
      }
      return next;
    });
  }

  // Đếm số mục trọng tâm đã được phân loại và số mục đang lỗi.
  const classifiedCount = focusGaps.filter(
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

  // Đẩy tác vụ tạo/cập nhật gợi ý Skill Gap sang hàng xử lý nền (giữ nguyên đầy đủ gapRequirements theo contract).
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

  const quickOptions: ReadonlyArray<{
    value: CapabilityStatus;
    label: string;
  }> = [
    { value: "cv_presentation_gap", label: c.statusShortKnown },
    { value: "skill_deficit", label: c.statusShortLearn },
    { value: "undetermined", label: c.statusShortUnknown },
  ];

  // Render từng hàng yêu cầu chưa đạt trong danh sách gọn.
  const renderGapRow = (req: MatchingRequirement) => {
    const draft = getDraft(req.id);
    const rec = recommendationByReqId.get(req.id);
    const displayTitle = formatRequirementDisplay(req).title;
    const isNoteOpen =
      openNoteIds.has(req.id) || draft.userConfirmedContext.trim().length > 0;

    return (
      <article key={req.id} className={s.sgRow}>
        <div className={s.sgRowMain}>
          <div className={s.sgRowInfo}>
            <div className={s.reqRowTitleRow}>
              <h4 className={s.cardTitle}>{displayTitle}</h4>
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
            <div className={s.sgRowMetaRow}>
              <span className={s.mutedText}>
                {REQUIREMENT_CATEGORY_LABELS[req.category]} ·{" "}
                {IMPORTANCE_LABELS[req.importance]} ·{" "}
                {jobMatchingContent.result.statusUnmetLabel}
              </span>
              <button
                type="button"
                className={s.sgNoteBtn}
                disabled={isGeneratingBackground}
                aria-expanded={isNoteOpen}
                onClick={() => toggleNote(req.id)}
              >
                {isNoteOpen ? c.hideNoteLabel : c.addNoteLabel}
              </button>
            </div>
          </div>

          <div
            className={s.sgPills}
            role="group"
            aria-label={`${c.capabilityLabel}: ${displayTitle}`}
          >
            {quickOptions.map((opt) => {
              const active = draft.capabilityStatus === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={active}
                  disabled={isGeneratingBackground}
                  className={`${s.sgPill} ${active ? s.sgPillActive : ""}`}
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

        {isNoteOpen && (
          <div className={s.field}>
            <textarea
              id={`sg-ctx-${req.id}`}
              className={s.textareaSmall}
              maxLength={2000}
              disabled={isGeneratingBackground}
              aria-label={`${c.contextLabel}: ${displayTitle}`}
              placeholder={c.contextPlaceholder}
              value={draft.userConfirmedContext}
              onChange={(event) =>
                updateDraft(req.id, {
                  userConfirmedContext: event.target.value,
                })
              }
            />
          </div>
        )}

        {rec && (
          <div className={s.sgRecWrap}>
            {rec.profileEvidenceNote && (
              <p className={s.mutedText}>
                <strong>{c.profileNotePrefix}</strong>{" "}
                {rec.profileEvidenceNote}
              </p>
            )}

            {rec.generationStatus === "failed" && rec.errorMessage && (
              <div role="alert" className={`${s.banner} ${s.toneDanger}`}>
                <div className={s.bannerContent}>
                  <AlertCircle size={16} aria-hidden="true" />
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
                        {link.relevanceNote ? ` · ${link.relevanceNote}` : ""}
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
  };

  return (
    <div className={s.createWrap}>
      <div className={s.sgQuickBar}>
        <div>
          <h3 className={s.cardTitle}>{c.title}</h3>
          <p className={s.mutedText}>{c.subtitle}</p>
        </div>

        {focusGaps.length > 0 && (
          <div className={s.chipRow}>
            <span className={s.mutedText}>{c.quickMarkLabel}</span>
            <button
              type="button"
              className={s.btnSmall}
              disabled={isGeneratingBackground}
              onClick={() => handleBulkSelectFocus("cv_presentation_gap")}
            >
              {c.statusShortKnown}
            </button>
            <button
              type="button"
              className={s.btnSmall}
              disabled={isGeneratingBackground}
              onClick={() => handleBulkSelectFocus("skill_deficit")}
            >
              {c.statusShortLearn}
            </button>
          </div>
        )}
      </div>

      <AiProgressBanner
        active={isGeneratingBackground}
        title={p.skillGapTitle}
        description={q.backgroundRunningNotice}
      />

      {focusGaps.length > 0 && (
        <div className={s.reqGroup}>{focusGaps.map(renderGapRow)}</div>
      )}

      {legacyGaps.length > 0 && (
        <details className={s.scoringDetails}>
          <summary className={s.scoringSummary}>
            {c.legacyGroupTitle} ({legacyGaps.length})
          </summary>
          <div className={s.reqGroupList}>{legacyGaps.map(renderGapRow)}</div>
        </details>
      )}

      {/* Thanh hành động dính ở cuối danh sách (chỉ giữ duy nhất 1 CTA nhiệt trên màn hình JM-F04) */}
      <div className={s.stickyActionBar}>
        <div className={s.fileCardText}>
          <span className={s.bodyText}>
            Đã phân loại <strong>{classifiedCount}</strong>/{focusGaps.length} mục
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
