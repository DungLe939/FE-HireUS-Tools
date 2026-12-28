import { describe, expect, it } from "vitest";
import { createDemoCv } from "@/features/cv-builder/data/demo-cv";
import {
  CvAiAssistantHttpError,
  CvAiConnectionError,
  CvAiInvalidResponseError,
  CvAiRequestTimeoutError,
  type CvAiAssistantAdapter,
} from "@/features/cv-builder/lib/cv-ai-assistant-adapter";
import {
  CvAiAssistantController,
  type CvAiAssistantState,
} from "@/features/cv-builder/lib/cv-ai-assistant-controller";

describe("phân loại lỗi HTTP SeekerBot", () => {
  // Trả lỗi giả theo contract để xác minh trạng thái UI mà không gửi request tới Backend.
  it.each([
    [400, "VALIDATION_ERROR", "validation"],
    [401, "UNAUTHENTICATED", "unauthorized"],
    [403, "FORBIDDEN", "forbidden"],
    [429, "SEEKERBOT_RATE_LIMITED", "rate-limit"],
    [502, "SEEKERBOT_PROVIDER_UNAVAILABLE", "provider"],
    [503, "SEEKERBOT_PROVIDER_RATE_LIMITED", "rate-limit"],
    [504, "SEEKERBOT_PROVIDER_TIMEOUT", "timeout"],
  ] as const)("ánh xạ HTTP %s thành nhóm lỗi %s", async (status, code, reason) => {
    const document = createDemoCv();
    const states: CvAiAssistantState[] = [];
    const adapter: CvAiAssistantAdapter = {
      async suggest() {
        throw new CvAiAssistantHttpError(status, code);
      },
    };
    const controller = new CvAiAssistantController(adapter, () => document, (state) => states.push(state));

    await controller.request("guidance", { type: "summary" }, "Cải thiện phần giới thiệu.");

    expect(states.at(-1)).toMatchObject({
      status: "error",
      reason,
      httpStatus: status,
      backendCode: code,
    });
  });

  // Lỗi mạng, timeout và JSON sai vẫn có trạng thái riêng mà không đưa exception thô vào UI.
  it.each([
    [new CvAiConnectionError(), "network-error"],
    [new CvAiRequestTimeoutError(), "timeout"],
    [new CvAiInvalidResponseError(), "invalid-response"],
  ] as const)("xử lý %s theo loại lỗi", async (error, reason) => {
    const document = createDemoCv();
    const states: CvAiAssistantState[] = [];
    const adapter: CvAiAssistantAdapter = {
      async suggest() {
        throw error;
      },
    };
    const controller = new CvAiAssistantController(adapter, () => document, (state) => states.push(state));

    await controller.request("guidance", { type: "summary" }, "Cải thiện phần giới thiệu.");

    expect(states.at(-1)).toMatchObject({ status: "error", reason });
  });

  // Nhận gợi ý chỉ tạo state xem trước; CvDocument giữ nguyên đến khi UI gọi thao tác apply.
  it("không tự thay đổi CV khi chỉ nhận được gợi ý", async () => {
    const document = createDemoCv();
    const originalDocument = structuredClone(document);
    const states: CvAiAssistantState[] = [];
    const adapter: CvAiAssistantAdapter = {
      async suggest() {
        const target = { section: "summary" as const, itemId: null, field: "summary" as const };
        return {
          message: "Kiểm tra dữ kiện.",
          suggestions: [{ id: "summary-suggestion", target, replacementText: "Bản đề xuất" }],
        };
      },
    };
    const controller = new CvAiAssistantController(adapter, () => document, (state) => states.push(state));

    await controller.request("guidance", { type: "summary" }, "Cải thiện phần giới thiệu.");

    expect(states.at(-1)).toMatchObject({ status: "result", editedText: "Bản đề xuất" });
    expect(document).toEqual(originalDocument);
  });
});
