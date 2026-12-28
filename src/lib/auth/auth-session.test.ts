import { describe, expect, it } from "vitest";
import {
  isAccountEpochCurrent,
  isSessionExpiringSoon,
  SessionReadGuard,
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
    expect(sanitizePostLoginPath("https://evil.example/phish")).toBe("/dashboard");
    expect(sanitizePostLoginPath("//evil.example/phish")).toBe("/dashboard");
    expect(sanitizePostLoginPath("/\\evil.example")).toBe("/dashboard");
    expect(sanitizePostLoginPath(null, "/cv-builder/new")).toBe("/cv-builder/new");
  });

  // Từ chối query next lặp để không phụ thuộc cách parser chọn một trong nhiều giá trị.
  it("từ chối tham số next dạng mảng", () => {
    expect(sanitizePostLoginPath(["/cv-builder/cv-a", "/vmi/session-b"])).toBe(
      "/dashboard",
    );
  });
  // Từ chối separator bị mã hóa nhiều lớp, mã hóa từng byte và escape URL sai định dạng.
  it("từ chối redirect path có separator bị mã hóa lặp hoặc hỏng", () => {
    const encodedPaths = [
      "/cv-builder/%252f%252fevil.test",
      "/cv-builder/%25252F%25252Fevil.test",
      "/cv-builder/%25%32%66%25%32%66evil.test",
      "/cv-builder/%255c%255cevil.test",
      "/cv-builder/%E0%A4%A",
    ];
    for (const path of encodedPaths) {
      expect(sanitizePostLoginPath(path)).toBe("/dashboard");
    }
    expect(sanitizePostLoginPath("/cv-builder/name%20with%20space")).toBe(
      "/cv-builder/name%20with%20space",
    );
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

    // Bảo đảm fallback không an toàn quy về trang dashboard mặc định.
    expect(sanitizePostLoginPath("/a/..//evil.test", "https://evil.test")).toBe(
      "/dashboard",
    );
    expect(sanitizePostLoginPath(null, "\n//evil.test")).toBe("/dashboard");
  });

  // Deep link được giữ nguyên trong các module hiện có; Job Tracking không thuộc route tree Frontend này.
  it("giữ deep link CV/JM/VMI và query hợp lệ, loại route ngoài candidate", () => {
    expect(sanitizePostLoginPath("/job-matching?tab=skillGap&offset=7")).toBe(
      "/job-matching?tab=skillGap&offset=7",
    );
    expect(sanitizePostLoginPath("/vmi/session-a/room?language=vi")).toBe(
      "/vmi/session-a/room?language=vi",
    );
    expect(sanitizePostLoginPath("/job-tracking?view=deadlines")).toBe("/dashboard");
    expect(sanitizePostLoginPath("/login?next=%2Fcv-builder")).toBe("/dashboard");
    expect(sanitizePostLoginPath("/api/vmi/sessions")).toBe("/dashboard");
  });

  // Chặn response nền của tài khoản cũ sau logout hoặc account switch.
  it("chỉ coi response của account epoch hiện tại là hợp lệ", () => {
    expect(isAccountEpochCurrent(4, 4)).toBe(true);
    expect(isAccountEpochCurrent(4, 5)).toBe(false);
  });

  // Mô phỏng request A hoàn tất sau khi layout phase đã đồng bộ epoch của account B.
  it("không ghi UI hoặc cache khi response của account A về muộn sau khi chuyển sang B", async () => {
    let currentEpoch = 7;
    const requestEpoch = currentEpoch;
    let resolveRequest!: (value: { cv: string; achievements: string[] }) => void;
    const lateRequest = new Promise<{ cv: string; achievements: string[] }>((resolve) => {
      resolveRequest = resolve;
    });
    let visibleState: { cv: string; achievements: string[] } | null = null;
    const accountCache = new Map<number, { cv: string; achievements: string[] }>();
    const commit = lateRequest.then((value) => {
      if (!isAccountEpochCurrent(requestEpoch, currentEpoch)) return;
      visibleState = value;
      accountCache.set(currentEpoch, value);
    });

    // Provider cập nhật ref ở useLayoutEffect trước khi callback bất đồng bộ có thể commit.
    currentEpoch = 8;
    resolveRequest({ cv: "cv-account-a", achievements: ["achievement-a"] });
    await commit;

    expect(visibleState).toBeNull();
    expect(accountCache.size).toBe(0);
  });

  // Kết quả getSession cũ hoàn tất sau lượt đọc mới phải bị bỏ qua để không hồi sinh account cũ.
  it("bỏ kết quả đọc session cũ khi các Promise getSession hoàn tất ngược thứ tự", async () => {
    const guard = new SessionReadGuard();
    let resolveOld!: (userId: string) => void;
    let resolveNew!: (userId: string) => void;
    const oldSession = new Promise<string>((resolve) => {
      resolveOld = resolve;
    });
    const newSession = new Promise<string>((resolve) => {
      resolveNew = resolve;
    });
    let appliedUserId: string | null = null;

    const oldReadVersion = guard.beginRead();
    const oldRead = oldSession.then((userId) => {
      if (guard.isCurrent(oldReadVersion)) appliedUserId = userId;
    });
    const newReadVersion = guard.beginRead();
    const newRead = newSession.then((userId) => {
      if (guard.isCurrent(newReadVersion)) appliedUserId = userId;
    });

    resolveNew("user-b");
    await newRead;
    resolveOld("user-a");
    await oldRead;

    expect(appliedUserId).toBe("user-b");
  });

  // Auth event phải vô hiệu hóa getSession đang chờ trước khi event session mới được áp dụng.
  it("bỏ kết quả getSession đang chờ sau khi auth event vô hiệu hóa lượt đọc", async () => {
    const guard = new SessionReadGuard();
    const readVersion = guard.beginRead();
    let appliedUserId: string | null = null;
    guard.invalidate();

    const oldRead = Promise.resolve("user-before-auth-event").then((userId) => {
      if (guard.isCurrent(readVersion)) appliedUserId = userId;
    });
    await oldRead;

    expect(appliedUserId).toBeNull();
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
