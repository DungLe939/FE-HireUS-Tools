// Kịch bản nghiệm thu toàn diện ATS-02 trên production build (next start) với Edge thật và mock Supabase Auth cô lập.
// Không sử dụng Supabase remote hay dữ liệu người dùng thật; không chỉnh sửa thư mục ATS-01.

import assert from "node:assert/strict";
import { execSync, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import { createRequire } from "node:module";
import { ATS02_FIXTURES, ATS02_TEMPLATE_IDS } from "./fixtures.mjs";

// Xác định gốc repo Frontend động.
const FRONTEND_ROOT = path.resolve(import.meta.dirname, "..", "..");
const OUT_ROOT = path.join(FRONTEND_ROOT, "output", "ats-02-implementation");
const NEXT_START_PDF_DIR = path.join(OUT_ROOT, "pdfs", "next-start");
const NEXT_START_EXTRACTED_DIR = path.join(OUT_ROOT, "extracted-text", "next-start");
const NEXT_START_PNG_DIR = path.join(OUT_ROOT, "screenshots", "next-start-pages");
const NEXT_START_CMP_DIR = path.join(OUT_ROOT, "screenshots", "next-start-comparisons");
const NEXT_START_VERIFY_JSON = path.join(OUT_ROOT, "next-start-verify.json");
const FIXTURES_JSON_PATH = path.join(OUT_ROOT, "inter-gate-fixtures.json");
const RESULTS_JSON_PATH = path.join(OUT_ROOT, "results.json");
const QA_DIST_DIR = ".next-ats02-qa";

const requireFromFrontend = createRequire(path.join(FRONTEND_ROOT, "package.json"));
const { chromium } = requireFromFrontend("playwright-core");

const EDGE_PATH = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const CHROME_PATH = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";

const TEST_USER = {
  id: "99999999-9999-4999-8999-999999999999",
  email: "ats02.qa@hireus.local",
  password: "ats02-local-password",
};

// Tạo JWT giả 3 phần hợp lệ để @supabase/ssr đọc cookie phiên trên máy cục bộ.
function createMockJwt(userId, email) {
  const encode = (obj) => Buffer.from(JSON.stringify(obj)).toString("base64url");
  const nowSeconds = Math.floor(Date.now() / 1000);
  return [
    encode({ alg: "HS256", typ: "JWT" }),
    encode({
      sub: userId,
      email,
      aud: "authenticated",
      role: "authenticated",
      iat: nowSeconds,
      exp: nowSeconds + 3600,
    }),
    "mock-sig-ats02",
  ].join(".");
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        reject(new Error("Không lấy được cổng TCP trống."));
        return;
      }
      const { port } = address;
      server.close(() => resolve(port));
    });
  });
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? JSON.parse(raw) : {};
}

function sendJson(req, res, status, body) {
  const origin = req.headers.origin || "*";
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Allow-Headers":
      "authorization, content-type, apikey, x-client-info, x-supabase-api-version",
    "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
  });
  res.end(JSON.stringify(body));
}

