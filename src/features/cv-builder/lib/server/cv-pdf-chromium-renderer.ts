import "server-only";
import fs from "node:fs";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright-core";
import { buildCvPdfHtmlDocument } from "@/features/cv-builder/lib/server/cv-pdf-html-builder";
import { sanitizePdfContentDispositionFileName } from "@/features/cv-builder/lib/server/cv-pdf-validation";
import {
  CvPdfError,
  DEFAULT_PDF_MAX_CONCURRENT,
  DEFAULT_PDF_MAX_OUTSTANDING_PER_USER,
  DEFAULT_PDF_MAX_QUEUE_SIZE,
  DEFAULT_PDF_RENDER_DEADLINE_MS,
  MAX_CV_PDF_PAGES,
  type CvPdfRenderRequest,
  type CvPdfRenderResult,
  type CvPdfServerRenderer,
} from "@/features/cv-builder/lib/server/cv-pdf-types";

// Lỗi nội bộ đánh dấu tiến trình Chromium đã ngắt kết nối thực sự để chỉ phục hồi pool khi cần.
class ChromiumDisconnectedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ChromiumDisconnectedError";
  }
}

export interface ChromiumLaunchConfig {
  executablePath?: string;
  headless: true;
  chromiumSandbox: boolean;
  args: string[];
}

export interface ChromiumRendererDependencies {
  launchBrowser?: (config: ChromiumLaunchConfig) => Promise<Browser>;
  buildHtml?: typeof buildCvPdfHtmlDocument;
  maxConcurrent?: number;
  maxQueueSize?: number;
  maxOutstandingPerUser?: number;
  deadlineMs?: number;
  maxPages?: number;
  allowUnsandboxedChromium?: boolean;
  executablePath?: string;
}

const KNOWN_BROWSER_CANDIDATES = [
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
];

// Tìm đường dẫn trình duyệt Chromium/Edge hợp lệ theo biến môi trường, binary Playwright hoặc đường dẫn hệ thống.
export function resolveChromiumExecutablePath(explicitPath?: string): string | undefined {
  const configured =
    explicitPath?.trim() || process.env.HIREUS_PDF_CHROMIUM_EXECUTABLE_PATH?.trim();
  if (configured) {
    if (!fs.existsSync(/*turbopackIgnore: true*/ configured)) {
      throw new CvPdfError(
        "PDF_RENDERER_UNAVAILABLE",
        503,
        "Không tìm thấy trình duyệt kết xuất PDF theo đường dẫn đã cấu hình.",
      );
    }
    return configured;
  }

  for (const candidate of KNOWN_BROWSER_CANDIDATES) {
    if (fs.existsSync(/*turbopackIgnore: true*/ candidate)) {
      return candidate;
    }
  }

  try {
    const playwrightPath = chromium.executablePath();
    if (playwrightPath && fs.existsSync(/*turbopackIgnore: true*/ playwrightPath)) {
      return playwrightPath;
    }
  } catch {
    // Bỏ qua nếu Playwright chưa tải bundled browser; kiểm tra kết quả bên dưới.
  }

  return undefined;
}

// Đếm số trang PDF A4 từ cấu trúc /Pages /Count hoặc số node /Type /Page thực tế trong buffer PDF.
export function countPdfPages(pdfBuffer: Uint8Array): number {
  const latin1 = Buffer.from(pdfBuffer).toString("latin1");
  const pagesMatches = [...latin1.matchAll(/\/Type\s*\/Pages\b[\s\S]{0,200}?\/Count\s+(\d+)/g)];
  if (pagesMatches.length > 0) {
    const counts = pagesMatches.map((m) => Number.parseInt(m[1], 10)).filter((n) => Number.isFinite(n));
    if (counts.length > 0) {
      return Math.max(...counts);
    }
  }

  const leafPages = latin1.match(/\/Type\s*\/Page(?![A-Za-z])/g) ?? [];
  return leafPages.length;
}

