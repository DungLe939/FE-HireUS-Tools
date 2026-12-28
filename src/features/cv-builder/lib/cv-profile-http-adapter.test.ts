import { describe, expect, it, vi } from "vitest";
import type { AuthSessionContext } from "@/lib/auth/auth-session";
import { createEmptyCv } from "@/features/cv-builder/data/empty-cv";
import { CvProfileAutoFillSession } from "@/features/cv-builder/lib/cv-profile-autofill-session";
import { parseCvProfileData } from "@/features/cv-builder/lib/cv-profile-autofill";
import { createCvProfileHttpAdapter } from "@/features/cv-builder/lib/cv-profile-http-adapter";

// Kiểm thử adapter đọc GET /api/v1/me/profile bằng access token thật và không fallback sang dữ liệu mẫu.
describe("createCvProfileHttpAdapter", () => {
  it("nạp Profile thật với Bearer token và áp dụng đúng vào các ô còn trống", async () => {
    const fetcher = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer profile-jwt");
      return new Response(
        JSON.stringify({
          id: "user-1",
          email: "account@example.com",
          fullName: "Lê Thu Hà",
          phone: "0901234567",
          avatarUrl: null,
          updatedAt: "2026-12-14T10:00:00Z",
        }),
        { status: 200 },
      );
    });

    const adapter = createCvProfileHttpAdapter({
      baseUrl: "http://localhost:3001",
      fetcher: fetcher as typeof fetch,
      getAccessToken: async () => "profile-jwt",
    });

    const result = await adapter.load(new AbortController().signal);
    expect(result.status).toBe("ready");
    if (result.status !== "ready") {
      throw new Error("Expected ready profile");
    }

    const parsed = parseCvProfileData(result.profile);
    expect(parsed).toEqual({
      fullName: "Lê Thu Hà",
      email: "account@example.com",
      phone: "0901234567",
    });

    const session = new CvProfileAutoFillSession();
    const request = session.begin("backend:user-1:new:0");
    const cv = createEmptyCv();
    cv.personalInfo.email = "custom@example.com";
    const applied = session.apply(request, cv, parsed!);
    expect(applied?.document.personalInfo.fullName).toBe("Lê Thu Hà");
    expect(applied?.document.personalInfo.email).toBe("custom@example.com");
    expect(applied?.document.personalInfo.phone).toBe("0901234567");
  });

  // Khi 401 tự refresh 1 lần; khi lỗi 500 hoặc thiếu token tuyệt đối không trả Profile mô phỏng.
  it("refresh 1 lần khi 401 và không fallback sang fixture khi Backend lỗi", async () => {
    const onUnauthorized = vi.fn();
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: "UNAUTHENTICATED" }), { status: 401 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            email: "refreshed@example.com",
            fullName: "Sau Refresh",
            phone: null,
          }),
          { status: 200 },
        ),
      );

    const refreshAdapter = createCvProfileHttpAdapter({
      baseUrl: "http://localhost:3001",
      fetcher: fetcher as typeof fetch,
      getAccessToken: async (opts) => (opts?.forceRefresh ? "new-jwt" : "old-jwt"),
      onUnauthorized,
    });

    const okResult = await refreshAdapter.load(new AbortController().signal);
    expect(okResult).toMatchObject({ status: "ready", source: "account" });
    expect(onUnauthorized).not.toHaveBeenCalled();

    const serverErrAdapter = createCvProfileHttpAdapter({
      baseUrl: "http://localhost:3001",
      fetcher: vi.fn(async () => new Response("error", { status: 500 })) as typeof fetch,
      getAccessToken: async () => "valid-jwt",
    });
    await expect(serverErrAdapter.load(new AbortController().signal)).resolves.toEqual({
      status: "error",
      reason: "request-failed",
    });

    const missingTokenAdapter = createCvProfileHttpAdapter({
      baseUrl: "http://localhost:3001",
      fetcher: vi.fn() as typeof fetch,
      getAccessToken: async () => null,
      onUnauthorized,
    });
    await expect(missingTokenAdapter.load(new AbortController().signal)).resolves.toEqual({
      status: "unavailable",
    });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  // Request Profile của User A nhận 401 sau khi chuyển sang User B phải hủy và không làm phiên B hết hạn.
  it("hủy request Profile khi 401 xảy ra sau đổi tài khoản và không gọi onUnauthorized", async () => {
    let sessionContext: AuthSessionContext = {
      accountEpoch: 1,
      userId: "user-a",
      status: "authenticated",
    };
    const onUnauthorized = vi.fn();
    const fetcher = vi.fn(async () => {
      sessionContext = { accountEpoch: 2, userId: "user-b", status: "authenticated" };
      return new Response(JSON.stringify({ code: "UNAUTHENTICATED" }), { status: 401 });
    });

    const adapter = createCvProfileHttpAdapter({
      baseUrl: "http://localhost:3001",
      fetcher: fetcher as typeof fetch,
      getAccessToken: async () => (sessionContext.userId === "user-b" ? "token-b" : "token-a"),
      onUnauthorized,
      getSessionContext: () => sessionContext,
      expectedAccountEpoch: 1,
      expectedUserId: "user-a",
    });

    await expect(adapter.load(new AbortController().signal)).rejects.toMatchObject({
      name: "AbortError",
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(onUnauthorized).not.toHaveBeenCalled();
  });
});
