// Nhóm import các hàm gọi Backend API Job Matching và các kiểu DTO phục vụ lớp bộ nhớ đệm SWR.
import {
  fetchUploadedCvBlob, // Tải nội dung nhị phân PDF để tạo Blob URL xem trước inline.
  getAnalysisDetail, // Lấy chi tiết một phiên phân tích theo analysisId.
  listAnalyses, // Lấy lịch sử phân tích phân trang của tài khoản hiện tại.
  listUploadedCvs, // Lấy danh sách CV PDF người dùng đã lưu trước đó.
} from "./job-matching-api";
import type {
  AnalysisDetailResponse, // DTO chi tiết phiên (gồm rawText, yêu cầu, bằng chứng và điểm).
  AnalysisSummaryItem, // DTO tóm tắt từng dòng lịch sử bên cột trái.
  UploadedCvItem, // DTO tệp CV PDF đã lưu.
  UploadedCvResponse, // DTO phản hồi khi tải lên CV PDF mới.
} from "./job-matching-types";

// Khóa lưu trữ trong sessionStorage cho lớp cache SWR của phân hệ Job Matching.
const SESSION_STORAGE_KEY = "hireus_jm_swr_v1";

// Thời hạn giữ bản chụp sessionStorage (30 phút) để tránh giữ dữ liệu quá cũ giữa các phiên làm việc.
const SESSION_TTL_MS = 30 * 60 * 1000;

// Giới hạn số lượng phiên chi tiết giữ trong RAM và sessionStorage theo cơ chế LRU.
const MAX_RAM_DETAILS = 30;
const MAX_SESSION_DETAILS = 12;

// Giới hạn tối đa số Blob URL PDF giữ trong RAM (vượt ngưỡng sẽ thu hồi URL cũ nhất).
const MAX_PDF_BLOB_URLS = 10;

interface PersistedSessionSnapshot {
  userKey: string;
  updatedAt: number;
  history: AnalysisSummaryItem[];
  savedCvs: UploadedCvItem[];
  details: Record<string, AnalysisDetailResponse>;
}

interface WorkspaceSnapshotResult {
  history: AnalysisSummaryItem[];
  savedCvs: UploadedCvItem[];
  hasSnapshot: boolean;
}

// Trạng thái RAM cấp module dùng chung xuyên suốt các trang trong cùng tab (Dashboard -> Job Matching).
let activeUserKey: string | null = null;
let cachedHistory: AnalysisSummaryItem[] | null = null;
let cachedSavedCvs: UploadedCvItem[] | null = null;
let workspaceUpdatedAt = 0;

const detailsById = new Map<string, AnalysisDetailResponse>();
const pdfBlobUrlByCvId = new Map<string, string>();

// Các Map chống gọi trùng request song song cho cùng danh sách, chi tiết hoặc tệp PDF.
const inFlightWorkspace = new Map<
  string,
  Promise<{ history: AnalysisSummaryItem[]; savedCvs: UploadedCvItem[] }>
>();
const inFlightDetails = new Map<
  string,
  Promise<AnalysisDetailResponse | null>
>();
const inFlightPdfs = new Map<string, Promise<string>>();

// Chuẩn hóa khóa định danh tài khoản người dùng (email viết thường).
function normalizeUserKey(userKey: string | null | undefined): string | null {
  if (typeof userKey !== "string") return null;
  const trimmed = userKey.trim().toLowerCase();
  return trimmed || null;
}

// Đảm bảo dữ liệu cache đang giữ thuộc đúng tài khoản hiện tại; nếu đổi tài khoản thì xóa sạch cache cũ.
function syncActiveUser(userKey: string | null | undefined): string | null {
  const normalized = normalizeUserKey(userKey);
  if (!normalized) {
    return null;
  }
  if (activeUserKey && activeUserKey !== normalized) {
    clearJobMatchingCache();
  }
  activeUserKey = normalized;
  return normalized;
}

// Đọc bản chụp hợp lệ trong sessionStorage (trả null nếu hết hạn, sai tài khoản hoặc đang ở SSR).
function readSessionSnapshot(
  normalizedUserKey: string,
): PersistedSessionSnapshot | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedSessionSnapshot>;
    if (
      !parsed ||
      parsed.userKey !== normalizedUserKey ||
      typeof parsed.updatedAt !== "number" ||
      Date.now() - parsed.updatedAt > SESSION_TTL_MS
    ) {
      window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
      return null;
    }
    return {
      userKey: parsed.userKey,
      updatedAt: parsed.updatedAt,
      history: Array.isArray(parsed.history) ? parsed.history : [],
      savedCvs: Array.isArray(parsed.savedCvs) ? parsed.savedCvs : [],
      details:
        parsed.details && typeof parsed.details === "object"
          ? parsed.details
          : {},
    };
  } catch {
    return null;
  }
}

