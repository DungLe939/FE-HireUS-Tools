import "server-only";
import { hasCvPreviewContent } from "@/features/cv-builder/lib/cv-document-utils";
import { createCvPdfFileName } from "@/features/cv-builder/lib/cv-pdf-export";
import { isCvTemplateId } from "@/features/cv-builder/lib/cv-repository";
import { validateCvDocument } from "@/features/cv-builder/lib/cv-validation";
import type { CvDocument, CvTemplateId } from "@/features/cv-builder/types/cv-document";
import {
  CvPdfError,
  DEFAULT_PDF_BODY_READ_TIMEOUT_MS,
  MAX_CV_PDF_DOCUMENT_BYTES,
  MAX_CV_PDF_REQUEST_BODY_BYTES,
} from "@/features/cv-builder/lib/server/cv-pdf-types";

const MAX_ARRAY_ITEMS_PER_SECTION = 100;
const MAX_ID_CODE_POINTS = 128;
const MAX_SHORT_FIELD_LENGTH = 500;
const MAX_TEXT_FIELD_LENGTH = 20_000;

const ROOT_KEYS = new Set(["templateId", "document"]);
const DOCUMENT_KEYS = new Set([
  "personalInfo",
  "summary",
  "education",
  "experience",
  "projects",
  "skills",
  "links",
  "achievements",
]);
const PERSONAL_INFO_KEYS = ["fullName", "headline", "email", "phone", "location"] as const;

export interface ValidatedExportPdfInput {
  templateId: CvTemplateId;
  document: CvDocument;
}

// Kiểm tra object thuần (không null, không mảng) và chỉ chứa các khóa trong allowlist.
function assertExactAllowedKeys(
  value: unknown,
  allowedKeys: ReadonlySet<string>,
  contextLabel: string,
): asserts value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new CvPdfError(
      "INVALID_CV_PAYLOAD",
      400,
      `Dữ liệu ${contextLabel} không đúng định dạng đối tượng.`,
    );
  }

  for (const key of Object.keys(value)) {
    if (!allowedKeys.has(key)) {
      throw new CvPdfError(
        "INVALID_CV_PAYLOAD",
        400,
        `Trường dữ liệu không được phép xuất hiện trong ${contextLabel}.`,
      );
    }
  }
}

// Xác thực giá trị chuỗi nằm trong giới hạn ký tự an toàn.
function assertBoundedString(
  value: unknown,
  maxLength: number,
  fieldLabel: string,
): string {
  if (typeof value !== "string") {
    throw new CvPdfError(
      "INVALID_CV_PAYLOAD",
      400,
      `Trường ${fieldLabel} phải là chuỗi ký tự.`,
    );
  }
  if (value.length > maxLength) {
    throw new CvPdfError(
      "INVALID_CV_PAYLOAD",
      400,
      `Trường ${fieldLabel} vượt quá giới hạn độ dài cho phép.`,
    );
  }
  return value;
}

// Xác thực ID mục CV theo chuẩn Unicode code point (1..128, không toàn khoảng trắng) và không trùng trong cùng section.
function assertUniqueItemId(
  idValue: unknown,
  seenIds: Set<string>,
  sectionLabel: string,
): string {
  if (typeof idValue !== "string") {
    throw new CvPdfError(
      "INVALID_CV_PAYLOAD",
      400,
      `Mã mục trong ${sectionLabel} phải là chuỗi.`,
    );
  }
  const codePointLength = Array.from(idValue).length;
  if (codePointLength === 0 || codePointLength > MAX_ID_CODE_POINTS || idValue.trim().length === 0) {
    throw new CvPdfError(
      "INVALID_CV_PAYLOAD",
      400,
      `Mã mục trong ${sectionLabel} không hợp lệ hoặc vượt quá ${MAX_ID_CODE_POINTS} ký tự.`,
    );
  }
  if (seenIds.has(idValue)) {
    throw new CvPdfError(
      "INVALID_CV_PAYLOAD",
      400,
      `Phát hiện mã mục bị trùng trong ${sectionLabel}.`,
    );
  }
  seenIds.add(idValue);
  return idValue;
}

