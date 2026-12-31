"use client";

import { useMemo, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  FileText,
  Sparkles,
  XCircle,
} from "lucide-react";
import type {
  AnalysisDetailResponse,
  ClassificationLevel,
  MatchingRequirement,
} from "../_lib/job-matching-types";

import {
  fetchAnalysisReport,
  formatJobMatchingError,
  type AnalysisExportFormat,
} from "../_lib/job-matching-api";

import {
  CLASSIFICATION_LABELS,
  CV_SECTION_LABELS,
  EVIDENCE_TYPE_LABELS,
  IMPORTANCE_LABELS,
  jobMatchingContent,
  REQUIREMENT_CATEGORY_LABELS,
} from "../_content/vi";
import {
  formatFulfillmentBadge,
  formatRequirementDisplay,
  getConditionDisplayStatus,
  humanizeToken,
  isLowSignalLegacyRequirement,
  sortRequirementsForReview,
  type FormattedRequirementDisplay,
} from "../_lib/requirement-display";
import s from "../job-matching.module.css";
import {
  SourceEvidenceViewer,
  type SourceViewerTab,
} from "./source-evidence-viewer";

interface MatchingResultPanelProps {
  detail: AnalysisDetailResponse;
  onOpenSkillGap?: () => void;
  cacheUserKey?: string | null;
}

type SimpleFilterKey = "gaps" | "matched" | "all";

// Chu vi vòng tròn SVG 80×80 (r=34) trong thẻ điểm gọn cột trái.
const COMPACT_RING_RADIUS = 34;
const COMPACT_RING_CIRCUMFERENCE = 2 * Math.PI * COMPACT_RING_RADIUS;

// Badge mức phân loại Đỏ / Vàng / Xanh theo kết quả chuẩn Backend (BR-JM-06).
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
        <CheckCircle2 size={14} aria-hidden="true" />
      ) : level === "yellow" ? (
        <AlertTriangle size={14} aria-hidden="true" />
      ) : (
        <AlertCircle size={14} aria-hidden="true" />
      )}
      {meta.shortLabel}
    </span>
  );
}

// Icon trạng thái nhị phân cho từng dòng yêu cầu: Đạt (xanh) hoặc Chưa đạt (đỏ).
function RequirementIcon({ fulfillment }: { fulfillment: number | null }) {
  if (fulfillment === 1) {
    return (
      <span className={`${s.reqRowIcon} ${s.iconSuccess}`} aria-hidden="true">
        <CheckCircle2 size={16} strokeWidth={1.9} />
      </span>
    );
  }
  return (
    <span className={`${s.reqRowIcon} ${s.iconDanger}`} aria-hidden="true">
      <XCircle size={16} strokeWidth={1.9} />
    </span>
  );
}

// Class màu semantic nhị phân cho pill trạng thái Đạt / Chưa đạt.
function getFulfillmentToneClass(fulfillment: number | null): string {
  return fulfillment === 1 ? s.toneSuccess : s.toneDanger;
}