// Đồng bộ trạng thái RAM hiện tại xuống sessionStorage (tối đa MAX_SESSION_DETAILS bản chi tiết mới nhất).
function flushSessionSnapshot(normalizedUserKey: string): void {
  if (typeof window === "undefined") return;
  try {
    const recentDetails: Record<string, AnalysisDetailResponse> = {};
    const entries = Array.from(detailsById.entries());
    const startIdx = Math.max(0, entries.length - MAX_SESSION_DETAILS);
    for (let i = startIdx; i < entries.length; i++) {
      const [id, detail] = entries[i];
      recentDetails[id] = detail;
    }

    const payload: PersistedSessionSnapshot = {
      userKey: normalizedUserKey,
      updatedAt: workspaceUpdatedAt || Date.now(),
      history: cachedHistory ?? [],
      savedCvs: cachedSavedCvs ?? [],
      details: recentDetails,
    };
    window.sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Bỏ qua an toàn nếu trình duyệt tắt sessionStorage hoặc đầy dung lượng lưu trữ.
  }
}

// Nạp dữ liệu từ sessionStorage vào RAM nếu RAM hiện đang trống sau lần F5 trang.
function hydrateRamFromSession(normalizedUserKey: string): void {
  if (cachedHistory !== null && detailsById.size > 0) return;
  const sessionSnap = readSessionSnapshot(normalizedUserKey);
  if (!sessionSnap) return;

  if (cachedHistory === null) {
    cachedHistory = sessionSnap.history;
    cachedSavedCvs = sessionSnap.savedCvs;
    workspaceUpdatedAt = sessionSnap.updatedAt;
  }
  if (detailsById.size === 0) {
    for (const [id, detail] of Object.entries(sessionSnap.details)) {
      detailsById.set(id, detail);
    }
  }
}

// Ghi 1 bản chi tiết vào RAM Map theo chiến lược LRU (đưa mục vừa dùng lên cuối Map).
function setRamDetailLru(detail: AnalysisDetailResponse): void {
  if (detailsById.has(detail.id)) {
    detailsById.delete(detail.id);
  }
  detailsById.set(detail.id, detail);
  while (detailsById.size > MAX_RAM_DETAILS) {
    const oldestKey = detailsById.keys().next().value;
    if (!oldestKey) break;
    detailsById.delete(oldestKey);
  }
}

// Lưu Blob URL PDF mới vào RAM và thu hồi URL cũ nhất nếu vượt quá ngưỡng MAX_PDF_BLOB_URLS.
function setPdfBlobUrlLru(cvId: string, objectUrl: string): void {
  const existing = pdfBlobUrlByCvId.get(cvId);
  if (existing && existing !== objectUrl) {
    URL.revokeObjectURL(existing);
  }
  pdfBlobUrlByCvId.delete(cvId);
  pdfBlobUrlByCvId.set(cvId, objectUrl);

  while (pdfBlobUrlByCvId.size > MAX_PDF_BLOB_URLS) {
    const oldestCvId = pdfBlobUrlByCvId.keys().next().value;
    if (!oldestCvId) break;
    const oldestUrl = pdfBlobUrlByCvId.get(oldestCvId);
    if (oldestUrl) {
      URL.revokeObjectURL(oldestUrl);
    }
    pdfBlobUrlByCvId.delete(oldestCvId);
  }
}

/**
 * Xóa toàn bộ RAM cache, sessionStorage snapshot và thu hồi toàn bộ PDF Blob URL.
 * Bắt buộc gọi khi người dùng đăng xuất hoặc đổi tài khoản.
 */
