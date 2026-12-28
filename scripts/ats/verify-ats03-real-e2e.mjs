// Kịch bản nghiệm thu End-to-End thật cho ATS-03 trên hệ thống HireUS đầy đủ:
// - Frontend production build (next start :3000)
// - Backend NestJS thật (dist/main.js :3001)
// - Supabase thật (đọc URL/Publishable Key từ .env.local, không chứa credentials/JWT/email trong code hay log)
// - Microsoft Edge thật qua playwright-core
//
// Yêu cầu bật HIREUS_ATS03_ALLOW_MUTATION=true để chạy mutation trên 2 tài khoản QA chuyên dụng.

import assert from "node:assert/strict";
import { execFileSync, execSync, spawn } from "node:child_process";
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

const ALLOW_MUTATION = process.env.HIREUS_ATS03_ALLOW_MUTATION === "true";
// Xác định gốc repo Frontend/Backend động để không phụ thuộc ổ đĩa cố định.
const FRONTEND_ROOT = path.resolve(import.meta.dirname, "..", "..");
const BACKEND_ROOT = process.env.HIREUS_BACKEND_ROOT?.trim() || path.resolve(FRONTEND_ROOT, "..", "Backend");
const OUT_ROOT = path.join(FRONTEND_ROOT, "output", "ats-03-verification");
const PDF_OUT_DIR = path.join(OUT_ROOT, "pdfs", "real-e2e");
const EXTRACTED_OUT_DIR = path.join(OUT_ROOT, "extracted-text", "real-e2e");
const PAGES_PNG_DIR = path.join(OUT_ROOT, "screenshots", "real-e2e-pages");
const COMPARISONS_PNG_DIR = path.join(OUT_ROOT, "screenshots", "real-e2e-comparisons");
const SCREENSHOT_DIR = path.join(OUT_ROOT, "screenshots");
const RESULTS_JSON_PATH = path.join(OUT_ROOT, "real-e2e-results.json");
const VERIFY_JSON_PATH = path.join(OUT_ROOT, "real-e2e-verify.json");
const EXECUTION_LOG_PATH = path.join(OUT_ROOT, "execution.log");
const INTER_FIXTURES_JSON = path.join(OUT_ROOT, "inter-gate-fixtures.json");
const VERIFY_PDFS_SCRIPT = path.join(import.meta.dirname, "verify-pdfs.py");

const APP_BASE_URL = "http://localhost:3000";
const API_BASE_URL = "http://localhost:3001";
const COOKIE_PREFIX = "sb-vnweiekdhponsnfwgurk-auth-token";

const requireFromFrontend = createRequire(path.join(FRONTEND_ROOT, "package.json"));
const { chromium } = requireFromFrontend("playwright-core");

const EDGE_PATH = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const CHROME_PATH = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";

// Đọc cấu hình Supabase công khai từ .env.local (tuyệt đối không dùng service_role).
function loadFrontendPublicSupabaseConfig() {
  const envText = fs.readFileSync(path.join(FRONTEND_ROOT, ".env.local"), "utf8");
  const config = {};
  for (const line of envText.split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.+)$/);
    if (m) {
      config[m[1]] = m[2].trim();
    }
  }
  const url = config.NEXT_PUBLIC_SUPABASE_URL;
  const key = config.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  assert.ok(url && key, "Thiếu NEXT_PUBLIC_SUPABASE_URL hoặc NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY trong D:\\Frontend\\.env.local.");
  return { supabaseUrl: url.replace(/\/+$/, ""), publishableKey: key };
}

// Đọc chuỗi từ terminal tương tác khi không truyền biến môi trường.
async function promptInput(label) {
  if (!process.stdin.isTTY) {
    throw new Error(`Thiếu thông tin cấu hình QA và không có TTY tương tác cho: ${label}`);
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await rl.question(label)).trim();
  } finally {
    rl.close();
  }
}

// Lấy thông tin đăng nhập của 2 tài khoản test QA mà không lưu hay in ra log/evidence.
async function resolveQaCredentials() {
  const emailA = process.env.HIREUS_QA_EMAIL_A?.trim() || (await promptInput("Email QA User A: "));
  const passA = process.env.HIREUS_QA_PASS_A ?? (await promptInput("Password QA User A: "));
  const emailB = process.env.HIREUS_QA_EMAIL_B?.trim() || (await promptInput("Email QA User B: "));
  const passB = process.env.HIREUS_QA_PASS_B ?? (await promptInput("Password QA User B: "));
  assert.ok(emailA && passA && emailB && passB, "Credentials hai tài khoản QA không được rỗng.");
  assert.notEqual(emailA, emailB, "Tài khoản QA User A và User B phải khác nhau.");
  return { emailA, passA, emailB, passB };
}

// Dừng sạch cây tiến trình Node (next start / NestJS backend) trên Windows.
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

// Đợi HTTP endpoint sẵn sàng lắng nghe.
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
  throw new Error(`${label} không sẵn sàng tại ${url}: ${logs.join("").slice(-600)}`);
}

// Đăng nhập Supabase Password Grant để phục vụ chuẩn bị/dọn dẹp bản ghi test qua Backend API thật.
async function signInPasswordGrant(supabaseUrl, publishableKey, email, password) {
  const res = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: {
      apikey: publishableKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(res.status, 200, `Supabase auth grant thất bại (${res.status}).`);
  const json = await res.json();
  assert.ok(typeof json?.access_token === "string" && json.access_token.length > 20);
  return { accessToken: json.access_token, userId: json.user?.id };
}

// Gửi POST chunked không có Content-Length kèm cookie thật tới endpoint xuất PDF.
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
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString("utf8"),
          });
        });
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