// Tạo mock Supabase Auth + API tracker cục bộ để kiểm thử next start mà không đụng dịch vụ thật.
function createLocalMockAuthAndApiServer() {
  const accessToken = createMockJwt(TEST_USER.id, TEST_USER.email);
  const cvMutations = [];

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    const pathname = url.pathname;
    const method = req.method || "GET";

    if (method === "OPTIONS") {
      res.writeHead(204, {
        "Access-Control-Allow-Origin": req.headers.origin || "*",
        "Access-Control-Allow-Credentials": "true",
        "Access-Control-Allow-Headers":
          "authorization, content-type, apikey, x-client-info, x-supabase-api-version",
        "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
      });
      res.end();
      return;
    }

    if (pathname === "/auth/v1/token" && method === "POST") {
      const body = await readJsonBody(req);
      if (url.searchParams.get("grant_type") === "password" && body.email === TEST_USER.email) {
        sendJson(req, res, 200, {
          access_token: accessToken,
          refresh_token: "mock-refresh-ats02",
          token_type: "bearer",
          expires_in: 3600,
          user: {
            id: TEST_USER.id,
            email: TEST_USER.email,
            aud: "authenticated",
            role: "authenticated",
          },
        });
        return;
      }
      sendJson(req, res, 200, {
        access_token: accessToken,
        refresh_token: "mock-refresh-ats02",
        token_type: "bearer",
        expires_in: 3600,
        user: {
          id: TEST_USER.id,
          email: TEST_USER.email,
          aud: "authenticated",
          role: "authenticated",
        },
      });
      return;
    }

    if (pathname === "/auth/v1/user" && method === "GET") {
      const auth = req.headers.authorization || "";
      if (auth === `Bearer ${accessToken}`) {
        sendJson(req, res, 200, {
          id: TEST_USER.id,
          email: TEST_USER.email,
          aud: "authenticated",
          role: "authenticated",
        });
        return;
      }
      sendJson(req, res, 401, { error: "unauthorized" });
      return;
    }

    if (pathname === "/api/v1/me/profile" && method === "GET") {
      sendJson(req, res, 200, {
        id: TEST_USER.id,
        email: TEST_USER.email,
        fullName: null,
        phone: null,
      });
      return;
    }

    if (pathname.startsWith("/api/v1/cv-templates") && method === "GET") {
      sendJson(req, res, 200, { items: [] });
      return;
    }

    if (pathname.startsWith("/api/v1/cvs")) {
      if (method === "POST" || method === "PATCH" || method === "DELETE" || method === "PUT") {
        cvMutations.push({ method, pathname });
      }
      sendJson(req, res, 200, { items: [] });
      return;
    }

    if (pathname.startsWith("/api/v1/achievements") && method === "GET") {
      sendJson(req, res, 200, { items: [] });
      return;
    }

    sendJson(req, res, 404, { code: "NOT_FOUND" });
  });

  return { server, cvMutations };
}

function runCommandSync(cmd, env) {
  return execSync(cmd, {
    cwd: FRONTEND_ROOT,
    env,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

async function waitForHttpReady(url, logs, timeoutMs = 45_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.status > 0) {
        return;
      }
    } catch {
      // Đợi server lắng nghe xong.
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error(`next start không sẵn sàng tại ${url}: ${logs.join("")}`);
}

function killProcessTree(pid) {
  if (!pid) {
    return;
  }
  try {
    execSync(`taskkill /PID ${pid} /T /F`, { stdio: "ignore" });
  } catch {
    // Tiến trình đã thoát.
  }
}

// Đo RAM (WorkingSet MB) và CPU (giây) của tiến trình Node.js và toàn bộ tiến trình con Chromium/Edge.
function sampleServerProcessTreeResources(rootPid) {
  const psScript = [
    "$ErrorActionPreference = 'Stop'",
    "$procs = Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId, Name, WorkingSetSize, UserModeTime, KernelModeTime, CreationDate",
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
    "      $match = $procById[$curr]",
    "      $cpuTicks = ([double]$match.UserModeTime) + ([double]$match.KernelModeTime)",
    "      $tree += [pscustomobject]@{",
    "        pid = [int]$match.ProcessId",
    "        name = [string]$match.Name",
    "        wsMb = [Math]::Round(([double]$match.WorkingSetSize) / 1MB, 2)",
    "        cpuSec = [Math]::Round($cpuTicks / 10000000.0, 3)",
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
    throw new Error(`Không lấy được telemetry tiến trình (exit=${proc.status}): ${(proc.stderr || "").trim()}`);
  }
  const raw = (proc.stdout || "").trim();
  if (!raw) {
    return { nodeMb: 0, nodeCpuSec: 0, chromiumCount: 0, chromiumTotalMb: 0, chromiumTotalCpuSec: 0 };
  }
  const parsed = JSON.parse(raw);
  const list = Array.isArray(parsed) ? parsed : [parsed];
  const nodeItems = list.filter((p) => p.name.toLowerCase().includes("node"));
  const chromeItems = list.filter(
    (p) => p.name.toLowerCase().includes("edge") || p.name.toLowerCase().includes("chrome"),
  );
  return {
    nodeMb: Math.round(nodeItems.reduce((s, p) => s + p.wsMb, 0) * 100) / 100,
    nodeCpuSec: Math.round(nodeItems.reduce((s, p) => s + p.cpuSec, 0) * 1000) / 1000,
    chromiumCount: chromeItems.length,
    chromiumTotalMb: Math.round(chromeItems.reduce((s, p) => s + p.wsMb, 0) * 100) / 100,
    chromiumTotalCpuSec: Math.round(chromeItems.reduce((s, p) => s + p.cpuSec, 0) * 1000) / 1000,
  };
}

// Gửi request chunked không có Content-Length để xác minh giới hạn 200.000 bytes trên production server.
function sendChunkedPostWithoutContentLength(targetUrl, cookieHeader, originHeader, bodyText) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(targetUrl);
    const req = http.request(
      {
        hostname: parsed.hostname,
        port: parsed.port,
        path: parsed.pathname,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: originHeader,
          "Sec-Fetch-Site": "same-origin",
          Cookie: cookieHeader,
          "Transfer-Encoding": "chunked",
        },
      },
      async (res) => {
        const chunks = [];
        for await (const c of res) {
          chunks.push(c);
        }
        resolve({
          status: res.statusCode ?? 0,
          body: Buffer.concat(chunks).toString("utf8"),
        });
      },
    );
    req.on("error", reject);
    const buf = Buffer.from(bodyText, "utf8");
    const half = Math.floor(buf.length / 2);
    req.write(buf.subarray(0, half));
    req.end(buf.subarray(half));
  });
}