export function clearJobMatchingCache(): void {
  activeUserKey = null;
  cachedHistory = null;
  cachedSavedCvs = null;
  workspaceUpdatedAt = 0;
  detailsById.clear();
  inFlightWorkspace.clear();
  inFlightDetails.clear();
  inFlightPdfs.clear();

  for (const blobUrl of pdfBlobUrlByCvId.values()) {
    try {
      URL.revokeObjectURL(blobUrl);
    } catch {
      // Bỏ qua nếu môi trường không hỗ trợ revokeObjectURL.
    }
  }
  pdfBlobUrlByCvId.clear();

  if (typeof window !== "undefined") {
    try {
      window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
    } catch {
      // Bỏ qua lỗi quyền truy cập storage.
    }
  }
}

// Đọc tức thì lịch sử phân tích & kho CV đã cache (từ RAM hoặc sessionStorage) cho luồng SWR.
export function readCachedWorkspace(
  userKey: string | null | undefined,
): WorkspaceSnapshotResult {
  const normalized = syncActiveUser(userKey);
  if (!normalized) {
    return { history: [], savedCvs: [], hasSnapshot: false };
  }

  hydrateRamFromSession(normalized);
  if (cachedHistory !== null && cachedSavedCvs !== null) {
    return {
      history: cachedHistory,
      savedCvs: cachedSavedCvs,
      hasSnapshot: true,
    };
  }
  return { history: [], savedCvs: [], hasSnapshot: false };
}

// Đọc tức thì chi tiết một phiên phân tích đã cache (chỉ lấy các phiên persisted trong DB).
export function readCachedDetail(
  userKey: string | null | undefined,
  analysisId: string,
): AnalysisDetailResponse | null {
  const normalized = syncActiveUser(userKey);
  if (!normalized || !analysisId) return null;

  hydrateRamFromSession(normalized);
  const hit = detailsById.get(analysisId) ?? null;
  if (hit) {
    setRamDetailLru(hit);
  }
  return hit;
}

// Cập nhật lịch sử phân tích và danh sách CV đã lưu vào cả RAM và sessionStorage.
export function writeCachedWorkspace(
  userKey: string | null | undefined,
  history: AnalysisSummaryItem[],
  savedCvs: UploadedCvItem[],
): void {
  const normalized = syncActiveUser(userKey);
  if (!normalized) return;

  // Chỉ lưu phiên persisted xuống cache SWR chung (phiên tạm không DB giữ trong BackgroundTasksProvider).
  cachedHistory = history.filter((item) => item.persisted !== false);
  cachedSavedCvs = savedCvs;
  workspaceUpdatedAt = Date.now();
  flushSessionSnapshot(normalized);
}

// Cập nhật chi tiết một phiên phân tích vào RAM LRU và sessionStorage.
export function writeCachedDetail(
  userKey: string | null | undefined,
  detail: AnalysisDetailResponse,
): void {
  const normalized = syncActiveUser(userKey);
  if (!normalized || detail.persisted === false) return;

  setRamDetailLru(detail);
  workspaceUpdatedAt = Date.now();
  flushSessionSnapshot(normalized);
}

// Bổ sung hoặc đẩy một tệp CV vừa upload lên đầu danh sách cache.
export function upsertCachedSavedCv(
  userKey: string | null | undefined,
  uploaded: UploadedCvResponse,
): void {
  const normalized = syncActiveUser(userKey);
  if (!normalized) return;

  hydrateRamFromSession(normalized);
  const item: UploadedCvItem = {
    id: uploaded.id,
    filename: uploaded.filename,
    fileSizeBytes: uploaded.fileSizeBytes,
    fileSha256: uploaded.fileSha256,
    createdAt: uploaded.createdAt,
  };
  const rest = (cachedSavedCvs ?? []).filter((cv) => cv.id !== uploaded.id);
  cachedSavedCvs = [item, ...rest];
  workspaceUpdatedAt = Date.now();
  flushSessionSnapshot(normalized);
}

