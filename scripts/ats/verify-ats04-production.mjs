// Kịch bản kiểm chứng production tổng hợp ATS-04 trên next start (:3000) + Backend thật (:3001) + Supabase thật + Edge thật.
// Xác minh sandbox thật trong tiến trình Chromium, tách ngưỡng 256 KiB / 200.000 B, per-user limit (max 2/user),
// 401/403/413/422/429/503, phục hồi abort, ma trận 9 PDF và full-text verification cho cả 2 UI PDF (saved & unsaved draft).

import assert from "node:assert/strict";
import { execFileSync, execSync, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { createRequire } from "node:module";
import {
  ATS02_FIXTURES,
  ATS02_TEMPLATE_IDS,
} from "./fixtures.mjs";

const ALLOW_MUTATION = process.env.HIREUS_ATS04_ALLOW_MUTATION === "true";
// Xác định gốc repo Frontend/Backend động để không phụ thuộc ổ đĩa cố định.
const FRONTEND_ROOT = path.resolve(import.meta.dirname, "..", "..");
const BACKEND_ROOT = process.env.HIREUS_BACKEND_ROOT?.trim() || path.resolve(FRONTEND_ROOT, "..", "Backend");
const OUT_ROOT = path.join(FRONTEND_ROOT, "output", "ats-04-security-deployment-closeout");
const PDF_MATRIX_DIR = path.join(OUT_ROOT, "pdfs", "matrix");
const EXTRACTED_MATRIX_DIR = path.join(OUT_ROOT, "extracted-text", "matrix");
const PAGES_MATRIX_DIR = path.join(OUT_ROOT, "screenshots", "matrix-pages");
const RESULTS_JSON_PATH = path.join(OUT_ROOT, "production-results.json");
const SANDBOX_JSON_PATH = path.join(OUT_ROOT, "sandbox-verification.json");
const MATRIX_VERIFY_JSON_PATH = path.join(OUT_ROOT, "pdf-matrix-verify.json");
const UI_SAVED_VERIFY_JSON_PATH = path.join(OUT_ROOT, "pdf-ui-saved-verify.json");
const UI_UNSAVED_VERIFY_JSON_PATH = path.join(OUT_ROOT, "pdf-ui-unsaved-verify.json");
const EXECUTION_LOG_PATH = path.join(OUT_ROOT, "execution.log");
const VERIFY_SCRIPT = path.join(import.meta.dirname, "verify-pdfs-ats04.py");
const INTER_FIXTURES_JSON = path.join(OUT_ROOT, "inter-gate-fixtures.json");

const APP_BASE_URL = "http://localhost:3000";
const API_BASE_URL = "http://localhost:3001";
const COOKIE_PREFIX = "sb-vnweiekdhponsnfwgurk-auth-token";

const requireFromFrontend = createRequire(path.join(FRONTEND_ROOT, "package.json"));
const { chromium } = requireFromFrontend("playwright-core");

const EDGE_PATH = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const CHROME_PATH = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";

// Đọc URL/Publishable Key công khai từ .env.local (tuyệt đối không lưu/log credentials hay JWT).
function loadFrontendPublicSupabaseConfig() {
  const envText = fs.readFileSync(path.join(FRONTEND_ROOT, ".env.local"), "utf8");
  const config = {};
  for (const line of envText.split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.+)$/);
    if (m) {
      config[m[1]] = m[2].trim();
    }
  }
  return {
    supabaseUrl: config.NEXT_PUBLIC_SUPABASE_URL.replace(/\/+$/, ""),
    publishableKey: config.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  };
}

// Đọc credentials QA A/B từ env tạm hoặc terminal tương tác.
async function resolveQaCredentials() {
  const ask = async (label) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    try {
      return (await rl.question(label)).trim();
    } finally {
      rl.close();
    }
  };
  const emailA = process.env.HIREUS_QA_EMAIL_A?.trim() || (await ask("Email QA User A: "));
  const passA = process.env.HIREUS_QA_PASS_A ?? (await ask("Password QA User A: "));
  const emailB = process.env.HIREUS_QA_EMAIL_B?.trim() || (await ask("Email QA User B: "));
  const passB = process.env.HIREUS_QA_PASS_B ?? (await ask("Password QA User B: "));
  assert.ok(emailA && passA && emailB && passB);
  return { emailA, passA, emailB, passB };
}

function killProcessTree(pid) {
  if (!pid) {
    return;
  }
  try {
    execSync(`taskkill /PID ${pid} /T /F`, { stdio: "ignore" });
  } catch {
    // Tiến trình đã kết thúc.
  }
}

