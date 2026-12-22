import { describe, expect, it } from "vitest";
import { createEmptyCv } from "@/features/cv-builder/data/empty-cv";
import { canLeaveCvDraft, createCvDraftSnapshot, getCvDraftFingerprint, isCvDraftDirty } from "@/features/cv-builder/lib/cv-draft-state";
import {
  createDevelopmentCvRepository,
  CV_DEVELOPMENT_OPT_IN_KEY,
  CV_DEVELOPMENT_STORAGE_KEY,
  canUseDevelopmentCvStorage,
  getCvRepository,
  readDevelopmentCvOptIn,
  writeDevelopmentCvOptIn,
} from "@/features/cv-builder/lib/cv-development-storage";
import {
  CvRepositoryError,
  isCvRecord,
  isCvTemplateId,
} from "@/features/cv-builder/lib/cv-repository";
import { isCvAsyncResultCurrent } from "@/features/cv-builder/lib/cv-async-guard";
import type { CvRecord } from "@/features/cv-builder/types/cv-record";

// Mô phỏng localStorage trong Node mà không làm lộ khóa của tính năng khác cho adapter.
class MemoryStorage implements Storage {
  private readonly values = new Map<string, string>();

  // Trả số khóa hiện có để tương thích với Storage của trình duyệt.
  get length(): number {
    return this.values.size;
  }

  // Đọc khóa theo vị trí để đáp ứng giao diện Storage của trình duyệt.
  key(index: number): string | null {
    return [...this.values.keys()][index] ?? null;
  }

  // Đọc một phần tử và trả null nếu khóa chưa tồn tại.
  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  // Ghi một phần tử vào bộ nhớ thay thế localStorage trong test.
  setItem(key: string, value: string): void {
    this.values.set(key, String(value));
  }

  // Xóa đúng một phần tử mà không ảnh hưởng namespace của tính năng khác.
  removeItem(key: string): void {
    this.values.delete(key);
  }

  // Xóa fixture test này khi kịch bản cần storage rỗng.
  clear(): void {
    this.values.clear();
  }
}

// Tạo record tối thiểu nhưng hợp lệ theo CvDocument và metadata hiện tại.
function createRecord(id: string, updatedAt = "2026-11-22T10:00:00.000Z"): CvRecord {
  return {
    id,
    name: `CV ${id}`,
    document: createEmptyCv(),
    selectedTemplate: "modern-clean",
    createdAt: "2026-11-20T10:00:00.000Z",
    updatedAt,
  };
}

