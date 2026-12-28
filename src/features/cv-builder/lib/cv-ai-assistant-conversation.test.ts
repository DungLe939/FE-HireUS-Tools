import { describe, expect, it } from "vitest";
import { createDemoCv } from "@/features/cv-builder/data/demo-cv";
import {
  getCvAiTargetSnapshot,
  getCvAiSuggestionTarget,
  type CvAiAssistantResponse,
} from "@/features/cv-builder/lib/cv-ai-assistant";
import {
  cvAiConversationReducer,
  initialCvAiConversationState,
  shouldSubmitCvAiPrompt,
  type CvAiConversationTurn,
} from "@/features/cv-builder/lib/cv-ai-assistant-conversation";

/** Tạo lượt hội thoại giả từ một mục trong CV mẫu để không dùng dữ liệu người thật. */
function createTurn(id = 1): CvAiConversationTurn {
  const document = createDemoCv();
  const target = getCvAiTargetSnapshot(document, "guidance", { type: "summary" });
  if (!target) {
    throw new Error("Không tìm thấy phần giới thiệu trong CV mẫu.");
  }
  return {
    id,
    prompt: "Làm phần giới thiệu rõ ràng hơn.",
    mode: "guidance",
    target,
    status: "loading",
  };
}

describe("trạng thái hội thoại SeekerBot", () => {
  // Trang bắt đầu với một composer compact, chưa mở lịch sử hội thoại.
  it("khởi tạo compact và chưa có turn nào", () => {
    expect(initialCvAiConversationState).toEqual({
      expanded: false,
      turns: [],
      hasUnseenResponse: false,
    });
  });

  // Gửi prompt tạo đúng một turn rồi mở panel để hiện yêu cầu và trạng thái xử lý.
  it("thêm một prompt và tự mở panel", () => {
    const next = cvAiConversationReducer(initialCvAiConversationState, {
      type: "submit",
      turn: createTurn(),
    });

    expect(next.expanded).toBe(true);
    expect(next.turns).toHaveLength(1);
    expect(next.turns[0]).toMatchObject({ prompt: "Làm phần giới thiệu rõ ràng hơn.", status: "loading" });
  });

  // Thu gọn chỉ đổi cách trình bày, vẫn giữ cả prompt và request đang chạy.
  it("collapse không hủy hoặc xóa turn loading", () => {
    const conversation = cvAiConversationReducer(initialCvAiConversationState, {
      type: "submit",
      turn: createTurn(),
    });
    const collapsed = cvAiConversationReducer(conversation, { type: "collapse" });

    expect(collapsed.expanded).toBe(false);
    expect(collapsed.turns).toEqual(conversation.turns);
  });

  // Retry giữ nguyên prompt và target; lỗi trước đó không sinh thêm một turn giả.
  it("retry cập nhật đúng turn và mở lại hội thoại", () => {
    const submitted = cvAiConversationReducer(initialCvAiConversationState, {
      type: "submit",
      turn: { ...createTurn(), status: "error", errorMessage: "Lỗi kết nối." },
    });
    const collapsed = cvAiConversationReducer(submitted, { type: "collapse" });
    const retried = cvAiConversationReducer(collapsed, { type: "retry", turnId: 1 });

    expect(retried.expanded).toBe(true);
    expect(retried.turns).toHaveLength(1);
    expect(retried.turns[0]).toMatchObject({
      status: "loading",
      prompt: submitted.turns[0].prompt,
      target: submitted.turns[0].target,
    });
  });

  // Bàn phím gửi Enter thường, còn Shift+Enter và IME không tự gửi prompt.
  it("phân biệt phím gửi với phím xuống dòng và composition", () => {
    expect(shouldSubmitCvAiPrompt("Enter", false, false)).toBe(true);
    expect(shouldSubmitCvAiPrompt("Enter", true, false)).toBe(false);
    expect(shouldSubmitCvAiPrompt("Enter", false, true)).toBe(false);
    expect(shouldSubmitCvAiPrompt("a", false, false)).toBe(false);
  });

  // Response cuối đến khi panel đã thu gọn sẽ bật chỉ báo và vẫn được lưu trong hội thoại.
  it("đánh dấu phản hồi mới đến khi compact và expand không mất lịch sử", () => {
    const conversation = cvAiConversationReducer(initialCvAiConversationState, {
      type: "submit",
      turn: createTurn(),
    });
    const collapsed = cvAiConversationReducer(conversation, { type: "collapse" });
    const response: CvAiAssistantResponse = {
      message: "Giữ các dữ kiện đã xác minh.",
      suggestions: [
        {
          id: "summary-suggestion",
          target: getCvAiSuggestionTarget(collapsed.turns[0].target.ref),
          replacementText: "Bản đề xuất.",
        },
      ],
    };
    const completed = cvAiConversationReducer(collapsed, {
      type: "sync",
      turnId: 1,
      state: {
        status: "result",
        mode: "guidance",
        target: collapsed.turns[0].target,
        response,
        editedText: response.suggestions[0].replacementText,
      },
      errorMessage: "",
      staleMessage: "",
    });
    const reopened = cvAiConversationReducer(completed, { type: "expand" });

    expect(completed.hasUnseenResponse).toBe(true);
    expect(reopened.hasUnseenResponse).toBe(false);
    expect(reopened.turns[0]).toMatchObject({ status: "result", response });
  });

  // UI giữ status, code và field validation đã được adapter lọc để người dùng biết lỗi ở đâu.
  it("giữ metadata lỗi HTTP an toàn trong turn hội thoại", () => {
    const submitted = cvAiConversationReducer(initialCvAiConversationState, {
      type: "submit",
      turn: createTurn(),
    });
    const failed = cvAiConversationReducer(submitted, {
      type: "sync",
      turnId: 1,
      state: {
        status: "error",
        reason: "validation",
        message: "Yêu cầu chưa hợp lệ.",
        httpStatus: 400,
        backendCode: "VALIDATION_ERROR",
        validationFields: ["prompt"],
      },
      errorMessage: "Yêu cầu chưa hợp lệ.",
      staleMessage: "Nguồn đã đổi.",
    });

    expect(failed.turns[0]).toMatchObject({
      status: "error",
      httpStatus: 400,
      backendCode: "VALIDATION_ERROR",
      validationFields: ["prompt"],
    });
  });

  // Chỉnh sửa đề xuất, apply và undo là hành động tách biệt với việc nhận response.
  it("giữ bản nháp qua apply/undo và không tự đổi CvDocument", () => {
    const submitted = cvAiConversationReducer(initialCvAiConversationState, {
      type: "submit",
      turn: { ...createTurn(), status: "result", editedText: "Bản ban đầu" },
    });
    const edited = cvAiConversationReducer(submitted, {
      type: "edit",
      turnId: 1,
      editedText: "Bản người dùng duyệt",
    });
    const applied = cvAiConversationReducer(edited, {
      type: "apply",
      turnId: 1,
      editedText: "Bản người dùng duyệt",
      undoFingerprint: "fingerprint-sau-apply",
    });
    const undone = cvAiConversationReducer(applied, {
      type: "undo",
      turnId: 1,
      notice: "Đã hoàn tác.",
    });

    expect(edited.turns[0].status).toBe("result");
    expect(edited.turns[0].editedText).toBe("Bản người dùng duyệt");
    expect(applied.turns[0].status).toBe("applied");
    expect(undone.turns[0]).toMatchObject({ status: "result", notice: "Đã hoàn tác." });
  });
});
