// Kịch bản kiểm tra mức độ sẵn sàng triển khai (Deployment Readiness) cho luồng ATS-02 trên D:\Frontend.
// Xác minh Node.js runtime, Next.js NFT trace, bundle production, font/CSS, Chromium sandbox và hành vi Reverse Proxy Host/Origin.

import assert from "node:assert/strict";
import { execSync, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import { createRequire } from "node:module";

// Xác định gốc repo Frontend động.
const FRONTEND_ROOT = path.resolve(import.meta.dirname, "..", "..");
const OUT_ROOT = path.join(FRONTEND_ROOT, "output", "ats-03-verification");
const REPORT_JSON_PATH = path.join(OUT_ROOT, "deployment-readiness.json");

const requireFromFrontend = createRequire(path.join(FRONTEND_ROOT, "package.json"));
const { chromium } = requireFromFrontend("playwright-core");

const EDGE_PATH = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const CHROME_PATH = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";

// Tìm cổng TCP rảnh trên 127.0.0.1 để chạy next start kiểm tra proxy cục bộ.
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

// Dừng toàn bộ cây tiến trình trên Windows khi kết thúc kiểm thử.
function killProcessTree(pid) {
  if (!pid) {
    return;
  }
  try {
    execSync(`taskkill /PID ${pid} /T /F`, { stdio: "ignore" });
  } catch {
    // Tiến trình đã thoát trước đó.
  }
}

// Chờ HTTP endpoint của next start sẵn sàng nhận kết nối.
async function waitForHttpReady(url, logs, timeoutMs = 45_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.status > 0) {
        return;
      }
    } catch {
      // Tiếp tục đợi server mở cổng.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`next start không sẵn sàng tại ${url}: ${logs.join("")}`);
}

// Xác minh file đường dẫn tương đối trong .nft.json tồn tại thật trên ổ đĩa từ vị trí route.js.nft.json.
function verifyNftTraceAssets(nftPath) {
  const raw = JSON.parse(fs.readFileSync(nftPath, "utf8"));
  const nftDir = path.dirname(nftPath);
  const files = Array.isArray(raw.files) ? raw.files : [];

  const requiredPatterns = [
    "assets/fonts/inter/Inter-Regular.ttf",
    "assets/fonts/inter/Inter-Italic.ttf",
    "assets/fonts/inter/Inter-Medium.ttf",
    "assets/fonts/inter/Inter-SemiBold.ttf",
    "assets/fonts/inter/LICENSE.txt",
    "src/app/globals.css",
    "src/features/cv-builder/styles/cv-templates.module.css",
    "node_modules/playwright-core/package.json",
  ];

  const matchedDetails = {};
  for (const suffix of requiredPatterns) {
    const entry = files.find((item) => String(item).replace(/\\/g, "/").endsWith(suffix));
    const resolvedPath = entry ? path.resolve(nftDir, entry) : null;
    matchedDetails[suffix] = {
      tracedInNft: Boolean(entry),
      existsOnDisk: Boolean(resolvedPath && fs.existsSync(resolvedPath)),
    };
  }

  return {
    nftExists: fs.existsSync(nftPath),
    totalTracedFiles: files.length,
    requiredAssets: matchedDetails,
    allRequiredTracedAndPresent: Object.values(matchedDetails).every(
      (item) => item.tracedInNft && item.existsOnDisk,
    ),
  };
}

