import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const authMocks = vi.hoisted(() => ({
  createServerClient: vi.fn(),
  getClaims: vi.fn(),
  getUser: vi.fn(),
}));
vi.mock("@supabase/ssr", () => ({ createServerClient: authMocks.createServerClient }));
vi.mock("@/lib/supabase/config", () => ({
  config: { url: "https://project.example.supabase.co", key: "public-test-key" },
}));

import { proxy } from "./proxy";

// Kiểm tra route boundary của Proxy bằng Supabase client giả lập, không tạo session thật.
describe("Proxy public and protected route behavior", () => {
  beforeEach(() => {
    authMocks.getClaims.mockReset().mockResolvedValue({ data: { claims: null }, error: null });
    authMocks.getUser.mockReset().mockResolvedValue({ data: { user: null }, error: new Error("unauthenticated") });
    authMocks.createServerClient.mockReset().mockReturnValue({
      auth: { getClaims: authMocks.getClaims, getUser: authMocks.getUser },
    });
  });

  // Root landing và unified login là public, không bị redirect về chính login.
  it.each(["/", "/login"])("cho guest truy cập public route %s", async (path) => {
    const response = await proxy(new NextRequest("http://localhost:3000" + path));
    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
    expect(authMocks.getUser).not.toHaveBeenCalled();
  });

  // Protected CV deep link được giữ nguyên cùng query trong next.
  it("redirect guest từ CV Builder về login với deep link đầy đủ", async () => {
    const path = "/cv-builder/cv-a?tab=skills&view=preview";
    const response = await proxy(new NextRequest("http://localhost:3000" + path));
    const location = new URL(response.headers.get("location") as string);
    expect(location.pathname).toBe("/login");
    expect(location.searchParams.get("next")).toBe(path);
  });

  // Các module app hiện có cùng giữ deep link; Job Tracking nằm ngoài candidate Frontend.
  it.each([
    "/job-matching?tab=skillGap&offset=2",
    "/vmi/session-a/room?language=vi",
  ])("giữ deep link protected route %s", async (path) => {
    const response = await proxy(new NextRequest("http://localhost:3000" + path));
    const location = new URL(response.headers.get("location") as string);
    expect(location.pathname).toBe("/login");
    expect(location.searchParams.get("next")).toBe(path);
  });

  // Proxy không redirect API; BFF Route Handler có boundary authentication riêng.
  it("không redirect API route về login", async () => {
    const response = await proxy(new NextRequest("http://localhost:3000/api/vmi/sessions"));
    expect(response.headers.get("location")).toBeNull();
    expect(authMocks.getUser).not.toHaveBeenCalled();
  });
});
