import type {
  CvAiAssistantRequest,
} from "@/features/cv-builder/lib/cv-ai-assistant";

/** Cổng nội bộ để thay adapter thật sau khi Backend công bố contract được duyệt. */
export interface CvAiAssistantAdapter {
  suggest(request: CvAiAssistantRequest, signal: AbortSignal): Promise<unknown>;
}

/** Lỗi rõ ràng cho trạng thái chưa có dịch vụ AI, không chứa dữ liệu CV. */
export class CvAiServiceUnavailableError extends Error {
  /** Khởi tạo lỗi đã định danh để UI phân biệt thiếu dịch vụ với lỗi request thông thường. */
  constructor(
    message = "Dịch vụ SeekerBot chưa được tích hợp với Backend; dữ liệu chưa được gửi khỏi trình duyệt.",
  ) {
    super(message);
    this.name = "CvAiServiceUnavailableError";
  }
}

/** Lỗi thời gian chờ riêng để giao diện phân biệt timeout với unavailable và dữ liệu sai. */
export class CvAiRequestTimeoutError extends Error {
  /** Gắn nhãn timeout mô phỏng hoặc timeout adapter để giao diện hiển thị đúng trạng thái. */
  constructor(message = "Yêu cầu vượt quá thời gian chờ.") {
    super(message);
    this.name = "CvAiRequestTimeoutError";
  }
}

/** Lỗi kết nối không có HTTP response; thông điệp không mang nội dung prompt hay dữ liệu CV. */
export class CvAiConnectionError extends Error {
  /** Giữ lỗi mạng thành loại riêng để giao diện hướng người dùng thử kết nối lại. */
  constructor() {
    super("Không thể kết nối tới Backend SeekerBot. Hãy kiểm tra Backend rồi thử lại.");
    this.name = "CvAiConnectionError";
  }
}

/** Mã HTTP và mã lỗi đã lọc dùng để giao diện phân loại lỗi mà không đọc raw response body. */
export class CvAiAssistantHttpError extends Error {
  /** Ghi nhận status/code an toàn; không lưu body để tránh rò nội dung Backend. */
  constructor(
    readonly status: number,
    readonly code: string,
    readonly validationFields: string[] = [],
    message = `SeekerBot trả HTTP ${status}.`,
  ) {
    super(message);
    this.name = "CvAiAssistantHttpError";
  }
}

/** Response 2xx không phải JSON hợp lệ được phân biệt với lỗi kết nối. */
export class CvAiInvalidResponseError extends Error {
  /** Tạo lỗi dữ liệu không hợp lệ mà không đưa body từ dịch vụ vào log hoặc UI. */
  constructor() {
    super("SeekerBot trả phản hồi không hợp lệ.");
    this.name = "CvAiInvalidResponseError";
  }
}

/** Kết quả rỗng có chủ đích khác với một response sai cấu trúc. */
export class CvAiEmptyResultError extends Error {
  /** Giữ nội dung lý do rỗng để UI giải thích và cho phép thử lại. */
  constructor(message = "Chưa có gợi ý phù hợp cho mục đã chọn.") {
    super(message);
    this.name = "CvAiEmptyResultError";
  }
}

/** Adapter mặc định không gửi mạng và không tạo câu trả lời giả khi chưa có contract. */
export const unavailableCvAiAssistantAdapter: CvAiAssistantAdapter = {
  // Giữ dữ liệu trong trình duyệt cho đến khi Backend có contract được duyệt.
  async suggest() {
    throw new CvAiServiceUnavailableError();
  },
};
