"use client";

import { useMemo, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Sparkles,
} from "lucide-react";
import type {
  AnalysisDetailResponse,
  ClassificationLevel,
} from "../_lib/job-matching-types";
import {
  CLASSIFICATION_LABELS,
  CV_SECTION_LABELS,
  EVIDENCE_TYPE_LABELS,
  formatFulfillmentPercent,
  IMPORTANCE_LABELS,
  jobMatchingContent,
  LOGIC_OPERATOR_LABELS,
  REQUIREMENT_CATEGORY_LABELS,
} from "../_content/vi";
import s from "../job-matching.module.css";

interface MatchingResultPanelProps {
  detail: AnalysisDetailResponse;
  onOpenSkillGap?: () => void;
}

// Chọn class và icon semantic trực tiếp từ `result.classification` do Backend trả về.
function ClassificationBadge({ level }: { level: ClassificationLevel }) {
  const meta = CLASSIFICATION_LABELS[level];
  const toneClass =
    level === "green"
      ? s.toneSuccess
      : level === "yellow"
        ? s.toneWarning
        : s.toneDanger;

  return (
    <span className={`${s.badge} ${toneClass}`}>
      {level === "green" ? (
        <CheckCircle2 size={15} aria-hidden="true" />
      ) : level === "yellow" ? (
        <AlertTriangle size={15} aria-hidden="true" />
      ) : (
        <AlertCircle size={15} aria-hidden="true" />
      )}
      {meta.title}
    </span>
  );
}

/**
 * Màn hình JM-F03: Hiển thị điểm số cuối, trạng thái trần 79%, mức phân loại Đỏ/Vàng/Xanh
 * và bảng đối chiếu bằng chứng chi tiết cho từng yêu cầu JD.
 */
