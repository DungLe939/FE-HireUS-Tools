import { afterEach, describe, expect, it, vi } from "vitest";
import type { AuthSessionContext } from "@/lib/auth/auth-session";
import { createEmptyCv } from "@/features/cv-builder/data/empty-cv";
import { createHttpCvRepository } from "@/features/cv-builder/lib/cv-http-repository";
import {
  CV_DEVELOPMENT_STORAGE_KEY,
  readDevelopmentCvOptIn,
} from "@/features/cv-builder/lib/cv-development-storage";
import type { CvRecord } from "@/features/cv-builder/types/cv-record";

// Tạo fixture CvDocument đầy đủ các section để kiểm chứng JSON round-trip không mất dữ liệu.
function createFullSampleRecord(updatedAt = "2026-12-14T10:20:30.123456Z"): CvRecord {
  const doc = createEmptyCv();
  doc.personalInfo = {
    fullName: "Nguyễn Minh An",
    headline: "Full-stack Intern",
    email: "an.nguyen@example.com",
    phone: "+84 912 345 678",
    location: "TP. Hồ Chí Minh",
  };
  doc.summary = "Sinh viên năm tư chuyên ngành Kỹ thuật Phần mềm.";
  doc.education = [
    {
      id: "edu-1",
      school: "Đại học Khoa học Tự nhiên",
      program: "Công nghệ Thông tin",
      period: "2022 — 2026",
      details: "GPA 3.6/4.0",
    },
  ];
  doc.experience = [
    {
      id: "exp-1",
      organization: "CLB Phần mềm",
      role: "Backend Member",
      period: "2024 — 2025",
      description: "Phát triển API NestJS.",
    },
  ];
  doc.projects = [
    {
      id: "proj-1",
      name: "HireUS Tools",
      technologies: "Next.js, NestJS, Supabase",
      description: "Xây dựng phân hệ CV Builder & SeekerBot.",
    },
  ];
  doc.skills = [{ id: "skill-1", name: "TypeScript" }];
  doc.links = [{ id: "link-1", label: "GitHub", url: "https://github.com/example/hireus" }];
  doc.achievements = [{ id: "ach-1", title: "Giải Nhì Hackathon", description: "Hạng mục AI Tools." }];

  return {
    id: "pending-id",
    name: "Nguyễn Minh An — Full-stack Intern",
    schemaVersion: 1,
    document: doc,
    selectedTemplate: "engineering-project-focused",
    createdAt: "2026-12-14T10:00:00.000000Z",
    updatedAt,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// Kiểm thử toàn bộ hợp đồng HTTP của CV Repository thật bằng fetch giả có kiểm soát.
describe("createHttpCvRepository", () => {
  // Đảm bảo mọi request đều gắn Authorization Bearer token và không tự gửi userId hay ownerId.
  it("đính kèm access token và tạo mới CV trả về UUID do server cấp", async () => {
    const serverUuid = "11111111-1111-4111-8111-111111111111";
    const sample = createFullSampleRecord();
    const serverUpdatedAt = "2026-12-14T10:25:00.987654Z";

    const fetcher = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const payload = JSON.parse(String(init?.body)) as Record<string, unknown>;
      expect(payload).not.toHaveProperty("id");
      expect(payload).not.toHaveProperty("userId");
      expect(payload).not.toHaveProperty("ownerId");
      expect(payload.title).toBe(sample.name);
      expect(payload.selectedTemplate).toBe(sample.selectedTemplate);
      expect(payload.schemaVersion).toBe(1);

      return new Response(
        JSON.stringify({
          id: serverUuid,
          title: sample.name,
          selectedTemplate: sample.selectedTemplate,
          schemaVersion: 1,
          document: sample.document,
          createdAt: "2026-12-14T10:25:00.987654Z",
          updatedAt: serverUpdatedAt,
        }),
        { status: 201 },
      );
    });

    const repo = createHttpCvRepository({
      baseUrl: "http://localhost:3001",
      fetcher: fetcher as typeof fetch,
      getAccessToken: async () => "jwt-token-a",
    });

    const created = await repo.create(sample);
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe("http://localhost:3001/api/v1/cvs");
    expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer jwt-token-a");
    expect(created.id).toBe(serverUuid);
    expect(created.updatedAt).toBe(serverUpdatedAt);
    expect(created.document).toEqual(sample.document);
  });

  // Tự động refresh access token đúng 1 lần khi Backend trả 401; 401 lần hai mới báo hết phiên.
  it("tự làm mới token 1 lần khi 401 và báo hết phiên nếu vẫn 401", async () => {
    const getAccessToken = vi
      .fn(async (opts?: { forceRefresh?: boolean }) =>
        opts?.forceRefresh ? "refreshed-token" : "stale-token",
      );
    const onUnauthorized = vi.fn();
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: "UNAUTHENTICATED" }), { status: 401 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ items: [] }), { status: 200 }));

    const repo = createHttpCvRepository({
      baseUrl: "http://localhost:3001",
      fetcher: fetcher as typeof fetch,
      getAccessToken,
      onUnauthorized,
    });

    await expect(repo.list()).resolves.toEqual([]);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect((fetcher.mock.calls[1][1]?.headers as Record<string, string>).Authorization).toBe(
      "Bearer refreshed-token",
    );
    expect(onUnauthorized).not.toHaveBeenCalled();

    const failingFetch = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ code: "UNAUTHENTICATED" }), { status: 401 }));
    const failingRepo = createHttpCvRepository({
      baseUrl: "http://localhost:3001",
      fetcher: failingFetch as typeof fetch,
      getAccessToken,
      onUnauthorized,
    });
    await expect(failingRepo.list()).rejects.toMatchObject({ code: "unauthenticated" });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  // Không có token hợp lệ trước khi gửi sẽ gọi onUnauthorized và không gửi request rác.
  it("báo unauthenticated ngay khi không lấy được session token", async () => {
    const fetcher = vi.fn();
    const onUnauthorized = vi.fn();
    const repo = createHttpCvRepository({
      fetcher: fetcher as typeof fetch,
      getAccessToken: async () => null,
      onUnauthorized,
    });

    await expect(repo.list()).rejects.toMatchObject({ code: "unauthenticated" });
    expect(fetcher).not.toHaveBeenCalled();
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  // Kiểm chứng danh mục template giữ nguyên isAtsFriendly = null và trạng thái isActive từ Backend.
  it("đọc danh mục template giữ isAtsFriendly null và mẫu inactive", async () => {
    const fetcher = vi.fn<typeof fetch>(async () =>
      new Response(
        JSON.stringify({
          items: [
            { code: "modern-clean", name: "Modern Professional", isAtsFriendly: null, isActive: true },
            { code: "harvard-classic", name: "Classic Professional", isAtsFriendly: null, isActive: false },
          ],
        }),
        { status: 200 },
      ),
    );
    const repo = createHttpCvRepository({
      baseUrl: "http://localhost:3001",
      fetcher,
      getAccessToken: async () => "token",
    });

    const catalog = await repo.listTemplates?.(false);
    expect(catalog).toEqual([
      { code: "modern-clean", name: "Modern Professional", isAtsFriendly: null, isActive: true },
      { code: "harvard-classic", name: "Classic Professional", isAtsFriendly: null, isActive: false },
    ]);
    expect(fetcher.mock.calls[0][0]).toBe("http://localhost:3001/api/v1/cv-templates?activeOnly=false");
  });

  // Mô phỏng hai tab chỉnh sửa cùng lúc: giữ nguyên chuỗi microsecond updatedAt và từ chối 409 không retry ghi đè.
  it("giữ nguyên microsecond expectedUpdatedAt khi PATCH và báo conflict ở kịch bản hai tab", async () => {
    const initialRevision = "2026-12-14T11:00:00.654321Z";
    const tabARevision = "2026-12-14T11:01:00.999999Z";
    const record = createFullSampleRecord(initialRevision);
    record.id = "22222222-2222-4222-8222-222222222222";

    let currentServerRevision = initialRevision;
    const fetcher = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { expectedUpdatedAt?: string; title?: string };
      if (body.expectedUpdatedAt !== currentServerRevision) {
        return new Response(
          JSON.stringify({
            code: "CV_REVISION_CONFLICT",
            message: "CV revision mismatch",
          }),
          { status: 409 },
        );
      }
      currentServerRevision = tabARevision;
      return new Response(
        JSON.stringify({
          id: record.id,
          title: body.title ?? record.name,
          selectedTemplate: record.selectedTemplate,
          schemaVersion: 1,
          document: record.document,
          createdAt: record.createdAt,
          updatedAt: tabARevision,
        }),
        { status: 200 },
      );
    });

    const repoTabA = createHttpCvRepository({
      baseUrl: "http://localhost:3001",
      fetcher: fetcher as typeof fetch,
      getAccessToken: async () => "token-user-a",
    });
    const repoTabB = createHttpCvRepository({
      baseUrl: "http://localhost:3001",
      fetcher: fetcher as typeof fetch,
      getAccessToken: async () => "token-user-a",
    });

    const savedByA = await repoTabA.save(
      { ...record, name: "Bản cập nhật từ Tab A" },
      { expectedUpdatedAt: initialRevision },
    );
    expect(savedByA.updatedAt).toBe(tabARevision);

    // Tab B vẫn gửi revision cũ `initialRevision`, phải nhận 409 và tuyệt đối không gửi lại để ép ghi đè.
    await expect(
      repoTabB.save(
        { ...record, name: "Bản từ Tab B" },
        { expectedUpdatedAt: initialRevision },
      ),
    ).rejects.toMatchObject({ code: "conflict" });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(fetcher.mock.calls[1][1]?.body)).expectedUpdatedAt).toBe(initialRevision);
  });

  // Kiểm thử GET chi tiết, DELETE 204/404 và ánh xạ CV_TEMPLATE_INVALID / VALIDATION_ERROR.
  it("hỗ trợ GET, DELETE và ánh xạ chính xác mã lỗi contract", async () => {
    const sample = createFullSampleRecord();
    sample.id = "33333333-3333-4333-8333-333333333333";

    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: sample.id,
            title: sample.name,
            selectedTemplate: sample.selectedTemplate,
            schemaVersion: 1,
            document: sample.document,
            createdAt: sample.createdAt,
            updatedAt: sample.updatedAt,
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: "CV_NOT_FOUND" }), { status: 404 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: "CV_TEMPLATE_INVALID" }), { status: 400 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: "VALIDATION_ERROR" }), { status: 400 }));

    const repo = createHttpCvRepository({
      baseUrl: "http://localhost:3001",
      fetcher: fetcher as typeof fetch,
      getAccessToken: async () => "token",
    });

    const loaded = await repo.get(sample.id);
    expect(loaded.document).toEqual(sample.document);
    await expect(repo.delete(sample.id)).resolves.toBeUndefined();
    await expect(repo.delete(sample.id)).rejects.toMatchObject({ code: "not-found" });
    await expect(repo.create(sample)).rejects.toMatchObject({ code: "template-invalid" });
    await expect(repo.create(sample)).rejects.toMatchObject({ code: "validation-error" });
  });

  // Khi API thật lỗi 5xx hoặc mất mạng, tuyệt đối không fallback hay đọc/ghi sang localStorage.
  it("không fallback sang localStorage khi Backend gặp lỗi 503 hoặc mất kết nối", async () => {
    const getItemSpy = vi.fn(() => null);
    const setItemSpy = vi.fn();
    vi.stubGlobal("localStorage", {
      getItem: getItemSpy,
      setItem: setItemSpy,
      removeItem: vi.fn(),
      clear: vi.fn(),
      key: vi.fn(() => null),
      length: 0,
    });

    const networkFailRepo = createHttpCvRepository({
      baseUrl: "http://localhost:3001",
      fetcher: vi.fn(async () => {
        throw new Error("ECONNREFUSED");
      }) as typeof fetch,
      getAccessToken: async () => "token",
    });
    await expect(networkFailRepo.create(createFullSampleRecord())).rejects.toMatchObject({
      code: "unavailable",
    });

    const serverErrorRepo = createHttpCvRepository({
      baseUrl: "http://localhost:3001",
      fetcher: vi.fn(async () =>
        new Response(JSON.stringify({ code: "CV_STORAGE_UNAVAILABLE" }), { status: 503 }),
      ) as typeof fetch,
      getAccessToken: async () => "token",
    });
    await expect(serverErrorRepo.list()).rejects.toMatchObject({ code: "unavailable" });
    expect(getItemSpy).not.toHaveBeenCalledWith(CV_DEVELOPMENT_STORAGE_KEY);
    expect(setItemSpy).not.toHaveBeenCalled();
    expect(readDevelopmentCvOptIn({ getItem: () => null })).toBe(false);
  });

  // Request của User A nhận 401 sau khi chuyển sang User B không được retry bằng token B hay làm B hết hạn.
  it("không retry bằng token User B và không báo hết phiên khi User A nhận 401 sau đổi tài khoản", async () => {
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

    const repo = createHttpCvRepository({
      baseUrl: "http://localhost:3001",
      fetcher: fetcher as typeof fetch,
      getAccessToken: async () => (sessionContext.userId === "user-b" ? "token-b" : "token-a"),
      onUnauthorized,
      getSessionContext: () => sessionContext,
      expectedAccountEpoch: 1,
      expectedUserId: "user-a",
    });

    await expect(repo.delete("33333333-3333-4333-8333-333333333333")).rejects.toMatchObject({
      code: "unauthenticated",
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(onUnauthorized).not.toHaveBeenCalled();
  });
});