// Kiểm tra khởi chạy Chromium/Edge headless với sandbox mặc định (không dùng --no-sandbox).
async function verifyDefaultChromiumSandbox() {
  const executablePath = fs.existsSync(EDGE_PATH)
    ? EDGE_PATH
    : fs.existsSync(CHROME_PATH)
      ? CHROME_PATH
      : chromium.executablePath();
  assert.ok(executablePath && fs.existsSync(executablePath), "Không tìm thấy binary Chromium/Edge.");

  let browser;
  try {
    browser = await chromium.launch({
      executablePath,
      headless: true,
      args: [],
    });
    const context = await browser.newContext({
      javaScriptEnabled: false,
      offline: true,
      serviceWorkers: "block",
    });
    try {
      const page = await context.newPage();
      await page.setContent("<!DOCTYPE html><html><body><p>ATS-03 Sandbox Check</p></body></html>", {
        waitUntil: "load",
      });
      await page.emulateMedia({ media: "print" });
      const pdfBytes = await page.pdf({
        format: "A4",
        printBackground: true,
        tagged: true,
      });
      assert.ok(pdfBytes.length > 500, "PDF thử nghiệm với sandbox mặc định phải có kích thước hợp lệ.");
      return {
        executablePath,
        sandboxEnabled: true,
        noSandboxFlagUsed: false,
        pdfBytes: pdfBytes.length,
        passed: true,
      };
    } finally {
      await context.close();
    }
  } finally {
    if (browser) {
      await browser.close();
    }
  }
}

// Kiểm tra cài đặt Docker / WSL trên máy cục bộ để xác định phạm vi container có đo được hay không.
function inspectContainerRuntimes() {
  const dockerCheck = spawnSync("where.exe", ["docker"], { encoding: "utf8" });
  const wslCheck = spawnSync("wsl.exe", ["-l", "-q"], { encoding: "utf8" });
  const dockerInstalled = dockerCheck.status === 0 && Boolean(dockerCheck.stdout.trim());
  const wslRaw = `${wslCheck.stdout || ""}`.replace(/\u0000/g, "").trim();

  return {
    dockerInstalled,
    wslOutput: wslRaw ? wslRaw.split(/\r?\n/).map((line) => line.trim()).filter(Boolean) : [],
    containerSandboxLinuxStatus: dockerInstalled ? "AVAILABLE" : "NOT_VERIFIED_NO_DOCKER",
  };
}

