import { describe, expect, it } from "vitest";
import { splitPrintText } from "./print-preview-text";

describe("splitPrintText", () => {
  // Bảo toàn tiếng Việt, dấu cách và xuống dòng khi Paged.js nhận nhiều span inline.
  it("giữ nguyên nội dung CV sau khi chia text dài", () => {
    const content = "Kinh nghiệm tiếng Việt  với React.\n".repeat(60);
    const chunks = splitPrintText(content);

    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((chunk) => chunk.length <= 240)).toBe(true);
    expect(chunks.join("")).toBe(content);
  });

  // Một từ dài cũng cần được chia để tránh một span vượt quá trang A4.
  it("chia từ dài mà không làm mất ký tự Unicode", () => {
    const content = "🚀".repeat(150);
    const chunks = splitPrintText(content);

    expect(chunks.every((chunk) => chunk.length <= 240)).toBe(true);
    expect(chunks.join("")).toBe(content);
  });
});
