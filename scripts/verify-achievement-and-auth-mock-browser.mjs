/**
 * Kịch bản kiểm thử trình duyệt thật (Edge headless + Playwright Core) với Mock HTTP cục bộ có kiểm soát.
 * Xác minh toàn bộ luồng Achievement Library, Snapshot Independence, Single-Flight Refresh
 * và các kịch bản Race Condition khi chuyển tài khoản trên trình duyệt thật (không gọi Supabase remote).
 */

import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import { pathToFileURL } from "node:url";

const EDGE_PATH =
  process.env.EDGE_EXECUTABLE_PATH ??
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const PLAYWRIGHT_CORE_PATH =
  process.env.PLAYWRIGHT_CORE_PATH ??
  "D:/Backend/output/pa4-run/tooling/node_modules/playwright-core/index.mjs";

const USER_A = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "user-a@hireus.local",
  password: "password-a",
};

const USER_B = {
  id: "22222222-2222-4222-8222-222222222222",
  email: "user-b@hireus.local",
  password: "password-b",
};

// Tạo JWT giả 3 phần hợp lệ để thư viện Supabase SSR có thể giải mã header/payload cục bộ.
function createMockJwt(userId, email, version) {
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
      jti: `${userId}-${version}`,
    }),
    `mock-sig-${userId}-${version}`,
  ].join(".");
}

// Tạo promise điều khiển thủ công để giữ request HTTP của User A đến sau khi đã đổi sang User B.
function createDeferred() {
  let resolve;
  const promise = new Promise((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

// Tìm một cổng TCP trống trên 127.0.0.1 để chạy mock server và Next.js mà không đụng dịch vụ khác.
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
      const port = address.port;
      server.close(() => resolve(port));
    });
  });
}

// Đọc JSON body của request trên mock HTTP server.
async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? JSON.parse(raw) : {};
}

