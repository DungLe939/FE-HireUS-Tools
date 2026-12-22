import { describe, expect, it } from "vitest";
import { createEmptyCv } from "@/features/cv-builder/data/empty-cv";
import type { CvDocument } from "@/features/cv-builder/types/cv-document";
import {
  readBoundedJsonBody,
  sanitizePdfContentDispositionFileName,
  validateExportPdfPayload,
} from "@/features/cv-builder/lib/server/cv-pdf-validation";
import {
  CvPdfError,
  MAX_CV_PDF_DOCUMENT_BYTES,
  MAX_CV_PDF_REQUEST_BODY_BYTES,
} from "@/features/cv-builder/lib/server/cv-pdf-types";

  // Tạo một CvDocument hợp lệ tối thiểu để dùng làm nền cho các ca kiểm thử biên.
function makeSampleCv(): CvDocument {
  const doc = createEmptyCv();
  doc.personalInfo.fullName = "Nguyễn Văn Kiểm Thử";
  doc.personalInfo.email = "kiem.thu@example.test";
  doc.summary = "Tóm tắt kinh nghiệm phát triển phần mềm.";
  doc.links = [
    {
      id: "link-1",
      label: "GitHub",
      url: "https://github.com/example-demo/sample",
    },
  ];
  return doc;
}

// Tạo CvDocument chứa nội dung tiếng Việt có dấu đạt chính xác số UTF-8 bytes mục tiêu khi serialize JSON gọn.
function buildExactUtf8Document(targetBytes: number): CvDocument {
  const doc = makeSampleCv();
  doc.experience = Array.from({ length: 13 }, (_, idx) => ({
    id: `exp-boundary-${idx + 1}`,
    organization: "Phòng Kỹ thuật Phần mềm Việt Nam",
    role: "Kỹ sư Phát triển Phần mềm",
    period: "01/2026 - 12/2026",
    description: "Thiết kế giao diện tiếng Việt có dấu đầy đủ (ă, â, đ, ê, ô, ơ, ư). ".repeat(160).trim(),
  }));

  doc.experience.push({
    id: "exp-boundary-pad",
    organization: "Đệm",
    role: "Biên",
    period: "2026",
    description: "",
  });

  const baseBytes = Buffer.byteLength(JSON.stringify(doc), "utf8");
  const remaining = targetBytes - baseBytes;
  if (remaining < 0) {
    throw new Error(`Kích thước nền (${baseBytes}) đã vượt mục tiêu ${targetBytes}.`);
  }

  doc.experience[doc.experience.length - 1].description = "a".repeat(remaining);
  const finalBytes = Buffer.byteLength(JSON.stringify(doc), "utf8");
  if (finalBytes !== targetBytes) {
    throw new Error(`Không khớp biên byte: nhận ${finalBytes}, kỳ vọng ${targetBytes}.`);
  }
  return doc;
}

