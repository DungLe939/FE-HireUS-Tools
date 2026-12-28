import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanupPagedJsPreviewer,
  freezePagedJsPreviewer,
  loadPagedJsPreviewer,
  runPagedJsRender,
} from "@/features/cv-builder/lib/pagedjs-loader";
import { getPrintPreviewErrorDiagnostic } from "@/features/cv-builder/lib/print-preview-diagnostics";

describe("Paged.js Print Preview integration", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // Kiểm tra entrypoint browser bundle tạo được Previewer thay vì entry CommonJS lỗi trên Turbopack.
  it("loads and initializes the bundled Previewer", async () => {
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) =>
      setTimeout(() => callback(performance.now()), 0),
    );

    const Previewer = await loadPagedJsPreviewer();
    const previewer = new Previewer();

    expect(typeof previewer.preview).toBe("function");
    expect(typeof previewer.polisher.destroy).toBe("function");
  });

  // Việc dọn renderer phải ngắt observer các trang trước khi xóa stylesheet dùng chung.
  it("removes Paged.js pages before destroying its stylesheet", () => {
    const calls: string[] = [];
    const previewer = {
      chunker: { removePages: () => calls.push("removePages") },
      polisher: {
        styleEl: {} as HTMLStyleElement,
        destroy: () => calls.push("destroyStyles"),
      },
    } as unknown as import("@/features/cv-builder/lib/pagedjs-loader").PagedJsPreviewerInstance;

    cleanupPagedJsPreviewer(previewer);

    expect(calls).toEqual(["removePages", "destroyStyles"]);
  });

  // Trang hoàn tất phải ngừng reflow trước khi chuyển từ staging sang vùng zoom của React.
  it("disconnects page listeners without removing completed pages", () => {
    const calls: string[] = [];
    const previewer = {
      chunker: {
        pages: [
          { removeListeners: () => calls.push("page-1") },
          { removeListeners: () => calls.push("page-2") },
        ],
        removePages: () => calls.push("removePages"),
      },
    } as unknown as import("@/features/cv-builder/lib/pagedjs-loader").PagedJsPreviewerInstance;

    freezePagedJsPreviewer(previewer);

    expect(calls).toEqual(["page-1", "page-2"]);
  });

  // Khi người dùng đóng/mở nhanh, lượt Paged.js mới phải chờ lượt đang mutate DOM kết thúc.
  it("serializes overlapping preview renders", async () => {
    let finishFirst: (() => void) | undefined;
    const calls: string[] = [];
    const first = runPagedJsRender(
      () =>
        new Promise<void>((resolve) => {
          calls.push("first-start");
          finishFirst = resolve;
        }),
    );
    const second = runPagedJsRender(async () => {
      calls.push("second-start");
    });

    await Promise.resolve();
    expect(calls).toEqual(["first-start"]);
    finishFirst?.();
    await Promise.all([first, second]);

    expect(calls).toEqual(["first-start", "second-start"]);
  });

  // Một lỗi render không được kẹt hàng đợi hoặc ngăn lần thử sau.
  it("continues the render queue after a failed preview", async () => {
    const failure = runPagedJsRender(() => Promise.reject(new Error("render failed")));
    const retry = runPagedJsRender(async () => "ready");

    await expect(failure).rejects.toThrow("render failed");
    await expect(retry).resolves.toBe("ready");
  });

  // Lỗi được log không được chứa message có thể làm lộ nội dung hồ sơ người dùng.
  it("keeps CV text out of renderer diagnostics", () => {
    const diagnostic = getPrintPreviewErrorDiagnostic(
      new TypeError("lỗi thử nghiệm chứa nội dung CV riêng tư"),
    );

    expect(diagnostic.name).toBe("TypeError");
    expect(JSON.stringify(diagnostic)).not.toContain("CV riêng tư");
  });
});
