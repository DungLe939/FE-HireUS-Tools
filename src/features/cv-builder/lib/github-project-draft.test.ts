import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Link from "next/link";
import { describe, expect, it, vi } from "vitest";
import { CvDocumentThumbnail } from "@/features/cv-builder/components/cv-document-thumbnail";
import { CvPrintPreview } from "@/features/cv-builder/components/cv-print-preview";
import { GitHubProjectImportDialog } from "@/features/cv-builder/components/github-project-import-dialog";
import { cvTemplateRegistry } from "@/features/cv-builder/components/cv-template-registry";
import { createEmptyCv } from "@/features/cv-builder/data/empty-cv";
import {
  appendCvItem,
  createCvItemId,
} from "@/features/cv-builder/lib/cv-document-operations";
import {
  createGitHubProjectAppendGuard,
  createGitHubProjectDraft,
  validateConfirmedGitHubProjectDraft,
} from "@/features/cv-builder/lib/github-project-draft";
import { getCvDraftFingerprint, isCvDraftDirty } from "@/features/cv-builder/lib/cv-draft-state";
import { isCvRecord } from "@/features/cv-builder/lib/cv-repository";
import type { GitHubRepositorySource } from "@/features/cv-builder/lib/github-repository-adapter";

const source: GitHubRepositorySource = {
  name: "demo-app",
  fullName: "octocat/demo-app",
  htmlUrl: "https://github.com/octocat/demo-app",
  description: "Repository description must not become personal contribution.",
  primaryLanguage: "TypeScript",
  topics: ["frontend"],
  readme: { status: "available", content: "README is reference text only." },
};