async function waitForHttpReady(url, label, logs, timeoutMs = 45_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.status > 0) {
        return;
      }
    } catch {
      // Đợi server mở cổng.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`${label} không sẵn sàng tại ${url}: ${logs.join("").slice(-500)}`);
}

async function signInPasswordGrant(supabaseUrl, publishableKey, email, password) {
  const res = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: publishableKey, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(res.status, 200);
  const json = await res.json();
  return json.access_token;
}

// Đăng nhập UI /login và trích xuất cookie phiên Supabase SSR thật.
async function loginUiAndCaptureCookies(browser, email, password) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1080 }, acceptDownloads: true });
  const page = await context.newPage();
  await page.goto(`${APP_BASE_URL}/login?next=/cv-builder`, { waitUntil: "networkidle" });
  await page.locator('input[type="email"]').waitFor({ state: "visible", timeout: 15_000 });
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(password);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL((url) => url.pathname === "/cv-builder", { timeout: 25_000 });
  await page.getByRole("button", { name: "Đăng xuất" }).waitFor({ state: "visible", timeout: 15_000 });
  const cookies = await context.cookies(APP_BASE_URL);
  const cookieHeader = cookies.map((c) => `${c.name}=${c.value}`).join("; ");
  assert.ok(cookieHeader.includes(COOKIE_PREFIX));
  return { context, page, cookieHeader };
}

// Truy vấn CommandLine thực tế của toàn bộ cây tiến trình Chromium/Edge con dưới next start (lọc CreationDate >= rootCreated).
function inspectLiveChromiumSandboxTree(rootPid) {
  const psScript = [
    "$ErrorActionPreference = 'Stop'",
    "$procs = Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId, Name, CommandLine, CreationDate",
    `$root = $procs | Where-Object { [int]$_.ProcessId -eq ${Number(rootPid)} } | Select-Object -First 1`,
    "if (-not $root) { '[]'; exit 0 }",
    "$rootCreated = $root.CreationDate",
    "$byParent = @{}",
    "foreach ($p in $procs) {",
    "  if ($p.CreationDate -lt $rootCreated) { continue }",
    "  $key = [int]$p.ParentProcessId",
    "  if (-not $byParent.ContainsKey($key)) { $byParent[$key] = @() }",
    "  $byParent[$key] += $p",
    "}",
    "$procById = @{}",
    "foreach ($p in $procs) { $procById[[int]$p.ProcessId] = $p }",
    "$visited = New-Object System.Collections.Generic.HashSet[int]",
    "$queue = New-Object System.Collections.Generic.Queue[int]",
    `$queue.Enqueue(${Number(rootPid)})`,
    "$tree = @()",
    "while ($queue.Count -gt 0) {",
    "  $curr = $queue.Dequeue()",
    "  if ($visited.Add($curr)) {",
    "    if ($procById.ContainsKey($curr)) {",
    "      $m = $procById[$curr]",
    "      $name = [string]$m.Name",
    "      if ($name.ToLower().Contains('edge') -or $name.ToLower().Contains('chrome')) {",
    "        $cmd = [string]$m.CommandLine",
    "        $tree += [pscustomobject]@{",
    "          name = $name",
    "          hasNoSandboxFlag = $cmd.Contains('--no-sandbox')",
    "          isRenderer = $cmd.Contains('--type=renderer')",
    "          isGpu = $cmd.Contains('--type=gpu-process')",
    "          isUtility = $cmd.Contains('--type=utility')",
    "          isCrashpad = $cmd.Contains('--type=crashpad-handler')",
    "          isBrowserMain = -not $cmd.Contains('--type=')",
    "        }",
    "      }",
    "    }",
    "    if ($byParent.ContainsKey($curr)) {",
    "      foreach ($child in $byParent[$curr]) { $queue.Enqueue([int]$child.ProcessId) }",
    "    }",
    "  }",
    "}",
    "$tree | ConvertTo-Json -Compress",
  ].join("\n");

  const encoded = Buffer.from(psScript, "utf16le").toString("base64");
  const proc = spawnSync("powershell", ["-NoProfile", "-EncodedCommand", encoded], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (proc.status !== 0) {
    throw new Error(`Không đọc được CommandLine tiến trình Chromium: ${(proc.stderr || "").trim()}`);
  }
  const raw = (proc.stdout || "").trim();
  const parsed = raw ? JSON.parse(raw) : [];
  const items = Array.isArray(parsed) ? parsed : [parsed];
  return {
    observedChromiumProcesses: items.length,
    anyProcessHasNoSandboxFlag: items.some((x) => x.hasNoSandboxFlag),
    browserMainObserved: items.some((x) => x.isBrowserMain),
    processes: items,
  };
}

// Tạo CvDocument tiếng Việt hợp lệ có đúng số UTF-8 bytes yêu cầu khi JSON.stringify gọn.
function buildExactUtf8Document(targetBytes) {
  const doc = JSON.parse(JSON.stringify(ATS02_FIXTURES[1].document));
  doc.experience = Array.from({ length: 13 }, (_, idx) => ({
    id: `ats04-byte-${idx + 1}`,
    organization: "Phòng Kiểm thử Độ bền Dữ liệu",
    role: "Kỹ sư Kiểm thử Phần mềm",
    period: "01/2026 - 12/2026",
    description: "Thiết kế giao diện tiếng Việt có dấu đầy đủ (ă, â, đ, ê, ô, ơ, ư). ".repeat(155).trim(),
  }));
  doc.experience.push({
    id: "ats04-byte-pad",
    organization: "Đệm",
    role: "Biên",
    period: "2026",
    description: "",
  });
  const baseBytes = Buffer.byteLength(JSON.stringify(doc), "utf8");
  const remaining = targetBytes - baseBytes;
  assert.ok(remaining >= 0, `Kích thước nền (${baseBytes}) đã vượt ${targetBytes}.`);
  doc.experience[doc.experience.length - 1].description = "a".repeat(remaining);
  assert.equal(Buffer.byteLength(JSON.stringify(doc), "utf8"), targetBytes);
  return doc;
}

// Gửi request HTTP chunked không có Content-Length.
function sendChunkedPostWithoutContentLength(targetUrl, cookieHeader, originHeader, bodyText) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      targetUrl,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: originHeader,
          "Sec-Fetch-Site": "same-origin",
          Cookie: cookieHeader,
          "Transfer-Encoding": "chunked",
        },
      },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () =>
          resolve({
            status: res.statusCode ?? 0,
            body: Buffer.concat(chunks).toString("utf8"),
          }),
        );
      },
    );
    req.on("error", reject);
    const buf = Buffer.from(bodyText, "utf8");
    const step = 32_768;
    for (let i = 0; i < buf.length; i += step) {
      req.write(buf.subarray(i, Math.min(i + step, buf.length)));
    }
    req.end();
  });
}

