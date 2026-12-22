import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const capturedLinks: Array<{ href: string; prefetch?: boolean }> = [];

// Ghi nhận props prefetch của next/link trong lúc render LoginCard ở môi trường test Node.
vi.mock("next/link", () => ({
  default: ({
    href,
    prefetch,
    children,
    className,
  }: {
    href: string;
    prefetch?: boolean;
    children: ReactNode;
    className?: string;
  }) => {
    capturedLinks.push({ href, prefetch });
    return createElement("a", { href, className, "data-prefetch": String(prefetch) }, children);
  },
}));

vi.mock("@/lib/auth/auth-provider", () => ({
  useAuth: () => ({
    status: "unauthenticated",
    user: null,
    accountEpoch: 0,
    authConfigured: true,
    getSessionContext: () => ({ accountEpoch: 0, userId: null, status: "unauthenticated" }),
    getAccessToken: async () => null,
    signInWithPassword: async () => ({ ok: true }),
    signInWithGoogle: async () => ({ ok: true }),
    signOut: async () => undefined,
    notifySessionExpired: () => undefined,
  }),
}));

import { LoginCard, navigateAfterLogin } from "@/components/auth/login-card";

describe("LoginCard production navigation & prefetch regression", () => {
  beforeEach(() => {
    capturedLinks.length = 0;
  });

  // Đảm bảo link tới /cv-builder tắt prefetch để tránh Next.js cache redirect 307 trước khi đăng nhập.
  it("tắt prefetch trên liên kết về route bảo vệ /cv-builder", () => {
    const html = renderToStaticMarkup(createElement(LoginCard, { nextPath: "/cv-builder" }));
    expect(html).toContain("/cv-builder");
    expect(capturedLinks).toEqual([{ href: "/cv-builder", prefetch: false }]);
  });

  // Kiểm chứng navigateAfterLogin làm sạch đường dẫn chuyển hướng an toàn và điều hướng toàn trang.
  it("điều hướng toàn trang tới path hợp lệ và chặn open redirect kể cả dot-segment", () => {
    const visited: string[] = [];
    expect(navigateAfterLogin("/cv-builder/new", (url) => visited.push(url))).toBe("/cv-builder/new");
    expect(navigateAfterLogin("https://evil.test/steal", (url) => visited.push(url))).toBe("/cv-builder");
    expect(navigateAfterLogin("//evil.test/steal", (url) => visited.push(url))).toBe("/cv-builder");
    expect(navigateAfterLogin("/a/..//evil.test", (url) => visited.push(url))).toBe("/cv-builder");
    expect(navigateAfterLogin("/a/%2e%2e//evil.test", (url) => visited.push(url))).toBe("/cv-builder");
    expect(visited).toEqual([
      "/cv-builder/new",
      "/cv-builder",
      "/cv-builder",
      "/cv-builder",
      "/cv-builder",
    ]);
  });
});
