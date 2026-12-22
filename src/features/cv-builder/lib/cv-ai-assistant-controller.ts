import {
  getCvAiTargetSnapshot,
  getCvAiSuggestionTarget,
  normalizeCvAiAssistantResponse,
  type CvAiAssistantRequest,
  type CvAiAssistantResponse,
  type CvAiMode,
  type CvAiTargetRef,
  type CvAiTargetSnapshot,
} from "@/features/cv-builder/lib/cv-ai-assistant";
import {
  CvAiAssistantHttpError,
  CvAiConnectionError,
  CvAiEmptyResultError,
  CvAiInvalidResponseError,
  CvAiRequestTimeoutError,
  CvAiServiceUnavailableError,
  type CvAiAssistantAdapter,
} from "@/features/cv-builder/lib/cv-ai-assistant-adapter";
import type { CvDocument } from "@/features/cv-builder/types/cv-document";

/** Các nhóm lỗi HTTP công khai được API contract hỗ trợ. */
export type CvAiAssistantErrorReason =
  | "invalid-response"
  | "request-failed"
  | "network-error"
  | "unauthorized"
  | "forbidden"
  | "validation"
  | "provider"
  | "rate-limit"
  | "timeout";

/** Các trạng thái request tách biệt để UI không nhầm dịch vụ lỗi với kết quả rỗng. */
export type CvAiAssistantState =
  | { status: "idle" }
  | { status: "missing-content" }
  | { status: "loading"; mode: CvAiMode; target: CvAiTargetSnapshot }
  | {
      status: "result";
      mode: CvAiMode;
      target: CvAiTargetSnapshot;
      response: CvAiAssistantResponse;
      editedText: string;
    }
  | {
      status: "stale";
      reason: "source-changed" | "target-deleted";
      mode: CvAiMode;
      target: CvAiTargetSnapshot;
      response?: CvAiAssistantResponse;
      editedText?: string;
    }
  | { status: "unavailable"; message: string }
  | { status: "empty-result"; message: string }
  | {
      status: "error";
      reason: CvAiAssistantErrorReason;
      message: string;
      /** Metadata HTTP đã lọc để giao diện trình bày đúng chặng lỗi. */
      httpStatus?: number;
      backendCode?: string;
      validationFields?: string[];
    };

/** Điều phối một request tại một thời điểm và bỏ qua mọi phản hồi đã lỗi thời. */
export class CvAiAssistantController {
  private sequence = 0;
  private activeRequest: AbortController | null = null;
  private activeTarget: { mode: CvAiMode; target: CvAiTargetSnapshot } | null = null;

  /** Nhận adapter, bộ đọc document mới nhất và callback công bố state cho giao diện. */
  constructor(
    private adapter: CvAiAssistantAdapter,
    private readonly getDocument: () => CvDocument,
    private readonly onStateChange: (state: CvAiAssistantState) => void,
  ) {}

  /** Thay adapter mà không để kết quả hoặc Promise từ adapter cũ tiếp tục cập nhật state. */
  setAdapter(adapter: CvAiAssistantAdapter): void {
    if (this.adapter === adapter) {
      return;
    }
    this.invalidateActiveRequest();
    this.activeTarget = null;
    this.adapter = adapter;
    this.setState({ status: "idle" });
  }