async function main() {
  await fsp.mkdir(NEXT_START_PDF_DIR, { recursive: true });
  await fsp.mkdir(NEXT_START_EXTRACTED_DIR, { recursive: true });
  await fsp.mkdir(NEXT_START_PNG_DIR, { recursive: true });
  await fsp.mkdir(NEXT_START_CMP_DIR, { recursive: true });
  await fsp.writeFile(FIXTURES_JSON_PATH, JSON.stringify(ATS02_FIXTURES, null, 2), "utf8");

  const mockPort = await getFreePort();
  const appPort = await getFreePort();
  const mockUrl = `http://127.0.0.1:${mockPort}`;
  const appUrl = `http://127.0.0.1:${appPort}`;

  const { server: mockServer, cvMutations } = createLocalMockAuthAndApiServer();
  await new Promise((resolve) => mockServer.listen(mockPort, "127.0.0.1", resolve));

  const tsconfigPath = path.join(FRONTEND_ROOT, "tsconfig.json");
  const originalTsconfig = await fsp.readFile(tsconfigPath, "utf8");
  const executablePath = fs.existsSync(EDGE_PATH) ? EDGE_PATH : CHROME_PATH;

  const qaEnv = {
    ...process.env,
    HIREUS_NEXT_DIST_DIR: QA_DIST_DIR,
    NEXT_PUBLIC_SUPABASE_URL: mockUrl,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_local_mock_only",
    NEXT_PUBLIC_API_BASE_URL: mockUrl,
    // Bật cố ý trên production build để chứng minh Next.js production KHÔNG bao giờ cho phép bypass auth.
    HIREUS_PDF_ALLOW_DEV_NO_AUTH: "true",
    HIREUS_PDF_CHROMIUM_EXECUTABLE_PATH: executablePath,
  };

  let serverProcess;
  let browser;
  const results = {
    generatedAt: new Date().toISOString(),
    appUrl,
    executablePath,
    securityChecks: {},
    nextStartPdfRuns: [],
    verifyPdfsSummary: {},
    concurrencyChecks: {},
    uiDraftAndErrorChecks: {},
    resourceSamples: {},
  };

  try {
    console.log("[ATS-02 QA] Đang build production vào thư mục tách biệt .next-ats02-qa...");
    runCommandSync("npm run build", qaEnv);

    const serverLogs = [];
    serverProcess = spawn(
      process.execPath,
      [path.join(FRONTEND_ROOT, "node_modules", "next", "dist", "bin", "next"), "start", "-p", String(appPort), "-H", "127.0.0.1"],
      {
        cwd: FRONTEND_ROOT,
        env: qaEnv,
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
      },
    );
    serverProcess.stdout?.on("data", (d) => serverLogs.push(d.toString("utf8")));
    serverProcess.stderr?.on("data", (d) => serverLogs.push(d.toString("utf8")));

    await waitForHttpReady(`${appUrl}/login`, serverLogs);
    results.resourceSamples.idle = sampleServerProcessTreeResources(serverProcess.pid);

    const validFixture = ATS02_FIXTURES[0];

    // 1) Kiểm thử bảo mật chưa đăng nhập (kể cả header bypass & cờ dev) + CSRF Origin trên next start.
    const unauthRes = await fetch(`${appUrl}/api/cv-builder/export-pdf`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: appUrl,
        "Sec-Fetch-Site": "same-origin",
        "x-development-storage": "enabled",
        "x-auth-bypass": "true",
      },
      body: JSON.stringify({ templateId: "modern-clean", document: validFixture.document }),
    });
    const unauthJson = await unauthRes.json();
    assert.equal(unauthRes.status, 401);
    assert.equal(unauthJson.code, "UNAUTHENTICATED");

    const crossOriginRes = await fetch(`${appUrl}/api/cv-builder/export-pdf`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://evil.test",
        "Sec-Fetch-Site": "cross-site",
      },
      body: JSON.stringify({ templateId: "modern-clean", document: validFixture.document }),
    });
    assert.equal(crossOriginRes.status, 403);
    assert.equal((await crossOriginRes.json()).code, "FORBIDDEN_ORIGIN");

    const noOriginRes = await fetch(`${appUrl}/api/cv-builder/export-pdf`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ templateId: "modern-clean", document: validFixture.document }),
    });
    assert.equal(noOriginRes.status, 403);

    results.securityChecks.unauthenticated401 = true;
    results.securityChecks.crossOrigin403 = true;
    results.securityChecks.missingOrigin403 = true;

    // 2) Mở Microsoft Edge thật, đăng nhập lấy cookie phiên SSR từ mock Supabase Auth.
    browser = await chromium.launch({ executablePath, headless: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 1080 }, acceptDownloads: true });
    const page = await context.newPage();

    await page.goto(`${appUrl}/login?next=/cv-builder`, { waitUntil: "networkidle" });
    await page.locator('input[type="email"]').fill(TEST_USER.email);
    await page.locator('input[type="password"]').fill(TEST_USER.password);
    await page.locator('button[type="submit"]').click();
    await page.waitForURL(/\/cv-builder/, { timeout: 20_000 });

    const cookies = await context.cookies(appUrl);
    const cookieHeader = cookies.map((c) => `${c.name}=${c.value}`).join("; ");
    assert.ok(cookieHeader.length > 0, "Phải có cookie phiên SSR sau đăng nhập.");

    // 3) Kiểm thử validation 400 / 413 (không Content-Length) / 422 (>10 trang) với phiên hợp lệ.
    const badTemplateRes = await context.request.post(`${appUrl}/api/cv-builder/export-pdf`, {
      headers: { Origin: appUrl, "Sec-Fetch-Site": "same-origin", "Content-Type": "application/json" },
      data: { templateId: "invalid-id", document: validFixture.document },
    });
    assert.equal(badTemplateRes.status(), 400);
    assert.equal((await badTemplateRes.json()).code, "INVALID_TEMPLATE_ID");

    const userIdSpoofRes = await context.request.post(`${appUrl}/api/cv-builder/export-pdf`, {
      headers: { Origin: appUrl, "Sec-Fetch-Site": "same-origin", "Content-Type": "application/json" },
      data: { templateId: "modern-clean", userId: "spoofed", document: validFixture.document },
    });
    assert.equal(userIdSpoofRes.status(), 400);
    assert.equal((await userIdSpoofRes.json()).code, "INVALID_CV_PAYLOAD");

    const xssLinkDoc = JSON.parse(JSON.stringify(validFixture.document));
    xssLinkDoc.links = [{ id: "bad", label: "Bad", url: "javascript:alert(1)" }];
    const badLinkRes = await context.request.post(`${appUrl}/api/cv-builder/export-pdf`, {
      headers: { Origin: appUrl, "Sec-Fetch-Site": "same-origin", "Content-Type": "application/json" },
      data: { templateId: "modern-clean", document: xssLinkDoc },
    });
    assert.equal(badLinkRes.status(), 400);
    assert.equal((await badLinkRes.json()).code, "INVALID_CV_PAYLOAD");

    // 413 payload vượt 200.000 bytes gửi chunked không kèm Content-Length.
    const oversizedDoc = JSON.parse(JSON.stringify(validFixture.document));
    oversizedDoc.summary = "A".repeat(200_100);
    const oversizedRes = await sendChunkedPostWithoutContentLength(
      `${appUrl}/api/cv-builder/export-pdf`,
      cookieHeader,
      appUrl,
      JSON.stringify({ templateId: "modern-clean", document: oversizedDoc }),
    );
    assert.equal(oversizedRes.status, 413);
    assert.equal(JSON.parse(oversizedRes.body).code, "PAYLOAD_TOO_LARGE");

    // 422 vượt >10 trang (tạo >90 mục kinh nghiệm dài nhưng vẫn dưới 200 KB).
    const tooManyPagesDoc = JSON.parse(JSON.stringify(validFixture.document));
    tooManyPagesDoc.experience = Array.from({ length: 85 }, (_, idx) => ({
      id: `page-exp-${idx + 1}`,
      organization: `Công ty Minh họa Số ${idx + 1}`,
      role: `Kỹ sư Phần mềm Cấp bậc ${idx + 1}`,
      period: "01/2026 - 12/2026",
      description:
        "- Thiết kế kiến trúc phân tầng và kiểm thử tự động nhiều trang.\n- Bảo đảm dữ liệu tiếng Việt chuẩn mực trên từng khối thông tin.",
    }));
    const tooManyPagesRes = await context.request.post(`${appUrl}/api/cv-builder/export-pdf`, {
      headers: { Origin: appUrl, "Sec-Fetch-Site": "same-origin", "Content-Type": "application/json" },
      data: { templateId: "modern-clean", document: tooManyPagesDoc },
    });
    assert.equal(tooManyPagesRes.status(), 422);
    assert.equal((await tooManyPagesRes.json()).code, "TOO_MANY_PAGES");

    results.securityChecks.invalidTemplate400 = true;
    results.securityChecks.spoofedUserId400 = true;
    results.securityChecks.unsafeLink400 = true;
    results.securityChecks.chunkedOversized413 = true;
    results.securityChecks.tooManyPages422 = true;

    // 4) Xuất đủ 9 PDF thật (3 mẫu x 3 fixture) trực tiếp qua HTTP endpoint của next start.
    for (const fixture of ATS02_FIXTURES) {
      for (const templateId of ATS02_TEMPLATE_IDS) {
        const tStart = performance.now();
        const res = await context.request.post(`${appUrl}/api/cv-builder/export-pdf`, {
          headers: { Origin: appUrl, "Sec-Fetch-Site": "same-origin", "Content-Type": "application/json" },
          data: { templateId, document: fixture.document },
        });
        const latencyMs = Math.round(performance.now() - tStart);
        assert.equal(res.status(), 200, `Xuất PDF thất bại cho ${fixture.id} / ${templateId}`);
        assert.equal(res.headers()["content-type"], "application/pdf");
        assert.equal(res.headers()["cache-control"], "no-store");
        assert.equal(res.headers()["x-content-type-options"], "nosniff");
        assert.match(res.headers()["content-disposition"] || "", /^attachment; filename="[a-z0-9-]+\.pdf"$/);

        const bodyBuf = await res.body();
        const fileName = `${fixture.id}--${templateId}.pdf`;
        await fsp.writeFile(path.join(NEXT_START_PDF_DIR, fileName), bodyBuf);

        results.nextStartPdfRuns.push({
          fixtureId: fixture.id,
          templateId,
          file: fileName,
          pdfBytes: bodyBuf.length,
          latencyMs,
        });
      }
    }

    results.resourceSamples.afterSingleMatrix = sampleServerProcessTreeResources(serverProcess.pid);

    // Chạy verify-pdfs.py với hard exit gate trên toàn bộ 9 PDF xuất từ next start.
    runCommandSync(
      `python scripts/ats/verify-pdfs.py --pdf-dir output/ats-02-implementation/pdfs/next-start --fixtures-json output/ats-02-implementation/inter-gate-fixtures.json --out-json output/ats-02-implementation/next-start-verify.json --extracted-dir output/ats-02-implementation/extracted-text/next-start --png-dir output/ats-02-implementation/screenshots/next-start-pages --comparisons-dir output/ats-02-implementation/screenshots/next-start-comparisons`,
      qaEnv,
    );
    results.verifyPdfsSummary = JSON.parse(await fsp.readFile(NEXT_START_VERIFY_JSON, "utf8"));
    assert.equal(results.verifyPdfsSummary.allPassed, true);

    // 5) Kiểm thử xuất song song (2 concurrent = 200) và burst vượt (2 + 4 = 6) tạo 429 PDF_RENDER_BUSY.
    const heavyDoc = ATS02_FIXTURES.find((f) => f.id === "vi-multi-page-long").document;
    const sendDirectExport = () =>
      fetch(`${appUrl}/api/cv-builder/export-pdf`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: appUrl,
          "Sec-Fetch-Site": "same-origin",
          Cookie: cookieHeader,
        },
        body: JSON.stringify({ templateId: "modern-clean", document: heavyDoc }),
      });

    const concurrentTwoStart = performance.now();
    const pairResults = await Promise.all([sendDirectExport(), sendDirectExport()]);
    const concurrentTwoMs = Math.round(performance.now() - concurrentTwoStart);
    assert.deepEqual(
      pairResults.map((r) => r.status),
      [200, 200],
    );

    const burstStart = performance.now();
    const burstPromises = Array.from({ length: 8 }, () => sendDirectExport());
    await new Promise((resolve) => setTimeout(resolve, 180));
    const sampleDuringBurst = sampleServerProcessTreeResources(serverProcess.pid);
    const burstResponses = await Promise.all(burstPromises);
    const burstMs = Math.round(performance.now() - burstStart);
    const burstStatuses = burstResponses.map((r) => r.status);
    assert.ok(burstStatuses.includes(429), `Mong đợi có ít nhất một 429 trong burst: ${burstStatuses.join(",")}`);
    assert.equal(
      burstStatuses.some((s) => s >= 500),
      false,
      `Không được crash 5xx khi burst: ${burstStatuses.join(",")}`,
    );

    results.resourceSamples.duringBurst = sampleDuringBurst;
    results.resourceSamples.afterBurst = sampleServerProcessTreeResources(serverProcess.pid);
    results.concurrencyChecks = {
      concurrentTwoStatuses: [200, 200],
      concurrentTwoTotalMs: concurrentTwoMs,
      burstCount: 8,
      burstStatuses,
      burstTotalMs: burstMs,
    };

    // 6) Kiểm thử UI thật trên Edge + next start: xuất bản nháp chưa lưu không mutation CV, và giữ dữ liệu khi lỗi 503.
    await page.addInitScript(() => {
      window.__ats02PrintCalled = false;
      window.print = () => {
        window.__ats02PrintCalled = true;
      };
    });
    await page.goto(`${appUrl}/cv-builder/new`, { waitUntil: "networkidle" });
    await page.waitForSelector("#cv-full-name", { timeout: 20_000 });

    const unsavedName = "Trần Nháp Chưa Lưu";
    const unsavedMarker = "UNSAVED-ATS02-DIRECT-EXPORT-MARKER";
    await page.locator("#cv-full-name").fill(unsavedName);
    await page.locator("#cv-summary").fill(`Bản nháp chưa lưu DB: ${unsavedMarker}`);

    const mutationsBeforeUiExport = cvMutations.length;
    await page.getByRole("button", { name: /Xem trước khi in/i }).first().click();

    const dialog = page.locator("dialog[open]");
    await dialog.waitFor({ state: "visible", timeout: 15_000 });
    await page.waitForFunction(
      () => {
        const dlg = document.querySelector("dialog[open]");
        return Boolean(dlg && !dlg.textContent?.includes("Đang phân trang CV") && dlg.querySelectorAll(".pagedjs_page").length >= 1);
      },
      null,
      { timeout: 20_000 },
    );

    const exportButton = dialog.getByRole("button", { name: /^Xuất PDF$/i });
    const [download] = await Promise.all([
      page.waitForEvent("download", { timeout: 20_000 }),
      exportButton.click(),
    ]);
    const uiDownloadedPath = path.join(OUT_ROOT, "pdfs", "ui-unsaved-draft-export.pdf");
    await download.saveAs(uiDownloadedPath);

    // Xác minh file tải xuống từ UI chứa text marker chưa lưu trên cả PyMuPDF.
    const markerCheckOut = runCommandSync(
      `python -c "import pymupdf as f; d=f.open(r'${uiDownloadedPath}'); t='\\n'.join(p.get_text('text') for p in d); print('HAS_MARKER=', ('${unsavedMarker}' in t) and ('${unsavedName}' in t))"`,
      qaEnv,
    );
    assert.ok(markerCheckOut.includes("HAS_MARKER= True"), `PDF tải từ UI thiếu marker chưa lưu: ${markerCheckOut}`);
    assert.equal(cvMutations.length, mutationsBeforeUiExport, "Xuất PDF không được tự gọi API lưu CV.");
    assert.equal(await page.evaluate(() => Boolean(window.__ats02PrintCalled)), false);

    // Giả lập lỗi server 503: không tải raster fallback, hiển thị lỗi và quay lại Editor còn nguyên bản nháp.
    let rasterFallbackTriggered = false;
    page.on("download", () => {
      rasterFallbackTriggered = true;
    });
    await page.route("**/api/cv-builder/export-pdf", (route) =>
      route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ code: "PDF_RENDERER_UNAVAILABLE", message: "Simulated unavailable" }),
      }),
    );

    await exportButton.click();
    await dialog.locator("#print-preview-pdf-error").waitFor({ state: "visible", timeout: 10_000 });
    assert.equal(rasterFallbackTriggered, false, "Không được fallback tải raster khi server lỗi.");

    await dialog.getByRole("button", { name: /Quay lại chỉnh sửa/i }).first().click();
    await dialog.waitFor({ state: "hidden", timeout: 10_000 });
    assert.equal(await page.locator("#cv-full-name").inputValue(), unsavedName);
    assert.ok((await page.locator("#cv-summary").inputValue()).includes(unsavedMarker));

    results.uiDraftAndErrorChecks = {
      unsavedDraftFileName: download.suggestedFilename(),
      unsavedMarkerExtractedFromDownloadedPdf: true,
      cvPersistenceMutationsDuringExport: cvMutations.length - mutationsBeforeUiExport,
      windowPrintCalled: false,
      rasterFallbackOnServerError: false,
      editorStatePreservedAfterError: true,
    };

    await context.close();
    await fsp.writeFile(RESULTS_JSON_PATH, JSON.stringify(results, null, 2), "utf8");
    console.log("[ATS-02 QA] Nghiệm thu production next start đạt 100% PASS.");
  } finally {
    await browser?.close().catch(() => undefined);
    killProcessTree(serverProcess?.pid);
    mockServer.close();
    await fsp.rm(path.join(FRONTEND_ROOT, QA_DIST_DIR), { recursive: true, force: true }).catch(() => undefined);
    await fsp.writeFile(tsconfigPath, originalTsconfig, "utf8").catch(() => undefined);
  }
}

await main();
