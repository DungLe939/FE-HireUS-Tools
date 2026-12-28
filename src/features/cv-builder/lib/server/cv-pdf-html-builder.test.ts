import { describe, expect, it } from "vitest";
import { createEmptyCv } from "@/features/cv-builder/data/empty-cv";
import { buildCvPdfHtmlDocument } from "@/features/cv-builder/lib/server/cv-pdf-html-builder";

describe("cv-pdf-html-builder", () => {
  // Kiểm chứng render HTML tĩnh trên cả 3 mẫu với font Inter Static TTF và Native @page A4.
  it("render đủ 3 template với Inter Static TTF và quy tắc @page A4 portrait", async () => {
    const doc = createEmptyCv();
    doc.personalInfo = {
      fullName: "Trần Bảo Anh",
      headline: "Kỹ sư Phần mềm",
      email: "bao.anh@example.test",
      phone: "0900 111 222",
      location: "TP. Hồ Chí Minh",
    };
    doc.summary = "Phát triển hệ thống web tiếng Việt.";
    doc.skills = [{ id: "s1", name: "TypeScript" }];
    doc.links = [
      { id: "l1", label: "GitHub", url: "https://github.com/example-demo/cv" },
    ];

    for (const templateId of [
      "modern-clean",
      "engineering-project-focused",
      "harvard-classic",
    ] as const) {
      const { html, ssrMs } = await buildCvPdfHtmlDocument(templateId, doc);
      expect(ssrMs).toBeGreaterThanOrEqual(0);
      expect(html).toContain("@page {");
      expect(html).toContain("size: A4 portrait;");
      expect(html).toContain('font-feature-settings: "calt" 0, "case" 0, "liga" 0, "dlig" 0;');
      expect(html).toContain("data:font/ttf;base64,");
      // Bảo đảm family khai báo trong PDF khớp font Inter được nhúng trước khi Chromium dựng trang.
      const embeddedInterRule = html.indexOf('@font-face { font-family: "Inter";');
      const activeInterOverride = html.indexOf(
        ':root { --font-family-sans: "Inter", system-ui, sans-serif; }',
      );
      expect(embeddedInterRule).toBeGreaterThanOrEqual(0);
      expect(activeInterOverride).toBeGreaterThan(embeddedInterRule);
      expect(html).toContain("font-weight: 400");
      expect(html).toContain("font-style: italic");
      expect(html).toContain("font-weight: 500");
      expect(html).toContain("font-weight: 600");
      expect(html).toContain("Trần Bảo Anh");
      expect(html).toContain('href="https://github.com/example-demo/cv"');
      expect(html).not.toContain("<script");
    }
  });

  // Đảm bảo nội dung người dùng chứa thẻ script/HTML đều bị escape an toàn bởi React SSR.
  it("escape chuỗi HTML/XSS độc hại do người dùng nhập trong CvDocument", async () => {
    const doc = createEmptyCv();
    doc.personalInfo.fullName = '<script>alert("xss")</script> Hoàng';
    doc.summary = '<img src="https://evil.test/steal.png" onerror="fetch(1)">';

    const { html } = await buildCvPdfHtmlDocument("modern-clean", doc);
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img ");
    expect(html).toContain("&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;");
    expect(html).toContain("&lt;img src=&quot;https://evil.test/steal.png&quot;");
  });
});
