import "server-only";
import fsp from "node:fs/promises";
import path from "node:path";
import { createElement } from "react";
import { prerender } from "react-dom/static";
import { getCvTemplateDefinition } from "@/features/cv-builder/components/cv-template-registry";
import templateStyles from "@/features/cv-builder/styles/cv-templates.module.css";
import type { CvDocument, CvTemplateId } from "@/features/cv-builder/types/cv-document";
import { CvPdfError } from "@/features/cv-builder/lib/server/cv-pdf-types";

interface StaticPdfAssets {
  fontCss: string;
  globalsCss: string;
  rawTemplateModuleCss: string;
}

const FONT_FILE_SPECS = [
  { file: "Inter-Regular.ttf", weight: 400, style: "normal" },
  { file: "Inter-Italic.ttf", weight: 400, style: "italic" },
  { file: "Inter-Medium.ttf", weight: 500, style: "normal" },
  { file: "Inter-SemiBold.ttf", weight: 600, style: "normal" },
] as const;

let cachedAssetsPromise: Promise<StaticPdfAssets> | null = null;

// Đọc một lần và cache trong bộ nhớ 4 tệp Inter Static TTF cùng CSS thiết kế gốc (đã khai báo tại outputFileTracingIncludes trong next.config.ts).
async function loadStaticPdfAssets(): Promise<StaticPdfAssets> {
  const cwd = process.cwd();
  const fontRules: string[] = [];

  for (const spec of FONT_FILE_SPECS) {
    const fontPath = path.join(/*turbopackIgnore: true*/ cwd, "assets", "fonts", "inter", spec.file);
    const bytes = await fsp.readFile(/*turbopackIgnore: true*/ fontPath);
    const dataUri = `data:font/ttf;base64,${bytes.toString("base64")}`;
    fontRules.push(
      `@font-face { font-family: "Inter"; font-style: ${spec.style}; font-weight: ${spec.weight}; font-display: swap; src: url(${dataUri}) format("truetype"); }`,
    );
  }

  const globalsCssPath = path.join(/*turbopackIgnore: true*/ cwd, "src", "app", "globals.css");
  const templateCssPath = path.join(
    /*turbopackIgnore: true*/ cwd,
    "src",
    "features",
    "cv-builder",
    "styles",
    "cv-templates.module.css",
  );
  const [globalsCss, rawTemplateModuleCss] = await Promise.all([
    fsp.readFile(/*turbopackIgnore: true*/ globalsCssPath, "utf8"),
    fsp.readFile(/*turbopackIgnore: true*/ templateCssPath, "utf8"),
  ]);

  return {
    fontCss: `${fontRules.join("\n")}\n:root { --font-inter: "Inter", system-ui, sans-serif; }\n`,
    globalsCss,
    rawTemplateModuleCss,
  };
}

// Cache tài nguyên font/CSS giữa các lần xuất PDF và xóa cache nếu lần đọc trước thất bại.
export function getStaticPdfAssets(): Promise<StaticPdfAssets> {
  if (!cachedAssetsPromise) {
    cachedAssetsPromise = loadStaticPdfAssets().catch((error) => {
      cachedAssetsPromise = null;
      throw error;
    });
  }
  return cachedAssetsPromise;
}

// Biến đổi selector CSS Modules (.paper, .modernClean...) khớp chính xác với tên class scoped do React SSR tạo ra.
export function compileTemplateCssForClassMap(
  rawCss: string,
  classMap: Record<string, string>,
): string {
  let compiled = rawCss;
  const localNames = Object.keys(classMap).sort((a, b) => b.length - a.length);
  for (const localName of localNames) {
    const scopedName = classMap[localName];
    if (!scopedName || scopedName === localName) {
      continue;
    }
    const pattern = new RegExp(`\\.${localName}(?![A-Za-z0-9_-])`, "g");
    compiled = compiled.replace(pattern, `.${scopedName}`);
  }
  return compiled;
}

