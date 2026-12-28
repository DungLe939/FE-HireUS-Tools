/**
 * Kịch bản kiểm thử trình duyệt thật cho TC-CV-01 (lưu CV theo tài khoản Supabase + PostgreSQL).
 * Chỉ thực thi khi biến môi trường TC_CV_01_ALLOW_REAL_RUN=true sau khi database owner áp dụng
 * migration 003 và 004 trên Supabase remote.
 */

import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";

const ALLOW_REAL_RUN = process.env.TC_CV_01_ALLOW_REAL_RUN === "true";
const APP_BASE_URL = (process.env.TC_CV_01_APP_URL ?? "http://localhost:3000").replace(/\/+$/, "");
const EDGE_PATH =
  process.env.EDGE_EXECUTABLE_PATH ??
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const PLAYWRIGHT_CORE_PATH =
  process.env.PLAYWRIGHT_CORE_PATH ??
  "D:/Backend/output/pa4-run/tooling/node_modules/playwright-core/index.mjs";

// Đọc chuỗi không che cho email qua terminal.
async function promptText(label) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(label, (answer) => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

// Đọc mật khẩu ẩn khỏi terminal, khôi phục rawMode và tạm dừng stdin để tiến trình thoát sạch.
async function promptHidden(label) {
  const stdin = process.stdin;
  const stdout = process.stdout;
  if (!stdin.isTTY || !stdout.isTTY || typeof stdin.setRawMode !== "function") {
    return promptText(label);
  }
  return new Promise((resolve, reject) => {
    const previousRawMode = stdin.isRaw;
    stdout.write(label);
    let value = "";
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");

    // Khôi phục trạng thái TTY và gỡ listener trước khi kết thúc nhập mật khẩu.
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
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n" || ch === "\u0004") {
          finish(null);
          return;
        }
        if (ch === "\u0003") {
          finish(new Error("[TC-CV-01-REAL] Đã hủy nhập mật khẩu."));
          return;
        }
        if (ch === "\b" || ch === "\x7f") {
          if (value) {
            value = Array.from(value).slice(0, -1).join("");
            stdout.write("\b \b");
          }
          continue;
        }
        if (ch >= " " && ch !== "\x7f") {
          value += ch;
          stdout.write("*");
        }
      }
    };
    stdin.on("data", onData);
  });
}

// Khẳng định điều kiện kiểm thử và ném lỗi rõ bước thất bại.
function assertCondition(condition, message) {
  if (!condition) {
    throw new Error(`[TC-CV-01-REAL] FAIL: ${message}`);
  }
}

// Thực hiện đăng nhập qua trang /login bằng tài khoản Supabase thật.
async function signInOnPage(page, email, password) {
  await page.goto(`${APP_BASE_URL}/login?next=/cv-builder`, { waitUntil: "networkidle" });
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(password);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL(/\/cv-builder/, { timeout: 20_000 });
}

