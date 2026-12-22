import http from "node:http";
import fs from "node:fs";
import type { Browser } from "playwright-core";
import { describe, expect, it, vi } from "vitest";
import { createEmptyCv } from "@/features/cv-builder/data/empty-cv";
import {
  ChromiumCvPdfRenderer,
  type ChromiumLaunchConfig,
} from "@/features/cv-builder/lib/server/cv-pdf-chromium-renderer";

// Tạo tài liệu mẫu tối thiểu cho unit test renderer.
function makeDoc() {
  const doc = createEmptyCv();
  doc.personalInfo.fullName = "Nguyễn An Thử Nghiệm";
  doc.summary = "Kinh nghiệm kiểm thử hệ thống.";
  return doc;
}

// Tạo buffer PDF giả hợp lệ có đúng số trang chỉ định để test countPdfPages và giới hạn > 10 trang.
function makeFakePdfBuffer(pageCount: number): Uint8Array {
  return Buffer.from(`%PDF-1.4\n1 0 obj << /Type /Pages /Count ${pageCount} >> endobj\n%%EOF`);
}

// Tạo mock Playwright Browser tối giản để kiểm thử concurrency, timeout, cleanup và crash recovery.
function createMockPlaywrightBrowser(options: {
  renderDelayMs?: number;
  pageCount?: number;
  failOnFirstPdf?: boolean;
  onCleanup?: (events: string[]) => void;
}) {
  const cleanupEvents: string[] = [];
  let connected = true;
  let pdfAttempts = 0;

  const browser = {
    isConnected: () => connected,
    on: vi.fn(),
    close: vi.fn(async () => {
      connected = false;
      cleanupEvents.push("browser.close");
    }),
    newContext: vi.fn(async () => {
      const page = {
        setContent: vi.fn(async () => undefined),
        emulateMedia: vi.fn(async () => undefined),
        evaluate: vi.fn(async () => undefined),
        pdf: vi.fn(async () => {
          pdfAttempts += 1;
          if (options.failOnFirstPdf && pdfAttempts === 1) {
            connected = false;
            throw new Error("Target page, context or browser has been closed");
          }
          if (options.renderDelayMs) {
            await new Promise((resolve) => setTimeout(resolve, options.renderDelayMs));
          }
          return makeFakePdfBuffer(options.pageCount ?? 1);
        }),
        close: vi.fn(async () => {
          cleanupEvents.push("page.close");
          options.onCleanup?.(cleanupEvents);
        }),
      };

      return {
        on: vi.fn(),
        route: vi.fn(async () => undefined),
        newPage: vi.fn(async () => page),
        close: vi.fn(async () => {
          cleanupEvents.push("context.close");
          options.onCleanup?.(cleanupEvents);
        }),
      };
    }),
  } as unknown as Browser;

  return { browser, cleanupEvents };
}

