import { describe, expect, it, vi } from "vitest";
import { createDemoCv } from "@/features/cv-builder/data/demo-cv";
import {
  getCvAiSuggestionTarget,
  getCvAiTargetSnapshots,
  type CvAiAssistantRequest,
  type CvAiFieldSuggestionRequest,
} from "@/features/cv-builder/lib/cv-ai-assistant";
import {
  CvAiAssistantController,
  type CvAiAssistantState,
} from "@/features/cv-builder/lib/cv-ai-assistant-controller";
import {
  CvAiEmptyResultError,
  CvAiRequestTimeoutError,
  CvAiServiceUnavailableError,
  type CvAiAssistantAdapter,
} from "@/features/cv-builder/lib/cv-ai-assistant-adapter";
import { createCvAiDevelopmentDemoAdapter } from "@/features/cv-builder/lib/cv-ai-assistant-demo-adapter";

/** Tạo request mô phỏng có target chuẩn để fixture khớp với contract Backend mới. */
function createRequest(
  target: ReturnType<typeof getCvAiTargetSnapshots>[number],
  mode: CvAiFieldSuggestionRequest["mode"] = "guidance",
): CvAiFieldSuggestionRequest {
  return {
    mode,
    targetType: target.ref.type,
    target: getCvAiSuggestionTarget(target.ref),
    context: target.context,
  };
}

describe("adapter mô phỏng SeekerBot và STAR", () => {
  // General fixture không cần target và vẫn trả về tư vấn thuần không thể áp dụng vào CV.
  it("trả message tổng thể và suggestions rỗng trong development", async () => {
    const adapter = createCvAiDevelopmentDemoAdapter("fixtures", {
      environment: "development",
      responseDelayMs: 0,
    });
    const request: CvAiAssistantRequest = {
      targetType: "general",
      target: null,
      prompt: "Nhận xét tổng thể.",
      context: { cvOverview: "CV mẫu giả phục vụ kiểm thử." },
    };

    await expect(adapter.suggest(request, new AbortController().signal)).resolves.toEqual({
      message: "Bản CV mẫu có các mục chính; hãy kiểm tra độ rõ của mô tả dự án và kết quả thực tế.",
      suggestions: [],
    });
  });

  // Chỉ tạo gợi ý cho các mục guidance có mặt nguyên vẹn trong CV ví dụ hiện tại.
  it("bao phủ giới thiệu, kinh nghiệm, dự án, học vấn và kỹ năng từ fixture", async () => {
    const adapter = createCvAiDevelopmentDemoAdapter("fixtures", {
      environment: "development",
      responseDelayMs: 0,
    });
    const targets = getCvAiTargetSnapshots(createDemoCv(), "guidance");
    const requiredTypes = new Set(["summary", "experience", "project", "education", "skill"]);

    for (const target of targets) {
      if (!requiredTypes.has(target.ref.type)) {
        continue;
      }
      const result = await adapter.suggest(createRequest(target), new AbortController().signal);

      expect(result).toMatchObject({
        message: expect.any(String),
        suggestions: expect.any(Array),
      });
    }
  });

  // STAR thiếu dữ kiện kết quả chỉ trả lời trong message, không tạo replacement giả.
  it("không tạo suggestion STAR khi CV mẫu chưa có kết quả", async () => {
    const adapter = createCvAiDevelopmentDemoAdapter("fixtures", {
      environment: "development",
      responseDelayMs: 0,
    });
    const targets = getCvAiTargetSnapshots(createDemoCv(), "star");

    for (const target of targets) {
      const response = await adapter.suggest(createRequest(target, "star"), new AbortController().signal);

      expect(response).toMatchObject({
        message: expect.stringContaining("chưa nêu kết quả"),
        suggestions: [],
      });
    }
  });

  // Dữ liệu tự nhập không được ghép với fixture của CV ví dụ hoặc đưa ra như kết quả AI.
  it("không trả fixture cho nội dung khác với CV ví dụ", async () => {
    const adapter = createCvAiDevelopmentDemoAdapter("fixtures", {
      environment: "development",
      responseDelayMs: 0,
    });
    const demoProject = createDemoCv().projects[0];
    const request: CvAiAssistantRequest = {
      mode: "guidance",
      targetType: "project",
      target: getCvAiSuggestionTarget({ type: "project", id: demoProject.id }),
      context: {
        name: demoProject.name,
        technologies: demoProject.technologies,
        description: "Nội dung do người dùng tự nhập.",
      },
    };

    await expect(adapter.suggest(request, new AbortController().signal)).rejects.toBeInstanceOf(
      CvAiEmptyResultError,
    );
  });

  // Môi trường production luôn nhận adapter unavailable dù caller yêu cầu scenario fixtures.
  it("không kích hoạt fixture khi factory được gọi trong production", async () => {
    const adapter = createCvAiDevelopmentDemoAdapter("fixtures", {
      environment: "production",
      responseDelayMs: 0,
    });

    await expect(
      adapter.suggest(
        createRequest(getCvAiTargetSnapshots(createDemoCv(), "guidance")[0]),
        new AbortController().signal,
      ),
    ).rejects.toBeInstanceOf(CvAiServiceUnavailableError);
  });

  // Mô phỏng từng lỗi bằng loại lỗi riêng để UI có thể kiểm tra thông báo và nút thử lại.
  it.each([
    ["unavailable", CvAiServiceUnavailableError],
    ["timeout", CvAiRequestTimeoutError],
    ["empty-result", CvAiEmptyResultError],
  ] as const)("phân biệt trạng thái %s", async (scenario, errorType) => {
    const adapter = createCvAiDevelopmentDemoAdapter(scenario, {
      environment: "development",
      responseDelayMs: 0,
    });
    const target = getCvAiTargetSnapshots(createDemoCv(), "guidance")[0];

    await expect(
      adapter.suggest(
        createRequest(target),
        new AbortController().signal,
      ),
    ).rejects.toBeInstanceOf(errorType);
  });

  // Scenario sai định dạng trả về dữ liệu lỗi có chủ đích để controller từ chối apply.
  it("trả payload sai schema riêng cho bài kiểm tra invalid response", async () => {
    const adapter = createCvAiDevelopmentDemoAdapter("invalid-response", {
      environment: "development",
      responseDelayMs: 0,
    });
    const target = getCvAiTargetSnapshots(createDemoCv(), "guidance")[0];
    const response = await adapter.suggest(createRequest(target), new AbortController().signal);

    expect(response).toMatchObject({ message: "", suggestions: [{ replacementText: 42 }] });
  });

  // Adapter dùng timer cục bộ, không gửi request ra ngoài trong cả fixture thành công.
  it("không gọi fetch khi tạo gợi ý mô phỏng", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const adapter = createCvAiDevelopmentDemoAdapter("fixtures", {
      environment: "development",
      responseDelayMs: 0,
    });
    const target = getCvAiTargetSnapshots(createDemoCv(), "guidance")[0];

    try {
      await adapter.suggest(createRequest(target), new AbortController().signal);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });

  // Request bị hủy phải dừng timer mô phỏng thay vì giữ Promise sống đến hết độ trễ.
  it("hủy phản hồi chậm theo AbortSignal", async () => {
    const adapter = createCvAiDevelopmentDemoAdapter("slow-response", {
      environment: "development",
      slowResponseDelayMs: 10_000,
    });
    const target = getCvAiTargetSnapshots(createDemoCv(), "guidance")[0];
    const abortController = new AbortController();
    const request = adapter.suggest(createRequest(target), abortController.signal);

    abortController.abort();
    await expect(request).rejects.toBeDefined();
  });
});

