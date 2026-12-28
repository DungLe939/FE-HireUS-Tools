import { describe, expect, it } from "vitest";
import {
  ACHIEVEMENT_DEVELOPMENT_OPT_IN_KEY,
  ACHIEVEMENT_DEVELOPMENT_STORAGE_KEY,
  canUseDevelopmentAchievementStorage,
  createDevelopmentAchievementRepository,
  getAchievementRepository,
  readDevelopmentAchievementOptIn,
  writeDevelopmentAchievementOptIn,
} from "@/features/cv-builder/lib/achievement-development-storage";
import {
  AchievementRepositoryError,
  buildAchievementFormPatch,
} from "@/features/cv-builder/lib/achievement-repository";

// Mô phỏng Storage để kiểm thử adapter mà không đọc hoặc ghi dữ liệu trình duyệt thật.
class MemoryStorage implements Storage {
  private readonly values = new Map<string, string>();

  // Trả số khóa hiện có theo hợp đồng Storage.
  get length(): number {
    return this.values.size;
  }

  // Trả khóa theo vị trí hoặc null khi index vượt phạm vi.
  key(index: number): string | null {
    return [...this.values.keys()][index] ?? null;
  }

  // Đọc một giá trị và trả null nếu khóa chưa tồn tại.
  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  // Ghi giá trị chuỗi để tương thích localStorage.
  setItem(key: string, value: string): void {
    this.values.set(key, String(value));
  }

  // Xóa đúng một khóa được yêu cầu.
  removeItem(key: string): void {
    this.values.delete(key);
  }

  // Xóa fixture kiểm thử khi một trường hợp cần storage mới.
  clear(): void {
    this.values.clear();
  }
}