// Tạo CSS in A4 dọc và tắt các tính năng OpenType calt/case của Inter để ngăn sinh glyph PUA khi trích xuất pypdf.
export function buildNativePrintStylesheet(classMap: Record<string, string>): string {
  const selector = (key: string) => `.${classMap[key] || key}`;

  return `
    @page {
      size: A4 portrait;
      margin: 15mm 15mm 18mm;
      background: #fffbf7;
    }

    html, body {
      min-height: 0 !important;
      height: auto !important;
      margin: 0 !important;
      padding: 0 !important;
      background: var(--ash-white);
      font-variant-ligatures: none;
      font-feature-settings: "calt" 0, "case" 0, "liga" 0, "dlig" 0;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }

    ${selector("paper")},
    ${selector("paper")} * {
      font-variant-ligatures: none;
      font-feature-settings: "calt" 0, "case" 0, "liga" 0, "dlig" 0;
    }

    ${selector("paper")} {
      display: block !important;
      box-sizing: border-box !important;
      width: 100% !important;
      max-width: none !important;
      min-height: 0 !important;
      margin: 0 !important;
      padding: 0 !important;
      border: 0 !important;
      gap: 0 !important;
      break-inside: auto;
    }

    ${selector("paper")} > * + * {
      margin-top: var(--space-24) !important;
    }

    ${selector("engineeringFocused")} > * + * {
      margin-top: var(--space-20) !important;
    }

    ${selector("harvardClassic")} > * + * {
      margin-top: var(--space-16) !important;
    }

    ${selector("documentSection")} {
      break-inside: auto;
    }

    ${selector("entryList")} {
      display: block;
    }

    ${selector("documentEntry")} + ${selector("documentEntry")} {
      margin-top: var(--space-16);
    }

    ${selector("engineeringFocused")} ${selector("documentEntry")} + ${selector("documentEntry")} {
      margin-top: var(--space-12);
    }

    ${selector("documentSectionTitle")} {
      break-after: avoid;
      page-break-after: avoid;
    }

    ${selector("entryHeading")} {
      break-inside: avoid;
      page-break-inside: avoid;
      break-after: avoid;
      page-break-after: avoid;
    }

    ${selector("documentParagraph")} {
      orphans: 3;
      widows: 3;
    }
  `;
}

// Escape chuỗi tiêu đề tài liệu HTML để tuyệt đối không chèn được thẻ/thuộc tính vào <title>.
function escapeHtmlText(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

// Render trực tiếp 3 React template hiện có thành HTML tĩnh hoàn toàn (không script, không Vite runtime).
export async function buildCvPdfHtmlDocument(
  templateId: CvTemplateId,
  document: CvDocument,
): Promise<{ html: string; ssrMs: number }> {
  const startMs = performance.now();
  const definition = getCvTemplateDefinition(templateId);
  const TemplateComponent = definition.Component;

  const [assets, prerendered] = await Promise.all([
    getStaticPdfAssets(),
    prerender(
      createElement(TemplateComponent, {
        document,
        interactiveLinks: true,
      }),
    ),
  ]);

  const markup = await new Response(prerendered.prelude).text();
  const classMap = templateStyles as Record<string, string>;

  if (classMap.paper && !markup.includes(classMap.paper)) {
    throw new CvPdfError(
      "PDF_RENDERER_UNAVAILABLE",
      503,
      "Không thể đồng bộ lớp CSS của mẫu CV khi tạo PDF.",
    );
  }

  const compiledTemplateCss = compileTemplateCssForClassMap(
    assets.rawTemplateModuleCss,
    classMap,
  );
  const nativePrintCss = buildNativePrintStylesheet(classMap);
  const safeTitle = escapeHtmlText(
    document.personalInfo.fullName.trim() || "HireUS CV",
  );

  const html = `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <title>${safeTitle}</title>
  <style>
${assets.fontCss}
${assets.globalsCss}
/* Chọn đúng tên family của TTF nhúng thay vì "Inter Variable" không có trong tài liệu PDF. */
:root { --font-family-sans: "Inter", system-ui, sans-serif; }
${compiledTemplateCss}
${nativePrintCss}
  </style>
</head>
<body>
${markup}
</body>
</html>`;

  return {
    html,
    ssrMs: Math.round(performance.now() - startMs),
  };
}
