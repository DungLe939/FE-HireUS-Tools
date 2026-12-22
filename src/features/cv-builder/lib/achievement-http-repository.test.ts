import { afterEach, describe, expect, it, vi } from "vitest";
import { createHttpAchievementRepository } from "@/features/cv-builder/lib/achievement-http-repository";
import { ACHIEVEMENT_DEVELOPMENT_STORAGE_KEY } from "@/features/cv-builder/lib/achievement-development-storage";
import { createGitHubAchievementInput } from "@/features/cv-builder/lib/achievement-repository";
import { createCvAchievementSnapshot } from "@/features/cv-builder/lib/cv-achievement-snapshot";
import type { GitHubRepositorySource } from "@/features/cv-builder/lib/github-repository-adapter";
import type { AuthSessionContext } from "@/lib/auth/auth-session";

// Tạo fixture AchievementRecordResponse đầy đủ 14 trường theo contract achievements-v1.md.
function makeApiAchievement(overrides: Record<string, unknown> = {}) {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    title: "Giải Nhất Hackathon",
    description: "Xây dựng ứng dụng tuyển dụng.",
    itemType: "award",
    sourceType: "manual",
    githubRepoUrl: null,
    repoDescriptionRaw: null,
    role: "Team Lead",
    techStack: ["Next.js", "NestJS"],
    personalContribution: "Thiết kế luồng CV Builder.",
    startDate: "2026-09-01",
    endDate: "2026-11-30",
    createdAt: "2026-12-14T10:00:00.000000Z",
    updatedAt: "2026-12-14T10:05:00.000000Z",
    ...overrides,
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("createHttpAchievementRepository", () => {
  // Kiểm thử GET list (kèm filter), GET detail, JWT Bearer và đọc đủ 14 trường contract.
  it("tải danh sách và chi tiết thành tựu kèm Bearer token", async () => {
    const item = makeApiAchievement();
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ items: [item] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(item), { status: 200 }));

    const repo = createHttpAchievementRepository({
      baseUrl: "http://localhost:3001",
      fetcher: fetcher as typeof fetch,
      getAccessToken: async () => "jwt-user-a",
    });

    const list = await repo.list({ itemType: "award", sourceType: "manual" });
    expect(list).toEqual([item]);
    expect(fetcher.mock.calls[0][0]).toBe(
      "http://localhost:3001/api/v1/achievements?itemType=award&sourceType=manual",
    );
    expect((fetcher.mock.calls[0][1]?.headers as Record<string, string>).Authorization).toBe(
      "Bearer jwt-user-a",
    );

    const detail = await repo.get(item.id);
    expect(detail).toEqual(item);
    expect(fetcher.mock.calls[1][0]).toBe(
      `http://localhost:3001/api/v1/achievements/${item.id}`,
    );
  });

  // POST tối thiểu { title, description } không gửi userId/ownerId/id và nhận bản ghi server cấp UUID.
  it("tạo mới thành tựu với payload tối thiểu và không gửi userId hay ownerId", async () => {
    const serverRecord = makeApiAchievement({
      id: "22222222-2222-4222-8222-222222222222",
      title: "Thành tựu tối giản",
      description: "Mô tả ngắn",
      itemType: null,
      role: null,
      techStack: [],
      personalContribution: null,
      startDate: null,
      endDate: null,
    });
    const fetcher = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const payload = JSON.parse(String(init?.body)) as Record<string, unknown>;
      expect(payload).toEqual({
        title: "Thành tựu tối giản",
        description: "Mô tả ngắn",
      });
      expect(payload).not.toHaveProperty("id");
      expect(payload).not.toHaveProperty("userId");
      expect(payload).not.toHaveProperty("ownerId");
      return new Response(JSON.stringify(serverRecord), { status: 201 });
    });

    const repo = createHttpAchievementRepository({
      baseUrl: "http://localhost:3001",
      fetcher: fetcher as typeof fetch,
      getAccessToken: async () => "jwt-user-a",
    });

    const created = await repo.create({
      title: "  Thành tựu tối giản  ",
      description: "  Mô tả ngắn  ",
    });
    expect(created).toEqual(serverRecord);
  });

  // PATCH chỉ gửi trường chỉnh sửa, không ghi đè metadata ẩn và xử lý DELETE 204 không parse JSON rỗng.
  it("PATCH chỉ gửi trường thay đổi, giữ metadata ẩn và xử lý DELETE 204 rỗng", async () => {
    const patchedRecord = makeApiAchievement({ title: "Tiêu đề đã sửa" });
    const fetcher = vi
      .fn()
      .mockImplementationOnce(async (_url: RequestInfo | URL, init?: RequestInit) => {
        expect(init?.method).toBe("PATCH");
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        expect(body).toEqual({ title: "Tiêu đề đã sửa" });
        expect(body).not.toHaveProperty("itemType");
        expect(body).not.toHaveProperty("role");
        expect(body).not.toHaveProperty("personalContribution");
        return new Response(JSON.stringify(patchedRecord), { status: 200 });
      })
      .mockImplementationOnce(async (_url: RequestInfo | URL, init?: RequestInit) => {
        expect(init?.method).toBe("DELETE");
        return new Response(null, { status: 204 });
      });

    const repo = createHttpAchievementRepository({
      baseUrl: "http://localhost:3001",
      fetcher: fetcher as typeof fetch,
      getAccessToken: async () => "jwt-user-a",
    });

    const updated = await repo.update(patchedRecord.id, { title: "Tiêu đề đã sửa" });
    expect(updated.role).toBe("Team Lead");
    expect(updated.techStack).toEqual(["Next.js", "NestJS"]);
    await expect(repo.delete(patchedRecord.id)).resolves.toBeUndefined();
  });

  // Từ chối client-side payload rỗng, null cho trường non-nullable và ánh xạ đầy đủ 400/404/503/401.
  it("ánh xạ chính xác lỗi 400, 404, 503, 401 và không fallback sang localStorage", async () => {
    const getItemSpy = vi.fn(() => "[]");
    const setItemSpy = vi.fn();
    vi.stubGlobal("localStorage", {
      getItem: getItemSpy,
      setItem: setItemSpy,
      removeItem: vi.fn(),
      clear: vi.fn(),
      key: vi.fn(() => null),
      length: 0,
    });

    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: "VALIDATION_ERROR" }), { status: 400 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: "ACHIEVEMENT_NOT_FOUND" }), { status: 404 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: "ACHIEVEMENT_STORAGE_UNAVAILABLE" }), { status: 503 }));

    const repo = createHttpAchievementRepository({
      baseUrl: "http://localhost:3001",
      fetcher: fetcher as typeof fetch,
      getAccessToken: async () => "jwt-user-a",
    });

    await expect(repo.create({ title: "", description: "x" })).rejects.toMatchObject({
      code: "invalid-data",
    });
    await expect(
      repo.update("11111111-1111-4111-8111-111111111111", {
        title: null as unknown as string,
      }),
    ).rejects.toMatchObject({ code: "invalid-data" });
    await expect(repo.update("11111111-1111-4111-8111-111111111111", {})).rejects.toMatchObject({
      code: "invalid-data",
    });

    await expect(repo.create({ title: "Hợp lệ", description: "" })).rejects.toMatchObject({
      code: "invalid-data",
    });
    await expect(repo.get("11111111-1111-4111-8111-111111111111")).rejects.toMatchObject({
      code: "not-found",
    });
    await expect(repo.list()).rejects.toMatchObject({
      code: "unavailable",
    });

    expect(getItemSpy).not.toHaveBeenCalledWith(ACHIEVEMENT_DEVELOPMENT_STORAGE_KEY);
    expect(setItemSpy).not.toHaveBeenCalled();

    // Lỗi mạng và timeout trả về unavailable và không tự retry thao tác POST.
    const networkFetcher = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const networkRepo = createHttpAchievementRepository({
      baseUrl: "http://localhost:3001",
      fetcher: networkFetcher as typeof fetch,
      getAccessToken: async () => "jwt-user-a",
    });
    await expect(networkRepo.create({ title: "Không retry", description: "" })).rejects.toMatchObject({
      code: "unavailable",
    });
    expect(networkFetcher).toHaveBeenCalledTimes(1);
  });

  // 401 refresh 1 lần trong cùng phiên; nếu đã chuyển sang User B thì hủy bỏ và không retry bằng token B.
  it("refresh 1 lần khi 401 cùng phiên và chặn retry bằng token B khi đã đổi tài khoản", async () => {
    const onUnauthorized = vi.fn();
    const sameSessionFetcher = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: "UNAUTHENTICATED" }), { status: 401 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ items: [] }), { status: 200 }));

    const sameSessionRepo = createHttpAchievementRepository({
      baseUrl: "http://localhost:3001",
      fetcher: sameSessionFetcher as typeof fetch,
      getAccessToken: async (opts) => (opts?.forceRefresh ? "fresh-a" : "old-a"),
      onUnauthorized,
    });

    await expect(sameSessionRepo.list()).resolves.toEqual([]);
    expect(sameSessionFetcher).toHaveBeenCalledTimes(2);
    expect(onUnauthorized).not.toHaveBeenCalled();

    // Kịch bản đổi sang User B ngay sau khi request User A nhận 401.
    let sessionContext: AuthSessionContext = {
      accountEpoch: 1,
      userId: "user-a",
      status: "authenticated",
    };
    const switchedFetcher = vi.fn(async () => {
      sessionContext = { accountEpoch: 2, userId: "user-b", status: "authenticated" };
      return new Response(JSON.stringify({ code: "UNAUTHENTICATED" }), { status: 401 });
    });
    const switchedRepo = createHttpAchievementRepository({
      baseUrl: "http://localhost:3001",
      fetcher: switchedFetcher as typeof fetch,
      getAccessToken: async () => (sessionContext.userId === "user-b" ? "token-b" : "token-a"),
      onUnauthorized,
      getSessionContext: () => sessionContext,
      expectedAccountEpoch: 1,
      expectedUserId: "user-a",
    });

    await expect(switchedRepo.list()).rejects.toMatchObject({ code: "unauthenticated" });
    expect(switchedFetcher).toHaveBeenCalledTimes(1);
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  // Kiểm thử độc lập snapshot CV khi sửa/xóa bản ghi gốc qua HTTP Repository.
  it("giữ nguyên snapshot trong CV sau khi sửa và xóa thành tựu gốc qua HTTP", async () => {
    const original = makeApiAchievement({
      id: "33333333-3333-4333-8333-333333333333",
      title: "Thành tích ban đầu",
      description: "Mô tả ban đầu",
    });
    const updated = makeApiAchievement({
      id: original.id,
      title: "Thành tích đã sửa trên thư viện",
      description: "Mô tả mới trên thư viện",
    });

    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(original), { status: 201 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(updated), { status: 200 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));

    const repo = createHttpAchievementRepository({
      baseUrl: "http://localhost:3001",
      fetcher: fetcher as typeof fetch,
      getAccessToken: async () => "jwt-user-a",
    });

    const created = await repo.create({ title: original.title, description: original.description });
    const cvSnapshot = createCvAchievementSnapshot(created);

    await repo.update(created.id, { title: updated.title, description: updated.description });
    await repo.delete(created.id);

    expect(cvSnapshot.title).toBe("Thành tích ban đầu");
    expect(cvSnapshot.description).toBe("Mô tả ban đầu");
  });

  // Kiểm thử mapping GitHub Import -> Achievement payload theo BR-CV-06: không biến README thành personalContribution.
  it("mapping metadata GitHub đúng contract và chỉ gán personalContribution khi người dùng xác nhận", () => {
    const githubRepo: GitHubRepositorySource = {
      name: "cv-builder",
      fullName: "hireus/cv-builder",
      htmlUrl: "https://github.com/hireus/cv-builder",
      description: "Mô tả repository trên GitHub",
      primaryLanguage: "TypeScript",
      topics: ["nextjs"],
      readme: {
        status: "available",
        content: "# README gốc\nKhông được tự sao chép làm đóng góp cá nhân.",
      },
    };

    const unconfirmed = createGitHubAchievementInput(githubRepo, {
      personalContribution: "Nội dung chưa được xác nhận",
      contributionConfirmed: false,
    });
    expect(unconfirmed.sourceType).toBe("github");
    expect(unconfirmed.itemType).toBe("project");
    expect(unconfirmed.githubRepoUrl).toBe("https://github.com/hireus/cv-builder");
    expect(unconfirmed.repoDescriptionRaw).toContain("Mô tả repository trên GitHub");
    expect(unconfirmed.repoDescriptionRaw).toContain("README gốc");
    expect(unconfirmed.personalContribution).toBeNull();

    const confirmed = createGitHubAchievementInput(githubRepo, {
      personalContribution: "Trực tiếp xây dựng module Achievement Library.",
      contributionConfirmed: true,
      techStack: ["Next.js", "TypeScript"],
    });
    expect(confirmed.personalContribution).toBe("Trực tiếp xây dựng module Achievement Library.");
    expect(confirmed.techStack).toEqual(["Next.js", "TypeScript"]);
  });
});