// Chạy một tác vụ trong thời hạn còn lại; phải hoàn tất onTimeoutOrAbort (đóng tài nguyên) trước khi reject trả slot.
async function runWithinDeadline<T>(
  work: () => Promise<T>,
  deadlineAt: number,
  signal: AbortSignal | undefined,
  onTimeoutOrAbort: () => Promise<void>,
): Promise<T> {
  const remainingMs = deadlineAt - Date.now();
  if (remainingMs <= 0) {
    await onTimeoutOrAbort().catch(() => undefined);
    throw new CvPdfError(
      "PDF_RENDER_TIMEOUT",
      504,
      "Quá thời gian xử lý kết xuất PDF cho phép.",
    );
  }
  if (signal?.aborted) {
    await onTimeoutOrAbort().catch(() => undefined);
    throw new CvPdfError(
      "PDF_RENDER_TIMEOUT",
      504,
      "Yêu cầu xuất PDF đã bị hủy bởi phía gọi.",
    );
  }

  let finished = false;
  let timer: NodeJS.Timeout | undefined;
  let abortListener: (() => void) | undefined;

  const deadlinePromise = new Promise<never>((_resolve, reject) => {
    const settleFailure = (message: string) => {
      if (finished) {
        return;
      }
      finished = true;
      void Promise.resolve(onTimeoutOrAbort())
        .catch(() => undefined)
        .finally(() => {
          reject(new CvPdfError("PDF_RENDER_TIMEOUT", 504, message));
        });
    };

    timer = setTimeout(() => {
      settleFailure("Quá thời gian xử lý kết xuất PDF cho phép.");
    }, remainingMs);

    if (signal) {
      abortListener = () => {
        settleFailure("Yêu cầu xuất PDF đã bị hủy bởi phía gọi.");
      };
      signal.addEventListener("abort", abortListener, { once: true });
    }
  });

  try {
    return await Promise.race([
      work().finally(() => {
        finished = true;
      }),
      deadlinePromise,
    ]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
    if (signal && abortListener) {
      signal.removeEventListener("abort", abortListener);
    }
  }
}

interface QueueWaiter {
  resolve: () => void;
  reject: (error: Error) => void;
}

// Triển khai CvPdfServerRenderer dùng pool Chromium headless cô lập mạng, bật chromiumSandbox mặc định và giới hạn tài nguyên theo user.
export class ChromiumCvPdfRenderer implements CvPdfServerRenderer {
  private readonly maxConcurrent: number;
  private readonly maxQueueSize: number;
  private readonly maxOutstandingPerUser: number;
  private readonly deadlineMs: number;
  private readonly maxPages: number;
  private readonly allowUnsandboxedChromium: boolean;
  private readonly explicitExecutablePath?: string;
  private readonly launchBrowserFn: (config: ChromiumLaunchConfig) => Promise<Browser>;
  private readonly buildHtmlFn: typeof buildCvPdfHtmlDocument;

  private activeCount = 0;
  private readonly waitQueue: QueueWaiter[] = [];
  private readonly outstandingByUser = new Map<string, number>();
  private activeBrowser: Browser | null = null;
  private browserLaunchPromise: Promise<Browser> | null = null;
  private disposed = false;

  constructor(dependencies: ChromiumRendererDependencies = {}) {
    this.maxConcurrent = dependencies.maxConcurrent ?? DEFAULT_PDF_MAX_CONCURRENT;
    this.maxQueueSize = dependencies.maxQueueSize ?? DEFAULT_PDF_MAX_QUEUE_SIZE;
    this.maxOutstandingPerUser =
      dependencies.maxOutstandingPerUser ?? DEFAULT_PDF_MAX_OUTSTANDING_PER_USER;
    this.deadlineMs = dependencies.deadlineMs ?? DEFAULT_PDF_RENDER_DEADLINE_MS;
    this.maxPages = dependencies.maxPages ?? MAX_CV_PDF_PAGES;
    this.allowUnsandboxedChromium =
      dependencies.allowUnsandboxedChromium ??
      process.env.HIREUS_PDF_ALLOW_UNSANDBOXED_CHROMIUM === "true";
    this.explicitExecutablePath = dependencies.executablePath;
    this.launchBrowserFn =
      dependencies.launchBrowser ??
      ((config) =>
        chromium.launch({
          ...(config.executablePath ? { executablePath: config.executablePath } : {}),
          headless: config.headless,
          chromiumSandbox: config.chromiumSandbox,
          ...(config.args.length > 0 ? { args: config.args } : {}),
        }));
    this.buildHtmlFn = dependencies.buildHtml ?? buildCvPdfHtmlDocument;
  }

  // Cho biết trạng thái tải hiện tại phục vụ kiểm thử và giám sát nội bộ.
  getPoolStats(): {
    activeCount: number;
    queuedCount: number;
    trackedUserCount: number;
    hasConnectedBrowser: boolean;
  } {
    return {
      activeCount: this.activeCount,
      queuedCount: this.waitQueue.length,
      trackedUserCount: this.outstandingByUser.size,
      hasConnectedBrowser: Boolean(this.activeBrowser?.isConnected()),
    };
  }

  // Khóa hạn mức tối đa 2 request đồng thời (đang chạy + xếp hàng) cho mỗi tài khoản, tránh 1 user chiếm trọn hàng đợi.
  private acquireUserQuota(ownerId?: string | null): string | null {
    if (!ownerId) {
      return null;
    }
    const current = this.outstandingByUser.get(ownerId) ?? 0;
    if (current >= this.maxOutstandingPerUser) {
      throw new CvPdfError(
        "PDF_RENDER_BUSY",
        429,
        "Bạn đang có nhiều yêu cầu xuất PDF cùng lúc. Vui lòng đợi hoàn tất rồi thử lại.",
      );
    }
    this.outstandingByUser.set(ownerId, current + 1);
    return ownerId;
  }

  // Giải phóng đếm hạn mức theo user và xóa khóa khi về 0 để Map không tăng vô hạn.
  private releaseUserQuota(ownerId: string | null): void {
    if (!ownerId) {
      return;
    }
    const current = this.outstandingByUser.get(ownerId) ?? 0;
    if (current <= 1) {
      this.outstandingByUser.delete(ownerId);
    } else {
      this.outstandingByUser.set(ownerId, current - 1);
    }
  }

  // Xin cấp quyền vào hàng thực thi; từ chối ngay HTTP 429 nếu hàng đợi đã đầy.
  private async acquireSlot(deadlineAt: number, signal?: AbortSignal): Promise<void> {
    if (this.disposed) {
      throw new CvPdfError("PDF_RENDERER_UNAVAILABLE", 503, "Dịch vụ tạo PDF đang dừng.");
    }
    if (signal?.aborted) {
      throw new CvPdfError("PDF_RENDER_TIMEOUT", 504, "Yêu cầu xuất PDF đã bị hủy.");
    }
    if (this.activeCount < this.maxConcurrent) {
      this.activeCount += 1;
      return;
    }
    if (this.waitQueue.length >= this.maxQueueSize) {
      throw new CvPdfError(
        "PDF_RENDER_BUSY",
        429,
        "Hệ thống tạo PDF đang bận. Vui lòng thử lại sau ít giây.",
      );
    }

    const remainingMs = deadlineAt - Date.now();
    if (remainingMs <= 0) {
      throw new CvPdfError("PDF_RENDER_TIMEOUT", 504, "Quá thời gian chờ tạo PDF.");
    }

    await new Promise<void>((resolve, reject) => {
      const waiter: QueueWaiter = { resolve, reject };
      const timer = setTimeout(() => {
        waiter.reject(
          new CvPdfError("PDF_RENDER_TIMEOUT", 504, "Quá thời gian chờ hàng đợi tạo PDF."),
        );
      }, remainingMs);

      const abortHandler = () => {
        waiter.reject(
          new CvPdfError("PDF_RENDER_TIMEOUT", 504, "Yêu cầu xuất PDF đã bị hủy."),
        );
      };

      const cleanup = () => {
        clearTimeout(timer);
        if (signal) {
          signal.removeEventListener("abort", abortHandler);
        }
        const idx = this.waitQueue.indexOf(waiter);
        if (idx >= 0) {
          this.waitQueue.splice(idx, 1);
        }
      };

      waiter.resolve = () => {
        cleanup();
        resolve();
      };
      waiter.reject = (error: Error) => {
        cleanup();
        reject(error);
      };

      if (signal) {
        signal.addEventListener("abort", abortHandler, { once: true });
      }

      this.waitQueue.push(waiter);
    });
    // Slot được chuyển giao trực tiếp từ releaseSlot() (activeCount không giảm rồi tăng lại) để tránh microtask race.
  }

  // Chuyển giao trực tiếp slot cho waiter kế tiếp nếu còn hàng đợi; chỉ giảm activeCount khi hàng đợi trống.
  private releaseSlot(): void {
    const nextWaiter = this.waitQueue.shift();
    if (nextWaiter) {
      nextWaiter.resolve();
      return;
    }
    this.activeCount = Math.max(0, this.activeCount - 1);
  }

  // Khởi tạo Chromium single-flight với chromiumSandbox tường minh; không tự fallback sang unsandboxed và tự đóng nếu dispose() chạy trong lúc chờ launch.
  private async getOrLaunchBrowser(): Promise<Browser> {
    if (this.disposed) {
      throw new CvPdfError("PDF_RENDERER_UNAVAILABLE", 503, "Dịch vụ tạo PDF đã đóng.");
    }
    if (this.activeBrowser && this.activeBrowser.isConnected()) {
      return this.activeBrowser;
    }
    if (this.browserLaunchPromise) {
      return this.browserLaunchPromise;
    }

    let launchPromise: Promise<Browser> | null = null;
    launchPromise = (async () => {
      const executablePath = resolveChromiumExecutablePath(this.explicitExecutablePath);
      const chromiumSandbox = !this.allowUnsandboxedChromium;

      let browser: Browser;
      try {
        browser = await this.launchBrowserFn({
          ...(executablePath ? { executablePath } : {}),
          headless: true,
          chromiumSandbox,
          args: [],
        });
      } catch {
        throw new CvPdfError(
          "PDF_RENDERER_UNAVAILABLE",
          503,
          "Không thể khởi động trình kết xuất PDF trên máy chủ.",
        );
      }

      if (this.disposed) {
        await browser.close().catch(() => undefined);
        throw new CvPdfError("PDF_RENDERER_UNAVAILABLE", 503, "Dịch vụ tạo PDF đã đóng.");
      }

      browser.on("disconnected", () => {
        if (this.activeBrowser === browser) {
          this.activeBrowser = null;
        }
        if (this.browserLaunchPromise === launchPromise) {
          this.browserLaunchPromise = null;
        }
      });
      this.activeBrowser = browser;
      return browser;
    })().finally(() => {
      if (this.browserLaunchPromise === launchPromise) {
        this.browserLaunchPromise = null;
      }
    });

    this.browserLaunchPromise = launchPromise;
    return launchPromise;
  }

  // Hủy tham chiếu browser cũ trước khi thử phục hồi sau sự cố crash.
  private invalidateBrowser(brokenBrowser?: Browser | null): void {
    if (!brokenBrowser || this.activeBrowser === brokenBrowser) {
      this.activeBrowser = null;
    }
    this.browserLaunchPromise = null;
  }

  // Kết xuất PDF trong BrowserContext cô lập tuyệt đối; đóng sạch page/context dù timeout xảy ra lúc newContext/newPage chưa xong.
  private async renderAttemptInIsolatedContext(
    html: string,
    ssrMs: number,
    queueWaitMs: number,
    deadlineAt: number,
    fileName: string,
    recoveredFromCrash: boolean,
    signal?: AbortSignal,
  ): Promise<CvPdfRenderResult> {
    const browser = await runWithinDeadline(
      () => this.getOrLaunchBrowser(),
      deadlineAt,
      signal,
      async () => undefined,
    );

    let context: BrowserContext | null = null;
    let page: Page | null = null;
    let cancelled = false;
    let externalRequestsBlocked = 0;

    const closeContextResources = async () => {
      cancelled = true;
      const targetPage = page;
      const targetContext = context;
      page = null;
      context = null;
      await targetPage?.close().catch(() => undefined);
      await targetContext?.close().catch(() => undefined);
    };

    try {
      const attemptStart = performance.now();
      return await runWithinDeadline(
        async () => {
          const createdContext = await browser.newContext({
            javaScriptEnabled: false,
            offline: true,
            serviceWorkers: "block",
            acceptDownloads: false,
          });
          if (cancelled) {
            await createdContext.close().catch(() => undefined);
            throw new CvPdfError("PDF_RENDER_TIMEOUT", 504, "Tác vụ kết xuất PDF đã bị hủy.");
          }
          context = createdContext;

          // Chặn tuyệt đối mọi kết nối mạng ngoài data: và about:blank ở mức context.
          await createdContext.route("**/*", (route) => {
            const url = route.request().url();
            if (url.startsWith("data:") || url === "about:blank") {
              return route.continue();
            }
            externalRequestsBlocked += 1;
            return route.abort("blockedbyclient");
          });
          if (cancelled) {
            await closeContextResources();
            throw new CvPdfError("PDF_RENDER_TIMEOUT", 504, "Tác vụ kết xuất PDF đã bị hủy.");
          }

          const createdPage = await createdContext.newPage();
          if (cancelled) {
            await createdPage.close().catch(() => undefined);
            await closeContextResources();
            throw new CvPdfError("PDF_RENDER_TIMEOUT", 504, "Tác vụ kết xuất PDF đã bị hủy.");
          }
          page = createdPage;

          // Đăng ký sau khi đã có primaryPage để tự đóng các tab phát sinh bất thường.
          createdContext.on("page", (extraPage) => {
            if (extraPage !== createdPage || cancelled) {
              void extraPage.close().catch(() => undefined);
            }
          });

          const loadTimeoutMs = Math.max(500, deadlineAt - Date.now());
          await createdPage.setContent(html, { waitUntil: "load", timeout: loadTimeoutMs });
          if (cancelled) {
            throw new CvPdfError("PDF_RENDER_TIMEOUT", 504, "Tác vụ kết xuất PDF đã bị hủy.");
          }

          await createdPage.emulateMedia({ media: "print" });
          if (cancelled) {
            throw new CvPdfError("PDF_RENDER_TIMEOUT", 504, "Tác vụ kết xuất PDF đã bị hủy.");
          }

          // Đảm bảo font nhúng đã giải mã xong hoàn toàn trước khi gọi PrintToPDF.
          await createdPage
            .evaluate(async () => {
              await document.fonts.ready;
            })
            .catch(() => undefined);
          if (cancelled) {
            throw new CvPdfError("PDF_RENDER_TIMEOUT", 504, "Tác vụ kết xuất PDF đã bị hủy.");
          }

          const engineStart = performance.now();
          const pdfBuffer = await createdPage.pdf({
            preferCSSPageSize: true,
            printBackground: true,
            tagged: true,
            outline: false,
          });
          if (cancelled) {
            throw new CvPdfError("PDF_RENDER_TIMEOUT", 504, "Tác vụ kết xuất PDF đã bị hủy.");
          }

          const pdfEngineMs = Math.round(performance.now() - engineStart);
          const pageCount = countPdfPages(pdfBuffer);

          if (pageCount < 1) {
            throw new CvPdfError(
              "PDF_RENDERER_UNAVAILABLE",
              503,
              "Không thể tạo trang A4 từ nội dung CV.",
            );
          }

          if (pageCount > this.maxPages) {
            throw new CvPdfError(
              "TOO_MANY_PAGES",
              422,
              `CV vượt quá giới hạn tối đa ${this.maxPages} trang khi xuất PDF.`,
            );
          }

          return {
            pdfBuffer,
            fileName,
            pageCount,
            telemetry: {
              totalMs: Math.round(queueWaitMs + ssrMs + (performance.now() - attemptStart)),
              queueWaitMs,
              ssrMs,
              pdfEngineMs,
              pageCount,
              pdfBytes: pdfBuffer.length,
              externalRequestsBlocked,
              recoveredFromCrash,
              sandboxRequested: !this.allowUnsandboxedChromium,
              sandboxVerificationStatus: this.allowUnsandboxedChromium
                ? "disabled-by-opt-in"
                : "requested-only",
            },
          };
        },
        deadlineAt,
        signal,
        closeContextResources,
      );
    } catch (error) {
      if (error instanceof CvPdfError) {
        throw error;
      }
      if (!browser.isConnected()) {
        this.invalidateBrowser(browser);
        throw new ChromiumDisconnectedError(
          error instanceof Error ? error.message : "Trình duyệt kết xuất bị ngắt kết nối.",
        );
      }
      // Browser vẫn đang connected phục vụ các request đồng thời khác: tuyệt đối không invalidateBrowser.
      throw new CvPdfError(
        "PDF_RENDERER_UNAVAILABLE",
        503,
        "Trình kết xuất PDF gặp sự cố khi tạo tài liệu.",
      );
    } finally {
      await closeContextResources();
    }
  }

  // Điểm vào chính: khóa hạn mức theo user, cấp slot, timeout 15s và chỉ phục hồi pool khi browser thật sự ngắt kết nối.
  async render(request: CvPdfRenderRequest): Promise<CvPdfRenderResult> {
    const startTime = performance.now();
    const deadlineAt = Date.now() + this.deadlineMs;
    const fileName = sanitizePdfContentDispositionFileName(
      request.document.personalInfo.fullName,
    );

    const trackedOwnerId = this.acquireUserQuota(request.ownerId);

    try {
      await this.acquireSlot(deadlineAt, request.signal);
      const queueWaitMs = Math.round(performance.now() - startTime);

      try {
        const { html, ssrMs } = await runWithinDeadline(
          () => this.buildHtmlFn(request.templateId, request.document),
          deadlineAt,
          request.signal,
          async () => undefined,
        );

        try {
          return await this.renderAttemptInIsolatedContext(
            html,
            ssrMs,
            queueWaitMs,
            deadlineAt,
            fileName,
            false,
            request.signal,
          );
        } catch (firstError) {
          if (firstError instanceof CvPdfError) {
            throw firstError;
          }
          if (!(firstError instanceof ChromiumDisconnectedError)) {
            throw new CvPdfError(
              "PDF_RENDERER_UNAVAILABLE",
              503,
              "Trình kết xuất PDF gặp sự cố tạm thời.",
            );
          }

          // Chỉ dọn và khởi tạo lại 1 lần khi Chromium thực sự bị ngắt kết nối.
          this.invalidateBrowser();
          if (Date.now() >= deadlineAt || request.signal?.aborted) {
            throw new CvPdfError(
              "PDF_RENDER_TIMEOUT",
              504,
              "Quá thời gian xử lý kết xuất PDF cho phép.",
            );
          }
          try {
            return await this.renderAttemptInIsolatedContext(
              html,
              ssrMs,
              queueWaitMs,
              deadlineAt,
              fileName,
              true,
              request.signal,
            );
          } catch (retryError) {
            if (retryError instanceof CvPdfError) {
              throw retryError;
            }
            throw new CvPdfError(
              "PDF_RENDERER_UNAVAILABLE",
              503,
              "Trình kết xuất PDF gặp sự cố tạm thời.",
            );
          }
        }
      } finally {
        this.releaseSlot();
      }
    } finally {
      this.releaseUserQuota(trackedOwnerId);
    }
  }

  // Đóng toàn bộ browser pool và hủy hàng đợi khi server tắt.
  async dispose(): Promise<void> {
    this.disposed = true;
    while (this.waitQueue.length > 0) {
      const waiter = this.waitQueue.shift();
      waiter?.reject(
        new CvPdfError("PDF_RENDERER_UNAVAILABLE", 503, "Dịch vụ tạo PDF đang đóng."),
      );
    }
    const browser = this.activeBrowser;
    this.activeBrowser = null;
    this.browserLaunchPromise = null;
    if (browser) {
      await browser.close().catch(() => undefined);
    }
  }
}

const globalRendererState = globalThis as typeof globalThis & {
  __hireusSharedCvPdfRenderer?: ChromiumCvPdfRenderer;
  __hireusPdfShutdownRegistered?: boolean;
};

// Dùng chung một pool Chromium theo tiến trình Node Next.js và tự dọn khi tiến trình kết thúc.
export function getSharedCvPdfRenderer(): ChromiumCvPdfRenderer {
  if (!globalRendererState.__hireusSharedCvPdfRenderer) {
    globalRendererState.__hireusSharedCvPdfRenderer = new ChromiumCvPdfRenderer();
  }
  if (!globalRendererState.__hireusPdfShutdownRegistered && typeof process !== "undefined") {
    globalRendererState.__hireusPdfShutdownRegistered = true;
    const shutdown = () => {
      void globalRendererState.__hireusSharedCvPdfRenderer?.dispose();
    };
    process.once("SIGTERM", shutdown);
    process.once("SIGINT", shutdown);
  }
  return globalRendererState.__hireusSharedCvPdfRenderer;
}
