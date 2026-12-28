import type { CvAiAssistantResponse } from "@/features/cv-builder/lib/cv-ai-assistant";
import type {
  CvAiAssistantErrorReason,
  CvAiAssistantState,
} from "@/features/cv-builder/lib/cv-ai-assistant-controller";
import type { CvAiMode, CvAiTargetSnapshot } from "@/features/cv-builder/lib/cv-ai-assistant";

/** Trạng thái hiển thị của một lượt prompt trong phiên đang mở trên trình duyệt. */
export type CvAiConversationTurnStatus =
  | "loading"
  | "result"
  | "error"
  | "empty-result"
  | "stale"
  | "applied"
  | "dismissed";

/** Một lượt hội thoại giữ prompt và response trong React state, không ghi vào persistence. */
export interface CvAiConversationTurn {
  id: number;
  prompt: string;
  /** Gom các request từ một prompt nhiều mục để UI chỉ lặp lại một bubble người dùng. */
  promptGroupId?: number;
  mode: CvAiMode;
  target: CvAiTargetSnapshot;
  status: CvAiConversationTurnStatus;
  response?: CvAiAssistantResponse;
  editedText?: string;
  errorReason?: CvAiAssistantErrorReason;
  errorMessage?: string;
  /** Metadata HTTP đã được allowlist; không lưu response body hoặc giá trị người dùng nhập. */
  httpStatus?: number;
  backendCode?: string;
  validationFields?: string[];
  notice?: string;
  undoFingerprint?: string;
  originalText?: string;
}

/** State giao diện tách trạng thái panel khỏi request controller và CvDocument. */
export interface CvAiConversationState {
  expanded: boolean;
  turns: CvAiConversationTurn[];
  hasUnseenResponse: boolean;
}

/** State ban đầu chỉ có composer; chưa tạo bong bóng hội thoại hoặc panel lớn. */
export const initialCvAiConversationState: CvAiConversationState = {
  expanded: false,
  turns: [],
  hasUnseenResponse: false,
};

/** Chỉ Enter thông thường gửi prompt; Shift+Enter và IME cần giữ hành vi nhập văn bản. */
export function shouldSubmitCvAiPrompt(
  key: string,
  shiftKey: boolean,
  isComposing: boolean,
): boolean {
  return key === "Enter" && !shiftKey && !isComposing;
}

/** Action nhỏ giữ cho collapse, response, apply và undo không sửa dữ liệu CV trực tiếp. */
export type CvAiConversationAction =
  | { type: "submit"; turn: CvAiConversationTurn }
  | { type: "collapse" }
  | { type: "expand" }
  | {
      type: "sync";
      turnId: number;
      state: CvAiAssistantState;
      errorMessage: string;
      staleMessage: string;
    }
  | { type: "edit"; turnId: number; editedText: string }
  | { type: "apply"; turnId: number; editedText: string; undoFingerprint?: string }
  | { type: "retry"; turnId: number }
  | { type: "mark-stale"; turnId: number; notice: string }
  | { type: "undo"; turnId: number; notice: string }
  | { type: "dismiss"; turnId: number; notice: string }
  | { type: "notice"; turnId: number; notice: string }
  | { type: "reset" };

