// Kịch bản đo hiệu năng, đồng thời, phục hồi hủy kết nối và soak lặp lại (ATS-03) trên next start với phiên Supabase thật.
// Chỉ gọi endpoint xuất PDF stateless (không ghi dữ liệu nghiệp vụ vào database) và không lưu credentials/JWT vào kết quả.

import assert from "node:assert/strict";
import { execSync, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { createRequire } from "node:module";
import {
  ATS02_FIXTURES,
  ATS02_TEMPLATE_IDS,
} from "./fixtures.mjs";

// Xác định gốc repo Frontend động.
const FRONTEND_ROOT = path.resolve(import.meta.dirname, "..", "..");
const OUT_ROOT = path.join(FRONTEND_ROOT, "output", "ats-03-verification");
const PERF_JSON_PATH = path.join(OUT_ROOT, "perf-stability.json");

const requireFromFrontend = createRequire(path.join(FRONTEND_ROOT, "package.json"));
const { chromium } = requireFromFrontend("playwright-core");

const EDGE_PATH = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const CHROME_PATH = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";

// Đọc email/password tài khoản test A từ biến môi trường hoặc terminal tương tác.
async function resolveUserACredentials() {
  const emailA =
    process.env.HIREUS_QA_EMAIL_A?.trim() ||
    (process.stdin.isTTY
      ? await (async () => {
          const rl = createInterface({ input: process.stdin, output: process.stdout });
          try {
            return (await rl.question("Email QA User A: ")).trim();
          } finally {
            rl.close();
          }
        })()
      : "");
  const passA =
    process.env.HIREUS_QA_PASS_A ??
    (process.stdin.isTTY
      ? await (async () => {
          const rl = createInterface({ input: process.stdin, output: process.stdout });
          try {
            return (await rl.question("Password QA User A: ")).trim();
          } finally {
            rl.close();
          }
        })()
      : "");
  assert.ok(emailA && passA, "Cần credentials User A để lấy cookie Supabase thật.");
  return { emailA, passA };
}

// Tìm cổng TCP rảnh cho server next start kiểm thử hiệu năng.
function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      server.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

// Dừng toàn bộ cây tiến trình server trên Windows.
function killProcessTree(pid) {
  if (!pid) {
    return;
  }
  try {
    execSync(`taskkill /PID ${pid} /T /F`, { stdio: "ignore" });
  } catch {
    // Tiến trình đã dừng.
  }
}

// Đợi next start sẵn sàng nhận kết nối.
async function waitForHttpReady(url, logs, timeoutMs = 45_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.status > 0) {
        return;
      }
    } catch {
      // Tiếp tục đợi.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`next start không sẵn sàng tại ${url}: ${logs.join("").slice(-500)}`);
}

// Đo RAM (WorkingSet MB) và CPU (giây) cây tiến trình server; lọc CreationDate >= rootCreated để tránh PID reuse.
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
    throw new Error(`Lỗi đọc telemetry: ${(proc.stderr || "").trim()}`);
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

// Tính thống kê min / P50 / P95 / max cho mảng độ trễ ms.
function summarizeLatencies(values) {
  if (values.length === 0) {
    return { count: 0, minMs: 0, p50Ms: 0, p95Ms: 0, maxMs: 0 };
  }
  const sorted = [...values].sort((a, b) => a - b);
  const pickPercentile = (p) => {
    const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * p) - 1));
    return sorted[idx];
  };
  return {
    count: sorted.length,
    minMs: sorted[0],
    p50Ms: pickPercentile(0.5),
    p95Ms: pickPercentile(0.95),
    maxMs: sorted[sorted.length - 1],
  };
}

// Đếm số lượng theo HTTP status code.
function countStatuses(records, targetMap) {
  for (const item of records) {
    const key = String(item.status);
    targetMap[key] = (targetMap[key] || 0) + 1;
  }
}

