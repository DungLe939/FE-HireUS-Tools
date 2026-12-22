/**
 * Kịch bản nghiệm thu trình duyệt thật hợp nhất cho HireUS Frontend (Stage 9.5).
 * Chạy trên Microsoft Edge thật + Playwright Core + Frontend localhost:3000 + Backend localhost:3001 + Supabase thật.
 *
 * Bảo vệ mặc định: KHÔNG chạy nếu thiếu biến môi trường HIREUS_REAL_ACCEPTANCE=true.
 * Các cờ tùy chọn:
 * - HIREUS_ALLOW_LIVE_DEEPSEEK=true: cho phép gọi DeepSeek thật ở Mục 6 (TC-CV-02).
 * - HIREUS_MIGRATION_004B_APPLIED=true: bật kiểm thử 2 tab gây HTTP 409 CV_REVISION_CONFLICT (ngược lại ghi BLOCKED).
 * - HIREUS_ONLY_SECTIONS=all|core,isolation,conflict,ach,github: chọn lọc các nhóm kịch bản cần chạy độc lập.
 * - HIREUS_OUTPUT_DIR=<path>: ghi results.json, execution.log và screenshots vào thư mục riêng, không ghi đè evidence cũ.
 */

import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { pathToFileURL } from "node:url";

const ALLOW_REAL_ACCEPTANCE = process.env.HIREUS_REAL_ACCEPTANCE === "true";
const ALLOW_LIVE_DEEPSEEK = process.env.HIREUS_ALLOW_LIVE_DEEPSEEK === "true";
const MIGRATION_004B_APPLIED = process.env.HIREUS_MIGRATION_004B_APPLIED === "true";
const ONLY_SECTIONS = (process.env.HIREUS_ONLY_SECTIONS ?? "all").trim().toLowerCase();
const RUN_ALL_SECTIONS = ONLY_SECTIONS === "all";
const REQUESTED_SECTIONS = new Set(
  ONLY_SECTIONS.split(",")
    .map((item) => item.trim())
    .filter(Boolean),
);
const RUN_CORE_SECTION = RUN_ALL_SECTIONS || REQUESTED_SECTIONS.has("core");
const RUN_ISOLATION_SECTION = RUN_ALL_SECTIONS || REQUESTED_SECTIONS.has("isolation");
const RUN_CONFLICT_SECTION = RUN_ALL_SECTIONS || REQUESTED_SECTIONS.has("conflict");
const RUN_ACH_SECTION = RUN_ALL_SECTIONS || REQUESTED_SECTIONS.has("ach");
const RUN_GITHUB_SECTION = RUN_ALL_SECTIONS || REQUESTED_SECTIONS.has("github");

const APP_BASE_URL = (process.env.HIREUS_APP_URL ?? "http://localhost:3000").replace(/\/+$/, "");
const API_BASE_URL = (process.env.HIREUS_API_URL ?? "http://localhost:3001").replace(/\/+$/, "");
const EDGE_PATH =
  process.env.EDGE_EXECUTABLE_PATH ??
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const PLAYWRIGHT_CORE_PATH =
  process.env.PLAYWRIGHT_CORE_PATH ??
  "D:/Backend/output/pa4-run/tooling/node_modules/playwright-core/index.mjs";

const DEFAULT_OUTPUT_DIR = path.resolve("D:/Frontend/output/stage-9-5-real-acceptance");
const OUTPUT_DIR = process.env.HIREUS_OUTPUT_DIR?.trim()
  ? path.resolve(process.env.HIREUS_OUTPUT_DIR.trim())
  : DEFAULT_OUTPUT_DIR;
const USING_CUSTOM_OUTPUT_DIR = OUTPUT_DIR !== DEFAULT_OUTPUT_DIR;
const SCREENSHOT_DIR = path.join(OUTPUT_DIR, "screenshots");
const RESULTS_PATH = path.join(
  OUTPUT_DIR,
  USING_CUSTOM_OUTPUT_DIR || RUN_ALL_SECTIONS ? "results.json" : "results-ach-github.json",
);
const LOG_PATH = path.join(
  OUTPUT_DIR,
  USING_CUSTOM_OUTPUT_DIR || RUN_ALL_SECTIONS ? "execution.log" : "execution-ach-github.log",
);

const COOKIE_PREFIX = "sb-vnweiekdhponsnfwgurk-auth-token";
const UUID_V4_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// Đọc cấu hình Supabase công khai từ .env.local mà không in hoặc lưu key vào báo cáo.
function loadPublicSupabaseConfig() {
  const envText = readFileSync("D:/Frontend/.env.local", "utf8");
  const config = {};
  for (const line of envText.split(/\r?\n/)) {
    const match = line.match(/^([A-Z0-9_]+)=(.+)$/);
    if (match) {
      config[match[1]] = match[2].trim();
    }
  }
  return {
    supabaseUrl: config.NEXT_PUBLIC_SUPABASE_URL,
    publishableKey: config.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  };
}

// Đọc email tài khoản test từ terminal tương tác theo chuẩn readline/promises của Backend.
async function promptText(label) {
  if (!process.stdin.isTTY) {
    throw new Error("Cần terminal tương tác (TTY) để nhập tài khoản kiểm thử.");
  }
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await terminal.question(label)).trim();
  } finally {
    terminal.close();
  }
}

// Đọc mật khẩu dạng che ký tự (*), khôi phục rawMode và tạm dừng stdin để Node thoát sạch.
async function promptHidden(label) {
  const stdin = process.stdin;
  const stdout = process.stdout;
  if (!stdin.isTTY || !stdout.isTTY || typeof stdin.setRawMode !== "function") {
    throw new Error("Cần terminal tương tác (TTY) để nhập mật khẩu dạng che ký tự.");
  }
  return new Promise((resolve, reject) => {
    const previousRawMode = stdin.isRaw;
    let value = "";
    stdout.write(label);
    stdin.setRawMode(true);
    stdin.resume();

    const finish = (error) => {
      stdin.off("data", onData);
      stdin.setRawMode(Boolean(previousRawMode));
      stdin.pause();
      stdout.write("\n");
      if (error) {
        value = "";
        reject(error);
      } else {
        resolve(value);
      }
    };

    const onData = (chunk) => {
      for (const ch of chunk.toString("utf8")) {
        if (ch === "\r" || ch === "\n") {
          finish(value ? null : new Error("Mật khẩu không được để trống."));
          return;
        }
        if (ch === "\u0003") {
          finish(new Error("Người dùng đã hủy nhập thông tin đăng nhập."));
          return;
        }
        if (ch === "\u0008" || ch === "\u007f") {
          if (value) {
            value = Array.from(value).slice(0, -1).join("");
            stdout.write("\b \b");
          }
        } else if (ch >= " " && ch !== "\u007f") {
          value += ch;
          stdout.write("*");
        }
      }
    };
    stdin.on("data", onData);
  });
}

// Khẳng định điều kiện nghiệm thu; ném lỗi rõ bước nếu vi phạm.
function assertCondition(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

// Ghi log sự kiện ngay sau từng bước, bảo đảm không bao giờ ghi token hoặc password.
function createRunRecorder() {
  mkdirSync(SCREENSHOT_DIR, { recursive: true });
  const results = {
    startedAt: new Date().toISOString(),
    finishedAt: null,
    exitCode: null,
    requestedSections: RUN_ALL_SECTIONS ? ["all"] : Array.from(REQUESTED_SECTIONS),
    environment: {
      appUrl: APP_BASE_URL,
      apiUrl: API_BASE_URL,
      supabaseProject: "vnweiekdhponsnfwgurk",
      allowLiveDeepSeek: ALLOW_LIVE_DEEPSEEK,
      migration004bApplied: MIGRATION_004B_APPLIED,
      outputDir: path.relative("D:/Frontend", OUTPUT_DIR).replace(/\\/g, "/"),
    },
    ...(USING_CUSTOM_OUTPUT_DIR
      ? {
          supersedes: {
            previousResultsFile: "output/stage-9-5-real-acceptance/results.json",
            previousCases: ["ISOLATION-CV-01 (FAIL trước sửa AuthTokenCoordinator)", "CV-CONFLICT-409 (BLOCKED chờ 004b)"],
          },
        }
      : {}),
    cases: [],
    screenshots: [],
    cleanup: {
      deletedCvIds: [],
      verifiedDeletedCvs: [],
      deletedAchievementIds: [],
      profileRestored: false,
      residualErrors: [],
    },
  };

  writeFileSync(
    LOG_PATH,
    `=== HireUS Stage 9.5 Real Acceptance (${results.startedAt}) ===\n`,
    "utf8",
  );
  writeFileSync(RESULTS_PATH, JSON.stringify(results, null, 2), "utf8");

  // Ghi ngay kết quả từng kịch bản ra cả console, execution.log và results.json.
  function recordCase(id, title, status, details, screenshots = [], evidence = null) {
    const entry = {
      id,
      title,
      status,
      recordedAt: new Date().toISOString(),
      details,
      screenshots,
      ...(evidence ? { evidence } : {}),
    };
    results.cases.push(entry);
    for (const shot of screenshots) {
      if (!results.screenshots.includes(shot)) {
        results.screenshots.push(shot);
      }
    }
    const line = `[${status}] ${id} - ${title}: ${details}`;
    console.log(line);
    appendFileSync(LOG_PATH, `${entry.recordedAt} ${line}\n`, "utf8");
    writeFileSync(RESULTS_PATH, JSON.stringify(results, null, 2), "utf8");
  }

  // Ghi nhận hoàn tất và lưu thời điểm kết thúc.
  function finalize(exitCode = 0) {
    results.finishedAt = new Date().toISOString();
    results.exitCode = exitCode;
    writeFileSync(RESULTS_PATH, JSON.stringify(results, null, 2), "utf8");
  }

  // Ghi lại mọi phản hồi >= 400 hoặc request lỗi tới Backend/Supabase vào log để chẩn đoán tức thời (không ghi token/body).
  function attachApiDiagnostics(page, scopeLabel) {
    page.on("response", (response) => {
      const url = response.url();
      if (
        (url.startsWith(API_BASE_URL) || url.includes("supabase.co")) &&
        response.status() >= 400
      ) {
        let pathname = url;
        try {
          pathname = new URL(url).pathname;
        } catch {
          // Giữ nguyên URL nếu không parse được.
        }
        appendFileSync(
          LOG_PATH,
          `${new Date().toISOString()} [HTTP-${response.status()}] (${scopeLabel}) ${response.request().method()} ${pathname}\n`,
          "utf8",
        );
      }
    });
    page.on("requestfailed", (request) => {
      const url = request.url();
      if (url.startsWith(API_BASE_URL) || url.includes("supabase.co")) {
        let pathname = url;
        try {
          pathname = new URL(url).pathname;
        } catch {
          // Giữ nguyên URL nếu không parse được.
        }
        appendFileSync(
          LOG_PATH,
          `${new Date().toISOString()} [NET-FAIL] (${scopeLabel}) ${request.method()} ${pathname}: ${request.failure()?.errorText ?? "unknown"}\n`,
          "utf8",
        );
      }
    });
    page.on("pageerror", (err) => {
      appendFileSync(
        LOG_PATH,
        `${new Date().toISOString()} [PAGE-ERR] (${scopeLabel}) ${err.message}\n`,
        "utf8",
      );
    });
  }

  return { results, recordCase, attachApiDiagnostics, finalize };
}

// Chụp ảnh màn hình Edge sạch vào thư mục evidence của Stage 9.5.
async function captureScreenshot(page, fileName) {
  const fullPath = path.join(SCREENSHOT_DIR, fileName);
  await page.screenshot({ path: fullPath, fullPage: false });
  return path.relative("D:/Frontend", fullPath).replace(/\\/g, "/");
}

// Đăng nhập lấy access token Supabase Auth phục vụ kiểm chứng API, seed Profile và dọn dẹp try/finally.
async function signInSupabasePasswordGrant(supabaseUrl, publishableKey, email, password) {
  const response = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: {
      apikey: publishableKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ email, password }),
  });
  assertCondition(response.ok, `Supabase password grant thất bại (${response.status}).`);
  const payload = await response.json();
  assertCondition(typeof payload?.access_token === "string" && payload.access_token.length > 20, "Access token rỗng.");
  return payload.access_token;
}