// Kiểm tra nội dung text, dấu tiếng Việt và ký tự PUA ([\uE000-\uF8FF]) trên cả PyMuPDF và pypdf.
function inspectSinglePdfWithPython(pdfPath, requiredFragments) {
  const pyCode = [
    "import json, re, sys, unicodedata",
    "import pymupdf as fitz",
    "from pypdf import PdfReader",
    "pdf_path = sys.argv[1]",
    "required = json.loads(sys.argv[2])",
    "doc = fitz.open(pdf_path)",
    "reader = PdfReader(pdf_path)",
    "fitz_raw = '\\n'.join(p.get_text('text') or '' for p in doc)",
    "pypdf_raw = '\\n'.join(p.extract_text() or '' for p in reader.pages)",
    "def norm(t): return re.sub(r'\\s+', ' ', unicodedata.normalize('NFC', t)).strip()",
    "fitz_n = norm(fitz_raw)",
    "pypdf_n = norm(pypdf_raw)",
    "pua_fitz = len(re.findall(r'[\\ue000-\\uf8ff]', fitz_raw))",
    "pua_pypdf = len(re.findall(r'[\\ue000-\\uf8ff]', pypdf_raw))",
    "embedded_imgs = sum(len(p.get_images(full=True)) for p in doc)",
    "fonts = sorted({f[3] for p in doc for f in p.get_fonts(full=True)})",
    "type3 = [f for f in fonts if not f or '+' not in f or 'Inter' not in f]",
    "missing_fitz = [frag for frag in required if norm(frag) not in fitz_n]",
    "missing_pypdf = [frag for frag in required if norm(frag) not in pypdf_n]",
    "print(json.dumps({",
    "  'pageCount': len(doc),",
    "  'fitzChars': len(fitz_n),",
    "  'pypdfChars': len(pypdf_n),",
    "  'puaFitz': pua_fitz,",
    "  'puaPypdf': pua_pypdf,",
    "  'embeddedImages': embedded_imgs,",
    "  'fonts': fonts,",
    "  'nonInterFonts': type3,",
    "  'missingFitz': missing_fitz,",
    "  'missingPypdf': missing_pypdf,",
    "}, ensure_ascii=False))",
  ].join("\n");

  const stdout = execFileSync(
    "python",
    ["-c", pyCode, pdfPath, JSON.stringify(requiredFragments)],
    { cwd: FRONTEND_ROOT, encoding: "utf8" },
  );
  return JSON.parse(stdout);
}

// Kiểm tra thêm PUA count trên toàn bộ thư mục PDF thật của ATS-03 trên cả PyMuPDF lẫn pypdf.
function inspectDirectoryPuaChars(pdfDir) {
  const pyCode = [
    "import json, re, sys",
    "from pathlib import Path",
    "import pymupdf as fitz",
    "from pypdf import PdfReader",
    "out = {}",
    "for p in sorted(Path(sys.argv[1]).glob('*.pdf')):",
    "    d = fitz.open(p)",
    "    r = PdfReader(str(p))",
    "    ft = '\\n'.join(pg.get_text('text') or '' for pg in d)",
    "    pt = '\\n'.join(pg.extract_text() or '' for pg in r.pages)",
    "    out[p.name] = {'fitzPua': len(re.findall(r'[\\ue000-\\uf8ff]', ft)), 'pypdfPua': len(re.findall(r'[\\ue000-\\uf8ff]', pt))}",
    "print(json.dumps(out))",
  ].join("\n");
  const stdout = execFileSync("python", ["-c", pyCode, pdfDir], {
    cwd: FRONTEND_ROOT,
    encoding: "utf8",
  });
  return JSON.parse(stdout);
}

// Đăng nhập thật qua UI /login và chờ điều hướng tới /cv-builder.
async function signInViaUi(page, email, password, nextPath = "/cv-builder") {
  await page.goto(`${APP_BASE_URL}/login?next=${encodeURIComponent(nextPath)}`, {
    waitUntil: "domcontentloaded",
  });
  await page.locator('input[type="email"]').waitFor({ state: "visible", timeout: 15_000 });
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(password);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL(/\/cv-builder/, { timeout: 25_000 });
}

