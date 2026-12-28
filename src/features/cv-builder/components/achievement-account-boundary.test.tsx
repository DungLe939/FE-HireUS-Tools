import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { CvEditorForm } from "@/features/cv-builder/components/cv-editor-form";
import { CvAiAssistantPanel } from "@/features/cv-builder/components/cv-ai-assistant-panel";
import { createEmptyCv } from "@/features/cv-builder/data/empty-cv";
import { cvBuilderMessages } from "@/features/cv-builder/i18n/vi";
import { buildAccountScopeKey, buildAssistantScopeKey } from "@/features/cv-builder/lib/cv-persistence-mode";

describe("Achievement Picker & SeekerBot account boundaries", () => {
  // Kiểm chứng scopeKey tách biệt hoàn toàn giữa Guest, Development Storage, User A, User B, CV và epoch.
  it("tạo scopeKey phân biệt đầy đủ chế độ lưu, tài khoản, CV và epoch", () => {
    const guest = buildAssistantScopeKey({
      persistenceMode: "auth-required",
      userId: null,
      accountEpoch: 0,
      recordId: undefined,
      startingPoint: "empty",
    });
    const devLocal = buildAssistantScopeKey({
      persistenceMode: "development-local",
      userId: null,
      accountEpoch: 0,
      recordId: undefined,
      startingPoint: "empty",
    });
    const userAEpoch1 = buildAssistantScopeKey({
      persistenceMode: "backend",
      userId: "user-a",
      accountEpoch: 1,
      recordId: "cv-1",
      startingPoint: "empty",
    });
    const userAEpoch2 = buildAssistantScopeKey({
      persistenceMode: "backend",
      userId: "user-a",
      accountEpoch: 2,
      recordId: "cv-1",
      startingPoint: "empty",
    });
    const userB = buildAssistantScopeKey({
      persistenceMode: "backend",
      userId: "user-b",
      accountEpoch: 2,
      recordId: "cv-1",
      startingPoint: "empty",
    });

    expect(new Set([guest, devLocal, userAEpoch1, userAEpoch2, userB]).size).toBe(5);
    expect(buildAccountScopeKey({ persistenceMode: "backend", userId: "user-a", accountEpoch: 1 })).not.toBe(
      buildAccountScopeKey({ persistenceMode: "backend", userId: "user-b", accountEpoch: 1 }),
    );
  });

  // Đảm bảo CvEditorForm nhận đủ props persistence/repository mới và không làm hỏng render section Achievement.
  it("render section Thành tựu trên CvEditorForm tương thích cả chế độ tài khoản lẫn Development", () => {
    const doc = createEmptyCv();
    doc.achievements = [
      { id: "snap-1", title: "Thành tích mẫu trong CV", description: "Nội dung snapshot độc lập" },
    ];

    const html = renderToStaticMarkup(
      createElement(CvEditorForm, {
        document: doc,
        selectedTemplate: "modern-clean",
        errors: {},
        touchedFields: [],
        onChange: vi.fn(),
        onFieldBlur: vi.fn(),
        achievementPersistenceMode: "backend",
        achievementStorageEnabled: true,
        authConfigured: true,
        loginHref: "/login?next=/cv-builder/new",
        scopeKey: "backend:user-a:epoch-1:new",
      }),
    );

    expect(html).toContain(cvBuilderMessages.editor.collections.achievements.add);
    expect(html).toContain("Thành tích mẫu trong CV");
    expect(html).toContain("Nội dung snapshot độc lập");
  });

  // Đảm bảo SeekerBot gắn key theo scopeKey đầy đủ để remount/reset sạch khi đổi tài khoản.
  it("render CvAiAssistantPanel sạch theo scopeKey mới của tài khoản", () => {
    const doc = createEmptyCv();
    const html = renderToStaticMarkup(
      createElement(CvAiAssistantPanel, {
        document: doc,
        getDocument: () => doc,
        scopeKey: "backend:user-b:epoch-3:new:empty",
        inlineSuggestions: [],
        onSuggestionReady: vi.fn(),
        onViewSuggestion: vi.fn(),
      }),
    );

    expect(html).toContain(cvBuilderMessages.aiAssistant.promptPlaceholder);
    expect(html).toContain('id="ai-assistant-conversation"');
    expect(html).toContain('hidden=""');
    expect(html).not.toContain("aiAssistantTurn");
  });
});