// Một hàng yêu cầu theo mô hình chọn đơn (single-select): bấm vào sẽ mở chi tiết và tự tô sáng bên phải.
function FocusRequirementItem({
  req,
  display,
  isSelected,
  onSelect,
  onJumpToCvQuote,
  onJumpToJdQuote,
  onFindInCv,
}: {
  req: MatchingRequirement;
  display: FormattedRequirementDisplay;
  isSelected: boolean;
  onSelect: (req: MatchingRequirement) => void;
  onJumpToCvQuote: (reqId: string, evidenceId: string) => void;
  onJumpToJdQuote: (reqId: string) => void;
  onFindInCv: (reqId: string) => void;
}) {
  const c = jobMatchingContent.result;
  const evidences = req.conditions.flatMap((cond) => cond.evidences);
  const fulfillmentTone = getFulfillmentToneClass(req.fulfillment);

  return (
    <div
      className={`${s.rwReqItem} ${isSelected ? s.rwReqItemActive : ""}`}
    >
      <button
        type="button"
        aria-expanded={isSelected}
        className={s.rwReqBtn}
        onClick={() => onSelect(req)}
      >
        <RequirementIcon fulfillment={req.fulfillment} />

        <div className={s.rwReqMain}>
          <span className={s.reqRowTitle}>{display.title}</span>
          <span className={s.rwReqMetaLine}>
            {REQUIREMENT_CATEGORY_LABELS[req.category]}
            {req.importance === "required"
              ? ` · ${IMPORTANCE_LABELS.required}`
              : ""}
            {display.groupHint ? ` · ${display.groupHint}` : ""}
            {display.downgradeNote ? ` · ${c.downgradeBadge}` : ""}
          </span>
        </div>

        <span className={`${s.badge} ${fulfillmentTone}`}>
          {formatFulfillmentBadge(req.fulfillment)}
        </span>
      </button>

      {isSelected && (
        <div className={s.rwReqBody}>
          {display.description && (
            <div className={s.rwReqDescBlock}>
              <span className={s.reqDetailLabel}>{c.requirementDescLabel}</span>
              <p className={s.rwReqDescText}>{display.description}</p>
            </div>
          )}

          {display.cleanExplanation && (
            <div className={s.rwReqEvalBlock}>
              <span className={s.reqDetailLabel}>{c.explanationLabel}</span>
              <p className={s.bodyText}>{display.cleanExplanation}</p>
            </div>
          )}

          {display.downgradeNote && (
            <div className={`${s.banner} ${s.toneWarning}`}>
              <div className={s.bannerContent}>
                <AlertTriangle size={15} strokeWidth={1.75} aria-hidden="true" />
                <span>
                  <strong>{c.downgradeNoteTitle}</strong>{" "}
                  {display.downgradeNote}.
                </span>
              </div>
            </div>
          )}

          {/* Cặp hộp đối chứng luôn hiển thị đủ cả 2 chiều: (1) Bằng chứng trên CV và (2) Yêu cầu gốc trên JD */}
          <div className={s.rwProofPair}>
            {evidences.length > 0 ? (
              <div className={s.evidenceStack}>
                {evidences.map((ev) => (
                  <button
                    key={ev.id}
                    type="button"
                    className={s.rwQuoteBtn}
                    onClick={() => onJumpToCvQuote(req.id, ev.id)}
                  >
                    <span className={s.reqDetailLabel}>{c.cvProofBoxLabel}</span>
                    <span className={s.rwQuoteMeta}>
                      <strong>{EVIDENCE_TYPE_LABELS[ev.evidenceType]}</strong>
                      {" · "}
                      {CV_SECTION_LABELS[ev.cvSection] ?? ev.cvSection}
                    </span>
                    <span className={s.rwQuoteText}>“{ev.cvQuote}”</span>
                  </button>
                ))}
              </div>
            ) : (
              <div className={s.rwQuoteEmptyBox}>
                <div className={s.rwQuoteEmptyHead}>
                  <span className={s.reqDetailLabel}>{c.cvProofBoxLabel}</span>
                  <button
                    type="button"
                    className={s.inlineSourceLink}
                    onClick={() => onFindInCv(req.id)}
                  >
                    {c.sourceFindInCvLink}
                  </button>
                </div>
                <span className={s.rwQuoteEmptyText}>
                  {c.noCvEvidenceBoxText}
                </span>
              </div>
            )}

            {/* Hộp yêu cầu gốc trên JD: luôn hiển thị cạnh hộp CV; nếu thiếu jdQuote thì báo Không có */}
            {req.jdQuote ? (
              <button
                type="button"
                className={s.rwQuoteJdBtn}
                onClick={() => onJumpToJdQuote(req.id)}
              >
                <span className={s.reqDetailLabel}>{c.jdQuoteLabel}</span>
                <span className={s.rwQuoteText}>“{req.jdQuote}”</span>
              </button>
            ) : (
              <div className={s.rwQuoteEmptyBox}>
                <span className={s.reqDetailLabel}>{c.jdQuoteLabel}</span>
                <span className={s.rwQuoteEmptyText}>
                  {c.noJdEvidenceBoxText}
                </span>
              </div>
            )}
          </div>

          {/* Các nhánh điều kiện AND/OR nếu yêu cầu gồm nhiều lựa chọn */}
          {req.conditions.length > 1 && (
            <div className={s.chipRow}>
              {req.conditions.map((cond) => {
                const status = getConditionDisplayStatus(cond, req);
                const toneClass =
                  status.tone === "success"
                    ? s.toneSuccess
                    : status.tone === "warning"
                      ? s.toneWarning
                      : status.tone === "danger"
                        ? s.toneDanger
                        : s.toneNeutral;
                return (
                  <span key={cond.id} className={`${s.badge} ${toneClass}`}>
                    {humanizeToken(
                      cond.conditionLabel,
                      cond.canonicalCode,
                      cond.featureKey,
                    )}{" "}
                    · {status.label}
                  </span>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Màn hình JM-F03 kiểu Resume Worded (2 cột cố định trên desktop):
 * - Trái: Thẻ điểm gọn nhất quán + 1 thanh lọc 3 nút + danh sách tiêu chí chọn đơn.
 * - Phải: Khung đọc CV / PDF gốc / JD toàn chiều cao tự tô sáng và cuộn tới trích dẫn đang chọn.
 */
export function MatchingResultPanel({
  detail,
  onOpenSkillGap,
  cacheUserKey,
}: MatchingResultPanelProps) {
  const c = jobMatchingContent.result;

  // Tách nhất quán tiêu chí trọng tâm và các mục ngoài trọng tâm của phiên cũ để số liệu luôn khớp 100%.
  const {
    focusRequirements,
    legacyRequirements,
    focusTotal,
    focusMatchedCount,
    focusGapCount,
    focusRequiredGapCount,
    totalGapCount,
    displayById,
    defaultSelectedId,
  } = useMemo(() => {
    const map = new Map<string, FormattedRequirementDisplay>();
    const focus: MatchingRequirement[] = [];
    const legacy: MatchingRequirement[] = [];

    for (const req of detail.requirements) {
      map.set(req.id, formatRequirementDisplay(req));
      if (isLowSignalLegacyRequirement(req)) {
        legacy.push(req);
      } else {
        focus.push(req);
      }
    }

    const sortedFocus = sortRequirementsForReview(focus);
    const sortedLegacy = sortRequirementsForReview(legacy);
    const matched = sortedFocus.filter((r) => r.fulfillment === 1);
    const gaps = sortedFocus.filter((r) => (r.fulfillment ?? 0) < 1);
    const reqGaps = gaps.filter((r) => r.importance === "required");
    const totalGaps = detail.requirements.filter(
      (r) => (r.fulfillment ?? 0) < 1,
    ).length;

    return {
      focusRequirements: sortedFocus,
      legacyRequirements: sortedLegacy,
      focusTotal: sortedFocus.length,
      focusMatchedCount: matched.length,
      focusGapCount: gaps.length,
      focusRequiredGapCount: reqGaps.length,
      totalGapCount: totalGaps,
      displayById: map,
      defaultSelectedId:
        gaps[0]?.id ?? sortedFocus[0]?.id ?? sortedLegacy[0]?.id ?? null,
    };
  }, [detail.requirements]);

  const [filter, setFilter] = useState<SimpleFilterKey>(() =>
    focusGapCount > 0 ? "gaps" : "matched",
  );
  const [selectedReqId, setSelectedReqId] = useState<string | null>(
    () => defaultSelectedId,
  );
  const [sourceTab, setSourceTab] = useState<SourceViewerTab>("cv");
  const [primaryEvidenceId, setPrimaryEvidenceId] = useState<string | null>(
    null,
  );
  const [focusNonce, setFocusNonce] = useState(0);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchFocusNonce, setSearchFocusNonce] = useState(0);
  const [isMobileViewerOpen, setIsMobileViewerOpen] = useState(false);

  const [exportingFormat, setExportingFormat] = useState<AnalysisExportFormat | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  // Lọc danh sách cột trái theo đúng 3 nút duy nhất: Cần bổ sung | Đã đạt | Tất cả.
  const visibleRequirements = useMemo(() => {
    if (filter === "gaps") {
      return focusRequirements.filter((r) => (r.fulfillment ?? 0) < 1);
    }
    if (filter === "matched") {
      return focusRequirements.filter((r) => r.fulfillment === 1);
    }
    return focusRequirements;
  }, [filter, focusRequirements]);

  // Chia nhóm nhẹ theo Bắt buộc / Ưu tiên & khác khi đang xem Cần bổ sung hoặc Tất cả.
  const groupedLeftSections = useMemo(() => {
    if (filter === "matched") {
      return [
        {
          key: "matched",
          label: null as string | null,
          items: visibleRequirements,
        },
      ].filter((g) => g.items.length > 0);
    }

    const requiredItems = visibleRequirements.filter(
      (r) => r.importance === "required",
    );
    const otherItems = visibleRequirements.filter(
      (r) => r.importance !== "required",
    );

    return [
      {
        key: "required",
        label: `${c.groupRequiredShort} (${requiredItems.length})`,
        items: requiredItems,
      },
      {
        key: "other",
        label: `${c.groupOptionalShort} (${otherItems.length})`,
        items: otherItems,
      },
    ].filter((g) => g.items.length > 0);
  }, [
    c.groupOptionalShort,
    c.groupRequiredShort,
    filter,
    visibleRequirements,
  ]);

  if (!detail.result) {
    return (
      <div className={s.emptyState}>
        <p className={s.mutedText}>{c.emptyResult}</p>
      </div>
    );
  }

  const { result } = detail;
  const classificationMeta = CLASSIFICATION_LABELS[result.classification];
  const isLegacyFormula = result.scoringVersion.startsWith("1.");
  const isActuallyCapped =
    result.hasRequiredGap && result.rawScore > result.finalScore;

  const clampedScore = Math.max(0, Math.min(100, result.finalScore));
  const strokeOffset =
    COMPACT_RING_CIRCUMFERENCE * (1 - clampedScore / 100);
  const ringToneClass =
    result.classification === "green"
      ? s.scoreRingSuccess
      : result.classification === "yellow"
        ? s.scoreRingWarning
        : s.scoreRingDanger;

  const selectedRequirement =
    (selectedReqId
      ? detail.requirements.find((r) => r.id === selectedReqId)
      : null) ?? null;
  const selectedRequirementTitle = selectedRequirement
    ? (displayById.get(selectedRequirement.id)?.title ??
      selectedRequirement.displayLabel)
    : null;

  const capRuleExplanation = isActuallyCapped
    ? `${result.rawScore}% → ${result.finalScore}%`
    : result.hasRequiredGap
      ? c.capPendingNote
      : c.capInactiveText;

  // Chọn một hàng ở cột trái: mở/đóng chi tiết và đồng bộ tô sáng sang cột phải.
  const handleSelectRow = (req: MatchingRequirement) => {
    const isAlreadySelected = selectedReqId === req.id;
    setSelectedReqId(isAlreadySelected ? null : req.id);
    if (!isAlreadySelected) {
      const hasCvEv = req.conditions.some((cond) => cond.evidences.length > 0);
      setPrimaryEvidenceId(null);
      setSourceTab((curr) =>
        curr === "pdf" ? "pdf" : hasCvEv || !req.jdQuote ? "cv" : "jd",
      );
      setFocusNonce((n) => n + 1);
    }
  };

  // Bấm thẳng vào một trích dẫn CV cụ thể để cuộn khung CV tới đúng trích dẫn đó.
  const handleJumpToCvQuote = (reqId: string, evidenceId: string) => {
    setSelectedReqId(reqId);
    setPrimaryEvidenceId(evidenceId);
    setSourceTab("cv");
    setFocusNonce((n) => n + 1);
    setIsMobileViewerOpen(true);
  };

  // Bấm thẳng vào trích dẫn JD để chuyển cột phải sang JD và cuộn tới đúng dòng yêu cầu.
  const handleJumpToJdQuote = (reqId: string) => {
    setSelectedReqId(reqId);
    setPrimaryEvidenceId(null);
    setSourceTab("jd");
    setFocusNonce((n) => n + 1);
    setIsMobileViewerOpen(true);
  };

  // Với mục 0% chưa có trích dẫn, mở sẵn tab CV + bật & focus ô tìm từ khóa để người dùng tự kiểm chứng.
  const handleFindInCv = (reqId: string) => {
    setSelectedReqId(reqId);
    setPrimaryEvidenceId(null);
    setSourceTab("cv");
    setIsSearchOpen(true);
    setSearchFocusNonce((n) => n + 1);
    setIsMobileViewerOpen(true);
  };

  // Tải báo cáo của phiên phân tích đang mở.
  const handleExport = async (format: AnalysisExportFormat) => {
    setExportingFormat(format);
    setExportError(null);

    try {
      // Lấy file từ API và tạo liên kết tải xuống tạm thời.
      const file = await fetchAnalysisReport(detail.id, format);
      const url = URL.createObjectURL(file);
      const link = document.createElement("a");

      link.href = url;
      link.download = `bao-cao-cv-jd.${format}`;
      document.body.append(link);

      try {
        link.click();
      } finally {
        // Dọn dẹp liên kết và giải phóng URL tạm thời.
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch (error) {
      // Hiển thị lỗi mà không ảnh hưởng đến kết quả phân tích.
      setExportError(formatJobMatchingError(error).message);
    } finally {
      setExportingFormat(null);
    }
  };

  return (
    <div className={s.rwWrap}>
      <div className={s.rwSplit}>
        {/* Cột trái: Thẻ điểm gọn nhất quán + 1 thanh lọc 3 nút + danh sách chọn đơn */}
        <div className={s.rwLeft}>
          <section className={s.rwScoreCard}>
            <div className={s.rwScoreTop}>
              <div
                className={s.rwRingWrap}
                role="img"
                aria-label={`${c.finalScoreLabel}: ${result.finalScore}%, ${classificationMeta.shortLabel}`}
              >
                <svg
                  className={s.rwRingSvg}
                  viewBox="0 0 80 80"
                  aria-hidden="true"
                >
                  <circle
                    className={s.rwRingTrack}
                    cx="40"
                    cy="40"
                    r={COMPACT_RING_RADIUS}
                  />
                  <circle
                    className={`${s.rwRingFill} ${ringToneClass}`}
                    cx="40"
                    cy="40"
                    r={COMPACT_RING_RADIUS}
                    strokeDasharray={COMPACT_RING_CIRCUMFERENCE}
                    strokeDashoffset={strokeOffset}
                  />
                </svg>
                <div className={s.rwRingValue}>
                  <span>{result.finalScore}</span>
                  <span className={s.rwRingUnit}>%</span>
                </div>
              </div>

              <div className={s.rwScoreBody}>
                <div>
                  <ClassificationBadge level={result.classification} />
                </div>
                <h3 className={s.rwVerdictTitle}>
                  {classificationMeta.verdict}
                </h3>
                <p className={s.mutedText}>
                  Đạt {focusMatchedCount}/{focusTotal} tiêu chí
                  {focusRequiredGapCount > 0
                    ? ` · Thiếu ${focusRequiredGapCount} bắt buộc`
                    : ""}
                  {legacyRequirements.length > 0
                    ? ` (+${legacyRequirements.length} mục cũ)`
                    : ""}
                </p>
              </div>

              {totalGapCount > 0 &&
                onOpenSkillGap &&
                detail.persisted !== false && (
                  <button
                    type="button"
                    className={s.btnThermal}
                    onClick={onOpenSkillGap}
                  >
                    <Sparkles size={15} aria-hidden="true" />
                    {c.improveCtaShort} ({focusGapCount || totalGapCount})
                    <ArrowRight size={15} aria-hidden="true" />
                  </button>
                )}
            </div>

            {/* Chỉ phiên đã lưu và đã chấm điểm mới có báo cáo tải từ API. */}
            {detail.persisted !== false && detail.status === "matched" && (
              <>
                <div className={s.chipRow} role="group" aria-label={c.exportLabel}>
                  {(["md", "json"] as const).map((format) => (
                    <button
                      key={format}
                      type="button"
                      className={s.btnSecondary}
                      disabled={exportingFormat !== null}
                      onClick={() => void handleExport(format)}
                    >
                      {exportingFormat === format
                        ? c.exportLoading
                        : c.exportButtons[format]}
                    </button>
                  ))}
                </div>
                {exportError && (
                  <p className={s.inlineErrorText} role="alert">
                    {exportError}
                  </p>
                )}
              </>
            )}

            {isActuallyCapped && (
              <div className={s.capCallout}>
                <AlertTriangle size={15} strokeWidth={1.75} aria-hidden="true" />
                <span>
                  <strong>
                    {result.rawScore}% ban đầu → {result.finalScore}% cuối
                  </strong>{" "}
                  — {c.capCalloutTitle}.
                </span>
              </div>
            )}
          </section>

          {/* Thanh lọc duy nhất gồm 3 trạng thái không trùng lặp */}
          <div
            className={s.chipRow}
            role="group"
            aria-label={c.breakdownTitle}
          >
            <button
              type="button"
              aria-pressed={filter === "gaps"}
              className={filter === "gaps" ? `${s.chip} ${s.chipActive}` : s.chip}
              onClick={() => setFilter("gaps")}
            >
              {c.filterNeedWork} ({focusGapCount})
            </button>
            <button
              type="button"
              aria-pressed={filter === "matched"}
              className={
                filter === "matched" ? `${s.chip} ${s.chipActive}` : s.chip
              }
              onClick={() => setFilter("matched")}
            >
              {c.filterDone} ({focusMatchedCount})
            </button>
            <button
              type="button"
              aria-pressed={filter === "all"}
              className={filter === "all" ? `${s.chip} ${s.chipActive}` : s.chip}
              onClick={() => setFilter("all")}
            >
              {c.filterAll} ({focusTotal})
            </button>
          </div>

          {/* Danh sách yêu cầu gọn: bấm chọn 1 mục là tự đồng bộ với CV/JD bên phải */}
          {visibleRequirements.length === 0 ? (
            <div className={s.emptyState}>
              <p className={s.mutedText}>{c.noMatchedRows}</p>
            </div>
          ) : (
            <div className={s.rwReqSections}>
              {groupedLeftSections.map((group) => (
                <div key={group.key} className={s.rwSectionBlock}>
                  {group.label && (
                    <p className={s.rwGroupLabel}>{group.label}</p>
                  )}
                  <div className={s.rwReqList}>
                    {group.items.map((req) => (
                      <FocusRequirementItem
                        key={req.id}
                        req={req}
                        display={
                          displayById.get(req.id) ??
                          formatRequirementDisplay(req)
                        }
                        isSelected={selectedReqId === req.id}
                        onSelect={handleSelectRow}
                        onJumpToCvQuote={handleJumpToCvQuote}
                        onJumpToJdQuote={handleJumpToJdQuote}
                        onFindInCv={handleFindInCv}
                      />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Mục ngoài trọng tâm của các phiên cũ được gập gọn mặc định ở chân cột trái */}
          {legacyRequirements.length > 0 && (
            <details className={s.scoringDetails}>
              <summary className={s.scoringSummary}>
                {c.groupLowSignalLegacy} ({legacyRequirements.length})
              </summary>
              <div className={s.scoringBody}>
                <p className={s.mutedText}>{c.groupLowSignalHint}</p>
                <div className={s.rwReqList}>
                  {legacyRequirements.map((req) => (
                    <FocusRequirementItem
                      key={req.id}
                      req={req}
                      display={
                        displayById.get(req.id) ??
                        formatRequirementDisplay(req)
                      }
                      isSelected={selectedReqId === req.id}
                      onSelect={handleSelectRow}
                      onJumpToCvQuote={handleJumpToCvQuote}
                      onJumpToJdQuote={handleJumpToJdQuote}
                      onFindInCv={handleFindInCv}
                    />
                  ))}
                </div>
              </div>
            </details>
          )}

          {/* Thông tin kỹ thuật về công thức, cách tính điểm và giải thích tổng hợp */}
          <details className={s.scoringDetails}>
            <summary className={s.scoringSummary}>
              {c.scoringDetailsSummary}
            </summary>
            <div className={s.scoringBody}>
              <div className={s.scoringGrid}>
                {(isLegacyFormula || isActuallyCapped) && (
                  <div className={s.scoringMetaItem}>
                    <span className={s.mutedText}>{c.rawScoreLabel}</span>
                    <strong>{result.rawScore}%</strong>
                  </div>
                )}
                <div className={s.scoringMetaItem}>
                  <span className={s.mutedText}>{c.finalScoreLabel}</span>
                  <strong>{result.finalScore}%</strong>
                </div>
                <div className={s.scoringMetaItem}>
                  <span className={s.mutedText}>{c.scoringWeightsLabel}</span>
                  <strong>
                    {isLegacyFormula
                      ? c.scoringWeightsLegacyValue
                      : c.scoringWeightsValue}
                  </strong>
                </div>
                {(isLegacyFormula || isActuallyCapped) && (
                  <div className={s.scoringMetaItem}>
                    <span className={s.mutedText}>{c.capCardLabel}</span>
                    <span>{capRuleExplanation}</span>
                  </div>
                )}
                <div className={s.scoringMetaItem}>
                  <span className={s.mutedText}>{c.scoringFormulaLabel}</span>
                  <span>{result.scoringVersion}</span>
                </div>
                <div className={s.scoringMetaItem}>
                  <span className={s.mutedText}>{c.scoringKbLabel}</span>
                  <span>{detail.kbVersion}</span>
                </div>
              </div>
              <div className={s.reqDetailBlock}>
                <span className={s.reqDetailLabel}>
                  {c.scoringExplanationLabel}
                </span>
                <p className={s.bodyText}>{result.overallExplanation}</p>
              </div>
            </div>
          </details>

          <p className={s.disclaimerFooter}>{c.footerDisclaimer}</p>
        </div>

        {/* Cột phải cố định: luôn hiển thị CV / PDF gốc / JD toàn chiều cao trên màn hình rộng */}
        <div className={s.rwRight}>
          <SourceEvidenceViewer
            cvTitle={detail.cvSnapshot.title}
            cvRawText={detail.cvSnapshot.rawText ?? ""}
            uploadedCvId={detail.cvSnapshot.uploadedCvId}
            cacheUserKey={cacheUserKey}
            jdTitle={
              detail.jobDescription.title || jobMatchingContent.untitledJob
            }
            jdRawText={detail.jobDescription.rawText ?? ""}
            activeTab={sourceTab}
            onChangeTab={setSourceTab}
            selectedRequirement={selectedRequirement}
            selectedRequirementTitle={selectedRequirementTitle}
            primaryEvidenceId={primaryEvidenceId}
            focusNonce={focusNonce}
            isSearchOpen={isSearchOpen}
            onToggleSearch={() => setIsSearchOpen((prev) => !prev)}
            searchFocusNonce={searchFocusNonce}
            isMobileOpen={isMobileViewerOpen}
            onCloseMobile={() => setIsMobileViewerOpen(false)}
          />
        </div>
      </div>

      {/* Nút nổi mở nhanh ngăn kéo CV / JD gốc khi xem trên màn hình nhỏ (< 1080px) */}
      {!isMobileViewerOpen && (
        <button
          type="button"
          className={s.mobileSourceFab}
          onClick={() => setIsMobileViewerOpen(true)}
        >
          <FileText size={16} aria-hidden="true" />
          <span>{c.sourceOpenDrawerBtn}</span>
          <ChevronDown
            size={14}
            aria-hidden="true"
            className={s.mobileSourceFabChevron}
          />
        </button>
      )}
    </div>
  );
}
