import { describe, expect, it } from "vitest";
import { resizeTextAreaToFit } from "@/features/cv-builder/components/auto-resize-textarea";

describe("textarea tự mở rộng theo nội dung", () => {
  // Helper phải bỏ chiều cao cũ trước khi đo để nội dung bị xóa có thể co lại.
  it("mở rộng theo scrollHeight rồi co lại khi nội dung ngắn hơn", () => {
    let measuredScrollHeight = 220;
    const textarea = {
      style: { height: "500px", overflowY: "auto" },
      get scrollHeight() {
        return measuredScrollHeight;
      },
      offsetHeight: 102,
      clientHeight: 100,
    } as unknown as HTMLTextAreaElement;

    resizeTextAreaToFit(textarea);
    expect(textarea.style.height).toBe("222px");
    expect(textarea.style.overflowY).toBe("hidden");

    measuredScrollHeight = 72;
    resizeTextAreaToFit(textarea);
    expect(textarea.style.height).toBe("74px");
  });
});