describe("Achievement Library Development repository", () => {
  // Chỉ cho phép local adapter trong development và sau khi opt-in thủ công.
  it("giữ chế độ storage độc lập và tắt ngoài Development", () => {
    expect(canUseDevelopmentAchievementStorage("development", true)).toBe(true);
    expect(canUseDevelopmentAchievementStorage("development", false)).toBe(false);
    expect(canUseDevelopmentAchievementStorage("production", true)).toBe(false);
    expect(canUseDevelopmentAchievementStorage("test", true)).toBe(false);
  });

  // Ghi cờ session riêng mà không sửa opt-in đang dùng cho CV storage.
  it("đọc và cập nhật opt-in Achievement Library riêng", () => {
    const storage = new MemoryStorage();
    storage.setItem("hireus:cv-builder:development:enabled", "enabled");

    expect(readDevelopmentAchievementOptIn(storage)).toBe(false);
    expect(writeDevelopmentAchievementOptIn(storage, true)).toBe(true);
    expect(storage.getItem(ACHIEVEMENT_DEVELOPMENT_OPT_IN_KEY)).toBe("enabled");
    expect(readDevelopmentAchievementOptIn(storage)).toBe(true);
    expect(storage.getItem("hireus:cv-builder:development:enabled")).toBe("enabled");
    expect(writeDevelopmentAchievementOptIn(storage, false)).toBe(true);
    expect(readDevelopmentAchievementOptIn(storage)).toBe(false);
  });

  // Thực hiện đủ CRUD, giữ ID ổn định và trả object mới để caller không mutate storage.
  it("tạo, đọc, cập nhật và xóa từng thành tựu", async () => {
    const repository = createDevelopmentAchievementRepository(new MemoryStorage());
    expect(await repository.list()).toEqual([]);

    const created = await repository.create({
      title: "Tối ưu hiệu năng",
      description: "Giảm thời gian tải giao diện.",
    });
    expect(created.id.startsWith("achievement-")).toBe(true);
    expect(await repository.get(created.id)).toEqual(created);
    expect(await repository.get(created.id)).not.toBe(created);

    const updated = await repository.update(created.id, {
      title: "Tối ưu hiệu năng web",
      description: "Cải thiện thời gian tải và tương tác.",
    });
    expect(updated).toEqual({
      id: created.id,
      title: "Tối ưu hiệu năng web",
      description: "Cải thiện thời gian tải và tương tác.",
    });
    expect(await repository.list()).toEqual([updated]);

    await repository.delete(created.id);
    expect(await repository.list()).toEqual([]);
  });

  // Từ chối tiêu đề rỗng và phân biệt ID không tồn tại ở các thao tác đọc, sửa, xóa.
  it("báo validation và not-found rõ ràng", async () => {
    const repository = createDevelopmentAchievementRepository(new MemoryStorage());
    await expect(repository.create({ title: "  ", description: "Mô tả" }))
      .rejects.toMatchObject({ code: "invalid-data" });
    await expect(repository.get("missing")).rejects.toMatchObject({ code: "not-found" });
    await expect(repository.update("missing", { title: "Tên", description: "" }))
      .rejects.toMatchObject({ code: "not-found" });
    await expect(repository.delete("missing")).rejects.toMatchObject({ code: "not-found" });
  });

  // Phát hiện JSON sai, version lạ, record sai schema và ID trùng thay vì trả danh sách giả.
  it("từ chối dữ liệu local không hợp lệ", async () => {
    const storage = new MemoryStorage();
    const repository = createDevelopmentAchievementRepository(storage);
    storage.setItem(ACHIEVEMENT_DEVELOPMENT_STORAGE_KEY, "{");
    await expect(repository.list()).rejects.toMatchObject({ code: "corrupt-data" });

    storage.setItem(ACHIEVEMENT_DEVELOPMENT_STORAGE_KEY, JSON.stringify({ schemaVersion: 7, items: [] }));
    await expect(repository.list()).rejects.toMatchObject({ code: "corrupt-data" });

    storage.setItem(
      ACHIEVEMENT_DEVELOPMENT_STORAGE_KEY,
      JSON.stringify({ schemaVersion: 1, items: [{ id: "bad", title: "", description: "" }] }),
    );
    await expect(repository.list()).rejects.toMatchObject({ code: "corrupt-data" });

    const duplicate = { id: "same", title: "Kết quả", description: "Mô tả" };
    storage.setItem(
      ACHIEVEMENT_DEVELOPMENT_STORAGE_KEY,
      JSON.stringify({ schemaVersion: 1, items: [duplicate, duplicate] }),
    );
    await expect(repository.list()).rejects.toMatchObject({ code: "corrupt-data" });
  });

  // Ánh xạ lỗi truy cập, lỗi ghi và quota để giao diện không báo lưu thành công sai.
  it("phân biệt lỗi đọc, ghi và hết quota", async () => {
    const readFailure = new MemoryStorage();
    readFailure.getItem = () => {
      throw new Error("blocked");
    };
    await expect(createDevelopmentAchievementRepository(readFailure).list())
      .rejects.toMatchObject({ code: "read-failed" });

    const writeFailure = new MemoryStorage();
    writeFailure.setItem = () => {
      throw new Error("blocked");
    };
    await expect(createDevelopmentAchievementRepository(writeFailure).create({ title: "A", description: "" }))
      .rejects.toMatchObject({ code: "write-failed" });

    const quotaFailure = new MemoryStorage();
    quotaFailure.setItem = () => {
      throw new DOMException("quota", "QuotaExceededError");
    };
    await expect(createDevelopmentAchievementRepository(quotaFailure).create({ title: "A", description: "" }))
      .rejects.toMatchObject({ code: "quota-exceeded" });
  });

  // Chỉ xóa namespace thành tựu đã xác nhận và không ảnh hưởng CV hay dữ liệu tính năng khác.
  it("xóa đúng namespace của thư viện thành tựu", async () => {
    const storage = new MemoryStorage();
    storage.setItem("hireus:cv-builder:development:v1", "cv-data");
    storage.setItem("other-feature:key", "keep");
    await createDevelopmentAchievementRepository(storage).create({ title: "A", description: "" });
    await createDevelopmentAchievementRepository(storage).clearDevelopmentData();

    expect(storage.getItem(ACHIEVEMENT_DEVELOPMENT_STORAGE_KEY)).toBeNull();
    expect(storage.getItem("hireus:cv-builder:development:v1")).toBe("cv-data");
    expect(storage.getItem("other-feature:key")).toBe("keep");
  });

  // Production luôn unavailable dù caller truyền cờ bật để không lộ adapter Development.
  it("không bật persistence Development ở Production", async () => {
    const repository = getAchievementRepository(true, "production");
    await expect(repository.list()).rejects.toBeInstanceOf(AchievementRepositoryError);
    await expect(repository.create({ title: "A", description: "" }))
      .rejects.toMatchObject({ code: "unavailable" });
  });

  // Chỉ tạo PATCH cho các trường thực sự thay đổi trên form và bảo toàn metadata ẩn khi cập nhật.
  it("giữ nguyên metadata ẩn khi sửa form tối giản và chỉ gửi trường thay đổi", async () => {
    const repository = createDevelopmentAchievementRepository(new MemoryStorage());
    const created = await repository.create({
      title: "Dự án GitHub ban đầu",
      description: "Mô tả ngắn",
      itemType: "project",
      sourceType: "github",
      githubRepoUrl: "https://github.com/example/repo",
      repoDescriptionRaw: "README thô",
      role: "Frontend Lead",
      techStack: ["Next.js", "TypeScript", "Next.js"],
      personalContribution: "Xây dựng toàn bộ giao diện.",
      startDate: "2026-01-10",
      endDate: "2026-05-20",
    });

    expect(created.techStack).toEqual(["Next.js", "TypeScript"]);

    const patch = buildAchievementFormPatch(created, {
      title: "  Dự án GitHub đã đổi tên  ",
      description: "  Mô tả ngắn  ",
    });
    expect(patch).toEqual({ title: "Dự án GitHub đã đổi tên" });

    const updated = await repository.update(created.id, patch);
    expect(updated.title).toBe("Dự án GitHub đã đổi tên");
    expect(updated.description).toBe("Mô tả ngắn");
    expect(updated.itemType).toBe("project");
    expect(updated.sourceType).toBe("github");
    expect(updated.githubRepoUrl).toBe("https://github.com/example/repo");
    expect(updated.role).toBe("Frontend Lead");
    expect(updated.techStack).toEqual(["Next.js", "TypeScript"]);
    expect(updated.personalContribution).toBe("Xây dựng toàn bộ giao diện.");
    expect(updated.startDate).toBe("2026-01-10");
    expect(updated.endDate).toBe("2026-05-20");

    // Từ chối null vào trường non-nullable và từ chối ngày kết thúc nhỏ hơn ngày bắt đầu.
    await expect(
      repository.update(created.id, { description: null as unknown as string }),
    ).rejects.toMatchObject({ code: "invalid-data" });
    await expect(
      repository.update(created.id, { endDate: "2025-12-01" }),
    ).rejects.toMatchObject({ code: "invalid-data" });
  });
});
