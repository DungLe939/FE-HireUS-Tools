"use client";

import {
  useEffect,
  useReducer,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import {
  createCvAiGeneralAdviceRequest,
  getCvAiTargetSnapshot,
  normalizeCvAiGeneralAdviceResponse,
  resolveCvAiPromptTargets,
  type CvAiInlineSuggestion,
} from "@/features/cv-builder/lib/cv-ai-assistant";
import {
  CvAiAssistantHttpError,
  CvAiConnectionError,
  CvAiInvalidResponseError,
  CvAiRequestTimeoutError,
} from "@/features/cv-builder/lib/cv-ai-assistant-adapter";
import {
  CvAiAssistantController,
  type CvAiAssistantState,
} from "@/features/cv-builder/lib/cv-ai-assistant-controller";
import { createCvAiAssistantHttpAdapter } from "@/features/cv-builder/lib/cv-ai-assistant-http-adapter";
import { useAuth } from "@/lib/auth/auth-provider";
import {
  cvAiConversationReducer,
  initialCvAiConversationState,
  shouldSubmitCvAiPrompt,
  type CvAiConversationTurn,
} from "@/features/cv-builder/lib/cv-ai-assistant-conversation";
import type { CvDocument } from "@/features/cv-builder/types/cv-document";
import { cvBuilderMessages } from "@/features/cv-builder/i18n/vi";
import styles from "@/features/cv-builder/styles/cv-builder.module.css";

interface CvAiAssistantPanelProps {
  document: CvDocument;
  getDocument: () => CvDocument;
  scopeKey: string;
  inlineSuggestions: CvAiInlineSuggestion[];
  onSuggestionReady: (suggestion: CvAiInlineSuggestion) => void;
  onViewSuggestion: (suggestionId: string) => void;
}

/** Giữ trạng thái tư vấn tổng thể, hỏi rõ phạm vi hoặc lỗi HTTP ngay trong hội thoại. */
interface CvAiScopeClarification {
  prompt: string;
  message: string;
  status: "clarification" | "loading" | "result" | "error";
  httpStatus?: number;
  backendCode?: string;
  validationFields?: string[];
}

// Giữ prompt nguyên văn trong bubble riêng, kể cả xuống dòng và nội dung dài.
export function CvAiUserMessage({ prompt }: { prompt: string }) {
  const messages = cvBuilderMessages.aiAssistant;
  return (
    <div className={styles.aiAssistantUserMessage} aria-label={messages.you}>
      <span className={styles.aiAssistantMessageLabel}>{messages.you}</span>
      <p>{prompt}</p>
    </div>
  );
}

// Metadata chỉ dùng nhãn mục đã phân giải, không in ID hoặc target kỹ thuật.
export function CvAiAssistantHeading({ sectionLabel }: { sectionLabel?: string }) {
  const messages = cvBuilderMessages.aiAssistant;
  return (
    <div className={styles.aiAssistantResponseHeading}>
      <span className={styles.aiAssistantAvatar} aria-hidden="true">S</span>
      <span className={styles.aiAssistantMessageLabel}>{messages.title}</span>
      {sectionLabel ? (
        <span className={styles.aiAssistantTargetLabel}>
          {messages.targetLabel}: {sectionLabel}
        </span>
      ) : null}
    </div>
  );
}

/** Chuyển trạng thái lỗi đã phân loại thành câu ngắn, không đưa raw body của Backend lên UI. */
function getFriendlyErrorMessage(
  state: CvAiAssistantState,
  messages: typeof cvBuilderMessages.aiAssistant,
): string {
  if (state.status === "unavailable") {
    return messages.errors.connection;
  }
  if (state.status === "empty-result") {
    return messages.emptyResult;
  }
  if (state.status === "missing-content") {
    return messages.missingContent;
  }
  if (state.status === "error") {
    return messages.errors[state.reason];
  }
  return messages.errors["request-failed"];
}

/** Giới hạn textarea theo max-height từ CSS để composer tự cao mà không tràn panel. */
function resizePromptTextarea(textarea: HTMLTextAreaElement): void {
  textarea.style.height = "auto";
  const maxHeight = Number.parseFloat(window.getComputedStyle(textarea).maxHeight);
  const nextHeight = Number.isFinite(maxHeight)
    ? Math.min(textarea.scrollHeight, maxHeight)
    : textarea.scrollHeight;
  textarea.style.height = nextHeight + "px";
  textarea.style.overflowY = textarea.scrollHeight > nextHeight ? "auto" : "hidden";
}

/** Composer chỉ nhận prompt; lời khuyên chung và field request đi theo hai contract riêng. */
export function CvAiAssistantPanel({
  document,
  getDocument,
  scopeKey,
  inlineSuggestions,
  onSuggestionReady,
  onViewSuggestion,
}: CvAiAssistantPanelProps) {
  const {
    accountEpoch,
    user,
    getSessionContext,
    getAccessToken,
    notifySessionExpired,
  } = useAuth();
  const messages = cvBuilderMessages.aiAssistant;
  const [conversation, dispatch] = useReducer(
    cvAiConversationReducer,
    initialCvAiConversationState,
  );
  const [prompt, setPrompt] = useState("");
  const [promptFeedback, setPromptFeedback] = useState("");
  const [scopeClarification, setScopeClarification] =
    useState<CvAiScopeClarification | null>(null);
  const nextTurnIdRef = useRef(1);
  const nextPromptGroupIdRef = useRef(1);
  const activeRequestTurnIdsRef = useRef(new Set<number>());
  const generalAdviceAbortRef = useRef<AbortController | null>(null);
  const controllersRef = useRef(new Map<number, CvAiAssistantController>());
  const previousScopeRef = useRef(scopeKey);
  const reportedSuggestionIdsRef = useRef(new Set<string>());
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const conversationRef = useRef<HTMLDivElement | null>(null);
  const shouldFollowConversationRef = useRef(true);
  const isLoading =
    conversation.turns.some((turn) => turn.status === "loading") ||
    scopeClarification?.status === "loading";
  const lastTurn = conversation.turns[conversation.turns.length - 1];
  const hasConversation = conversation.turns.length > 0 || scopeClarification !== null;

  // CV mới hoặc nguồn khởi tạo khác không dùng lịch sử của CV trước.
  useEffect(() => {
    if (previousScopeRef.current === scopeKey) {
      return;
    }
    previousScopeRef.current = scopeKey;
    generalAdviceAbortRef.current?.abort();
    generalAdviceAbortRef.current = null;
    controllersRef.current.forEach((controller) => controller.cancel());
    controllersRef.current.clear();
    activeRequestTurnIdsRef.current.clear();
    dispatch({ type: "reset" });
    setPrompt("");
    setPromptFeedback("");
    setScopeClarification(null);
    reportedSuggestionIdsRef.current.clear();
  }, [scopeKey]);

  // Theo dõi riêng từng request đang chạy để chỉ request có nguồn đổi mới bị đánh dấu stale.
  useEffect(() => {
    activeRequestTurnIdsRef.current.forEach((turnId) => {
      const turn = conversation.turns.find((item) => item.id === turnId);
      const controller = controllersRef.current.get(turnId);
      if (turn?.status === "loading") {
        controller?.notifyDocumentChanged();
      }
    });
  }, [conversation.turns, document]);

  // Chuyển từng replacement đã được validate thành pending review độc lập; bỏ qua nếu scope đã đổi.
  useEffect(() => {
    if (previousScopeRef.current !== scopeKey) {
      return;
    }
    conversation.turns.forEach((turn) => {
      if (turn.status !== "result" || !turn.response?.suggestions.length) {
        return;
      }

      turn.response.suggestions.forEach((suggestion) => {
        const suggestionId = `${scopeKey}:${turn.id}:${suggestion.id}`;
        if (reportedSuggestionIdsRef.current.has(suggestionId)) {
          return;
        }

        reportedSuggestionIdsRef.current.add(suggestionId);
        onSuggestionReady({
          id: suggestionId,
          scopeKey,
          mode: turn.mode,
          target: turn.target,
          replacementText: suggestion.replacementText,
          editedText: suggestion.replacementText,
          status: "pending",
        });
      });
    });
  }, [conversation.turns, onSuggestionReady, scopeKey]);

  // Chỉ theo tin mới khi người dùng còn ở gần cuối; giữ vị trí nếu đang đọc tin cũ.
  useEffect(() => {
    const conversationElement = conversationRef.current;
    if (conversation.expanded && conversationElement && shouldFollowConversationRef.current) {
      conversationElement.scrollTop = conversationElement.scrollHeight;
    }
  }, [conversation.expanded, conversation.turns, lastTurn?.id, lastTurn?.status, scopeClarification]);

  // Ghi nhận việc người dùng tự cuộn lên để phản hồi mới không kéo mất vị trí đọc.
  function handleConversationScroll(): void {
    const element = conversationRef.current;
    if (element) {
      shouldFollowConversationRef.current =
        element.scrollHeight - element.scrollTop - element.clientHeight <= 48;
    }
  }

  // Dừng request chỉ khi panel rời cây React; collapse vẫn giữ nguyên request và lịch sử.
  useEffect(() => {
    const controllers = controllersRef.current;
    const activeRequestTurnIds = activeRequestTurnIdsRef.current;
    return () => {
      generalAdviceAbortRef.current?.abort();
      controllers.forEach((controller) => controller.cancel());
      controllers.clear();
      activeRequestTurnIds.clear();
    };
  }, []);

  // Tạo HTTP adapter SeekerBot luôn đính kèm Bearer token và ranh giới epoch/tài khoản hiện tại.
  function createAssistantAdapter() {
    const liveContext = getSessionContext();
    return createCvAiAssistantHttpAdapter({
      getAccessToken,
      onUnauthorized: notifySessionExpired,
      getSessionContext,
      expectedAccountEpoch: liveContext.accountEpoch || accountEpoch,
      expectedUserId: liveContext.userId ?? user?.id ?? null,
    });
  }

  // Mỗi API call có controller riêng để fan-out chỉ tới các field được prompt nêu rõ và chặn phản hồi trễ khi đổi scope.
  function createControllerForTurn(turnId: number): CvAiAssistantController {
    const requestScopeKey = scopeKey;
    const controller = new CvAiAssistantController(
      createAssistantAdapter(),
      getDocument,
      (state) => {
        if (previousScopeRef.current !== requestScopeKey) {
          return;
        }
        if (state.status === "idle") {
          return;
        }
        if (state.status === "loading") {
          activeRequestTurnIdsRef.current.add(turnId);
        } else {
          activeRequestTurnIdsRef.current.delete(turnId);
          if (state.status === "result" || state.status === "stale" || state.status === "missing-content") {
            controllersRef.current.delete(turnId);
          }
        }

        dispatch({
          type: "sync",
          turnId,
          state,
          errorMessage: getFriendlyErrorMessage(state, messages),
          staleMessage:
            state.status === "stale" && state.reason === "target-deleted"
              ? messages.targetDeleted
              : messages.sourceChanged,
        });
      },
    );
    controllersRef.current.set(turnId, controller);
    return controller;
  }

  // Gửi tư vấn chung qua endpoint không target; prompt mơ hồ vẫn được hỏi lại và không gọi API.
  async function requestGeneralAdvice(promptText: string): Promise<void> {
    const requestScopeKey = scopeKey;
    const request = createCvAiGeneralAdviceRequest(getDocument(), promptText);
    if (!request) {
      setScopeClarification({
        prompt: promptText,
        message: messages.missingContent,
        status: "clarification",
      });
      dispatch({ type: "expand" });
      return;
    }

    generalAdviceAbortRef.current?.abort();
    const abortController = new AbortController();
    generalAdviceAbortRef.current = abortController;
    setScopeClarification({
      prompt: promptText,
      message: messages.waitingForResponse,
      status: "loading",
    });
    dispatch({ type: "expand" });
    setPrompt("");
    setPromptFeedback("");

    try {
      const rawResponse = await createAssistantAdapter().suggest(
        request,
        abortController.signal,
      );
      if (abortController.signal.aborted || previousScopeRef.current !== requestScopeKey) {
        return;
      }

      const currentRequest = createCvAiGeneralAdviceRequest(getDocument(), promptText);
      if (!currentRequest || currentRequest.context.cvOverview !== request.context.cvOverview) {
        setScopeClarification({
          prompt: promptText,
          message: messages.sourceChanged,
          status: "error",
        });
        return;
      }

      const response = normalizeCvAiGeneralAdviceResponse(rawResponse);
      if (!response) {
        setScopeClarification({
          prompt: promptText,
          message: "Phản hồi SeekerBot không đúng định dạng. CV chưa thay đổi.",
          status: "error",
        });
        return;
      }
      setScopeClarification({
        prompt: promptText,
        message: response.message,
        status: "result",
      });
    } catch (error) {
      if (abortController.signal.aborted || previousScopeRef.current !== requestScopeKey) {
        return;
      }

      if (error instanceof CvAiAssistantHttpError) {
        setScopeClarification({
          prompt: promptText,
          message: error.message,
          status: "error",
          httpStatus: error.status,
          backendCode: error.code,
          validationFields: error.validationFields,
        });
      } else if (
        error instanceof CvAiConnectionError ||
        error instanceof CvAiRequestTimeoutError ||
        error instanceof CvAiInvalidResponseError
      ) {
        setScopeClarification({
          prompt: promptText,
          message: error.message,
          status: "error",
        });
      } else {
        setScopeClarification({
          prompt: promptText,
          message: messages.errors["request-failed"],
          status: "error",
        });
      }
    } finally {
      if (generalAdviceAbortRef.current === abortController) {
        generalAdviceAbortRef.current = null;
      }
    }
  }

  // Prompt tổng thể không cần field; prompt chưa rõ vẫn được yêu cầu bổ sung phạm vi.
  function handlePromptSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (activeRequestTurnIdsRef.current.size > 0 || generalAdviceAbortRef.current) {
      return;
    }

    const promptText = prompt.trim();
    if (!promptText) {
      setPromptFeedback(messages.promptRequired);
      return;
    }

    const resolution = resolveCvAiPromptTargets(getDocument(), promptText);
    shouldFollowConversationRef.current = true;
    if (resolution.status === "general") {
      void requestGeneralAdvice(promptText);
      return;
    }
    if (resolution.status !== "ready") {
      const message =
        resolution.status === "missing-content"
          ? messages.missingContent
          : resolution.status === "star-target-required"
            ? messages.starTargetRequired
            : resolution.status === "too-many-targets"
              ? messages.tooManyTargets(resolution.limit)
              : messages.unclearScope;
      setScopeClarification({ prompt: promptText, message, status: "clarification" });
      setPromptFeedback("");
      dispatch({ type: "expand" });
      return;
    }

    const promptGroupId = nextPromptGroupIdRef.current;
    nextPromptGroupIdRef.current += 1;
    const turns: CvAiConversationTurn[] = resolution.targets.map((target) => ({
      id: nextTurnIdRef.current++,
      prompt: promptText,
      promptGroupId,
      mode: resolution.mode,
      target,
      status: "loading",
    }));
    turns.forEach((turn) => dispatch({ type: "submit", turn }));
    const requests = turns.map((turn) => {
      const controller = createControllerForTurn(turn.id);
      activeRequestTurnIdsRef.current.add(turn.id);
      return { turn, controller };
    });
    setPrompt("");
    setPromptFeedback("");
    setScopeClarification(null);
    requests.forEach(({ turn, controller }) => {
      void controller.request(turn.mode, turn.target.ref, promptText);
    });
  }

  // Enter gửi prompt; Shift+Enter và thao tác nhập bằng IME vẫn giữ được dòng mới.
  function handlePromptKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
    if (
      !shouldSubmitCvAiPrompt(
        event.key,
        event.shiftKey,
        event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229,
      )
    ) {
      return;
    }
    event.preventDefault();
    if (activeRequestTurnIdsRef.current.size === 0 && !generalAdviceAbortRef.current) {
      event.currentTarget.form?.requestSubmit();
    }
  }

  // Cập nhật chiều cao cùng feedback khi người dùng nhập prompt nhiều dòng.
  function handlePromptChange(event: ChangeEvent<HTMLTextAreaElement>): void {
    setPrompt(event.currentTarget.value);
    setPromptFeedback("");
    resizePromptTextarea(event.currentTarget);
  }

  // Thử lại cùng turn sau khi lỗi và chỉ khi mục nguồn chưa thay đổi so với request ban đầu.
  function handleRetry(turn: CvAiConversationTurn): void {
    if (activeRequestTurnIdsRef.current.size > 0) {
      return;
    }
    const currentTarget = getCvAiTargetSnapshot(
      getDocument(),
      turn.mode,
      turn.target.ref,
    );
    if (!currentTarget || currentTarget.fingerprint !== turn.target.fingerprint) {
      dispatch({
        type: "mark-stale",
        turnId: turn.id,
        notice: currentTarget ? messages.sourceChanged : messages.targetDeleted,
      });
      return;
    }

    const controller = controllersRef.current.get(turn.id) ?? createControllerForTurn(turn.id);
    activeRequestTurnIdsRef.current.add(turn.id);
    dispatch({ type: "retry", turnId: turn.id });
    void controller.request(turn.mode, turn.target.ref, turn.prompt);
  }

  // Thu gọn chỉ ẩn phần hội thoại; prompt, request và phản hồi vẫn ở trong state hiện tại.
  function toggleExpanded(): void {
    dispatch({ type: conversation.expanded ? "collapse" : "expand" });
  }

  // Điều chỉnh phần nhập prompt trước khi gửi từ bàn phím hoặc nút icon.
  useEffect(() => {
    if (textareaRef.current) {
      resizePromptTextarea(textareaRef.current);
    }
  }, [prompt]);

  const assistantClassName = [
    styles.aiAssistant,
    conversation.expanded ? styles.aiAssistantExpanded : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <section
      className={assistantClassName}
      aria-label={messages.title}
    >
      {hasConversation ? (
        <div className={styles.aiAssistantHeading}>
          <button
            type="button"
            className={styles.aiAssistantToggle}
            aria-expanded={conversation.expanded}
            aria-controls="ai-assistant-conversation"
            aria-label={
              conversation.expanded ? messages.collapse : messages.expand
            }
            onClick={toggleExpanded}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              {conversation.expanded ? (
                <path d="m6 9 6 6 6-6" />
              ) : (
                <path d="m9 6 6 6-6 6" />
              )}
            </svg>
            <span className={styles.aiAssistantTitle}>{messages.title}</span>
          </button>
          <span className={styles.aiAssistantRole}>
            {conversation.hasUnseenResponse ? messages.unseenReply : messages.role}
          </span>
        </div>
      ) : null}

      <div
        id="ai-assistant-conversation"
        ref={conversationRef}
        className={styles.aiAssistantConversation}
        hidden={!conversation.expanded}
        aria-label={messages.conversationLabel}
        onScroll={handleConversationScroll}
      >
        {/* Mỗi turn hiển thị đúng prompt người dùng và trạng thái do request lifecycle cung cấp. */}
        {conversation.turns.map((turn, index) => {
          const previousTurn = conversation.turns[index - 1];
          const showUserMessage =
            !previousTurn ||
            turn.promptGroupId === undefined ||
            previousTurn.promptGroupId !== turn.promptGroupId;
          const responseSuggestion = turn.response?.suggestions[0];
          const suggestionId = responseSuggestion
            ? `${scopeKey}:${turn.id}:${responseSuggestion.id}`
            : "";
          const inlineSuggestion = inlineSuggestions.find(
            (suggestion) => suggestionId !== "" && suggestion.id === suggestionId,
          );
          const targetStillExists = Boolean(
            getCvAiTargetSnapshot(document, turn.mode, turn.target.ref),
          );

          return (
          <article className={styles.aiAssistantTurn} key={turn.id}>
            {showUserMessage ? (
              <CvAiUserMessage prompt={turn.prompt} />
            ) : null}

            <div className={styles.aiAssistantResponse}>
              <CvAiAssistantHeading sectionLabel={targetStillExists ? turn.target.label : undefined} />

              {turn.status === "loading" ? (
                <div
                  className={styles.aiAssistantThinking}
                  role="status"
                  aria-live="polite"
                  aria-busy="true"
                >
                  <span className={styles.aiAssistantThinkingIndicator} aria-hidden="true" />
                  <p>{messages.waitingForResponse}</p>
                </div>
              ) : null}

              {turn.status === "error" ? (
                <div className={styles.aiAssistantError} role="alert">
                  <p>{turn.errorMessage ?? messages.errors["request-failed"]}</p>
                  {/* Chỉ hiện status/code và field đã lọc, không render raw response Backend. */}
                  {process.env.NODE_ENV === "development" && turn.httpStatus !== undefined && turn.backendCode ? (
                    <p>{messages.httpErrorDetails(turn.httpStatus, turn.backendCode)}</p>
                  ) : null}
                  {process.env.NODE_ENV === "development" && turn.validationFields?.length ? (
                    <p>{messages.validationFields(turn.validationFields)}</p>
                  ) : null}
                  <button
                    type="button"
                    className={styles.aiAssistantSecondaryButton}
                    disabled={isLoading}
                    onClick={() => handleRetry(turn)}
                  >
                    {messages.retry}
                  </button>
                </div>
              ) : null}

              {turn.status === "empty-result" ? (
                <div className={styles.aiAssistantNotice} role="status">
                  <p>{turn.errorMessage ?? messages.emptyResult}</p>
                  <button
                    type="button"
                    className={styles.aiAssistantSecondaryButton}
                    disabled={isLoading}
                    onClick={() => handleRetry(turn)}
                  >
                    {messages.retry}
                  </button>
                </div>
              ) : null}

              {turn.status === "stale" ? (
                <p className={styles.aiAssistantWarning} role="alert">
                  {turn.notice ?? messages.sourceChanged}
                </p>
              ) : null}

              {turn.response ? (
                <div className={styles.aiAssistantResult}>
                  <div className={styles.aiAssistantTextBlock}>
                    <p>{turn.response.message}</p>
                  </div>
                  {turn.response.suggestions.length > 0 ? (
                    <div className={styles.aiAssistantNotice} role="status">
                      <p>
                        {!targetStillExists
                          ? messages.targetDeleted
                          : inlineSuggestion?.notice ??
                            (inlineSuggestion?.status === "applied"
                              ? messages.applied
                              : inlineSuggestion?.status === "dismissed"
                                ? messages.dismissed
                                : inlineSuggestion?.status === "undone"
                                  ? messages.undone
                                  : inlineSuggestion?.status === "stale"
                                    ? messages.sourceChanged
                                    : messages.suggestionCreated(turn.target.label))}
                      </p>
                      {inlineSuggestion && targetStillExists ? (
                        <button
                          type="button"
                          className={styles.aiAssistantSecondaryButton}
                          onClick={() => onViewSuggestion(suggestionId)}
                        >
                          {messages.viewSuggestion}
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          </article>
          );
        })}
        {scopeClarification ? (
          <article className={styles.aiAssistantTurn}>
            <CvAiUserMessage prompt={scopeClarification.prompt} />
            <div className={styles.aiAssistantResponse}>
              <CvAiAssistantHeading />
              <div
                className={
                  scopeClarification.status === "loading"
                    ? styles.aiAssistantThinking
                    : scopeClarification.status === "error"
                      ? styles.aiAssistantError
                      : styles.aiAssistantNotice
                }
                role={scopeClarification.status === "error" ? "alert" : "status"}
              >
                {scopeClarification.status === "loading" ? (
                  <span className={styles.aiAssistantThinkingIndicator} aria-hidden="true" />
                ) : null}
                <p>{scopeClarification.message}</p>
                {process.env.NODE_ENV === "development" && scopeClarification.httpStatus !== undefined && scopeClarification.backendCode ? (
                  <p>{messages.httpErrorDetails(scopeClarification.httpStatus, scopeClarification.backendCode)}</p>
                ) : null}
                {process.env.NODE_ENV === "development" && scopeClarification.validationFields?.length ? (
                  <p>{messages.validationFields(scopeClarification.validationFields)}</p>
                ) : null}
              </div>
            </div>
          </article>
        ) : null}
      </div>

      {/* Composer chỉ nhận prompt; target được phân giải từ nội dung nêu rõ, không từ dropdown. */}
      <form className={styles.aiAssistantComposer} onSubmit={handlePromptSubmit}>
        {/* Một textarea duy nhất luôn nằm dưới hội thoại để người dùng gửi prompt tiếp theo. */}
        <label className={styles.srOnly} htmlFor="ai-assistant-prompt">
          {messages.promptLabel}
        </label>
        <textarea
          ref={textareaRef}
          id="ai-assistant-prompt"
          className={styles.aiAssistantPrompt}
          value={prompt}
          maxLength={1500}
          rows={1}
          placeholder={messages.promptPlaceholder}
          onChange={handlePromptChange}
          onKeyDown={handlePromptKeyDown}
          aria-describedby={promptFeedback ? "ai-assistant-prompt-feedback" : undefined}
        />
        <button
          type="submit"
          className={styles.aiAssistantSend}
          disabled={!prompt.trim() || isLoading}
          aria-label={messages.sendPrompt}
          title={messages.sendPrompt}
        >
          {isLoading ? (
            <span className={styles.aiAssistantThinkingIndicator} aria-hidden="true" />
          ) : (
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 19V5m-7 7 7-7 7 7" />
            </svg>
          )}
        </button>
      </form>
      {promptFeedback ? (
        <p
          className={styles.aiAssistantPromptFeedback}
          id="ai-assistant-prompt-feedback"
          role="status"
          aria-live="polite"
        >
          {promptFeedback}
        </p>
      ) : null}
    </section>
  );
}
