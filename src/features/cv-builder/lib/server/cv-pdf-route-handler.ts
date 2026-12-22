import "server-only";
import { NextResponse } from "next/server";
import {
  authenticatePdfExportRequest,
  verifySameOriginPdfRequest,
  type PdfExportAuthResult,
} from "@/features/cv-builder/lib/server/cv-pdf-auth";
import { getSharedCvPdfRenderer } from "@/features/cv-builder/lib/server/cv-pdf-chromium-renderer";
import {
  CvPdfError,
  type CvPdfServerRenderer,
} from "@/features/cv-builder/lib/server/cv-pdf-types";
import {
  readBoundedJsonBody,
  validateExportPdfPayload,
} from "@/features/cv-builder/lib/server/cv-pdf-validation";

export interface ExportPdfRouteDependencies {
  verifySameOrigin?: (request: Request) => void;
  authenticate?: (request: Request) => Promise<PdfExportAuthResult>;
  getRenderer?: () => CvPdfServerRenderer;
}

// Trả về JSON lỗi an toàn, tuyệt đối không kèm stack trace, driver error hoặc dữ liệu cá nhân trong CV.
function createSafeErrorResponse(error: unknown): Response {
  if (error instanceof CvPdfError) {
    return NextResponse.json(
      { code: error.code, message: error.message },
      {
        status: error.status,
        headers: {
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        },
      },
    );
  }

  return NextResponse.json(
    {
      code: "PDF_RENDERER_UNAVAILABLE",
      message: "Không thể tạo tệp PDF lúc này. Vui lòng thử lại sau.",
    },
    {
      status: 503,
      headers: {
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    },
  );
}

// Xử lý POST /api/cv-builder/export-pdf: kiểm tra CSRF Origin, auth SSR, validate JSON <= 200 KB và trả nhị phân PDF A4.
export async function handleExportPdfPost(
  request: Request,
  dependencies: ExportPdfRouteDependencies = {},
): Promise<Response> {
  try {
    const verifyOrigin = dependencies.verifySameOrigin ?? verifySameOriginPdfRequest;
    const authenticate = dependencies.authenticate ?? authenticatePdfExportRequest;
    const getRenderer = dependencies.getRenderer ?? getSharedCvPdfRenderer;

    verifyOrigin(request);
    const authResult = await authenticate(request);
    const ownerId =
      authResult.userId ??
      (authResult.mode === "development-opt-in" ? "__dev-opt-in__" : undefined);

    const rawBody = await readBoundedJsonBody(request);
    const validated = validateExportPdfPayload(rawBody);

    const renderer = getRenderer();
    const result = await renderer.render({
      templateId: validated.templateId,
      document: validated.document,
      ownerId,
      signal: request.signal,
    });

    const bodyBytes = Uint8Array.from(result.pdfBuffer);
    return new Response(bodyBytes, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${result.fileName}"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return createSafeErrorResponse(error);
  }
}