describe("CV Development persistence", () => {
  // Chỉ cho phép localStorage khi môi trường development và opt-in thủ công cùng bật.
  it("không bật development storage tự động hoặc trong production", () => {
    expect(canUseDevelopmentCvStorage("development", true)).toBe(true);
    expect(canUseDevelopmentCvStorage("development", false)).toBe(false);
    expect(canUseDevelopmentCvStorage("production", true)).toBe(false);
    expect(canUseDevelopmentCvStorage("test", true)).toBe(false);
  });

  // Ghi nhớ lựa chọn trong sessionStorage theo từng tab và cho phép tắt lại.
  it("đọc và cập nhật opt-in thủ công", () => {
    const storage = new MemoryStorage();
    expect(readDevelopmentCvOptIn(storage)).toBe(false);
    expect(writeDevelopmentCvOptIn(storage, true)).toBe(true);
    expect(storage.getItem(CV_DEVELOPMENT_OPT_IN_KEY)).toBe("enabled");
    expect(readDevelopmentCvOptIn(storage)).toBe(true);
    expect(writeDevelopmentCvOptIn(storage, false)).toBe(true);
    expect(readDevelopmentCvOptIn(storage)).toBe(false);
  });

  // Lưu hai CV độc lập, cập nhật đúng ID và giữ ngày tạo của từng bản ghi.
  it("tạo, liệt kê và cập nhật nhiều CV mà không ghi đè lẫn nhau", async () => {
    const storage = new MemoryStorage();
    const repository = createDevelopmentCvRepository(storage);
    const first = createRecord("cv-a", "2026-11-21T10:00:00.000Z");
    const second = createRecord("cv-b", "2026-11-22T10:00:00.000Z");

    await repository.create(first);
    await repository.create(second);
    const updatedFirst = {
      ...first,
      document: { ...first.document, personalInfo: { ...first.document.personalInfo, fullName: "A" } },
      updatedAt: "2026-11-23T10:00:00.000Z",
    };
    await repository.save(updatedFirst);

    expect((await repository.list()).map((record) => record.id)).toEqual(["cv-a", "cv-b"]);
    expect((await repository.get("cv-a")).document.personalInfo.fullName).toBe("A");
    expect((await repository.get("cv-a")).createdAt).toBe(first.createdAt);
    expect((await repository.get("cv-b")).document.personalInfo.fullName).toBe("");
  });

  // Save/Open giữ nguyên snapshot thành tựu cùng template và metadata của mỗi CV.
  it("lưu và mở lại thành tựu trong CV", async () => {
    const repository = createDevelopmentCvRepository(new MemoryStorage());
    const record = createRecord("cv-with-achievement");
    record.document.achievements = [
      {
        id: "achievement-copy-1",
        title: "Tối ưu hiệu năng",
        description: "Giảm thời gian tải trang.",
      },
    ];
    await repository.create(record);

    expect((await repository.get(record.id)).document.achievements).toEqual(
      record.document.achievements,
    );
  });

  // CV schemaVersion 1 không đổi; record cũ nhận danh sách rỗng mà vẫn mở được.
  it("chuẩn hóa CV đã lưu trước Stage 7 mà không xóa dữ liệu cũ", async () => {
    const storage = new MemoryStorage();
    const record = createRecord("cv-legacy");
    const legacyRecord = JSON.parse(JSON.stringify(record)) as Record<string, unknown>;
    const legacyDocument = legacyRecord.document as Record<string, unknown>;
    delete legacyDocument.achievements;
    storage.setItem(
      CV_DEVELOPMENT_STORAGE_KEY,
      JSON.stringify({ schemaVersion: 1, records: [legacyRecord] }),
    );

    const loaded = await createDevelopmentCvRepository(storage).get(record.id);

    expect(loaded.name).toBe(record.name);
    expect(loaded.document.personalInfo).toEqual(record.document.personalInfo);
    expect(loaded.document.achievements).toEqual([]);
    expect(storage.getItem(CV_DEVELOPMENT_STORAGE_KEY)).toContain("cv-legacy");
  });

  // Không thay CV hiện có nếu create nhận ID trùng và không biến ID thiếu thành CV trống.
  it("báo conflict khi tạo trùng ID và not-found khi mở ID lạ", async () => {
    const repository = createDevelopmentCvRepository(new MemoryStorage());
    const record = createRecord("cv-a");
    await repository.create(record);

    await expect(repository.create(record)).rejects.toMatchObject({ code: "conflict" });
    await expect(repository.get("missing")).rejects.toMatchObject({ code: "not-found" });
  });

  // Từ chối JSON lỗi, version lạ, record lỗi và nội dung CvDocument thiếu trường bắt buộc.
  it("phát hiện JSON sai và schema record không hợp lệ", async () => {
    const storage = new MemoryStorage();
    const repository = createDevelopmentCvRepository(storage);
    storage.setItem(CV_DEVELOPMENT_STORAGE_KEY, "{");
    await expect(repository.list()).rejects.toMatchObject({ code: "corrupt-data" });

    storage.setItem(CV_DEVELOPMENT_STORAGE_KEY, JSON.stringify({ schemaVersion: 9, records: [] }));
    await expect(repository.list()).rejects.toMatchObject({ code: "corrupt-data" });

    storage.setItem(CV_DEVELOPMENT_STORAGE_KEY, JSON.stringify({ schemaVersion: 1, records: [{ id: "bad" }] }));
    await expect(repository.list()).rejects.toMatchObject({ code: "corrupt-data" });
  });

  // Ánh xạ lỗi đọc và quota ghi sang mã có thể hiển thị, giữ nguyên bản nháp phía UI.
  it("báo storage unavailable và write failure", async () => {
    const readFailure = new MemoryStorage();
    readFailure.getItem = () => {
      throw new Error("blocked");
    };
    await expect(createDevelopmentCvRepository(readFailure).list()).rejects.toMatchObject({ code: "unavailable" });

    const writeFailure = new MemoryStorage();
    writeFailure.setItem = () => {
      throw new Error("quota");
    };
    await expect(createDevelopmentCvRepository(writeFailure).create(createRecord("cv-a")))
      .rejects.toMatchObject({ code: "write-failed" });
  });

  // Giữ cùng bản nháp sau lần ghi lỗi và cho phép Save lại thành công khi storage hoạt động.
  it("cho phép retry tạo CV sau khi lần ghi đầu thất bại", async () => {
    const storage = new MemoryStorage();
    const writeNormally = storage.setItem.bind(storage);
    let shouldFail = true;
    storage.setItem = (key, value) => {
      if (shouldFail) {
        throw new Error("quota");
      }
      writeNormally(key, value);
    };
    const repository = createDevelopmentCvRepository(storage);
    const record = createRecord("cv-retry");

    await expect(repository.create(record)).rejects.toMatchObject({ code: "write-failed" });
    shouldFail = false;
    await repository.create(record);
    expect(await repository.get("cv-retry")).toEqual(record);
  });

  // Xóa namespace CV riêng và giữ nguyên khóa thuộc tính năng khác.
  it("chỉ xóa dữ liệu CV Builder đã xác nhận", async () => {
    const storage = new MemoryStorage();
    storage.setItem("other-feature:key", "keep");
    const repository = createDevelopmentCvRepository(storage);
    await repository.create(createRecord("cv-a"));
    await repository.clearDevelopmentData();

    expect(storage.getItem(CV_DEVELOPMENT_STORAGE_KEY)).toBeNull();
    expect(storage.getItem("other-feature:key")).toBe("keep");
  });

  // Adapter không được phép ghi giả khi production chưa có backend CV.
  it("trả persistence unavailable trong production dù có opt-in", async () => {
    const repository = getCvRepository(true, "production");
    await expect(repository.list()).rejects.toBeInstanceOf(CvRepositoryError);
    await expect(repository.create(createRecord("cv-a"))).rejects.toMatchObject({ code: "unavailable" });
  });

  // Guard từ chối response thuộc CV khác, request cũ và component đã rời màn hình.
  it("bỏ qua response stale hoặc thuộc CV khác", () => {
    const currentRequest = {
      requestedId: "cv-b",
      responseId: "cv-b",
      activeId: "cv-b",
      requestVersion: 3,
      currentVersion: 3,
      isMounted: true,
    };
    expect(isCvAsyncResultCurrent(currentRequest)).toBe(true);
    expect(isCvAsyncResultCurrent({ ...currentRequest, responseId: "cv-a" })).toBe(false);
    expect(isCvAsyncResultCurrent({ ...currentRequest, activeId: "cv-a" })).toBe(false);
    expect(isCvAsyncResultCurrent({ ...currentRequest, requestVersion: 2 })).toBe(false);
    expect(isCvAsyncResultCurrent({ ...currentRequest, isMounted: false })).toBe(false);
  });

  // Hủy điều hướng giữ nguyên bản nháp; xác nhận chỉ cho phép rời khi đang dirty.
  it("giữ nguyên workspace khi người dùng hủy cảnh báo rời CV", () => {
    expect(canLeaveCvDraft(true, false)).toBe(false);
    expect(canLeaveCvDraft(true, true)).toBe(true);
    expect(canLeaveCvDraft(false, false)).toBe(true);
  });

  // Snapshot giữ nguyên nội dung lúc bấm Save và baseline mới vẫn dirty khi người dùng sửa tiếp.
  it("giữ dirty state khi người dùng thay nội dung trong lúc snapshot đang lưu", () => {
    const draft = createEmptyCv();
    draft.personalInfo.fullName = "Tên ở snapshot";
    const snapshot = createCvDraftSnapshot(draft, "modern-clean");
    draft.personalInfo.fullName = "Tên mới hơn";

    expect(snapshot.document.personalInfo.fullName).toBe("Tên ở snapshot");
    expect(snapshot.fingerprint).toBe(getCvDraftFingerprint(snapshot.document, snapshot.selectedTemplate));
    expect(isCvDraftDirty(snapshot.fingerprint, draft, "modern-clean")).toBe(true);
  });

  // Validator chấp nhận record chuẩn và từ chối field template hoặc metadata không hợp lệ.
  it("xác thực record trước khi khôi phục document và template", () => {
    expect(isCvRecord(createRecord("cv-a"))).toBe(true);
    expect(isCvRecord({ ...createRecord("cv-harvard"), selectedTemplate: "harvard-classic" })).toBe(true);
    expect(isCvRecord({ ...createRecord("cv-a"), selectedTemplate: "unknown" })).toBe(false);
    expect(isCvRecord({ ...createRecord("cv-a"), document: { summary: "broken" } })).toBe(false);
    expect(isCvTemplateId("modern-clean")).toBe(true);
    expect(isCvTemplateId("engineering-project-focused")).toBe(true);
    expect(isCvTemplateId("harvard-classic")).toBe(true);
  });

  // Kiểm chứng hàm xóa CV theo ID trên Development Storage và báo not-found khi ID không tồn tại.
  it("xóa đúng CV theo ID và báo lỗi not-found nếu CV không tồn tại", async () => {
    const storage = new MemoryStorage();
    const repository = createDevelopmentCvRepository(storage);
    await repository.create(createRecord("cv-delete-a"));
    await repository.create(createRecord("cv-keep-b"));

    await repository.delete("cv-delete-a");
    const remaining = await repository.list();
    expect(remaining.map((item) => item.id)).toEqual(["cv-keep-b"]);
    await expect(repository.delete("cv-missing")).rejects.toMatchObject({ code: "not-found" });
  });
});
