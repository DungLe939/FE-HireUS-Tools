/**
 * Kịch bản nghiệm thu trình duyệt thật cho Achievement Library sau khi DB owner áp dụng migration 003 và 004.
 * Mặc định CHỈ in hướng dẫn và thoát an toàn (không gọi Supabase/Backend thật).
 * Chỉ chạy thật khi bật ACHIEVEMENT_REAL_RUN=true và có 2 tài khoản test chuyên dụng.
 */

import { readFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";

const ALLOW_REAL_RUN = process.env.ACHIEVEMENT_REAL_RUN === "true";
const APP_BASE_URL = (process.env.ACHIEVEMENT_APP_URL ?? "http://localhost:3000").replace(/\/+$/, "");
const API_BASE_URL = (process.env.ACHIEVEMENT_API_BASE_URL ?? "http://localhost:3001").replace(/\/+$/, "");
const EDGE_PATH =
  process.env.EDGE_EXECUTABLE_PATH ??
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const PLAYWRIGHT_CORE_PATH =
  process.env.PLAYWRIGHT_CORE_PATH ??
  "D:/Backend/output/pa4-run/tooling/node_modules/playwright-core/index.mjs";

// Đọc cấu hình Supabase công khai từ .env.local mà không in hoặc lưu giá trị nhạy cảm.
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

// Đọc email tài khoản test từ terminal.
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

    // Khôi phục trạng thái terminal trước khi hoàn tất hoặc hủy nhập.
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
          finish(new Error("[ACHIEVEMENT-REAL] Đã hủy nhập mật khẩu."));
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

// Khẳng định điều kiện kiểm thử và báo lỗi rõ bước không đạt.
function assertCondition(condition, message) {
  if (!condition) {
    throw new Error(`[ACHIEVEMENT-REAL] FAIL: ${message}`);
  }
}

// Lấy access token Supabase Auth cho thao tác kiểm tra metadata và cleanup try/finally.
async function fetchAccessToken(supabaseUrl, publishableKey, email, password) {
  const response = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: {
      apikey: publishableKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ email, password }),
  });
  assertCondition(response.ok, `Đăng nhập Supabase token grant thất bại (${response.status}).`);
  const payload = await response.json();
  assertCondition(typeof payload?.access_token === "string", "Không nhận được access token hợp lệ.");
  return payload.access_token;
}

