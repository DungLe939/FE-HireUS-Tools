// Đánh dấu Client Component vì thẻ gợi ý có nút tương tác sao chép và phản hồi trạng thái "Đã chép".
"use client";

// Nhóm import React, icon Lucide, bộ tách cấu trúc gợi ý, chuỗi giao diện tiếng Việt và CSS Module.
import { type ReactNode, useMemo } from "react"; // Hook `useMemo` tránh phân tích regex lại mỗi lần render.
import {
  BookOpenCheck, // Icon tiêu đề cho thẻ lộ trình học tập & thực hành.
  Check, // Icon dấu tích phản hồi sau khi sao chép thành công.
  Copy, // Icon sao chép trên nút tổng và từng thẻ mẫu câu.
  FilePenLine, // Icon tiêu đề cho thẻ gợi ý cách trình bày CV.
  ShieldAlert, // Icon nhẹ đánh dấu ghi chú trung thực ở cuối thẻ.
} from "lucide-react";
import {
  type AdviceSection, // Kiểu 1 khối nội dung sau khi tách từ chuỗi gợi ý.
  parseStructuredAdvice, // Hàm làm sạch biến nội bộ & tách mục tương thích cả dữ liệu cũ/mới.
  tokenizePlaceholders, // Hàm tách chỗ trống `[...]` để tô nổi thành nhãn dễ nhận ra.
} from "../_lib/advice-formatter";
import { jobMatchingContent } from "../_content/vi"; // Toàn bộ nhãn giao diện cố định tiếng Việt.
import s from "../job-matching.module.css"; // Bảng class CSS Module tuân thủ token warm-ember.

// Props đầu vào của `SkillGapAdviceCard`.
interface SkillGapAdviceCardProps {
  variant: "cv" | "learning"; // Quyết định quy tắc tách mục, icon và nhãn nút sao chép.
  rawText: string; // Chuỗi gợi ý gốc từ Backend (có thể là dữ liệu cũ dính liền hoặc dữ liệu mới có `\n`).
  copyKeyPrefix: string; // Tiền tố duy nhất theo requirement (vd `cv-req-1`) để phân biệt trạng thái đã chép.
  copiedKey: string | null; // Khóa vừa được sao chép gần nhất từ `SkillGapPanel`.
  onCopy: (key: string, text: string) => void; // Callback ghi clipboard do `SkillGapPanel` quản lý timer chung.
}

/**
 * Chuyển đổi một dòng văn bản thành mảng node React có bọc nổi bật mọi `[placeholder]` cần người dùng tự điền.
 */
function renderWithPlaceholders(text: string): ReactNode {
  const tokens = tokenizePlaceholders(text);
  return tokens.map((token, idx) =>
    token.type === "placeholder" ? (
      <span key={idx} className={s.advicePlaceholder}>
        {token.value}
      </span>
    ) : (
      token.value
    ),
  );
}

/**
 * Thẻ trình bày có cấu trúc cho **Gợi ý bổ sung cách trình bày CV** và **Đề xuất học tập & thực hành**.
 * Tự động:
 * - Lọc sạch rò rỉ tên biến nội bộ (`cv_projects_summary`...) ở cả dữ liệu cũ đã lưu DB.
 * - Tách riêng từng mục (Điểm hụt, Mẫu câu gợi ý, Minh chứng, Kiến thức trọng tâm, Thực hành, Tiêu chí, Lưu ý).
 * - Cấp nút "Chép câu" riêng cho từng mẫu câu viết lại để dán thẳng vào CV.
 */
