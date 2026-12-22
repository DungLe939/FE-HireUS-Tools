import { describe, expect, it, vi } from "vitest";
import type { AuthSessionContext } from "@/lib/auth/auth-session";
import { executeAuthenticatedFetch } from "@/lib/auth/authenticated-fetch";

describe("executeAuthenticatedFetch", () => {
  // Request của User A nhận 401 sau khi chuyển sang User B không được retry bằng token B hay báo hết phiên.
  it("hủy bỏ và không retry bằng token User B khi phiên đã đổi sau 401", async () => {
    let sessionContext: AuthSessionContext = {
      accountEpoch: 1,
      userId: "user-a",
      status: "authenticated",
    };
    const onUnauthorized = vi.fn();
    const getAccessToken = vi.fn(async (opts?: { forceRefresh?: boolean }) => {
      if (sessionContext.userId === "user-b") {
        return "token-b";
      }
      return opts?.forceRefresh ? "token-a-refreshed" : "token-a-initial";
    });
    const fetcher = vi.fn(async () => {
      // Giả lập đổi tài khoản sang User B xảy ra trong lúc request của User A đang chờ phản hồi 401.
      sessionContext = {
        accountEpoch: 2,
        userId: "user-b",
        status: "authenticated",
      };
      return new Response(JSON.stringify({ code: "UNAUTHENTICATED" }), { status: 401 });
    });

    const result = await executeAuthenticatedFetch({
      url: "http://localhost:3001/api/v1/achievements",
      method: "GET",
      timeoutMs: 5_000,
      fetcher: fetcher as typeof fetch,
      requireAuth: true,
      auth: {
        getAccessToken,
        onUnauthorized,
        getSessionContext: () => sessionContext,
        expectedAccountEpoch: 1,
        expectedUserId: "user-a",
      },
    });

    expect(result).toEqual({ status: "stale-session" });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  // Response 200 đến muộn của A sau khi chuyển sang B phải trả stale-session để UI B không bị ghi đè.
  it("đánh dấu stale-session khi response thành công đến muộn sau khi đổi tài khoản", async () => {
    let sessionContext: AuthSessionContext = {
      accountEpoch: 1,
      userId: "user-a",
      status: "authenticated",
    };
    const fetcher = vi.fn(async () => {
      sessionContext = { accountEpoch: 2, userId: "user-b", status: "authenticated" };
      return new Response(JSON.stringify({ items: [] }), { status: 200 });
    });

    const result = await executeAuthenticatedFetch({
      url: "http://localhost:3001/api/v1/achievements",
      method: "GET",
      timeoutMs: 5_000,
      fetcher: fetcher as typeof fetch,
      requireAuth: true,
      auth: {
        getAccessToken: async () => "token-a",
        getSessionContext: () => sessionContext,
        expectedAccountEpoch: 1,
        expectedUserId: "user-a",
      },
    });

    expect(result).toEqual({ status: "stale-session" });
  });

  // Cùng phiên A: 401 lần đầu refresh 1 lần kèm ngữ cảnh; 401 lần hai báo onUnauthorized với token mới nhất.
  it("refresh tối đa 1 lần khi 401 trong cùng phiên và truyền ngữ cảnh khi vẫn 401", async () => {
    const sessionContext: AuthSessionContext = {
      accountEpoch: 3,
      userId: "user-a",
      status: "authenticated",
    };
    const getAccessToken = vi.fn(async (opts?: { forceRefresh?: boolean }) =>
      opts?.forceRefresh ? "token-a-2" : "token-a-1",
    );
    const onUnauthorized = vi.fn();
    const fetcher = vi.fn(async () =>
      new Response(JSON.stringify({ code: "UNAUTHENTICATED" }), { status: 401 }),
    );

    const result = await executeAuthenticatedFetch({
      url: "http://localhost:3001/api/v1/achievements",
      method: "POST",
      body: { title: "Test" },
      timeoutMs: 5_000,
      fetcher: fetcher as typeof fetch,
      requireAuth: true,
      auth: {
        getAccessToken,
        onUnauthorized,
        getSessionContext: () => sessionContext,
        expectedAccountEpoch: 3,
        expectedUserId: "user-a",
      },
    });

    expect(result.status).toBe("unauthorized");
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(getAccessToken).toHaveBeenNthCalledWith(2, {
      forceRefresh: true,
      expectedAccountEpoch: 3,
      expectedUserId: "user-a",
      failedAccessToken: "token-a-1",
    });
    expect(onUnauthorized).toHaveBeenCalledWith({
      expectedAccountEpoch: 3,
      expectedUserId: "user-a",
      failedAccessToken: "token-a-2",
    });
  });

  // Không tự động retry các thao tác ghi sau lỗi mạng để tránh tạo bản ghi trùng.
  it("không retry khi lỗi mạng trên thao tác POST", async () => {
    const fetcher = vi.fn(async () => {
      throw new Error("network down");
    });

    const result = await executeAuthenticatedFetch({
      url: "http://localhost:3001/api/v1/achievements",
      method: "POST",
      body: { title: "Test" },
      timeoutMs: 5_000,
      fetcher: fetcher as typeof fetch,
      requireAuth: true,
      auth: {
        getAccessToken: async () => "token-a",
      },
    });

    expect(result).toEqual({ status: "network-error" });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});

