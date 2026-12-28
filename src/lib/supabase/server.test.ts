import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  cookies: vi.fn(),
  createServerClient: vi.fn(),
  getUser: vi.fn(),
  getSession: vi.fn(),
}));
vi.mock("next/headers", () => ({ cookies: mocks.cookies }));
vi.mock("@supabase/ssr", () => ({ createServerClient: mocks.createServerClient }));
vi.mock("@/lib/supabase/config", () => ({
  config: { url: "https://project.example.supabase.co", key: "public-test-key" },
}));

import { serverAccessToken } from "./server";

// Kiểm tra BFF token helper xác minh user server-side, không dựa vào header browser.
describe("serverAccessToken", () => {
  beforeEach(() => {
    mocks.cookies.mockResolvedValue({ getAll: () => [], set: vi.fn() });
    mocks.getUser.mockReset();
    mocks.getSession.mockReset();
    mocks.createServerClient.mockReset().mockReturnValue({
      auth: { getUser: mocks.getUser, getSession: mocks.getSession },
    });
  });

  // Chỉ trả token khi Supabase đã xác minh cùng user trong cookie session.
  it("trả access token khi verified user khớp session user", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: { id: "user-a" } }, error: null });
    mocks.getSession.mockResolvedValue({
      data: { session: { user: { id: "user-a" }, access_token: "server-verified-token" } },
      error: null,
    });
    await expect(serverAccessToken()).resolves.toBe("server-verified-token");
    expect(mocks.createServerClient).toHaveBeenCalled();
  });

  // Token thiếu, user không xác thực hoặc ID session khác đều fail closed.
  it.each([
    { user: null, session: { user: { id: "user-a" }, access_token: "token-a" } },
    { user: { id: "user-a" }, session: null },
    { user: { id: "user-a" }, session: { user: { id: "user-b" }, access_token: "token-b" } },
  ])("trả null khi server identity không hợp lệ", async ({ user, session }) => {
    mocks.getUser.mockResolvedValue({ data: { user }, error: user ? null : new Error("no user") });
    mocks.getSession.mockResolvedValue({ data: { session }, error: null });
    await expect(serverAccessToken()).resolves.toBeNull();
  });

  // Supabase verification exception không được chuyển thành anonymous upstream request.
  it("trả null nếu getUser ném lỗi", async () => {
    mocks.getUser.mockRejectedValue(new Error("mock verification error"));
    await expect(serverAccessToken()).resolves.toBeNull();
  });
});