// Đăng nhập tài khoản Supabase thật thông qua trang /login của Frontend.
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
        "[ACHIEVEMENT-REAL] CHƯA CHẠY (an toàn mặc định).",
        "Chỉ chạy sau khi database owner áp dụng migration 003 và 004 trên Supabase remote và Backend đang chạy.",
        "Lệnh chạy:",
        "  $env:ACHIEVEMENT_REAL_RUN='true'; node scripts/verify-achievement-browser-real.mjs",
      ].join("\n"),
    );
    return;
  }

  const { supabaseUrl, publishableKey } = loadPublicSupabaseConfig();
  assertCondition(supabaseUrl && publishableKey, "Thiếu cấu hình NEXT_PUBLIC_SUPABASE_* trong .env.local.");

  const { chromium } = await import(pathToFileURL(PLAYWRIGHT_CORE_PATH).href);
  const emailA = await promptText("Email tài khoản test A: ");
  let passwordA = await promptHidden("Mật khẩu tài khoản test A: ");
  const emailB = await promptText("Email tài khoản test B: ");
  let passwordB = await promptHidden("Mật khẩu tài khoản test B: ");
  assertCondition(emailA && passwordA && emailB && passwordB, "Thiếu thông tin tài khoản kiểm thử.");
  assertCondition(emailA !== emailB, "Hai tài khoản test A và B phải khác nhau.");

  const tokenA = await fetchAccessToken(supabaseUrl, publishableKey, emailA, passwordA);
  const tokenB = await fetchAccessToken(supabaseUrl, publishableKey, emailB, passwordB);

  const stamp = Date.now();
  const initialTitle = `QA Achievement ${stamp}`;
  const updatedTitle = `${initialTitle} (Đã sửa)`;
  const initialDescription = "Đóng góp thực tế được xác minh trên Supabase.";
  const metaTitle = `QA Metadata Achievement ${stamp}`;
  const metaUpdatedTitle = `${metaTitle} (Sửa tiêu đề)`;
  const cvTitle = `QA Snapshot CV ${stamp}`;

  const createdAchievementIds = new Set();
  const createdCvIds = new Set();

  const browser = await chromium.launch({
    executablePath: EDGE_PATH,
    headless: false,
  });

  try {
    // Seed 1 bản ghi có đầy đủ metadata ẩn để kiểm tra PATCH từ UI không ghi đè metadata.
    const metaCreateRes = await fetch(`${API_BASE_URL}/api/v1/achievements`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${tokenA}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        title: metaTitle,
        description: "Bản ghi có metadata để kiểm tra bảo toàn khi PATCH.",
        itemType: "project",
        sourceType: "github",
        githubRepoUrl: "https://github.com/octocat/Hello-World",
        role: "Frontend Developer",
        techStack: ["React", "TypeScript"],
        personalContribution: "Thiết kế giao diện và kiểm thử tích hợp",
        startDate: "2026-01-01",
        endDate: "2026-06-01",
      }),
    });
    assertCondition(metaCreateRes.status === 201, `Seed metadata achievement thất bại (${metaCreateRes.status}).`);
    const metaRecord = await metaCreateRes.json();
    createdAchievementIds.add(metaRecord.id);

    // 1. Tài khoản A đăng nhập -> mở tab Ngân hàng thành tựu -> tạo, xem chi tiết, sửa giữ metadata, đưa vào CV -> sửa & xóa gốc.
    const contextA = await browser.newContext({ viewport: { width: 1512, height: 1035 } });
    const pageA = await contextA.newPage();
    pageA.on("dialog", (dialog) => dialog.accept());

    await signInOnPage(pageA, emailA, passwordA);
    const listAPromise = pageA.waitForResponse(
      (res) => res.url().includes("/api/v1/achievements") && res.request().method() === "GET" && res.status() === 200,
    );
    await pageA.getByRole("button", { name: "Ngân hàng thành tựu" }).click();
    await listAPromise;

    // Tạo thành tựu qua UI và lưu UUID để dọn sạch trong try/finally.
    await pageA.getByRole("button", { name: "Thêm thành tựu" }).first().click();
    await pageA.locator("#achievement-title").fill(initialTitle);
    await pageA.locator("#achievement-description").fill(initialDescription);
    const createUiPromise = pageA.waitForResponse(
      (res) => res.url().endsWith("/api/v1/achievements") && res.request().method() === "POST",
    );
    await pageA.getByRole("button", { name: "Lưu thành tựu" }).click();
    const createUiRes = await createUiPromise;
    assertCondition(createUiRes.status() === 201, `POST /api/v1/achievements trả ${createUiRes.status()}.`);
    const createdAch = await createUiRes.json();
    createdAchievementIds.add(createdAch.id);
    await pageA.getByText(initialTitle).waitFor({ timeout: 15_000 });

    // Tải lại trang xác minh thành tựu bền vững trên PostgreSQL và mở modal chi tiết.
    await pageA.reload({ waitUntil: "networkidle" });
    const listAfterReloadPromise = pageA.waitForResponse(
      (res) => res.url().includes("/api/v1/achievements") && res.request().method() === "GET" && res.status() === 200,
    );
    await pageA.getByRole("button", { name: "Ngân hàng thành tựu" }).click();
    await listAfterReloadPromise;
    await pageA.getByText(initialTitle).waitFor({ timeout: 15_000 });

    const detailPromise = pageA.waitForResponse(
      (res) => res.url().includes(`/api/v1/achievements/${metaRecord.id}`) && res.request().method() === "GET",
    );
    await pageA.getByRole("button", { name: `Xem chi tiết thành tựu: ${metaTitle}` }).click();
    const detailRes = await detailPromise;
    assertCondition(detailRes.status() === 200, `GET chi tiết achievement trả ${detailRes.status()}.`);
    await pageA.getByText("Frontend Developer").waitFor({ timeout: 10_000 });

    // Bấm Sửa từ chi tiết, chỉ sửa tiêu đề và kiểm tra metadata ẩn không bị ghi đè.
    await pageA.locator('[role="dialog"]').getByRole("button", { name: "Sửa" }).click();
    await pageA.locator("#achievement-title").fill(metaUpdatedTitle);
    const patchMetaPromise = pageA.waitForResponse(
      (res) => res.url().includes(`/api/v1/achievements/${metaRecord.id}`) && res.request().method() === "PATCH",
    );
    await pageA.getByRole("button", { name: "Lưu thay đổi" }).click();
    const patchMetaRes = await patchMetaPromise;
    assertCondition(patchMetaRes.status() === 200, `PATCH achievement metadata trả ${patchMetaRes.status()}.`);
    const verifyMetaRes = await fetch(`${API_BASE_URL}/api/v1/achievements/${metaRecord.id}`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assertCondition(verifyMetaRes.status === 200, "Không đọc lại được bản ghi metadata sau PATCH.");
    const verifiedMeta = await verifyMetaRes.json();
    assertCondition(
      verifiedMeta.title === metaUpdatedTitle &&
        verifiedMeta.role === "Frontend Developer" &&
        verifiedMeta.sourceType === "github" &&
        verifiedMeta.personalContribution === "Thiết kế giao diện và kiểm thử tích hợp",
      "PATCH tiêu đề trên UI đã làm mất hoặc thay đổi metadata ẩn.",
    );

    // Chọn thành tựu đưa vào CV mới và lưu CV xuống PostgreSQL.
    await pageA.goto(`${APP_BASE_URL}/cv-builder/new`, { waitUntil: "networkidle" });
    await pageA.locator("#cv-full-name").fill(cvTitle);
    const pickerListPromise = pageA.waitForResponse(
      (res) => res.url().endsWith("/api/v1/achievements") && res.request().method() === "GET" && res.status() === 200,
    );
    await pageA.getByRole("button", { name: "Thêm từ ngân hàng thành tựu" }).click();
    await pickerListPromise;
    const pickerGetPromise = pageA.waitForResponse(
      (res) => res.url().includes(`/api/v1/achievements/${createdAch.id}`) && res.request().method() === "GET" && res.status() === 200,
    );
    await pageA.getByRole("button", { name: new RegExp(initialTitle) }).click();
    await pickerGetPromise;
    await pageA.getByRole("button", { name: "Thêm vào CV" }).click();

    const createCvPromise = pageA.waitForResponse(
      (res) => res.url().endsWith("/api/v1/cvs") && res.request().method() === "POST",
    );
    await pageA.getByRole("button", { name: "Lưu CV" }).click();
    const createCvRes = await createCvPromise;
    assertCondition(createCvRes.status() === 201, `Lưu CV snapshot trả ${createCvRes.status()}.`);
    const createdCv = await createCvRes.json();
    createdCvIds.add(createdCv.id);
    await pageA.waitForURL(/\/cv-builder\/[0-9a-f-]{36}$/i, { timeout: 20_000 });
    const savedCvPath = new URL(pageA.url()).pathname;

    // 2. Trong khi User A vẫn còn bản ghi metadata, User B đăng nhập và xác nhận GET 200 cách ly hoàn toàn.
    const contextB = await browser.newContext({ viewport: { width: 1512, height: 1035 } });
    const pageB = await contextB.newPage();
    await signInOnPage(pageB, emailB, passwordB);
    const listBPromise = pageB.waitForResponse(
      (res) => res.url().includes("/api/v1/achievements") && res.request().method() === "GET" && res.status() === 200,
    );
    await pageB.getByRole("button", { name: "Ngân hàng thành tựu" }).click();
    await listBPromise;
    await pageB.getByText("Đang tải Achievement Library…").waitFor({ state: "detached", timeout: 10_000 }).catch(() => undefined);
    const bodyB = await pageB.locator("body").innerText();
    assertCondition(
      !bodyB.includes(initialTitle) && !bodyB.includes(metaUpdatedTitle),
      "User B thấy dữ liệu Achievement của User A.",
    );
    const crossGetRes = await fetch(`${API_BASE_URL}/api/v1/achievements/${metaRecord.id}`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assertCondition(crossGetRes.status === 404, `User B GET trực tiếp achievement của User A trả ${crossGetRes.status} thay vì 404.`);
    await contextB.close();

    // 3. Sửa và xóa thành tựu gốc trong thư viện User A, sau đó mở lại CV để xác minh snapshot giữ nguyên.
    await pageA.goto(`${APP_BASE_URL}/cv-builder`, { waitUntil: "networkidle" });
    await pageA.getByRole("button", { name: "Ngân hàng thành tựu" }).click();
    const rowA = pageA.locator("li", { hasText: initialTitle });
    await rowA.getByRole("button", { name: "Sửa" }).click();
    await pageA.locator("#achievement-title").fill(updatedTitle);
    await pageA.getByRole("button", { name: "Lưu thay đổi" }).click();
    const editedRow = pageA.locator("li", { hasText: updatedTitle });
    await editedRow.waitFor({ timeout: 15_000 });
    const deleteAchPromise = pageA.waitForResponse(
      (res) => res.url().includes(`/api/v1/achievements/${createdAch.id}`) && res.request().method() === "DELETE",
    );
    await editedRow.getByRole("button", { name: "Xóa" }).click();
    const deleteAchRes = await deleteAchPromise;
    assertCondition(deleteAchRes.status() === 204, `DELETE achievement trả ${deleteAchRes.status()}.`);
    await editedRow.waitFor({ state: "detached", timeout: 15_000 });
    createdAchievementIds.delete(createdAch.id);

    await pageA.goto(`${APP_BASE_URL}${savedCvPath}`, { waitUntil: "networkidle" });
    const snapshotValue = await pageA.locator('input[id^="achievement-title-"]').first().inputValue();
    assertCondition(snapshotValue === initialTitle, "Snapshot trong CV không độc lập sau khi sửa/xóa gốc.");
    await contextA.close();

    console.log("[ACHIEVEMENT-REAL] PASS: Đã kiểm thử Achievement thật, giữ metadata, độc lập snapshot và cách ly 2 tài khoản.");
  } finally {
    // Dọn sạch đúng các CV và Achievement UUID đã tạo trong phiên kiểm thử.
    for (const cvId of createdCvIds) {
      await fetch(`${API_BASE_URL}/api/v1/cvs/${cvId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${tokenA}` },
      }).catch(() => undefined);
    }
    for (const achId of createdAchievementIds) {
      await fetch(`${API_BASE_URL}/api/v1/achievements/${achId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${tokenA}` },
      }).catch(() => undefined);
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