// Trả response JSON kèm header CORS đầy đủ cho trình duyệt Edge.
function sendJson(req, res, status, body) {
  const origin = req.headers.origin || "*";
  const headers = {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Allow-Headers":
      "authorization, content-type, apikey, x-client-info, x-supabase-api-version",
    "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
  };
  if (status === 204) {
    res.writeHead(204, headers);
    res.end();
    return;
  }
  res.writeHead(status, { ...headers, "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

// Dừng sạch cây tiến trình Next.js trên Windows để không sót process hay khóa port.
function killProcessTree(child) {
  if (!child || child.killed || typeof child.pid !== "number") {
    return;
  }
  try {
    execFileSync("taskkill", ["/pid", String(child.pid), "/t", "/f"], { stdio: "ignore" });
  } catch {
    try {
      child.kill("SIGKILL");
    } catch {
      // Bỏ qua nếu tiến trình đã tự thoát.
    }
  }
}

// Tạo mock server mô phỏng đồng thời Supabase Auth và NestJS Backend API.
function createMockPlatform() {
  const tokens = new Map();
  let tokenCounter = 0;

  // Cấp token mới cho user và lưu ánh xạ token -> thông tin user.
  function issueSession(user) {
    tokenCounter += 1;
    const accessToken = createMockJwt(user.id, user.email, tokenCounter);
    const refreshToken = `refresh-${user.id}-${tokenCounter}`;
    tokens.set(accessToken, { userId: user.id, email: user.email, expired: false });
    return {
      access_token: accessToken,
      token_type: "bearer",
      expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      refresh_token: refreshToken,
      user: {
        id: user.id,
        email: user.email,
        aud: "authenticated",
        role: "authenticated",
      },
    };
  }

  const state = {
    refreshCalls: 0,
    achievementsListStatus: 200,
    patchRequests: [],
    achievementCallsByUser: [],
    cvDeleteDeferred: null,
    seekerbotDeferred: null,
    seekerbotRequests: [],
    forcedExpiredTokens: new Set(),
    achievementsByUser: {
      [USER_A.id]: [
        {
          id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
          title: "Dự án GitHub có metadata ẩn",
          description: "Mô tả ban đầu từ GitHub.",
          itemType: "project",
          sourceType: "github",
          githubRepoUrl: "https://github.com/hireus/hidden-meta",
          repoDescriptionRaw: "README thô không được tự sao chép.",
          role: "Tech Lead",
          techStack: ["Next.js", "PostgreSQL"],
          personalContribution: "Phụ trách thiết kế kiến trúc.",
          startDate: "2026-08-01",
          endDate: "2026-11-30",
          createdAt: "2026-12-14T08:00:00.000000Z",
          updatedAt: "2026-12-14T08:00:00.000000Z",
        },
      ],
      [USER_B.id]: [
        {
          id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1",
          title: "Thành tựu riêng của User B",
          description: "Chỉ hiển thị cho User B.",
          itemType: "award",
          sourceType: "manual",
          githubRepoUrl: null,
          repoDescriptionRaw: null,
          role: null,
          techStack: [],
          personalContribution: null,
          startDate: null,
          endDate: null,
          createdAt: "2026-12-14T09:00:00.000000Z",
          updatedAt: "2026-12-14T09:00:00.000000Z",
        },
      ],
    },
    cvsByUser: {
      [USER_A.id]: [
        {
          id: "cccccccc-cccc-4ccc-8ccc-ccccccccccc1",
          title: "CV Gốc Của User A",
          selectedTemplate: "modern-clean",
          schemaVersion: 1,
          document: {
            personalInfo: {
              fullName: "CV Gốc Của User A",
              headline: "Frontend Intern",
              email: USER_A.email,
              phone: "0900000001",
              location: "TP.HCM",
            },
            summary: "Tóm tắt CV A.",
            education: [],
            experience: [],
            projects: [],
            skills: [],
            links: [],
            achievements: [],
          },
          createdAt: "2026-12-14T07:00:00.000000Z",
          updatedAt: "2026-12-14T07:00:00.000000Z",
        },
      ],
      [USER_B.id]: [
        {
          id: "dddddddd-dddd-4ddd-8ddd-ddddddddddd1",
          title: "CV Riêng Của User B",
          selectedTemplate: "modern-clean",
          schemaVersion: 1,
          document: {
            personalInfo: {
              fullName: "CV Riêng Của User B",
              headline: "Backend Intern",
              email: USER_B.email,
              phone: "0900000002",
              location: "Hà Nội",
            },
            summary: "Tóm tắt CV B.",
            education: [],
            experience: [],
            projects: [],
            skills: [],
            links: [],
            achievements: [],
          },
          createdAt: "2026-12-14T07:30:00.000000Z",
          updatedAt: "2026-12-14T07:30:00.000000Z",
        },
      ],
    },
  };

  let achUuidSeq = 10;
  let cvUuidSeq = 10;

  // Giải mã Bearer token hiện hành; cho phép kiểm riêng token hết hạn ở tầng API /api/v1/*.
  function resolveAuth(req, checkForcedExpired = false) {
    const authHeader = req.headers.authorization || "";
    if (!authHeader.startsWith("Bearer ")) {
      return null;
    }
    const token = authHeader.slice(7);
    if (checkForcedExpired && state.forcedExpiredTokens.has(token)) {
      return { token, expired: true, userId: null };
    }
    const record = tokens.get(token);
    if (!record || record.expired) {
      return { token, expired: true, userId: null };
    }
    return { token, expired: false, userId: record.userId, email: record.email };
  }

  // Xử lý toàn bộ endpoint /api/v1/* sau khi Bearer token đã được xác thực hợp lệ.
  async function handleApiRoute(req, res, url, pathname, method, auth) {
    if (pathname === "/api/v1/me/profile" && method === "GET") {
      sendJson(req, res, 200, {
        id: auth.userId,
        email: auth.email,
        fullName: auth.userId === USER_A.id ? "Nguyễn Văn A" : "Trần Thị B",
        phone: "0912345678",
        avatarUrl: null,
        updatedAt: "2026-12-14T10:00:00.000000Z",
      });
      return;
    }

    if (pathname === "/api/v1/cv-templates" && method === "GET") {
      sendJson(req, res, 200, {
        items: [
          { code: "modern-clean", name: "Modern Professional", isAtsFriendly: null, isActive: true },
          {
            code: "engineering-project-focused",
            name: "Engineering & Projects",
            isAtsFriendly: null,
            isActive: true,
          },
          { code: "harvard-classic", name: "Classic Professional", isAtsFriendly: null, isActive: true },
        ],
      });
      return;
    }

    // CRUD CV giả lập.
    if (pathname === "/api/v1/cvs" && method === "GET") {
      sendJson(req, res, 200, { items: state.cvsByUser[auth.userId] ?? [] });
      return;
    }

    if (pathname === "/api/v1/cvs" && method === "POST") {
      const body = await readJsonBody(req);
      cvUuidSeq += 1;
      const now = new Date().toISOString();
      const created = {
        id: `cccccccc-cccc-4ccc-8ccc-0000000000${cvUuidSeq}`,
        title: body.title,
        selectedTemplate: body.selectedTemplate,
        schemaVersion: 1,
        document: body.document,
        createdAt: now,
        updatedAt: now,
      };
      state.cvsByUser[auth.userId].unshift(created);
      sendJson(req, res, 201, created);
      return;
    }

    if (pathname.startsWith("/api/v1/cvs/")) {
      const cvId = decodeURIComponent(pathname.slice("/api/v1/cvs/".length));
      const list = state.cvsByUser[auth.userId] ?? [];
      const index = list.findIndex((item) => item.id === cvId);

      if (method === "GET") {
        if (index < 0) {
          sendJson(req, res, 404, { code: "CV_NOT_FOUND" });
          return;
        }
        sendJson(req, res, 200, list[index]);
        return;
      }

      if (method === "PATCH") {
        if (index < 0) {
          sendJson(req, res, 404, { code: "CV_NOT_FOUND" });
          return;
        }
        const body = await readJsonBody(req);
        const updated = {
          ...list[index],
          title: body.title ?? list[index].title,
          selectedTemplate: body.selectedTemplate ?? list[index].selectedTemplate,
          document: body.document ?? list[index].document,
          updatedAt: new Date().toISOString(),
        };
        list[index] = updated;
        sendJson(req, res, 200, updated);
        return;
      }

      if (method === "DELETE") {
        // Cho phép kịch bản race condition giữ DELETE của User A cho tới khi chuyển sang User B.
        if (state.cvDeleteDeferred && auth.userId === USER_A.id) {
          const deferred = state.cvDeleteDeferred;
          state.cvDeleteDeferred = null;
          deferred.onStarted?.();
          const outcome = await deferred.gate.promise;
          sendJson(req, res, outcome.status, outcome.body);
          return;
        }
        if (index < 0) {
          sendJson(req, res, 404, { code: "CV_NOT_FOUND" });
          return;
        }
        list.splice(index, 1);
        sendJson(req, res, 204, null);
        return;
      }
    }

    // CRUD Achievement Library giả lập theo đúng contract achievements-v1.md.
    if (pathname === "/api/v1/achievements" && method === "GET") {
      state.achievementCallsByUser.push({ userId: auth.userId, method: "GET" });
      if (state.achievementsListStatus !== 200) {
        sendJson(req, res, state.achievementsListStatus, {
          code: "ACHIEVEMENT_STORAGE_UNAVAILABLE",
        });
        return;
      }
      sendJson(req, res, 200, { items: state.achievementsByUser[auth.userId] ?? [] });
      return;
    }

    if (pathname === "/api/v1/achievements" && method === "POST") {
      const body = await readJsonBody(req);
      assert.equal(body.userId, undefined, "Frontend không được gửi userId lên POST achievement");
      assert.equal(body.ownerId, undefined, "Frontend không được gửi ownerId lên POST achievement");
      achUuidSeq += 1;
      const now = new Date().toISOString();
      const created = {
        id: `aaaaaaaa-aaaa-4aaa-8aaa-0000000000${achUuidSeq}`,
        title: String(body.title).trim(),
        description: String(body.description ?? "").trim(),
        itemType: body.itemType ?? null,
        sourceType: body.sourceType ?? "manual",
        githubRepoUrl: body.githubRepoUrl ?? null,
        repoDescriptionRaw: body.repoDescriptionRaw ?? null,
        role: body.role ?? null,
        techStack: Array.isArray(body.techStack) ? body.techStack : [],
        personalContribution: body.personalContribution ?? null,
        startDate: body.startDate ?? null,
        endDate: body.endDate ?? null,
        createdAt: now,
        updatedAt: now,
      };
      state.achievementsByUser[auth.userId].unshift(created);
      sendJson(req, res, 201, created);
      return;
    }

    if (pathname.startsWith("/api/v1/achievements/")) {
      const achId = decodeURIComponent(pathname.slice("/api/v1/achievements/".length));
      const list = state.achievementsByUser[auth.userId] ?? [];
      const index = list.findIndex((item) => item.id === achId);

      if (method === "GET") {
        if (index < 0) {
          sendJson(req, res, 404, { code: "ACHIEVEMENT_NOT_FOUND" });
          return;
        }
        sendJson(req, res, 200, list[index]);
        return;
      }

      if (method === "PATCH") {
        if (index < 0) {
          sendJson(req, res, 404, { code: "ACHIEVEMENT_NOT_FOUND" });
          return;
        }
        const body = await readJsonBody(req);
        state.patchRequests.push({ userId: auth.userId, id: achId, body });
        const updated = {
          ...list[index],
          ...body,
          updatedAt: new Date().toISOString(),
        };
        list[index] = updated;
        sendJson(req, res, 200, updated);
        return;
      }

      if (method === "DELETE") {
        if (index < 0) {
          sendJson(req, res, 404, { code: "ACHIEVEMENT_NOT_FOUND" });
          return;
        }
        list.splice(index, 1);
        sendJson(req, res, 204, null);
        return;
      }
    }

    // SeekerBot endpoint giả lập để kiểm tra hủy request và xóa hội thoại khi đổi tài khoản.
    if (
      (pathname === "/api/v1/seekerbot/suggestions" || pathname === "/api/v1/seekerbot/advice") &&
      method === "POST"
    ) {
      const body = await readJsonBody(req);
      state.seekerbotRequests.push({ userId: auth.userId, pathname, body });
      if (state.seekerbotDeferred && auth.userId === USER_A.id) {
        const deferred = state.seekerbotDeferred;
        state.seekerbotDeferred = null;
        deferred.onStarted?.();
        const outcome = await deferred.gate.promise;
        sendJson(req, res, outcome.status, outcome.body);
        return;
      }
      sendJson(req, res, 200, {
        message: `Phản hồi SeekerBot cho ${auth.email}`,
        suggestions: body.target
          ? [
              {
                id: `sug-${Date.now()}`,
                target: body.target,
                replacementText: "Mô tả đã cải thiện.",
              },
            ]
          : [],
      });
      return;
    }

    sendJson(req, res, 404, { code: "NOT_FOUND" });
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    const pathname = url.pathname;
    const method = req.method || "GET";

    if (method === "OPTIONS") {
      sendJson(req, res, 204, null);
      return;
    }

    // Supabase Auth endpoints giả lập.
    if (pathname === "/auth/v1/token" && method === "POST") {
      const grantType = url.searchParams.get("grant_type");
      const body = await readJsonBody(req);
      if (grantType === "password") {
        const matched = [USER_A, USER_B].find(
          (u) => u.email === body.email && u.password === body.password,
        );
        if (!matched) {
          sendJson(req, res, 400, { error: "invalid_grant" });
          return;
        }
        sendJson(req, res, 200, issueSession(matched));
        return;
      }
      if (grantType === "refresh_token") {
        state.refreshCalls += 1;
        const refreshToken = String(body.refresh_token || "");
        const matched = refreshToken.includes(USER_B.id) ? USER_B : USER_A;
        sendJson(req, res, 200, issueSession(matched));
        return;
      }
    }

    if (pathname === "/auth/v1/user" && method === "GET") {
      const auth = resolveAuth(req, false);
      if (!auth || auth.expired || !auth.userId) {
        sendJson(req, res, 401, { message: "Invalid JWT" });
        return;
      }
      sendJson(req, res, 200, {
        id: auth.userId,
        email: auth.email,
        aud: "authenticated",
        role: "authenticated",
      });
      return;
    }

    if (pathname === "/auth/v1/logout" && method === "POST") {
      sendJson(req, res, 204, null);
      return;
    }

    // Các endpoint Backend API đều yêu cầu Bearer token hợp lệ.
    if (pathname.startsWith("/api/v1/")) {
      const auth = resolveAuth(req, true);
      if (!auth || auth.expired || !auth.userId) {
        sendJson(req, res, 401, { code: "UNAUTHENTICATED", message: "Unauthorized" });
        return;
      }
      await handleApiRoute(req, res, url, pathname, method, auth);
      return;
    }

    sendJson(req, res, 404, { code: "NOT_FOUND" });
  });

  return { server, state, tokens };
}

// Chờ HTTP server của Next.js sẵn sàng phản hồi trước khi mở trình duyệt Edge.
async function waitForHttpReady(url, nextLogs, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.status > 0) {
        return;
      }
    } catch {
      // Thử lại sau mỗi 300ms khi Next.js đang khởi động.
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(
    `Next.js server không sẵn sàng trong ${timeoutMs}ms tại ${url}\n--- Next.js logs ---\n${nextLogs.join("")}`,
  );
}

// Thực hiện đăng nhập trên trang /login với tài khoản mock cục bộ.
async function signInOnPage(page, baseUrl, account) {
  await page.goto(`${baseUrl}/login?next=/cv-builder`, { waitUntil: "networkidle" });
  await page.locator('input[type="email"]').fill(account.email);
  await page.locator('input[type="password"]').fill(account.password);
  // Chọn theo tên truy cập để không nhầm nút Google OAuth cùng thuộc kiểu submit.
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  // Xác nhận route và trạng thái user thật sau login, không để URL chuyển tạm thời thành PASS.
  try {
    await page.waitForURL((url) => url.pathname === "/cv-builder", { timeout: 20_000 });
    await page.getByText(`Tài khoản: ${account.email}`, { exact: true }).waitFor({ timeout: 10_000 });
  } catch (error) {
    console.error("[MOCK-BROWSER] Login chưa xác nhận được phiên ở route đích:", page.url(), await page.locator("body").innerText());
    throw error;
  }
}

async function main() {
  const mockPort = await getFreePort();
  const appPort = await getFreePort();
  const mockUrl = `http://127.0.0.1:${mockPort}`;
  const appUrl = `http://127.0.0.1:${appPort}`;

  const { server, state, tokens } = createMockPlatform();
  await new Promise((resolve) => server.listen(mockPort, "127.0.0.1", resolve));

  const mockDistDir = ".next/mock-browser-e2e";
  const mockDistAbs = path.join(process.cwd(), mockDistDir);
  const tsconfigPath = path.join(process.cwd(), "tsconfig.json");
  const originalTsconfig = fs.readFileSync(tsconfigPath, "utf8");
  const nextLogs = [];

  const nextCliPath = "node_modules/next/dist/bin/next";
  const nextProcess = spawn(
    process.execPath,
    [nextCliPath, "dev", "-p", String(appPort), "-H", "127.0.0.1"],
    {
      cwd: process.cwd(),
      env: {
        ...process.env,
        HIREUS_NEXT_DIST_DIR: mockDistDir,
        NEXT_PUBLIC_SUPABASE_URL: mockUrl,
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_local_mock_only",
        NEXT_PUBLIC_API_BASE_URL: mockUrl,
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  nextProcess.stdout?.on("data", (chunk) => nextLogs.push(chunk.toString("utf8")));
  nextProcess.stderr?.on("data", (chunk) => nextLogs.push(chunk.toString("utf8")));

  let browser;
  try {
    await waitForHttpReady(`${appUrl}/login`, nextLogs);
    const { chromium } = await import(pathToFileURL(PLAYWRIGHT_CORE_PATH).href);
    browser = await chromium.launch({
      executablePath: EDGE_PATH,
      headless: true,
    });

    // KỊCH BẢN 1 & 2: Achievement Library CRUD, giữ metadata ẩn khi PATCH, Snapshot Independence và lỗi 503 không fallback localStorage.
    {
      const context = await browser.newContext({ viewport: { width: 1440, height: 960 } });
      const page = await context.newPage();
      page.on("dialog", (dialog) => dialog.accept());

      await signInOnPage(page, appUrl, USER_A);
      await page.getByRole("button", { name: "Ngân hàng thành tựu" }).click();
      await page.getByText("Dự án GitHub có metadata ẩn").waitFor({ timeout: 10_000 });

      // Tạo thành tựu mới qua form tối giản.
      await page.getByRole("button", { name: "Thêm thành tựu" }).first().click();
      await page.locator("#achievement-title").fill("Giải Nhất Olympic Tin Học");
      await page.locator("#achievement-description").fill("Thuật toán tối ưu đồ thị.");
      await page.getByRole("button", { name: "Lưu thành tựu" }).click();
      await page.getByText("Giải Nhất Olympic Tin Học").waitFor({ timeout: 10_000 });

      // Sửa riêng tiêu đề của bản ghi có metadata ẩn -> PATCH chỉ gửi { title } và giữ nguyên metadata.
      const hiddenRow = page.locator("li", { hasText: "Dự án GitHub có metadata ẩn" });
      await hiddenRow.getByRole("button", { name: "Sửa" }).click();
      await page.locator("#achievement-title").fill("Dự án GitHub đã đổi tên");
      await page.getByRole("button", { name: "Lưu thay đổi" }).click();
      await page.getByText("Dự án GitHub đã đổi tên").waitFor({ timeout: 10_000 });

      assert.equal(state.patchRequests.length, 1);
      assert.deepEqual(state.patchRequests[0].body, { title: "Dự án GitHub đã đổi tên" });
      const updatedRecord = state.achievementsByUser[USER_A.id].find(
        (item) => item.id === "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
      );
      assert.equal(updatedRecord.role, "Tech Lead");
      assert.deepEqual(updatedRecord.techStack, ["Next.js", "PostgreSQL"]);
      assert.equal(updatedRecord.personalContribution, "Phụ trách thiết kế kiến trúc.");

      // Reload trang và mở lại tab để xác nhận dữ liệu tải từ Backend thật.
      await page.reload({ waitUntil: "networkidle" });
      await page.getByRole("button", { name: "Ngân hàng thành tựu" }).click();
      await page.getByText("Giải Nhất Olympic Tin Học").waitFor({ timeout: 10_000 });

      // Kiểm tra lỗi 503 không fallback localStorage dù localStorage có dữ liệu rác.
      await page.evaluate(() => {
        window.localStorage.setItem(
          "hireus:cv-builder:achievements:development:v1",
          JSON.stringify({
            schemaVersion: 1,
            items: [{ id: "local-fake", title: "Dữ liệu localStorage giả", description: "Không được lộ" }],
          }),
        );
      });
      state.achievementsListStatus = 503;
      await page.reload({ waitUntil: "networkidle" });
      await page.getByRole("button", { name: "Ngân hàng thành tựu" }).click();
      try {
        await page.getByText("Không tải được Achievement Library").waitFor({ timeout: 10_000 });
      } catch (err) {
        console.error("[DEBUG-503] Body text:\n", await page.locator("body").innerText());
        console.error("[DEBUG-503] Achievement API calls:", state.achievementCallsByUser);
        throw err;
      }
      const body503 = await page.locator("body").innerText();
      assert.ok(!body503.includes("Dữ liệu localStorage giả"), "Không được fallback localStorage khi Backend trả 503.");
      state.achievementsListStatus = 200;

      // Tạo CV mới -> mở Achievement Picker -> chọn thành tựu -> lưu CV -> sửa/xóa thành tựu gốc -> kiểm tra snapshot độc lập.
      await page.goto(`${appUrl}/cv-builder/new`, { waitUntil: "networkidle" });
      await page.locator("#cv-full-name").fill("CV Kiểm Tra Snapshot");
      await page.getByRole("button", { name: "Thêm từ ngân hàng thành tựu" }).click();
      await page.getByRole("button", { name: /Giải Nhất Olympic Tin Học/ }).click();
      await page.getByText("Thuật toán tối ưu đồ thị.").last().waitFor({ timeout: 10_000 });
      await page.getByRole("button", { name: "Thêm vào CV" }).click();
      await page.getByRole("button", { name: "Lưu CV" }).click();
      await page.waitForURL(/\/cv-builder\/[0-9a-f-]{36}$/i, { timeout: 15_000 });
      const savedCvPath = new URL(page.url()).pathname;

      // Quay về Dashboard sửa và xóa thành tựu gốc.
      await page.goto(`${appUrl}/cv-builder`, { waitUntil: "networkidle" });
      await page.getByRole("button", { name: "Ngân hàng thành tựu" }).click();
      const targetRow = page.locator("li", { hasText: "Giải Nhất Olympic Tin Học" });
      await targetRow.getByRole("button", { name: "Sửa" }).click();
      await page.locator("#achievement-title").fill("Tiêu đề mới trên thư viện");
      await page.getByRole("button", { name: "Lưu thay đổi" }).click();
      const renamedRow = page.locator("li", { hasText: "Tiêu đề mới trên thư viện" });
      await renamedRow.waitFor({ timeout: 10_000 });
      await renamedRow.getByRole("button", { name: "Xóa" }).click();
      await renamedRow.waitFor({ state: "detached", timeout: 10_000 });

      // Mở lại CV đã lưu và xác nhận snapshot thành tựu trong CV vẫn giữ nguyên giá trị lúc chọn.
      await page.goto(`${appUrl}${savedCvPath}`, { waitUntil: "networkidle" });
      const snapshotTitle = await page.locator('input[id^="achievement-title-"]').first().inputValue();
      assert.equal(snapshotTitle, "Giải Nhất Olympic Tin Học");
      await context.close();
      console.log("[MOCK-BROWSER] PASS Kịch bản 1 & 2: Achievement CRUD, giữ metadata, lỗi 503 & Snapshot Independence.");
    }

    // KỊCH BẢN 3: Single-flight token refresh khi Workspace bắn nhiều request đồng thời nhận 401.
    {
      const context = await browser.newContext({ viewport: { width: 1440, height: 960 } });
      const page = await context.newPage();
      await signInOnPage(page, appUrl, USER_A);

      // Đánh dấu mọi access token hiện có là hết hạn ở tầng API rồi click thẳng vào thẻ CV để Workspace bắn đồng thời GET cv & templates cùng gặp 401.
      await page.getByText("CV Gốc Của User A").first().waitFor({ timeout: 10_000 });
      for (const tokenKey of tokens.keys()) {
        state.forcedExpiredTokens.add(tokenKey);
      }
      state.refreshCalls = 0;

      await page.locator("article", { hasText: "CV Gốc Của User A" }).locator("a").click();
      await page.waitForURL(/\/cv-builder\/cccccccc-cccc-4ccc-8ccc-ccccccccccc1$/, {
        timeout: 15_000,
      });
      await page.locator("#cv-full-name").waitFor({ timeout: 10_000 });
      await page.waitForFunction(
        () => document.querySelector("#cv-full-name")?.value === "CV Gốc Của User A",
        { timeout: 10_000 },
      );
      const loadedName = await page.locator("#cv-full-name").inputValue();
      assert.equal(loadedName, "CV Gốc Của User A");
      assert.equal(
        state.refreshCalls,
        1,
        `Single-flight refresh phải chỉ gọi refreshSession đúng 1 lần khi nhiều API cùng gặp 401 (nhận ${state.refreshCalls}).`,
      );
      await context.close();
      console.log("[MOCK-BROWSER] PASS Kịch bản 3: Single-flight refresh khi nhiều request gặp 401 đồng thời.");
    }

    // KỊCH BẢN 4: Race condition chuyển tài khoản đa tab (BroadcastChannel thật của Supabase SSR).
    {
      const context = await browser.newContext({ viewport: { width: 1440, height: 960 } });
      const tab1 = await context.newPage();
      const tab2 = await context.newPage();
      tab1.on("dialog", (dialog) => dialog.accept());

      await signInOnPage(tab1, appUrl, USER_A);
      await tab1.getByText("CV Gốc Của User A").first().waitFor({ timeout: 10_000 });

      // 4A. Tab 1 bấm Xóa CV của User A -> mock giữ request ở trạng thái chờ -> Tab 2 đăng nhập sang User B -> thả lỗi 401 cho request cũ của A.
      const deleteStarted = createDeferred();
      const deleteGate = createDeferred();
      state.cvDeleteDeferred = {
        onStarted: () => deleteStarted.resolve(),
        gate: deleteGate,
      };
      const cardA = tab1.locator("article", { hasText: "CV Gốc Của User A" });
      await cardA.getByRole("button", { name: "Xóa CV" }).click();
      await deleteStarted.promise;

      // Tab 2 đăng xuất A và đăng nhập User B trong cùng BrowserContext.
      await tab2.goto(`${appUrl}/cv-builder`, { waitUntil: "networkidle" });
      await tab2.locator("aside").getByRole("button", { name: "Đăng xuất" }).click();
      await tab2.waitForURL(/\/login/, { timeout: 15_000 });
      await signInOnPage(tab2, appUrl, USER_B);
      await tab1.bringToFront();

      // Đợi Tab 1 tự đồng bộ sang tài khoản User B qua auth state sync của trình duyệt.
      await tab1.getByTitle(USER_B.email).first().waitFor({ timeout: 15_000 });

      await tab1.getByText("CV Riêng Của User B").first().waitFor({ timeout: 10_000 });

      // Thả HTTP 401 trễ cho request DELETE cũ của User A.
      deleteGate.resolve({ status: 401, body: { code: "UNAUTHENTICATED" } });
      await tab1.waitForTimeout(300);

      // Xác nhận phiên User B vẫn nguyên vẹn, không bị hết hạn và không hiện lỗi xóa của A.
      const tab1Body = await tab1.locator("body").innerText();
      assert.ok(tab1Body.includes(`Tài khoản: ${USER_B.email}`), "401 trễ của A không được làm hết hạn phiên User B.");
      assert.ok(tab1Body.includes("CV Riêng Của User B"), "Danh sách CV của User B phải giữ nguyên.");
      assert.ok(!tab1Body.includes("CV Gốc Của User A"), "CV của User A không được xuất hiện trên Dashboard User B.");
      assert.ok(!tab1Body.includes("Phiên đăng nhập đã hết hạn"), "Không được hiển thị banner hết phiên của A trên UI B.");

      // 4B. Tab 1 đang mở modal chỉnh sửa Achievement dưới B -> chuyển ngược sang A -> modal tự đóng, không gửi PATCH dưới A.
      await tab1.getByRole("button", { name: "Ngân hàng thành tựu" }).click();
      await tab1.getByText("Thành tựu riêng của User B").waitFor({ timeout: 10_000 });
      await tab1.locator("li", { hasText: "Thành tựu riêng của User B" }).getByRole("button", { name: "Sửa" }).click();
      await tab1.locator("#achievement-title").fill("Bản nháp modal của User B");
      const patchCountBeforeSwitch = state.patchRequests.length;

      await tab2.locator("aside").getByRole("button", { name: "Đăng xuất" }).click();
      await tab2.waitForURL(/\/login/, { timeout: 15_000 });
      await signInOnPage(tab2, appUrl, USER_A);
      await tab1.bringToFront();

      await tab1.getByText(`Tài khoản: ${USER_A.email}`).waitFor({ timeout: 15_000 });
      await tab1.locator("#achievement-title").waitFor({ state: "detached", timeout: 10_000 });
      assert.equal(state.patchRequests.length, patchCountBeforeSwitch, "Modal của B không được gửi PATCH dưới tài khoản A.");

      // 4C. Trên CV Editor: gửi SeekerBot đang chờ + mở Achievement Picker dưới A -> chuyển sang B -> hủy request AI, reset hội thoại và đóng Picker.
      await tab1.goto(`${appUrl}/cv-builder/new`, { waitUntil: "networkidle" });
      await tab1.locator("#cv-summary").fill("Tóm tắt CV của User A cần AI sửa.");

      const aiStarted = createDeferred();
      const aiGate = createDeferred();
      state.seekerbotDeferred = {
        onStarted: () => aiStarted.resolve(),
        gate: aiGate,
      };
      await tab1.locator("#ai-assistant-prompt").fill("Cải thiện phần giới thiệu giúp tôi");
      await tab1.getByRole("button", { name: "Gửi yêu cầu SeekerBot" }).click();
      await aiStarted.promise;

      await tab1.getByRole("button", { name: "Thêm từ ngân hàng thành tựu" }).click();
      await tab1.getByText("Dự án GitHub đã đổi tên").waitFor({ timeout: 10_000 });

      await tab2.locator("aside").getByRole("button", { name: "Đăng xuất" }).click();
      await tab2.waitForURL(/\/login/, { timeout: 15_000 });
      await signInOnPage(tab2, appUrl, USER_B);
      await tab1.bringToFront();

      await tab1.getByTitle(USER_B.email).first().waitFor({ timeout: 15_000 });
      // Thả phản hồi trễ của SeekerBot User A sau khi Tab 1 đã là User B.
      aiGate.resolve({
        status: 200,
        body: {
          message: "PHẢN HỒI TRỄ CỦA USER A KHÔNG ĐƯỢC HIỂN THỊ",
          suggestions: [
            {
              id: "late-sug-a",
              target: { section: "summary", itemId: null, field: "summary" },
              replacementText: "Nội dung trễ của User A",
            },
          ],
        },
      });
      await tab1.waitForTimeout(300);

      const editorBodyB = await tab1.locator("body").innerText();
      assert.ok(!editorBodyB.includes("PHẢN HỒI TRỄ CỦA USER A"), "Phản hồi SeekerBot trễ của A không được xuất hiện ở User B.");
      assert.ok(!editorBodyB.includes("Dự án GitHub đã đổi tên"), "Achievement Picker của A phải bị đóng và xóa sạch.");
      assert.equal(await tab1.locator("#cv-summary").inputValue(), "", "Bản nháp CV của A không được giữ lại sang User B.");

      // Mở lại Achievement Picker dưới User B phải chỉ thấy thành tựu của B.
      await tab1.getByRole("button", { name: "Thêm từ ngân hàng thành tựu" }).click();
      await tab1.getByText("Thành tựu riêng của User B").waitFor({ timeout: 10_000 });
      await context.close();
      console.log("[MOCK-BROWSER] PASS Kịch bản 4: Account switching đa tab cô lập Dashboard, Modal, Achievement Picker & SeekerBot.");
    }

    // KỊCH BẢN 5: Kiểm tra thao tác người dùng, accessibility cơ bản và bố cục mobile của SeekerBot.
    {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const page = await context.newPage();
      await signInOnPage(page, appUrl, USER_A);
      await page.goto(`${appUrl}/cv-builder/new`, { waitUntil: "networkidle" });
      // Chạy axe-core đã có sẵn trong toolchain để rà WCAG trên màn hình CV Builder mobile.
      await page.addScriptTag({ path: path.resolve("node_modules/axe-core/axe.min.js") });
      const accessibility = await page.evaluate(async () =>
        window.axe.run(document, {
          runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
        }),
      );
      // Lấy DOM node, style tính toán và tên hiển thị để Tech Lead có thể review manual item.
      const incompleteDom = await page.evaluate(
        (checks) =>
          checks.flatMap((check) =>
            check.nodes.flatMap((node) =>
              node.target.map((selector) => {
                const element = document.querySelector(selector);
                if (!element) {
                  return { id: check.id, selector, found: false };
                }
                const style = getComputedStyle(element);
                const control = element instanceof HTMLElement ? element : null;
                const labels = element instanceof HTMLInputElement || element instanceof HTMLSelectElement || element instanceof HTMLTextAreaElement
                  ? Array.from(element.labels ?? []).map((label) => label.innerText.trim())
                  : [];
                const ancestors = [];
                for (let parent = element, depth = 0; parent && depth < 6; parent = parent.parentElement, depth += 1) {
                  const parentStyle = getComputedStyle(parent);
                  ancestors.push({
                    tagName: parent.tagName,
                    className: typeof parent.className === "string" ? parent.className : "",
                    visibleText: (parent.textContent ?? "").trim().slice(0, 100),
                    color: parentStyle.color,
                    backgroundColor: parentStyle.backgroundColor,
                    backgroundImage: parentStyle.backgroundImage,
                    opacity: parentStyle.opacity,
                  });
                }
                return {
                  id: check.id,
                  selector,
                  found: true,
                  tagName: element.tagName,
                  role: element.getAttribute("role"),
                  visibleText: (element.textContent ?? "").trim().slice(0, 180),
                  ariaHidden: element.getAttribute("aria-hidden"),
                  ariaLabel: element.getAttribute("aria-label"),
                  ariaLabelledBy: element.getAttribute("aria-labelledby"),
                  title: element.getAttribute("title"),
                  associatedLabels: labels,
                  computed: {
                    color: style.color,
                    backgroundColor: style.backgroundColor,
                    fontSize: style.fontSize,
                    fontWeight: style.fontWeight,
                    opacity: style.opacity,
                  },
                  ancestors,
                  interaction: {
                    tabIndex: control?.tabIndex ?? null,
                    disabled: control && "disabled" in control ? Boolean(control.disabled) : null,
                    ariaExpanded: element.getAttribute("aria-expanded"),
                    ariaPressed: element.getAttribute("aria-pressed"),
                  },
                };
              }),
            ),
          ),
        accessibility.incomplete.map((check) => ({
          id: check.id,
          nodes: check.nodes.map((node) => ({ target: node.target })),
        })),
      );
      const backLink = page.getByRole("link", { name: /CV của tôi/ });
      // Xác nhận tên truy cập chứa nhãn hiển thị và mũi tên chỉ là ký hiệu trang trí.
      assert.match(await backLink.innerText(), /CV của tôi/);
      assert.equal(await backLink.locator('span[aria-hidden="true"]').innerText(), "←");
      const defaultLinkStyle = await backLink.evaluate((element) => {
        const style = getComputedStyle(element);
        return { text: element.innerText, color: style.color, backgroundColor: style.backgroundColor };
      });
      // Tính tương phản foreground với nền đặc gần nhất thay vì coi nền trong suốt là màu đen.
      const measureContrast = (selector) =>
        page.evaluate((targetSelector) => {
          const element = document.querySelector(targetSelector);
          if (!element) throw new Error(`Không tìm thấy phần tử ${targetSelector} để đo contrast.`);
          const rgb = (value) => (value.match(/[\d.]+/g) ?? []).map(Number);
          const foreground = rgb(getComputedStyle(element).color).slice(0, 3);
          let background = null;
          for (let current = element; current; current = current.parentElement) {
            const channels = rgb(getComputedStyle(current).backgroundColor);
            if (channels.length < 4 || channels[3] > 0) {
              background = channels.slice(0, 3);
              break;
            }
          }
          if (!background) throw new Error(`Không tìm thấy nền đặc cho ${targetSelector}.`);
          const luminance = (channels) => {
            const values = channels.map((channel) => {
              const normalized = channel / 255;
              return normalized <= 0.04045
                ? normalized / 12.92
                : ((normalized + 0.055) / 1.055) ** 2.4;
            });
            return 0.2126 * values[0] + 0.7152 * values[1] + 0.0722 * values[2];
          };
          const first = luminance(foreground);
          const second = luminance(background);
          return {
            ratio: (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05),
            foreground,
            background,
          };
        }, selector);
      const defaultContrast = await measureContrast('header a[href="/cv-builder"]');
      assert.ok(defaultContrast.ratio >= 4.5, `Contrast link mặc định phải đạt 4.5:1; nhận ${defaultContrast.ratio}.`);
      await backLink.hover();
      const hoverLinkStyle = await backLink.evaluate((element) => {
        const style = getComputedStyle(element);
        return { color: style.color, backgroundColor: style.backgroundColor };
      });
      const hoverContrast = await measureContrast('header a[href="/cv-builder"]');
      assert.ok(hoverContrast.ratio >= 4.5, `Contrast link hover phải đạt 4.5:1; nhận ${hoverContrast.ratio}.`);
      await backLink.focus();
      const focusLinkStyle = await backLink.evaluate((element) => {
        const style = getComputedStyle(element);
        return {
          color: style.color,
          outlineColor: style.outlineColor,
          outlineStyle: style.outlineStyle,
          outlineWidth: style.outlineWidth,
        };
      });
      const focusContrast = await measureContrast('header a[href="/cv-builder"]');
      assert.ok(focusContrast.ratio >= 4.5, `Contrast link focus phải đạt 4.5:1; nhận ${focusContrast.ratio}.`);
      const draftNotice = "Bản nháp chỉ lưu trong phiên cho đến khi bạn bật lưu cục bộ Development và lưu CV.";
      const draftDisclosure = page.locator("summary[aria-label]").first();
      assert.equal(await draftDisclosure.getAttribute("aria-label"), draftNotice);
      assert.equal(await draftDisclosure.locator('[aria-hidden="true"]').innerText(), "i");
      const disclosureContrast = await measureContrast("summary[aria-label]");
      assert.ok(
        disclosureContrast.ratio >= 4.5,
        `Contrast disclosure thông tin phải đạt 4.5:1; nhận ${disclosureContrast.ratio}.`,
      );
      await draftDisclosure.focus();
      await page.keyboard.press("Enter");
      const disclosureOpened = await draftDisclosure.evaluate((element) => element.parentElement?.open === true);
      const disclosureNoteVisible = await page.getByText(draftNotice, { exact: true }).isVisible();
      await page.keyboard.press("Enter");
      const disclosureClosed = await draftDisclosure.evaluate((element) => element.parentElement?.open === false);
      assert.equal(disclosureOpened, true, "Disclosure thông tin nháp phải mở được bằng bàn phím.");
      assert.equal(disclosureNoteVisible, true, "Disclosure phải công bố nội dung trợ giúp khi mở.");
      assert.equal(disclosureClosed, true, "Disclosure thông tin nháp phải đóng được bằng bàn phím.");
      console.log(
        "[A11Y_INTERACTION] " +
          JSON.stringify({
            defaultLinkStyle,
            defaultContrast,
            hoverLinkStyle,
            hoverContrast,
            focusLinkStyle,
            focusContrast,
            disclosureContrast,
            disclosureOpened,
            disclosureNoteVisible,
            disclosureClosed,
          }),
      );
      console.log(
        "[A11Y] " +
          JSON.stringify({
            violations: accessibility.violations.map((violation) => ({
              id: violation.id,
              impact: violation.impact,
              description: violation.description,
              examples: violation.nodes.slice(0, 3).map((node) => ({
                target: node.target,
                summary: node.failureSummary,
              })),
            })),
            incomplete: accessibility.incomplete.map((check) => ({
              id: check.id,
              description: check.description,
              nodeCount: check.nodes.length,
            })),
            incompleteDom,
            passes: accessibility.passes.length,
          }),
      );
      const initialSummary = "Tóm tắt CV ban đầu do người dùng nhập.";
      await page.locator("#cv-summary").fill(initialSummary);
      const persistedBefore = JSON.stringify(state.cvsByUser[USER_A.id]);

      const prompt = page.getByLabel("Yêu cầu cải thiện CV");
      await prompt.fill("Cải thiện phần giới thiệu giúp tôi");
      await prompt.focus();
      await page.keyboard.press("Tab");
      assert.equal(
        await page.evaluate(() => document.activeElement?.getAttribute("aria-label")),
        "Gửi yêu cầu SeekerBot",
        "Điều hướng bàn phím từ prompt phải đến nút gửi có tên truy cập.",
      );
      for (const width of [360, 390, 768, 1440]) {
        await page.setViewportSize({ width, height: 844 });
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
          true,
          `Trang CV Builder không được tràn ngang ở viewport ${width}px.`,
        );
      }

      await page.getByRole("button", { name: "Gửi yêu cầu SeekerBot" }).click();
      const review = page.getByRole("region", { name: "SeekerBot đề xuất thay thế" });
      await review.waitFor({ timeout: 10_000 });
      assert.equal(await page.locator("#cv-summary").inputValue(), initialSummary, "Gợi ý không tự sửa CV.");

      await review.getByRole("button", { name: "Chấp nhận gợi ý" }).click();
      await page.waitForFunction(
        () => document.querySelector("#cv-summary")?.value === "Mô tả đã cải thiện.",
        { timeout: 10_000 },
      );
      await page.getByRole("button", { name: "Hoàn tác" }).click();
      assert.equal(await page.locator("#cv-summary").inputValue(), initialSummary, "Hoàn tác phải phục hồi nội dung ban đầu.");

      await prompt.fill("Cải thiện phần giới thiệu giúp tôi");
      await page.getByRole("button", { name: "Gửi yêu cầu SeekerBot" }).click();
      const secondReview = page.getByRole("region", { name: "SeekerBot đề xuất thay thế" }).last();
      await secondReview.waitFor({ timeout: 10_000 });
      await secondReview.getByRole("button", { name: "Bỏ qua" }).click();
      assert.equal(await page.locator("#cv-summary").inputValue(), initialSummary, "Bỏ qua không được sửa CV.");

      // Chặn request tại browser để tạo lỗi mạng thật ở phía client rồi kiểm tra thao tác thử lại.
      await page.route("**/api/v1/seekerbot/suggestions", (route) => route.abort("failed"));
      await prompt.fill("Cải thiện phần giới thiệu giúp tôi");
      await page.getByRole("button", { name: "Gửi yêu cầu SeekerBot" }).click();
      await page
        .getByRole("alert")
        .filter({ has: page.getByRole("button", { name: "Thử lại" }) })
        .waitFor({ timeout: 10_000 });
      const retryButton = page.getByRole("button", { name: "Thử lại" });
      await retryButton.waitFor({ state: "visible", timeout: 10_000 });
      await page.unroute("**/api/v1/seekerbot/suggestions");
      await retryButton.click();
      await page.getByRole("region", { name: "SeekerBot đề xuất thay thế" }).last().waitFor({ timeout: 10_000 });
      assert.equal(await page.locator("#cv-summary").inputValue(), initialSummary, "Retry chỉ đưa gợi ý, không tự áp dụng.");

      assert.equal(
        JSON.stringify(state.cvsByUser[USER_A.id]),
        persistedBefore,
        "Các thao tác gợi ý, bỏ qua và hoàn tác không tự lưu CV lên Backend.",
      );
      await context.close();
      console.log("[MOCK-BROWSER] PASS Kịch bản 5: SeekerBot apply/dismiss/undo/retry, không tự sửa/lưu CV, keyboard labels & mobile overflow.");
    }

    // KỊCH BẢN 6: Smoke-test route Job Matching và VMI với mock Backend chưa cung cấp nghiệp vụ thật.
    {
      const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      const page = await context.newPage();
      const pageErrors = [];
      page.on("pageerror", (error) => pageErrors.push(error.message));
      await signInOnPage(page, appUrl, USER_A);

      const jobMatchingResponse = await page.goto(`${appUrl}/job-matching`, { waitUntil: "domcontentloaded" });
      assert.equal(jobMatchingResponse?.status(), 200, "Route Job Matching phải tải qua App Shell.");
      await page.getByRole("heading", { name: "Lịch sử phân tích" }).waitFor({ timeout: 10_000 });

      const vmiResponse = await page.goto(`${appUrl}/vmi`, { waitUntil: "domcontentloaded" });
      assert.equal(vmiResponse?.status(), 200, "Route VMI phải tải qua App Shell.");
      await page.getByRole("heading", { name: "Phỏng vấn thử" }).waitFor({ timeout: 10_000 });
      await page.waitForTimeout(300);
      assert.deepEqual(pageErrors, [], "Hai route module không được phát sinh uncaught browser errors.");
      await context.close();
      console.log("[MOCK-BROWSER] PASS Kịch bản 6: Job Matching/VMI route smoke với Backend nghiệp vụ chưa kết nối.");
    }

    console.log("[MOCK-BROWSER] PASS TOÀN BỘ KIỂM THỬ TRÌNH DUYỆT MOCK.");
  } finally {
    await browser?.close().catch(() => undefined);
    killProcessTree(nextProcess);
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(mockDistAbs, { recursive: true, force: true });
    if (fs.readFileSync(tsconfigPath, "utf8") !== originalTsconfig) {
      fs.writeFileSync(tsconfigPath, originalTsconfig, "utf8");
    }
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack || error.message : String(error));
  process.exit(1);
});
