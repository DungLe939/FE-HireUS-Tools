import { describe, expect, it } from "vitest";
import {
  isSessionExpiringSoon,
  sanitizePostLoginPath,
} from "@/lib/auth/auth-session";
import {
  buildAccountScopeKey,
  buildAssistantScopeKey,
  resolveAchievementPersistenceMode,
  resolveCvPersistenceMode,
} from "@/features/cv-builder/lib/cv-persistence-mode";

// Kiểm thử các hàm thuần xử lý an toàn điều hướng, hết hạn token và chọn nguồn lưu trữ CV.
describe("auth-session & persistence mode", () => {
  // Ngăn open redirect ra domain ngoài hoặc giao thức khác khi đọc tham số next.
  it("chuẩn hóa đường dẫn redirect nội bộ sau đăng nhập", () => {
    expect(sanitizePostLoginPath("/cv-builder")).toBe("/cv-builder");
    expect(sanitizePostLoginPath("/cv-builder/abc-123?tab=cvs#section")).toBe(
      "/cv-builder/abc-123?tab=cvs#section",
    );
    expect(sanitizePostLoginPath("/cv-builder/new?startingPoint=empty")).toBe(
      "/cv-builder/new?startingPoint=empty",
    );
    expect(sanitizePostLoginPath("/cv-builder/a/../b")).toBe("/cv-builder/b");
    expect(sanitizePostLoginPath("https://evil.example/phish")).toBe("/cv-builder");
    expect(sanitizePostLoginPath("//evil.example/phish")).toBe("/cv-builder");
    expect(sanitizePostLoginPath("/\\evil.example")).toBe("/cv-builder");
    expect(sanitizePostLoginPath(null, "/cv-builder/new")).toBe("/cv-builder/new");
  });

  // Chặn biến thể dot-segment sau chuẩn hóa URL tạo thành protocol-relative '//' hoặc ký tự điều khiển.
  it("từ chối dot-segment và ký tự mã hóa tạo đường dẫn bắt đầu bằng // sau chuẩn hóa", () => {
    const attackPayloads = [
      "/a/..//evil.test",
      "/a/%2e%2e//evil.test",
      "/a/%2E%2E//evil.test",
      "/a/..///evil.test",
      "/a/b/../../..//evil.test",
      "/%2f/evil.test",
      "/%5cevil.test",
      "/cv-builder\r\nSet-Cookie: x=1",
      "/\tevil.test",
      "\n/cv-builder",
      "/cv-builder\r\n",
      "\t/cv-builder",
    ];

    for (const payload of attackPayloads) {
      const sanitized = sanitizePostLoginPath(payload, "/cv-builder");
      expect(sanitized).toBe("/cv-builder");
      expect(new URL(sanitized, "https://hireus.local").origin).toBe(
        "https://hireus.local",
      );
    }

    // Bảo đảm cả fallback không an toàn cũng tự quy về /cv-builder.
    expect(sanitizePostLoginPath("/a/..//evil.test", "https://evil.test")).toBe(
      "/cv-builder",
    );
    expect(sanitizePostLoginPath(null, "\n//evil.test")).toBe("/cv-builder");
  });

  // Nhận diện token sắp hết hạn trong khoảng leeway để chủ động refresh trước khi gọi Backend.
  it("nhận diện chính xác thời điểm cần làm mới access token", () => {
    expect(isSessionExpiringSoon(1000, 950, 60)).toBe(true);
    expect(isSessionExpiringSoon(1000, 940, 60)).toBe(true);
    expect(isSessionExpiringSoon(1000, 900, 60)).toBe(false);
    expect(isSessionExpiringSoon(undefined, 900, 60)).toBe(false);
  });

  // Đảm bảo tài khoản đã đăng nhập luôn dùng Backend làm nguồn chính, không fallback về localStorage.
  it("phân giải đúng chế độ persistence cho cả production và development", () => {
    expect(
      resolveCvPersistenceMode({
        authStatus: "checking",
        developmentStorageOptIn: true,
        nodeEnv: "development",
      }),
    ).toBe("checking");

    expect(
      resolveCvPersistenceMode({
        authStatus: "authenticated",
        developmentStorageOptIn: true,
        nodeEnv: "development",
      }),
    ).toBe("backend");

    expect(
      resolveCvPersistenceMode({
        authStatus: "authenticated",
        developmentStorageOptIn: false,
        nodeEnv: "production",
      }),
    ).toBe("backend");

    expect(
      resolveCvPersistenceMode({
        authStatus: "expired",
        developmentStorageOptIn: true,
        nodeEnv: "development",
      }),
    ).toBe("auth-expired");

    expect(
      resolveCvPersistenceMode({
        authStatus: "unauthenticated",
        developmentStorageOptIn: true,
        nodeEnv: "development",
      }),
    ).toBe("development-local");

    expect(
      resolveCvPersistenceMode({
        authStatus: "unauthenticated",
        developmentStorageOptIn: false,
        nodeEnv: "production",
      }),
    ).toBe("auth-required");

    expect(
      resolveCvPersistenceMode({
        authStatus: "unconfigured",
        developmentStorageOptIn: false,
        nodeEnv: "production",
      }),
    ).toBe("unavailable");
  });

  // Kiểm thử quy tắc phân giải persistence cho Achievement Library và tạo scopeKey cô lập theo tài khoản.
  it("ưu tiên Backend cho Achievement khi đã đăng nhập và phân biệt scopeKey theo tài khoản/epoch", () => {
    expect(
      resolveAchievementPersistenceMode({
        authStatus: "authenticated",
        developmentStorageOptIn: false,
        nodeEnv: "development",
      }),
    ).toBe("backend");

    expect(
      resolveAchievementPersistenceMode({
        authStatus: "unauthenticated",
        developmentStorageOptIn: true,
        nodeEnv: "development",
      }),
    ).toBe("development-local");

    expect(
      resolveAchievementPersistenceMode({
        authStatus: "expired",
        developmentStorageOptIn: true,
        nodeEnv: "development",
      }),
    ).toBe("auth-expired");

    const guestKey = buildAccountScopeKey({
      persistenceMode: "auth-required",
      userId: null,
      accountEpoch: 0,
    });
    const devKey = buildAccountScopeKey({
      persistenceMode: "development-local",
      userId: null,
      accountEpoch: 0,
    });
    const userAKey = buildAssistantScopeKey({
      persistenceMode: "backend",
      userId: "user-a",
      accountEpoch: 1,
      recordId: "cv-1",
      startingPoint: "empty",
    });
    const userBKey = buildAssistantScopeKey({
      persistenceMode: "backend",
      userId: "user-b",
      accountEpoch: 2,
      recordId: "cv-1",
      startingPoint: "empty",
    });

    expect(new Set([guestKey, devKey, userAKey, userBKey]).size).toBe(4);
  });
});