// Đọc từng mục của một section theo đúng schema khóa và giới hạn độ dài, không làm thay đổi nội dung người dùng.
function validateSectionItems<T>(
  rawArray: unknown,
  sectionLabel: string,
  allowedKeys: readonly string[],
  buildItem: (record: Record<string, unknown>, id: string) => T,
): T[] {
  if (!Array.isArray(rawArray) || rawArray.length > MAX_ARRAY_ITEMS_PER_SECTION) {
    throw new CvPdfError(
      "INVALID_CV_PAYLOAD",
      400,
      `Danh sách ${sectionLabel} không hợp lệ hoặc vượt quá ${MAX_ARRAY_ITEMS_PER_SECTION} mục.`,
    );
  }

  const allowedSet = new Set(allowedKeys);
  const seenIds = new Set<string>();
  const validated: T[] = [];

  for (const item of rawArray) {
    assertExactAllowedKeys(item, allowedSet, sectionLabel);
    const id = assertUniqueItemId(item.id, seenIds, sectionLabel);
    validated.push(buildItem(item, id));
  }

  return validated;
}

// Đọc JSON body với giới hạn byte HTTP 256 KiB và timeout đọc stream trước khi JSON.parse, kể cả khi thiếu Content-Length.
export async function readBoundedJsonBody(
  request: Pick<Request, "headers" | "body" | "arrayBuffer"> & { signal?: AbortSignal },
  maxBytes = MAX_CV_PDF_REQUEST_BODY_BYTES,
  readTimeoutMs = DEFAULT_PDF_BODY_READ_TIMEOUT_MS,
): Promise<unknown> {
  if (request.signal?.aborted) {
    throw new CvPdfError("PDF_RENDER_TIMEOUT", 504, "Yêu cầu xuất PDF đã bị hủy.");
  }

  const rawContentLength = request.headers.get("content-length");
  if (rawContentLength !== null) {
    const declaredLength = Number(rawContentLength);
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
      throw new CvPdfError(
        "PAYLOAD_TOO_LARGE",
        413,
        `Dữ liệu yêu cầu vượt quá giới hạn ${maxBytes} bytes.`,
      );
    }
  }

  let rawBuffer: Uint8Array;
  if (request.body) {
    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    let timedOutError: CvPdfError | null = null;
    let readTimer: NodeJS.Timeout | undefined;
    let abortHandler: (() => void) | undefined;

    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      const failWithTimeout = (message: string) => {
        if (timedOutError) {
          return;
        }
        timedOutError = new CvPdfError("PDF_RENDER_TIMEOUT", 504, message);
        void reader
          .cancel()
          .catch(() => undefined)
          .finally(() => {
            reject(timedOutError);
          });
      };

      readTimer = setTimeout(() => {
        failWithTimeout("Quá thời gian đọc nội dung yêu cầu xuất PDF.");
      }, readTimeoutMs);

      if (request.signal) {
        abortHandler = () => {
          failWithTimeout("Yêu cầu xuất PDF đã bị hủy khi đang truyền dữ liệu.");
        };
        request.signal.addEventListener("abort", abortHandler, { once: true });
      }
    });

    try {
      while (true) {
        const readResult = await Promise.race([reader.read(), timeoutPromise]);
        if (timedOutError) {
          throw timedOutError;
        }
        const { done, value } = readResult;
        if (done) {
          break;
        }
        if (value) {
          totalBytes += value.byteLength;
          if (totalBytes > maxBytes) {
            await reader.cancel().catch(() => undefined);
            throw new CvPdfError(
              "PAYLOAD_TOO_LARGE",
              413,
              `Dữ liệu yêu cầu vượt quá giới hạn ${maxBytes} bytes.`,
            );
          }
          chunks.push(value);
        }
      }
    } finally {
      if (readTimer) {
        clearTimeout(readTimer);
      }
      if (request.signal && abortHandler) {
        request.signal.removeEventListener("abort", abortHandler);
      }
      reader.releaseLock();
    }

    rawBuffer = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      rawBuffer.set(chunk, offset);
      offset += chunk.byteLength;
    }
  } else {
    let abTimer: NodeJS.Timeout | undefined;
    const abTimeout = new Promise<never>((_resolve, reject) => {
      abTimer = setTimeout(() => {
        reject(new CvPdfError("PDF_RENDER_TIMEOUT", 504, "Quá thời gian đọc nội dung yêu cầu xuất PDF."));
      }, readTimeoutMs);
    });
    const ab = await Promise.race([request.arrayBuffer(), abTimeout]).finally(() => {
      if (abTimer) {
        clearTimeout(abTimer);
      }
    });
    if (ab.byteLength > maxBytes) {
      throw new CvPdfError(
        "PAYLOAD_TOO_LARGE",
        413,
        `Dữ liệu yêu cầu vượt quá giới hạn ${maxBytes} bytes.`,
      );
    }
    rawBuffer = new Uint8Array(ab);
  }

  if (rawBuffer.byteLength === 0) {
    throw new CvPdfError("INVALID_CV_PAYLOAD", 400, "Thiếu nội dung JSON để xuất PDF.");
  }

  let decodedText: string;
  try {
    decodedText = new TextDecoder("utf-8", { fatal: true }).decode(rawBuffer);
  } catch {
    throw new CvPdfError("INVALID_CV_PAYLOAD", 400, "Nội dung UTF-8 không hợp lệ.");
  }

  try {
    return JSON.parse(decodedText) as unknown;
  } catch {
    throw new CvPdfError("INVALID_CV_PAYLOAD", 400, "Nội dung JSON không đúng cú pháp.");
  }
}