export function MatchingResultPanel({
  detail,
  onOpenSkillGap,
}: MatchingResultPanelProps) {
  const c = jobMatchingContent.result;
  const [filter, setFilter] = useState<"all" | "required" | "gaps">("all");

  // Đếm phân bố mức đáp ứng và bộ lọc từ danh sách yêu cầu thật của phiên.
  const stats = useMemo(() => {
    let requiredCount = 0;
    let gapCount = 0;
    let fullCount = 0;
    let partialCount = 0;
    let zeroCount = 0;

    for (const req of detail.requirements) {
      if (req.importance === "required") requiredCount += 1;
      if (req.fulfillment === 1) {
        fullCount += 1;
      } else {
        gapCount += 1;
        if (req.fulfillment === 0.5 || req.fulfillment === 0.25) {
          partialCount += 1;
        } else {
          zeroCount += 1;
        }
      }
    }

    return {
      totalCount: detail.requirements.length,
      requiredCount,
      gapCount,
      fullCount,
      partialCount,
      zeroCount,
    };
  }, [detail.requirements]);

  const filteredRequirements = useMemo(() => {
    if (filter === "required") {
      return detail.requirements.filter((r) => r.importance === "required");
    }
    if (filter === "gaps") {
      return detail.requirements.filter(
        (r) => r.fulfillment === null || r.fulfillment < 1,
      );
    }
    return detail.requirements;
  }, [detail.requirements, filter]);

  if (!detail.result) {
    return (
      <div className={s.emptyState}>
        <p className={s.mutedText}>{c.emptyResult}</p>
      </div>
    );
  }

  const { result } = detail;

  return (
    <div className={s.formStack}>
      <div>
        <p className={s.sectionLabel}>{c.sectionLabel}</p>
      </div>

      {/* Dải thông số tổng quan dạng Stat strip */}
      <div className={s.statStrip}>
        <div className={s.statCell}>
          <span className={s.mutedText}>{c.finalScoreLabel}</span>
          <p className={s.bigNumber}>
            {result.finalScore}
            <span className={s.unitText}>%</span>
          </p>
          <div>
            <ClassificationBadge level={result.classification} />
          </div>
        </div>

        <div className={s.statCell}>
          <span className={s.mutedText}>{c.rawScoreLabel}</span>
          <p className={s.bigNumber}>
            {result.rawScore}
            <span className={s.unitText}>%</span>
          </p>
          <span className={s.mutedText}>
            Phiên bản công thức: {result.scoringVersion}
          </span>
        </div>

        <div className={s.statCell}>
          <span className={s.mutedText}>{c.capCardLabel}</span>
          <div>
            <span
              className={
                result.hasRequiredGap
                  ? `${s.badge} ${s.toneWarning}`
                  : `${s.badge} ${s.toneSuccess}`
              }
            >
              {result.hasRequiredGap ? c.capActiveText : c.capInactiveText}
            </span>
          </div>
          <span className={s.mutedText}>{c.scoreDisclaimer}</span>
        </div>
      </div>

      {/* Tóm tắt phân bố mức đáp ứng theo từng yêu cầu thật */}
      <div className={s.distributionRow}>
        <span className={`${s.badge} ${s.toneSuccess}`}>
          Đạt 100%: {stats.fullCount}
        </span>
        <span className={`${s.badge} ${s.toneWarning}`}>
          Đạt một phần: {stats.partialCount}
        </span>
        <span className={`${s.badge} ${s.toneDanger}`}>
          Chưa đạt: {stats.zeroCount}
        </span>
      </div>

      {/* Giải thích điểm và lý do giới hạn trần nếu có (FR-JM-17) */}
      <section className={s.card}>
        <h3 className={s.cardTitle}>{c.explanationTitle}</h3>
        <p className={s.bodyText}>{result.overallExplanation}</p>
      </section>

      {/* Bảng đối chiếu chi tiết từng yêu cầu */}
      <section className={s.formStack}>
        <div className={s.reqCardTop}>
          <h3 className={s.cardTitle}>
            {c.breakdownTitle} ({filteredRequirements.length}/
            {stats.totalCount})
          </h3>
          <div className={s.chipRow} role="group" aria-label={c.breakdownTitle}>
            <button
              type="button"
              aria-pressed={filter === "all"}
              className={filter === "all" ? `${s.chip} ${s.chipActive}` : s.chip}
              onClick={() => setFilter("all")}
            >
              {c.filterAll} ({stats.totalCount})
            </button>
            <button
              type="button"
              aria-pressed={filter === "required"}
              className={
                filter === "required" ? `${s.chip} ${s.chipActive}` : s.chip
              }
              onClick={() => setFilter("required")}
            >
              {c.filterRequired} ({stats.requiredCount})
            </button>
            <button
              type="button"
              aria-pressed={filter === "gaps"}
              className={
                filter === "gaps" ? `${s.chip} ${s.chipActive}` : s.chip
              }
              onClick={() => setFilter("gaps")}
            >
              {c.filterGaps} ({stats.gapCount})
            </button>
          </div>
        </div>

        <div className={s.tableContainer}>
          <table className={s.table}>
            <thead>
              <tr>
                {/* Gắn tỷ lệ cột cố định cho 4 cột nhằm tránh cột Mức đáp ứng bị ép dọc trên bảng. */}
                <th className={s.colRequirement}>Yêu cầu JD</th>
                <th className={s.colFulfillment}>Mức đáp ứng</th>
                <th className={s.colEvidence}>Bằng chứng từ CV</th>
                <th className={s.colExplanation}>Giải thích đối chiếu</th>
              </tr>
            </thead>
            <tbody>
              {filteredRequirements.length === 0 ? (
                <tr>
                  <td colSpan={4} className={s.mutedText}>
                    {c.noMatchedRows}
                  </td>
                </tr>
              ) : (
                filteredRequirements.map((req) => {
                  const evidences = req.conditions.flatMap(
                    (cond) => cond.evidences,
                  );
                  const fulfillmentTone =
                    req.fulfillment === 1
                      ? s.toneSuccess
                      : req.fulfillment === 0.5 || req.fulfillment === 0.25
                        ? s.toneWarning
                        : s.toneDanger;

                  return (
                    <tr key={req.id}>
                      <td>
                        <div className={s.evidenceStack}>
                          <strong>{req.displayLabel}</strong>
                          <div className={s.chipRow}>
                            <span className={s.tagChip}>
                              {REQUIREMENT_CATEGORY_LABELS[req.category]}
                            </span>
                            <span className={`${s.badge} ${s.toneNeutral}`}>
                              {IMPORTANCE_LABELS[req.importance]}
                            </span>
                            <span className={`${s.badge} ${s.toneNeutral}`}>
                              {LOGIC_OPERATOR_LABELS[req.logicOperator]}
                            </span>
                          </div>
                          {/* Khi yêu cầu gồm nhiều điều kiện con AND/OR, hiển thị mức đạt từng nhánh */}
                          {req.conditions.length > 1 && (
                            <div className={s.chipRow}>
                              {req.conditions.map((cond) => (
                                <span
                                  key={cond.id}
                                  className={`${s.badge} ${
                                    cond.fulfillment === 1
                                      ? s.toneSuccess
                                      : cond.fulfillment === 0.5 ||
                                          cond.fulfillment === 0.25
                                        ? s.toneWarning
                                        : s.toneNeutral
                                  }`}
                                >
                                  {cond.conditionLabel} ·{" "}
                                  {formatFulfillmentPercent(cond.fulfillment)}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </td>

                      <td className={s.colFulfillment}>
                        <span className={`${s.badge} ${fulfillmentTone}`}>
                          {formatFulfillmentPercent(req.fulfillment)}
                        </span>
                      </td>

                      <td>
                        {evidences.length === 0 ? (
                          <span className={s.mutedText}>
                            {c.noEvidenceText}
                          </span>
                        ) : (
                          <div className={s.evidenceStack}>
                            {evidences.map((ev) => (
                              <div key={ev.id} className={s.evidenceItem}>
                                <div className={s.chipRow}>
                                  <span
                                    className={`${s.badge} ${
                                      ev.evidenceType ===
                                      "practical_contribution"
                                        ? s.toneSuccess
                                        : ev.evidenceType ===
                                            "formal_credential"
                                          ? s.toneNeutral
                                          : s.toneWarning
                                    }`}
                                  >
                                    {EVIDENCE_TYPE_LABELS[ev.evidenceType]}
                                  </span>
                                  <span className={s.mutedText}>
                                    {CV_SECTION_LABELS[ev.cvSection] ??
                                      ev.cvSection}
                                  </span>
                                </div>
                                <span>“{ev.cvQuote}”</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </td>

                      <td>
                        <span className={s.mutedText}>
                          {req.assessmentExplanation || "—"}
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Lối chuyển thẳng sang tab Hướng cải thiện khi vẫn còn yêu cầu chưa đạt 100% */}
      {stats.gapCount > 0 && onOpenSkillGap && (
        <div className={s.nextStepCard}>
          <div>
            <h3 className={s.cardTitle}>{c.nextStepTitle}</h3>
            <p className={s.mutedText}>{c.nextStepDesc}</p>
          </div>
          <button
            type="button"
            className={s.btnPrimary}
            onClick={onOpenSkillGap}
          >
            <Sparkles size={16} aria-hidden="true" />
            {c.openSkillGapButton}
            <ArrowRight size={16} aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