  /** Bắt đầu từ dữ liệu hiện hành, chỉ gửi context mục được chọn và giữ nguyên yêu cầu tự do. */
  async request(mode: CvAiMode, ref: CvAiTargetRef, prompt?: string): Promise<void> {
    this.abortActiveRequest();
    const sequence = ++this.sequence;
    const target = getCvAiTargetSnapshot(this.getDocument(), mode, ref);

    if (!target) {
      this.activeTarget = { mode, target: { ref, label: "Mục đã xóa", sourceText: "", context: {}, fingerprint: "" } };
      this.setState({
        status: "stale",
        reason: "target-deleted",
        mode,
        target: this.activeTarget.target,
      });
      return;
    }

    this.activeTarget = { mode, target };
    if (target.sourceText.trim().length === 0) {
      this.setState({ status: "missing-content" });
      return;
    }

    const abortController = new AbortController();
    this.activeRequest = abortController;
    this.setState({ status: "loading", mode, target });
    const request: CvAiAssistantRequest = {
      mode,
      targetType: target.ref.type,
      target: getCvAiSuggestionTarget(target.ref),
      context: target.context,
      ...(prompt?.trim() ? { prompt: prompt.trim() } : {}),
    };

    try {
      const rawResponse = await this.adapter.suggest(request, abortController.signal);
      if (sequence !== this.sequence || abortController.signal.aborted) {
        return;
      }

      const currentTarget = getCvAiTargetSnapshot(this.getDocument(), mode, ref);
      if (!currentTarget) {
        this.setState({ status: "stale", reason: "target-deleted", mode, target });
        return;
      }
      if (currentTarget.fingerprint !== target.fingerprint) {
        this.setState({ status: "stale", reason: "source-changed", mode, target });
        return;
      }

      const response = normalizeCvAiAssistantResponse(
        rawResponse,
        getCvAiSuggestionTarget(target.ref),
      );
      if (!response) {
        this.setState({
          status: "error",
          reason: "invalid-response",
          message: "Phản hồi AI không đúng định dạng. CV chưa thay đổi; bạn có thể thử lại.",
        });
        return;
      }

      this.setState({
        status: "result",
        mode,
        target,
        response,
        editedText: response.suggestions[0]?.replacementText ?? "",
      });
    } catch (error) {
      if (sequence !== this.sequence || abortController.signal.aborted) {
        return;
      }
      if (error instanceof CvAiServiceUnavailableError) {
        this.setState({
          status: "unavailable",
          message: error.message,
        });
        return;
      }
      if (error instanceof CvAiRequestTimeoutError) {
        this.setState({
          status: "error",
          reason: "timeout",
          message: error.message,
        });
        return;
      }
      if (error instanceof CvAiInvalidResponseError) {
        this.setState({ status: "error", reason: "invalid-response", message: error.message });
        return;
      }
      if (error instanceof CvAiConnectionError) {
        this.setState({ status: "error", reason: "network-error", message: error.message });
        return;
      }
      if (error instanceof CvAiAssistantHttpError) {
        const reason =
          error.status === 401
            ? "unauthorized"
            : error.status === 403
              ? "forbidden"
            : error.status === 400
              ? "validation"
              : error.status === 429 ||
                  error.code === "SEEKERBOT_RATE_LIMITED" ||
                  error.code === "SEEKERBOT_PROVIDER_RATE_LIMITED"
                ? "rate-limit"
                : error.status === 504 || error.code === "SEEKERBOT_PROVIDER_TIMEOUT"
                  ? "timeout"
                  : error.status === 502 || error.status === 503
                    ? "provider"
                    : "request-failed";
        this.setState({
          status: "error",
          reason,
          message: error.message,
          httpStatus: error.status,
          backendCode: error.code,
          validationFields: error.validationFields,
        });
        return;
      }
      if (error instanceof CvAiEmptyResultError) {
        this.setState({ status: "empty-result", message: error.message });
        return;
      }

      this.setState({
        status: "error",
        reason: "request-failed",
        message: "Không thể nhận gợi ý lúc này. CV vẫn nguyên vẹn; hãy kiểm tra kết nối rồi thử lại.",
      });
    } finally {
      if (sequence === this.sequence) {
        this.activeRequest = null;
      }
    }
  }

  /** Giữ kết quả cũ để người dùng thấy nguồn đã đổi và khóa thao tác áp dụng. */
  notifyDocumentChanged(): void {
    const active = this.activeTarget;
    if (!active) {
      return;
    }
    const currentState = this.currentStateSnapshot();
    if (currentState.status !== "loading" && currentState.status !== "result") {
      return;
    }

    const currentTarget = getCvAiTargetSnapshot(
      this.getDocument(),
      active.mode,
      active.target.ref,
    );
    const reason = !currentTarget
      ? "target-deleted"
      : currentTarget.fingerprint !== active.target.fingerprint
        ? "source-changed"
        : null;
    if (!reason) {
      return;
    }

    this.invalidateActiveRequest();
    this.setState({
      status: "stale",
      reason,
      mode: active.mode,
      target: active.target,
      ...(currentState.status === "result"
        ? { response: currentState.response, editedText: currentState.editedText }
        : {}),
    });
  }

  /** Chỉ cập nhật bản nháp textarea; CvDocument chỉ đổi sau thao tác apply rõ ràng. */
  editSuggestion(editedText: string): void {
    const currentState = this.currentStateSnapshot();
    if (currentState.status === "result") {
      this.setState({ ...currentState, editedText });
    }
  }

  /** Hủy kết quả hoặc request khi người dùng đóng panel hay đổi mục/chế độ. */
  reset(): void {
    this.invalidateActiveRequest();
    this.activeTarget = null;
    this.setState({ status: "idle" });
  }

  /** Hủy riêng request đang chờ khi panel bị ẩn nhưng giữ lại kết quả đã nhận và bản nháp. */
  cancelPending(): void {
    if (this.currentState.status !== "loading") {
      return;
    }
    this.invalidateActiveRequest();
    this.activeTarget = null;
    this.setState({ status: "idle" });
  }

  /** Dừng tài nguyên bất đồng bộ khi component rời cây React mà không cập nhật state đã unmount. */
  cancel(): void {
    this.invalidateActiveRequest();
    this.activeTarget = null;
  }

  /** Ghi state mới đồng bộ để kiểm tra document thay đổi không đọc nhầm trạng thái cũ. */
  private currentState: CvAiAssistantState = { status: "idle" };

  /** Lấy snapshot hiện hành của state controller. */
  private currentStateSnapshot(): CvAiAssistantState {
    return this.currentState;
  }

  /** Đổi state qua một điểm duy nhất để logic kiểm tra stale dùng đúng phiên bản mới nhất. */
  private setState(state: CvAiAssistantState): void {
    this.currentState = state;
    this.onStateChange(state);
  }

  /** Hủy signal hiện tại để adapter có thể giải phóng request nếu hỗ trợ AbortSignal. */
  private abortActiveRequest(): void {
    this.activeRequest?.abort();
    this.activeRequest = null;
  }

  /** Tăng sequence trước khi abort để promise cũ không thể công bố phản hồi về sau. */
  private invalidateActiveRequest(): void {
    this.sequence += 1;
    this.abortActiveRequest();
  }
}