async function main() {
  if (!ALLOW_REAL_RUN) {
    console.log(
      [
        "[TC-CV-01-REAL] CHƯA CHẠY (an toàn mặc định).",
        "Chỉ chạy sau khi database owner áp dụng migration 003 và 004 trên Supabase remote.",
        "Lệnh chạy:",
        "  $env:TC_CV_01_ALLOW_REAL_RUN='true'; node scripts/verify-tc-cv-01-real.mjs",
      ].join("\n"),
    );
    return;
  }

  const { chromium } = await import(pathToFileURL(PLAYWRIGHT_CORE_PATH).href);
  const emailA = await promptText("Email tài khoản test A: ");
  let passwordA = await promptHidden("Mật khẩu tài khoản test A: ");
  const emailB = await promptText("Email tài khoản test B: ");
  let passwordB = await promptHidden("Mật khẩu tài khoản test B: ");
  assertCondition(emailA && passwordA && emailB && passwordB, "Thiếu thông tin tài khoản kiểm thử.");
  assertCondition(emailA !== emailB, "Tài khoản A và B phải khác nhau.");

  const markerTitle = `QA TC-CV-01 ${Date.now()}`;
  const markerProject = `Dự án xác minh persistence ${Date.now()}`;

  const browser = await chromium.launch({
    executablePath: EDGE_PATH,
    headless: false,
  });

  let savedCvPath = "";
  let cleanedUp = false;

  try {
    // 1. User A đăng nhập, tạo CV mới và lưu thật lên PostgreSQL qua Backend.
    const contextA = await browser.newContext({ viewport: { width: 1512, height: 1035 } });
    const pageA = await contextA.newPage();
    await signInOnPage(pageA, emailA, passwordA);

    await pageA.goto(`${APP_BASE_URL}/cv-builder/new`, { waitUntil: "networkidle" });
    await pageA.locator("#cv-full-name").fill(markerTitle);
    await pageA.getByRole("button", { name: "Thêm dự án" }).click();
    await pageA.locator('input[id^="project-name-"]').last().fill(markerProject);

    const createResponsePromise = pageA.waitForResponse(
      (res) => res.url().includes("/api/v1/cvs") && res.request().method() === "POST",
    );
    await pageA.getByRole("button", { name: "Lưu CV" }).click();
    const createResponse = await createResponsePromise;
    assertCondition(createResponse.status() === 201, `POST /api/v1/cvs trả ${createResponse.status()} thay vì 201.`);

    await pageA.waitForURL(/\/cv-builder\/[0-9a-f-]{36}$/i, { timeout: 20_000 });
    savedCvPath = new URL(pageA.url()).pathname;
    console.log(`[TC-CV-01-REAL] Đã lưu CV User A tại: ${savedCvPath}`);

    // 2. Reload trang xác nhận dữ liệu tải lại từ Backend.
    await pageA.reload({ waitUntil: "networkidle" });
    const fullNameValue = await pageA.locator("#cv-full-name").inputValue();
    assertCondition(fullNameValue === markerTitle, "Không khôi phục đúng họ tên sau reload.");

    // 3. Đăng xuất User A.
    await pageA.getByRole("button", { name: "Đăng xuất" }).click();
    await pageA.waitForURL(/\/login/, { timeout: 15_000 });
    await contextA.close();

    // 4. Mở browser context mới hoàn toàn, đăng nhập lại User A và mở đúng CV đã lưu.
    const contextA2 = await browser.newContext({ viewport: { width: 1512, height: 1035 } });
    const pageA2 = await contextA2.newPage();
    await signInOnPage(pageA2, emailA, passwordA);
    await pageA2.goto(`${APP_BASE_URL}${savedCvPath}`, { waitUntil: "networkidle" });
    const reloadedInNewBrowser = await pageA2.locator("#cv-full-name").inputValue();
    assertCondition(
      reloadedInNewBrowser === markerTitle,
      "Không khôi phục đúng CV khi đăng nhập lại ở trình duyệt/context khác.",
    );
    await contextA2.close();

    // 5. User B đăng nhập và xác nhận GET /api/v1/cvs 200 trước khi khẳng định cách ly Dashboard + 404 detail.
    const contextB = await browser.newContext({ viewport: { width: 1512, height: 1035 } });
    const pageB = await contextB.newPage();
    const listResponseBPromise = pageB.waitForResponse(
      (res) => res.url().endsWith("/api/v1/cvs") && res.request().method() === "GET" && res.status() === 200,
    );
    await signInOnPage(pageB, emailB, passwordB);
    await listResponseBPromise;
    await pageB.getByText("Đang tải danh sách CV…").waitFor({ state: "detached", timeout: 10_000 }).catch(() => undefined);

    const dashboardTextB = await pageB.locator("body").innerText();
    assertCondition(!dashboardTextB.includes(markerTitle), "Dashboard của User B bị lộ CV của User A.");

    const detailResponseBPromise = pageB.waitForResponse(
      (res) => res.url().includes(savedCvPath.replace("/cv-builder/", "/api/v1/cvs/")) && res.request().method() === "GET",
    );
    await pageB.goto(`${APP_BASE_URL}${savedCvPath}`, { waitUntil: "networkidle" });
    const detailResponseB = await detailResponseBPromise;
    assertCondition(
      detailResponseB.status() === 404,
      `User B mở URL CV của User A nhưng Backend trả ${detailResponseB.status()} thay vì 404.`,
    );
    const detailTextB = await pageB.locator("body").innerText();
    assertCondition(!detailTextB.includes(markerProject), "User B mở được nội dung CV của User A.");
    await contextB.close();

    // 6. User A đăng nhập lại và dọn sạch CV kiểm thử vừa tạo trên Dashboard.
    const contextCleanup = await browser.newContext({ viewport: { width: 1512, height: 1035 } });
    const pageCleanup = await contextCleanup.newPage();
    pageCleanup.on("dialog", (dialog) => dialog.accept());
    const listResponseCleanupPromise = pageCleanup.waitForResponse(
      (res) => res.url().endsWith("/api/v1/cvs") && res.request().method() === "GET" && res.status() === 200,
    );
    await signInOnPage(pageCleanup, emailA, passwordA);
    await listResponseCleanupPromise;
    const targetCard = pageCleanup.locator('article[class*="dashboardCard"]', { hasText: markerTitle });
    const deletePromise = pageCleanup.waitForResponse(
      (res) => res.url().includes("/api/v1/cvs/") && res.request().method() === "DELETE",
    );
    await targetCard.getByRole("button", { name: "Xóa CV" }).click();
    const deleteResponse = await deletePromise;
    assertCondition(deleteResponse.status() === 204, `DELETE CV trả ${deleteResponse.status()} thay vì 204.`);
    await targetCard.waitFor({ state: "detached", timeout: 15_000 });
    cleanedUp = true;
    await contextCleanup.close();

    console.log("[TC-CV-01-REAL] PASS: Lưu thật, mở lại khác trình duyệt, cách ly 2 tài khoản và dọn sạch dữ liệu test.");
  } finally {
    // Dọn phòng hờ nếu script lỗi giữa chừng sau khi đã tạo CV của User A.
    if (savedCvPath && !cleanedUp) {
      try {
        const fallbackContext = await browser.newContext({ viewport: { width: 1512, height: 1035 } });
        const fallbackPage = await fallbackContext.newPage();
        fallbackPage.on("dialog", (dialog) => dialog.accept());
        await signInOnPage(fallbackPage, emailA, passwordA);
        await fallbackPage.goto(`${APP_BASE_URL}/cv-builder`, { waitUntil: "networkidle" });
        const card = fallbackPage.locator('article[class*="dashboardCard"]', { hasText: markerTitle });
        if ((await card.count()) > 0) {
          await card.getByRole("button", { name: "Xóa CV" }).click();
          await card.waitFor({ state: "detached", timeout: 15_000 });
        }
        await fallbackContext.close();
      } catch {
        console.warn(`[TC-CV-01-REAL] Cảnh báo cleanup: hãy kiểm tra và xóa thủ công CV ${savedCvPath} nếu còn tồn tại.`);
      }
    }
    passwordA = "";
    passwordB = "";
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
