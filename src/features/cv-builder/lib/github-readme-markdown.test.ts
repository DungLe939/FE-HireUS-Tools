import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { GitHubReadmePreview } from "@/features/cv-builder/components/github-readme-preview";
import { createEmptyCv } from "@/features/cv-builder/data/empty-cv";
import {
  getSafeGitHubRepositoryPageUrl,
  limitGitHubReadmePreview,
  parseGitHubReadmeMarkdown,
} from "@/features/cv-builder/lib/github-readme-markdown";

const repositoryUrl = "https://github.com/vercel/next.js";

// Dùng component thật để test output HTML được React escape thay vì chỉ test chuỗi parser.
function renderReadme(content: string | null, sourceUrl = repositoryUrl, warning: string | null = null) {
  return renderToStaticMarkup(
    createElement(GitHubReadmePreview, {
      content,
      repositoryUrl: sourceUrl,
      warning,
    }),
  );
}

describe("README Preview an toàn cho import GitHub", () => {
  // Chuyển HTML trình bày và badge của README kiểu Next.js thành nội dung đọc được.
  it("lọc markup HTML, hình ảnh và link nguy hiểm nhưng giữ tiêu đề và đoạn văn", () => {
    const markdown = [
      '<div align="center">',
      '<picture><source srcset="https://example.test/large.png" /><img alt="Logo trang trí" src="https://example.test/logo.png" /></picture>',
      '<a href="javascript:alert(1)"><img alt="Badge trang trí" src="https://example.test/badge.svg" /></a>',
      "</div>",
      '<h1 align="center">Next.js</h1>',
      "<div>The React Framework for the Web</div>",
      "![Badge Markdown](https://example.test/badge.svg)",
      "[Tài liệu](https://nextjs.org/docs)",
      "[Hướng dẫn tương đối](./docs/getting-started.md)",
      "[Link không an toàn](javascript:alert(1))",
      "<script>alert('không được chạy')</script>",
      "<iframe src=\"https://example.test\"></iframe>",
    ].join("\n");
    const html = renderReadme(markdown);

    expect(html).toContain("Next.js");
    expect(html).toContain("The React Framework for the Web");
    expect(html).toContain('href="https://nextjs.org/docs"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain("Hướng dẫn tương đối");
    expect(html).toContain("Link không an toàn");
    expect(html).not.toContain('href="javascript:');
    expect(html).not.toContain("javascript:alert");
    expect(html).not.toContain("Logo trang trí");
    expect(html).not.toContain("Badge Markdown");
    expect(html).not.toContain("<picture");
    expect(html).not.toContain("<img");
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<iframe");
    expect(html).not.toContain('href="./docs/getting-started.md"');
  });

  // Giữ cú pháp Markdown thường gặp và code fence ở chế độ dễ đọc mặc định.
  it("render Markdown thuần với inline formatting, danh sách và code block", () => {
    const markdown = [
      "# Hướng dẫn sử dụng",
      "Một đoạn có **chữ đậm**, *chữ nghiêng*, `npm run dev` và ~~nội dung cũ~~.",
      "- Bước một",
      "- Bước hai",
      "1. Cài đặt",
      "2. Chạy thử",
      "```tsx",
      "const title = \"Xin chào\";",
      "```",
    ].join("\n");
    const html = renderReadme(markdown);

    expect(html).toContain("aria-pressed=\"true\"");
    expect(html).toContain("Bản xem trước");
    expect(html).toContain("Markdown gốc");
    expect(html).toContain("<h5");
    expect(html).toContain("<strong>chữ đậm</strong>");
    expect(html).toContain("<em>chữ nghiêng</em>");
    expect(html).toContain("<del>nội dung cũ</del>");
    expect(html).toContain("<ul>");
    expect(html).toContain("<ol>");
    expect(html).toContain('data-language="tsx"');
    expect(html).toContain("const title = &quot;Xin chào&quot;;");
  });

  // README thiếu được thông báo riêng và không tạo link hoặc thao tác làm đổi CV.
  it("hiển thị trạng thái thiếu README mà không thay đổi nội dung CV", () => {
    const document = createEmptyCv();
    const before = JSON.stringify(document);
    const html = renderReadme(null, repositoryUrl, "Repository không có README đọc được.");

    expect(html).toContain('role="status"');
    expect(html).toContain("Repository không có README đọc được.");
    expect(html).not.toContain("Xem README trên GitHub");
    expect(JSON.stringify(document)).toBe(before);
  });

  // Cắt theo code point tránh làm hỏng dấu tiếng Việt và emoji khi README vượt giới hạn.
  it("giới hạn README dài và giữ Unicode nguyên vẹn", () => {
    expect(limitGitHubReadmePreview("á😀b", 2)).toEqual({ text: "á😀", truncated: true });
    const longReadme = `${"Hướng dẫn tiếng Việt\n".repeat(1_000)}Kết thúc`;
    const limited = limitGitHubReadmePreview(longReadme);
    const html = renderReadme(longReadme);

    expect(limited.text.length).toBeGreaterThan(0);
    expect(limited.truncated).toBe(true);
    expect(html).toContain("Đã rút gọn nội dung README");
    expect(html).not.toContain("Kết thúc");
  });

  // Mở link nguồn chỉ khi adapter trả đúng URL HTTPS tới trang repository GitHub.
  it("chỉ cho phép link nguồn repository hợp lệ", () => {
    expect(getSafeGitHubRepositoryPageUrl(repositoryUrl)).toBe(repositoryUrl);
    expect(getSafeGitHubRepositoryPageUrl("javascript:alert(1)")).toBeNull();
    expect(getSafeGitHubRepositoryPageUrl("https://github.com.evil.test/vercel/next.js")).toBeNull();
    expect(getSafeGitHubRepositoryPageUrl("https://github.com/vercel/next.js/issues")).toBeNull();
    expect(parseGitHubReadmeMarkdown("[nội bộ](README.md)")[0]).toMatchObject({
      type: "paragraph",
      children: [{ type: "text", value: "nội bộ" }],
    });
  });

  // Link reference có thể dùng được khi an toàn; ảnh Markdown được bỏ mà không tải URL ảnh.
  it("hỗ trợ link reference và bỏ ảnh Markdown", () => {
    const blocks = parseGitHubReadmeMarkdown([
      "[Tài liệu][docs]",
      "",
      "[docs]: https://nextjs.org/docs",
      "![Logo](https://example.test/logo.png)",
    ].join("\n"));

    expect(blocks).toEqual([
      {
        type: "paragraph",
        children: [{
          type: "link",
          href: "https://nextjs.org/docs",
          children: [{ type: "text", value: "Tài liệu" }],
        }],
      },
    ]);
  });
});