describe("cv-pdf-validation", () => {
  // Chấp nhận payload hợp lệ trên đủ 3 template và giữ nguyên dữ liệu gốc.
  it("xác thực thành công payload hợp lệ cho cả 3 template", () => {
    const doc = makeSampleCv();
    for (const templateId of [
      "modern-clean",
      "engineering-project-focused",
      "harvard-classic",
    ] as const) {
      const parsed = validateExportPdfPayload({ templateId, document: doc });
      expect(parsed.templateId).toBe(templateId);
      expect(parsed.document.personalInfo.fullName).toBe("Nguyễn Văn Kiểm Thử");
    }
  });

  // Từ chối template ngoài allowlist và các trường trái phép như userId, html hoặc url.
  it("từ chối template không hợp lệ, khóa thừa và trường userId", () => {
    const doc = makeSampleCv();
    expect(() =>
      validateExportPdfPayload({ templateId: "unknown-template", document: doc }),
    ).toThrowError(expect.objectContaining({ code: "INVALID_TEMPLATE_ID", status: 400 }));

    expect(() =>
      validateExportPdfPayload({
        templateId: "modern-clean",
        userId: "spoofed-user",
        document: doc,
      }),
    ).toThrowError(expect.objectContaining({ code: "INVALID_CV_PAYLOAD", status: 400 }));

    expect(() =>
      validateExportPdfPayload({
        templateId: "modern-clean",
        html: "<h1>Injected</h1>",
        document: doc,
      }),
    ).toThrowError(expect.objectContaining({ code: "INVALID_CV_PAYLOAD", status: 400 }));
  });

  // Từ chối liên kết nguy hiểm (javascript:, data:, credentials) và trùng/quá dài ID mục CV.
  it("chặn hyperlink độc hại và ID trùng hoặc vượt giới hạn code point", () => {
    const unsafeLinkDoc = makeSampleCv();
    unsafeLinkDoc.links = [
      { id: "l1", label: "Bad", url: "javascript:alert(1)" },
    ];
    expect(() =>
      validateExportPdfPayload({ templateId: "modern-clean", document: unsafeLinkDoc }),
    ).toThrowError(expect.objectContaining({ code: "INVALID_CV_PAYLOAD", status: 400 }));

    const dupIdDoc = makeSampleCv();
    dupIdDoc.skills = [
      { id: "dup", name: "TS" },
      { id: "dup", name: "JS" },
    ];
    expect(() =>
      validateExportPdfPayload({ templateId: "modern-clean", document: dupIdDoc }),
    ).toThrowError(expect.objectContaining({ code: "INVALID_CV_PAYLOAD", status: 400 }));

    const longIdDoc = makeSampleCv();
    longIdDoc.skills = [{ id: "🚀".repeat(129), name: "TS" }];
    expect(() =>
      validateExportPdfPayload({ templateId: "modern-clean", document: longIdDoc }),
    ).toThrowError(expect.objectContaining({ code: "INVALID_CV_PAYLOAD", status: 400 }));
  });

  // Chặn HTTP request body vượt 256 KiB (262.144 bytes) ngay khi đọc stream, kể cả khi thiếu header Content-Length.
  it("chặn payload vượt 256 KiB trước khi parse dù có hay không có Content-Length", async () => {
    const oversizedText = "x".repeat(MAX_CV_PDF_REQUEST_BODY_BYTES + 10);
    const encoder = new TextEncoder();

    // Trường hợp 1: có Content-Length vượt ngưỡng 256 KiB.
    const reqWithHeader = new Request("http://localhost:3000/api/cv-builder/export-pdf", {
      method: "POST",
      headers: { "content-length": String(MAX_CV_PDF_REQUEST_BODY_BYTES + 10) },
      body: oversizedText,
    });
    await expect(readBoundedJsonBody(reqWithHeader)).rejects.toMatchObject({
      code: "PAYLOAD_TOO_LARGE",
      status: 413,
    });

    // Trường hợp 2: stream nhiều chunk không khai báo Content-Length vượt ngưỡng 256 KiB.
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('{"templateId":"modern-clean","padding":"'));
        controller.enqueue(encoder.encode("a".repeat(MAX_CV_PDF_REQUEST_BODY_BYTES)));
        controller.enqueue(encoder.encode('"}'));
        controller.close();
      },
    });
    const reqWithoutLength = new Request("http://localhost:3000/api/cv-builder/export-pdf", {
      method: "POST",
      body: stream,
      duplex: "half",
    } as RequestInit);

    let capturedError: unknown;
    try {
      await readBoundedJsonBody(reqWithoutLength);
    } catch (error) {
      capturedError = error;
    }
    expect(capturedError).toBeInstanceOf(CvPdfError);
    expect((capturedError as CvPdfError).code).toBe("PAYLOAD_TOO_LARGE");
    expect((capturedError as CvPdfError).status).toBe(413);
  });

  // Phân tách 2 ngưỡng: envelope HTTP <= 256 KiB cho phép CvDocument đúng 200.000 UTF-8 bytes tiếng Việt đi qua và chặn 200.001 bytes.
  it("cho phép CvDocument tiếng Việt đúng 200.000 bytes (dù envelope vượt 200.000 bytes) và từ chối 200.001 bytes", async () => {
    const docAtExactLimit = buildExactUtf8Document(MAX_CV_PDF_DOCUMENT_BYTES);
    const envelopeJson = JSON.stringify({
      templateId: "engineering-project-focused",
      document: docAtExactLimit,
    });
    expect(Buffer.byteLength(envelopeJson, "utf8")).toBeGreaterThan(MAX_CV_PDF_DOCUMENT_BYTES);
    expect(Buffer.byteLength(envelopeJson, "utf8")).toBeLessThanOrEqual(MAX_CV_PDF_REQUEST_BODY_BYTES);

    const parsedBody = await readBoundedJsonBody(
      new Request("http://localhost:3000/api/cv-builder/export-pdf", {
        method: "POST",
        body: envelopeJson,
      }),
    );
    const validated = validateExportPdfPayload(parsedBody);
    expect(validated.templateId).toBe("engineering-project-focused");
    expect(Buffer.byteLength(JSON.stringify(validated.document), "utf8")).toBe(MAX_CV_PDF_DOCUMENT_BYTES);

    const docOverLimit = buildExactUtf8Document(MAX_CV_PDF_DOCUMENT_BYTES + 1);
    expect(() =>
      validateExportPdfPayload({
        templateId: "engineering-project-focused",
        document: docOverLimit,
      }),
    ).toThrowError(expect.objectContaining({ code: "PAYLOAD_TOO_LARGE", status: 413 }));
  });

  // Trả HTTP 504 và hủy stream reader nếu client mở kết nối nhưng treo không gửi xong body trong readTimeoutMs.
  it("hủy đọc stream và trả HTTP 504 PDF_RENDER_TIMEOUT khi request body bị treo", async () => {
    let cancelCalled = false;
    const hangingStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"templateId":"modern-clean"'));
      },
      cancel() {
        cancelCalled = true;
      },
    });
    const hangingReq = new Request("http://localhost:3000/api/cv-builder/export-pdf", {
      method: "POST",
      body: hangingStream,
      duplex: "half",
    } as RequestInit);

    await expect(
      readBoundedJsonBody(hangingReq, MAX_CV_PDF_REQUEST_BODY_BYTES, 40),
    ).rejects.toMatchObject({
      code: "PDF_RENDER_TIMEOUT",
      status: 504,
    });
    expect(cancelCalled).toBe(true);
  });

  // Đảm bảo filename Content-Disposition không chứa ký tự xuống dòng, ngoặc kép hay ký tự ngoài ASCII an toàn.
  it("làm sạch tên tệp PDF trong header Content-Disposition", () => {
    expect(sanitizePdfContentDispositionFileName('Nguyễn Minh An\r\n"bad')).toBe(
      "nguyen-minh-an-bad.pdf",
    );
    expect(sanitizePdfContentDispositionFileName("   ")).toBe("hireus-cv.pdf");
  });
});