// Đăng nhập thật qua UI /login và chờ điều hướng hoàn tất tới /cv-builder.
async function signInViaUi(page, email, password, nextPath = "/cv-builder") {
  await page.goto(`${APP_BASE_URL}/login?next=${encodeURIComponent(nextPath)}`, {
    waitUntil: "domcontentloaded",
  });
  await page.locator('input[type="email"]').waitFor({ state: "visible", timeout: 15_000 });
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(password);
  await page.locator('button[type="submit"]').click();
  try {
    await page.waitForURL(/\/cv-builder/, { timeout: 25_000 });
  } catch (error) {
    const alertText = await page
      .locator('[role="alert"]')
      .first()
      .innerText()
      .catch(() => "");
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Đăng nhập UI chưa chuyển tới /cv-builder (URL hiện tại: ${page.url()}${alertText ? `; alert="${alertText.trim()}"` : ""}): ${message}`,
    );
  }
}

// Đọc session Supabase hiện hành từ cookie trình duyệt (hỗ trợ cả dạng 1 cookie hoặc phân mảnh .0, .1...).
async function readSupabaseCookieSession(context) {
  const cookies = await context.cookies(APP_BASE_URL);
  const matching = cookies
    .filter((cookie) => cookie.name === COOKIE_PREFIX || cookie.name.startsWith(`${COOKIE_PREFIX}.`))
    .sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));

  if (matching.length === 0) {
    return null;
  }

  const rawJoined = matching.map((item) => item.value).join("");
  const encoded = rawJoined.startsWith("base64-") ? rawJoined.slice("base64-".length) : rawJoined;
  const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
  return { cookies: matching, session: parsed };
}

// Ghi đè expires_at về quá khứ trong cookie phiên để buộc Supabase Auth Client/SSR refresh bằng refresh_token thật.
async function forceExpireSupabaseAccessCookie(context) {
  const cookieState = await readSupabaseCookieSession(context);
  assertCondition(cookieState?.session?.refresh_token, "Không tìm thấy refresh_token trong cookie phiên.");

  const modifiedSession = {
    ...cookieState.session,
    expires_at: Math.floor(Date.now() / 1000) - 120,
    expires_in: 0,
  };
  const encoded = `base64-${Buffer.from(JSON.stringify(modifiedSession), "utf8").toString("base64url")}`;
  const chunkSize = 3180;
  const chunks = [];
  for (let offset = 0; offset < encoded.length; offset += chunkSize) {
    chunks.push(encoded.slice(offset, offset + chunkSize));
  }

  const baseTemplate = cookieState.cookies[0];
  const remainingCookies = (await context.cookies(APP_BASE_URL)).filter(
    (cookie) => cookie.name !== COOKIE_PREFIX && !cookie.name.startsWith(`${COOKIE_PREFIX}.`),
  );
  await context.clearCookies();
  if (remainingCookies.length > 0) {
    await context.addCookies(remainingCookies);
  }

  const nextAuthCookies =
    chunks.length === 1
      ? [{ ...baseTemplate, name: COOKIE_PREFIX, value: chunks[0] }]
      : chunks.map((value, index) => ({ ...baseTemplate, name: `${COOKIE_PREFIX}.${index}`, value }));

  await context.addCookies(nextAuthCookies);
  return cookieState.session.access_token;
}

// Chờ HTTP response khớp đường dẫn/method và kiểm tra status kèm thông báo chi tiết nếu lỗi.
async function waitForApiStatus(page, stepLabel, urlMatcher, method, expectedStatus, actionFn, timeout = 30_000) {
  const responsePromise = page.waitForResponse(
    (res) => urlMatcher(res.url()) && res.request().method() === method,
    { timeout },
  );
  // Gắn catch rỗng sớm để không phát sinh UnhandledPromiseRejection khi actionFn thất bại và finally đóng browser.
  responsePromise.catch(() => null);
  try {
    await actionFn();
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    throw new Error(`[${stepLabel}] Lỗi trong hành động: ${msg}`);
  }
  let response;
  try {
    response = await responsePromise;
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    throw new Error(`[${stepLabel}] Chờ ${method} quá thời gian (${timeout}ms): ${msg}`);
  }
  if (response.status() !== expectedStatus) {
    let bodySnippet = "";
    try {
      bodySnippet = (await response.text()).slice(0, 200);
    } catch {
      bodySnippet = "";
    }
    throw new Error(
      `[${stepLabel}] ${method} ${response.url()} trả HTTP ${response.status()} thay vì ${expectedStatus}: ${bodySnippet}`,
    );
  }
  return response;
}

// Thực hiện 1 kịch bản có kiểm soát, luôn ghi nhận kết quả ngay sau khi hoàn tất hoặc lỗi.
async function runStep(recorder, id, title, fn) {
  try {
    const result = await fn();
    recorder.recordCase(
      id,
      title,
      result.status ?? "REAL VERIFIED",
      result.details,
      result.screenshots ?? [],
      result.evidence ?? null,
    );
    return result;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    recorder.recordCase(id, title, "FAIL", message, []);
    throw error;
  }
}

async function main() {
  if (!ALLOW_REAL_ACCEPTANCE) {
    console.log(
      [
        "[STAGE-9.5-REAL] CHƯA CHẠY (an toàn mặc định).",
        "Lệnh chạy qua terminal tương tác:",
        "  $env:HIREUS_REAL_ACCEPTANCE='true'; $env:HIREUS_ALLOW_LIVE_DEEPSEEK='true'; node scripts/verify-stage-9-5-real-acceptance.mjs",
      ].join("\n"),
    );
    return;
  }

  const { supabaseUrl, publishableKey } = loadPublicSupabaseConfig();
  assertCondition(supabaseUrl && publishableKey, "Thiếu cấu hình NEXT_PUBLIC_SUPABASE_* trong .env.local.");

  const recorder = createRunRecorder();

  // Xác minh cả Frontend và Backend đều đang lắng nghe trước khi yêu cầu người dùng nhập tài khoản.
  try {
    const feProbe = await fetch(`${APP_BASE_URL}/login`);
    assertCondition(feProbe.ok, `Frontend ${APP_BASE_URL}/login trả HTTP ${feProbe.status}`);
    const beProbe = await fetch(`${API_BASE_URL}/api/v1/cv-templates`);
    assertCondition(beProbe.status === 401, `Backend ${API_BASE_URL}/api/v1/cv-templates trả HTTP ${beProbe.status} thay vì 401`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    recorder.recordCase("PREFLIGHT-SERVERS", "Kiểm tra Frontend và Backend đang chạy", "FAIL", message);
    recorder.finalize();
    throw new Error(`Chưa kết nối được server local (${message}).`);
  }

  // Nhập và xác thực ngay từng tài khoản qua Supabase Auth (cho phép nhập lại nếu gõ nhầm hoặc nhấn nhầm Enter).
  async function promptValidatedAccount(label, disallowedEmail = "") {
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      let password = "";
      try {
        const email = await promptText(`Email ${label}: `);
        password = await promptHidden(`Mật khẩu ${label}: `);
        if (!email || !password) {
          console.log(`Thiếu email hoặc mật khẩu cho ${label}. Hãy thử lại (${attempt}/3).`);
          continue;
        }
        if (disallowedEmail && email.toLowerCase() === disallowedEmail.toLowerCase()) {
          console.log(`Tài khoản A và B phải khác nhau. Hãy thử lại (${attempt}/3).`);
          password = "";
          continue;
        }
        const apiToken = await signInSupabasePasswordGrant(supabaseUrl, publishableKey, email, password);
        return { email, password, apiToken };
      } catch (error) {
        password = "";
        const msg = error instanceof Error ? error.message : String(error);
        if (msg.includes("hủy")) {
          throw error;
        }
        console.log(`Xác thực ${label} chưa thành công (${msg}). Lần thử ${attempt}/3.`);
      }
    }
    throw new Error(`Không xác thực được ${label} sau 3 lần thử.`);
  }

  let accountA;
  let accountB;
  try {
    accountA = await promptValidatedAccount("tài khoản test A");
    accountB = await promptValidatedAccount("tài khoản test B", accountA.email);
  } catch (error) {
    recorder.recordCase("PREFLIGHT-AUTH", "Xác thực tài khoản test A/B", "FAIL", error instanceof Error ? error.message : String(error));
    recorder.finalize();
    throw error;
  }

  const emailA = accountA.email;
  let passwordA = accountA.password;
  const apiTokenA = accountA.apiToken;
  const emailB = accountB.email;
  let passwordB = accountB.password;
  const apiTokenB = accountB.apiToken;

  const { chromium } = await import(pathToFileURL(PLAYWRIGHT_CORE_PATH).href);

  const createdCvIds = new Set();
  const createdAchievementIds = new Set();
  let originalProfileA = null;
  let profileMutated = false;

  let browser;
  try {
    browser = await chromium.launch({
      executablePath: EDGE_PATH,
      headless: false,
    });
  } catch (error) {
    recorder.recordCase("PREFLIGHT-BROWSER", "Khởi chạy Microsoft Edge", "FAIL", error instanceof Error ? error.message : String(error));
    recorder.finalize();
    throw error;
  }

  let contextA = null;
  let contextA2 = null;
  let contextB = null;
  let contextGuest = null;

  try {
    const stamp = Date.now();
    contextA = await browser.newContext({ viewport: { width: 1512, height: 1035 } });
    const pageA = await contextA.newPage();
    recorder.attachApiDiagnostics(pageA, "pageA");
    pageA.on("dialog", (dialog) => dialog.accept());

    if (!RUN_CORE_SECTION) {
      // Chế độ chạy chọn lọc (ví dụ isolation,conflict,ach,github): đăng nhập sẵn pageA bằng tài khoản A.
      await waitForApiStatus(
        pageA,
        "PRE-LOGIN-A",
        (u) => u.endsWith("/api/v1/cvs"),
        "GET",
        200,
        () => signInViaUi(pageA, emailA, passwordA),
      );
      if (RUN_ACH_SECTION) {
        contextB = await browser.newContext({ viewport: { width: 1512, height: 1035 } });
        const pageBInit = await contextB.newPage();
        recorder.attachApiDiagnostics(pageBInit, "pageB");
        pageBInit.on("dialog", (dialog) => dialog.accept());
        await waitForApiStatus(
          pageBInit,
          "PRE-LOGIN-B",
          (u) => u.endsWith("/api/v1/cvs"),
          "GET",
          200,
          () => signInViaUi(pageBInit, emailB, passwordB),
        );
      }
    }

    if (RUN_CORE_SECTION) {
    // -------------------------------------------------------------------------
    // MỤC 3A: Protected routes & Unauthenticated gate
    // -------------------------------------------------------------------------
    await runStep(
      recorder,
      "AUTH-01",
      "Protected routes trên Dashboard, Achievement Library và Editor khi chưa đăng nhập",
      async () => {
        contextGuest = await browser.newContext({ viewport: { width: 1512, height: 1035 } });
        const guestPage = await contextGuest.newPage();

        await guestPage.goto(`${APP_BASE_URL}/cv-builder`, { waitUntil: "networkidle" });
        await guestPage.getByText("Đăng nhập để quản lý CV theo tài khoản").waitFor({ timeout: 15_000 });
        await guestPage.getByRole("button", { name: "Ngân hàng thành tựu" }).click();
        await guestPage.getByText("Đăng nhập để quản lý Achievement Library").waitFor({ timeout: 10_000 });

        await guestPage.goto(`${APP_BASE_URL}/cv-builder/new`, { waitUntil: "networkidle" });
        const saveDisabled = await guestPage.getByRole("button", { name: "Lưu CV" }).isDisabled();
        assertCondition(saveDisabled, "Nút Lưu CV vẫn bật dù người dùng chưa đăng nhập và chưa bật Development Storage.");

        await contextGuest.close();
        contextGuest = null;
        return {
          details: "Chưa đăng nhập bị khóa quản lý CV/Achievement trên Dashboard và vô hiệu hóa Lưu CV trên Editor.",
        };
      },
    );

    // -------------------------------------------------------------------------
    // MỤC 3B: Đăng nhập thật, Session refresh thật, Đăng xuất, Đăng nhập lại
    // -------------------------------------------------------------------------

    await runStep(
      recorder,
      "AUTH-02",
      "Đăng nhập thật, ép hết hạn token để kiểm tra Session Refresh thật và Đăng xuất/Đăng nhập lại",
      async () => {
        const listInitialPromise = pageA.waitForResponse(
          (res) => res.url().endsWith("/api/v1/cvs") && res.request().method() === "GET" && res.status() === 200,
        );
        await signInViaUi(pageA, emailA, passwordA);
        await listInitialPromise;
        await pageA.getByText(`Tài khoản: ${emailA}`).waitFor({ timeout: 10_000 });

        // Làm token trong cookie hết hạn để kích hoạt refresh token thật qua Supabase Auth.
        const tokenBefore = await forceExpireSupabaseAccessCookie(contextA);
        let observedBearerAfterRefresh = null;
        const captureApiAuthHeader = (request) => {
          if (request.url().endsWith("/api/v1/cvs") && request.method() === "GET") {
            const header = request.headers().authorization;
            if (typeof header === "string" && header.startsWith("Bearer ")) {
              observedBearerAfterRefresh = header.slice("Bearer ".length);
            }
          }
        };
        pageA.on("request", captureApiAuthHeader);
        const listAfterRefreshPromise = pageA.waitForResponse(
          (res) => res.url().endsWith("/api/v1/cvs") && res.request().method() === "GET" && res.status() === 200,
        );
        await pageA.reload({ waitUntil: "networkidle" });
        await listAfterRefreshPromise;
        pageA.off("request", captureApiAuthHeader);

        const cookieAfter = await readSupabaseCookieSession(contextA);
        const tokenAfter = observedBearerAfterRefresh ?? cookieAfter?.session?.access_token;
        assertCondition(
          typeof tokenAfter === "string" && tokenAfter !== tokenBefore,
          "Access token không được làm mới sau khi hết hạn.",
        );

        // Đăng xuất -> kiểm tra quay lại /login và mất cookie phiên -> đăng nhập lại thành công.
        await pageA.getByRole("button", { name: "Đăng xuất" }).click();
        await pageA.waitForURL(/\/login/, { timeout: 15_000 });
        await pageA.goto(`${APP_BASE_URL}/cv-builder`, { waitUntil: "networkidle" });
        await pageA.getByText("Đăng nhập để quản lý CV theo tài khoản").waitFor({ timeout: 15_000 });

        const listReloginPromise = pageA.waitForResponse(
          (res) => res.url().endsWith("/api/v1/cvs") && res.request().method() === "GET" && res.status() === 200,
        );
        await signInViaUi(pageA, emailA, passwordA);
        await listReloginPromise;

        return {
          details: "Đăng nhập, Session Refresh thật (token mới trả API 200), Đăng xuất và Đăng nhập lại đều thành công.",
        };
      },
    );

    // -------------------------------------------------------------------------
    // MỤC 3C: Profile Auto-fill thật (fullName, email, phone) & Không ghi đè
    // -------------------------------------------------------------------------
    const initialProfileRes = await fetch(`${API_BASE_URL}/api/v1/me/profile`, {
      headers: { Authorization: `Bearer ${apiTokenA}` },
    });
    assertCondition(initialProfileRes.status === 200, `Đọc Profile gốc thất bại (${initialProfileRes.status}).`);
    originalProfileA = await initialProfileRes.json();

    const seedProfileRes = await fetch(`${API_BASE_URL}/api/v1/me/profile`, {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${apiTokenA}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        fullName: "Nguyễn An QA Profile",
        phone: "0900 111 222",
      }),
    });
    assertCondition(seedProfileRes.status === 200, `Seed Profile test User A thất bại (${seedProfileRes.status}).`);
    profileMutated = true;

    let cvId = "";
    let cvPath = "";
    const cvFullName = `Nguyễn Minh An QA ${stamp}`;
    const cvEmail = "minh.an@example.test";
    const cvPhone = "0900000001";
    const initialSummary = "Ứng tuyển thực tập Frontend; đã xây dựng giao diện React cho đồ án học phần.";
    const editedSummary = "Ứng tuyển thực tập Frontend; thực hành thiết kế giao diện với React và TypeScript.";
    const p1InitialDesc = "Xây dựng giao diện đặt sân cho đồ án môn học.";
    const p2InitialDesc = "Xây dựng chức năng tìm kiếm sách.";

    await runStep(
      recorder,
      "PROFILE-01",
      "Profile Auto-fill thật cả 3 trường (fullName, email, phone) và chỉ điền ô còn trống",
      async () => {
        await waitForApiStatus(
          pageA,
          "PROFILE-01/get-profile",
          (u) => u.endsWith("/api/v1/me/profile"),
          "GET",
          200,
          () => pageA.goto(`${APP_BASE_URL}/cv-builder/new`, { waitUntil: "domcontentloaded" }),
        );

        await pageA.waitForFunction(
          () => {
            const fullName = document.querySelector("#cv-full-name")?.value ?? "";
            const phone = document.querySelector("#cv-phone")?.value ?? "";
            return fullName.includes("Nguyễn An QA Profile") && phone === "0900 111 222";
          },
          { timeout: 10_000 },
        );

        const filledName = await pageA.locator("#cv-full-name").inputValue();
        const filledEmail = await pageA.locator("#cv-email").inputValue();
        const filledPhone = await pageA.locator("#cv-phone").inputValue();
        assertCondition(filledName === "Nguyễn An QA Profile", `Auto-fill fullName sai: ${filledName}`);
        assertCondition(filledEmail === emailA, `Auto-fill email sai: ${filledEmail}`);
        assertCondition(filledPhone === "0900 111 222", `Auto-fill phone sai: ${filledPhone}`);

        const shot = await captureScreenshot(pageA, "01-profile-autofill.png");
        return {
          details: "GET /api/v1/me/profile 200 đã tự điền đủ fullName, email và phone khi tạo CV trống.",
          screenshots: [shot],
        };
      },
    );

    // -------------------------------------------------------------------------
    // MỤC 4: CV Persistence thật (Tạo, Kiểm tra Auto-fill ô trống khi mở lại, Sửa, Đổi mẫu, 2nd context, Cách ly B)
    // -------------------------------------------------------------------------
    await runStep(
      recorder,
      "CV-01",
      "Tạo CV, kiểm tra validation email, đổi mẫu giữ nội dung và lưu PostgreSQL qua POST /api/v1/cvs",
      async () => {
        // Thử validation email sai định dạng trước khi sửa về email hợp lệ.
        await pageA.locator("#cv-email").fill("email-khong-hop-le");
        await pageA.locator("#cv-headline").click();
        await pageA.getByText("Email chưa đúng định dạng.").waitFor({ timeout: 5_000 });

        // Nhập đầy đủ thông tin cá nhân hợp lệ (tất cả ô đều có giá trị để trạng thái sau lưu ổn định là "Đã lưu vào tài khoản").
        await pageA.locator("#cv-full-name").fill(cvFullName);
        await pageA.locator("#cv-headline").fill("Frontend Intern");
        await pageA.locator("#cv-email").fill(cvEmail);
        await pageA.locator("#cv-phone").fill(cvPhone);
        await pageA.locator("#cv-location").fill("TP. Hồ Chí Minh");
        await pageA.locator("#cv-summary").fill(initialSummary);

        // Thêm học vấn, 2 dự án và 3 kỹ năng chuẩn kịch bản TC-CV-01.
        await pageA.getByRole("button", { name: "Thêm học vấn" }).click();
        await pageA.locator('input[id^="education-school-"]').first().fill("Trường Đại học Minh Họa");
        await pageA.locator('input[id^="education-program-"]').first().fill("Cử nhân Công nghệ thông tin");
        await pageA.locator('input[id^="education-period-"]').first().fill("2023 — 2027");

        await pageA.getByRole("button", { name: "Thêm dự án" }).click();
        await pageA.locator('input[id^="project-name-"]').nth(0).fill("Website đặt sân cầu lông");
        await pageA.locator('input[id^="project-technologies-"]').nth(0).fill("React, TypeScript");
        await pageA.locator('textarea[id^="project-description-"]').nth(0).fill(p1InitialDesc);

        await pageA.getByRole("button", { name: "Thêm dự án" }).click();
        await pageA.locator('input[id^="project-name-"]').nth(1).fill("Hệ thống quản lý thư viện");
        await pageA.locator('input[id^="project-technologies-"]').nth(1).fill("TypeScript, Git");
        await pageA.locator('textarea[id^="project-description-"]').nth(1).fill(p2InitialDesc);

        await pageA.getByRole("button", { name: "Thêm kỹ năng" }).click();
        await pageA.locator('input[id^="skill-name-"]').nth(0).fill("React");
        await pageA.getByRole("button", { name: "Thêm kỹ năng" }).click();
        await pageA.locator('input[id^="skill-name-"]').nth(1).fill("TypeScript");
        await pageA.getByRole("button", { name: "Thêm kỹ năng" }).click();
        await pageA.locator('input[id^="skill-name-"]').nth(2).fill("Git");

        // Chọn mẫu Engineering & Projects và xác nhận nội dung không mất.
        await pageA.locator('select[aria-label="Chọn mẫu CV"]').selectOption("engineering-project-focused");
        assertCondition((await pageA.locator("#cv-summary").inputValue()) === initialSummary, "Đổi mẫu làm mất summary.");

        const postCvPromise = pageA.waitForResponse(
          (res) => res.url().endsWith("/api/v1/cvs") && res.request().method() === "POST",
        );
        await pageA.getByRole("button", { name: "Lưu CV" }).click();
        const postCvRes = await postCvPromise;
        assertCondition(postCvRes.status() === 201, `POST /api/v1/cvs trả ${postCvRes.status()} thay vì 201.`);
        const savedRecord = await postCvRes.json();
        assertCondition(UUID_V4_PATTERN.test(savedRecord.id), `Server không trả UUID v4 hợp lệ: ${savedRecord.id}`);
        cvId = savedRecord.id;
        createdCvIds.add(cvId);

        await pageA.waitForURL(new RegExp(`/cv-builder/${cvId}$`), { timeout: 20_000 });
        cvPath = new URL(pageA.url()).pathname;
        await pageA.getByText("Đã lưu vào tài khoản").waitFor({ timeout: 10_000 });

        // Bảo đảm không sử dụng localStorage để lưu CV khi đã đăng nhập.
        const localKeys = await pageA.evaluate(() =>
          Object.keys(window.localStorage).filter((k) => k.toLowerCase().includes("cv-builder")),
        );
        assertCondition(localKeys.length === 0, `Phát hiện key localStorage CV bất thường: ${localKeys.join(", ")}`);

        const shotSaved = await captureScreenshot(pageA, "02-cv-saved.png");
        return {
          details: `Đã tạo CV UUID ${cvId} trên PostgreSQL qua POST 201, đổi URL sang ${cvPath} và không ghi localStorage.`,
          screenshots: [shotSaved],
        };
      },
    );

    await runStep(
      recorder,
      "PROFILE-02",
      "Auto-fill chỉ điền ô phone còn trống khi mở lại, không ghi đè fullName/email/phone đã nhập dù Profile đổi",
      async () => {
        // Xóa trống #cv-phone trên CV đã lưu -> PATCH -> reload để chứng minh Profile Auto-fill chỉ điền ô trống còn lại.
        await pageA.locator("#cv-phone").fill("");
        await waitForApiStatus(
          pageA,
          "PROFILE-02/clear-phone",
          (u) => u.endsWith(`/api/v1/cvs/${cvId}`),
          "PATCH",
          200,
          () => pageA.getByRole("button", { name: "Lưu CV" }).click(),
        );
        const reloadCvPromise = pageA.waitForResponse(
          (res) => res.url().endsWith(`/api/v1/cvs/${cvId}`) && res.request().method() === "GET",
          { timeout: 30_000 },
        );
        const reloadProfilePromise = pageA.waitForResponse(
          (res) => res.url().endsWith("/api/v1/me/profile") && res.request().method() === "GET",
          { timeout: 30_000 },
        );
        await pageA.reload({ waitUntil: "domcontentloaded" });
        const [reloadCvRes, reloadProfileRes] = await Promise.all([reloadCvPromise, reloadProfilePromise]);
        assertCondition(reloadCvRes.status() === 200, `[PROFILE-02/cv] GET CV trả ${reloadCvRes.status()}.`);
        assertCondition(reloadProfileRes.status() === 200, `[PROFILE-02/profile] GET Profile trả ${reloadProfileRes.status()}.`);

        await pageA.waitForFunction(
          () => (document.querySelector("#cv-phone")?.value ?? "") === "0900 111 222",
          { timeout: 10_000 },
        );
        assertCondition((await pageA.locator("#cv-full-name").inputValue()) === cvFullName, "Auto-fill ghi đè họ tên đã nhập.");
        assertCondition((await pageA.locator("#cv-email").inputValue()) === cvEmail, "Auto-fill ghi đè email đã nhập.");

        // Lưu lại với số điện thoại mới 0900000001, sau đó đổi Profile thật trên DB và reload xác minh không ghi đè.
        await pageA.locator("#cv-phone").fill(cvPhone);
        await waitForApiStatus(
          pageA,
          "PROFILE-02/patch-phone",
          (u) => u.endsWith(`/api/v1/cvs/${cvId}`),
          "PATCH",
          200,
          () => pageA.getByRole("button", { name: "Lưu CV" }).click(),
        );

        const changeProfileRes = await fetch(`${API_BASE_URL}/api/v1/me/profile`, {
          method: "PATCH",
          headers: {
            Authorization: `Bearer ${apiTokenA}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            fullName: "Hồ Sơ Đã Đổi QA",
            phone: "0999 888 777",
          }),
        });
        assertCondition(changeProfileRes.status === 200, "Đổi Profile test A thất bại.");

        const reloadCheckCvPromise = pageA.waitForResponse(
          (res) => res.url().endsWith(`/api/v1/cvs/${cvId}`) && res.request().method() === "GET",
          { timeout: 30_000 },
        );
        const reloadCheckProfilePromise = pageA.waitForResponse(
          (res) => res.url().endsWith("/api/v1/me/profile") && res.request().method() === "GET",
          { timeout: 30_000 },
        );
        await pageA.reload({ waitUntil: "domcontentloaded" });
        const [reloadCheckCvRes, reloadCheckProfileRes] = await Promise.all([
          reloadCheckCvPromise,
          reloadCheckProfilePromise,
        ]);
        assertCondition(reloadCheckCvRes.status() === 200, `[PROFILE-02/reload-cv] GET CV trả ${reloadCheckCvRes.status()}.`);
        assertCondition(
          reloadCheckProfileRes.status() === 200,
          `[PROFILE-02/reload-profile] GET Profile trả ${reloadCheckProfileRes.status()}.`,
        );
        await pageA.waitForTimeout(300);

        assertCondition((await pageA.locator("#cv-full-name").inputValue()) === cvFullName, "Profile mới ghi đè fullName đã lưu.");
        assertCondition((await pageA.locator("#cv-email").inputValue()) === cvEmail, "Profile mới ghi đè email đã lưu.");
        assertCondition((await pageA.locator("#cv-phone").inputValue()) === cvPhone, "Profile mới ghi đè phone đã lưu.");

        return {
          details: "Đã chứng minh trên Supabase thật: ô phone trống được tự điền; các ô đã có giá trị không bị ghi đè khi đổi Profile.",
        };
      },
    );

    await runStep(
      recorder,
      "CV-02",
      "Dashboard hiển thị CV đã lưu, mở lại, sửa nội dung + đổi mẫu lưu lần 2 (PATCH 200) và kiểm tra 2nd browser context",
      async () => {
        await waitForApiStatus(
          pageA,
          "CV-02/dashboard-list",
          (u) => u.endsWith("/api/v1/cvs"),
          "GET",
          200,
          () => pageA.goto(`${APP_BASE_URL}/cv-builder`, { waitUntil: "domcontentloaded" }),
        );

        const cvCard = pageA.locator('article[class*="dashboardCard"]', { hasText: cvFullName });
        await cvCard.waitFor({ timeout: 15_000 });
        await cvCard.getByText("Engineering & Projects").waitFor({ timeout: 5_000 });
        const shotDashboard = await captureScreenshot(pageA, "03-dashboard-with-cv.png");

        // Mở lại CV từ Dashboard.
        await waitForApiStatus(
          pageA,
          "CV-02/open-card",
          (u) => u.endsWith(`/api/v1/cvs/${cvId}`),
          "GET",
          200,
          () => cvCard.locator("a").first().click(),
        );
        await pageA.waitForURL(new RegExp(`/cv-builder/${cvId}$`), { timeout: 15_000 });
        await pageA.locator("#cv-summary").waitFor({ timeout: 10_000 });

        // Sửa tóm tắt lần 2, đổi sang harvard-classic để xác nhận đổi mẫu không mất nội dung rồi lưu PATCH 200.
        await pageA.locator("#cv-summary").fill(editedSummary);
        await pageA.locator('select[aria-label="Chọn mẫu CV"]').selectOption("harvard-classic");
        assertCondition((await pageA.locator("#cv-summary").inputValue()) === editedSummary, "Đổi mẫu làm mất summary mới sửa.");
        assertCondition((await pageA.locator('textarea[id^="project-description-"]').nth(0).inputValue()) === p1InitialDesc, "Đổi mẫu làm mất mô tả dự án 1.");

        let patchRequestPayload = null;
        const capturePatchReq = (req) => {
          if (req.url().endsWith(`/api/v1/cvs/${cvId}`) && req.method() === "PATCH") {
            patchRequestPayload = req.postDataJSON();
          }
        };
        pageA.on("request", capturePatchReq);
        const patchSecondPromise = pageA.waitForResponse(
          (res) => res.url().endsWith(`/api/v1/cvs/${cvId}`) && res.request().method() === "PATCH",
        );
        await pageA.getByRole("button", { name: "Lưu CV" }).click();
        const patchSecondRes = await patchSecondPromise;
        pageA.off("request", capturePatchReq);
        assertCondition(patchSecondRes.status() === 200, `PATCH lần 2 trả ${patchSecondRes.status()}.`);
        assertCondition(typeof patchRequestPayload?.expectedUpdatedAt === "string", "PATCH thiếu expectedUpdatedAt.");

        // Chuyển lại engineering-project-focused để đúng cấu hình chuẩn cho SeekerBot TC-CV-02, rồi lưu PATCH 200.
        await pageA.locator('select[aria-label="Chọn mẫu CV"]').selectOption("engineering-project-focused");
        const patchRestoreTemplatePromise = pageA.waitForResponse(
          (res) => res.url().endsWith(`/api/v1/cvs/${cvId}`) && res.request().method() === "PATCH",
        );
        await pageA.getByRole("button", { name: "Lưu CV" }).click();
        assertCondition((await patchRestoreTemplatePromise).status() === 200, "PATCH chuyển lại mẫu thất bại.");

        // Đối chiếu trực tiếp DB qua GET /api/v1/cvs/:id.
        const verifyDbRes = await fetch(`${API_BASE_URL}/api/v1/cvs/${cvId}`, {
          headers: { Authorization: `Bearer ${apiTokenA}` },
        });
        assertCondition(verifyDbRes.status === 200, "GET xác nhận CV trên Supabase thất bại.");
        const dbRecord = await verifyDbRes.json();
        assertCondition(dbRecord.document.summary === editedSummary, "Supabase chưa lưu summary lần 2.");
        assertCondition(dbRecord.selectedTemplate === "engineering-project-focused", "Supabase chưa lưu template.");
        assertCondition(dbRecord.document.projects.length === 2, "Supabase mất dự án khi đổi mẫu.");

        // Mở trên browser context hoàn toàn độc lập với cùng tài khoản A.
        contextA2 = await browser.newContext({ viewport: { width: 1512, height: 1035 } });
        const pageA2 = await contextA2.newPage();
        recorder.attachApiDiagnostics(pageA2, "pageA2");
        await signInViaUi(pageA2, emailA, passwordA);
        await waitForApiStatus(
          pageA2,
          "CV-02/second-context",
          (u) => u.endsWith(`/api/v1/cvs/${cvId}`),
          "GET",
          200,
          () => pageA2.goto(`${APP_BASE_URL}${cvPath}`, { waitUntil: "domcontentloaded" }),
        );
        await pageA2.locator("#cv-full-name").waitFor({ timeout: 10_000 });
        assertCondition((await pageA2.locator("#cv-full-name").inputValue()) === cvFullName, "Context độc lập sai họ tên.");
        assertCondition((await pageA2.locator("#cv-summary").inputValue()) === editedSummary, "Context độc lập sai summary.");
        assertCondition(
          (await pageA2.locator('select[aria-label="Chọn mẫu CV"]').inputValue()) === "engineering-project-focused",
          "Context độc lập sai template.",
        );
        const shotSecondContext = await captureScreenshot(pageA2, "04-cv-second-browser-context.png");
        await contextA2.close();
        contextA2 = null;

        return {
          details: "Dashboard, mở lại từ thẻ, PATCH đổi mẫu/nội dung, đối chiếu API và browser context độc lập đều khớp 100%.",
          screenshots: [shotDashboard, shotSecondContext],
        };
      },
    );

    // -------------------------------------------------------------------------
    // MỤC 6: SeekerBot thật (chạy trên đúng CV đã lưu trên Supabase)
    // -------------------------------------------------------------------------
    if (!ALLOW_LIVE_DEEPSEEK) {
      recorder.recordCase(
        "SEEKERBOT-01",
        "SeekerBot JWT thật, Reject, Edit before accept, Accept và Save CV (TC-CV-02)",
        "NOT RUN",
        "Chưa bật HIREUS_ALLOW_LIVE_DEEPSEEK=true.",
      );
    } else {
      await runStep(
        recorder,
        "SEEKERBOT-01",
        "SeekerBot JWT thật, kiểm tra từ chối token giả, Reject, Edit before accept, Accept chỉ sửa 1 field và Save CV",
        async () => {
          // 1. Xác nhận Backend từ chối token giả bằng 401.
          const invalidJwtRes = await fetch(`${API_BASE_URL}/api/v1/seekerbot/suggestions`, {
            method: "POST",
            headers: {
              Authorization: "Bearer invalid.jwt.token",
              "Content-Type": "application/json",
            },
            body: JSON.stringify({}),
          });
          assertCondition(invalidJwtRes.status === 401, `SeekerBot với token giả trả ${invalidJwtRes.status} thay vì 401.`);

          // Reload CV để bảo đảm sạch inline state.
          await waitForApiStatus(
            pageA,
            "SEEKERBOT-01/reload-initial",
            (u) => u.endsWith(`/api/v1/cvs/${cvId}`),
            "GET",
            200,
            () => pageA.reload({ waitUntil: "domcontentloaded" }),
          );

          // Kiểm tra ô prompt trống -> nút gửi disabled.
          const sendButton = pageA.locator('button[aria-label="Gửi yêu cầu SeekerBot"]');
          assertCondition(await sendButton.isDisabled(), "Nút gửi SeekerBot vẫn bật khi ô prompt trống.");

          // Theo dõi xem có PATCH tự lưu CV ngoài ý muốn sau khi AI trả gợi ý hay không.
          let unexpectedAutoSaveCount = 0;
          const watchAutoSave = (req) => {
            if (req.url().endsWith(`/api/v1/cvs/${cvId}`) && req.method() === "PATCH") {
              unexpectedAutoSaveCount += 1;
            }
          };
          pageA.on("request", watchAutoSave);

          const promptText =
            "Hãy đề xuất một câu thay thế hoàn chỉnh cho mô tả dự án Website đặt sân cầu lông. Dữ kiện đã xác nhận: tôi xây dựng giao diện đặt sân cho đồ án môn học bằng React và TypeScript. Viết một câu từ các dữ kiện này, không thêm công việc, số liệu hoặc thành tích.";
          let firstAuthHeader = "";
          const captureFirstAiAuth = (req) => {
            if (req.url().endsWith("/api/v1/seekerbot/suggestions") && req.method() === "POST") {
              firstAuthHeader = req.headers().authorization ?? "";
            }
          };
          pageA.on("request", captureFirstAiAuth);
          await pageA.locator("#ai-assistant-prompt").fill(promptText);
          const aiRes1 = await waitForApiStatus(
            pageA,
            "SEEKERBOT-01/ai-1",
            (u) => u.endsWith("/api/v1/seekerbot/suggestions"),
            "POST",
            200,
            () => sendButton.click(),
            45_000,
          );
          pageA.off("request", captureFirstAiAuth);
          assertCondition(firstAuthHeader.startsWith("Bearer "), "Request SeekerBot lần 1 thiếu Bearer JWT thật.");
          const aiBody1 = await aiRes1.json();
          assertCondition(
            Array.isArray(aiBody1.suggestions) && aiBody1.suggestions.length === 1,
            `DeepSeek không trả về 1 suggestion cho P1 (nhận ${aiBody1.suggestions?.length ?? 0}).`,
          );

          // Đợi UI hiện inline review và thử Reject ("Bỏ qua").
          await pageA.getByRole("button", { name: "Bỏ qua" }).waitFor({ timeout: 10_000 });
          assertCondition(
            (await pageA.locator('textarea[id^="project-description-"]').nth(0).inputValue()) === p1InitialDesc,
            "CV bị thay đổi trong lúc chờ duyệt SeekerBot.",
          );
          await pageA.getByRole("button", { name: "Bỏ qua" }).click();
          await pageA
            .locator('[id^="ai-review-"]')
            .getByText("Bạn đã bỏ qua gợi ý này. CV không bị thay đổi.")
            .first()
            .waitFor({ timeout: 5_000 });
          assertCondition(
            (await pageA.locator('textarea[id^="project-description-"]').nth(0).inputValue()) === p1InitialDesc,
            "CV bị thay đổi sau khi Bỏ qua.",
          );

          // Gửi prompt lần 2, sửa nội dung đề xuất trước khi bấm Chấp nhận gợi ý.
          await pageA.locator("#ai-assistant-prompt").fill(promptText);
          const aiRes2 = await waitForApiStatus(
            pageA,
            "SEEKERBOT-01/ai-2",
            (u) => u.endsWith("/api/v1/seekerbot/suggestions"),
            "POST",
            200,
            () => sendButton.click(),
            45_000,
          );
          const aiBody2 = await aiRes2.json();
          assertCondition(
            Array.isArray(aiBody2.suggestions) && aiBody2.suggestions.length === 1,
            "SeekerBot lần 2 không trả suggestion.",
          );

          const proposalTextarea = pageA.locator('textarea[id^="ai-review-proposal-"]').last();
          await proposalTextarea.waitFor({ timeout: 10_000 });
          const editedProposalText = "Xây dựng giao diện đặt sân cầu lông bằng React và TypeScript cho đồ án môn học.";
          await proposalTextarea.fill(editedProposalText);

          // Trước khi Accept, CV gốc vẫn giữ nguyên.
          assertCondition(
            (await pageA.locator('textarea[id^="project-description-"]').nth(0).inputValue()) === p1InitialDesc,
            "Sửa ô đề xuất đã làm đổi sớm nội dung CV.",
          );

          await pageA.getByRole("button", { name: "Chấp nhận gợi ý" }).last().click();
          assertCondition(
            (await pageA.locator('textarea[id^="project-description-"]').nth(0).inputValue()) === editedProposalText,
            "Sau Chấp nhận gợi ý, mô tả P1 không khớp nội dung đã sửa.",
          );
          assertCondition(
            (await pageA.locator('textarea[id^="project-description-"]').nth(1).inputValue()) === p2InitialDesc,
            "Mô tả P2 bị ảnh hưởng khi chỉ chấp nhận gợi ý cho P1.",
          );
          assertCondition(
            (await pageA.locator("#cv-summary").inputValue()) === editedSummary,
            "Summary bị thay đổi khi chỉ chấp nhận gợi ý P1.",
          );
          assertCondition(
            unexpectedAutoSaveCount === 0,
            `Phát hiện ${unexpectedAutoSaveCount} request PATCH tự lưu CV sau phản hồi SeekerBot.`,
          );
          pageA.off("request", watchAutoSave);

          // Lưu CV thủ công xuống Supabase và reload để xác nhận lưu thật.
          await waitForApiStatus(
            pageA,
            "SEEKERBOT-01/save-after-ai",
            (u) => u.endsWith(`/api/v1/cvs/${cvId}`),
            "PATCH",
            200,
            () => pageA.getByRole("button", { name: "Lưu CV" }).click(),
          );
          await pageA.getByText("Đã lưu vào tài khoản").first().waitFor({ timeout: 10_000 });
          await pageA.locator('textarea[id^="project-description-"]').nth(0).scrollIntoViewIfNeeded();
          const shotAi = await captureScreenshot(pageA, "08-seekerbot-accept-and-save.png");

          await waitForApiStatus(
            pageA,
            "SEEKERBOT-01/reload-verify",
            (u) => u.endsWith(`/api/v1/cvs/${cvId}`),
            "GET",
            200,
            () => pageA.reload({ waitUntil: "domcontentloaded" }),
          );
          await pageA.locator('textarea[id^="project-description-"]').first().waitFor({ timeout: 10_000 });
          assertCondition(
            (await pageA.locator('textarea[id^="project-description-"]').nth(0).inputValue()) === editedProposalText,
            "Reload không giữ mô tả đã duyệt từ SeekerBot trên Supabase.",
          );
          assertCondition(
            (await pageA.locator('textarea[id^="project-description-"]').nth(1).inputValue()) === p2InitialDesc,
            "Reload làm đổi mô tả P2.",
          );

          return {
            details: "DeepSeek + JWT thật (HTTP 200), 401 token giả, Reject giữ nguyên, Edit-before-Accept chỉ đổi P1, không tự lưu, Save & Reload khớp Supabase.",
            screenshots: [shotAi],
          };
        },
      );
    }
    }

    // -------------------------------------------------------------------------
    // MỤC 4B + 3D: Cách ly User B với CV User A, Chuyển tài khoản A -> B -> A trong cùng context & Xóa CV
    // Luôn tạo CV kiểm thử độc lập để có thể chạy riêng HIREUS_ONLY_SECTIONS=isolation.
    // -------------------------------------------------------------------------
    if (RUN_ISOLATION_SECTION) {
    await runStep(
      recorder,
      "ISOLATION-CV-01",
      "Cách ly User B (GET /api/v1/cvs 200 + 404 CV_NOT_FOUND + Profile B riêng), chuyển tài khoản A -> B -> A cùng context & xóa CV 204/404",
      async () => {
        const isoName = `QA Isolation ${stamp}`;
        const isoSummary = `Kiểm thử cách ly tài khoản ${stamp}.`;
        let isolationCvId = null;

        // 1. User A tạo mới và lưu một CV thật qua UI với marker riêng.
        await pageA.goto(`${APP_BASE_URL}/cv-builder/new`, { waitUntil: "networkidle" });
        await pageA.locator("#cv-full-name").fill(isoName);
        await pageA.locator("#cv-headline").fill("QA Isolation Engineer");
        await pageA.locator("#cv-email").fill("isolation.qa@example.test");
        await pageA.locator("#cv-phone").fill("0901234567");
        await pageA.locator("#cv-summary").fill(isoSummary);

        const postIsoRes = await waitForApiStatus(
          pageA,
          "ISOLATION-CV-01/create-cv-A",
          (u) => u.endsWith("/api/v1/cvs"),
          "POST",
          201,
          () => pageA.getByRole("button", { name: "Lưu CV" }).click(),
        );
        const postIsoBody = await postIsoRes.json();
        assertCondition(UUID_V4_PATTERN.test(postIsoBody?.id), `POST /api/v1/cvs không trả UUID hợp lệ: ${postIsoBody?.id}`);
        isolationCvId = postIsoBody.id;
        createdCvIds.add(isolationCvId);
        await pageA.waitForURL(new RegExp(`/cv-builder/${isolationCvId}$`), { timeout: 20_000 });
        await pageA.getByText("Đã lưu vào tài khoản").waitFor({ timeout: 10_000 });

        // 2-5. Mở browser context B sạch, đăng nhập User B, kiểm tra GET danh sách 200 không có CV A, Profile B riêng và mở trực tiếp trả 404 CV_NOT_FOUND.
        contextB = await browser.newContext({ viewport: { width: 1512, height: 1035 } });
        const pageB = await contextB.newPage();
        recorder.attachApiDiagnostics(pageB, "pageB");
        pageB.on("dialog", (dialog) => dialog.accept());

        const listBRes = await waitForApiStatus(
          pageB,
          "ISOLATION-CV-01/list-cvs-B",
          (u) => u.endsWith("/api/v1/cvs"),
          "GET",
          200,
          () => signInViaUi(pageB, emailB, passwordB),
        );
        const listBJson = await listBRes.json();
        assertCondition(
          Array.isArray(listBJson?.items) && !listBJson.items.some((item) => item.id === isolationCvId),
          "Response GET /api/v1/cvs của User B lại chứa UUID CV của User A.",
        );
        await pageB.getByText("Đang tải danh sách CV…").waitFor({ state: "detached", timeout: 10_000 }).catch(() => undefined);
        const bodyDashB = await pageB.locator("body").innerText();
        assertCondition(!bodyDashB.includes(isoName) && !bodyDashB.includes(isolationCvId), "Dashboard User B hiển thị CV của User A.");

        const profileBRes = await waitForApiStatus(
          pageB,
          "ISOLATION-CV-01/profile-B",
          (u) => u.endsWith("/api/v1/me/profile"),
          "GET",
          200,
          () => pageB.goto(`${APP_BASE_URL}/cv-builder/new`, { waitUntil: "networkidle" }),
        );
        const profileBJson = await profileBRes.json();
        assertCondition(
          profileBJson?.email?.toLowerCase() === emailB.toLowerCase(),
          `Profile API của User B trả email lệch: ${profileBJson?.email}`,
        );
        await pageB.waitForTimeout(250);
        const fullNameBNew = await pageB.locator("#cv-full-name").inputValue();
        assertCondition(!fullNameBNew.includes(isoName) && !fullNameBNew.includes("Isolation"), "Profile Auto-fill User B bị rò rỉ dữ liệu của User A.");

        const detailBRes = await waitForApiStatus(
          pageB,
          "ISOLATION-CV-01/detail-404-B",
          (u) => u.endsWith(`/api/v1/cvs/${isolationCvId}`),
          "GET",
          404,
          () => pageB.goto(`${APP_BASE_URL}/cv-builder/${isolationCvId}`, { waitUntil: "networkidle" }),
        );
        const detailBJson = await detailBRes.json().catch(() => null);
        assertCondition(detailBJson?.code === "CV_NOT_FOUND", `Kỳ vọng code CV_NOT_FOUND nhưng nhận ${detailBJson?.code}.`);
        await pageB.getByText("CV này không còn tồn tại hoặc bạn không có quyền truy cập.").waitFor({ timeout: 10_000 });
        const shotIsolationCv = await captureScreenshot(pageB, "01-account-isolation-cv-404.png");
        await contextB.close();
        contextB = null;

        // 6-8. Chuyển tài khoản A -> B -> A trong cùng browser contextA và kiểm tra Profile API + Dashboard từng chặng.
        await pageA.goto(`${APP_BASE_URL}/cv-builder`, { waitUntil: "networkidle" });
        await pageA.getByRole("button", { name: "Đăng xuất" }).click();
        await pageA.waitForURL(/\/login/, { timeout: 15_000 });

        const switchListBRes = await waitForApiStatus(
          pageA,
          "ISOLATION-CV-01/switch-A-to-B-list",
          (u) => u.endsWith("/api/v1/cvs"),
          "GET",
          200,
          () => signInViaUi(pageA, emailB, passwordB),
        );
        const switchListBJson = await switchListBRes.json();
        assertCondition(
          Array.isArray(switchListBJson?.items) && !switchListBJson.items.some((item) => item.id === isolationCvId),
          "Chuyển A -> B trong cùng context vẫn thấy UUID CV của A trong response GET /api/v1/cvs.",
        );
        await pageA.getByText("Đang tải danh sách CV…").waitFor({ state: "detached", timeout: 10_000 }).catch(() => undefined);
        const switchDashTextB = await pageA.locator("body").innerText();
        assertCondition(
          switchDashTextB.includes(emailB) && !switchDashTextB.includes(isoName) && !switchDashTextB.includes(emailA),
          "UI Dashboard sau khi chuyển sang B vẫn còn thông tin hoặc CV của A.",
        );

        const switchProfileBRes = await waitForApiStatus(
          pageA,
          "ISOLATION-CV-01/switch-A-to-B-profile",
          (u) => u.endsWith("/api/v1/me/profile"),
          "GET",
          200,
          () => pageA.goto(`${APP_BASE_URL}/cv-builder/new`, { waitUntil: "networkidle" }),
        );
        const switchProfileBJson = await switchProfileBRes.json();
        assertCondition(
          switchProfileBJson?.email?.toLowerCase() === emailB.toLowerCase(),
          `Sau chuyển A -> B, GET /api/v1/me/profile trả sai email: ${switchProfileBJson?.email}`,
        );
        await pageA.waitForTimeout(250);
        assertCondition(
          !(await pageA.locator("#cv-full-name").inputValue()).includes(isoName),
          "Sau chuyển A -> B, ô nhập liệu vẫn còn state từ User A.",
        );

        await pageA.goto(`${APP_BASE_URL}/cv-builder`, { waitUntil: "networkidle" });
        await pageA.getByRole("button", { name: "Đăng xuất" }).click();
        await pageA.waitForURL(/\/login/, { timeout: 15_000 });

        const reloginListARes = await waitForApiStatus(
          pageA,
          "ISOLATION-CV-01/switch-B-to-A-list",
          (u) => u.endsWith("/api/v1/cvs"),
          "GET",
          200,
          () => signInViaUi(pageA, emailA, passwordA),
        );
        const reloginListAJson = await reloginListARes.json();
        assertCondition(
          Array.isArray(reloginListAJson?.items) && reloginListAJson.items.some((item) => item.id === isolationCvId),
          "Sau chuyển B -> A không thấy lại CV của A.",
        );
        const reloginDashTextA = await pageA.locator("body").innerText();
        assertCondition(
          reloginDashTextA.includes(emailA) && !reloginDashTextA.includes(emailB),
          "UI Dashboard sau khi chuyển B -> A vẫn còn email User B.",
        );

        const reloginProfileARes = await waitForApiStatus(
          pageA,
          "ISOLATION-CV-01/switch-B-to-A-profile",
          (u) => u.endsWith("/api/v1/me/profile"),
          "GET",
          200,
          () => pageA.goto(`${APP_BASE_URL}/cv-builder/new`, { waitUntil: "networkidle" }),
        );
        const reloginProfileAJson = await reloginProfileARes.json();
        assertCondition(
          reloginProfileAJson?.email?.toLowerCase() === emailA.toLowerCase(),
          `Sau chuyển B -> A, GET /api/v1/me/profile trả sai email: ${reloginProfileAJson?.email}`,
        );

        // 9-10. Quay về Dashboard User A, xóa CV kiểm thử qua UI (DELETE 204) và xác nhận GET lại trả 404.
        await pageA.goto(`${APP_BASE_URL}/cv-builder`, { waitUntil: "networkidle" });
        const targetCard = pageA.locator('article[class*="dashboardCard"]', { hasText: isoName });
        await targetCard.waitFor({ timeout: 15_000 });
        const deleteIsoRes = await waitForApiStatus(
          pageA,
          "ISOLATION-CV-01/delete-cv-A",
          (u) => u.endsWith(`/api/v1/cvs/${isolationCvId}`),
          "DELETE",
          204,
          () => targetCard.getByRole("button", { name: "Xóa CV" }).click(),
        );
        await targetCard.waitFor({ state: "detached", timeout: 15_000 });

        const postDeleteGet = await fetch(`${API_BASE_URL}/api/v1/cvs/${isolationCvId}`, {
          headers: { Authorization: `Bearer ${apiTokenA}` },
        });
        const postDeleteJson = await postDeleteGet.json().catch(() => null);
        assertCondition(
          postDeleteGet.status === 404 && postDeleteJson?.code === "CV_NOT_FOUND",
          `GET lại sau xóa CV kiểm thử trả HTTP ${postDeleteGet.status} (${postDeleteJson?.code}) thay vì 404 CV_NOT_FOUND.`,
        );
        createdCvIds.delete(isolationCvId);
        recorder.results.cleanup.deletedCvIds.push(isolationCvId);
        recorder.results.cleanup.verifiedDeletedCvs.push({
          id: isolationCvId,
          scenario: "ISOLATION-CV-01",
          deleteStatus: deleteIsoRes.status(),
          postDeleteGetStatus: postDeleteGet.status,
          postDeleteErrorCode: postDeleteJson?.code ?? null,
        });

        return {
          details: `CV ${isolationCvId}: User B GET /api/v1/cvs=200 (0 UUID A), GET detail=404 CV_NOT_FOUND, Profile A->B->A khớp tài khoản hiện hành, UI DELETE=204 & GET lại=404.`,
          screenshots: [shotIsolationCv],
          evidence: {
            isolationCvId,
            userBListStatus: listBRes.status(),
            userBListContainsCvA: false,
            userBDetailStatus: detailBRes.status(),
            userBDetailCode: detailBJson?.code ?? null,
            profileSwitchEmails: {
              contextB: profileBJson?.email ? "matched-account-B" : null,
              sameContextSwitchToB: switchProfileBJson?.email ? "matched-account-B" : null,
              sameContextSwitchBackToA: reloginProfileAJson?.email ? "matched-account-A" : null,
            },
            deleteStatus: deleteIsoRes.status(),
            postDeleteGetStatus: postDeleteGet.status,
            postDeleteErrorCode: postDeleteJson?.code ?? null,
          },
        };
      },
    );
    }

    // -------------------------------------------------------------------------
    // MỤC 4C: CV-CONFLICT-409 sau migration 004b (Scenario A + Scenario B độc lập)
    // -------------------------------------------------------------------------
    if (RUN_CONFLICT_SECTION) {
      if (!MIGRATION_004B_APPLIED) {
        recorder.recordCase(
          "CV-CONFLICT-409",
          "Kịch bản 2 tab gây HTTP 409 CV_REVISION_CONFLICT và giữ nguyên bản nháp",
          "BLOCKED",
          "Chưa bật HIREUS_MIGRATION_004B_APPLIED=true.",
        );
      } else {
        await runStep(
          recorder,
          "CV-CONFLICT-409",
          "2 tab cùng CV: phát hiện 409 CV_REVISION_CONFLICT, giữ bản nháp qua Dismiss/Cancel, tải lại R2 khi Confirm & lưu R3",
          async () => {
            const conflictCvName = `QA Conflict ${stamp}`;
            const initialSummary = `Khởi tạo R1 ${stamp}`;
            const markerA = `Marker Tab A thắng cuộc ${stamp}`;
            const markerB = `Bản nháp Tab B xung đột ${stamp}`;
            const markerC = `Đã khôi phục và lưu R3 ${stamp}`;
            let conflictCvId = null;
            let tabB = null;

            try {
              // 1-2. User A tạo và lưu CV kiểm thử riêng qua UI trên tabA.
              await pageA.goto(`${APP_BASE_URL}/cv-builder/new`, { waitUntil: "networkidle" });
              await pageA.locator("#cv-full-name").fill(conflictCvName);
              await pageA.locator("#cv-headline").fill("Concurrency Test Engineer");
              await pageA.locator("#cv-email").fill("conflict.qa@example.test");
              await pageA.locator("#cv-phone").fill("0901234567");
              await pageA.locator("#cv-summary").fill(initialSummary);

              const createConflictRes = await waitForApiStatus(
                pageA,
                "CV-CONFLICT-409/create-cv",
                (u) => u.endsWith("/api/v1/cvs"),
                "POST",
                201,
                () => pageA.getByRole("button", { name: "Lưu CV" }).click(),
              );
              const createdConflictBody = await createConflictRes.json();
              conflictCvId = createdConflictBody.id;
              const revisionR1 = createdConflictBody.updatedAt;
              assertCondition(UUID_V4_PATTERN.test(conflictCvId) && typeof revisionR1 === "string", "Tạo CV kiểm thử conflict thất bại.");
              createdCvIds.add(conflictCvId);
              await pageA.waitForURL(new RegExp(`/cv-builder/${conflictCvId}$`), { timeout: 20_000 });
              await pageA.getByText("Đã lưu vào tài khoản").waitFor({ timeout: 10_000 });

              // 3-4. Mở cùng CV ở cả tabA và tabB; xác nhận cả hai tab đều đọc đúng revision R1.
              const tabALoadRes = await waitForApiStatus(
                pageA,
                "CV-CONFLICT-409/tabA-get-R1",
                (u) => u.endsWith(`/api/v1/cvs/${conflictCvId}`),
                "GET",
                200,
                () => pageA.reload({ waitUntil: "networkidle" }),
              );
              const tabALoadJson = await tabALoadRes.json();
              assertCondition(tabALoadJson.updatedAt === revisionR1, `Tab A đọc lệch revision R1: ${tabALoadJson.updatedAt} vs ${revisionR1}`);
              await pageA.getByText("Đã lưu vào tài khoản").waitFor({ timeout: 10_000 });

              // Không gắn dialog auto-accept lên tabB để kiểm chứng tường minh Cancel và Confirm ở Scenario B.
              tabB = await contextA.newPage();
              recorder.attachApiDiagnostics(tabB, "tabB");
              const tabBLoadRes = await waitForApiStatus(
                tabB,
                "CV-CONFLICT-409/tabB-get-R1",
                (u) => u.endsWith(`/api/v1/cvs/${conflictCvId}`),
                "GET",
                200,
                () => tabB.goto(`${APP_BASE_URL}/cv-builder/${conflictCvId}`, { waitUntil: "networkidle" }),
              );
              const tabBLoadJson = await tabBLoadRes.json();
              assertCondition(tabBLoadJson.updatedAt === revisionR1, `Tab B đọc lệch revision R1: ${tabBLoadJson.updatedAt} vs ${revisionR1}`);
              await tabB.getByText("Đã lưu vào tài khoản").waitFor({ timeout: 10_000 });
              assertCondition((await tabB.locator("#cv-summary").inputValue()) === initialSummary, "Tab B không hiển thị nội dung khởi tạo R1.");

              // 5-8. Tab A sửa thành markerA, Tab B sửa thành markerB; Tab A lưu trước thành công (HTTP 200 -> revision R2 !== R1).
              await pageA.locator("#cv-summary").fill(markerA);
              await tabB.locator("#cv-summary").fill(markerB);

              const patchTabARes = await waitForApiStatus(
                pageA,
                "CV-CONFLICT-409/tabA-save-R2",
                (u) => u.endsWith(`/api/v1/cvs/${conflictCvId}`),
                "PATCH",
                200,
                () => pageA.getByRole("button", { name: "Lưu CV" }).click(),
              );
              const patchTabAJson = await patchTabARes.json();
              const revisionR2 = patchTabAJson.updatedAt;
              assertCondition(typeof revisionR2 === "string" && revisionR2 !== revisionR1, "Revision R2 không thay đổi sau khi Tab A lưu thành công.");
              assertCondition(patchTabAJson.document?.summary === markerA, "Server không trả đúng markerA ở lần lưu của Tab A.");
              await pageA.getByText("Đã lưu vào tài khoản").waitFor({ timeout: 10_000 });

              // 9-13. Tab B bấm Lưu CV mang expectedUpdatedAt cũ (R1) -> bắt buộc trả 409 CV_REVISION_CONFLICT và giữ nguyên bản nháp B.
              const conflictStartMs = Date.now();
              const conflictReqPromise = tabB.waitForRequest(
                (req) => req.url().endsWith(`/api/v1/cvs/${conflictCvId}`) && req.method() === "PATCH",
                { timeout: 15_000 },
              );
              const conflictResPromise = tabB.waitForResponse(
                (res) => res.url().endsWith(`/api/v1/cvs/${conflictCvId}`) && res.request().method() === "PATCH",
                { timeout: 15_000 },
              );
              await tabB.getByRole("button", { name: "Lưu CV" }).click();
              const [conflictReq, conflictRes] = await Promise.all([conflictReqPromise, conflictResPromise]);
              const conflictElapsedMs = Date.now() - conflictStartMs;
              const conflictReqBody = conflictReq.postDataJSON();
              const conflictResBody = await conflictRes.json().catch(() => null);

              assertCondition(conflictReqBody?.expectedUpdatedAt === revisionR1, `Tab B không gửi expectedUpdatedAt=R1 (${conflictReqBody?.expectedUpdatedAt}).`);
              assertCondition(conflictRes.status() === 409, `Tab B PATCH nhận HTTP ${conflictRes.status()} thay vì 409.`);
              assertCondition(conflictResBody?.code === "CV_REVISION_CONFLICT", `Tab B nhận error code ${conflictResBody?.code} thay vì CV_REVISION_CONFLICT.`);
              assertCondition(conflictElapsedMs < 15_000, `Phản hồi 409 quá chậm (${conflictElapsedMs}ms).`);

              const conflictBanner = tabB.locator('div[role="alert"]', {
                hasText: "CV đã có bản cập nhật mới hơn trên máy chủ",
              });
              await conflictBanner.waitFor({ timeout: 10_000 });
              await tabB.getByText("Xung đột phiên bản").waitFor({ timeout: 5_000 });
              assertCondition((await tabB.getByText("Đã lưu vào tài khoản").count()) === 0, "UI Tab B lại báo Đã lưu vào tài khoản dù bị 409.");
              assertCondition((await tabB.locator("#cv-summary").inputValue()) === markerB, "Bản nháp markerB của Tab B bị mất khi gặp 409.");
              const shotConflictBanner = await captureScreenshot(tabB, "02-cv-conflict-409-banner.png");

              // 14. Đối chiếu trực tiếp Backend API: server vẫn lưu markerA và revision R2.
              const apiAfterConflictRes = await fetch(`${API_BASE_URL}/api/v1/cvs/${conflictCvId}`, {
                headers: { Authorization: `Bearer ${apiTokenA}` },
              });
              const apiAfterConflictJson = await apiAfterConflictRes.json();
              assertCondition(apiAfterConflictRes.status === 200, `API GET sau 409 trả ${apiAfterConflictRes.status}.`);
              assertCondition(
                apiAfterConflictJson.updatedAt === revisionR2 && apiAfterConflictJson.document?.summary === markerA,
                "Server bị ghi đè ngoài ý muốn sau xung đột 409.",
              );

              // 15. Đóng banner conflict -> banner ẩn nhưng vẫn giữ nguyên bản nháp markerB và không báo đã lưu.
              await conflictBanner.getByRole("button", { name: "Đóng thông báo" }).click();
              await conflictBanner.waitFor({ state: "detached", timeout: 5_000 });
              assertCondition((await tabB.locator("#cv-summary").inputValue()) === markerB, "Đóng banner conflict làm mất bản nháp markerB.");
              assertCondition((await tabB.getByText("Đã lưu vào tài khoản").count()) === 0, "Đóng banner conflict khiến UI báo nhầm Đã lưu.");

              // Scenario B1: Gây lại conflict để mở banner, bấm Tải lại bản mới nhất -> Cancel confirm -> giữ nguyên markerB.
              await waitForApiStatus(
                tabB,
                "CV-CONFLICT-409/reopen-banner",
                (u) => u.endsWith(`/api/v1/cvs/${conflictCvId}`),
                "PATCH",
                409,
                () => tabB.getByRole("button", { name: "Lưu CV" }).click(),
              );
              await conflictBanner.waitFor({ timeout: 10_000 });

              let unexpectedGetOnCancel = 0;
              const watchCancelGet = (req) => {
                if (req.url().endsWith(`/api/v1/cvs/${conflictCvId}`) && req.method() === "GET") {
                  unexpectedGetOnCancel += 1;
                }
              };
              let cancelDialogMessage = "";
              tabB.on("request", watchCancelGet);
              tabB.once("dialog", async (dlg) => {
                cancelDialogMessage = dlg.message();
                await dlg.dismiss();
              });
              await conflictBanner.getByRole("button", { name: "Tải lại phiên bản mới nhất" }).click();
              await tabB.waitForTimeout(500);
              tabB.off("request", watchCancelGet);

              assertCondition(
                cancelDialogMessage.includes("thay thế các thay đổi chưa lưu"),
                `Thiếu cảnh báo mất thay đổi khi Cancel reload: "${cancelDialogMessage}"`,
              );
              assertCondition(unexpectedGetOnCancel === 0, "Cancel confirm nhưng vẫn phát GET tải lại từ server.");
              assertCondition((await tabB.locator("#cv-summary").inputValue()) === markerB, "Cancel confirm làm mất bản nháp markerB.");
              assertCondition(await conflictBanner.isVisible(), "Cancel confirm làm đóng banner conflict ngoài ý muốn.");

              // Scenario B2: Confirm tải lại bản server -> nhận R2 & markerA.
              let confirmDialogMessage = "";
              tabB.once("dialog", async (dlg) => {
                confirmDialogMessage = dlg.message();
                await dlg.accept();
              });
              const reloadR2Res = await waitForApiStatus(
                tabB,
                "CV-CONFLICT-409/confirm-reload-R2",
                (u) => u.endsWith(`/api/v1/cvs/${conflictCvId}`),
                "GET",
                200,
                () => conflictBanner.getByRole("button", { name: "Tải lại phiên bản mới nhất" }).click(),
              );
              const reloadR2Json = await reloadR2Res.json();
              assertCondition(confirmDialogMessage.includes("thay thế các thay đổi chưa lưu"), "Thiếu hộp thoại confirm ở bước Confirm reload.");
              assertCondition(
                reloadR2Json.updatedAt === revisionR2 && reloadR2Json.document?.summary === markerA,
                `Reload sau conflict trả dữ liệu lệch server: ${reloadR2Json.updatedAt}`,
              );
              await conflictBanner.waitFor({ state: "detached", timeout: 10_000 });
              await tabB.getByText("Đã lưu vào tài khoản").waitFor({ timeout: 10_000 });
              assertCondition((await tabB.locator("#cv-summary").inputValue()) === markerA, "Sau Confirm reload, Editor không cập nhật nội dung markerA.");
              const shotReloadedR2 = await captureScreenshot(tabB, "03-cv-conflict-reloaded-r2.png");

              // Scenario B3: Sửa tiếp sau khi tải R2 -> Lưu thành công HTTP 200 (expectedUpdatedAt = R2 -> revision R3 !== R2).
              await tabB.locator("#cv-summary").fill(markerC);
              const saveR3ReqPromise = tabB.waitForRequest(
                (req) => req.url().endsWith(`/api/v1/cvs/${conflictCvId}`) && req.method() === "PATCH",
                { timeout: 15_000 },
              );
              const saveR3ResPromise = tabB.waitForResponse(
                (res) => res.url().endsWith(`/api/v1/cvs/${conflictCvId}`) && res.request().method() === "PATCH",
                { timeout: 15_000 },
              );
              await tabB.getByRole("button", { name: "Lưu CV" }).click();
              const [saveR3Req, saveR3Res] = await Promise.all([saveR3ReqPromise, saveR3ResPromise]);
              const saveR3ReqBody = saveR3Req.postDataJSON();
              const saveR3Body = await saveR3Res.json();
              const revisionR3 = saveR3Body.updatedAt;

              assertCondition(saveR3ReqBody?.expectedUpdatedAt === revisionR2, `Lần lưu R3 không gửi expectedUpdatedAt=R2 (${saveR3ReqBody?.expectedUpdatedAt}).`);
              assertCondition(saveR3Res.status() === 200, `Lưu sau khôi phục trả HTTP ${saveR3Res.status()} thay vì 200.`);
              assertCondition(
                typeof revisionR3 === "string" && revisionR3 !== revisionR2 && saveR3Body.document?.summary === markerC,
                "Server không lưu đúng markerC và revision R3 mới.",
              );
              await tabB.getByText("Đã lưu vào tài khoản").waitFor({ timeout: 10_000 });

              const apiFinalR3Res = await fetch(`${API_BASE_URL}/api/v1/cvs/${conflictCvId}`, {
                headers: { Authorization: `Bearer ${apiTokenA}` },
              });
              const apiFinalR3Json = await apiFinalR3Res.json();
              assertCondition(
                apiFinalR3Res.status === 200 &&
                  apiFinalR3Json.updatedAt === revisionR3 &&
                  apiFinalR3Json.document?.summary === markerC,
                "GET Backend sau khi lưu R3 không khớp nội dung mới.",
              );
              const localKeysConflict = await tabB.evaluate(() =>
                Object.keys(window.localStorage).filter((k) => k.toLowerCase().includes("cv-builder")),
              );
              assertCondition(localKeysConflict.length === 0, `Phát hiện fallback localStorage bất thường: ${localKeysConflict.join(", ")}`);
              const shotSavedR3 = await captureScreenshot(tabB, "04-cv-conflict-recovered-saved-r3.png");

              await tabB.close();
              tabB = null;

              // Cleanup CV kiểm thử conflict và xác minh DELETE 204 + GET 404.
              const delConflictRes = await fetch(`${API_BASE_URL}/api/v1/cvs/${conflictCvId}`, {
                method: "DELETE",
                headers: { Authorization: `Bearer ${apiTokenA}` },
              });
              assertCondition(delConflictRes.status === 204, `Cleanup DELETE conflict CV trả ${delConflictRes.status}.`);
              const getDeletedConflictRes = await fetch(`${API_BASE_URL}/api/v1/cvs/${conflictCvId}`, {
                headers: { Authorization: `Bearer ${apiTokenA}` },
              });
              const getDeletedConflictJson = await getDeletedConflictRes.json().catch(() => null);
              assertCondition(
                getDeletedConflictRes.status === 404 && getDeletedConflictJson?.code === "CV_NOT_FOUND",
                `GET lại sau xóa conflict CV trả ${getDeletedConflictRes.status} thay vì 404.`,
              );
              createdCvIds.delete(conflictCvId);
              recorder.results.cleanup.deletedCvIds.push(conflictCvId);
              recorder.results.cleanup.verifiedDeletedCvs.push({
                id: conflictCvId,
                scenario: "CV-CONFLICT-409",
                deleteStatus: delConflictRes.status,
                postDeleteGetStatus: getDeletedConflictRes.status,
                postDeleteErrorCode: getDeletedConflictJson?.code ?? null,
              });

              return {
                details: `HTTP 409 CV_REVISION_CONFLICT phản hồi ${conflictElapsedMs}ms (R1=${revisionR1}, R2=${revisionR2}, R3=${revisionR3}); bản nháp B giữ nguyên sau 409/Dismiss/Cancel; Confirm tải R2 và lưu lại R3=200; cleanup 204/404.`,
                screenshots: [shotConflictBanner, shotReloadedR2, shotSavedR3],
                evidence: {
                  conflictCvId,
                  revisionR1,
                  revisionR2,
                  revisionR3,
                  tabASaveStatus: patchTabARes.status(),
                  tabBConflictRequestExpectedUpdatedAt: revisionR1,
                  tabBConflictHttpStatus: conflictRes.status(),
                  tabBConflictErrorCode: conflictResBody?.code ?? null,
                  tabBConflictElapsedMs: conflictElapsedMs,
                  serverVerifiedAfterConflict: {
                    httpStatus: apiAfterConflictRes.status,
                    updatedAtMatchesR2: apiAfterConflictJson.updatedAt === revisionR2,
                    summaryMatchesMarkerA: apiAfterConflictJson.document?.summary === markerA,
                  },
                  draftBPreservedAfterConflict: true,
                  draftBPreservedAfterDismiss: true,
                  reloadCancelPreservedDraftAndSkippedGet: true,
                  reloadConfirmStatus: reloadR2Res.status(),
                  reloadConfirmLoadedR2AndMarkerA: true,
                  recoveredSaveRequestExpectedUpdatedAt: revisionR2,
                  recoveredSaveHttpStatus: saveR3Res.status(),
                  serverVerifiedAfterRecoveryR3: {
                    httpStatus: apiFinalR3Res.status,
                    updatedAtMatchesR3: apiFinalR3Json.updatedAt === revisionR3,
                    summaryMatchesMarkerC: apiFinalR3Json.document?.summary === markerC,
                  },
                  cleanupDeleteStatus: delConflictRes.status,
                  cleanupPostDeleteGetStatus: getDeletedConflictRes.status,
                },
              };
            } finally {
              if (tabB) {
                await tabB.close().catch(() => undefined);
              }
            }
          },
        );
      }
    }

    // -------------------------------------------------------------------------
    // MỤC 5: Achievement Library thật + Metadata Preservation + Snapshot Independence + Cách ly User B
    // -------------------------------------------------------------------------
    if (RUN_ACH_SECTION) {
    await runStep(
      recorder,
      "ACH-01",
      "Achievement CRUD thật, reload, chi tiết metadata, PATCH giữ metadata ẩn, Snapshot independence và cách ly User B",
      async () => {
        const achTitle = `QA Thành tựu Thật ${stamp}`;
        const achDesc = "Tối ưu thời gian tải bảng điều khiển giảm 40% trong dự án thực tập.";
        const achUpdatedTitle = `${achTitle} (Đã sửa)`;
        const metaTitle = `QA Metadata ${stamp}`;
        const metaUpdatedTitle = `${metaTitle} (Sửa tiêu đề)`;
        const snapshotCvName = `QA Snapshot CV ${stamp}`;

        // Seed 1 Achievement đầy đủ metadata ẩn qua API thật.
        const seedMetaRes = await fetch(`${API_BASE_URL}/api/v1/achievements`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiTokenA}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            title: metaTitle,
            description: "Bản ghi có metadata GitHub để kiểm tra bảo toàn khi PATCH từ UI.",
            itemType: "project",
            sourceType: "github",
            githubRepoUrl: "https://github.com/octocat/Hello-World",
            role: "Frontend Developer",
            techStack: ["React", "TypeScript"],
            personalContribution: "Xây dựng luồng đăng nhập và kiểm thử tích hợp",
            startDate: "2026-01-01",
            endDate: "2026-06-01",
          }),
        });
        assertCondition(seedMetaRes.status === 201, `Seed metadata achievement thất bại (${seedMetaRes.status}).`);
        const metaAch = await seedMetaRes.json();
        createdAchievementIds.add(metaAch.id);

        // Mở tab Ngân hàng thành tựu -> chờ GET 200 -> tạo ach1 qua UI.
        await waitForApiStatus(
          pageA,
          "ACH-01/list-initial",
          (u) => u.includes("/api/v1/achievements"),
          "GET",
          200,
          () => pageA.getByRole("button", { name: "Ngân hàng thành tựu" }).click(),
        );

        await pageA.getByRole("button", { name: "Thêm thành tựu" }).first().click();
        await pageA.locator("#achievement-title").fill(achTitle);
        await pageA.locator("#achievement-description").fill(achDesc);
        const postAchRes = await waitForApiStatus(
          pageA,
          "ACH-01/create",
          (u) => u.endsWith("/api/v1/achievements"),
          "POST",
          201,
          () => pageA.getByRole("button", { name: "Lưu thành tựu" }).click(),
        );
        const ach1 = await postAchRes.json();
        createdAchievementIds.add(ach1.id);
        await pageA.getByText(achTitle).first().waitFor({ timeout: 15_000 });

        // Reload trang và đợi auth + GET /api/v1/cvs 200 (chứng tỏ React đã hydrate) rồi mới mở tab Ngân hàng thành tựu.
        await waitForApiStatus(
          pageA,
          "ACH-01/reload-dashboard",
          (u) => u.endsWith("/api/v1/cvs"),
          "GET",
          200,
          () => pageA.reload({ waitUntil: "domcontentloaded" }),
        );
        await pageA.getByRole("button", { name: "Đăng xuất" }).waitFor({ timeout: 15_000 });
        await waitForApiStatus(
          pageA,
          "ACH-01/list-after-reload",
          (u) => u.includes("/api/v1/achievements"),
          "GET",
          200,
          () => pageA.getByRole("button", { name: "Ngân hàng thành tựu" }).click(),
        );
        await pageA.getByText(achTitle).first().waitFor({ timeout: 15_000 });

        await waitForApiStatus(
          pageA,
          "ACH-01/details",
          (u) => u.includes(`/api/v1/achievements/${metaAch.id}`),
          "GET",
          200,
          () => pageA.getByRole("button", { name: `Xem chi tiết thành tựu: ${metaTitle}` }).click(),
        );
        await pageA.locator('[role="dialog"]').getByText("Frontend Developer").first().waitFor({ timeout: 10_000 });
        const shotAchDetails = await captureScreenshot(pageA, "05-achievement-crud-details.png");

        // Sửa tiêu đề trên bản ghi có metadata và khẳng định PATCH chỉ gửi { title } và không ghi đè metadata ẩn.
        await pageA.locator('[role="dialog"]').getByRole("button", { name: "Sửa" }).click();
        await pageA.locator("#achievement-title").fill(metaUpdatedTitle);
        let capturedPatchBody = null;
        const captureAchPatch = (req) => {
          if (req.url().includes(`/api/v1/achievements/${metaAch.id}`) && req.method() === "PATCH") {
            capturedPatchBody = req.postDataJSON();
          }
        };
        pageA.on("request", captureAchPatch);
        await waitForApiStatus(
          pageA,
          "ACH-01/patch-metadata",
          (u) => u.includes(`/api/v1/achievements/${metaAch.id}`),
          "PATCH",
          200,
          () => pageA.getByRole("button", { name: "Lưu thay đổi" }).click(),
        );
        pageA.off("request", captureAchPatch);
        assertCondition(
          capturedPatchBody &&
            Object.keys(capturedPatchBody).length === 1 &&
            capturedPatchBody.title === metaUpdatedTitle,
          `PATCH body chứa trường ngoài ý muốn: ${JSON.stringify(capturedPatchBody)}`,
        );

        const getMetaCheckRes = await fetch(`${API_BASE_URL}/api/v1/achievements/${metaAch.id}`, {
          headers: { Authorization: `Bearer ${apiTokenA}` },
        });
        assertCondition(getMetaCheckRes.status === 200, "Không đọc lại được metadata achievement.");
        const metaAfterPatch = await getMetaCheckRes.json();
        assertCondition(
          metaAfterPatch.role === "Frontend Developer" &&
            metaAfterPatch.sourceType === "github" &&
            metaAfterPatch.githubRepoUrl === "https://github.com/octocat/Hello-World" &&
            metaAfterPatch.personalContribution === "Xây dựng luồng đăng nhập và kiểm thử tích hợp",
          "Metadata ẩn bị ghi đè sau PATCH tiêu đề.",
        );

        // Kiểm tra cách ly User B trên contextB khi Achievement A đang tồn tại (đợi hydrate + GET 200 của B).
        const pageB = contextB.pages()[0] ?? (await contextB.newPage());
        await waitForApiStatus(
          pageB,
          "ACH-01/dashboard-B-ready",
          (u) => u.endsWith("/api/v1/cvs"),
          "GET",
          200,
          () => pageB.goto(`${APP_BASE_URL}/cv-builder`, { waitUntil: "domcontentloaded" }),
        );
        await pageB.getByRole("button", { name: "Đăng xuất" }).waitFor({ timeout: 15_000 });
        await waitForApiStatus(
          pageB,
          "ACH-01/isolation-list-B",
          (u) => u.includes("/api/v1/achievements"),
          "GET",
          200,
          () => pageB.getByRole("button", { name: "Ngân hàng thành tựu" }).click(),
        );
        await pageB.getByText("Đang tải Achievement Library…").waitFor({ state: "detached", timeout: 10_000 }).catch(() => undefined);
        const bodyB = await pageB.locator("body").innerText();
        assertCondition(
          !bodyB.includes(achTitle) && !bodyB.includes(metaUpdatedTitle),
          "User B thấy thành tựu của User A.",
        );
        const crossAchRes = await fetch(`${API_BASE_URL}/api/v1/achievements/${metaAch.id}`, {
          headers: { Authorization: `Bearer ${apiTokenB}` },
        });
        assertCondition(crossAchRes.status === 404, `User B GET chi tiết achievement của A trả ${crossAchRes.status} thay vì 404.`);
        const shotIsolationAch = await captureScreenshot(pageB, "07b-account-isolation-achievements.png");

        // Chọn ach1 đưa vào CV mới và lưu CV thật xuống PostgreSQL.
        await pageA.goto(`${APP_BASE_URL}/cv-builder/new`, { waitUntil: "domcontentloaded" });
        await pageA.getByRole("button", { name: "Đăng xuất" }).waitFor({ timeout: 15_000 });
        await pageA.locator("#cv-full-name").waitFor({ timeout: 15_000 });
        await pageA.locator("#cv-full-name").fill(snapshotCvName);
        await waitForApiStatus(
          pageA,
          "ACH-01/picker-list",
          (u) => u.includes("/api/v1/achievements"),
          "GET",
          200,
          () => pageA.getByRole("button", { name: "Thêm từ ngân hàng thành tựu" }).click(),
        );
        await waitForApiStatus(
          pageA,
          "ACH-01/picker-detail",
          (u) => u.includes(`/api/v1/achievements/${ach1.id}`),
          "GET",
          200,
          () => pageA.locator('[role="dialog"]').getByRole("button", { name: new RegExp(achTitle) }).click(),
        );
        await pageA.locator('[role="dialog"]').getByRole("button", { name: "Thêm vào CV" }).click();

        const saveSnapshotCvRes = await waitForApiStatus(
          pageA,
          "ACH-01/save-snapshot-cv",
          (u) => u.endsWith("/api/v1/cvs"),
          "POST",
          201,
          () => pageA.getByRole("button", { name: "Lưu CV" }).click(),
        );
        const snapshotCv = await saveSnapshotCvRes.json();
        createdCvIds.add(snapshotCv.id);
        await pageA.waitForURL(new RegExp(`/cv-builder/${snapshotCv.id}$`), { timeout: 15_000 });

        // Quay về Achievement Library -> đợi Dashboard hydrate + GET /api/v1/cvs 200 rồi sửa và xóa ach1 gốc.
        await waitForApiStatus(
          pageA,
          "ACH-01/dashboard-A-ready-before-edit",
          (u) => u.endsWith("/api/v1/cvs"),
          "GET",
          200,
          () => pageA.goto(`${APP_BASE_URL}/cv-builder`, { waitUntil: "domcontentloaded" }),
        );
        await pageA.getByRole("button", { name: "Đăng xuất" }).waitFor({ timeout: 15_000 });
        await waitForApiStatus(
          pageA,
          "ACH-01/list-before-edit",
          (u) => u.includes("/api/v1/achievements"),
          "GET",
          200,
          () => pageA.getByRole("button", { name: "Ngân hàng thành tựu" }).click(),
        );

        const rowAch1 = pageA.locator('article[class*="achievementRow"]', { hasText: achTitle });
        await rowAch1.getByRole("button", { name: "Sửa" }).click();
        await pageA.locator("#achievement-title").fill(achUpdatedTitle);
        await waitForApiStatus(
          pageA,
          "ACH-01/patch-ach1",
          (u) => u.includes(`/api/v1/achievements/${ach1.id}`),
          "PATCH",
          200,
          () => pageA.getByRole("button", { name: "Lưu thay đổi" }).click(),
        );

        const rowAch1Edited = pageA.locator('article[class*="achievementRow"]', { hasText: achUpdatedTitle });
        await rowAch1Edited.waitFor({ timeout: 10_000 });
        await waitForApiStatus(
          pageA,
          "ACH-01/delete-ach1",
          (u) => u.includes(`/api/v1/achievements/${ach1.id}`),
          "DELETE",
          204,
          () => rowAch1Edited.getByRole("button", { name: "Xóa" }).click(),
        );
        await rowAch1Edited.waitFor({ state: "detached", timeout: 10_000 });
        createdAchievementIds.delete(ach1.id);
        recorder.results.cleanup.deletedAchievementIds.push(ach1.id);

        // Xóa luôn bản ghi metadata qua UI để hoàn tất CRUD delete.
        const rowMeta = pageA.locator('article[class*="achievementRow"]', { hasText: metaUpdatedTitle });
        await waitForApiStatus(
          pageA,
          "ACH-01/delete-meta",
          (u) => u.includes(`/api/v1/achievements/${metaAch.id}`),
          "DELETE",
          204,
          () => rowMeta.getByRole("button", { name: "Xóa" }).click(),
        );
        await rowMeta.waitFor({ state: "detached", timeout: 10_000 });
        createdAchievementIds.delete(metaAch.id);
        recorder.results.cleanup.deletedAchievementIds.push(metaAch.id);

        // Mở lại CV snapshot để khẳng định tiêu đề và mô tả giữ nguyên bản gốc bất chấp sửa/xóa thư viện.
        await waitForApiStatus(
          pageA,
          "ACH-01/reopen-snapshot-cv",
          (u) => u.endsWith(`/api/v1/cvs/${snapshotCv.id}`),
          "GET",
          200,
          () => pageA.goto(`${APP_BASE_URL}/cv-builder/${snapshotCv.id}`, { waitUntil: "domcontentloaded" }),
        );
        await pageA.locator('input[id^="achievement-title-"]').first().waitFor({ timeout: 10_000 });

        const snapTitle = await pageA.locator('input[id^="achievement-title-"]').first().inputValue();
        const snapDesc = await pageA.locator('textarea[id^="achievement-description-"]').first().inputValue();
        assertCondition(snapTitle === achTitle, `Snapshot title đổi theo thư viện gốc: ${snapTitle}`);
        assertCondition(snapDesc === achDesc, "Snapshot description không giữ nguyên giá trị lúc chọn.");
        await pageA.locator('input[id^="achievement-title-"]').first().scrollIntoViewIfNeeded();
        const shotSnapshot = await captureScreenshot(pageA, "06-achievement-snapshot-independence.png");

        // Xóa CV snapshot qua Dashboard.
        await waitForApiStatus(
          pageA,
          "ACH-01/list-before-delete-cv",
          (u) => u.endsWith("/api/v1/cvs"),
          "GET",
          200,
          () => pageA.goto(`${APP_BASE_URL}/cv-builder`, { waitUntil: "domcontentloaded" }),
        );
        const snapCard = pageA.locator('article[class*="dashboardCard"]', { hasText: snapshotCvName });
        await snapCard.waitFor({ timeout: 15_000 });
        await waitForApiStatus(
          pageA,
          "ACH-01/delete-snapshot-cv",
          (u) => u.endsWith(`/api/v1/cvs/${snapshotCv.id}`),
          "DELETE",
          204,
          () => snapCard.getByRole("button", { name: "Xóa CV" }).click(),
        );
        await snapCard.waitFor({ state: "detached", timeout: 15_000 });
        createdCvIds.delete(snapshotCv.id);
        recorder.results.cleanup.deletedCvIds.push(snapshotCv.id);

        await contextB.close();
        contextB = null;

        return {
          details: "Achievement CRUD thật, PATCH giữ nguyên metadata ẩn, cách ly B sau GET 200 và Snapshot độc lập đều đạt.",
          screenshots: [shotAchDetails, shotIsolationAch, shotSnapshot],
        };
      },
    );
    }

    // -------------------------------------------------------------------------
    // MỤC 7: GitHub Import thật (repo công khai, URL sai, repo không tồn tại, BR-CV-06)
    // -------------------------------------------------------------------------
    if (RUN_GITHUB_SECTION) {
    await runStep(
      recorder,
      "GITHUB-01",
      "GitHub Import thật: URL sai, repo 404, repo công khai octocat/Hello-World và kiểm tra BR-CV-06",
      async () => {
        await pageA.goto(`${APP_BASE_URL}/cv-builder/new`, { waitUntil: "domcontentloaded" });
        await pageA.getByRole("button", { name: "Đăng xuất" }).waitFor({ timeout: 15_000 });
        await pageA.getByRole("button", { name: "Nhập từ GitHub" }).waitFor({ timeout: 15_000 });
        await pageA.getByRole("button", { name: "Nhập từ GitHub" }).click();

        const dialog = pageA.locator('[role="dialog"]');
        await dialog.waitFor({ timeout: 10_000 });

        const mockToggle = dialog.getByRole("checkbox", { name: /Dùng fixture MOCK/ });
        assertCondition(!(await mockToggle.isChecked()), "Chế độ mock Development không được bật khi nghiệm thu thật.");

        // 1. URL không hợp lệ (subpath issue) -> báo lỗi client, tuyệt đối không gọi api.github.com.
        let invalidUrlGithubRequests = 0;
        const watchInvalidGithub = (req) => {
          if (req.url().includes("api.github.com")) {
            invalidUrlGithubRequests += 1;
          }
        };
        pageA.on("request", watchInvalidGithub);
        await dialog.locator("#github-project-url").fill("https://github.com/octocat/Hello-World/issues/1");
        await dialog.getByRole("button", { name: "Lấy thông tin" }).click();
        await dialog.getByText(/Hãy nhập URL HTTPS dạng github\.com\/owner\/repository/).first().waitFor({ timeout: 5_000 });
        await pageA.waitForTimeout(200);
        pageA.off("request", watchInvalidGithub);
        assertCondition(invalidUrlGithubRequests === 0, "URL không hợp lệ vẫn phát request tới api.github.com.");

        // 2. Repository không tồn tại -> GitHub trả 404 -> hiển thị lỗi thân thiện.
        const notFoundUrl = "https://github.com/hireus-qa-nonexistent-98765/hireus-qa-missing-repo-98765";
        const gh404Promise = pageA.waitForResponse(
          (res) => res.url().includes("api.github.com/repos/hireus-qa-nonexistent-98765") && res.status() === 404,
          { timeout: 20_000 },
        );
        await dialog.locator("#github-project-url").fill(notFoundUrl);
        await dialog.getByRole("button", { name: "Lấy thông tin" }).click();
        await gh404Promise;
        await dialog
          .getByText("Không tìm thấy repository công khai này hoặc repository không thể truy cập.")
          .first()
          .waitFor({ timeout: 10_000 });

        // 3. Repository công khai thật: octocat/Hello-World.
        const ghOkPromise = pageA.waitForResponse(
          (res) => res.url() === "https://api.github.com/repos/octocat/Hello-World" && res.status() === 200,
          { timeout: 20_000 },
        );
        await dialog.locator("#github-project-url").fill("https://github.com/octocat/Hello-World");
        await dialog.getByRole("button", { name: "Lấy thông tin" }).click();
        await ghOkPromise;

        const draftNameInput = dialog.getByLabel("Tên dự án");
        const draftTechInput = dialog.getByLabel("Công nghệ bạn đã sử dụng");
        const draftContributionInput = dialog.getByLabel("Vai trò và đóng góp cá nhân");
        const confirmCheckbox = dialog.getByRole("checkbox", { name: /Tôi đã kiểm tra bản nháp/ });
        const addProjectBtn = dialog.getByRole("button", { name: "Thêm vào CV" });

        await draftNameInput.waitFor({ timeout: 10_000 });
        assertCondition((await draftNameInput.inputValue()) === "Hello-World", "Tên dự án draft không khớp tên repo.");
        assertCondition((await draftTechInput.inputValue()) === "", "BR-CV-06: Tự điền công nghệ khi người dùng chưa nhập.");
        assertCondition(
          (await draftContributionInput.inputValue()) === "",
          "BR-CV-06: Tự biến README hoặc mô tả repo thành đóng góp cá nhân.",
        );
        assertCondition(await confirmCheckbox.isDisabled(), "Checkbox xác nhận phải disabled khi đóng góp cá nhân còn trống.");
        assertCondition(await addProjectBtn.isDisabled(), "Nút Thêm vào CV phải disabled khi chưa có xác nhận đóng góp.");

        await draftContributionInput.scrollIntoViewIfNeeded();
        const shotGithub = await captureScreenshot(pageA, "09-github-import-br-cv-06.png");

        // Điền đóng góp cá nhân và chỉ cho thêm sau khi tick xác nhận.
        const verifiedContribution = "Thực hành kiểm thử tích hợp API GitHub công khai vào CV Builder.";
        await draftContributionInput.fill(verifiedContribution);
        assertCondition(await addProjectBtn.isDisabled(), "Nút Thêm vào CV phải disabled khi chưa tick checkbox xác nhận.");
        await confirmCheckbox.check();
        assertCondition(!(await addProjectBtn.isDisabled()), "Nút Thêm vào CV vẫn khóa sau khi xác nhận.");
        await addProjectBtn.click();

        assertCondition((await pageA.locator('input[id^="project-name-"]').first().inputValue()) === "Hello-World", "Không thêm được dự án GitHub vào CV.");
        assertCondition(
          (await pageA.locator('textarea[id^="project-description-"]').first().inputValue()) === verifiedContribution,
          "Mô tả dự án sau GitHub Import không khớp phần đóng góp người dùng tự nhập.",
        );

        return {
          details: "Đã kiểm tra URL sai (0 request mạng), repo 404, octocat/Hello-World thật và BR-CV-06 không tự biến README thành đóng góp cá nhân.",
          screenshots: [shotGithub],
        };
      },
    );
    }
  } finally {
        // -------------------------------------------------------------------------
        // Cleanup bắt buộc: dọn sạch mọi CV/Achievement UUID của phiên kiểm thử và khôi phục Profile User A
        // -------------------------------------------------------------------------
    for (const targetCvId of createdCvIds) {
      let deleted = false;
      for (let attempt = 1; attempt <= 3 && !deleted; attempt += 1) {
        try {
          const res = await fetch(`${API_BASE_URL}/api/v1/cvs/${targetCvId}`, {
            method: "DELETE",
            headers: { Authorization: `Bearer ${apiTokenA}` },
          });
          if (res.status === 204 || res.status === 404) {
            const checkRes = await fetch(`${API_BASE_URL}/api/v1/cvs/${targetCvId}`, {
              headers: { Authorization: `Bearer ${apiTokenA}` },
            });
            if (checkRes.status !== 404) {
              recorder.results.cleanup.residualErrors.push(`CV ${targetCvId} sau DELETE GET trả ${checkRes.status}`);
            } else {
              recorder.results.cleanup.verifiedDeletedCvs.push({
                id: targetCvId,
                scenario: "finally-cleanup",
                deleteStatus: res.status,
                postDeleteGetStatus: checkRes.status,
              });
            }
            if (res.status === 204 && !recorder.results.cleanup.deletedCvIds.includes(targetCvId)) {
              recorder.results.cleanup.deletedCvIds.push(targetCvId);
            }
            deleted = true;
          } else if (attempt === 3) {
            recorder.results.cleanup.residualErrors.push(`CV ${targetCvId} DELETE trả ${res.status}`);
          } else {
            await new Promise((resolve) => setTimeout(resolve, 1500));
          }
        } catch (err) {
          if (attempt === 3) {
            recorder.results.cleanup.residualErrors.push(`CV ${targetCvId}: ${err instanceof Error ? err.message : String(err)}`);
          } else {
            await new Promise((resolve) => setTimeout(resolve, 1500));
          }
        }
      }
    }

    for (const achId of createdAchievementIds) {
      let deleted = false;
      for (let attempt = 1; attempt <= 3 && !deleted; attempt += 1) {
        try {
          const res = await fetch(`${API_BASE_URL}/api/v1/achievements/${achId}`, {
            method: "DELETE",
            headers: { Authorization: `Bearer ${apiTokenA}` },
          });
          if (res.status === 204 || res.status === 404) {
            if (res.status === 204 && !recorder.results.cleanup.deletedAchievementIds.includes(achId)) {
              recorder.results.cleanup.deletedAchievementIds.push(achId);
            }
            deleted = true;
          } else if (attempt === 3) {
            recorder.results.cleanup.residualErrors.push(`Achievement ${achId} DELETE trả ${res.status}`);
          } else {
            await new Promise((resolve) => setTimeout(resolve, 1500));
          }
        } catch (err) {
          if (attempt === 3) {
            recorder.results.cleanup.residualErrors.push(`Achievement ${achId}: ${err instanceof Error ? err.message : String(err)}`);
          } else {
            await new Promise((resolve) => setTimeout(resolve, 1500));
          }
        }
      }
    }

    if (profileMutated && originalProfileA) {
      try {
        const restoreRes = await fetch(`${API_BASE_URL}/api/v1/me/profile`, {
          method: "PATCH",
          headers: {
            Authorization: `Bearer ${apiTokenA}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            fullName: originalProfileA.fullName ?? null,
            phone: originalProfileA.phone ?? null,
          }),
        });
        const verifyRestoreRes = await fetch(`${API_BASE_URL}/api/v1/me/profile`, {
          headers: { Authorization: `Bearer ${apiTokenA}` },
        });
        const restored = await verifyRestoreRes.json().catch(() => null);
        if (
          restoreRes.status === 200 &&
          restored &&
          restored.fullName === originalProfileA.fullName &&
          restored.phone === originalProfileA.phone
        ) {
          recorder.results.cleanup.profileRestored = true;
        } else {
          recorder.results.cleanup.residualErrors.push(
            `Khôi phục Profile chưa khớp (${restoreRes.status}): ${JSON.stringify(restored)}`,
          );
        }
      } catch (err) {
        recorder.results.cleanup.residualErrors.push(`Restore Profile: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    // Kiểm tra mọi section đã yêu cầu đều có kết quả thực thi; nếu thiếu ghi NOT RUN và đặt exitCode = 1.
    const requiredIds = [];
    if (RUN_CORE_SECTION) {
      requiredIds.push("AUTH-01", "AUTH-02", "PROFILE-01", "CV-01", "PROFILE-02", "CV-02", "SEEKERBOT-01");
    }
    if (RUN_ISOLATION_SECTION) {
      requiredIds.push("ISOLATION-CV-01");
    }
    if (RUN_CONFLICT_SECTION) {
      requiredIds.push("CV-CONFLICT-409");
    }
    if (RUN_ACH_SECTION) {
      requiredIds.push("ACH-01");
    }
    if (RUN_GITHUB_SECTION) {
      requiredIds.push("GITHUB-01");
    }

    for (const expectedId of requiredIds) {
      if (!recorder.results.cases.some((c) => c.id === expectedId)) {
        recorder.recordCase(
          expectedId,
          `Bắt buộc cho section ${ONLY_SECTIONS}`,
          "NOT RUN",
          "Kịch bản bắt buộc chưa được thực thi hết do lỗi ở bước trước.",
        );
      }
    }

    const hasBadCase = recorder.results.cases.some(
      (c) =>
        c.status === "FAIL" ||
        c.status === "NOT RUN" ||
        (c.status === "BLOCKED" && c.id === "CV-CONFLICT-409" && MIGRATION_004B_APPLIED),
    );
    const finalExitCode = hasBadCase || recorder.results.cleanup.residualErrors.length > 0 ? 1 : 0;
    if (finalExitCode !== 0) {
      process.exitCode = finalExitCode;
    }

    recorder.finalize(finalExitCode);
    passwordA = "";
    passwordB = "";
    await contextGuest?.close().catch(() => undefined);
    await contextA2?.close().catch(() => undefined);
    await contextB?.close().catch(() => undefined);
    await contextA?.close().catch(() => undefined);
    await browser.close();
  }
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`[STAGE-9.5-REAL] LỖI: ${message}`);
  try {
    appendFileSync(LOG_PATH, `${new Date().toISOString()} [FATAL] ${message}\n`, "utf8");
  } catch {
    // Bỏ qua nếu thư mục log chưa được tạo.
  }
  process.exit(1);
});