async function main() {
  if (!ALLOW_MUTATION) {
    throw new Error("Cần bật HIREUS_ATS04_ALLOW_MUTATION=true để chạy nghiệm thu thật ATS-04.");
  }

  const { supabaseUrl, publishableKey } = loadFrontendPublicSupabaseConfig();
  const creds = await resolveQaCredentials();

  await fsp.rm(PDF_MATRIX_DIR, { recursive: true, force: true });
  await fsp.rm(EXTRACTED_MATRIX_DIR, { recursive: true, force: true });
  await fsp.rm(PAGES_MATRIX_DIR, { recursive: true, force: true });
  await fsp.mkdir(PDF_MATRIX_DIR, { recursive: true });
  await fsp.mkdir(EXTRACTED_MATRIX_DIR, { recursive: true });
  await fsp.mkdir(PAGES_MATRIX_DIR, { recursive: true });

  const logLines = [];
  const log = (msg) => {
    const line = `[${new Date().toISOString()}] ${msg}`;
    logLines.push(line);
    console.log(line);
  };

  const results = {
    startedAt: new Date().toISOString(),
    environment: {
      appBaseUrl: APP_BASE_URL,
      apiBaseUrl: API_BASE_URL,
      supabaseHost: new URL(supabaseUrl).host,
      nodeVersion: process.version,
      dockerInstalled:
        spawnSync("where.exe", ["docker"], { encoding: "utf8" }).status === 0,
    },
    checks: {},
    cleanup: {
      createdCvIds: [],
      deletedCvIds: [],
      residualUserACvs: null,
      residualUserBCvs: null,
    },
  };

  const createdCvIds = [];
  let tokenA = "";
  let tokenB = "";
  let backendProcess = null;
  let frontendProcess = null;
  let browser = null;

  try {
    const executablePath = fs.existsSync(EDGE_PATH)
      ? EDGE_PATH
      : fs.existsSync(CHROME_PATH)
        ? CHROME_PATH
        : chromium.executablePath();
    assert.ok(executablePath && fs.existsSync(executablePath));

    await fsp.writeFile(INTER_FIXTURES_JSON, `${JSON.stringify(ATS02_FIXTURES, null, 2)}\n`, "utf8");

    // 1) Khởi chạy Backend thật (:3001) và Frontend production next start (:3000) với sandbox mặc định (không đặt --no-sandbox).
    const backendLogs = [];
    backendProcess = spawn(process.execPath, [path.join(BACKEND_ROOT, "dist", "main.js")], {
      cwd: BACKEND_ROOT,
      env: { ...process.env },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    backendProcess.stdout?.on("data", (d) => backendLogs.push(d.toString("utf8")));
    backendProcess.stderr?.on("data", (d) => backendLogs.push(d.toString("utf8")));
    await waitForHttpReady(`${API_BASE_URL}/`, "Backend NestJS", backendLogs);

    const frontendEnv = { ...process.env, NODE_ENV: "production" };
    delete frontendEnv.HIREUS_PDF_ALLOW_UNSANDBOXED_CHROMIUM;
    const frontendLogs = [];
    frontendProcess = spawn(
      process.execPath,
      [path.join(FRONTEND_ROOT, "node_modules", "next", "dist", "bin", "next"), "start", "-p", "3000", "-H", "localhost"],
      {
        cwd: FRONTEND_ROOT,
        env: frontendEnv,
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
      },
    );
    frontendProcess.stdout?.on("data", (d) => frontendLogs.push(d.toString("utf8")));
    frontendProcess.stderr?.on("data", (d) => frontendLogs.push(d.toString("utf8")));
    await waitForHttpReady(`${APP_BASE_URL}/login`, "Frontend next start", frontendLogs);
    log("Đã khởi chạy Backend (:3001) và Frontend production (:3000).");

    tokenA = await signInPasswordGrant(supabaseUrl, publishableKey, creds.emailA, creds.passA);
    tokenB = await signInPasswordGrant(supabaseUrl, publishableKey, creds.emailB, creds.passB);

    browser = await chromium.launch({ executablePath, headless: true, chromiumSandbox: true, args: [] });
    const sessionA = await loginUiAndCaptureCookies(browser, creds.emailA, creds.passA);
    const sessionB = await loginUiAndCaptureCookies(browser, creds.emailB, creds.passB);

    // 2) Kiểm chứng P0 Chromium Sandbox thật trên tiến trình Edge con của next start.
    const heavyExportPromise = fetch(`${APP_BASE_URL}/api/cv-builder/export-pdf`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: APP_BASE_URL,
        "Sec-Fetch-Site": "same-origin",
        Cookie: sessionA.cookieHeader,
      },
      body: JSON.stringify({ templateId: "modern-clean", document: ATS02_FIXTURES[2].document }),
    });
    // Đợi browser pool khởi chạy xong hoặc sau khi xong vẫn giữ kết nối pool để đọc CommandLine tiến trình con.
    const warmupRes = await heavyExportPromise;
    assert.equal(warmupRes.status, 200);
    const sandboxTree = inspectLiveChromiumSandboxTree(frontendProcess.pid);
    assert.ok(sandboxTree.observedChromiumProcesses > 0, "Phải quan sát được tiến trình Chromium con của next start.");
    assert.equal(sandboxTree.browserMainObserved, true, "Phải quan sát được tiến trình Chromium chính.");
    assert.equal(sandboxTree.anyProcessHasNoSandboxFlag, false, "Tuyệt đối không được xuất hiện cờ --no-sandbox.");

    const sandboxReport = {
      generatedAt: new Date().toISOString(),
      sandboxRequested: true,
      sandboxRuntimeVerifiedOnWindows: true,
      linuxContainerSandboxStatus: results.environment.dockerInstalled
        ? "AVAILABLE"
        : "BLOCKED / NOT_VERIFIED_NO_DOCKER",
      ...sandboxTree,
    };
    await fsp.writeFile(SANDBOX_JSON_PATH, `${JSON.stringify(sandboxReport, null, 2)}\n`, "utf8");
    results.checks.sandboxVerification = sandboxReport;
    log(`PASS P0: Chromium Sandbox thật (${sandboxTree.observedChromiumProcesses} tiến trình, 0 cờ --no-sandbox).`);

    // 3) Kiểm chứng Payload contract consistency (256 KiB HTTP body vs 200.000 B CvDocument + 200.001 + chunked > 256 KiB).
    const doc200000 = buildExactUtf8Document(200_000);
    const body200000 = JSON.stringify({ templateId: "engineering-project-focused", document: doc200000 });
    assert.ok(Buffer.byteLength(body200000, "utf8") > 200_000 && Buffer.byteLength(body200000, "utf8") <= 262_144);
    const res200k = await fetch(`${APP_BASE_URL}/api/cv-builder/export-pdf`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: APP_BASE_URL,
        "Sec-Fetch-Site": "same-origin",
        Cookie: sessionA.cookieHeader,
      },
      body: body200000,
    });
    const res200kJson = await res200k.json();
    // 200.000 bytes tiếng Việt vượt qua kiểm tra kích thước 413 và chạm đúng kiểm tra tối đa 10 trang (422 TOO_MANY_PAGES).
    assert.equal(res200k.status, 422);
    assert.equal(res200kJson.code, "TOO_MANY_PAGES");

    const doc200001 = buildExactUtf8Document(200_001);
    const res200k1 = await fetch(`${APP_BASE_URL}/api/cv-builder/export-pdf`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: APP_BASE_URL,
        "Sec-Fetch-Site": "same-origin",
        Cookie: sessionA.cookieHeader,
      },
      body: JSON.stringify({ templateId: "engineering-project-focused", document: doc200001 }),
    });
    assert.equal(res200k1.status, 413);
    assert.equal((await res200k1.json()).code, "PAYLOAD_TOO_LARGE");

    const docChunkedOver = JSON.parse(JSON.stringify(ATS02_FIXTURES[0].document));
    docChunkedOver.summary = "C".repeat(263_000);
    const resChunkedOver = await sendChunkedPostWithoutContentLength(
      `${APP_BASE_URL}/api/cv-builder/export-pdf`,
      sessionA.cookieHeader,
      APP_BASE_URL,
      JSON.stringify({ templateId: "modern-clean", document: docChunkedOver }),
    );
    assert.equal(resChunkedOver.status, 413);
    assert.equal(JSON.parse(resChunkedOver.body).code, "PAYLOAD_TOO_LARGE");

    results.checks.payloadBoundary = {
      doc200000Status: res200k.status,
      doc200000Code: res200kJson.code,
      doc200001Status: res200k1.status,
      chunkedOver256KiBStatus: resChunkedOver.status,
      envelopeBytesAt200k: Buffer.byteLength(body200000, "utf8"),
    };
    log("PASS P1 Payload: 200.000 B vượt size check (->422 >10 trang), 200.001 B -> 413, chunked >256 KiB -> 413.");

    // 4) Per-user resource limiting thật (max 2 outstanding mỗi user, 2 user chạy đồng thời được).
    const callExportWithCookie = (cookie, fixtureIdx = 2, templateId = "modern-clean", signal = undefined) =>
      fetch(`${APP_BASE_URL}/api/cv-builder/export-pdf`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: APP_BASE_URL,
          "Sec-Fetch-Site": "same-origin",
          Cookie: cookie,
        },
        body: JSON.stringify({ templateId, document: ATS02_FIXTURES[fixtureIdx].document }),
        signal,
      }).then(async (r) => ({ status: r.status, body: r.status === 200 ? null : await r.json().catch(() => ({})) }));

    // 1 user A gửi 4 request đồng thời -> tối đa 2 nhận 200, >= 2 nhận 429 PDF_RENDER_BUSY.
    const burstUserA = await Promise.all([
      callExportWithCookie(sessionA.cookieHeader),
      callExportWithCookie(sessionA.cookieHeader),
      callExportWithCookie(sessionA.cookieHeader),
      callExportWithCookie(sessionA.cookieHeader),
    ]);
    const burstAStatuses = burstUserA.map((r) => r.status);
    assert.ok(burstAStatuses.filter((s) => s === 200).length <= 2, `1 user vượt max 2 concurrent: ${burstAStatuses.join(",")}`);
    assert.ok(burstAStatuses.filter((s) => s === 429).length >= 2, `1 user phải bị chặn 429 khi gửi 4 song song: ${burstAStatuses.join(",")}`);

    // User A + User B gửi đồng thời -> cả 2 nhận 200.
    const crossUserParallel = await Promise.all([
      callExportWithCookie(sessionA.cookieHeader, 0, "modern-clean"),
      callExportWithCookie(sessionB.cookieHeader, 1, "harvard-classic"),
    ]);
    assert.deepEqual(crossUserParallel.map((r) => r.status), [200, 200]);

    // Phục hồi quota + slot sau Client Abort thật.
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 100);
    await callExportWithCookie(sessionA.cookieHeader, 2, "modern-clean", ac.signal).catch(() => null);
    await new Promise((r) => setTimeout(r, 250));
    const postAbortPairA = await Promise.all([
      callExportWithCookie(sessionA.cookieHeader, 0, "modern-clean"),
      callExportWithCookie(sessionA.cookieHeader, 0, "harvard-classic"),
    ]);
    assert.deepEqual(postAbortPairA.map((r) => r.status), [200, 200]);

    results.checks.perUserLimitingAndAbort = {
      singleUserFourParallelStatuses: burstAStatuses,
      twoUsersParallelStatuses: crossUserParallel.map((r) => r.status),
      postAbortUserATwoParallelStatuses: postAbortPairA.map((r) => r.status),
    };
    log("PASS P1 Per-user limiting & Abort recovery.");

    // 5) Bảo mật 401/403/400 vẫn đúng contract.
    const r401 = await fetch(`${APP_BASE_URL}/api/cv-builder/export-pdf`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: APP_BASE_URL, "Sec-Fetch-Site": "same-origin" },
      body: JSON.stringify({ templateId: "modern-clean", document: ATS02_FIXTURES[0].document }),
    });
    assert.equal(r401.status, 401);

    const r403 = await fetch(`${APP_BASE_URL}/api/cv-builder/export-pdf`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "https://evil.test", "Sec-Fetch-Site": "cross-site" },
      body: JSON.stringify({ templateId: "modern-clean", document: ATS02_FIXTURES[0].document }),
    });
    assert.equal(r403.status, 403);

    const r400 = await fetch(`${APP_BASE_URL}/api/cv-builder/export-pdf`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: APP_BASE_URL,
        "Sec-Fetch-Site": "same-origin",
        Cookie: sessionA.cookieHeader,
      },
      body: JSON.stringify({ templateId: "bad-id", document: ATS02_FIXTURES[0].document }),
    });
    assert.equal(r400.status, 400);
    results.checks.authCsrfInvalidTemplate = { r401: r401.status, r403: r403.status, r400: r400.status };

    // 6) Xuất đủ ma trận 9 PDF thật + kiểm tra tái lập bằng verify-pdfs-ats04.py.
    for (const fixture of ATS02_FIXTURES) {
      for (const templateId of ATS02_TEMPLATE_IDS) {
        const res = await fetch(`${APP_BASE_URL}/api/cv-builder/export-pdf`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: APP_BASE_URL,
            "Sec-Fetch-Site": "same-origin",
            Cookie: sessionA.cookieHeader,
          },
          body: JSON.stringify({ templateId, document: fixture.document }),
        });
        assert.equal(res.status, 200);
        const buf = Buffer.from(await res.arrayBuffer());
        await fsp.writeFile(path.join(PDF_MATRIX_DIR, `${fixture.id}--${templateId}.pdf`), buf);
      }
    }

    execFileSync(
      "python",
      [
        VERIFY_SCRIPT,
        "--pdf-dir",
        PDF_MATRIX_DIR,
        "--fixtures-json",
        INTER_FIXTURES_JSON,
        "--out-json",
        MATRIX_VERIFY_JSON_PATH,
        "--extracted-dir",
        EXTRACTED_MATRIX_DIR,
        "--png-dir",
        PAGES_MATRIX_DIR,
      ],
      { cwd: FRONTEND_ROOT, stdio: "inherit" },
    );
    const matrixVerify = JSON.parse(await fsp.readFile(MATRIX_VERIFY_JSON_PATH, "utf8"));
    assert.equal(matrixVerify.allPassed, true);
    results.checks.matrix9Verification = {
      passedCount: matrixVerify.passedCount,
      expectedMatrixCount: matrixVerify.expectedMatrixCount,
      missingMatrixPairs: matrixVerify.missingMatrixPairs,
      allPassed: matrixVerify.allPassed,
      pythonEnvironment: matrixVerify.environment,
    };
    log("PASS P1 Matrix: 9/9 PDF thật vượt qua verify-pdfs-ats04.py với đầy đủ version thư viện ghim.");

    // 7) Tạo 2 CV trên Backend cho User A để nghiệm thu full-text cho CẢ 2 UI export PDF (saved & unsaved draft) + lỗi 503.
    const seedCv = async (title, selectedTemplate, document) => {
      const r = await fetch(`${API_BASE_URL}/api/v1/cvs`, {
        method: "POST",
        headers: { Authorization: `Bearer ${tokenA}`, "Content-Type": "application/json" },
        body: JSON.stringify({ title, selectedTemplate, document }),
      });
      assert.equal(r.status, 201);
      const body = await r.json();
      createdCvIds.push(body.id);
      return body;
    };
    const cvSaved = await seedCv("ATS04 UI Saved", "modern-clean", ATS02_FIXTURES[0].document);
    const cvUnsaved = await seedCv("ATS04 UI Unsaved", "engineering-project-focused", ATS02_FIXTURES[1].document);

    let uiMutationCount = 0;
    sessionA.page.on("request", (req) => {
      if (req.url().startsWith(`${API_BASE_URL}/api/v1/cvs`) && ["POST", "PATCH", "PUT", "DELETE"].includes(req.method())) {
        uiMutationCount += 1;
      }
    });
    await sessionA.page.addInitScript(() => {
      window.__ats04PrintCalled = false;
      window.print = () => {
        window.__ats04PrintCalled = true;
      };
    });

    // 7a) UI Saved Export + full-text check bằng verify-pdfs-ats04.py --single-pdf.
    await sessionA.page.goto(`${APP_BASE_URL}/cv-builder/${cvSaved.id}`, { waitUntil: "networkidle" });
    await sessionA.page.locator("#cv-full-name").waitFor({ state: "visible", timeout: 15_000 });
    const mutBeforeSaved = uiMutationCount;
    await sessionA.page.getByRole("button", { name: /Xem trước khi in/i }).first().click();
    const dlg = sessionA.page.locator("dialog[open]");
    await dlg.waitFor({ state: "visible", timeout: 15_000 });
    await sessionA.page.waitForFunction(
      () => {
        const d = document.querySelector("dialog[open]");
        return Boolean(d && !d.textContent?.includes("Đang phân trang CV") && d.querySelectorAll(".pagedjs_page").length >= 1);
      },
      null,
      { timeout: 20_000 },
    );

    const uiSavedPdfPath = path.join(OUT_ROOT, "pdfs", "ats04-ui-saved.pdf");
    const [dlSaved] = await Promise.all([
      sessionA.page.waitForEvent("download", { timeout: 25_000 }),
      dlg.getByRole("button", { name: /^Xuất PDF$/i }).click(),
    ]);
    await dlSaved.saveAs(uiSavedPdfPath);
    assert.equal(uiMutationCount, mutBeforeSaved);
    assert.equal(await sessionA.page.evaluate(() => Boolean(window.__ats04PrintCalled)), false);

    const uiSavedDocPath = path.join(OUT_ROOT, "pdfs", "ui-saved-doc.json");
    await fsp.writeFile(uiSavedDocPath, JSON.stringify(ATS02_FIXTURES[0], null, 2), "utf8");
    execFileSync(
      "python",
      [
        VERIFY_SCRIPT,
        "--single-pdf",
        uiSavedPdfPath,
        "--document-json",
        uiSavedDocPath,
        "--template-id",
        "modern-clean",
        "--out-json",
        UI_SAVED_VERIFY_JSON_PATH,
      ],
      { cwd: FRONTEND_ROOT, stdio: "inherit" },
    );
    const uiSavedVerify = JSON.parse(await fsp.readFile(UI_SAVED_VERIFY_JSON_PATH, "utf8"));
    assert.equal(uiSavedVerify.allPassed, true);

    await dlg.getByRole("button", { name: /Quay lại chỉnh sửa/i }).first().click();
    await dlg.waitFor({ state: "hidden", timeout: 10_000 });

    // 7b) UI Unsaved Draft Export + full-text check bằng verify-pdfs-ats04.py --single-pdf + giả lập lỗi 503.
    await sessionA.page.goto(`${APP_BASE_URL}/cv-builder/${cvUnsaved.id}`, { waitUntil: "networkidle" });
    await sessionA.page.locator("#cv-summary").waitFor({ state: "visible", timeout: 15_000 });
    const expectedUnsavedDoc = JSON.parse(JSON.stringify(ATS02_FIXTURES[1].document));
    const editedSummary = `${expectedUnsavedDoc.summary} [ATS04_UNSAVED_DRAFT_MARKER_2026]`;
    expectedUnsavedDoc.summary = editedSummary;
    await sessionA.page.locator("#cv-summary").fill(editedSummary);

    const mutBeforeUnsaved = uiMutationCount;
    await sessionA.page.getByRole("button", { name: /Xem trước khi in/i }).first().click();
    await dlg.waitFor({ state: "visible", timeout: 15_000 });
    await sessionA.page.waitForFunction(
      () => {
        const d = document.querySelector("dialog[open]");
        return Boolean(d && !d.textContent?.includes("Đang phân trang CV") && d.querySelectorAll(".pagedjs_page").length >= 1);
      },
      null,
      { timeout: 20_000 },
    );

    const uiUnsavedPdfPath = path.join(OUT_ROOT, "pdfs", "ats04-ui-unsaved-draft.pdf");
    const [dlUnsaved] = await Promise.all([
      sessionA.page.waitForEvent("download", { timeout: 25_000 }),
      dlg.getByRole("button", { name: /^Xuất PDF$/i }).click(),
    ]);
    await dlUnsaved.saveAs(uiUnsavedPdfPath);
    assert.equal(uiMutationCount, mutBeforeUnsaved);

    // Xác minh DB trên Backend vẫn giữ bản gốc.
    const dbCheckRes = await fetch(`${API_BASE_URL}/api/v1/cvs/${cvUnsaved.id}`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(dbCheckRes.status, 200);
    assert.equal((await dbCheckRes.json()).document.summary, ATS02_FIXTURES[1].document.summary);

    const uiUnsavedDocPath = path.join(OUT_ROOT, "pdfs", "ui-unsaved-doc.json");
    await fsp.writeFile(
      uiUnsavedDocPath,
      JSON.stringify(
        {
          id: "ui-unsaved-draft",
          expectedMinPages: 1,
          expectedMaxPages: 3,
          mustContain: ["Nguyễn Thị Bảo Trâm", "ATS04_UNSAVED_DRAFT_MARKER_2026"],
          document: expectedUnsavedDoc,
        },
        null,
        2,
      ),
      "utf8",
    );
    execFileSync(
      "python",
      [
        VERIFY_SCRIPT,
        "--single-pdf",
        uiUnsavedPdfPath,
        "--document-json",
        uiUnsavedDocPath,
        "--template-id",
        "engineering-project-focused",
        "--out-json",
        UI_UNSAVED_VERIFY_JSON_PATH,
      ],
      { cwd: FRONTEND_ROOT, stdio: "inherit" },
    );
    const uiUnsavedVerify = JSON.parse(await fsp.readFile(UI_UNSAVED_VERIFY_JSON_PATH, "utf8"));
    assert.equal(uiUnsavedVerify.allPassed, true);

    // Giả lập lỗi 503 khi export -> không fallback raster và Editor giữ nguyên bản nháp.
    let errDownloads = 0;
    sessionA.page.on("download", () => {
      errDownloads += 1;
    });
    await sessionA.page.route("**/api/cv-builder/export-pdf", (route) =>
      route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ code: "PDF_RENDERER_UNAVAILABLE", message: "Simulated 503 ATS-04" }),
      }),
    );
    await dlg.getByRole("button", { name: /^Xuất PDF$/i }).click();
    await dlg.locator("#print-preview-pdf-error").waitFor({ state: "visible", timeout: 10_000 });
    assert.equal(errDownloads, 0);
    await dlg.getByRole("button", { name: /Quay lại chỉnh sửa/i }).first().click();
    await dlg.waitFor({ state: "hidden", timeout: 10_000 });
    assert.equal(await sessionA.page.locator("#cv-summary").inputValue(), editedSummary);

    results.checks.uiFullTextAndErrorPreservation = {
      uiSavedAllPassed: uiSavedVerify.allPassed,
      uiUnsavedAllPassed: uiUnsavedVerify.allPassed,
      mutationsDuringUiExports: 0,
      backendRecordUnchanged: true,
      downloadsOnSimulated503: 0,
      editorStatePreservedAfter503: true,
    };
    log("PASS P1 UI Full-Text: Cả saved và unsaved UI exports đều đạt fullTextExactMatch trên cả PyMuPDF & pypdf.");

    await sessionA.context.close();
    await sessionB.context.close();
  } finally {
    if (browser) {
      await browser.close().catch(() => undefined);
    }

    if (tokenA) {
      for (const id of createdCvIds) {
        const del = await fetch(`${API_BASE_URL}/api/v1/cvs/${id}`, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${tokenA}` },
        }).catch(() => null);
        if (del && (del.status === 204 || del.status === 404)) {
          results.cleanup.deletedCvIds.push(id);
        }
        const check = await fetch(`${API_BASE_URL}/api/v1/cvs/${id}`, {
          headers: { Authorization: `Bearer ${tokenA}` },
        }).catch(() => null);
        assert.equal(check?.status, 404);
      }
      const listA = await fetch(`${API_BASE_URL}/api/v1/cvs`, {
        headers: { Authorization: `Bearer ${tokenA}` },
      }).then((r) => r.json()).catch(() => ({ items: [] }));
      results.cleanup.residualUserACvs = (listA.items || []).length;
    }

    if (tokenB) {
      const listB = await fetch(`${API_BASE_URL}/api/v1/cvs`, {
        headers: { Authorization: `Bearer ${tokenB}` },
      }).then((r) => r.json()).catch(() => ({ items: [] }));
      results.cleanup.residualUserBCvs = (listB.items || []).length;
    }

    results.cleanup.createdCvIds = [...createdCvIds];
    killProcessTree(frontendProcess?.pid);
    killProcessTree(backendProcess?.pid);

    results.finishedAt = new Date().toISOString();
    await fsp.writeFile(RESULTS_JSON_PATH, `${JSON.stringify(results, null, 2)}\n`, "utf8");
    await fsp.writeFile(EXECUTION_LOG_PATH, `${logLines.join("\n")}\n`, "utf8");
  }

  console.log("[ATS-04 Production Regression] PASS 100% - Đã lưu đầy đủ bằng chứng.");
}

main().catch((error) => {
  console.error("[ATS-04 Production Regression] FAIL:", error instanceof Error ? error.message : String(error));
  process.exit(1);
});
