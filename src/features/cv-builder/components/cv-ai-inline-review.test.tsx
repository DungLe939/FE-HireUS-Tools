import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CvAiInlineReview } from "@/features/cv-builder/components/cv-ai-inline-review";
import { cvBuilderMessages } from "@/features/cv-builder/i18n/vi";
import type { CvAiInlineSuggestion } from "@/features/cv-builder/lib/cv-ai-assistant";

/** Tạo review tĩnh để kiểm tra nội dung và hành động hiển thị mà không cần trình duyệt. */
function createSuggestion(status: CvAiInlineSuggestion["status"]): CvAiInlineSuggestion {
  return {
    id: "new:empty:1",
    scopeKey: "new:empty",
    mode: "guidance",
    target: {
      ref: { type: "summary" },
      label: "Giới thiệu",
      sourceText: "Nội dung CV ban đầu",
      context: { summary: "Nội dung CV ban đầu" },
      fingerprint: "summary-original",
    },
    replacementText: "Nội dung do SeekerBot đề xuất",
    editedText: "Nội dung do SeekerBot đề xuất",
    status,
  };
}

describe("review inline của SeekerBot", () => {
  // Xác nhận bản gốc, đề xuất có thể sửa và hai hành động nằm ngay cùng một review.
  it("hiển thị cả hai phiên bản và nút bỏ qua/chấp nhận", () => {
    const html = renderToStaticMarkup(
      createElement(CvAiInlineReview, {
        suggestion: createSuggestion("pending"),
        isStale: false,
        onEdit: () => undefined,
        onAccept: () => undefined,
        onDismiss: () => undefined,
        onUndo: () => undefined,
      }),
    );

    expect(html).toContain(cvBuilderMessages.aiAssistant.original);
    expect(html).toContain("Nội dung CV ban đầu");
    expect(html).toContain("Nội dung do SeekerBot đề xuất");
    expect(html).toContain("−");
    expect(html).toContain("+");
    expect(html).toContain(cvBuilderMessages.aiAssistant.dismiss);
    expect(html).toContain(cvBuilderMessages.aiAssistant.applySuggestion);
  });

  // Nguồn stale phải được ghi là nội dung lúc gửi và không còn nút chấp nhận hoạt động.
  it("khóa chấp nhận khi nguồn CV đã đổi", () => {
    const html = renderToStaticMarkup(
      createElement(CvAiInlineReview, {
        suggestion: createSuggestion("stale"),
        isStale: true,
        onEdit: () => undefined,
        onAccept: () => undefined,
        onDismiss: () => undefined,
        onUndo: () => undefined,
      }),
    );

    expect(html).toContain(cvBuilderMessages.aiAssistant.originalAtRequest);
    expect(html).toContain(cvBuilderMessages.aiAssistant.sourceChanged);
    expect(html).toMatch(/disabled=""/);
  });
});
