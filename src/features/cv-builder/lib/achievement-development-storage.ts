import {
  AchievementRepositoryError,
  assertAchievementCrossFieldRules,
  isAchievementRecord,
  validateAchievementInput,
  validateAchievementPatchInput,
  type AchievementRepository,
} from "@/features/cv-builder/lib/achievement-repository";
import type {
  AchievementCreateInput,
  AchievementListFilter,
  AchievementPatchInput,
  AchievementRecord,
} from "@/features/cv-builder/types/achievement";

export const ACHIEVEMENT_DEVELOPMENT_STORAGE_KEY = "hireus:cv-builder:achievements:development:v1";
export const ACHIEVEMENT_DEVELOPMENT_OPT_IN_KEY = "hireus:cv-builder:achievements:development:enabled";

// Envelope version riêng giúp thư viện thành tựu không dùng chung hay xóa dữ liệu CV.
interface AchievementStorageEnvelope {
  schemaVersion: 1;
  items: AchievementRecord[];
}

// Tạo bản sao nông an toàn (kèm sao chép techStack nếu có) để caller không mutate dữ liệu nội bộ.
function cloneAchievementRecord(record: AchievementRecord): AchievementRecord {
  return {
    ...record,
    ...(record.techStack !== undefined ? { techStack: [...record.techStack] } : {}),
  };
}

// Chỉ cho phép adapter chạy tại development sau khi người dùng bật riêng tùy chọn này.
export function canUseDevelopmentAchievementStorage(
  nodeEnvironment: string,
  manuallyEnabled: boolean,
): boolean {
  return nodeEnvironment === "development" && manuallyEnabled;
}

// Đọc opt-in từ session hiện tại; lỗi quyền truy cập luôn được hiểu là chưa bật.
export function readDevelopmentAchievementOptIn(storage: Pick<Storage, "getItem">): boolean {
  try {
    return storage.getItem(ACHIEVEMENT_DEVELOPMENT_OPT_IN_KEY) === "enabled";
  } catch {
    return false;
  }
}

// Ghi hoặc gỡ opt-in riêng mà không đụng các cờ CV, Profile hay SeekerBot.
export function writeDevelopmentAchievementOptIn(
  storage: Pick<Storage, "setItem" | "removeItem">,
  enabled: boolean,
): boolean {
  try {
    if (enabled) {
      storage.setItem(ACHIEVEMENT_DEVELOPMENT_OPT_IN_KEY, "enabled");
    } else {
      storage.removeItem(ACHIEVEMENT_DEVELOPMENT_OPT_IN_KEY);
    }
    return true;
  } catch {
    return false;
  }
}

