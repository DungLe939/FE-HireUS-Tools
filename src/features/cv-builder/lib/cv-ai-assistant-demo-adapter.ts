import { createDemoCv } from "@/features/cv-builder/data/demo-cv";
import {
  getCvAiTargetSnapshots,
  getCvAiSuggestionTarget,
  type CvAiAssistantRequest,
  type CvAiFieldSuggestionRequest,
  type CvAiAssistantResponse,
  type CvAiTargetSnapshot,
} from "@/features/cv-builder/lib/cv-ai-assistant";
import {
  CvAiEmptyResultError,
  CvAiRequestTimeoutError,
  CvAiServiceUnavailableError,
  type CvAiAssistantAdapter,
} from "@/features/cv-builder/lib/cv-ai-assistant-adapter";

/** Các tình huống cục bộ giúp kiểm tra luồng giao diện mà không gọi dịch vụ ngoài. */
export type CvAiDemoScenario =
  | "fixtures"
  | "unavailable"
  | "timeout"
  | "invalid-response"
  | "empty-result"
  | "slow-response";

/** Cấu hình thời gian chờ có thể rút ngắn trong kiểm thử mà không đổi hành vi production. */
export interface CvAiDemoAdapterOptions {
  environment?: string;
  responseDelayMs?: number;
  slowResponseDelayMs?: number;
}

/** Đợi có thể hủy để UI kiểm tra trạng thái loading và bỏ request khi người dùng đổi luồng. */
function waitForDemoDelay(delayMs: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason ?? new DOMException("Đã hủy yêu cầu mô phỏng.", "AbortError"));
      return;
    }

    const timer = setTimeout(() => {
      signal.removeEventListener("abort", handleAbort);
      resolve();
    }, delayMs);

    // Gỡ timer và listener ngay khi người dùng hủy để không giữ request mô phỏng trong bộ nhớ.
    function handleAbort() {
      clearTimeout(timer);
      signal.removeEventListener("abort", handleAbort);
      reject(signal.reason ?? new DOMException("Đã hủy yêu cầu mô phỏng.", "AbortError"));
    }

    signal.addEventListener("abort", handleAbort, { once: true });
  });
}

/** Tìm đúng mục có dữ liệu trùng với CV ví dụ; CV tự nhập không nhận gợi ý của người khác. */
function findDemoTarget(request: CvAiAssistantRequest): CvAiTargetSnapshot | null {
  if (request.targetType === "general") {
    return null;
  }
  return (
    getCvAiTargetSnapshots(createDemoCv(), request.mode).find(
      (snapshot) =>
        snapshot.ref.type === request.targetType &&
        JSON.stringify(getCvAiSuggestionTarget(snapshot.ref)) ===
          JSON.stringify(request.target) &&
        JSON.stringify(snapshot.context) === JSON.stringify(request.context),
    ) ?? null
  );
}

/** Tạo nội dung mô phỏng chỉ từ các dữ kiện có trong CV ví dụ, không bịa kết quả hoặc số liệu. */
function createDemoResponse(
  request: CvAiFieldSuggestionRequest,
  target: CvAiTargetSnapshot,
): CvAiAssistantResponse {
  const context = request.context;

  // Dữ liệu mô phỏng tuân theo contract mới và chỉ gắn nội dung thay thế vào đúng target.
  function response(message: string, replacementText?: string): CvAiAssistantResponse {
    const suggestionTarget = getCvAiSuggestionTarget(target.ref);
    return {
      message,
      suggestions: replacementText
        ? [
            {
              id: `demo-${suggestionTarget.section}-${suggestionTarget.itemId ?? "summary"}`,
              target: suggestionTarget,
              replacementText,
            },
          ]
        : [],
    };
  }

  if (request.mode === "star") {
    return response(
      "Có thể sắp xếp nội dung theo STAR, nhưng CV mẫu chưa nêu kết quả. Hãy xác minh kết quả thực tế trước khi tạo bản thay thế.",
    );
  }

  switch (target.ref.type) {
    case "summary":
      return response(
        "Bản mô phỏng giữ định hướng và kỹ năng đã ghi trong CV.",
        "Sinh viên Công nghệ thông tin quan tâm đến việc xây dựng giao diện web rõ ràng, dễ sử dụng và đang rèn luyện TypeScript, React cùng cách phối hợp trong dự án nhóm.",
      );
    case "experience":
      return response(
        "Nội dung mô tả hoạt động đã ghi nhận; chưa có kết quả để viết lại an toàn.",
        context.description,
      );
    case "project":
      return response(
        "Bản mô phỏng giữ nguyên dữ kiện dự án và không suy diễn vai trò hoặc kết quả.",
        context.description,
      );
    case "education":
      return response(
        "Thông tin học vấn được giữ theo CV mẫu để bạn kiểm tra trước khi áp dụng.",
        context.details,
      );
    case "skill":
      return response(
        "Kỹ năng trong bản mô phỏng được giữ nguyên; không thêm cấp độ hoặc số năm kinh nghiệm.",
        context.skill,
      );
  }
}

/** Tạo adapter mô phỏng chỉ trong development; môi trường khác luôn trả adapter unavailable. */
export function createCvAiDevelopmentDemoAdapter(
  scenario: CvAiDemoScenario = "fixtures",
  options: CvAiDemoAdapterOptions = {},
): CvAiAssistantAdapter {
  const environment = options.environment ?? process.env.NODE_ENV;
  if (environment !== "development") {
    return {
      // Bất kỳ lời gọi ngoài development đều thất bại rõ ràng, không trả fixture.
      async suggest() {
        throw new CvAiServiceUnavailableError(
          "Dữ liệu mô phỏng — không phải AI thật; chế độ này chỉ khả dụng trong development.",
        );
      },
    };
  }

  const responseDelayMs = options.responseDelayMs ?? 450;
  const slowResponseDelayMs = options.slowResponseDelayMs ?? 5000;

  return {
    // Chờ ở local, sau đó chọn fixture hoặc lỗi được yêu cầu; không sử dụng fetch hay API khác.
    async suggest(request, signal) {
      const delay = scenario === "slow-response" ? slowResponseDelayMs : responseDelayMs;
      await waitForDemoDelay(delay, signal);

      if (scenario === "unavailable") {
        throw new CvAiServiceUnavailableError(
          "Dịch vụ mô phỏng đang unavailable; không có request mạng nào được gửi.",
        );
      }
      if (scenario === "timeout") {
        throw new CvAiRequestTimeoutError(
          "Đã mô phỏng timeout; CV chưa thay đổi. Bạn có thể thử lại.",
        );
      }
      if (scenario === "empty-result") {
        throw new CvAiEmptyResultError(
          "Bản mô phỏng không có gợi ý cho tình huống này. CV chưa thay đổi.",
        );
      }
      if (scenario === "invalid-response") {
        return { message: "", suggestions: [{ replacementText: 42 }] };
      }

      if (request.targetType === "general") {
        return {
          message: "Bản CV mẫu có các mục chính; hãy kiểm tra độ rõ của mô tả dự án và kết quả thực tế.",
          suggestions: [],
        };
      }

      const target = findDemoTarget(request);
      if (!target) {
        throw new CvAiEmptyResultError(
          "Chỉ CV ví dụ khớp dữ liệu nguồn mới có fixture mô phỏng; nội dung CV của bạn không bị gửi đi.",
        );
      }
      return createDemoResponse(request, target);
    },
  };
}
