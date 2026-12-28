import {
  CvRepositoryError,
  isCvRecord,
  type StoredCvRecord,
  type CvRepository,
} from "@/features/cv-builder/lib/cv-repository";
import type { CvRecord } from "@/features/cv-builder/types/cv-record";

export const CV_DEVELOPMENT_STORAGE_KEY = "hireus:cv-builder:development:v1";
export const CV_DEVELOPMENT_OPT_IN_KEY = "hireus:cv-builder:development:enabled";

// Version 1 ghi rõ schema để reader có thể từ chối dữ liệu không tương thích.
interface CvStorageEnvelope {
  schemaVersion: 1;
  records: CvRecord[];
}

// Thêm danh sách thành tựu rỗng khi mở CV cũ mà không yêu cầu xóa hay ghi lại storage.
function normalizeStoredCvRecord(record: StoredCvRecord): CvRecord {
  const document =
    "achievements" in record.document
      ? record.document
      : { ...record.document, achievements: [] };
  return { ...record, document };
}

// Cho phép bật storage chỉ khi chạy development và người dùng đã chủ động đồng ý.
export function canUseDevelopmentCvStorage(
  nodeEnvironment: string,
  manuallyEnabled: boolean,
): boolean {
  return nodeEnvironment === "development" && manuallyEnabled;
}

// Đọc lựa chọn thủ công theo tab; nếu sessionStorage lỗi thì mặc định tắt an toàn.
export function readDevelopmentCvOptIn(storage: Pick<Storage, "getItem">): boolean {
  try {
    return storage.getItem(CV_DEVELOPMENT_OPT_IN_KEY) === "enabled";
  } catch {
    return false;
  }
}

// Ghi hoặc gỡ cờ bật thủ công, trả false nếu trình duyệt không cho truy cập sessionStorage.
export function writeDevelopmentCvOptIn(
  storage: Pick<Storage, "setItem" | "removeItem">,
  enabled: boolean,
): boolean {
  try {
    if (enabled) {
      storage.setItem(CV_DEVELOPMENT_OPT_IN_KEY, "enabled");
    } else {
      storage.removeItem(CV_DEVELOPMENT_OPT_IN_KEY);
    }
    return true;
  } catch {
    return false;
  }
}