// Tạo adapter cục bộ opt-in với kiểm tra schema và lỗi đọc, ghi, quota có thể phân biệt.
export function createDevelopmentAchievementRepository(storage: Storage): AchievementRepository {
  // Đọc toàn bộ envelope; JSON hỏng hoặc ID trùng không bị biến thành thư viện rỗng.
  function readEnvelope(): AchievementStorageEnvelope {
    let raw: string | null;
    try {
      raw = storage.getItem(ACHIEVEMENT_DEVELOPMENT_STORAGE_KEY);
    } catch {
      throw new AchievementRepositoryError("read-failed", "Không thể đọc thư viện thành tựu.");
    }
    if (raw === null) {
      return { schemaVersion: 1, items: [] };
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new AchievementRepositoryError("corrupt-data", "Dữ liệu thành tựu không phải JSON hợp lệ.");
    }
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      (parsed as Record<string, unknown>).schemaVersion !== 1 ||
      !Array.isArray((parsed as Record<string, unknown>).items) ||
      !(parsed as { items: unknown[] }).items.every(isAchievementRecord)
    ) {
      throw new AchievementRepositoryError("corrupt-data", "Cấu trúc thư viện thành tựu không hợp lệ.");
    }

    const envelope = parsed as AchievementStorageEnvelope;
    if (new Set(envelope.items.map((item) => item.id)).size !== envelope.items.length) {
      throw new AchievementRepositoryError("corrupt-data", "Thư viện có mã thành tựu bị trùng.");
    }
    return envelope;
  }

  // Ghi đúng namespace riêng và nhận diện quota để người dùng biết có thể cần giải phóng dung lượng.
  function writeEnvelope(envelope: AchievementStorageEnvelope): void {
    try {
      storage.setItem(ACHIEVEMENT_DEVELOPMENT_STORAGE_KEY, JSON.stringify(envelope));
    } catch (error) {
      const quotaExceeded =
        typeof DOMException !== "undefined" &&
        error instanceof DOMException &&
        (error.name === "QuotaExceededError" || error.code === 22 || error.code === 1014);
      throw new AchievementRepositoryError(
        quotaExceeded ? "quota-exceeded" : "write-failed",
        quotaExceeded ? "Bộ nhớ trình duyệt đã hết dung lượng." : "Không thể ghi thư viện thành tựu.",
      );
    }
  }

  // Cấp ID độc lập cho bản ghi thư viện mà không tái sử dụng ID của CV.
  function createId(): string {
    return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? `achievement-${crypto.randomUUID()}`
      : `achievement-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }

  return {
    // Trả bản sao danh sách (hỗ trợ lọc tùy chọn) để caller không thể mutate dữ liệu trong adapter.
    async list(filter?: AchievementListFilter) {
      return readEnvelope()
        .items.filter((item) => {
          if (filter?.itemType !== undefined && item.itemType !== filter.itemType) {
            return false;
          }
          if (
            filter?.sourceType !== undefined &&
            (item.sourceType ?? "manual") !== filter.sourceType
          ) {
            return false;
          }
          return true;
        })
        .map(cloneAchievementRecord);
    },
    // Đọc bản ghi theo ID và phân biệt trường hợp không tồn tại.
    async get(id) {
      const item = readEnvelope().items.find((entry) => entry.id === id);
      if (!item) {
        throw new AchievementRepositoryError("not-found", "Không tìm thấy thành tựu.");
      }
      return cloneAchievementRecord(item);
    },
    // Tạo mục mới chỉ sau khi nội dung hợp lệ và ID chưa được dùng.
    async create(input: AchievementCreateInput) {
      const validInput = validateAchievementInput(input);
      const envelope = readEnvelope();
      const id = createId();
      if (envelope.items.some((item) => item.id === id)) {
        throw new AchievementRepositoryError("conflict", "Mã thành tựu đã tồn tại.");
      }
      const item: AchievementRecord = { id, ...validInput };
      writeEnvelope({ ...envelope, items: [...envelope.items, item] });
      return cloneAchievementRecord(item);
    },
    // Cập nhật từng phần và giữ nguyên metadata chưa chỉnh sửa cùng ID ổn định.
    async update(id: string, input: AchievementPatchInput) {
      const validPatch = validateAchievementPatchInput(input);
      const envelope = readEnvelope();
      const index = envelope.items.findIndex((item) => item.id === id);
      if (index < 0) {
        throw new AchievementRepositoryError("not-found", "Không tìm thấy thành tựu cần sửa.");
      }

      const existing = envelope.items[index];
      const merged: AchievementRecord = {
        ...existing,
        ...validPatch,
        id,
      };
      assertAchievementCrossFieldRules({
        sourceType: merged.sourceType ?? "manual",
        githubRepoUrl: merged.githubRepoUrl ?? null,
        startDate: merged.startDate ?? null,
        endDate: merged.endDate ?? null,
      });

      const items = [...envelope.items];
      items[index] = merged;
      writeEnvelope({ ...envelope, items });
      return cloneAchievementRecord(merged);
    },
    // Xóa đúng ID và để nguyên mọi thành tựu khác trong cùng thư viện.
    async delete(id) {
      const envelope = readEnvelope();
      const items = envelope.items.filter((item) => item.id !== id);
      if (items.length === envelope.items.length) {
        throw new AchievementRepositoryError("not-found", "Không tìm thấy thành tựu cần xóa.");
      }
      writeEnvelope({ ...envelope, items });
    },
    // Xóa đúng khóa thuộc Achievement Library sau xác nhận của giao diện.
    async clearDevelopmentData() {
      try {
        storage.removeItem(ACHIEVEMENT_DEVELOPMENT_STORAGE_KEY);
      } catch {
        throw new AchievementRepositoryError("write-failed", "Không thể xóa thư viện thành tựu.");
      }
    },
  };
}

// Trả repository unavailable ngoài development hoặc khi người dùng chưa bật storage riêng.
export function getAchievementRepository(
  manuallyEnabled: boolean,
  nodeEnvironment = process.env.NODE_ENV,
): AchievementRepository {
  if (
    canUseDevelopmentAchievementStorage(nodeEnvironment, manuallyEnabled) &&
    typeof window !== "undefined"
  ) {
    try {
      return createDevelopmentAchievementRepository(window.localStorage);
    } catch {
      // Getter lỗi được chuyển thành repository unavailable thống nhất như production.
    }
  }
  return {
    // Không giả lập danh sách khi contract thật chưa được kích hoạt.
    async list() {
      throw new AchievementRepositoryError("unavailable", "Achievement Library chưa được kết nối.");
    },
    // Không giả lập chi tiết trong adapter chưa khả dụng.
    async get() {
      throw new AchievementRepositoryError("unavailable", "Achievement Library chưa được kết nối.");
    },
    // Không tạo dữ liệu nếu persistence chưa bật trong Development.
    async create() {
      throw new AchievementRepositoryError("unavailable", "Achievement Library chưa được kết nối.");
    },
    // Không báo cập nhật thành công khi chưa có adapter thật.
    async update() {
      throw new AchievementRepositoryError("unavailable", "Achievement Library chưa được kết nối.");
    },
    // Không xóa bản ghi khi persistence chưa khả dụng.
    async delete() {
      throw new AchievementRepositoryError("unavailable", "Achievement Library chưa được kết nối.");
    },
    // Giữ giao diện repository đầy đủ nhưng không xóa dữ liệu ngoài Development.
    async clearDevelopmentData() {
      throw new AchievementRepositoryError("unavailable", "Achievement Library chưa được kết nối.");
    },
  };
}
