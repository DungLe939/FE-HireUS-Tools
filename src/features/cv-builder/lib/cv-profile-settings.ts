export const DEVELOPMENT_CV_PROFILE_SETTING_KEY =
  "hireus:cv-builder:profile:development:scenario:v1";

// Các kịch bản chỉ dùng dữ liệu tổng hợp để kiểm tra nhánh xử lý trong Development.
export const DEVELOPMENT_PROFILE_SCENARIOS = [
  "off",
  "complete",
  "incomplete",
  "invalid",
  "delayed",
  "unavailable",
  "error",
] as const;

// Kiểu kịch bản chỉ nhận giá trị đã khai báo và được kiểm tra trước khi ghi/đọc.
export type DevelopmentProfileScenario = (typeof DEVELOPMENT_PROFILE_SCENARIOS)[number];

// Chấp nhận duy nhất giá trị fixture đã biết; giá trị thiếu hoặc cũ luôn tắt an toàn.
export function isDevelopmentProfileScenario(
  value: string | null,
): value is DevelopmentProfileScenario {
  return DEVELOPMENT_PROFILE_SCENARIOS.some((scenario) => scenario === value);
}

// Đọc lựa chọn theo tab mà không phụ thuộc vào cờ bật Development CV Storage.
export function readDevelopmentProfileScenario(
  storage: Pick<Storage, "getItem">,
): DevelopmentProfileScenario {
  try {
    const value = storage.getItem(DEVELOPMENT_CV_PROFILE_SETTING_KEY);
    return isDevelopmentProfileScenario(value) ? value : "off";
  } catch {
    return "off";
  }
}

// Ghi fixture riêng; thao tác này không sửa hay xóa bất kỳ record CV nào.
export function writeDevelopmentProfileScenario(
  storage: Pick<Storage, "setItem" | "removeItem">,
  scenario: DevelopmentProfileScenario,
): boolean {
  try {
    if (scenario === "off") {
      storage.removeItem(DEVELOPMENT_CV_PROFILE_SETTING_KEY);
    } else {
      storage.setItem(DEVELOPMENT_CV_PROFILE_SETTING_KEY, scenario);
    }
    return true;
  } catch {
    return false;
  }
}