/** Cập nhật hội thoại immutably; thu gọn panel không hủy lượt hoặc xóa response. */
export function cvAiConversationReducer(
  state: CvAiConversationState,
  action: CvAiConversationAction,
): CvAiConversationState {
  switch (action.type) {
    case "submit":
      return {
        expanded: true,
        turns: [...state.turns, action.turn],
        hasUnseenResponse: false,
      };
    case "collapse":
      return { ...state, expanded: false };
    case "expand":
      return { ...state, expanded: true, hasUnseenResponse: false };
    case "sync": {
      const currentTurn = state.turns.find((turn) => turn.id === action.turnId);
      if (!currentTurn) {
        return state;
      }

      let patch: Partial<CvAiConversationTurn>;
      switch (action.state.status) {
        case "loading":
          patch = {
            status: "loading",
            errorReason: undefined,
            errorMessage: undefined,
            httpStatus: undefined,
            backendCode: undefined,
            validationFields: undefined,
          };
          break;
        case "result":
          patch = {
            status: "result",
            response: action.state.response,
            editedText: action.state.editedText,
            errorReason: undefined,
            errorMessage: undefined,
            httpStatus: undefined,
            backendCode: undefined,
            validationFields: undefined,
            notice: undefined,
          };
          break;
        case "stale":
          patch = {
            status: "stale",
            ...(action.state.response ? { response: action.state.response } : {}),
            ...(action.state.editedText !== undefined
              ? { editedText: action.state.editedText }
              : {}),
            notice: action.staleMessage,
          };
          break;
        case "error":
          patch = {
            status: "error",
            errorReason: action.state.reason,
            errorMessage: action.errorMessage,
            httpStatus: action.state.httpStatus,
            backendCode: action.state.backendCode,
            validationFields: action.state.validationFields,
          };
          break;
        case "unavailable":
          patch = {
            status: "error",
            errorReason: "request-failed",
            errorMessage: action.errorMessage,
            httpStatus: undefined,
            backendCode: undefined,
            validationFields: undefined,
          };
          break;
        case "empty-result":
          patch = { status: "empty-result", errorMessage: action.errorMessage };
          break;
        case "missing-content":
          patch = {
            status: "error",
            errorMessage: action.errorMessage,
            httpStatus: undefined,
            backendCode: undefined,
            validationFields: undefined,
          };
          break;
        case "idle":
          return state;
      }

      const turns = state.turns.map((turn) =>
        turn.id === action.turnId ? { ...turn, ...patch } : turn,
      );
      const responseArrived = action.state.status !== "loading";
      return {
        ...state,
        turns,
        hasUnseenResponse:
          responseArrived && !state.expanded
            ? true
            : state.hasUnseenResponse,
      };
    }
    case "edit":
      return {
        ...state,
        turns: state.turns.map((turn) =>
          turn.id === action.turnId && turn.status === "result"
            ? { ...turn, editedText: action.editedText }
            : turn,
        ),
      };
    case "retry":
      return {
        ...state,
        expanded: true,
        hasUnseenResponse: false,
        turns: state.turns.map((turn) =>
          turn.id === action.turnId && (turn.status === "error" || turn.status === "empty-result")
            ? {
                ...turn,
                status: "loading",
                errorReason: undefined,
                errorMessage: undefined,
                httpStatus: undefined,
                backendCode: undefined,
                validationFields: undefined,
                notice: undefined,
              }
            : turn,
        ),
      };
    case "apply":
      return {
        ...state,
        turns: state.turns.map((turn) =>
          turn.id === action.turnId && turn.status === "result"
            ? {
                ...turn,
                status: "applied",
                editedText: action.editedText,
                undoFingerprint: action.undoFingerprint,
                originalText: turn.target.sourceText,
                notice: undefined,
              }
            : turn,
        ),
      };
    case "mark-stale":
      return {
        ...state,
        turns: state.turns.map((turn) =>
          turn.id === action.turnId
            ? { ...turn, status: "stale", notice: action.notice }
            : turn,
        ),
      };
    case "undo":
      return {
        ...state,
        turns: state.turns.map((turn) =>
          turn.id === action.turnId && turn.status === "applied"
            ? {
                ...turn,
                status: "result",
                undoFingerprint: undefined,
                notice: action.notice,
              }
            : turn,
        ),
      };
    case "dismiss":
      return {
        ...state,
        turns: state.turns.map((turn) =>
          turn.id === action.turnId && turn.status === "result"
            ? { ...turn, status: "dismissed", notice: action.notice }
            : turn,
        ),
      };
    case "notice":
      return {
        ...state,
        turns: state.turns.map((turn) =>
          turn.id === action.turnId ? { ...turn, notice: action.notice } : turn,
        ),
      };
    case "reset":
      return initialCvAiConversationState;
  }
}