// Điều phối toàn bộ kịch bản nghiệm thu E2E thật trên hệ thống HireUS và dọn dẹp sạch sau khi chạy.
async function main() {
  if (!ALLOW_MUTATION) {
    throw new Error("Yêu cầu đặt HIREUS_ATS03_ALLOW_MUTATION=true trước khi chạy nghiệm thu ghi dữ liệu thật.");
  }

  const { supabaseUrl, publishableKey } = loadFrontendPublicSupabaseConfig();
  const creds = await resolveQaCredentials();

  await fsp.rm(PDF_OUT_DIR, { recursive: true, force: true });
  await fsp.rm(EXTRACTED_OUT_DIR, { recursive: true, force: true });
  await fsp.rm(PAGES_PNG_DIR, { recursive: true, force: true });
  await fsp.rm(COMPARISONS_PNG_DIR, { recursive: true, force: true });
  await fsp.mkdir(PDF_OUT_DIR, { recursive: true });
  await fsp.mkdir(EXTRACTED_OUT_DIR, { recursive: true });
  await fsp.mkdir(PAGES_PNG_DIR, { recursive: true });
  await fsp.mkdir(COMPARISONS_PNG_DIR, { recursive: true });
  await fsp.mkdir(SCREENSHOT_DIR, { recursive: true });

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
      supabaseProjectHost: new URL(supabaseUrl).host,
      nodeVersion: process.version,
    },
    cases: {},
    realE2ePdfLatencyStats: [],
    cleanup: {
      createdCvIds: [],
      deletedCvIds: [],
      createdAchievementIds: [],
      deletedAchievementIds: [],
      residualUserACvs: null,
      residualUserBCvs: null,
      residualUserAAchievements: null,
    },
  };

  const createdCvIds = [];
  const createdAchievementIds = [];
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
    assert.ok(executablePath && fs.existsSync(executablePath), "Không tìm thấy Edge/Chromium.");

    // Đảm bảo dữ liệu fixture cho verify-pdfs.py sẵn có.
    await fsp.writeFile(INTER_FIXTURES_JSON, `${JSON.stringify(ATS02_FIXTURES, null, 2)}\n`, "utf8");

    // 1) Khởi chạy Real Backend (dist/main.js :3001) và Real Frontend (next start :3000).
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

    const frontendLogs = [];
    frontendProcess = spawn(
      process.execPath,
      [path.join(FRONTEND_ROOT, "node_modules", "next", "dist", "bin", "next"), "start", "-p", "3000", "-H", "localhost"],
      {
        cwd: FRONTEND_ROOT,
        env: { ...process.env, NODE_ENV: "production" },
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
      },
    );
    frontendProcess.stdout?.on("data", (d) => frontendLogs.push(d.toString("utf8")));
    frontendProcess.stderr?.on("data", (d) => frontendLogs.push(d.toString("utf8")));
    await waitForHttpReady(`${APP_BASE_URL}/login`, "Frontend next start", frontendLogs);
    log("Đã khởi chạy thành công Backend (:3001) và Frontend production (:3000).");

    const authA = await signInPasswordGrant(supabaseUrl, publishableKey, creds.emailA, creds.passA);
    const authB = await signInPasswordGrant(supabaseUrl, publishableKey, creds.emailB, creds.passB);
    tokenA = authA.accessToken;
    tokenB = authB.accessToken;

    // 2) Chặn truy cập chưa đăng nhập / cookie hỏng / giả bypass / CSRF cross-origin trên hệ thống thật.
    const unauthBeRes = await fetch(`${API_BASE_URL}/api/v1/cvs`);
    assert.equal(unauthBeRes.status, 401);

    const unauthRouteRes = await fetch(`${APP_BASE_URL}/cv-builder`, { redirect: "manual" });
    assert.equal(unauthRouteRes.status, 307);
    assert.ok((unauthRouteRes.headers.get("location") || "").includes("/login"));

    const unauthExportRes = await fetch(`${APP_BASE_URL}/api/cv-builder/export-pdf`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: APP_BASE_URL,
        "Sec-Fetch-Site": "same-origin",
        "x-auth-bypass": "true",
        "x-development-storage": "enabled",
      },
      body: JSON.stringify({ templateId: "modern-clean", document: ATS02_FIXTURES[0].document }),
    });
    assert.equal(unauthExportRes.status, 401);
    assert.equal((await unauthExportRes.json()).code, "UNAUTHENTICATED");

    const fakeCookieExportRes = await fetch(`${APP_BASE_URL}/api/cv-builder/export-pdf`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: APP_BASE_URL,
        "Sec-Fetch-Site": "same-origin",
        Cookie: `${COOKIE_PREFIX}=base64-eyJhY2Nlc3NfdG9rZW4iOiJpbnZhbGlkLnRva2VuLnZhbHVlIn0`,
      },
      body: JSON.stringify({ templateId: "modern-clean", document: ATS02_FIXTURES[0].document }),
    });
    assert.equal(fakeCookieExportRes.status, 401);
    assert.equal((await fakeCookieExportRes.json()).code, "UNAUTHENTICATED");

    const crossOriginRes = await fetch(`${APP_BASE_URL}/api/cv-builder/export-pdf`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://evil.test",
        "Sec-Fetch-Site": "cross-site",
      },
      body: JSON.stringify({ templateId: "modern-clean", document: ATS02_FIXTURES[0].document }),
    });
    assert.equal(crossOriginRes.status, 403);
    assert.equal((await crossOriginRes.json()).code, "FORBIDDEN_ORIGIN");

    const missingOriginRes = await fetch(`${APP_BASE_URL}/api/cv-builder/export-pdf`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ templateId: "modern-clean", document: ATS02_FIXTURES[0].document }),
    });
    assert.equal(missingOriginRes.status, 403);
    assert.equal((await missingOriginRes.json()).code, "FORBIDDEN_ORIGIN");

    results.cases.unauthAndCsrfLive = {
      status: "REAL E2E VERIFIED",
      backendUnauth401: unauthBeRes.status,
      protectedRoute307: unauthRouteRes.status,
      exportUnauth401: unauthExportRes.status,
      exportCorruptCookie401: fakeCookieExportRes.status,
      exportCrossOrigin403: crossOriginRes.status,
      exportMissingOrigin403: missingOriginRes.status,
    };
    log("PASS: Bảo vệ chưa đăng nhập, cookie giả và CSRF live stack.");

    // 3) Kiểm tra Profile, Template Catalog & Achievement CRUD (regression trên Supabase thật với User A).
    const profileRes = await fetch(`${API_BASE_URL}/api/v1/me/profile`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(profileRes.status, 200);

    const templatesRes = await fetch(`${API_BASE_URL}/api/v1/cv-templates`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(templatesRes.status, 200);
    const templatesBody = await templatesRes.json();
    assert.equal(templatesBody.items.length, 3);
    for (const tpl of templatesBody.items) {
      assert.equal(tpl.isAtsFriendly, null, "isAtsFriendly phải giữ null.");
      assert.equal(tpl.isActive, true);
    }

    const createAchRes = await fetch(`${API_BASE_URL}/api/v1/achievements`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${tokenA}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        title: "ATS-03 Regression Achievement",
        description: "Kiểm tra không hồi quy Achievement Persistence.",
        sourceType: "manual",
      }),
    });
    assert.equal(createAchRes.status, 201);
    const achRecord = await createAchRes.json();
    createdAchievementIds.push(achRecord.id);

    const getAchRes = await fetch(`${API_BASE_URL}/api/v1/achievements/${achRecord.id}`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(getAchRes.status, 200);

    const delAchRes = await fetch(`${API_BASE_URL}/api/v1/achievements/${achRecord.id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(delAchRes.status, 204);
    results.cleanup.deletedAchievementIds.push(achRecord.id);

    results.cases.profileTemplateAchievementRegression = {
      status: "REAL E2E VERIFIED",
      profileStatus: profileRes.status,
      templateCount: templatesBody.items.length,
      allIsAtsFriendlyNull: true,
      achievementCreateGetDelete: "201/200/204",
    };
    log("PASS: Regression Profile, Template Catalog (isAtsFriendly=null) và Achievement CRUD thật.");

    // 4) Tạo 3 CV tổng hợp thật trên Backend API cho User A.
    const createBackendCv = async (title, selectedTemplate, document) => {
      const r = await fetch(`${API_BASE_URL}/api/v1/cvs`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tokenA}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ title, selectedTemplate, document }),
      });
      assert.equal(r.status, 201, `Tạo CV Backend thất bại (${r.status}).`);
      const body = await r.json();
      createdCvIds.push(body.id);
      return body;
    };

    const cvEn = await createBackendCv("ATS03 QA EN", "modern-clean", ATS02_FIXTURES[0].document);
    const cvVi = await createBackendCv("ATS03 QA VI", "engineering-project-focused", ATS02_FIXTURES[1].document);
    const cvLong = await createBackendCv("ATS03 QA LONG", "harvard-classic", ATS02_FIXTURES[2].document);
    log(`Đã tạo 3 CV kiểm thử thật trên Backend cho User A (${createdCvIds.length} bản ghi).`);

    // 5) Mở Microsoft Edge thật, đăng nhập User A qua UI, kiểm tra Persistence sau reload & Xuất PDF qua UI.
    browser = await chromium.launch({ executablePath, headless: true, args: [] });
    const contextA = await browser.newContext({ viewport: { width: 1440, height: 1080 }, acceptDownloads: true });
    const pageA = await contextA.newPage();

    let uiExportCvMutationCount = 0;
    pageA.on("request", (req) => {
      const url = req.url();
      const method = req.method();
      if (url.startsWith(`${API_BASE_URL}/api/v1/cvs`) && (method === "POST" || method === "PATCH" || method === "DELETE" || method === "PUT")) {
        uiExportCvMutationCount += 1;
      }
    });

    await pageA.addInitScript(() => {
      window.__ats03PrintCalled = false;
      window.print = () => {
        window.__ats03PrintCalled = true;
      };
    });

    await signInViaUi(pageA, creds.emailA, creds.passA);
    await pageA.getByRole("button", { name: "Đăng xuất" }).waitFor({ timeout: 15_000 });

    // Mở CV 1 thật và reload xác nhận persistence từ PostgreSQL/Backend.
    await pageA.goto(`${APP_BASE_URL}/cv-builder/${cvEn.id}`, { waitUntil: "networkidle" });
    await pageA.locator("#cv-full-name").waitFor({ state: "visible", timeout: 15_000 });
    assert.equal(await pageA.locator("#cv-full-name").inputValue(), ATS02_FIXTURES[0].document.personalInfo.fullName);

    await pageA.reload({ waitUntil: "networkidle" });
    await pageA.locator("#cv-full-name").waitFor({ state: "visible", timeout: 15_000 });
    assert.equal(await pageA.locator("#cv-full-name").inputValue(), ATS02_FIXTURES[0].document.personalInfo.fullName);
    const devLocalCvKeys = await pageA.evaluate(() =>
      Object.keys(window.localStorage).filter((k) => k.toLowerCase().includes("hireus") && k.toLowerCase().includes("cv")),
    );

    // Mở Print Preview trên CV đã lưu và tải PDF thật qua UI.
    const mutationsBeforeUiSaved = uiExportCvMutationCount;
    await pageA.getByRole("button", { name: /Xem trước khi in/i }).first().click();
    const dialogA = pageA.locator("dialog[open]");
    await dialogA.waitFor({ state: "visible", timeout: 15_000 });
    await pageA.waitForFunction(
      () => {
        const dlg = document.querySelector("dialog[open]");
        return Boolean(dlg && !dlg.textContent?.includes("Đang phân trang CV") && dlg.querySelectorAll(".pagedjs_page").length >= 1);
      },
      null,
      { timeout: 20_000 },
    );

    await pageA.screenshot({
      path: path.join(SCREENSHOT_DIR, "01-user-a-real-print-preview-export.png"),
      fullPage: false,
    });

    const uiSavedPdfPath = path.join(OUT_ROOT, "pdfs", "real-e2e-ui-saved.pdf");
    const [uiSavedDownload] = await Promise.all([
      pageA.waitForEvent("download", { timeout: 25_000 }),
      dialogA.getByRole("button", { name: /^Xuất PDF$/i }).click(),
    ]);
    await uiSavedDownload.saveAs(uiSavedPdfPath);
    assert.equal(uiExportCvMutationCount, mutationsBeforeUiSaved, "Xuất PDF không được tự gọi API ghi CV.");
    assert.equal(await pageA.evaluate(() => Boolean(window.__ats03PrintCalled)), false);

    const uiSavedInspect = inspectSinglePdfWithPython(uiSavedPdfPath, [
      ATS02_FIXTURES[0].document.personalInfo.fullName,
      ATS02_FIXTURES[0].document.summary,
    ]);
    assert.equal(uiSavedInspect.missingFitz.length, 0);
    assert.equal(uiSavedInspect.missingPypdf.length, 0);
    assert.equal(uiSavedInspect.puaFitz, 0);
    assert.equal(uiSavedInspect.puaPypdf, 0);
    assert.equal(uiSavedInspect.embeddedImages, 0);

    await dialogA.getByRole("button", { name: /Quay lại chỉnh sửa/i }).first().click();
    await dialogA.waitFor({ state: "hidden", timeout: 10_000 });

    results.cases.userAPersistenceAndUiSavedExport = {
      status: "REAL E2E VERIFIED",
      reloadedFullNameMatch: true,
      devLocalCvStorageKeysCount: devLocalCvKeys.length,
      downloadedFileName: uiSavedDownload.suggestedFilename(),
      mutationsDuringUiExport: 0,
      windowPrintCalled: false,
      pdfCheck: uiSavedInspect,
      screenshot: "output/ats-03-verification/screenshots/01-user-a-real-print-preview-export.png",
    };
    log("PASS: User A reload persistence và Xuất PDF trực tiếp từ Print Preview.");

    // 6) Đọc cookie Supabase thật của User A, xuất đủ 9 PDF thật (3 fixture x 3 template) qua /api/cv-builder/export-pdf + kiểm chứng verify-pdfs.py.
    const cookiesA = await contextA.cookies(APP_BASE_URL);
    const cookieHeaderA = cookiesA.map((c) => `${c.name}=${c.value}`).join("; ");
    assert.ok(cookiesA.some((c) => c.name.startsWith(COOKIE_PREFIX)), "Thiếu cookie Supabase SSR.");

    for (const fixture of ATS02_FIXTURES) {
      for (const templateId of ATS02_TEMPLATE_IDS) {
        const t0 = performance.now();
        const res = await fetch(`${APP_BASE_URL}/api/cv-builder/export-pdf`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: APP_BASE_URL,
            "Sec-Fetch-Site": "same-origin",
            Cookie: cookieHeaderA,
          },
          body: JSON.stringify({ templateId, document: fixture.document }),
        });
        const latencyMs = Math.round(performance.now() - t0);
        assert.equal(res.status, 200, `Xuất PDF thật thất bại cho ${fixture.id}/${templateId}`);
        assert.equal(res.headers.get("content-type"), "application/pdf");
        assert.equal(res.headers.get("cache-control"), "no-store");
        assert.equal(res.headers.get("x-content-type-options"), "nosniff");
        const buf = Buffer.from(await res.arrayBuffer());
        const fileName = `${fixture.id}--${templateId}.pdf`;
        await fsp.writeFile(path.join(PDF_OUT_DIR, fileName), buf);
        results.realE2ePdfLatencyStats.push({
          file: fileName,
          fixtureId: fixture.id,
          templateId,
          pdfBytes: buf.length,
          latencyMs,
        });
      }
    }

    execFileSync(
      "python",
      [
        VERIFY_PDFS_SCRIPT,
        "--pdf-dir",
        PDF_OUT_DIR,
        "--fixtures-json",
        INTER_FIXTURES_JSON,
        "--out-json",
        VERIFY_JSON_PATH,
        "--extracted-dir",
        EXTRACTED_OUT_DIR,
        "--png-dir",
        PAGES_PNG_DIR,
        "--comparisons-dir",
        COMPARISONS_PNG_DIR,
      ],
      { cwd: FRONTEND_ROOT, stdio: "inherit" },
    );

    const verifySummary = JSON.parse(await fsp.readFile(VERIFY_JSON_PATH, "utf8"));
    assert.equal(verifySummary.allPassed, true);
    const puaReport = inspectDirectoryPuaChars(PDF_OUT_DIR);
    for (const [file, stats] of Object.entries(puaReport)) {
      assert.equal(stats.fitzPua, 0, `${file} có PUA trên PyMuPDF`);
      assert.equal(stats.pypdfPua, 0, `${file} có PUA trên pypdf`);
    }

    results.cases.realPdfMatrix9Verification = {
      status: "REAL E2E VERIFIED",
      totalPdfs: verifySummary.totalPdfs,
      passedCount: verifySummary.passedCount,
      allPassed: verifySummary.allPassed,
      puaChecks: puaReport,
      verifyJsonPath: "output/ats-03-verification/real-e2e-verify.json",
    };
    log("PASS: Ma trận 9/9 PDF với cookie Supabase thật đạt verify-pdfs.py & 0 ký tự PUA.");

    // 7) Kiểm tra mã lỗi HTTP validation/limit (400 / 413 không Content-Length / 422) với cookie Supabase thật.
    const r400Template = await fetch(`${APP_BASE_URL}/api/cv-builder/export-pdf`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: APP_BASE_URL,
        "Sec-Fetch-Site": "same-origin",
        Cookie: cookieHeaderA,
      },
      body: JSON.stringify({ templateId: "unknown-template", document: ATS02_FIXTURES[0].document }),
    });
    assert.equal(r400Template.status, 400);
    assert.equal((await r400Template.json()).code, "INVALID_TEMPLATE_ID");

    const r400Spoof = await fetch(`${APP_BASE_URL}/api/cv-builder/export-pdf`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: APP_BASE_URL,
        "Sec-Fetch-Site": "same-origin",
        Cookie: cookieHeaderA,
      },
      body: JSON.stringify({ templateId: "modern-clean", userId: "spoofed", document: ATS02_FIXTURES[0].document }),
    });
    assert.equal(r400Spoof.status, 400);
    assert.equal((await r400Spoof.json()).code, "INVALID_CV_PAYLOAD");

    const oversizedDoc = JSON.parse(JSON.stringify(ATS02_FIXTURES[0].document));
    oversizedDoc.summary = "B".repeat(200_100);
    const r413 = await sendChunkedPostWithoutContentLength(
      `${APP_BASE_URL}/api/cv-builder/export-pdf`,
      cookieHeaderA,
      APP_BASE_URL,
      JSON.stringify({ templateId: "modern-clean", document: oversizedDoc }),
    );
    assert.equal(r413.status, 413);
    assert.equal(JSON.parse(r413.body).code, "PAYLOAD_TOO_LARGE");

    const manyPagesDoc = JSON.parse(JSON.stringify(ATS02_FIXTURES[0].document));
    manyPagesDoc.experience = Array.from({ length: 85 }, (_, idx) => ({
      id: `ats03-page-${idx + 1}`,
      organization: `Tổ chức Thử nghiệm Số ${idx + 1}`,
      role: `Kỹ sư Phần mềm ${idx + 1}`,
      period: "01/2026 - 12/2026",
      description: "- Kiểm thử giới hạn tối đa 10 trang trên hệ thống thật.\n- Bảo toàn tiếng Việt có dấu.",
    }));
    const r422 = await fetch(`${APP_BASE_URL}/api/cv-builder/export-pdf`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: APP_BASE_URL,
        "Sec-Fetch-Site": "same-origin",
        Cookie: cookieHeaderA,
      },
      body: JSON.stringify({ templateId: "modern-clean", document: manyPagesDoc }),
    });
    assert.equal(r422.status, 422);
    assert.equal((await r422.json()).code, "TOO_MANY_PAGES");

    results.cases.httpErrorCodesWithRealSession = {
      status: "REAL E2E VERIFIED",
      invalidTemplate400: r400Template.status,
      spoofedUserId400: r400Spoof.status,
      chunkedOversized413: r413.status,
      tooManyPages422: r422.status,
    };
    log("PASS: Đầy đủ mã lỗi 400/413/422 với phiên Supabase thật.");

    // 8) Bản nháp chưa lưu: chỉnh CV tiếng Việt trên UI không Lưu -> xuất PDF chứa bản nháp mới nhất -> Backend giữ bản cũ -> giả lập 503 giữ nguyên Editor.
    await pageA.goto(`${APP_BASE_URL}/cv-builder/${cvVi.id}`, { waitUntil: "networkidle" });
    await pageA.locator("#cv-summary").waitFor({ state: "visible", timeout: 15_000 });
    const unsavedMarker = "ATS03_UNSAVED_DRAFT_MARKER_2026";
    const originalViSummary = ATS02_FIXTURES[1].document.summary;
    const editedUnsavedSummary = `${originalViSummary} [${unsavedMarker}]`;
    await pageA.locator("#cv-summary").fill(editedUnsavedSummary);

    const mutationsBeforeUnsavedExport = uiExportCvMutationCount;
    await pageA.getByRole("button", { name: /Xem trước khi in/i }).first().click();
    await dialogA.waitFor({ state: "visible", timeout: 15_000 });
    await pageA.waitForFunction(
      () => {
        const dlg = document.querySelector("dialog[open]");
        return Boolean(dlg && !dlg.textContent?.includes("Đang phân trang CV") && dlg.querySelectorAll(".pagedjs_page").length >= 1);
      },
      null,
      { timeout: 20_000 },
    );

    const unsavedPdfPath = path.join(OUT_ROOT, "pdfs", "real-e2e-unsaved-draft.pdf");
    const [unsavedDownload] = await Promise.all([
      pageA.waitForEvent("download", { timeout: 25_000 }),
      dialogA.getByRole("button", { name: /^Xuất PDF$/i }).click(),
    ]);
    await unsavedDownload.saveAs(unsavedPdfPath);

    assert.equal(uiExportCvMutationCount, mutationsBeforeUnsavedExport, "Xuất bản nháp không được auto-save.");
    const backendCvViAfterExportRes = await fetch(`${API_BASE_URL}/api/v1/cvs/${cvVi.id}`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(backendCvViAfterExportRes.status, 200);
    const backendCvViAfterExport = await backendCvViAfterExportRes.json();
    assert.equal(backendCvViAfterExport.document.summary, originalViSummary, "DB bị ghi đè khi xuất bản nháp.");

    const unsavedInspect = inspectSinglePdfWithPython(unsavedPdfPath, [
      ATS02_FIXTURES[1].document.personalInfo.fullName,
      unsavedMarker,
      "Nguyễn Thị Bảo Trâm",
    ]);
    assert.equal(unsavedInspect.missingFitz.length, 0);
    assert.equal(unsavedInspect.missingPypdf.length, 0);
    assert.equal(unsavedInspect.puaFitz, 0);
    assert.equal(unsavedInspect.puaPypdf, 0);
    assert.equal(unsavedInspect.embeddedImages, 0);

    // Chặn 1 lần trả 503 trên route export để xác nhận không fallback raster và giữ nguyên nội dung Editor.
    let errorDownloads = 0;
    const onErrDownload = () => {
      errorDownloads += 1;
    };
    pageA.on("download", onErrDownload);
    const handler503 = (route) =>
      route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ code: "PDF_RENDERER_UNAVAILABLE", message: "Simulated unavailable in ATS-03" }),
      });
    await pageA.route("**/api/cv-builder/export-pdf", handler503);

    await dialogA.getByRole("button", { name: /^Xuất PDF$/i }).click();
    await dialogA.locator("#print-preview-pdf-error").waitFor({ state: "visible", timeout: 10_000 });
    assert.equal(errorDownloads, 0, "Không được fallback tải PDF raster khi server trả lỗi 503.");

    await dialogA.getByRole("button", { name: /Quay lại chỉnh sửa/i }).first().click();
    await dialogA.waitFor({ state: "hidden", timeout: 10_000 });
    assert.equal(await pageA.locator("#cv-summary").inputValue(), editedUnsavedSummary);
    await pageA.screenshot({
      path: path.join(SCREENSHOT_DIR, "02-export-error-editor-preserved.png"),
      fullPage: false,
    });

    await pageA.unroute("**/api/cv-builder/export-pdf", handler503);
    pageA.off("download", onErrDownload);

    results.cases.unsavedDraftAndErrorPreservation = {
      status: "REAL E2E VERIFIED",
      unsavedPdfFile: unsavedDownload.suggestedFilename(),
      mutationsDuringUnsavedExport: 0,
      backendRecordUnchanged: true,
      unsavedPdfInspect: unsavedInspect,
      downloadsOnSimulated503: 0,
      editorSummaryPreserved: true,
      screenshot: "output/ats-03-verification/screenshots/02-export-error-editor-preserved.png",
    };
    log("PASS: Xuất bản nháp tiếng Việt, không auto-save DB, và bảo toàn Editor khi lỗi.");

    // 9) Logout trong khi đang export đa tab (cùng BrowserContext của User A).
    await pageA.goto(`${APP_BASE_URL}/cv-builder/${cvLong.id}`, { waitUntil: "networkidle" });
    await pageA.locator("#cv-full-name").waitFor({ state: "visible", timeout: 15_000 });
    await pageA.getByRole("button", { name: /Xem trước khi in/i }).first().click();
    await dialogA.waitFor({ state: "visible", timeout: 15_000 });
    await pageA.waitForFunction(
      () => {
        const dlg = document.querySelector("dialog[open]");
        return Boolean(dlg && !dlg.textContent?.includes("Đang phân trang CV") && dlg.querySelectorAll(".pagedjs_page").length >= 1);
      },
      null,
      { timeout: 20_000 },
    );

    const pageA2 = await contextA.newPage();
    await pageA2.goto(`${APP_BASE_URL}/cv-builder`, { waitUntil: "networkidle" });
    await pageA2.getByRole("button", { name: "Đăng xuất" }).waitFor({ state: "visible", timeout: 15_000 });

    let downloadsDuringLogout = 0;
    pageA.on("download", () => {
      downloadsDuringLogout += 1;
    });
    let exportRequestsObserved = 0;
    const delayedContinue = async (route) => {
      exportRequestsObserved += 1;
      await new Promise((resolve) => setTimeout(resolve, 1800));
      await route.continue().catch(() => undefined);
    };
    await pageA.route("**/api/cv-builder/export-pdf", delayedContinue);

    await dialogA.getByRole("button", { name: /^Xuất PDF$/i }).click();
    await new Promise((resolve) => setTimeout(resolve, 250));
    await pageA2.getByRole("button", { name: "Đăng xuất" }).click();
    await pageA2.waitForURL(/\/login/, { timeout: 20_000 });
    await new Promise((resolve) => setTimeout(resolve, 2200));

    assert.equal(exportRequestsObserved, 1, "Yêu cầu export phải đã bắt đầu trước khi bấm Đăng xuất.");
    assert.equal(downloadsDuringLogout, 0, "Không được hoàn tất tải PDF của phiên cũ sau khi đã Đăng xuất ở tab khác.");

    // Xác minh contextA sau đăng xuất không còn cookie truy cập /cv-builder hay /api/cv-builder/export-pdf.
    const postLogoutExportRes = await contextA.request.post(`${APP_BASE_URL}/api/cv-builder/export-pdf`, {
      headers: { Origin: APP_BASE_URL, "Sec-Fetch-Site": "same-origin", "Content-Type": "application/json" },
      data: { templateId: "modern-clean", document: ATS02_FIXTURES[0].document },
    });
    assert.equal(postLogoutExportRes.status(), 401);

    await pageA.unroute("**/api/cv-builder/export-pdf", delayedContinue).catch(() => undefined);
    await contextA.close();

    results.cases.logoutDuringExportMultiTab = {
      status: "REAL E2E VERIFIED",
      exportRequestsObserved,
      downloadsDuringLogout,
      postLogoutExportStatus: postLogoutExportRes.status(),
    };
    log("PASS: Hủy export đang chạy khi Đăng xuất đa tab & vô hiệu hóa phiên sau logout.");

    // 10) User B Isolation + User B tự xuất PDF bằng phiên Supabase thật của B.
    const contextB = await browser.newContext({ viewport: { width: 1440, height: 1080 }, acceptDownloads: true });
    const pageB = await contextB.newPage();

    await signInViaUi(pageB, creds.emailB, creds.passB);
    await pageB.getByRole("button", { name: "Đăng xuất" }).waitFor({ timeout: 15_000 });

    const listBRes = await fetch(`${API_BASE_URL}/api/v1/cvs`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(listBRes.status, 200);
    const listBBody = await listBRes.json();
    const listBIds = new Set((listBBody.items || []).map((item) => item.id));
    for (const id of createdCvIds) {
      assert.equal(listBIds.has(id), false, "Danh sách User B không được chứa CV của User A.");
    }

    // User B mở trực tiếp URL CV của User A trên Edge -> Backend trả 404 CV_NOT_FOUND.
    const directDetailResPromise = pageB.waitForResponse(
      (res) => res.url().endsWith(`/api/v1/cvs/${cvEn.id}`) && res.request().method() === "GET",
      { timeout: 20_000 },
    );
    await pageB.goto(`${APP_BASE_URL}/cv-builder/${cvEn.id}`, { waitUntil: "networkidle" });
    const directDetailRes = await directDetailResPromise;
    assert.equal(directDetailRes.status(), 404);
    await pageB.screenshot({
      path: path.join(SCREENSHOT_DIR, "03-user-b-isolation-404.png"),
      fullPage: false,
    });

    // User B thử PATCH và DELETE CV của User A -> đều trả 404 CV_NOT_FOUND; User A GET lại nguyên vẹn.
    const crossPatchRes = await fetch(`${API_BASE_URL}/api/v1/cvs/${cvEn.id}`, {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${tokenB}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        title: "Hacked by B",
        selectedTemplate: "modern-clean",
        document: ATS02_FIXTURES[0].document,
        expectedUpdatedAt: cvEn.updatedAt,
      }),
    });
    assert.equal(crossPatchRes.status, 404);

    const crossDeleteRes = await fetch(`${API_BASE_URL}/api/v1/cvs/${cvEn.id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(crossDeleteRes.status, 404);

    const verifyCvARes = await fetch(`${API_BASE_URL}/api/v1/cvs/${cvEn.id}`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(verifyCvARes.status, 200);
    assert.equal((await verifyCvARes.json()).title, "ATS03 QA EN");

    // User B tự xuất PDF bản nháp tổng hợp bằng phiên Supabase thật của User B.
    const cookiesB = await contextB.cookies(APP_BASE_URL);
    const cookieHeaderB = cookiesB.map((c) => `${c.name}=${c.value}`).join("; ");
    const exportBRes = await fetch(`${APP_BASE_URL}/api/cv-builder/export-pdf`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: APP_BASE_URL,
        "Sec-Fetch-Site": "same-origin",
        Cookie: cookieHeaderB,
      },
      body: JSON.stringify({ templateId: "modern-clean", document: ATS02_FIXTURES[0].document }),
    });
    assert.equal(exportBRes.status, 200);
    assert.equal(exportBRes.headers.get("content-type"), "application/pdf");

    await contextB.close();

    results.cases.userBIsolationAndExport = {
      status: "REAL E2E VERIFIED",
      listBStatus: listBRes.status,
      containsUserACv: false,
      directUrlGetStatus: directDetailRes.status(),
      crossPatchStatus: crossPatchRes.status,
      crossDeleteStatus: crossDeleteRes.status,
      userACvIntact: true,
      userBOwnPdfExportStatus: exportBRes.status,
      screenshot: "output/ats-03-verification/screenshots/03-user-b-isolation-404.png",
    };
    log("PASS: Cách ly 2 tài khoản User A/User B trên Backend, Edge và Export PDF.");
  } finally {
    if (browser) {
      await browser.close().catch(() => undefined);
    }

    // Dọn sạch toàn bộ bản ghi test đã tạo và xác minh GET trả 404 / danh sách 0 phần tử.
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
        assert.equal(check?.status, 404, `CV test ${id} chưa được xóa sạch.`);
      }

      for (const achId of createdAchievementIds) {
        if (!results.cleanup.deletedAchievementIds.includes(achId)) {
          await fetch(`${API_BASE_URL}/api/v1/achievements/${achId}`, {
            method: "DELETE",
            headers: { Authorization: `Bearer ${tokenA}` },
          }).catch(() => null);
          results.cleanup.deletedAchievementIds.push(achId);
        }
      }

      const finalListA = await fetch(`${API_BASE_URL}/api/v1/cvs`, {
        headers: { Authorization: `Bearer ${tokenA}` },
      }).then((r) => r.json()).catch(() => ({ items: [] }));
      const finalAchA = await fetch(`${API_BASE_URL}/api/v1/achievements`, {
        headers: { Authorization: `Bearer ${tokenA}` },
      }).then((r) => r.json()).catch(() => ({ items: [] }));
      results.cleanup.residualUserACvs = (finalListA.items || []).length;
      results.cleanup.residualUserAAchievements = (finalAchA.items || []).length;
    }

    if (tokenB) {
      const finalListB = await fetch(`${API_BASE_URL}/api/v1/cvs`, {
        headers: { Authorization: `Bearer ${tokenB}` },
      }).then((r) => r.json()).catch(() => ({ items: [] }));
      results.cleanup.residualUserBCvs = (finalListB.items || []).length;
    }

    results.cleanup.createdCvIds = [...createdCvIds];
    results.cleanup.createdAchievementIds = [...createdAchievementIds];

    killProcessTree(frontendProcess?.pid);
    killProcessTree(backendProcess?.pid);

    results.finishedAt = new Date().toISOString();
    await fsp.writeFile(RESULTS_JSON_PATH, `${JSON.stringify(results, null, 2)}\n`, "utf8");
    await fsp.writeFile(EXECUTION_LOG_PATH, `${logLines.join("\n")}\n`, "utf8");
  }

  console.log("[ATS-03 Real E2E] PASS 100% - Đã dọn sạch dữ liệu kiểm thử và lưu bằng chứng.");
}

main().catch((error) => {
  console.error("[ATS-03 Real E2E] FAIL:", error instanceof Error ? error.message : String(error));
  process.exit(1);
});
