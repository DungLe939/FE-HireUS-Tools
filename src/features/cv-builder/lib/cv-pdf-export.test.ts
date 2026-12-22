import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { createEmptyCv } from "@/features/cv-builder/data/empty-cv";
import {
  createCvPdfFileName,
  CvPdfExportError,
  downloadPagedCvPdf,
  exportCvPdfFromServer,
  getPdfExportBlockReason,
  isPagedPreviewCurrent,
  type CvPdfDocumentWriter,
} from "@/features/cv-builder/lib/cv-pdf-export";

// Đọc cấu hình trang để kiểm tra PDF trực tiếp vẫn theo đúng khổ A4 dọc của Paged.js.
const printPreviewSource = readFileSync(
  new URL("../components/cv-print-preview.tsx", import.meta.url),
  "utf8",
);
const printCssSource = readFileSync(
  new URL("../styles/cv-builder.module.css", import.meta.url),
  "utf8",
);

describe("CV PDF export readiness", () => {
  // Giữ kích thước trang A4 dọc nhất quán giữa phần xem trước và tệp tải trực tiếp.
  it("keeps the Paged.js output at upright A4 portrait size", () => {
    expect(printPreviewSource).toContain("size: A4 portrait;");
    expect(printCssSource).toContain("size: A4 portrait !important;");
    expect(printCssSource).toMatch(
      /\.printDocumentRoot :global\(\.pagedjs_page\)\s*\{[^}]*width: 210mm !important;[\s\S]*?height: 297mm !important;/,
    );
    expect(printCssSource).toMatch(
      /\.printDocumentRoot :global\(\.pagedjs_sheet\)\s*\{[^}]*width: 210mm !important;[\s\S]*?height: 297mm !important;/,
    );
    expect(printCssSource).not.toMatch(/size:\s*A4 landscape/i);
    expect(printCssSource).not.toMatch(/rotate\(\s*-?90deg\s*\)/i);
    expect(printPreviewSource).not.toContain("window.print()");
  });

  // Chặn bản CV trống, preview chưa xong và lỗi validation hiện hành.
  it("blocks documents that are empty, not ready, or invalid", () => {
    expect(
      getPdfExportBlockReason({
        hasContent: false,
        status: "ready",
        hasValidationErrors: false,
      }),
    ).toBe("empty-cv");
    expect(
      getPdfExportBlockReason({
        hasContent: true,
        status: "loading",
        hasValidationErrors: false,
      }),
    ).toBe("preview-not-ready");
    expect(
      getPdfExportBlockReason({
        hasContent: true,
        status: "ready",
        hasValidationErrors: true,
      }),
    ).toBe("validation-errors");
  });

  // Chỉ dùng fingerprint hiện hành để ngăn xuất CV đang hiển thị dữ liệu cũ.
  it("accepts a ready and valid document and rejects stale pagination", () => {
    expect(
      getPdfExportBlockReason({
        hasContent: true,
        status: "ready",
        hasValidationErrors: false,
      }),
    ).toBeNull();
    expect(isPagedPreviewCurrent("ready", "same", "same")).toBe(true);
    expect(isPagedPreviewCurrent("ready", "old", "new")).toBe(false);
    expect(isPagedPreviewCurrent("loading", "same", "same")).toBe(false);
    expect(isPagedPreviewCurrent("ready", null, "same")).toBe(false);
  });

  // Tạo tên file hợp lệ từ tên tiếng Việt và dùng tên dự phòng khi CV chưa có họ tên.
  it("creates a safe and readable PDF filename", () => {
    expect(createCvPdfFileName("Nguyễn Minh An")).toBe("nguyen-minh-an.pdf");
    expect(createCvPdfFileName("---")).toBe("hireus-cv.pdf");
  });

  // Raster hóa từng trang theo thứ tự, tạo trang A4 riêng và kích hoạt tải file một lần.
  it("downloads each paged preview as a separate A4 page without Browser Print", async () => {
    const firstPage = {} as HTMLElement;
    const secondPage = {} as HTMLElement;
    const firstCanvas = {
      width: 1588,
      height: 2246,
      toDataURL: vi.fn(() => "data:image/jpeg;base64,first"),
    } as unknown as HTMLCanvasElement;
    const secondCanvas = {
      width: 1588,
      height: 2246,
      toDataURL: vi.fn(() => "data:image/jpeg;base64,second"),
    } as unknown as HTMLCanvasElement;
    const renderPage = vi.fn(async (_page: HTMLElement, index: number) =>
      index === 0 ? firstCanvas : secondCanvas,
    );
    const addPage = vi.fn();
    const addImage = vi.fn();
    const save = vi.fn();
    const createDocument = vi.fn(async () =>
      ({ addPage, addImage, save }) as unknown as CvPdfDocumentWriter,
    );

    await downloadPagedCvPdf([firstPage, secondPage], "my-cv.pdf", {
      renderPage,
      createDocument,
    });

    expect(createDocument).toHaveBeenCalledOnce();
    expect(renderPage).toHaveBeenNthCalledWith(1, firstPage, 0);
    expect(renderPage).toHaveBeenNthCalledWith(2, secondPage, 1);
    expect(addPage).toHaveBeenCalledOnce();
    expect(addPage).toHaveBeenCalledWith("a4", "portrait");
    expect(addImage).toHaveBeenNthCalledWith(
      1,
      "data:image/jpeg;base64,first",
      "JPEG",
      0,
      0,
      210,
      297,
      "cv-page-1",
      "MEDIUM",
    );
    expect(addImage).toHaveBeenNthCalledWith(
      2,
      "data:image/jpeg;base64,second",
      "JPEG",
      0,
      0,
      210,
      297,
      "cv-page-2",
      "MEDIUM",
    );
    expect(firstCanvas.width).toBe(0);
    expect(secondCanvas.height).toBe(0);
    expect(save).toHaveBeenCalledOnce();
    expect(save).toHaveBeenCalledWith("my-cv.pdf");
  });

  // Từ chối xuất thiếu trang thay vì tải về PDF rỗng.
  it("rejects an empty page list before creating the PDF document", async () => {
    const createDocument = vi.fn();

    await expect(
      downloadPagedCvPdf([], "empty.pdf", { createDocument }),
    ).rejects.toThrow("Không có trang Paged.js để xuất PDF.");
    expect(createDocument).not.toHaveBeenCalled();
  });
});

