import type {
  VmiBand,
  VmiLanguage,
  VmiLevel,
  VmiPosition,
  VmiSessionStatus,
  VmiStage,
} from "./types";

// Từ điển nhãn hiển thị dùng chung cho toàn bộ phân hệ VMI (tránh hard-code chuỗi rải rác trong component).
export const POSITION_LABELS: Record<VmiPosition, string> = {
  FRONTEND: "Frontend",
  BACKEND: "Backend",
  FULLSTACK: "Fullstack",
  MOBILE: "Mobile",
  AI_DATA: "AI / Data",
};

export const POSITION_SHORT: Record<VmiPosition, string> = {
  FRONTEND: "FE",
  BACKEND: "BE",
  FULLSTACK: "FS",
  MOBILE: "MB",
  AI_DATA: "AI",
};

export const LEVEL_LABELS: Record<VmiLevel, string> = {
  INTERN: "Thực tập sinh (Intern)",
  FRESHER: "Fresher",
};

export const LANGUAGE_LABELS: Record<VmiLanguage, string> = {
  vi: "Tiếng Việt",
  en: "English",
};

export const STAGE_LABELS: Record<VmiStage, string> = {
  OPENING: "Mở đầu",
  TECHNICAL: "Chuyên môn",
  CLOSING: "Kết thúc",
};

export const STATUS_LABELS: Record<VmiSessionStatus, string> = {
  SETUP: "Đang thiết lập",
  IN_PROGRESS: "Đang phỏng vấn",
  ENDED: "Chờ đánh giá",
  EVALUATED: "Đã có báo cáo",
  REPORT_FAILED: "Lỗi tạo báo cáo",
};

export const BAND_META: Record<VmiBand, { label: string; description: string }> = {
  RED: {
    label: "Mức Đỏ — Cần củng cố nền tảng",
    description: "Điểm gốc dưới 50. Nên ôn lại kiến thức cốt lõi trước khi phỏng vấn thực tế.",
  },
  YELLOW: {
    label: "Mức Vàng — Đạt mức khá",
    description: "Điểm gốc từ 50 đến dưới 75. Cần đào sâu chi tiết dự án và diễn đạt súc tích hơn.",
  },
  GREEN: {
    label: "Mức Xanh — Sẵn sàng phỏng vấn",
    description: "Điểm gốc từ 75 trở lên. Kiến thức vững và phản xạ giao tiếp tốt.",
  },
};

// Định dạng ngày giờ gọn gàng theo chuẩn tiếng Việt.
export function formatDateTimeVi(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(parsed);
}

// Định dạng đồng hồ giây sang mm:ss cho phòng phỏng vấn và transcript.
export function formatSeconds(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}