// Xác thực đầy đủ payload xuất PDF: allowlist template, cấu trúc CvDocument, liên kết HTTPS an toàn và dung lượng <= 200 KB.
export function validateExportPdfPayload(raw: unknown): ValidatedExportPdfInput {
  assertExactAllowedKeys(raw, ROOT_KEYS, "yêu cầu xuất PDF");

  if (!isCvTemplateId(raw.templateId)) {
    throw new CvPdfError(
      "INVALID_TEMPLATE_ID",
      400,
      "Mẫu CV không thuộc danh sách mẫu được hỗ trợ.",
    );
  }

  const rawDoc = raw.document;
  assertExactAllowedKeys(rawDoc, DOCUMENT_KEYS, "CvDocument");
  for (const key of DOCUMENT_KEYS) {
    if (!(key in rawDoc)) {
      throw new CvPdfError(
        "INVALID_CV_PAYLOAD",
        400,
        `CvDocument thiếu trường bắt buộc ${key}.`,
      );
    }
  }

  assertExactAllowedKeys(rawDoc.personalInfo, new Set(PERSONAL_INFO_KEYS), "personalInfo");
  const rawPersonal = rawDoc.personalInfo as Record<string, unknown>;
  const personalInfo = {
    fullName: assertBoundedString(rawPersonal.fullName, MAX_SHORT_FIELD_LENGTH, "personalInfo.fullName"),
    headline: assertBoundedString(rawPersonal.headline, MAX_SHORT_FIELD_LENGTH, "personalInfo.headline"),
    email: assertBoundedString(rawPersonal.email, MAX_SHORT_FIELD_LENGTH, "personalInfo.email"),
    phone: assertBoundedString(rawPersonal.phone, MAX_SHORT_FIELD_LENGTH, "personalInfo.phone"),
    location: assertBoundedString(rawPersonal.location, MAX_SHORT_FIELD_LENGTH, "personalInfo.location"),
  };

  const summary = assertBoundedString(rawDoc.summary, MAX_TEXT_FIELD_LENGTH, "summary");

  const education = validateSectionItems(
    rawDoc.education,
    "education",
    ["id", "school", "program", "period", "details"],
    (item, id) => ({
      id,
      school: assertBoundedString(item.school, MAX_SHORT_FIELD_LENGTH, "education.school"),
      program: assertBoundedString(item.program, MAX_SHORT_FIELD_LENGTH, "education.program"),
      period: assertBoundedString(item.period, MAX_SHORT_FIELD_LENGTH, "education.period"),
      details: assertBoundedString(item.details, MAX_TEXT_FIELD_LENGTH, "education.details"),
    }),
  );

  const experience = validateSectionItems(
    rawDoc.experience,
    "experience",
    ["id", "organization", "role", "period", "description"],
    (item, id) => ({
      id,
      organization: assertBoundedString(item.organization, MAX_SHORT_FIELD_LENGTH, "experience.organization"),
      role: assertBoundedString(item.role, MAX_SHORT_FIELD_LENGTH, "experience.role"),
      period: assertBoundedString(item.period, MAX_SHORT_FIELD_LENGTH, "experience.period"),
      description: assertBoundedString(item.description, MAX_TEXT_FIELD_LENGTH, "experience.description"),
    }),
  );

  const projects = validateSectionItems(
    rawDoc.projects,
    "projects",
    ["id", "name", "technologies", "description"],
    (item, id) => ({
      id,
      name: assertBoundedString(item.name, MAX_SHORT_FIELD_LENGTH, "projects.name"),
      technologies: assertBoundedString(item.technologies, MAX_SHORT_FIELD_LENGTH, "projects.technologies"),
      description: assertBoundedString(item.description, MAX_TEXT_FIELD_LENGTH, "projects.description"),
    }),
  );

  const skills = validateSectionItems(
    rawDoc.skills,
    "skills",
    ["id", "name"],
    (item, id) => ({
      id,
      name: assertBoundedString(item.name, MAX_SHORT_FIELD_LENGTH, "skills.name"),
    }),
  );

  const links = validateSectionItems(
    rawDoc.links,
    "links",
    ["id", "label", "url"],
    (item, id) => ({
      id,
      label: assertBoundedString(item.label, MAX_SHORT_FIELD_LENGTH, "links.label"),
      url: assertBoundedString(item.url, 2048, "links.url"),
    }),
  );

  const achievements = validateSectionItems(
    rawDoc.achievements,
    "achievements",
    ["id", "title", "description"],
    (item, id) => ({
      id,
      title: assertBoundedString(item.title, MAX_SHORT_FIELD_LENGTH, "achievements.title"),
      description: assertBoundedString(item.description, MAX_TEXT_FIELD_LENGTH, "achievements.description"),
    }),
  );

  const document: CvDocument = {
    personalInfo,
    summary,
    education,
    experience,
    projects,
    skills,
    links,
    achievements,
  };

  if (Buffer.byteLength(JSON.stringify(document), "utf8") > MAX_CV_PDF_DOCUMENT_BYTES) {
    throw new CvPdfError(
      "PAYLOAD_TOO_LARGE",
      413,
      `Kích thước CvDocument vượt quá giới hạn ${MAX_CV_PDF_DOCUMENT_BYTES} bytes.`,
    );
  }

  if (!hasCvPreviewContent(document)) {
    throw new CvPdfError("INVALID_CV_PAYLOAD", 400, "CV chưa có nội dung để xuất PDF.");
  }

  const fieldErrors = validateCvDocument(document);
  const errorMessages = Object.values(fieldErrors).filter(
    (msg): msg is string => Boolean(msg),
  );
  if (errorMessages.length > 0) {
    throw new CvPdfError("INVALID_CV_PAYLOAD", 400, errorMessages[0]);
  }

  return {
    templateId: raw.templateId,
    document,
  };
}

// Tạo tên tệp Content-Disposition an toàn chỉ gồm ký tự ASCII [a-z0-9-] và đuôi .pdf.
export function sanitizePdfContentDispositionFileName(fullName: string): string {
  const safe = createCvPdfFileName(fullName).replace(/[^a-z0-9.-]/g, "");
  return safe.endsWith(".pdf") ? safe : "hireus-cv.pdf";
}