describe("ChromiumCvPdfRenderer", () => {
  // Kiểm tra giới hạn concurrency=2, queue=1 và từ chối HTTP 429 khi vượt hàng đợi; kiểm tra luôn không bật --no-sandbox mặc định.
  it("giới hạn concurrency và trả HTTP 429 khi hàng đợi đầy, không dùng --no-sandbox mặc định", async () => {
    const launchedConfigs: ChromiumLaunchConfig[] = [];
    const { browser } = createMockPlaywrightBrowser({ renderDelayMs: 60 });
    const renderer = new ChromiumCvPdfRenderer({
      maxConcurrent: 2,
      maxQueueSize: 1,
      deadlineMs: 5_000,
      allowUnsandboxedChromium: false,
      buildHtml: async () => ({ html: "<html><body>ok</body></html>", ssrMs: 1 }),
      launchBrowser: async (config) => {
        launchedConfigs.push(config);
        return browser;
      },
    });

    try {
      const doc = makeDoc();
      // 2 tác vụ chạy ngay + 1 vào hàng đợi; tác vụ thứ 4 phải bị chặn ngay 429 PDF_RENDER_BUSY.
      const p1 = renderer.render({ templateId: "modern-clean", document: doc });
      const p2 = renderer.render({ templateId: "modern-clean", document: doc });
      const p3 = renderer.render({ templateId: "modern-clean", document: doc });
      const p4 = renderer.render({ templateId: "modern-clean", document: doc });

      await expect(p4).rejects.toMatchObject({
        code: "PDF_RENDER_BUSY",
        status: 429,
      });

      const results = await Promise.all([p1, p2, p3]);
      expect(results).toHaveLength(3);
      expect(launchedConfigs[0].chromiumSandbox).toBe(true);
      expect(launchedConfigs[0].args).toEqual([]);
      expect(results[0].telemetry.sandboxRequested).toBe(true);
      expect(results[0].telemetry.sandboxVerificationStatus).toBe("requested-only");
    } finally {
      await renderer.dispose();
    }
  });

  // Kiểm tra hard timeout 504 đóng thực sự cả page và browserContext thay vì chỉ reject Promise.
  it("chủ động đóng page và context khi vượt quá deadline render", async () => {
    const events: string[] = [];
    const { browser } = createMockPlaywrightBrowser({
      renderDelayMs: 300,
      onCleanup: (ev) => {
        events.splice(0, events.length, ...ev);
      },
    });
    const renderer = new ChromiumCvPdfRenderer({
      deadlineMs: 50,
      buildHtml: async () => ({ html: "<html><body>slow</body></html>", ssrMs: 1 }),
      launchBrowser: async () => browser,
    });

    try {
      await expect(
        renderer.render({ templateId: "modern-clean", document: makeDoc() }),
      ).rejects.toMatchObject({ code: "PDF_RENDER_TIMEOUT", status: 504 });

      expect(events).toContain("page.close");
      expect(events).toContain("context.close");
    } finally {
      await renderer.dispose();
    }
  });

  // Kiểm tra từ chối HTTP 422 nếu kết quả PDF vượt quá 10 trang.
  it("trả lỗi HTTP 422 TOO_MANY_PAGES khi tài liệu vượt quá giới hạn số trang", async () => {
    const { browser } = createMockPlaywrightBrowser({ pageCount: 11 });
    const renderer = new ChromiumCvPdfRenderer({
      maxPages: 10,
      buildHtml: async () => ({ html: "<html><body>long</body></html>", ssrMs: 1 }),
      launchBrowser: async () => browser,
    });

    try {
      await expect(
        renderer.render({ templateId: "modern-clean", document: makeDoc() }),
      ).rejects.toMatchObject({ code: "TOO_MANY_PAGES", status: 422 });
    } finally {
      await renderer.dispose();
    }
  });

  // Kiểm tra tự reset pool và khởi tạo lại browser 1 lần khi Chromium crash đột ngột.
  it("phục hồi pool khi browser crash ở lần thử đầu", async () => {
    const broken = createMockPlaywrightBrowser({ failOnFirstPdf: true });
    const healthy = createMockPlaywrightBrowser({ pageCount: 2 });
    const launchSpy = vi
      .fn<() => Promise<Browser>>()
      .mockResolvedValueOnce(broken.browser)
      .mockResolvedValueOnce(healthy.browser);

    const renderer = new ChromiumCvPdfRenderer({
      buildHtml: async () => ({ html: "<html><body>retry</body></html>", ssrMs: 1 }),
      launchBrowser: launchSpy,
    });

    try {
      const result = await renderer.render({
        templateId: "modern-clean",
        document: makeDoc(),
      });
      expect(launchSpy).toHaveBeenCalledTimes(2);
      expect(result.pageCount).toBe(2);
      expect(result.telemetry.recoveredFromCrash).toBe(true);
    } finally {
      await renderer.dispose();
    }
  });

  // Kiểm tra semaphore chuyển slot trực tiếp qua microtask không cho phép vượt maxConcurrent khi vừa xong tác vụ đầu.
  it("không vượt giới hạn maxConcurrent do microtask race khi vừa có tác vụ chờ vừa có request mới", async () => {
    let activeBuilds = 0;
    let peakActiveBuilds = 0;
    let releaseFirstBuild: (() => void) | undefined;

    const { browser } = createMockPlaywrightBrowser({ pageCount: 1 });
    const renderer = new ChromiumCvPdfRenderer({
      maxConcurrent: 1,
      maxQueueSize: 4,
      buildHtml: async () => {
        activeBuilds += 1;
        peakActiveBuilds = Math.max(peakActiveBuilds, activeBuilds);
        try {
          if (releaseFirstBuild === undefined) {
            await new Promise<void>((resolve) => {
              releaseFirstBuild = resolve;
            });
          } else {
            await new Promise<void>((resolve) => setTimeout(resolve, 15));
          }
          return { html: "<html><body>slot</body></html>", ssrMs: 1 };
        } finally {
          activeBuilds -= 1;
        }
      },
      launchBrowser: async () => browser,
    });

    try {
      const p1 = renderer.render({ templateId: "modern-clean", document: makeDoc() });
      // Chờ p1 vào buildHtml và giữ slot duy nhất.
      await new Promise<void>((resolve) => setTimeout(resolve, 10));
      // p2 xếp hàng chờ slot từ releaseSlot().
      const p2 = renderer.render({ templateId: "modern-clean", document: makeDoc() });

      // Giải phóng p1 và ngay trong chu kỳ kế tiếp gửi p3 chen ngang trước khi microtask của p2 tiếp tục.
      releaseFirstBuild?.();
      await Promise.resolve();
      const p3 = renderer.render({ templateId: "modern-clean", document: makeDoc() });

      const results = await Promise.all([p1, p2, p3]);
      expect(results).toHaveLength(3);
      expect(peakActiveBuilds).toBe(1);
      expect(renderer.getPoolStats().activeCount).toBe(0);
    } finally {
      await renderer.dispose();
    }
  });

  // Kiểm chứng thực tế với Chromium/Edge thật + HTTP spy server: context.route() chặn đứng mọi tài nguyên mạng ngoài.
  it("chặn thực sự các yêu cầu mạng trái phép ở mức BrowserContext và spy server nhận 0 request", async () => {
    const edgePath = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
    const chromePath = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
    const browserPath = fs.existsSync(edgePath) ? edgePath : chromePath;
    if (!fs.existsSync(browserPath)) {
      throw new Error("Không tìm thấy Edge/Chrome để kiểm chứng cô lập mạng thực tế.");
    }

    let spyHitCount = 0;
    const spyServer = http.createServer((_req, res) => {
      spyHitCount += 1;
      res.writeHead(200, { "Content-Type": "text/css" });
      res.end("body { background: red; }");
    });

    await new Promise<void>((resolve) => spyServer.listen(0, "127.0.0.1", () => resolve()));
    const address = spyServer.address();
    const port = typeof address === "object" && address ? address.port : 0;

    const renderer = new ChromiumCvPdfRenderer({
      executablePath: browserPath,
      allowUnsandboxedChromium: false,
      buildHtml: async () => ({
        html: `<!DOCTYPE html><html><head>
          <link rel="stylesheet" href="http://127.0.0.1:${port}/leak.css" />
        </head><body>
          <p>Isolation check</p>
          <img src="http://127.0.0.1:${port}/leak.png" />
        </body></html>`,
        ssrMs: 1,
      }),
    });

    try {
      const result = await renderer.render({
        templateId: "modern-clean",
        document: makeDoc(),
      });
      expect(result.pageCount).toBe(1);
      expect(result.telemetry.sandboxRequested).toBe(true);
      expect(result.telemetry.externalRequestsBlocked).toBeGreaterThanOrEqual(2);
      expect(spyHitCount).toBe(0);
    } finally {
      await renderer.dispose();
      await new Promise<void>((resolve) => spyServer.close(() => resolve()));
    }
  }, 20_000);

  // Kiểm tra bắt buộc truyền chromiumSandbox: true mặc định, không fallback unsandboxed khi launch lỗi, chỉ false khi opt-in.
  it("luôn bật chromiumSandbox=true mặc định, không fallback khi lỗi launch và chỉ tắt khi opt-in server", async () => {
    const failSpy = vi.fn(async (config: ChromiumLaunchConfig) => {
      expect(config.chromiumSandbox).toBe(true);
      throw new Error("Sandbox unsupported on kernel");
    });

    const strictRenderer = new ChromiumCvPdfRenderer({
      allowUnsandboxedChromium: false,
      buildHtml: async () => ({ html: "<html><body>s</body></html>", ssrMs: 1 }),
      launchBrowser: failSpy,
    });
    try {
      await expect(
        strictRenderer.render({ templateId: "modern-clean", document: makeDoc() }),
      ).rejects.toMatchObject({ code: "PDF_RENDERER_UNAVAILABLE", status: 503 });
      // Tuyệt đối chỉ gọi 1 lần với chromiumSandbox=true, không fallback sang chromiumSandbox=false.
      expect(failSpy).toHaveBeenCalledTimes(1);
    } finally {
      await strictRenderer.dispose();
    }

    const launchedOptIn: ChromiumLaunchConfig[] = [];
    const { browser } = createMockPlaywrightBrowser({ pageCount: 1 });
    const optInRenderer = new ChromiumCvPdfRenderer({
      allowUnsandboxedChromium: true,
      buildHtml: async () => ({ html: "<html><body>opt</body></html>", ssrMs: 1 }),
      launchBrowser: async (config) => {
        launchedOptIn.push(config);
        return browser;
      },
    });
    try {
      const res = await optInRenderer.render({ templateId: "modern-clean", document: makeDoc() });
      expect(launchedOptIn[0].chromiumSandbox).toBe(false);
      expect(res.telemetry.sandboxRequested).toBe(false);
      expect(res.telemetry.sandboxVerificationStatus).toBe("disabled-by-opt-in");
    } finally {
      await optInRenderer.dispose();
    }
  });

  // Kiểm tra giới hạn tối đa 2 request per-user, 2 user khác nhau vẫn chạy song song và dọn sạch Map sau khi hoàn tất/lỗi/abort.
  it("giới hạn tối đa 2 request mỗi user, cho phép 2 user chạy song song và giải phóng quota về 0", async () => {
    const { browser } = createMockPlaywrightBrowser({ renderDelayMs: 60 });
    const renderer = new ChromiumCvPdfRenderer({
      maxConcurrent: 2,
      maxQueueSize: 4,
      maxOutstandingPerUser: 2,
      buildHtml: async () => ({ html: "<html><body>user</body></html>", ssrMs: 1 }),
      launchBrowser: async () => browser,
    });

    try {
      const doc = makeDoc();
      const a1 = renderer.render({ templateId: "modern-clean", document: doc, ownerId: "user-a" });
      const a2 = renderer.render({ templateId: "modern-clean", document: doc, ownerId: "user-a" });
      // Request thứ 3 của User A bị chặn ngay dù hàng đợi toàn cục (capacity=4) vẫn còn chỗ trống.
      const a3 = renderer.render({ templateId: "modern-clean", document: doc, ownerId: "user-a" });
      // User B vẫn xếp vào hàng đợi toàn cục thành công và hoàn tất sau khi A nhả slot.
      const b1 = renderer.render({ templateId: "modern-clean", document: doc, ownerId: "user-b" });

      await expect(a3).rejects.toMatchObject({ code: "PDF_RENDER_BUSY", status: 429 });
      const okResults = await Promise.all([a1, a2, b1]);
      expect(okResults).toHaveLength(3);
      expect(renderer.getPoolStats().trackedUserCount).toBe(0);
    } finally {
      await renderer.dispose();
    }
  });

  // Kiểm tra 1) Timeout khi browser.newContext chưa hoàn tất: context tạo muộn tự đóng ngay, không gọi newPage.
  it("đóng context vừa tạo nếu browser.newContext hoàn tất sau khi đã quá deadline", async () => {
    let contextClosed = false;
    let newPageCalled = false;
    let resolveLateContext: (() => void) | undefined;

    const fakeBrowser = {
      isConnected: () => true,
      on: vi.fn(),
      close: vi.fn(async () => undefined),
      newContext: vi.fn(
        () =>
          new Promise((resolve) => {
            resolveLateContext = () =>
              resolve({
                on: vi.fn(),
                route: vi.fn(async () => undefined),
                newPage: vi.fn(async () => {
                  newPageCalled = true;
                  return { close: vi.fn(async () => undefined) };
                }),
                close: vi.fn(async () => {
                  contextClosed = true;
                }),
              });
          }),
      ),
    } as unknown as Browser;

    const renderer = new ChromiumCvPdfRenderer({
      deadlineMs: 30,
      buildHtml: async () => ({ html: "<html><body>slow ctx</body></html>", ssrMs: 1 }),
      launchBrowser: async () => fakeBrowser,
    });

    try {
      await expect(
        renderer.render({ templateId: "modern-clean", document: makeDoc(), ownerId: "u-ctx" }),
      ).rejects.toMatchObject({ code: "PDF_RENDER_TIMEOUT", status: 504 });

      resolveLateContext?.();
      await new Promise((r) => setTimeout(r, 20));
      expect(contextClosed).toBe(true);
      expect(newPageCalled).toBe(false);
      expect(renderer.getPoolStats().trackedUserCount).toBe(0);
    } finally {
      await renderer.dispose();
    }
  });

  // Kiểm tra 2) context/page được tạo ngay sau khi bắt đầu cleanup: cả page và context đều bị đóng sạch.
  it("đóng page và context nếu context.newPage hoàn tất sau khi đã hết deadline cleanup", async () => {
    let pageClosed = false;
    let contextClosed = false;
    let resolveLatePage: (() => void) | undefined;

    const fakeBrowser = {
      isConnected: () => true,
      on: vi.fn(),
      close: vi.fn(async () => undefined),
      newContext: vi.fn(async () => ({
        on: vi.fn(),
        route: vi.fn(async () => undefined),
        newPage: vi.fn(
          () =>
            new Promise((resolve) => {
              resolveLatePage = () =>
                resolve({
                  setContent: vi.fn(async () => undefined),
                  close: vi.fn(async () => {
                    pageClosed = true;
                  }),
                });
            }),
        ),
        close: vi.fn(async () => {
          contextClosed = true;
        }),
      })),
    } as unknown as Browser;

    const renderer = new ChromiumCvPdfRenderer({
      deadlineMs: 30,
      buildHtml: async () => ({ html: "<html><body>slow page</body></html>", ssrMs: 1 }),
      launchBrowser: async () => fakeBrowser,
    });

    try {
      await expect(
        renderer.render({ templateId: "modern-clean", document: makeDoc(), ownerId: "u-page" }),
      ).rejects.toMatchObject({ code: "PDF_RENDER_TIMEOUT", status: 504 });

      resolveLatePage?.();
      await new Promise((r) => setTimeout(r, 20));
      expect(pageClosed).toBe(true);
      expect(contextClosed).toBe(true);
      expect(renderer.getPoolStats().trackedUserCount).toBe(0);
    } finally {
      await renderer.dispose();
    }
  });

  // Kiểm tra 3) launchBrowser hoàn tất sau dispose(): browser vừa sinh ra phải đóng ngay và không lưu lại pool.
  it("tự đóng browser vừa khởi tạo nếu dispose() đã được gọi trước khi launch xong", async () => {
    let browserClosed = false;
    let resolveLaunch: ((b: Browser) => void) | undefined;
    const fakeBrowser = {
      isConnected: () => !browserClosed,
      on: vi.fn(),
      close: vi.fn(async () => {
        browserClosed = true;
      }),
      newContext: vi.fn(),
    } as unknown as Browser;

    const renderer = new ChromiumCvPdfRenderer({
      buildHtml: async () => ({ html: "<html><body>launch</body></html>", ssrMs: 1 }),
      launchBrowser: () =>
        new Promise<Browser>((resolve) => {
          resolveLaunch = resolve;
        }),
    });

    const pending = renderer.render({ templateId: "modern-clean", document: makeDoc() });
    await new Promise((r) => setTimeout(r, 15));
    await renderer.dispose();

    resolveLaunch?.(fakeBrowser);
    await expect(pending).rejects.toMatchObject({ code: "PDF_RENDERER_UNAVAILABLE", status: 503 });
    expect(browserClosed).toBe(true);
    expect(renderer.getPoolStats().hasConnectedBrowser).toBe(false);
  });

  // Kiểm tra 4 & 5) Lỗi render khi browser vẫn connected không phá browser và không làm lỗi request song song của user khác.
  it("không invalidate browser khi browser vẫn connected và giữ an toàn cho request song song của user khác", async () => {
    let callIndex = 0;
    const launchSpy = vi.fn(async () => {
      return {
        isConnected: () => true,
        on: vi.fn(),
        close: vi.fn(async () => undefined),
        newContext: vi.fn(async () => {
          const current = ++callIndex;
          return {
            on: vi.fn(),
            route: vi.fn(async () => undefined),
            newPage: vi.fn(async () => ({
              setContent: vi.fn(async () => undefined),
              emulateMedia: vi.fn(async () => undefined),
              evaluate: vi.fn(async () => undefined),
              pdf: vi.fn(async () => {
                if (current === 1) {
                  throw new Error("Transient page print error while browser alive");
                }
                await new Promise((r) => setTimeout(r, 30));
                return makeFakePdfBuffer(1);
              }),
              close: vi.fn(async () => undefined),
            })),
            close: vi.fn(async () => undefined),
          };
        }),
      } as unknown as Browser;
    });

    const renderer = new ChromiumCvPdfRenderer({
      maxConcurrent: 2,
      buildHtml: async () => ({ html: "<html><body>shared</body></html>", ssrMs: 1 }),
      launchBrowser: launchSpy,
    });

    try {
      const pFailA = renderer.render({ templateId: "modern-clean", document: makeDoc(), ownerId: "user-a" });
      const pOkB = renderer.render({ templateId: "modern-clean", document: makeDoc(), ownerId: "user-b" });

      await expect(pFailA).rejects.toMatchObject({ code: "PDF_RENDERER_UNAVAILABLE", status: 503 });
      const resB = await pOkB;
      expect(resB.pageCount).toBe(1);
      expect(launchSpy).toHaveBeenCalledTimes(1);
      expect(renderer.getPoolStats().hasConnectedBrowser).toBe(true);
      expect(renderer.getPoolStats().trackedUserCount).toBe(0);
    } finally {
      await renderer.dispose();
    }
  });

  // Kiểm tra 6 & 7) Client abort khi đang chờ trong queue và khi đang render đều trả 504, dọn sạch slot + user quota.
  it("xử lý sạch client abort khi đang chờ hàng đợi và khi đang render PDF", async () => {
    const events: string[] = [];
    const { browser } = createMockPlaywrightBrowser({
      renderDelayMs: 120,
      onCleanup: (ev) => events.splice(0, events.length, ...ev),
    });
    const renderer = new ChromiumCvPdfRenderer({
      maxConcurrent: 1,
      maxQueueSize: 2,
      maxOutstandingPerUser: 2,
      buildHtml: async () => ({ html: "<html><body>abort</body></html>", ssrMs: 1 }),
      launchBrowser: async () => browser,
    });

    try {
      // Case 6: abort khi p2 đang nằm trong hàng đợi.
      const pActive = renderer.render({ templateId: "modern-clean", document: makeDoc(), ownerId: "user-a" });
      const queuedController = new AbortController();
      const pQueued = renderer.render({
        templateId: "modern-clean",
        document: makeDoc(),
        ownerId: "user-b",
        signal: queuedController.signal,
      });
      await new Promise((r) => setTimeout(r, 10));
      queuedController.abort();
      await expect(pQueued).rejects.toMatchObject({ code: "PDF_RENDER_TIMEOUT", status: 504 });
      await pActive;
      expect(renderer.getPoolStats().trackedUserCount).toBe(0);
      expect(renderer.getPoolStats().queuedCount).toBe(0);

      // Case 7: abort ngay trong khi page.pdf đang chạy.
      const activeController = new AbortController();
      const pInFlight = renderer.render({
        templateId: "modern-clean",
        document: makeDoc(),
        ownerId: "user-c",
        signal: activeController.signal,
      });
      setTimeout(() => activeController.abort(), 30);
      await expect(pInFlight).rejects.toMatchObject({ code: "PDF_RENDER_TIMEOUT", status: 504 });
      expect(events).toContain("page.close");
      expect(events).toContain("context.close");
      expect(renderer.getPoolStats().activeCount).toBe(0);
      expect(renderer.getPoolStats().trackedUserCount).toBe(0);
    } finally {
      await renderer.dispose();
    }
  });
});