describe("draft dự án nhập từ GitHub", () => {
  // Dialog có nhãn bàn phím rõ và không tạo form lồng trong CV Editor form.
  it("render dialog truy cập được với thao tác tải và hủy", () => {
    const html = renderToStaticMarkup(
      createElement(GitHubProjectImportDialog, { onClose: vi.fn(), onAdd: vi.fn() }),
    );

    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain("URL repository công khai");
    expect(html).toContain("Lấy thông tin");
    expect(html).toContain("Hủy");
    expect(html).not.toContain("<form");
  });

  // Metadata chỉ điền tên; technologies và phần đóng góp luôn do người dùng tự cung cấp.
  it("không tự điền stack hoặc mô tả cá nhân từ metadata và README", () => {
    expect(createGitHubProjectDraft(source)).toEqual({
      name: "demo-app",
      technologies: "",
      description: "",
    });
  });

  // Không tạo project nếu chưa có mô tả do người dùng nhập hoặc chưa xác nhận đóng góp.
  it("yêu cầu nội dung và xác nhận đóng góp rõ ràng", () => {
    const validDraft = { name: " Dự án demo ", technologies: " TypeScript ", description: " Phần tôi thực hiện " };

    expect(validateConfirmedGitHubProjectDraft(validDraft, false)).toBeNull();
    expect(validateConfirmedGitHubProjectDraft({ ...validDraft, description: "  " }, true)).toBeNull();
    expect(validateConfirmedGitHubProjectDraft({ ...validDraft, name: "  " }, true)).toBeNull();
    expect(validateConfirmedGitHubProjectDraft(validDraft, true)).toEqual({
      name: "Dự án demo",
      technologies: "TypeScript",
      description: "Phần tôi thực hiện",
    });
  });

  // Cờ commit dùng bởi dialog chỉ cho phép một lần thêm dù thao tác click bị lặp.
  it("không cấp quyền thêm project lần thứ hai", () => {
    const claimAppend = createGitHubProjectAppendGuard();
    expect(claimAppend()).toBe(true);
    expect(claimAppend()).toBe(false);
    expect(claimAppend()).toBe(false);
  });

  // Project xác nhận dùng operation append hiện có, tạo ID mới và làm draft thành dirty.
  it("thêm project độc lập, giữ thành tựu và được lưu/mở theo schema CV hiện tại", () => {
    const initialDocument = createEmptyCv();
    initialDocument.achievements = [
      { id: "achievement-existing", title: "Thành tựu", description: "Giữ nguyên" },
    ];
    const baseline = getCvDraftFingerprint(initialDocument, "modern-clean");
    const draft = validateConfirmedGitHubProjectDraft(
      { name: "Dự án demo", technologies: "TypeScript", description: "Phần tôi thực hiện" },
      true,
    )!;
    const firstId = createCvItemId("project");
    const nextId = createCvItemId("project");
    const updatedDocument = {
      ...initialDocument,
      projects: appendCvItem(initialDocument.projects, { id: firstId, ...draft }),
    };
    const record = {
      id: "cv-github-import",
      name: "CV thử nghiệm",
      document: updatedDocument,
      selectedTemplate: "modern-clean" as const,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-02T00:00:00.000Z",
    };
    const reopenedRecord: unknown = JSON.parse(JSON.stringify(record));

    expect(firstId).not.toBe(nextId);
    expect(initialDocument.projects).toEqual([]);
    expect(updatedDocument.achievements).toEqual(initialDocument.achievements);
    expect(isCvDraftDirty(baseline, updatedDocument, "modern-clean")).toBe(true);
    expect(isCvRecord(reopenedRecord)).toBe(true);
    expect((reopenedRecord as typeof record).document.projects).toEqual(updatedDocument.projects);
  });

  // Ba template và thumbnail dùng chung ProjectItem, không sinh link từ nguồn GitHub.
  it.each(Object.values(cvTemplateRegistry))("render project thuần văn bản trong %s", (template) => {
    const document = {
      ...createEmptyCv(),
      personalInfo: { ...createEmptyCv().personalInfo, fullName: "Nguyễn An" },
      projects: [
        {
          id: "project-github",
          name: "Dự án nhập từ GitHub",
          technologies: "TypeScript",
          description: "Phần đóng góp do người dùng xác nhận.",
        },
      ],
    };
    const html = renderToStaticMarkup(createElement(template.Component, { document }));

    expect(html).toContain("Dự án nhập từ GitHub");
    expect(html).toContain("Phần đóng góp do người dùng xác nhận.");
    expect(html).not.toContain("href=");
  });

  // Print Preview dùng renderer chung nên project được giữ nguyên trong nguồn A4/PDF.
  it.each(Object.values(cvTemplateRegistry))("giữ project trong nguồn Print Preview %s", (template) => {
    const document = {
      ...createEmptyCv(),
      projects: [
        {
          id: "project-print",
          name: "Dự án in thử",
          technologies: "TypeScript",
          description: "Mô tả nhiều dòng\n• Phần đóng góp người dùng xác nhận.",
        },
      ],
    };
    const html = renderToStaticMarkup(
      createElement(CvPrintPreview, {
        cvDocument: document,
        selectedTemplate: template.id,
        validationErrors: {},
        onBackToEditor: vi.fn(),
      }),
    );

    expect(html).toContain("Dự án in thử");
    expect(html).toContain("Phần đóng góp người dùng xác nhận.");
  });

  // Nội dung repository do người dùng dán vào CV vẫn được React escape như văn bản.
  it("không diễn giải markup trong mô tả project thành HTML", () => {
    const document = {
      ...createEmptyCv(),
      projects: [
        {
          id: "project-untrusted-text",
          name: "Dự án kiểm tra",
          technologies: "",
          description: "<script>alert(1)</script>",
        },
      ],
    };
    const html = renderToStaticMarkup(
      createElement(cvTemplateRegistry["modern-clean"].Component, { document }),
    );

    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).not.toContain("<script>");
  });

  // Thumbnail vẫn có một anchor ngoài duy nhất để mở đúng CV khi project có nguồn GitHub.
  it("không tạo nested anchor trong Dashboard Thumbnail", () => {
    const document = {
      ...createEmptyCv(),
      personalInfo: { ...createEmptyCv().personalInfo, fullName: "Nguyễn An" },
      projects: [
        {
          id: "project-github",
          name: "Dự án nhập từ GitHub",
          technologies: "TypeScript",
          description: "Phần đóng góp do người dùng xác nhận.",
        },
      ],
    };
    const record = {
      id: "cv-github-import",
      name: "CV thử nghiệm",
      document,
      selectedTemplate: "modern-clean" as const,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-02T00:00:00.000Z",
    };
    const html = renderToStaticMarkup(
      createElement(
        Link,
        { href: "/cv-builder/cv-github-import" },
        createElement(CvDocumentThumbnail, { record }),
      ),
    );

    expect(html.match(/<a\b/g)).toHaveLength(1);
    expect(html).toContain('href="/cv-builder/cv-github-import"');
  });
});
