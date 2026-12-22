import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  CvAiAssistantHeading,
  CvAiAssistantPanel,
  CvAiUserMessage,
} from "@/features/cv-builder/components/cv-ai-assistant-panel";
import { cvBuilderMessages } from "@/features/cv-builder/i18n/vi";
import { createDemoCv } from "@/features/cv-builder/data/demo-cv";

describe("composer SeekerBot prompt-only", () => {
  // Prompt dài và nhiều dòng giữ nguyên trong một bubble, nội dung được React escape an toàn.
  it("render prompt nhiều dòng trong bubble của người dùng", () => {
    const prompt = "Giúp tôi cải thiện giới thiệu.\n<không phải HTML>";
    const html = renderToStaticMarkup(createElement(CvAiUserMessage, { prompt }));

    expect(html).toContain("Giúp tôi cải thiện giới thiệu.\n&lt;không phải HTML&gt;");
    expect(html).toContain("aria-label=\"Bạn\"");
    expect(html).not.toContain("<không phải HTML>");
  });

  // Nhãn mục chỉ có ở phản hồi nhắm field; tư vấn chung không bị gắn Giới thiệu.
  it("tách tên SeekerBot khỏi nhãn mục và bỏ nhãn cho tư vấn chung", () => {
    const targeted = renderToStaticMarkup(
      createElement(CvAiAssistantHeading, { sectionLabel: "Giới thiệu" }),
    );
    const general = renderToStaticMarkup(createElement(CvAiAssistantHeading));

    expect(targeted).toContain("SeekerBot");
    expect(targeted).toContain("Mục CV: Giới thiệu");
    expect(targeted).not.toContain("SeekerBotMục CV");
    expect(general).toContain("SeekerBot");
    expect(general).not.toContain("Giới thiệu");
    expect(general).not.toContain("Mục CV");
  });

  // Trạng thái đầu chỉ có một textarea và không yêu cầu chọn section trước khi nhập.
  it("chỉ render một composer, không render dropdown target", () => {
    const document = createDemoCv();
    const html = renderToStaticMarkup(
      createElement(CvAiAssistantPanel, {
        document,
        getDocument: () => document,
        scopeKey: "new:example",
        inlineSuggestions: [],
        onSuggestionReady: () => undefined,
        onViewSuggestion: () => undefined,
      }),
    );

    expect((html.match(/<form\b/gu) ?? [])).toHaveLength(1);
    expect((html.match(/<textarea\b/gu) ?? [])).toHaveLength(1);
    expect(html).not.toContain("<select");
    expect(html).toContain(cvBuilderMessages.aiAssistant.promptPlaceholder);
    expect(html).not.toContain("ai-assistant-target");
  });
});
