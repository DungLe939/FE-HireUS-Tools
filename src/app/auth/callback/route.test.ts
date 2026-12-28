import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { origin } from "@/lib/supabase/config";

const mocks = vi.hoisted(() => ({ serverClient: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ serverClient: mocks.serverClient }));

import { GET } from "./route";

// Mock kiểm tra PKCE callback, không dùng tài khoản Google hoặc Supabase thật.
describe("OAuth callback safe redirect", () => {
  // Callback thành công giữ pathname và query trong allowlist.
  it("đưa callback thành công về deep link an toàn", async () => {
    const exchangeCodeForSession = vi.fn().mockResolvedValue({ error: null });
    mocks.serverClient.mockResolvedValue({ auth: { exchangeCodeForSession } });
    const params = new URLSearchParams({
      code: "mock-pkce-code",
      next: "/cv-builder/cv-a?tab=skills&view=preview",
    });
    const response = await GET(new NextRequest(origin + "/auth/callback?" + params.toString()));
    const location = new URL(response.headers.get("location") as string);
    expect(location.origin).toBe(origin);
    expect(location.pathname).toBe("/cv-builder/cv-a");
    expect(location.search).toBe("?tab=skills&view=preview");
    expect(response.headers.get("cache-control")).toContain("private");
    expect(exchangeCodeForSession).toHaveBeenCalledWith("mock-pkce-code");
  });

  // OAuth cancellation hoặc PKCE exchange error đều quay về login với thông báo lỗi ổn định.
  it.each([
    { path: "/auth/callback?error=access_denied", exchangeFails: false },
    { path: "/auth/callback?code=mock-code", exchangeFails: true },
  ])("xử lý OAuth cancellation/error từ $path", async ({ path, exchangeFails }) => {
    const exchangeCodeForSession = vi.fn().mockResolvedValue(
      exchangeFails ? { error: new Error("mock exchange failure") } : { error: null },
    );
    mocks.serverClient.mockResolvedValue({ auth: { exchangeCodeForSession } });
    const response = await GET(new NextRequest(origin + path));
    const location = new URL(response.headers.get("location") as string);
    expect(location.origin).toBe(origin);
    expect(location.pathname).toBe("/login");
    expect(location.searchParams.get("error")).toBe("oauth");
  });

  // External callback next không thể khiến redirect thoát khỏi origin của ứng dụng.
  it("dùng /dashboard khi callback next không an toàn", async () => {
    const exchangeCodeForSession = vi.fn().mockResolvedValue({ error: null });
    mocks.serverClient.mockResolvedValue({ auth: { exchangeCodeForSession } });
    const params = new URLSearchParams({ code: "mock-code", next: "//attacker.example/path" });
    const response = await GET(new NextRequest(origin + "/auth/callback?" + params.toString()));
    const location = new URL(response.headers.get("location") as string);
    expect(location.origin).toBe(origin);
    expect(location.pathname).toBe("/dashboard");
  });

  // OAuth callback không chọn giá trị đầu tiên nếu query có nhiều tham số next.
  it("dùng /dashboard khi callback nhận nhiều next values", async () => {
    const exchangeCodeForSession = vi.fn().mockResolvedValue({ error: null });
    mocks.serverClient.mockResolvedValue({ auth: { exchangeCodeForSession } });
    const params = new URLSearchParams();
    params.set("code", "mock-code");
    params.append("next", "/cv-builder/cv-a");
    params.append("next", "//attacker.example/path");
    const response = await GET(new NextRequest(origin + "/auth/callback?" + params.toString()));
    const location = new URL(response.headers.get("location") as string);
    expect(location.origin).toBe(origin);
    expect(location.pathname).toBe("/dashboard");
  });
});