export function SkillGapAdviceCard({
  variant,
  rawText,
  copyKeyPrefix,
  copiedKey,
  onCopy,
}: SkillGapAdviceCardProps) {
  const c = jobMatchingContent.skillGap;

  // Tách cấu trúc văn bản theo `variant` và cache bằng `useMemo` khi chuỗi gốc không đổi.
  const parsed = useMemo(
    () => parseStructuredAdvice(rawText, variant),
    [rawText, variant],
  );

  if (!parsed.cleanedText) {
    return null;
  }

  // Với thẻ CV có sẵn các mẫu câu viết lại sạch, nút copy góc phải ưu tiên chỉ chép phần mẫu câu
  // để người dùng dán nhanh vào CV mà không dính phần giải thích hay cảnh báo.
  const hasCopyableSamples =
    variant === "cv" && parsed.copyableSamples.length > 0;
  const primaryCopyKey = `${copyKeyPrefix}-main`;
  const primaryCopyText = hasCopyableSamples
    ? parsed.copyableSamples.map((line) => `- ${line}`).join("\n")
    : parsed.cleanedText;
  const primaryCopyLabel = hasCopyableSamples
    ? c.copySamples
    : variant === "cv"
      ? c.copyAdvice
      : c.copyLearningPlan;
  const isPrimaryCopied = copiedKey === primaryCopyKey;

  // Render từng section theo đúng vai trò thị giác (đoạn văn / thẻ mẫu câu / gạch đầu dòng / lưu ý).
  const renderSection = (section: AdviceSection, sectionIdx: number) => {
    const fallbackTitle =
      section.kind === "paragraph"
        ? null
        : c.adviceSectionDefaults[section.kind];
    const displayTitle = section.title ?? fallbackTitle;

    // 1. Lưu ý trung thực: callout mảnh màu warning ở cuối thẻ (đúng cặp token semantic `ui_context.md`).
    if (section.kind === "honesty") {
      return (
        <div key={sectionIdx} className={s.adviceHonestyNote}>
          <ShieldAlert size={14} aria-hidden="true" />
          <p>
            {displayTitle ? <strong>{displayTitle}: </strong> : null}
            {renderWithPlaceholders(section.items.join(" "))}
          </p>
        </div>
      );
    }

    // 2. Mẫu câu gợi ý viết lại CV: mỗi câu 1 thẻ nền ấm sáng riêng kèm nút "Chép câu" ở góc phải.
    if (section.kind === "samples") {
      return (
        <section key={sectionIdx} className={s.adviceSection}>
          <div className={s.adviceSectionHead}>
            {displayTitle && (
              <h5 className={s.adviceSectionLabel}>{displayTitle}</h5>
            )}
            {section.contextHint && (
              <p className={s.adviceContextHint}>{section.contextHint}</p>
            )}
          </div>
          <div className={s.adviceSampleList}>
            {section.items.map((sample, sampleIdx) => {
              const sampleKey = `${copyKeyPrefix}-sample-${sampleIdx}`;
              const isSampleCopied = copiedKey === sampleKey;
              return (
                <div key={sampleKey} className={s.adviceSampleCard}>
                  <p className={s.adviceSampleText}>
                    {renderWithPlaceholders(sample)}
                  </p>
                  <button
                    type="button"
                    className={s.adviceSampleCopyBtn}
                    onClick={() => onCopy(sampleKey, sample)}
                  >
                    {isSampleCopied ? (
                      <Check size={12} aria-hidden="true" />
                    ) : (
                      <Copy size={12} aria-hidden="true" />
                    )}
                    <span>
                      {isSampleCopied ? c.copiedShort : c.copyOneSample}
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      );
    }

    // 3. Nhóm danh sách gạch đầu dòng (minh chứng, kiến thức trọng tâm, bài thực hành, tiêu chí hoàn thành).
    if (
      section.kind === "evidence" ||
      section.kind === "focus" ||
      section.kind === "practice" ||
      section.kind === "done"
    ) {
      return (
        <section key={sectionIdx} className={s.adviceSection}>
          <div className={s.adviceSectionHead}>
            {displayTitle && (
              <h5 className={s.adviceSectionLabel}>{displayTitle}</h5>
            )}
            {section.contextHint && (
              <p className={s.adviceContextHint}>{section.contextHint}</p>
            )}
          </div>
          <ul className={s.adviceBulletList}>
            {section.items.map((item, itemIdx) => (
              <li key={itemIdx} className={s.adviceBulletItem}>
                {renderWithPlaceholders(item)}
              </li>
            ))}
          </ul>
        </section>
      );
    }

    // 4. Đoạn văn ngắn (`gap` hoặc `paragraph` tự do).
    return (
      <section key={sectionIdx} className={s.adviceSection}>
        {displayTitle && (
          <h5 className={s.adviceSectionLabel}>{displayTitle}</h5>
        )}
        {section.items.map((para, paraIdx) => (
          <p key={paraIdx} className={s.adviceParagraph}>
            {renderWithPlaceholders(para)}
          </p>
        ))}
      </section>
    );
  };

  const HeaderIcon = variant === "cv" ? FilePenLine : BookOpenCheck;

  return (
    <div className={s.adviceCard}>
      <div className={s.adviceHeader}>
        <div className={s.adviceHeaderTitle}>
          <HeaderIcon size={15} aria-hidden="true" />
          <strong>
            {variant === "cv" ? c.cvAdviceTitle : c.learningAdviceTitle}
          </strong>
        </div>
        <button
          type="button"
          className={s.copyBtn}
          onClick={() => onCopy(primaryCopyKey, primaryCopyText)}
        >
          {isPrimaryCopied ? (
            <Check size={13} aria-hidden="true" />
          ) : (
            <Copy size={13} aria-hidden="true" />
          )}
          <span>{isPrimaryCopied ? c.copiedAdvice : primaryCopyLabel}</span>
        </button>
      </div>

      <div className={s.adviceSections}>
        {parsed.sections.map(renderSection)}
      </div>
    </div>
  );
}