describe("exportCvPdfFromServer (ATS-02C)", () => {
  // Xuất trực tiếp bản nháp chưa lưu qua POST /api/cv-builder/export-pdf và giữ nguyên dữ liệu gốc.
  it("gửi bản nháp chưa lưu tới endpoint máy chủ và tải PDF trực tiếp mà không gọi API lưu CV", async () => {
    const draft = createEmptyCv();
    draft.personalInfo.fullName = "Lê Minh Bản Nháp";
    draft.summary = "Thay đổi chưa lưu ở Editor.";
    const originalSnapshot = JSON.stringify(draft);

    const downloaded: Array<{ fileName: string; size: number }> = [];
    const fetcher = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      expect(url).toBe("/api/cv-builder/export-pdf");
      expect(init?.method).toBe("POST");
      expect(init?.credentials).toBe("same-origin");
      const sent = JSON.parse(String(init?.body)) as {
        templateId: string;
        document: { summary: string };
      };
      expect(sent.templateId).toBe("engineering-project-focused");
      expect(sent.document.summary).toBe("Thay đổi chưa lưu ở Editor.");
      return new Response(Uint8Array.from([37, 80, 68, 70, 45]), {
        status: 200,
        headers: { "Content-Type": "application/pdf" },
      });
    });

    const result = await exportCvPdfFromServer(
      {
        templateId: "engineering-project-focused",
        document: draft,
      },
      {
        fetcher,
        downloadBlob: (blob, fileName) => {
          downloaded.push({ fileName, size: blob.size });
        },
      },
    );

    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(result.fileName).toBe("le-minh-ban-nhap.pdf");
    expect(downloaded).toEqual([{ fileName: "le-minh-ban-nhap.pdf", size: 5 }]);
    expect(JSON.stringify(draft)).toBe(originalSnapshot);
  });

  // Tuyệt đối không fallback sang raster khi server trả lỗi và giữ nguyên mã lỗi cho UI hiển thị.
  it("không tự động fallback sang raster khi máy chủ trả lỗi 503 hoặc 429", async () => {
    const draft = createEmptyCv();
    draft.personalInfo.fullName = "Nguyễn Bình";
    const downloadBlob = vi.fn();

    await expect(
      exportCvPdfFromServer(
        { templateId: "modern-clean", document: draft },
        {
          downloadBlob,
          fetcher: async () =>
            new Response(JSON.stringify({ code: "PDF_RENDER_BUSY" }), {
              status: 429,
              headers: { "Content-Type": "application/json" },
            }),
        },
      ),
    ).rejects.toMatchObject({ code: "busy", status: 429 });

    expect(downloadBlob).not.toHaveBeenCalled();
  });

  // Xử lý 401 refresh tối đa 1 lần và hủy tải tệp nếu người dùng đổi tài khoản trong lúc request đang chạy.
  it("làm mới phiên khi gặp 401, gọi onUnauthorized nếu hết hạn và chặn tải khi chuyển tài khoản", async () => {
    const draft = createEmptyCv();
    draft.personalInfo.fullName = "User A";
    const downloadBlob = vi.fn();
    const onUnauthorized = vi.fn();
    const getAccessToken = vi
      .fn()
      .mockResolvedValueOnce("old-token")
      .mockResolvedValueOnce(null);

    await expect(
      exportCvPdfFromServer(
        {
          templateId: "modern-clean",
          document: draft,
          auth: {
            getSessionContext: () => ({
              accountEpoch: 1,
              userId: "user-a",
              status: "authenticated",
            }),
            getAccessToken,
            onUnauthorized,
          },
        },
        {
          downloadBlob,
          fetcher: async () =>
            new Response(JSON.stringify({ code: "UNAUTHENTICATED" }), {
              status: 401,
              headers: { "Content-Type": "application/json" },
            }),
        },
      ),
    ).rejects.toBeInstanceOf(CvPdfExportError);

    expect(onUnauthorized).toHaveBeenCalledWith({
      expectedAccountEpoch: 1,
      expectedUserId: "user-a",
      failedAccessToken: "old-token",
    });
    expect(downloadBlob).not.toHaveBeenCalled();

    // Kịch bản chuyển tài khoản khi đang await phản hồi từ server: tuyệt đối không tải tệp của phiên cũ.
    let currentSession = { accountEpoch: 1, userId: "user-a" as string | null, status: "authenticated" as const };
    await expect(
      exportCvPdfFromServer(
        {
          templateId: "harvard-classic",
          document: draft,
          auth: {
            getSessionContext: () => currentSession,
            getAccessToken: async () => "token-a",
          },
        },
        {
          downloadBlob,
          fetcher: async () => {
            currentSession = { accountEpoch: 2, userId: "user-b", status: "authenticated" };
            return new Response(Uint8Array.from([37, 80, 68, 70]), {
              status: 200,
              headers: { "Content-Type": "application/pdf" },
            });
          },
        },
      ),
    ).rejects.toMatchObject({ code: "stale-session" });

    expect(downloadBlob).not.toHaveBeenCalled();
  });
});
