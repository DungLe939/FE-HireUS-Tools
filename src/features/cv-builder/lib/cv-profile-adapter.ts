import type { DevelopmentProfileScenario } from "@/features/cv-builder/lib/cv-profile-settings";
import type {
  CvProfileData,
  CvProfileSource,
} from "@/features/cv-builder/types/cv-profile";

// Loại những lựa chọn không mang dữ liệu để loader chỉ nhận kịch bản có fixture.
type CvProfileFixtureScenario = Exclude<
  DevelopmentProfileScenario,
  "off" | "unavailable" | "error"
>;

// Trì hoãn import fixture để ứng dụng production không phụ thuộc module dữ liệu mô phỏng.
export type CvProfileFixtureLoader = () => Promise<{
  getDevelopmentCvProfileFixture(
    scenario: CvProfileFixtureScenario,
  ): CvProfileData;
}>;

// Chuẩn hóa ba trạng thái nguồn Profile để UI không phải đoán hình dạng lỗi.
export type CvProfileLoadResult =
  | { status: "ready"; profile: unknown; source: CvProfileSource }
  | { status: "unavailable" }
  | { status: "error"; reason: "request-failed" };

// Giữ API nội bộ ổn định giữa adapter thật sẽ bổ sung sau và fixture Development hiện tại.
export interface CvProfileAdapter {
  load(signal: AbortSignal): Promise<CvProfileLoadResult>;
}

// Trả mã AbortError thống nhất để component bỏ qua việc cleanup request như một lỗi thật.
export function createCvProfileAbortError(): Error {
  const error = new Error("Yêu cầu Profile đã bị hủy.");
  error.name = "AbortError";
  return error;
}

// Nhận diện việc hủy request để không hiển thị lỗi khi người dùng rời CV.
export function isCvProfileAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

// Chờ theo signal để kiểm thử response chậm và giải phóng timer khi CV bị đóng.
function waitForProfileDelay(delayMs: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(createCvProfileAbortError());
      return;
    }

    const timer = globalThis.setTimeout(() => {
      signal.removeEventListener("abort", handleAbort);
      resolve();
    }, delayMs);

    function handleAbort() {
      globalThis.clearTimeout(timer);
      reject(createCvProfileAbortError());
    }

    signal.addEventListener("abort", handleAbort, { once: true });
  });
}

// Chọn adapter fixture chỉ trong Development; môi trường khác luôn báo nguồn chưa khả dụng.
export function createCvProfileAdapter(
  nodeEnvironment: string,
  scenario: DevelopmentProfileScenario,
  loadDevelopmentFixture?: CvProfileFixtureLoader,
): CvProfileAdapter {
  if (
    nodeEnvironment !== "development" ||
    scenario === "off"
  ) {
    return {
      // Không giả lập tài khoản hay Profile thật khi chưa có contract được duyệt.
      async load() {
        return { status: "unavailable" };
      },
    };
  }

  return {
    // Fixture hoàn toàn cục bộ; không đọc CV Storage, Profile khác hay gọi mạng.
    async load(signal) {
      if (scenario === "unavailable") {
        return { status: "unavailable" };
      }
      if (scenario === "error") {
        return { status: "error", reason: "request-failed" };
      }
      if (scenario === "delayed") {
        await waitForProfileDelay(2500, signal);
      }
      if (signal.aborted) {
        throw createCvProfileAbortError();
      }
      if (!loadDevelopmentFixture) {
        return { status: "unavailable" };
      }

      let fixtureModule: Awaited<ReturnType<CvProfileFixtureLoader>>;
      try {
        fixtureModule = await loadDevelopmentFixture();
      } catch {
        if (signal.aborted) {
          throw createCvProfileAbortError();
        }
        return { status: "error", reason: "request-failed" };
      }
      // Import động không hủy được; kiểm tra signal lần nữa trước khi trả dữ liệu.
      if (signal.aborted) {
        throw createCvProfileAbortError();
      }

      return {
        status: "ready",
        profile: fixtureModule.getDevelopmentCvProfileFixture(scenario),
        source: "development-demo",
      };
    },
  };
}