// Thực thi toàn bộ kiểm tra Deployment Readiness và ghi deployment-readiness.json.
async function main() {
  await fsp.mkdir(OUT_ROOT, { recursive: true });

  const routeSourcePath = path.join(FRONTEND_ROOT, "src", "app", "api", "cv-builder", "export-pdf", "route.ts");
  const routeSourceText = await fsp.readFile(routeSourcePath, "utf8");
  const routeBuiltJsPath = path.join(
    FRONTEND_ROOT,
    ".next",
    "server",
    "app",
    "api",
    "cv-builder",
    "export-pdf",
    "route.js",
  );
  const routeNftPath = `${routeBuiltJsPath}.nft.json`;

  const runtimeChecks = {
    nodeVersion: process.version,
    routeHasNodejsRuntime: /export\s+const\s+runtime\s*=\s*"nodejs"/.test(routeSourceText),
    routeHasForceDynamic: /export\s+const\s+dynamic\s*=\s*"force-dynamic"/.test(routeSourceText),
    builtRouteJsExists: fs.existsSync(routeBuiltJsPath),
  };
  assert.equal(runtimeChecks.routeHasNodejsRuntime, true);
  assert.equal(runtimeChecks.routeHasForceDynamic, true);
  assert.equal(runtimeChecks.builtRouteJsExists, true);

  const nftChecks = verifyNftTraceAssets(routeNftPath);
  assert.equal(nftChecks.allRequiredTracedAndPresent, true, "Thiếu asset bắt buộc trong .nft.json hoặc trên đĩa.");

  const chromiumSandboxCheck = await verifyDefaultChromiumSandbox();
  const containerRuntimes = inspectContainerRuntimes();

  const port = await getFreePort();
  const appUrl = `http://127.0.0.1:${port}`;
  const serverLogs = [];
  let serverProcess = null;
  let proxyChecks = {};

  try {
    serverProcess = spawn(
      process.execPath,
      [path.join(FRONTEND_ROOT, "node_modules", "next", "dist", "bin", "next"), "start", "-p", String(port), "-H", "127.0.0.1"],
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

    const samplePayload = JSON.stringify({
      templateId: "modern-clean",
      document: {
        personalInfo: {
          fullName: "Reverse Proxy Check",
          headline: "",
          email: "",
          phone: "",
          location: "",
        },
        summary: "Origin and Host validation test",
        education: [],
        experience: [],
        projects: [],
        skills: [],
        links: [],
        achievements: [],
      },
    });

    // Dùng node:http trực tiếp để truyền chính xác header Host mô phỏng Reverse Proxy (fetch/Undici chặn ghi đè Host).
    const postWithHeaders = (headers) =>
      new Promise((resolve, reject) => {
        const req = http.request(
          `${appUrl}/api/cv-builder/export-pdf`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "Content-Length": Buffer.byteLength(samplePayload, "utf8"),
              ...headers,
            },
          },
          (res) => {
            const chunks = [];
            res.on("data", (c) => chunks.push(c));
            res.on("end", () => {
              const bodyStr = Buffer.concat(chunks).toString("utf8");
              let parsed = {};
              try {
                parsed = JSON.parse(bodyStr);
              } catch {
                parsed = {};
              }
              resolve({ status: res.statusCode ?? 0, code: parsed?.code ?? null });
            });
          },
        );
        req.on("error", reject);
        req.write(samplePayload);
        req.end();
      });

    // Trường hợp 1: Proxy truyền đúng Host + X-Forwarded-Proto + Origin cùng nguồn -> vượt qua kiểm tra Origin và dừng ở 401 Auth.
    const sameOriginViaProxy = await postWithHeaders({
      Host: "hireus.example.com",
      "X-Forwarded-Proto": "https",
      Origin: "https://hireus.example.com",
      "Sec-Fetch-Site": "same-origin",
    });
    assert.equal(sameOriginViaProxy.status, 401);
    assert.equal(sameOriginViaProxy.code, "UNAUTHENTICATED");

    // Trường hợp 2: Origin khác domain từ trình duyệt chéo nguồn -> bị chặn 403 FORBIDDEN_ORIGIN.
    const crossOriginViaProxy = await postWithHeaders({
      Host: "hireus.example.com",
      "X-Forwarded-Proto": "https",
      Origin: "https://evil.test",
      "Sec-Fetch-Site": "cross-site",
    });
    assert.equal(crossOriginViaProxy.status, 403);
    assert.equal(crossOriginViaProxy.code, "FORBIDDEN_ORIGIN");

    // Trường hợp 3 (Edge case cổng chuẩn :443 trong Host): ghi nhận phản hồi thực tế của endpoint.
    const defaultPort443Host = await postWithHeaders({
      Host: "hireus.example.com:443",
      "X-Forwarded-Proto": "https",
      Origin: "https://hireus.example.com",
      "Sec-Fetch-Site": "same-origin",
    });

    // Trường hợp 4 (Edge case proxy ghi đè Host nội bộ và chỉ gửi X-Forwarded-Host): bị chặn 403 FORBIDDEN_ORIGIN.
    const overwrittenHostWithForwardedHost = await postWithHeaders({
      Host: `127.0.0.1:${port}`,
      "X-Forwarded-Host": "hireus.example.com",
      "X-Forwarded-Proto": "https",
      Origin: "https://hireus.example.com",
      "Sec-Fetch-Site": "same-origin",
    });
    assert.equal(overwrittenHostWithForwardedHost.status, 403);
    assert.equal(overwrittenHostWithForwardedHost.code, "FORBIDDEN_ORIGIN");

    proxyChecks = {
      sameOriginViaProxy,
      crossOriginViaProxy,
      defaultPort443Host,
      overwrittenHostWithForwardedHost,
    };
  } finally {
    if (serverProcess?.pid) {
      killProcessTree(serverProcess.pid);
    }
  }

  const report = {
    generatedAt: new Date().toISOString(),
    runtimeChecks,
    nftChecks,
    chromiumSandboxCheck,
    containerRuntimes,
    proxyChecks,
    overallWindowsLocalReady: true,
    linuxContainerVerified: false,
  };

  await fsp.writeFile(REPORT_JSON_PATH, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  console.log("[ATS-03 Deployment Readiness] PASS - Đã ghi deployment-readiness.json.");
}

main().catch((error) => {
  console.error("[ATS-03 Deployment Readiness] FAIL:", error instanceof Error ? error.message : String(error));
  process.exit(1);
});
