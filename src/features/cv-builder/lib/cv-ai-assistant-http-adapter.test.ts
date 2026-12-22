import type { AuthSessionContext } from "@/lib/auth/auth-session";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CvAiConnectionError,
  CvAiRequestTimeoutError,
} from "@/features/cv-builder/lib/cv-ai-assistant-adapter";
import { createCvAiAssistantHttpAdapter } from "@/features/cv-builder/lib/cv-ai-assistant-http-adapter";
import type { CvAiAssistantRequest } from "@/features/cv-builder/lib/cv-ai-assistant";

// Payload summary chuẩn hóa đúng contract: itemId là null và field là summary.
const summaryRequest: CvAiAssistantRequest = {
  mode: "guidance",
  targetType: "summary",
  target: {
    section: "summary",
    itemId: null,
    field: "summary",
  },
  prompt: "Cải thiện phần giới thiệu.",
  context: { summary: "Tóm tắt CV giả phục vụ kiểm thử." },
};

// Tư vấn tổng thể gửi bản tóm tắt CV và không có target field.
const generalAdviceRequest: CvAiAssistantRequest = {
  targetType: "general",
  target: null,
  prompt: "Nhận xét chung về CV giả.",
  context: { cvOverview: "Giới thiệu: CV giả phục vụ kiểm thử." },
};

/** Dữ liệu kiểm thử chỉ gồm một mục dự án giả, không chứa hồ sơ hoặc thông tin cá nhân. */
const request: CvAiAssistantRequest = {
  mode: "guidance",
  targetType: "project",
  target: {
    section: "project",
    itemId: "project-id-1",
    field: "description",
  },
  prompt: "Viết lại mô tả, không thêm thành tích.",
  context: {
    name: "Ứng dụng đặt sân giả lập",
    technologies: "React, TypeScript",
    description: "Dự án học phần với dữ liệu giả.",
  },
};

// Cố định development để các test chẩn đoán lỗi kiểm tra đúng hành vi mặc định của giao diện dev.
beforeEach(() => {
  vi.stubEnv("NODE_ENV", "development");
});

/** Phục hồi đồng hồ và biến môi trường giả sau mỗi kiểm thử. */
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