// Tạo adapter localStorage riêng, có version và kiểm tra schema ở mỗi lần đọc.
export function createDevelopmentCvRepository(storage: Storage): CvRepository {
  // Đọc envelope nguyên khối để dữ liệu bị hỏng hiện lỗi rõ thay vì bị bỏ qua âm thầm.
  function readEnvelope(): CvStorageEnvelope {
    let raw: string | null;
    try {
      raw = storage.getItem(CV_DEVELOPMENT_STORAGE_KEY);
    } catch {
      throw new CvRepositoryError("unavailable", "Không thể đọc bộ nhớ trình duyệt.");
    }

    if (raw === null) {
      return { schemaVersion: 1, records: [] };
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new CvRepositoryError("corrupt-data", "Dữ liệu CV cục bộ không phải JSON hợp lệ.");
    }

    if (
      typeof parsed !== "object" ||
      parsed === null ||
      (parsed as Record<string, unknown>).schemaVersion !== 1 ||
      !Array.isArray((parsed as Record<string, unknown>).records) ||
      !(parsed as { records: unknown[] }).records.every(isCvRecord)
    ) {
      throw new CvRepositoryError("corrupt-data", "Cấu trúc dữ liệu CV cục bộ không hợp lệ.");
    }

    const records = (parsed as { records: StoredCvRecord[] }).records;
    if (new Set(records.map((record) => record.id)).size !== records.length) {
      throw new CvRepositoryError("corrupt-data", "Dữ liệu CV cục bộ có mã trùng nhau.");
    }

    return {
      schemaVersion: 1,
      records: records.map(normalizeStoredCvRecord),
    };
  }

  // Lưu envelope bằng đúng namespace của CV Builder và ánh xạ quota sang lỗi có thể thử lại.
  function writeEnvelope(envelope: CvStorageEnvelope): void {
    try {
      storage.setItem(CV_DEVELOPMENT_STORAGE_KEY, JSON.stringify(envelope));
    } catch {
      throw new CvRepositoryError("write-failed", "Không thể ghi dữ liệu CV vào bộ nhớ trình duyệt.");
    }
  }

  return {
    // Sắp xếp theo lần cập nhật gần nhất để Dashboard hiển thị CV mới dùng trước.
    async list() {
      return [...readEnvelope().records].sort((left, right) =>
        right.updatedAt.localeCompare(left.updatedAt),
      );
    },
    // Đọc đúng một bản ghi; mã không tồn tại không được biến thành CV trống.
    async get(id) {
      const record = readEnvelope().records.find((item) => item.id === id);
      if (!record) {
        throw new CvRepositoryError("not-found", "Không tìm thấy CV đã lưu.");
      }
      return record;
    },
    // Tạo mới chỉ khi ID chưa tồn tại để không ghi đè CV khác.
    async create(record) {
      const envelope = readEnvelope();
      if (envelope.records.some((item) => item.id === record.id)) {
        throw new CvRepositoryError("conflict", "Mã CV đã tồn tại.");
      }
      const next = { ...envelope, records: [...envelope.records, record] };
      writeEnvelope(next);
      return record;
    },
    // Cập nhật đúng ID đang mở và giữ ngày tạo ban đầu.
    async save(record, options) {
      const envelope = readEnvelope();
      const index = envelope.records.findIndex((item) => item.id === record.id);
      if (index < 0) {
        throw new CvRepositoryError("not-found", "CV đã lưu không còn tồn tại.");
      }
      if (
        options?.expectedUpdatedAt &&
        envelope.records[index].updatedAt !== options.expectedUpdatedAt
      ) {
        throw new CvRepositoryError("conflict", "CV đã thay đổi ở phiên khác.");
      }
      const records = [...envelope.records];
      records[index] = { ...record, createdAt: records[index].createdAt };
      writeEnvelope({ ...envelope, records });
      return records[index];
    },
    // Xóa đúng CV trong bộ nhớ cục bộ; ném not-found nếu mã không tồn tại.
    async delete(id) {
      const envelope = readEnvelope();
      const nextRecords = envelope.records.filter((item) => item.id !== id);
      if (nextRecords.length === envelope.records.length) {
        throw new CvRepositoryError("not-found", "CV cần xóa không tồn tại.");
      }
      writeEnvelope({ ...envelope, records: nextRecords });
    },
    // Xóa đúng khóa riêng của adapter; không đụng localStorage của các tính năng khác.
    async clearDevelopmentData() {
      try {
        storage.removeItem(CV_DEVELOPMENT_STORAGE_KEY);
      } catch {
        throw new CvRepositoryError("write-failed", "Không thể xóa dữ liệu CV cục bộ.");
      }
    },
  };
}

// Trả repository lỗi rõ ràng khi môi trường không được phép dùng adapter development.
function createUnavailableCvRepository(): CvRepository {
  return {
    // Backend CV chưa có contract nên production phải báo unavailable, không tạo dữ liệu giả.
    async list() {
      throw new CvRepositoryError("unavailable", "Backend lưu CV chưa được kết nối.");
    },
    // Không giả lập đọc CV trong môi trường chưa có persistence thật.
    async get() {
      throw new CvRepositoryError("unavailable", "Backend lưu CV chưa được kết nối.");
    },
    // Không tạo dữ liệu cục bộ hoặc giả lập thành công khi dev storage chưa được bật.
    async create() {
      throw new CvRepositoryError("unavailable", "Backend lưu CV chưa được kết nối.");
    },
    // Không báo đã lưu nếu chưa có adapter được phép sử dụng.
    async save() {
      throw new CvRepositoryError("unavailable", "Backend lưu CV chưa được kết nối.");
    },
    // Không xóa dữ liệu khi persistence chưa được bật thủ công.
    async delete() {
      throw new CvRepositoryError("unavailable", "Backend lưu CV chưa được kết nối.");
    },
    // Không xóa dữ liệu khi persistence chưa được bật thủ công.
    async clearDevelopmentData() {
      throw new CvRepositoryError("unavailable", "Backend lưu CV chưa được kết nối.");
    },
  };
}

// Trả adapter dev khi được bật thủ công; các môi trường khác luôn nhận repository unavailable.
export function getCvRepository(
  manuallyEnabled: boolean,
  nodeEnvironment = process.env.NODE_ENV,
): CvRepository {
  if (canUseDevelopmentCvStorage(nodeEnvironment, manuallyEnabled) && typeof window !== "undefined") {
    try {
      return createDevelopmentCvRepository(window.localStorage);
    } catch {
      return createUnavailableCvRepository();
    }
  }
  return createUnavailableCvRepository();
}
