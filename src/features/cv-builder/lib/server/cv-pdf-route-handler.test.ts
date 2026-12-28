import { describe, expect, it, vi } from "vitest";
import { createEmptyCv } from "@/features/cv-builder/data/empty-cv";
import { authenticatePdfExportRequest } from "@/features/cv-builder/lib/server/cv-pdf-auth";
import { handleExportPdfPost } from "@/features/cv-builder/lib/server/cv-pdf-route-handler";
import { CvPdfError, type CvPdfServerRenderer } from "@/features/cv-builder/lib/server/cv-pdf-types";

// Tạo payload xuất PDF hợp lệ cho các ca kiểm thử Route Handler.
function makeValidBody() {
  const document = createEmptyCv();
  document.personalInfo.fullName = "Phạm Văn Hợp Lệ";
  document.summary = "Kinh nghiệm kiểm thử bảo mật endpoint xuất PDF.";
  return JSON.stringify({
    templateId: "modern-clean",
    document,
  });
}

describe("cv-pdf-route-handler & auth/origin security", () => {
  // Bắt buộc xác thực trong production và chặn hoàn toàn ý định bypass qua header/flag client hay biến dev.
  it("từ chối HTTP 401 khi chưa đăng nhập và không thể bật bypass dev ở production", async () => {
    const req = new Request("https://hireus.example/api/cv-builder/export-pdf", {
      method: "POST",
      headers: {
        origin: "https://hireus.example",
        "sec-fetch-site": "same-origin",
        "x-development-storage": "enabled",
        "x-auth-bypass": "true",
      },
      body: makeValidBody(),
    });

    await expect(
      authenticatePdfExportRequest(req, {
        nodeEnv: "production",
        allowDevNoAuth: "true",
        getSupabaseClient: async () => null,
      }),
    ).rejects.toMatchObject({ code: "UNAUTHENTICATED", status: 401 });

    const response = await handleExportPdfPost(req, {
      authenticate: () =>
        authenticatePdfExportRequest(req, {
          nodeEnv: "production",
          allowDevNoAuth: "true",
          getSupabaseClient: async () => null,
        }),
    });
    expect(response.status).toBe(401);
    const json = (await response.json()) as { code: string };
    expect(json.code).toBe("UNAUTHENTICATED");
  });

  // Kiểm tra Origin/Sec-Fetch-Site để chống CSRF từ trang web khác hoặc request thiếu Origin.
  it("trả HTTP 403 FORBIDDEN_ORIGIN khi Origin hoặc Sec-Fetch-Site không khớp cùng nguồn", async () => {
    const crossOriginReq = new Request("http://localhost:3000/api/cv-builder/export-pdf", {
      method: "POST",
      headers: {
        origin: "https://evil.test",
        "sec-fetch-site": "cross-site",
      },
      body: makeValidBody(),
    });
    const r1 = await handleExportPdfPost(crossOriginReq);
    expect(r1.status).toBe(403);
    expect(((await r1.json()) as { code: string }).code).toBe("FORBIDDEN_ORIGIN");

    const missingOriginReq = new Request("http://localhost:3000/api/cv-builder/export-pdf", {
      method: "POST",
      body: makeValidBody(),
    });
    const r2 = await handleExportPdfPost(missingOriginReq);
    expect(r2.status).toBe(403);
    expect(((await r2.json()) as { code: string }).code).toBe("FORBIDDEN_ORIGIN");

    // Khi next start gán URL nội bộ localhost nhưng Host thật là 127.0.0.1:3027, request cùng Host vẫn phải vượt Origin check tới Auth (401).
    const loopbackHostReq = new Request("http://localhost:3027/api/cv-builder/export-pdf", {
      method: "POST",
      headers: {
        host: "127.0.0.1:3027",
        origin: "http://127.0.0.1:3027",
        "sec-fetch-site": "same-origin",
      },
      body: makeValidBody(),
    });
    const r3 = await handleExportPdfPost(loopbackHostReq, {
      authenticate: () =>
        authenticatePdfExportRequest(loopbackHostReq, {
          nodeEnv: "production",
          getSupabaseClient: async () => null,
        }),
    });
    expect(r3.status).toBe(401);
  });

  // Trả HTTP 200 kèm đủ header an toàn khi đã xác thực và renderer thành công.
  it("trả PDF hợp lệ với Content-Type, Content-Disposition, Cache-Control và nosniff", async () => {
    const req = new Request("http://localhost:3000/api/cv-builder/export-pdf", {
      method: "POST",
      headers: {
        origin: "http://localhost:3000",
        "sec-fetch-site": "same-origin",
        "content-type": "application/json",
      },
      body: makeValidBody(),
    });

    const fakePdf = Buffer.from("%PDF-1.4\n%%EOF");
    const mockRenderer: CvPdfServerRenderer = {
      render: vi.fn(async () => ({
        pdfBuffer: fakePdf,
        fileName: "pham-van-hop-le.pdf",
        pageCount: 1,
        telemetry: {
          totalMs: 42,
          queueWaitMs: 0,
          ssrMs: 5,
          pdfEngineMs: 30,
          pageCount: 1,
          pdfBytes: fakePdf.length,
          externalRequestsBlocked: 0,
          recoveredFromCrash: false,
          sandboxRequested: true,
          sandboxVerificationStatus: "requested-only" as const,
        },
      })),
    };

    const res = await handleExportPdfPost(req, {
      authenticate: async () => ({ userId: "user-123", mode: "supabase" }),
      getRenderer: () => mockRenderer,
    });

    expect(res.status).toBe(200);
    expect(mockRenderer.render).toHaveBeenCalledWith(
      expect.objectContaining({
        templateId: "modern-clean",
        ownerId: "user-123",
      }),
    );
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(res.headers.get("content-disposition")).toBe(
      'attachment; filename="pham-van-hop-le.pdf"',
    );
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(Buffer.from(await res.arrayBuffer()).toString("utf8")).toBe("%PDF-1.4\n%%EOF");
  });

  // Che giấu lỗi driver/stack trace nội bộ khi renderer gặp sự cố không mong đợi.
  it("không làm lộ stack trace hoặc thông điệp driver nội bộ khi lỗi xảy ra", async () => {
    const req = new Request("http://localhost:3000/api/cv-builder/export-pdf", {
      method: "POST",
      headers: {
        origin: "http://localhost:3000",
        "sec-fetch-site": "same-origin",
      },
      body: makeValidBody(),
    });

    const failingRenderer: CvPdfServerRenderer = {
      render: async () => {
        throw new Error("SECRET_INTERNAL_STACK: C:\\Users\\Admin\\playwright-driver\\crash");
      },
    };

    const res = await handleExportPdfPost(req, {
      authenticate: async () => ({ userId: "user-123", mode: "supabase" }),
      getRenderer: () => failingRenderer,
    });
    expect(res.status).toBe(503);
    const text = await res.text();
    expect(text).not.toContain("SECRET_INTERNAL_STACK");
    expect(text).not.toContain("playwright-driver");
    expect(JSON.parse(text)).toMatchObject({ code: "PDF_RENDERER_UNAVAILABLE" });

    // Kiểm tra ánh xạ các mã lỗi nghiệp vụ từ renderer (422 / 429 / 504).
    for (const [code, status] of [
      ["TOO_MANY_PAGES", 422],
      ["PDF_RENDER_BUSY", 429],
      ["PDF_RENDER_TIMEOUT", 504],
    ] as const) {
      const codeRes = await handleExportPdfPost(
        new Request("http://localhost:3000/api/cv-builder/export-pdf", {
          method: "POST",
          headers: { origin: "http://localhost:3000", "sec-fetch-site": "same-origin" },
          body: makeValidBody(),
        }),
        {
          authenticate: async () => ({ userId: "user-123", mode: "supabase" }),
          getRenderer: () => ({
            render: async () => {
              throw new CvPdfError(code, status, "Controlled error");
            },
          }),
        },
      );
      expect(codeRes.status).toBe(status);
      expect(((await codeRes.json()) as { code: string }).code).toBe(code);
    }
  });
});