describe("vòng đời controller của SeekerBot", () => {
  // Thu gọn/ẩn panel không xóa response đã nhận hoặc nội dung người dùng sửa trong bản nháp.
  it("giữ kết quả và bản nháp khi cancelPending được gọi sau khi tải xong", async () => {
    const states: CvAiAssistantState[] = [];
    const document = createDemoCv();
    const adapter: CvAiAssistantAdapter = {
      async suggest() {
        const responseTarget = getCvAiSuggestionTarget({
          type: "project",
          id: document.projects[0].id,
        });
        return {
          message: "Gợi ý",
          suggestions: [{ id: "suggestion-1", target: responseTarget, replacementText: "Bản đề xuất" }],
        };
      },
    };
    const controller = new CvAiAssistantController(adapter, () => document, (state) => states.push(state));
    const target = document.projects[0];

    await controller.request("guidance", { type: "project", id: target.id });
    controller.editSuggestion("Bản nháp đã chỉnh");
    controller.cancelPending();

    expect(states.at(-1)).toMatchObject({ status: "result", editedText: "Bản nháp đã chỉnh" });
  });

  // Khi người dùng đổi adapter, Promise của adapter cũ không được phép ghi đè state mới.
  it("bỏ qua phản hồi adapter cũ sau khi chuyển về unavailable", async () => {
    let resolveOld!: (value: unknown) => void;
    const oldAdapter: CvAiAssistantAdapter = {
      suggest: () => new Promise((resolve) => { resolveOld = resolve; }),
    };
    const states: CvAiAssistantState[] = [];
    const document = createDemoCv();
    const controller = new CvAiAssistantController(oldAdapter, () => document, (state) => states.push(state));
    const target = document.projects[0];
    const request = controller.request("guidance", { type: "project", id: target.id });

    controller.setAdapter({
      async suggest() {
        throw new CvAiServiceUnavailableError("Đã tắt demo.");
      },
    });
    resolveOld({ message: "Phản hồi cũ", suggestions: [] });
    await request;

    expect(states.at(-1)).toEqual({ status: "idle" });
  });
});