/** Kiểm thử hợp đồng HTTP của adapter với fetch giả; không gọi NestJS hay nhà cung cấp AI. */
describe("createCvAiAssistantHttpAdapter", () => {
  // Xác nhận adapter chỉ gọi endpoint NestJS và gửi prompt cùng context được chọn.
  it("gửi request JSON tới API SeekerBot của Backend", async () => {
    const responseBody = {
      message: "Hãy xác minh dữ kiện trước khi dùng.",
      suggestions: [
        {
          id: "server-id-1",
          target: request.target,
          replacementText: "Mô tả dự án giả.",
        },
      ],
    };
    const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      void input;
      void init;
      return new Response(JSON.stringify(responseBody), { status: 200 });
    });
    const adapter = createCvAiAssistantHttpAdapter({
      baseUrl: "http://localhost:3001/",
      fetcher: fetcher as typeof fetch,
    });

    await expect(adapter.suggest(request, new AbortController().signal)).resolves.toEqual(responseBody);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0][0]).toBe("http://localhost:3001/api/v1/seekerbot/suggestions");
    const init = fetcher.mock.calls[0][1] as RequestInit;
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual(request);
    expect(init.headers).not.toHaveProperty("Authorization");
  });


  // Payload được gửi nguyên vẹn với itemId null cho phần giới thiệu, như Backend contract quy định.
  it("gửi target summary hợp lệ tới API Backend", async () => {
    const fetcher = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        void input;
        void init;
        return new Response(JSON.stringify({ message: "Đã nhận.", suggestions: [] }), {
          status: 200,
        });
      },
    );
    const adapter = createCvAiAssistantHttpAdapter({ fetcher: fetcher as typeof fetch });

    await adapter.suggest(summaryRequest, new AbortController().signal);
    const init = fetcher.mock.calls[0][1] as RequestInit;
    expect(JSON.parse(String(init.body))).toEqual(summaryRequest);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  // General advice dùng operation riêng để không gắn response vào field summary hoặc project.
  it("gửi request tư vấn chung không có target tới endpoint advice", async () => {
    const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      void input;
      void init;
      return new Response(JSON.stringify({
        message: "CV có cấu trúc rõ.",
        suggestions: [],
      }), { status: 200 });
    });
    const adapter = createCvAiAssistantHttpAdapter({ fetcher: fetcher as typeof fetch });

    await adapter.suggest(generalAdviceRequest, new AbortController().signal);
    const init = fetcher.mock.calls[0][1] as RequestInit;
    expect(fetcher.mock.calls[0][0]).toBe("http://localhost:3001/api/v1/seekerbot/advice");
    expect(JSON.parse(String(init.body))).toEqual({
      prompt: generalAdviceRequest.prompt,
      context: generalAdviceRequest.context,
    });
    expect(JSON.parse(String(init.body))).not.toHaveProperty("target");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  // Giữ status/code và tên field cho UI nhưng loại bỏ message/provider detail thô.
  it("lọc body lỗi HTTP và chỉ giữ validation field công khai", async () => {
    const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      void input;
      void init;
      return new Response(JSON.stringify({
        code: "SEEKERBOT_PROVIDER_UNAVAILABLE",
        message: "private provider detail",
        details: [
          { field: "prompt", constraints: ["maxLength"] },
          { field: "apiKey", constraints: ["mustNotAppear"] },
        ],
      }), { status: 502 });
    });
    const adapter = createCvAiAssistantHttpAdapter({ fetcher: fetcher as typeof fetch });

    await expect(adapter.suggest(request, new AbortController().signal)).rejects.toMatchObject({
      name: "CvAiAssistantHttpError",
      status: 502,
      code: "SEEKERBOT_PROVIDER_UNAVAILABLE",
      validationFields: ["prompt (maxLength)"],
      message: "Dịch vụ AI hiện chưa khả dụng. CV vẫn được giữ nguyên.",
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });


  // Chẩn đoán development hiển thị đường dẫn và constraint đã lọc, không phản chiếu giá trị gửi lên.
  it("hiển thị an toàn field nested và kiểu validation khi development", async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({
      code: "VALIDATION_ERROR",
      message: "private payload detail",
      details: [
        { field: "target.itemId", constraints: ["isString", "maxLength", "privateConstraint"] },
        { field: "apiKey", constraints: ["isString"] },
      ],
    }), { status: 400 }));
    const adapter = createCvAiAssistantHttpAdapter({ fetcher: fetcher as typeof fetch });

    await expect(adapter.suggest(request, new AbortController().signal)).rejects.toMatchObject({
      status: 400,
      code: "VALIDATION_ERROR",
      validationFields: ["target.itemId (isString, maxLength)"],
    });
  });

  // Build giao diện thật không đưa constraint DTO vào lỗi người dùng cuối.
  it("ẩn chi tiết validation ngoài development", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const fetcher = vi.fn(async () => new Response(JSON.stringify({
      code: "VALIDATION_ERROR",
      details: [{ field: "target.itemId", constraints: ["isString"] }],
    }), { status: 400 }));
    const adapter = createCvAiAssistantHttpAdapter({ fetcher: fetcher as typeof fetch });

    await expect(adapter.suggest(request, new AbortController().signal)).rejects.toMatchObject({
      status: 400,
      code: "VALIDATION_ERROR",
      validationFields: [],
    });
  });
  // Các lỗi billing, quyền và model dùng message riêng; raw provider body không tới giao diện.
  it.each([
    [503, "SEEKERBOT_PROVIDER_INSUFFICIENT_BALANCE", "Tài khoản DeepSeek không đủ số dư để xử lý yêu cầu. CV vẫn được giữ nguyên."],
    [502, "SEEKERBOT_PROVIDER_ACCESS_DENIED", "DeepSeek từ chối quyền truy cập. Hãy kiểm tra quyền của API key."],
    [502, "SEEKERBOT_PROVIDER_INVALID_REQUEST", "DeepSeek không chấp nhận model hoặc tham số yêu cầu. Hãy kiểm tra cấu hình rồi thử lại."],
  ] as const)("hiển thị lỗi provider %s %s bằng thông báo tiếng Việt đã lọc", async (status, code, message) => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({
      code,
      message: "private provider detail must not appear",
    }), { status }));
    const adapter = createCvAiAssistantHttpAdapter({ fetcher: fetcher as typeof fetch });

    await expect(adapter.suggest(request, new AbortController().signal)).rejects.toMatchObject({
      name: "CvAiAssistantHttpError",
      status,
      code,
      message,
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  // Backend mất kết nối phải trả lỗi thật, không chuyển sang adapter hoặc fixture mô phỏng.
  it("không fallback sang dữ liệu mô phỏng khi Backend không kết nối", async () => {
    const fetcher = vi.fn(async () => {
      throw new TypeError("connection refused");
    });
    const adapter = createCvAiAssistantHttpAdapter({ fetcher: fetcher as typeof fetch });

    await expect(adapter.suggest(request, new AbortController().signal)).rejects.toBeInstanceOf(
      CvAiConnectionError,
    );
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  // 400 giữ lỗi validation và tên field an toàn nhưng không hiển thị message thô của Server.
  it("ánh xạ HTTP 400 và chỉ trả field thuộc contract", async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({
      code: "VALIDATION_ERROR",
      message: "private payload detail",
      details: [{ field: "context" }, { field: "email" }],
    }), { status: 400 }));
    const adapter = createCvAiAssistantHttpAdapter({ fetcher: fetcher as typeof fetch });

    await expect(adapter.suggest(request, new AbortController().signal)).rejects.toMatchObject({
      name: "CvAiAssistantHttpError",
      status: 400,
      code: "VALIDATION_ERROR",
      validationFields: ["context"],
      message: "Yêu cầu SeekerBot chưa hợp lệ. Hãy kiểm tra nội dung rồi thử lại.",
    });
  });

  // 401 được phân biệt với lỗi provider và không đưa thông tin xác thực thô vào UI.
  it("ánh xạ HTTP 401 thành lỗi phiên xác thực", async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({
      code: "UNAUTHENTICATED",
      message: "private token detail",
    }), { status: 401 }));
    const adapter = createCvAiAssistantHttpAdapter({ fetcher: fetcher as typeof fetch });

    await expect(adapter.suggest(request, new AbortController().signal)).rejects.toMatchObject({
      name: "CvAiAssistantHttpError",
      status: 401,
      code: "UNAUTHENTICATED",
      message: "Backend chưa xác thực được phiên hiện tại. Hãy đăng nhập lại rồi thử lại.",
    });
  });

  // HTTP error non-JSON giữ status thực và dùng mã thay thế an toàn mà không ném lỗi parse.
  it("xử lý lỗi Backend non-JSON mà vẫn giữ HTTP status", async () => {
    const fetcher = vi.fn(async () => new Response("private response body", { status: 502 }));
    const adapter = createCvAiAssistantHttpAdapter({ fetcher: fetcher as typeof fetch });

    await expect(adapter.suggest(request, new AbortController().signal)).rejects.toMatchObject({
      name: "CvAiAssistantHttpError",
      status: 502,
      code: "HTTP_502",
    });
  });

  // JSON lỗi thành công không được coi là gợi ý hợp lệ.
  it("phân loại response 2xx non-JSON là response không hợp lệ", async () => {
    const fetcher = vi.fn(async () => new Response("private success body", { status: 200 }));
    const adapter = createCvAiAssistantHttpAdapter({ fetcher: fetcher as typeof fetch });

    await expect(adapter.suggest(request, new AbortController().signal)).rejects.toMatchObject({
      name: "CvAiInvalidResponseError",
    });
  });

  // Lỗi fetch không đưa exception thô hoặc nội dung nhạy cảm sang giao diện.
  it("phân loại network error và ẩn exception gốc", async () => {
    const fetcher = vi.fn(async () => { throw new Error("private header detail"); });
    const adapter = createCvAiAssistantHttpAdapter({ fetcher: fetcher as typeof fetch });

    await expect(adapter.suggest(request, new AbortController().signal)).rejects.toMatchObject({
      name: "CvAiConnectionError",
      message: "Không thể kết nối tới Backend SeekerBot. Hãy kiểm tra Backend rồi thử lại.",
    });
  });

  // Timeout dừng request trong browser và trả lỗi riêng để UI hiển thị trạng thái phù hợp.
  it("xử lý timeout mà không retry", async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
        }),
    );
    const adapter = createCvAiAssistantHttpAdapter({
      timeoutMs: 10,
      fetcher: fetcher as typeof fetch,
    });
    const pending = adapter.suggest(request, new AbortController().signal);
    const timeoutExpectation = expect(pending).rejects.toBeInstanceOf(CvAiRequestTimeoutError);
    await vi.advanceTimersByTimeAsync(10);

    await timeoutExpectation;
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  // Hủy từ giao diện dừng request và không bị phân loại nhầm thành timeout.
  it("tuân theo AbortSignal của giao diện", async () => {
    const fetcher = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
        }),
    );
    const adapter = createCvAiAssistantHttpAdapter({ fetcher: fetcher as typeof fetch });
    const abortController = new AbortController();
    const pending = adapter.suggest(request, abortController.signal);
    abortController.abort();

    await expect(pending).rejects.toThrow("đã bị hủy");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  // Khi chưa có prompt tự do, action nhanh vẫn gửi instruction mặc định phù hợp với mode.
  it("tạo prompt mặc định cho action nhanh", async () => {
    const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      void input;
      void init;
      return new Response(JSON.stringify({
        message: "Gợi ý.",
        suggestions: [],
      }), { status: 200 });
    });
    const adapter = createCvAiAssistantHttpAdapter({ fetcher: fetcher as typeof fetch });
    const starRequest: CvAiAssistantRequest = {
      ...request,
      mode: "star",
      prompt: undefined,
    };

    await adapter.suggest(starRequest, new AbortController().signal);
    const init = fetcher.mock.calls[0][1] as RequestInit;
    expect(JSON.parse(String(init.body)).prompt).toBe(
      "Viết lại mô tả theo cấu trúc STAR, không thêm dữ kiện mới.",
    );
  });

  // Đính kèm Authorization Bearer từ Supabase session và tự refresh 1 lần khi nhận 401.
  it("đính kèm access token và tự refresh 1 lần khi Backend SeekerBot trả 401", async () => {
    const onUnauthorized = vi.fn();
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: "UNAUTHENTICATED" }), { status: 401 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            message: "Đề xuất sau khi làm mới phiên.",
            suggestions: [],
          }),
          { status: 200 },
        ),
      );
    const adapter = createCvAiAssistantHttpAdapter({
      baseUrl: "http://localhost:3001",
      fetcher,
      getAccessToken: async (opts) => (opts?.forceRefresh ? "seeker-fresh" : "seeker-old"),
      onUnauthorized,
    });

    const result = await adapter.suggest(request, new AbortController().signal);
    expect(result).toEqual({
      message: "Đề xuất sau khi làm mới phiên.",
      suggestions: [],
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect((fetcher.mock.calls[0][1]?.headers as Record<string, string>).Authorization).toBe(
      "Bearer seeker-old",
    );
    expect((fetcher.mock.calls[1][1]?.headers as Record<string, string>).Authorization).toBe(
      "Bearer seeker-fresh",
    );
    expect(onUnauthorized).not.toHaveBeenCalled();

    const expiredAdapter = createCvAiAssistantHttpAdapter({
      baseUrl: "http://localhost:3001",
      fetcher: vi.fn<typeof fetch>(
        async () => new Response(JSON.stringify({ code: "UNAUTHENTICATED" }), { status: 401 }),
      ),
      getAccessToken: async () => "expired-token",
      onUnauthorized,
    });
    await expect(expiredAdapter.suggest(request, new AbortController().signal)).rejects.toMatchObject({
      status: 401,
      code: "UNAUTHENTICATED",
    });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  // Request SeekerBot của A nhận 401 hoặc phản hồi trễ sau khi đổi sang B phải hủy, không retry bằng token B.
  it("hủy yêu cầu SeekerBot của User A và không gọi onUnauthorized khi đã chuyển sang User B", async () => {
    let sessionContext: AuthSessionContext = {
      accountEpoch: 1,
      userId: "user-a",
      status: "authenticated",
    };
    const onUnauthorized = vi.fn();
    const fetcher = vi.fn(async () => {
      sessionContext = { accountEpoch: 2, userId: "user-b", status: "authenticated" };
      return new Response(JSON.stringify({ code: "UNAUTHENTICATED" }), { status: 401 });
    });

    const adapter = createCvAiAssistantHttpAdapter({
      baseUrl: "http://localhost:3001",
      fetcher: fetcher as typeof fetch,
      getAccessToken: async () => (sessionContext.userId === "user-b" ? "token-b" : "token-a"),
      onUnauthorized,
      getSessionContext: () => sessionContext,
      expectedAccountEpoch: 1,
      expectedUserId: "user-a",
    });

    await expect(adapter.suggest(request, new AbortController().signal)).rejects.toThrow("đã bị hủy");
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(onUnauthorized).not.toHaveBeenCalled();
  });
});