// Thực thi benchmark hiệu năng, burst, phục hồi abort và soak lặp lại trên next start.
async function main() {
  await fsp.mkdir(OUT_ROOT, { recursive: true });
  const { emailA, passA } = await resolveUserACredentials();

  const port = await getFreePort();
  const appUrl = `http://localhost:${port}`;
  const serverLogs = [];
  let serverProcess = null;

  try {
    serverProcess = spawn(
      process.execPath,
      [path.join(FRONTEND_ROOT, "node_modules", "next", "dist", "bin", "next"), "start", "-p", String(port), "-H", "localhost"],
      {
        cwd: FRONTEND_ROOT,
        env: { ...process.env, NODE_ENV: "production" },
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
      },
    );
    serverProcess.stdout?.on("data", (d) => serverLogs.push(d.toString("utf8")));
    serverProcess.stderr?.on("data", (d) => serverLogs.push(d.toString("utf8")));
    await waitForHttpReady(`${appUrl}/login`, serverLogs);

    const resourceSamples = {
      idle: sampleServerProcessTreeResources(serverProcess.pid),
    };

    // Dùng Edge thật đăng nhập một lần lấy cookie Supabase SSR hợp lệ, sau đó đóng Edge test driver.
    const executablePath = fs.existsSync(EDGE_PATH)
      ? EDGE_PATH
      : fs.existsSync(CHROME_PATH)
        ? CHROME_PATH
        : chromium.executablePath();
    let cookieHeader = "";
    const authBrowser = await chromium.launch({ executablePath, headless: true, args: [] });
    try {
      const ctx = await authBrowser.newContext();
      const pg = await ctx.newPage();
      await pg.goto(`${appUrl}/login?next=/cv-builder`, { waitUntil: "networkidle" });
      await pg.locator('input[type="email"]').waitFor({ state: "visible", timeout: 15_000 });
      await pg.locator('input[type="email"]').fill(emailA);
      await pg.locator('input[type="password"]').fill(passA);
      await pg.locator('button[type="submit"]').click();
      await pg.waitForURL((url) => url.pathname === "/cv-builder", { timeout: 25_000 });
      await pg.getByRole("button", { name: "Đăng xuất" }).waitFor({ state: "visible", timeout: 15_000 });
      const cookies = await ctx.cookies(appUrl);
      cookieHeader = cookies.map((c) => `${c.name}=${c.value}`).join("; ");
      assert.ok(
        cookieHeader.includes("sb-"),
        `Không lấy được cookie Supabase SSR (cookie names: ${cookies.map((c) => c.name).join(",")}).`,
      );
    } finally {
      await authBrowser.close();
    }

    const sendPdfExport = async (fixture, templateId, signal) => {
      const t0 = performance.now();
      const res = await fetch(`${appUrl}/api/cv-builder/export-pdf`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: appUrl,
          "Sec-Fetch-Site": "same-origin",
          Cookie: cookieHeader,
        },
        body: JSON.stringify({ templateId, document: fixture.document }),
        signal,
      });
      const buf = await res.arrayBuffer();
      const latencyMs = Math.round(performance.now() - t0);
      return { status: res.status, latencyMs, bytes: buf.byteLength };
    };

    const httpStatusCounts = {};

    // 1) Sequential (10 lần tuần tự luân phiên 3 mẫu x 3 fixture).
    const sequentialRuns = [];
    for (let i = 0; i < 10; i += 1) {
      const fixture = ATS02_FIXTURES[i % ATS02_FIXTURES.length];
      const templateId = ATS02_TEMPLATE_IDS[i % ATS02_TEMPLATE_IDS.length];
      const out = await sendPdfExport(fixture, templateId);
      assert.equal(out.status, 200, `Sequential run ${i} trả ${out.status}`);
      sequentialRuns.push(out);
    }
    countStatuses(sequentialRuns, httpStatusCounts);
    resourceSamples.afterSequential = sampleServerProcessTreeResources(serverProcess.pid);

    // 2) Parallel (2 đồng thời x 3 lượt = 6 request).
    const parallelRounds = [];
    const parallelAll = [];
    for (let round = 0; round < 3; round += 1) {
      const t0 = performance.now();
      const f1 = ATS02_FIXTURES[round % ATS02_FIXTURES.length];
      const f2 = ATS02_FIXTURES[(round + 1) % ATS02_FIXTURES.length];
      const pair = await Promise.all([
        sendPdfExport(f1, "modern-clean"),
        sendPdfExport(f2, "engineering-project-focused"),
      ]);
      for (const item of pair) {
        assert.equal(item.status, 200, `Parallel round ${round} trả ${item.status}`);
      }
      parallelAll.push(...pair);
      parallelRounds.push({
        round: round + 1,
        wallMs: Math.round(performance.now() - t0),
        latenciesMs: pair.map((p) => p.latencyMs),
      });
    }
    countStatuses(parallelAll, httpStatusCounts);

    // 3) Burst (10 request đồng thời: kiểm tra 200 + 429 PDF_RENDER_BUSY, không có 5xx).
    const heavyFixture = ATS02_FIXTURES[2];
    const burstStart = performance.now();
    const burstPromises = Array.from({ length: 10 }, () => sendPdfExport(heavyFixture, "modern-clean"));
    await new Promise((resolve) => setTimeout(resolve, 180));
    resourceSamples.duringBurst = sampleServerProcessTreeResources(serverProcess.pid);
    const burstResults = await Promise.all(burstPromises);
    const burstWallMs = Math.round(performance.now() - burstStart);
    const burstStatuses = burstResults.map((r) => r.status);
    assert.ok(burstStatuses.includes(429), `Burst 10 phải kích hoạt 429: ${burstStatuses.join(",")}`);
    assert.equal(burstStatuses.some((s) => s >= 500), false, `Không được phát sinh 5xx: ${burstStatuses.join(",")}`);
    countStatuses(burstResults, httpStatusCounts);
    resourceSamples.afterBurst = sampleServerProcessTreeResources(serverProcess.pid);

    // 4) Client Abort Recovery: abort request giữa chừng rồi kiểm tra request tiếp theo trả 200 (không kẹt slot).
    const abortController = new AbortController();
    const abortTimer = setTimeout(() => abortController.abort(), 120);
    let clientAborted = false;
    try {
      await sendPdfExport(heavyFixture, "harvard-classic", abortController.signal);
    } catch {
      clientAborted = true;
    } finally {
      clearTimeout(abortTimer);
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
    const postAbortRecovery = await sendPdfExport(ATS02_FIXTURES[0], "modern-clean");
    assert.equal(postAbortRecovery.status, 200, "Renderer phải phục hồi sạch sau client abort.");
    countStatuses([postAbortRecovery], httpStatusCounts);

    // 5) Soak / Repeated (20 request chia 10 cặp liên tiếp để theo dõi RAM và số tiến trình Chromium).
    const soakRuns = [];
    for (let batch = 0; batch < 10; batch += 1) {
      const fA = ATS02_FIXTURES[batch % ATS02_FIXTURES.length];
      const fB = ATS02_FIXTURES[(batch + 1) % ATS02_FIXTURES.length];
      const tA = ATS02_TEMPLATE_IDS[batch % ATS02_TEMPLATE_IDS.length];
      const tB = ATS02_TEMPLATE_IDS[(batch + 1) % ATS02_TEMPLATE_IDS.length];
      const pair = await Promise.all([sendPdfExport(fA, tA), sendPdfExport(fB, tB)]);
      for (const item of pair) {
        assert.equal(item.status, 200, `Soak batch ${batch + 1} trả ${item.status}`);
      }
      soakRuns.push(...pair);
      if (batch === 4) {
        resourceSamples.duringSoak = sampleServerProcessTreeResources(serverProcess.pid);
      }
    }
    countStatuses(soakRuns, httpStatusCounts);
    resourceSamples.afterSoak = sampleServerProcessTreeResources(serverProcess.pid);
    await new Promise((resolve) => setTimeout(resolve, 2000));
    resourceSamples.afterSoakSettled = sampleServerProcessTreeResources(serverProcess.pid);

    const allSuccess200Latencies = [
      ...sequentialRuns,
      ...parallelAll,
      ...burstResults.filter((r) => r.status === 200),
      postAbortRecovery,
      ...soakRuns,
    ].map((r) => r.latencyMs);

    const output = {
      generatedAt: new Date().toISOString(),
      sequential: {
        summary: summarizeLatencies(sequentialRuns.map((r) => r.latencyMs)),
        latenciesMs: sequentialRuns.map((r) => r.latencyMs),
      },
      parallelTwoByThreeRounds: {
        rounds: parallelRounds,
        summary: summarizeLatencies(parallelAll.map((r) => r.latencyMs)),
      },
      burstTen: {
        totalRequests: burstResults.length,
        wallMs: burstWallMs,
        statuses: burstStatuses,
        http200Count: burstResults.filter((r) => r.status === 200).length,
        http429Count: burstResults.filter((r) => r.status === 429).length,
      },
      abortRecovery: {
        clientAborted,
        postAbortStatus: postAbortRecovery.status,
        postAbortLatencyMs: postAbortRecovery.latencyMs,
      },
      soakTwentyRequests: {
        totalRequests: soakRuns.length,
        summary: summarizeLatencies(soakRuns.map((r) => r.latencyMs)),
      },
      overallHttp200Latencies: summarizeLatencies(allSuccess200Latencies),
      httpStatusCounts,
      resourceSamples,
    };

    await fsp.writeFile(PERF_JSON_PATH, `${JSON.stringify(output, null, 2)}\n`, "utf8");
    console.log("[ATS-03 Perf & Stability] PASS - Đã ghi perf-stability.json.");
  } finally {
    killProcessTree(serverProcess?.pid);
  }
}

main().catch((error) => {
  console.error("[ATS-03 Perf & Stability] FAIL:", error instanceof Error ? error.message : String(error));
  process.exit(1);
});
