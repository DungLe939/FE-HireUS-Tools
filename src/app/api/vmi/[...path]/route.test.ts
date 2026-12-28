import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const authState = vi.hoisted(() => ({ token: null as string | null }));
vi.mock("@/lib/supabase/server", () => ({
  serverAccessToken: async () => authState.token,
}));

import { origin } from "@/lib/supabase/config";
import { GET, POST } from "./route";

// Kiểm thử BFF VMI với fetch giả lập; không kết nối Backend hoặc VMI provider thật.
describe("VMI BFF authentication and forwarding contract", () => {
  beforeEach(() => {
    authState.token = null;
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      new Response("ok", { status: 200, headers: { "content-type": "text/plain" } }),
    ));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  // Fail-closed khi production thiếu session hoặc Supabase không xác minh được token.
  it("production trả 401 và không gọi upstream nếu session không hợp lệ", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const request = new NextRequest(origin + "/api/vmi/sessions", {
      method: "POST",
      headers: { origin, authorization: "Bearer caller-forged-token", "x-mock-user-id": "user-from-client" },
      body: JSON.stringify({ title: "session" }),
    });
    const response = await POST(request, { params: Promise.resolve({ path: ["sessions"] }) });
    expect(response.status).toBe(401);
    expect(fetch).not.toHaveBeenCalled();
  });

  // NODE_ENV=development không được dùng làm lý do bỏ qua Supabase authentication.
  it("development trả 401 khi thiếu server session, không tạo bypass local", async () => {
    vi.stubEnv("NODE_ENV", "development");
    const request = new NextRequest(origin + "/api/vmi/sessions");
    const response = await GET(request, { params: Promise.resolve({ path: ["sessions"] }) });
    expect(response.status).toBe(401);
    expect(fetch).not.toHaveBeenCalled();
  });

  // Production luôn thay Authorization của browser bằng token lấy từ server session đã xác minh.
  it("production forward token đã xác minh và bỏ Authorization cùng mock identity giả", async () => {
    vi.stubEnv("NODE_ENV", "production");
    authState.token = "verified-session-token";
    const request = new NextRequest(origin + "/api/vmi/sessions", {
      method: "POST",
      headers: {
        origin,
        authorization: "Bearer caller-supplied-token",
        "x-mock-user-id": "attacker-selected-user",
        "content-type": "application/json",
      },
      body: JSON.stringify({ title: "session" }),
    });
    const response = await POST(request, { params: Promise.resolve({ path: ["sessions"] }) });
    expect(response.status).toBe(200);
    const calls = vi.mocked(fetch).mock.calls as unknown as Array<[RequestInfo | URL, RequestInit | undefined]>;
    const forwarded = new Headers(calls[0]?.[1]?.headers);
    expect(forwarded.get("authorization")).toBe("Bearer verified-session-token");
    expect(forwarded.has("x-mock-user-id")).toBe(false);
  });

  // Chỉ trong NODE_ENV=test, giữ x-mock-user-id contract hiện hữu của TempAuthGuard.
  it("test mode giữ test-only mock identity khi Supabase token không được cấu hình", async () => {
    vi.stubEnv("NODE_ENV", "test");
    const request = new NextRequest(origin + "/api/vmi/sessions", {
      method: "POST",
      headers: { origin, "x-mock-user-id": "test-user-a" },
      body: JSON.stringify({ title: "session" }),
    });
    const response = await POST(request, { params: Promise.resolve({ path: ["sessions"] }) });
    expect(response.status).toBe(200);
    const calls = vi.mocked(fetch).mock.calls as unknown as Array<[RequestInfo | URL, RequestInit | undefined]>;
    const forwarded = new Headers(calls[0]?.[1]?.headers);
    expect(forwarded.get("x-mock-user-id")).toBe("test-user-a");
    expect(forwarded.has("authorization")).toBe(false);
  });

  // Từ chối POST cross-origin trước khi đọc hoặc forward body.
  it("production trả 403 và không gọi upstream cho POST cross-origin", async () => {
    vi.stubEnv("NODE_ENV", "production");
    authState.token = "verified-session-token";
    const request = new NextRequest(origin + "/api/vmi/sessions", {
      method: "POST",
      headers: { origin: "https://attacker.example" },
      body: JSON.stringify({ title: "session" }),
    });
    const response = await POST(request, { params: Promise.resolve({ path: ["sessions"] }) });
    expect(response.status).toBe(403);
    expect(fetch).not.toHaveBeenCalled();
  });

  // Giữ nguyên query, multipart bytes và status/body upstream cho các method trong contract.
  it("forward GET query và POST multipart payload không làm mất bytes", async () => {
    vi.stubEnv("NODE_ENV", "production");
    authState.token = "verified-session-token";
    const queryRequest = new NextRequest(origin + "/api/vmi/sessions?limit=3&offset=7");
    await GET(queryRequest, { params: Promise.resolve({ path: ["sessions"] }) });
    const postBody = new TextEncoder().encode("--test-boundary\r\nContent-Disposition: form-data; name=\"audio\"\r\n\r\nwav-bytes\r\n--test-boundary--");
    const postRequest = new NextRequest(origin + "/api/vmi/sessions/session-a/transcribe?language=vi", {
      method: "POST",
      headers: {
        origin,
        "content-type": "multipart/form-data; boundary=test-boundary",
      },
      body: postBody,
    });
    await POST(postRequest, { params: Promise.resolve({ path: ["sessions", "session-a", "transcribe"] }) });

    const calls = vi.mocked(fetch).mock.calls as unknown as Array<[RequestInfo | URL, RequestInit | undefined]>;
    expect(String(calls[0]?.[0])).toContain("/vmi/sessions?limit=3&offset=7");
    expect(String(calls[1]?.[0])).toContain("/vmi/sessions/session-a/transcribe?language=vi");
    const forwardedBody = calls[1]?.[1]?.body as ArrayBuffer;
    expect(new Uint8Array(forwardedBody)).toEqual(postBody);
  });

  // Backend status/body được chuyển tiếp; network failure giữ error contract 502 hiện có.
  it("truyền 401/403 upstream và đổi lỗi mạng thành VMI_BACKEND_UNREACHABLE", async () => {
    vi.stubEnv("NODE_ENV", "production");
    authState.token = "verified-session-token";
    vi.mocked(fetch).mockResolvedValueOnce(new Response("denied", { status: 401 }));
    vi.mocked(fetch).mockResolvedValueOnce(new Response("forbidden", { status: 403 }));
    const first = await GET(new NextRequest(origin + "/api/vmi/sessions"), {
      params: Promise.resolve({ path: ["sessions"] }),
    });
    const second = await GET(new NextRequest(origin + "/api/vmi/sessions"), {
      params: Promise.resolve({ path: ["sessions"] }),
    });
    expect(first.status).toBe(401);
    expect(await first.text()).toBe("denied");
    expect(second.status).toBe(403);
    expect(await second.text()).toBe("forbidden");

    vi.mocked(fetch).mockRejectedValueOnce(new Error("network details"));
    const failed = await GET(new NextRequest(origin + "/api/vmi/sessions"), {
      params: Promise.resolve({ path: ["sessions"] }),
    });
    expect(failed.status).toBe(502);
    const failureBody = await failed.text();
    expect(failureBody).toContain("VMI_BACKEND_UNREACHABLE");
    expect(failureBody).not.toContain("network details");
  });
});
