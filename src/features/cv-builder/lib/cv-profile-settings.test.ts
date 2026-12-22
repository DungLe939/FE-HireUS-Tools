import { describe, expect, it } from "vitest";
import {
  DEVELOPMENT_CV_PROFILE_SETTING_KEY,
  readDevelopmentProfileScenario,
  writeDevelopmentProfileScenario,
} from "@/features/cv-builder/lib/cv-profile-settings";

// Tạo storage bộ nhớ nhỏ để kiểm tra setting mà không cần trình duyệt hoặc CV repository.
function createMemoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    clear() {
      values.clear();
    },
    getItem(key) {
      return values.get(key) ?? null;
    },
    key(index) {
      return [...values.keys()][index] ?? null;
    },
    removeItem(key) {
      values.delete(key);
    },
    setItem(key, value) {
      values.set(key, value);
    },
  };
}

describe("Development Profile setting", () => {
  // Xác nhận fixture mặc định tắt và được ghi độc lập qua một key sessionStorage riêng.
  it("đọc và ghi kịch bản Profile mà không đụng namespace CV", () => {
    const storage = createMemoryStorage();

    expect(readDevelopmentProfileScenario(storage)).toBe("off");
    expect(writeDevelopmentProfileScenario(storage, "complete")).toBe(true);
    expect(readDevelopmentProfileScenario(storage)).toBe("complete");
    expect(storage.getItem(DEVELOPMENT_CV_PROFILE_SETTING_KEY)).toBe("complete");
    expect(writeDevelopmentProfileScenario(storage, "off")).toBe(true);
    expect(readDevelopmentProfileScenario(storage)).toBe("off");
  });

  // Xác nhận setting lỗi hoặc giá trị không hỗ trợ luôn tắt an toàn.
  it("bỏ qua dữ liệu hỏng và xử lý Storage bị chặn", () => {
    const storage = createMemoryStorage();
    storage.setItem(DEVELOPMENT_CV_PROFILE_SETTING_KEY, "unknown-scenario");
    expect(readDevelopmentProfileScenario(storage)).toBe("off");

    const blockedStorage = {
      getItem() {
        throw new Error("Storage blocked");
      },
    };
    expect(readDevelopmentProfileScenario(blockedStorage)).toBe("off");
  });
});