// Nạp trước danh sách lịch sử, kho CV và 2 phiên đã chấm gần nhất khi đứng ở Dashboard hoặc rê chuột Icon Rail.
export async function prefetchJobMatchingWorkspace(
  userKey: string | null | undefined,
): Promise<{ history: AnalysisSummaryItem[]; savedCvs: UploadedCvItem[] } | null> {
  const normalized = syncActiveUser(userKey);
  if (!normalized) return null;

  const existingPromise = inFlightWorkspace.get(normalized);
  if (existingPromise) {
    return existingPromise;
  }

  const task = (async () => {
    try {
      const [analysesRes, cvsRes] = await Promise.all([
        listAnalyses(50, 0),
        listUploadedCvs(),
      ]);
      if (activeUserKey !== normalized) {
        return { history: [], savedCvs: [] };
      }

      writeCachedWorkspace(normalized, analysesRes.items, cvsRes.items);

      // Prefetch âm thầm 2 phiên matched mới nhất để bấm mở /job-matching là hiển thị ngay.
      const topMatchedIds = analysesRes.items
        .filter((item) => item.status === "matched" && !detailsById.has(item.id))
        .slice(0, 2)
        .map((item) => item.id);
      for (const id of topMatchedIds) {
        void prefetchAnalysisDetail(normalized, id);
      }

      return { history: analysesRes.items, savedCvs: cvsRes.items };
    } catch {
      return null;
    } finally {
      inFlightWorkspace.delete(normalized);
    }
  })() as Promise<{
    history: AnalysisSummaryItem[];
    savedCvs: UploadedCvItem[];
  }>;

  inFlightWorkspace.set(normalized, task);
  return task;
}

// Nạp trước (prefetch) chi tiết 1 phiên phân tích (dedupe theo userKey + analysisId, bỏ qua lỗi âm thầm).
export async function prefetchAnalysisDetail(
  userKey: string | null | undefined,
  analysisId: string,
): Promise<AnalysisDetailResponse | null> {
  const normalized = syncActiveUser(userKey);
  if (!normalized || !analysisId) return null;

  const cached = readCachedDetail(normalized, analysisId);
  if (cached) return cached;

  const flightKey = `${normalized}:${analysisId}`;
  const existingPromise = inFlightDetails.get(flightKey);
  if (existingPromise) {
    return existingPromise;
  }

  const task = (async () => {
    try {
      const detail = await getAnalysisDetail(analysisId);
      if (activeUserKey !== normalized) return null;
      writeCachedDetail(normalized, detail);
      return detail;
    } catch {
      return null;
    } finally {
      inFlightDetails.delete(flightKey);
    }
  })();

  inFlightDetails.set(flightKey, task);
  return task;
}

// Trả về Blob URL PDF gốc đã lưu trong RAM (nếu có) cho `uploadedCvId`.
export function getCachedPdfBlobUrl(
  userKey: string | null | undefined,
  cvId: string,
): string | null {
  const normalized = syncActiveUser(userKey);
  if (!normalized || !cvId) return null;
  const hit = pdfBlobUrlByCvId.get(cvId) ?? null;
  if (hit) {
    // Cập nhật thứ tự LRU khi tái sử dụng URL PDF.
    pdfBlobUrlByCvId.delete(cvId);
    pdfBlobUrlByCvId.set(cvId, hit);
  }
  return hit;
}

// Tải (hoặc lấy từ RAM cache) Blob URL của tệp CV PDF gốc; chống trùng request song song.
export async function loadOrGetPdfBlobUrl(
  userKey: string | null | undefined,
  cvId: string,
  forceReload = false,
): Promise<string> {
  const normalized = syncActiveUser(userKey);
  if (!forceReload && normalized) {
    const cached = getCachedPdfBlobUrl(normalized, cvId);
    if (cached) return cached;
  }

  const flightKey = `${normalized ?? "__anon__"}:${cvId}`;
  if (!forceReload) {
    const existing = inFlightPdfs.get(flightKey);
    if (existing) return existing;
  }

  const task = (async () => {
    try {
      const blob = await fetchUploadedCvBlob(cvId);
      const objectUrl = URL.createObjectURL(blob);
      if (normalized && activeUserKey === normalized) {
        setPdfBlobUrlLru(cvId, objectUrl);
      }
      return objectUrl;
    } finally {
      inFlightPdfs.delete(flightKey);
    }
  })();

  inFlightPdfs.set(flightKey, task);
  return task;
}

// Tải ngầm trước tệp PDF gốc của phiên đang xem để người dùng bấm sang tab `PDF gốc` là hiện ngay.
export function prefetchPdfBlobUrl(
  userKey: string | null | undefined,
  cvId: string,
): void {
  if (!cvId) return;
  const normalized = syncActiveUser(userKey);
  if (!normalized) return;
  if (getCachedPdfBlobUrl(normalized, cvId)) return;
  void loadOrGetPdfBlobUrl(normalized, cvId).catch(() => {
    // Bỏ qua lỗi mạng khi prefetch PDF nền; tab PDF gốc sẽ thử tải lại nếu người dùng bấm mở.
  });
}
