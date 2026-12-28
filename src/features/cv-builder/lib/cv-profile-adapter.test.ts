import { afterEach, describe, expect, it, vi } from "vitest";
import { createCvProfileAdapter } from "@/features/cv-builder/lib/cv-profile-adapter";

// Chỉ test mới nạp module fixture trực tiếp; ứng dụng chỉ truyền loader trong nhánh Development.
const loadDevelopmentFixture = () =>
  import("@/features/cv-builder/data/development-profile");

describe("CV Profile adapter", () => {
  // Khôi phục bộ đếm thời gian thật để không ảnh hưởng các spec khác.
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  // Xác nhận production không dùng fixture dù cấu hình có yêu cầu một kịch bản đầy đủ.
  it("trả unavailable trong production và không gọi mạng", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const adapter = createCvProfileAdapter("production", "complete");

    await expect(adapter.load(new AbortController().signal)).resolves.toEqual({
      status: "unavailable",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  // Xác nhận chế độ off và kịch bản không khả dụng không phát ra Profile giả.
  it("giữ Profile unavailable khi fixture tắt hoặc chọn unavailable", async () => {
    const signal = new AbortController().signal;

    await expect(createCvProfileAdapter("development", "off").load(signal)).resolves.toEqual({
      status: "unavailable",
    });
    await expect(
      createCvProfileAdapter("development", "unavailable").load(signal),
    ).resolves.toEqual({ status: "unavailable" });
  });

  // Xác nhận thiếu loader không vô tình biến dữ liệu mô phỏng thành Profile dùng được.
  it("không trả fixture nếu adapter Development chưa được cấp loader", async () => {
    await expect(
      createCvProfileAdapter("development", "complete").load(
        new AbortController().signal,
      ),
    ).resolves.toEqual({ status: "unavailable" });
  });

  // Xác nhận adapter trả lỗi có cấu trúc, không throw làm gián đoạn Editor.
  it("trả trạng thái lỗi cho fixture request thất bại", async () => {
    await expect(
      createCvProfileAdapter("development", "error").load(
        new AbortController().signal,
      ),
    ).resolves.toEqual({ status: "error", reason: "request-failed" });
  });

  // Xác nhận fixture tải chậm vẫn trả dữ liệu tổng hợp khi request chưa bị hủy.
  it("trả fixture sau khoảng chờ có thể quan sát trong Development", async () => {
    vi.useFakeTimers();
    const adapter = createCvProfileAdapter(
      "development",
      "delayed",
      loadDevelopmentFixture,
    );
    const pendingProfile = adapter.load(new AbortController().signal);

    await vi.advanceTimersByTimeAsync(2500);

    await expect(pendingProfile).resolves.toMatchObject({
      status: "ready",
      source: "development-demo",
      profile: { fullName: "Phạm Huy Demo" },
    });
  });

  // Xác nhận rời CV hủy timer fixture chậm và không để response cũ phát sinh.
  it("hủy fixture tải chậm theo AbortSignal", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const pendingProfile = createCvProfileAdapter(
      "development",
      "delayed",
      loadDevelopmentFixture,
    ).load(controller.signal);
    const rejection = expect(pendingProfile).rejects.toMatchObject({ name: "AbortError" });

    controller.abort();

    await rejection;
    expect(vi.getTimerCount()).toBe(0);
  });

  // Xác nhận response import xong sau khi component rời đi vẫn bị loại bỏ.
  it("hủy response nếu AbortSignal đổi trong lúc loader đang chờ", async () => {
    let resolveFixture: (
      module: Awaited<ReturnType<typeof loadDevelopmentFixture>>,
    ) => void = () => undefined;
    const fixturePromise = new Promise<
      Awaited<ReturnType<typeof loadDevelopmentFixture>>
    >((resolve) => {
      resolveFixture = resolve;
    });
    const controller = new AbortController();
    const pendingProfile = createCvProfileAdapter(
      "development",
      "complete",
      () => fixturePromise,
    ).load(controller.signal);
    const rejection = expect(pendingProfile).rejects.toMatchObject({ name: "AbortError" });

    controller.abort();
    resolveFixture(await loadDevelopmentFixture());

    await rejection;
  });
});
