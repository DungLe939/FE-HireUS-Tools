"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Subtitles } from "lucide-react";
import {
  finishVmiSession,
  getBridgeAudioUrl,
  getQuestionAudioUrl,
  getVmiSession,
  retryVmiNextQuestion,
  submitVmiAnswer,
  transcribeVmiAudio,
  VmiApiError,
} from "@/lib/vmi/api-client";
import {
  loadPreferredMicDeviceId,
  requestMicrophoneStream,
  savePreferredMicDeviceId,
} from "@/lib/vmi/audio-prefs";
import {
  getInitialPreloadBridgeIds,
  isBridgeLanguage,
  pickEarlyFinishBridgeId,
  pickNextBridgeId,
  pickWelcomeBridgeId,
  resolveBridgeGroup,
} from "@/lib/vmi/bridges";
import {
  formatSeconds,
  LANGUAGE_LABELS,
  LEVEL_LABELS,
  POSITION_LABELS,
  STAGE_LABELS,
} from "@/lib/vmi/copy";
import type { VmiLanguage, VmiSessionDetail, VmiStage, VmiTranscriptTurn } from "@/lib/vmi/types";
import {
  AlertTriangleIcon,
  ArrowLeftIcon,
  ClockIcon,
  MicIcon,
  RefreshIcon,
  VolumeIcon,
} from "@/components/vmi/VmiIcons";
import styles from "../../vmi.module.css";
import roomStyles from "./room.module.css";

interface InterviewRoomClientProps {
  sessionId: string;
}

// Trạng thái đồng bộ giọng đọc TTS và hiển thị văn bản cho đúng một mã câu hỏi.
interface QuestionTtsState {
  questionId: string;
  status: "playing" | "blocked" | "ready" | "fallback";
  notice: string | null;
}

// Giới hạn thu âm 195 giây theo backend (180 giây trả lời chuẩn + 15 giây dự phòng).
const MAX_RECORD_SECONDS = 195;

// Ngưỡng biên độ tối thiểu (RMS chuẩn hóa) để phát hiện micro bị tắt tiếng hoàn toàn trước khi gửi sang STT (SilverLotus VI / Whisper EN).
const MIN_SPEECH_PEAK_RMS = 0.0015;

// Khoảng nghỉ tự nhiên (ms) giữa lúc kết thúc câu đệm chuyển tiếp và lúc bắt đầu đọc câu hỏi kế tiếp.
const BRIDGE_TO_QUESTION_PAUSE_MS = 220;

// Thời gian chờ tối đa (ms) cho câu đệm (kể cả câu mở đầu/kết thúc ~5-6.5s) trước khi tự giải phóng nếu trình duyệt bỏ sót onended.
const BRIDGE_SAFETY_TIMEOUT_MS = 9500;

// Số thanh sóng âm hiển thị real-time khi ứng viên đang ghi âm.
const WAVE_BAR_COUNT = 12;
const DEFAULT_WAVE_BARS = Array.from({ length: WAVE_BAR_COUNT }, () => 6);

// Hàm tiện ích tạo độ trễ ngắn phục vụ nhịp chuyển tiếp hội thoại tự nhiên.
function waitMs(ms: number): Promise<void> {
  return new Promise(resolve => {
    window.setTimeout(resolve, ms);
  });
}

// Chọn định dạng MIME ghi âm tương thích tốt nhất với MediaRecorder của trình duyệt hiện tại.
function pickRecorderMime(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  for (const mime of ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"]) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return undefined;
}

// Phòng phỏng vấn giọng nói tập trung (VMI-F03): Quả cầu nhiệt HireUS trung tâm, nút đỏ REC thu âm, phát song song câu đệm Giai đoạn 1 và câu nối Giai đoạn 2.
export function InterviewRoomClient({ sessionId }: InterviewRoomClientProps) {
  const router = useRouter();
  const [session, setSession] = useState<VmiSessionDetail | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Tùy chọn bật/tắt phụ đề văn bản câu hỏi trên sân khấu phỏng vấn.
  const [showCaptions, setShowCaptions] = useState<boolean>(true);

  // Trạng thái phát âm thanh câu hỏi (VieNeu TTS) và cache WAV theo questionId để phát lại không bị trễ.
  const [ttsState, setTtsState] = useState<QuestionTtsState | null>(null);
  const [replayingAudio, setReplayingAudio] = useState<boolean>(false);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const audioBlobUrlRef = useRef<string | null>(null);
  const audioBlobCacheRef = useRef<Map<string, Blob>>(new Map());

  // Trạng thái và bộ đệm WAV câu đệm chuyển tiếp (Giai đoạn 1) để phát tức thì < 20ms song song với STT/Gemini/TTS.
  const [isBridgePlaying, setIsBridgePlaying] = useState<boolean>(false);
  const bridgeBlobCacheRef = useRef<Map<string, Blob>>(new Map());
  const usedBridgeIdsRef = useRef<Set<string>>(new Set());
  const bridgeAudioElRef = useRef<HTMLAudioElement | null>(null);
  const bridgeBlobUrlRef = useRef<string | null>(null);
  const bridgeFinishResolveRef = useRef<(() => void) | null>(null);
  const bridgeFinishedPromiseRef = useRef<Promise<void>>(Promise.resolve());
  const bridgeSafetyTimerRef = useRef<number | null>(null);
  const welcomePlayedRef = useRef<boolean>(false);

  // Trạng thái thiết bị micro đang dùng (khởi tạo từ lựa chọn đã kiểm tra ở bước mic-check).
  const [micDevices, setMicDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>(() => loadPreferredMicDeviceId());

  // Trạng thái thu âm, sóng âm real-time, biên độ giọng nói cho quả cầu nhiệt và tiến trình xử lý tự động.
  const [recording, setRecording] = useState<boolean>(false);
  const [recordSeconds, setRecordSeconds] = useState<number>(0);
  const [waveBars, setWaveBars] = useState<number[]>(DEFAULT_WAVE_BARS);
  const [liveRms, setLiveRms] = useState<number>(0);
  const [processingPhase, setProcessingPhase] = useState<"idle" | "transcribing" | "submitting">("idle");
  const [sttError, setSttError] = useState<string | null>(null);

  // Lưu nội bộ câu trả lời đã nhận diện trong trường hợp gửi mạng lỗi tạm thời (tuyệt đối không hiển thị hay cho sửa tay bản nháp).
  const [hasRetryableAnswer, setHasRetryableAnswer] = useState<boolean>(false);
  const pendingAnswerRef = useRef<{ questionId: string; text: string } | null>(null);

  // Đồng hồ mốc thời gian hiện tại (chỉ bắt đầu đếm sau khi câu hỏi thực sự hiện và phát giọng đọc).
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [revealedAtMs, setRevealedAtMs] = useState<number | null>(null);

  // Trạng thái lỗi nộp đáp án, khôi phục khi AI lỗi (FR-VMI-27) và xác nhận kết thúc sớm (FR-VMI-16).
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [pendingNextQuestion, setPendingNextQuestion] = useState<boolean>(false);
  const [retryingNext, setRetryingNext] = useState<boolean>(false);
  const [confirmFinish, setConfirmFinish] = useState<boolean>(false);
  const [finishing, setFinishing] = useState<boolean>(false);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordingPeakRef = useRef<number>(0);
  const recordingStartedAtRef = useRef<number>(0);
  const cancelRecordingRef = useRef<boolean>(false);

  // Tìm lượt câu hỏi đang mở (lượt cuối cùng trong transcript).
  const currentTurn: VmiTranscriptTurn | null = session?.transcript.length
    ? session.transcript[session.transcript.length - 1]
    : null;
  const activeQuestionId = currentTurn?.questionId ?? null;
  const activeStage: VmiStage | null = currentTurn?.stage ?? null;
  const sessionLanguage: VmiLanguage | null = session?.language ?? null;
  const turnIndex = session?.transcript.length ?? 0;
  const targetCount = session?.targetQuestionCount ?? 6;

  // Suy dẫn đồng bộ hiển thị câu hỏi trực tiếp từ ttsState để câu mới không bao giờ hiện chữ trước khi TTS sẵn sàng.
  const isTtsMatched = Boolean(activeQuestionId && ttsState?.questionId === activeQuestionId);
  const isAudioLoading = Boolean(
    activeQuestionId && !pendingNextQuestion && currentTurn?.answerText === undefined && !isTtsMatched,
  );
  const isAudioBlocked = isTtsMatched && ttsState?.status === "blocked";
  const isAudioPlaying = isTtsMatched && ttsState?.status === "playing";
  const isQuestionRevealed = isTtsMatched && ttsState?.status !== "blocked";
  const audioNotice = isTtsMatched ? (ttsState?.notice ?? null) : null;
  const isProcessing = processingPhase !== "idle";

  // Dừng phát âm thanh câu hỏi TTS hiện tại nếu đang chạy.
  const stopPlayback = useCallback(() => {
    if (audioElRef.current) {
      audioElRef.current.pause();
      audioElRef.current.currentTime = 0;
    }
    setTtsState(prev => (prev && prev.status === "playing" ? { ...prev, status: "ready" } : prev));
  }, []);

  // Dừng ngay câu đệm chuyển tiếp đang phát và giải phóng promise chờ để không bao giờ gây kẹt luồng.
  const stopBridgePlayback = useCallback(() => {
    if (bridgeSafetyTimerRef.current !== null) {
      window.clearTimeout(bridgeSafetyTimerRef.current);
      bridgeSafetyTimerRef.current = null;
    }
    if (bridgeAudioElRef.current) {
      bridgeAudioElRef.current.pause();
      bridgeAudioElRef.current.onended = null;
      bridgeAudioElRef.current.onerror = null;
      bridgeAudioElRef.current = null;
    }
    if (bridgeBlobUrlRef.current) {
      URL.revokeObjectURL(bridgeBlobUrlRef.current);
      bridgeBlobUrlRef.current = null;
    }
    setIsBridgePlaying(false);
    if (bridgeFinishResolveRef.current) {
      const resolve = bridgeFinishResolveRef.current;
      bridgeFinishResolveRef.current = null;
      resolve();
    }
  }, []);

  // Tải trước (preload) một tệp WAV câu đệm vào RAM để khi dừng ghi âm có thể phát ngay với độ trễ < 20ms.
  const preloadBridgeAudio = useCallback(async (language: VmiLanguage, bridgeId: string) => {
    const cacheKey = `${language}:${bridgeId}`;
    if (bridgeBlobCacheRef.current.has(cacheKey)) return;
    try {
      const response = await fetch(getBridgeAudioUrl(language, bridgeId), { cache: "force-cache" });
      if (!response.ok) return;
      const blob = await response.blob();
      if (blob.size > 0) {
        bridgeBlobCacheRef.current.set(cacheKey, blob);
      }
    } catch {
      // Bỏ qua lỗi preload câu đệm để không làm ảnh hưởng phiên phỏng vấn khi TTS tạm gián đoạn.
    }
  }, []);

  // Phát một câu đệm chuyển tiếp ngay lập tức song song với quá trình STT + Gemini + TTS câu tiếp theo.
  const playTransitionBridge = useCallback(
    async (language: VmiLanguage, bridgeId: string) => {
      stopBridgePlayback();
      const cacheKey = `${language}:${bridgeId}`;
      let wavBlob = bridgeBlobCacheRef.current.get(cacheKey);
      if (!wavBlob) {
        try {
          const response = await fetch(getBridgeAudioUrl(language, bridgeId), { cache: "force-cache" });
          if (!response.ok) return;
          wavBlob = await response.blob();
          if (wavBlob.size === 0) return;
          bridgeBlobCacheRef.current.set(cacheKey, wavBlob);
        } catch {
          return;
        }
      }

      const bridgeUrl = URL.createObjectURL(wavBlob);
      bridgeBlobUrlRef.current = bridgeUrl;
      const audio = new Audio(bridgeUrl);
      bridgeAudioElRef.current = audio;

      const finishBridge = () => {
        if (bridgeAudioElRef.current === audio) {
          stopBridgePlayback();
        }
      };

      bridgeFinishedPromiseRef.current = new Promise<void>(resolve => {
        bridgeFinishResolveRef.current = resolve;
      });
      bridgeSafetyTimerRef.current = window.setTimeout(finishBridge, BRIDGE_SAFETY_TIMEOUT_MS);

      audio.onended = finishBridge;
      audio.onerror = finishBridge;

      try {
        setIsBridgePlaying(true);
        await audio.play();
      } catch {
        finishBridge();
      }
    },
    [stopBridgePlayback],
  );

  // Giải phóng triệt để MediaStream, AudioContext và vòng lặp vẽ sóng âm sau khi dừng ghi âm hoặc rời trang.
  const cleanupRecorder = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close();
      audioCtxRef.current = null;
    }
    setWaveBars(DEFAULT_WAVE_BARS);
    setLiveRms(0);
  }, []);

  // Áp dụng dữ liệu phiên vừa tải từ backend vào state phòng phỏng vấn.
  const applySessionDetail = useCallback(
    (detail: VmiSessionDetail) => {
      setSession(detail);
      if (detail.status === "SETUP") {
        router.replace(`/vmi/${sessionId}/mic-check`);
        return;
      }
      if (detail.status === "ENDED" || detail.status === "EVALUATED" || detail.status === "REPORT_FAILED") {
        router.replace(`/vmi/${sessionId}/report`);
        return;
      }
      const last = detail.transcript[detail.transcript.length - 1];
      const isPending = Boolean(last && last.answerText !== undefined && detail.transcript.length < detail.targetQuestionCount);
      setPendingNextQuestion(isPending);
      setSubmitError(null);
      setSttError(null);
      setHasRetryableAnswer(false);
      pendingAnswerRef.current = null;
    },
    [router, sessionId],
  );

  // Tải lại phiên sau khi nộp câu trả lời hoặc khôi phục câu hỏi tiếp theo.
  const refreshSession = useCallback(async () => {
    setLoadError(null);
    try {
      const detail = await getVmiSession(sessionId);
      applySessionDetail(detail);
    } catch (error: unknown) {
      setLoadError(error instanceof VmiApiError ? error.message : "Không tải được phòng phỏng vấn.");
    }
  }, [sessionId, applySessionDetail]);

  // Tải dữ liệu phiên ban đầu và danh sách thiết bị micro hiện có khi vào phòng.
  useEffect(() => {
    let active = true;
    const blobCache = audioBlobCacheRef.current;
    const bridgeCache = bridgeBlobCacheRef.current;

    getVmiSession(sessionId)
      .then(detail => {
        if (active) applySessionDetail(detail);
      })
      .catch((error: unknown) => {
        if (active) setLoadError(error instanceof VmiApiError ? error.message : "Không tải được phòng phỏng vấn.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    if (navigator.mediaDevices?.enumerateDevices) {
      navigator.mediaDevices
        .enumerateDevices()
        .then(list => {
          if (active) setMicDevices(list.filter(device => device.kind === "audioinput"));
        })
        .catch(() => {
          // Bỏ qua nếu trình duyệt chưa cấp quyền liệt kê tên thiết bị.
        });
    }

    return () => {
      active = false;
      stopPlayback();
      stopBridgePlayback();
      cleanupRecorder();
      if (audioBlobUrlRef.current) {
        URL.revokeObjectURL(audioBlobUrlRef.current);
      }
      blobCache.clear();
      bridgeCache.clear();
    };
  }, [sessionId, applySessionDetail, stopPlayback, stopBridgePlayback, cleanupRecorder]);

  // Preload trước các câu đệm sắp dùng ở lượt hiện tại để đảm bảo chuyển tiếp tức thì khi ứng viên bấm dừng ghi âm.
  useEffect(() => {
    if (!sessionLanguage || !activeStage || !isBridgeLanguage(sessionLanguage)) return;
    const idsToPreload = new Set(getInitialPreloadBridgeIds(activeStage, turnIndex, targetCount));
    if (turnIndex >= targetCount - 1) {
      idsToPreload.add("closing_1");
      idsToPreload.add("wrapup_1");
    }
    idsToPreload.forEach(bridgeId => {
      void preloadBridgeAudio(sessionLanguage, bridgeId);
    });
  }, [sessionLanguage, activeStage, turnIndex, targetCount, preloadBridgeAudio]);

  // Phát câu chào mở đầu buổi phỏng vấn (SESSION_WELCOME từ DB/Storage) ngay khi vào câu 1 song song với lúc nạp âm thanh câu 1.
  useEffect(() => {
    if (
      welcomePlayedRef.current ||
      !sessionLanguage ||
      !isBridgeLanguage(sessionLanguage) ||
      !activeQuestionId ||
      turnIndex !== 1 ||
      pendingNextQuestion ||
      currentTurn?.answerText !== undefined
    ) {
      return;
    }
    welcomePlayedRef.current = true;
    const welcomeId = pickWelcomeBridgeId(usedBridgeIdsRef.current);
    void playTransitionBridge(sessionLanguage, welcomeId);
  }, [
    sessionLanguage,
    activeQuestionId,
    turnIndex,
    pendingNextQuestion,
    currentTurn?.answerText,
    playTransitionBridge,
  ]);

  // Cập nhật đồng hồ đếm thời lượng cho câu hỏi đang mở (chỉ chạy sau khi câu hỏi đã hiện cùng giọng đọc).
  useEffect(() => {
    if (!isQuestionRevealed || pendingNextQuestion) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [isQuestionRevealed, pendingNextQuestion]);

  const elapsedSeconds =
    isQuestionRevealed && revealedAtMs !== null && !pendingNextQuestion
      ? Math.max(0, Math.floor((nowMs - revealedAtMs) / 1000))
      : 0;

  // Tạo đối tượng Audio từ WAV Blob và gắn sự kiện đồng bộ kết thúc phát.
  const createAudioFromBlob = useCallback((questionId: string, wavBlob: Blob) => {
    if (audioElRef.current) {
      audioElRef.current.pause();
    }
    if (audioBlobUrlRef.current) {
      URL.revokeObjectURL(audioBlobUrlRef.current);
    }
    const nextUrl = URL.createObjectURL(wavBlob);
    audioBlobUrlRef.current = nextUrl;

    const freshAudio = new Audio(nextUrl);
    freshAudio.onended = () => {
      setTtsState(prev => (prev?.questionId === questionId ? { ...prev, status: "ready" } : prev));
    };
    freshAudio.onerror = () => {
      setTtsState(prev => (prev?.questionId === questionId ? { ...prev, status: "ready" } : prev));
    };
    audioElRef.current = freshAudio;
    return freshAudio;
  }, []);

  // Tải xong WAV từ VieNeu TTS (đã ghép sẵn câu nối Giai đoạn 2 nếu có), chờ câu đệm Giai đoạn 1 nói xong rồi mới phát và hiện chữ đồng thời.
  useEffect(() => {
    if (!activeQuestionId || pendingNextQuestion || currentTurn?.answerText !== undefined) return;
    let active = true;

    const loadAndRevealQuestion = async () => {
      try {
        let wavBlob = audioBlobCacheRef.current.get(activeQuestionId);
        if (!wavBlob) {
          const response = await fetch(getQuestionAudioUrl(sessionId, activeQuestionId), { cache: "no-store" });
          if (!active) return;
          if (!response.ok) {
            await bridgeFinishedPromiseRef.current;
            if (!active) return;
            const startedAt = Date.now();
            setRevealedAtMs(startedAt);
            setNowMs(startedAt);
            setTtsState({
              questionId: activeQuestionId,
              status: "fallback",
              notice: "Dịch vụ đọc câu hỏi (TTS) tạm gián đoạn. Bạn có thể đọc câu hỏi và trả lời bằng giọng nói.",
            });
            return;
          }
          wavBlob = await response.blob();
          if (!active) return;
          audioBlobCacheRef.current.set(activeQuestionId, wavBlob);
        }

        // Chờ câu đệm chuyển tiếp kết thúc trọn vẹn + nhịp thở 220ms để tránh 2 giọng nói chồng đè nhau.
        if (bridgeAudioElRef.current) {
          await bridgeFinishedPromiseRef.current;
          if (!active) return;
          await waitMs(BRIDGE_TO_QUESTION_PAUSE_MS);
          if (!active) return;
        }

        const audio = createAudioFromBlob(activeQuestionId, wavBlob);
        try {
          await audio.play();
          if (!active) return;
          // Chỉ hiển thị văn bản câu hỏi đúng khoảnh khắc audio.play() bắt đầu phát tiếng.
          const startedAt = Date.now();
          setRevealedAtMs(startedAt);
          setNowMs(startedAt);
          setTtsState({ questionId: activeQuestionId, status: "playing", notice: null });
        } catch {
          if (!active) return;
          // Trình duyệt chặn autoplay: giữ câu hỏi ở trạng thái chờ bấm để phát âm thanh và hiện chữ cùng lúc.
          setTtsState({
            questionId: activeQuestionId,
            status: "blocked",
            notice: "Trình duyệt chặn tự phát âm thanh. Bấm \"Bắt đầu nghe câu hỏi\" để vừa nghe vừa xem câu hỏi cùng lúc.",
          });
        }
      } catch {
        if (!active) return;
        await bridgeFinishedPromiseRef.current;
        if (!active) return;
        const startedAt = Date.now();
        setRevealedAtMs(startedAt);
        setNowMs(startedAt);
        setTtsState({
          questionId: activeQuestionId,
          status: "fallback",
          notice: "Không tải được âm thanh câu hỏi. Bạn vẫn có thể đọc câu hỏi và trả lời bằng giọng nói.",
        });
      }
    };

    void loadAndRevealQuestion();
    return () => {
      active = false;
    };
  }, [sessionId, activeQuestionId, pendingNextQuestion, currentTurn?.answerText, createAudioFromBlob]);

  // Phát lại câu hỏi từ WAV đã cache (hoặc phát lần đầu khi trình duyệt chặn autoplay) đồng bộ cùng hiển thị câu hỏi.
  const playOrReplayQuestionAudio = useCallback(
    async (questionId: string) => {
      stopBridgePlayback();
      stopPlayback();
      setReplayingAudio(true);
      try {
        let wavBlob = audioBlobCacheRef.current.get(questionId);
        if (!wavBlob) {
          const response = await fetch(getQuestionAudioUrl(sessionId, questionId), { cache: "no-store" });
          if (!response.ok) {
            const now = Date.now();
            setRevealedAtMs(prev => prev ?? now);
            setNowMs(now);
            setTtsState({
              questionId,
              status: "fallback",
              notice: "Dịch vụ đọc câu hỏi (TTS) hiện chưa bật hoặc tạm gián đoạn.",
            });
            return;
          }
          wavBlob = await response.blob();
          audioBlobCacheRef.current.set(questionId, wavBlob);
        }

        const audio = createAudioFromBlob(questionId, wavBlob);
        await audio.play();
        const now = Date.now();
        setRevealedAtMs(prev => prev ?? now);
        setNowMs(now);
        setTtsState({ questionId, status: "playing", notice: null });
      } catch {
        const now = Date.now();
        setRevealedAtMs(prev => prev ?? now);
        setNowMs(now);
        setTtsState({
          questionId,
          status: "fallback",
          notice: "Không thể phát âm thanh lúc này. Bạn có thể đọc câu hỏi và tiếp tục trả lời bằng giọng nói.",
        });
      } finally {
        setReplayingAudio(false);
      }
    },
    [sessionId, stopBridgePlayback, stopPlayback, createAudioFromBlob],
  );

  // Gửi câu trả lời đã nhận diện từ STT (SilverLotus VI / Whisper EN) sang backend để tự động chuyển câu tiếp theo (ẩn hoàn toàn bản nháp).
  const submitTranscribedAnswer = useCallback(
    async (questionId: string, answerText: string) => {
      setProcessingPhase("submitting");
      setSubmitError(null);
      try {
        const result = await submitVmiAnswer(sessionId, questionId, answerText);
        pendingAnswerRef.current = null;
        setHasRetryableAnswer(false);
        if (result.completed || result.status === "ENDED") {
          // Cho câu đệm khép lại buổi phỏng vấn nói trọn câu tối đa 6.5 giây trước khi chuyển sang trang báo cáo.
          await Promise.race([bridgeFinishedPromiseRef.current, waitMs(6500)]);
          stopBridgePlayback();
          router.push(`/vmi/${sessionId}/report`);
          return;
        }
        await refreshSession();
      } catch (error: unknown) {
        stopBridgePlayback();
        if (error instanceof VmiApiError && error.pendingNextQuestion) {
          // Câu trả lời đã lưu an toàn; chuyển sang giao diện khôi phục câu tiếp theo (FR-VMI-27).
          pendingAnswerRef.current = null;
          setHasRetryableAnswer(false);
          setPendingNextQuestion(true);
          setSubmitError(error.message);
        } else {
          // Giữ nội bộ văn bản vừa nhận diện để người dùng có thể bấm thử gửi lại nếu mạng chập chờn.
          pendingAnswerRef.current = { questionId, text: answerText };
          setHasRetryableAnswer(true);
          setSubmitError(error instanceof VmiApiError ? error.message : "Không thể gửi câu trả lời lúc này. Vui lòng thử lại.");
        }
      } finally {
        setProcessingPhase("idle");
      }
    },
    [sessionId, router, refreshSession, stopBridgePlayback],
  );

  // Dừng ghi âm (kích hoạt sự kiện onstop để phát câu đệm chuyển tiếp song song với STT và chuyển sang câu kế tiếp).
  const stopRecording = useCallback(() => {
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    }
  }, []);

  // Đếm thời gian thu âm và tự dừng + gửi khi chạm trần 195 giây.
  useEffect(() => {
    if (!recording) return;
    const timer = window.setInterval(() => {
      setRecordSeconds(prev => {
        if (prev + 1 >= MAX_RECORD_SECONDS) {
          stopRecording();
          return MAX_RECORD_SECONDS;
        }
        return prev + 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [recording, stopRecording]);

  // Bắt đầu thu âm bằng đúng micro đã chọn ở mic-check; dừng ghi âm sẽ phát câu đệm song song với nhận diện giọng nói và chuyển câu.
  const startRecording = async () => {
    if (!activeQuestionId || !activeStage || !sessionLanguage || !isQuestionRevealed || isProcessing) return;
    stopBridgePlayback();
    stopPlayback();
    setSttError(null);
    setSubmitError(null);
    setHasRetryableAnswer(false);
    pendingAnswerRef.current = null;
    cancelRecordingRef.current = false;

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setSttError("Trình duyệt hiện tại không hỗ trợ ghi âm giọng nói. Hãy mở bằng Chrome hoặc Firefox.");
      return;
    }

    // Chụp cố định ngữ cảnh lượt hiện tại cho callback onstop.
    const capturedQuestionId = activeQuestionId;
    const capturedStage = activeStage;
    const capturedTurnIndex = turnIndex;
    const capturedTargetCount = targetCount;
    const capturedLanguage = sessionLanguage;

    try {
      const stream = await requestMicrophoneStream(selectedDeviceId || undefined);
      streamRef.current = stream;
      chunksRef.current = [];
      recordingPeakRef.current = 0;

      // Đồng bộ lại danh sách micro và deviceId thực tế đang hoạt động.
      const activeTrackDeviceId = stream.getAudioTracks()[0]?.getSettings().deviceId || selectedDeviceId;
      if (activeTrackDeviceId) {
        setSelectedDeviceId(activeTrackDeviceId);
        savePreferredMicDeviceId(activeTrackDeviceId);
      }
      if (navigator.mediaDevices.enumerateDevices) {
        const list = await navigator.mediaDevices.enumerateDevices();
        setMicDevices(list.filter(device => device.kind === "audioinput"));
      }

      const mimeType = pickRecorderMime();
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recorderRef.current = recorder;

      // Dựng bộ phân tích tín hiệu để vẽ sóng âm real-time, tạo độ nhún cho quả cầu nhiệt và phát hiện micro bị im lặng.
      const ctx = new AudioContext();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const freqBins = new Uint8Array(analyser.frequencyBinCount);
      const timeSamples = new Uint8Array(analyser.fftSize);

      const drawWave = () => {
        analyser.getByteFrequencyData(freqBins);
        analyser.getByteTimeDomainData(timeSamples);

        let sumSquares = 0;
        for (let i = 0; i < timeSamples.length; i += 1) {
          const normalized = (timeSamples[i] - 128) / 128;
          sumSquares += normalized * normalized;
        }
        const rms = Math.sqrt(sumSquares / timeSamples.length);
        if (rms > recordingPeakRef.current) {
          recordingPeakRef.current = rms;
        }
        setLiveRms(rms);

        const nextBars = Array.from({ length: WAVE_BAR_COUNT }, (_, idx) => {
          const val = freqBins[idx * 2 + 1] ?? 0;
          return Math.max(6, Math.round((val / 255) * 28));
        });
        setWaveBars(nextBars);
        rafRef.current = window.requestAnimationFrame(drawWave);
      };
      rafRef.current = window.requestAnimationFrame(drawWave);

      recorder.ondataavailable = ev => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        setRecording(false);
        setRecordSeconds(0);
        const peakRms = recordingPeakRef.current;
        cleanupRecorder();

        if (cancelRecordingRef.current) {
          cancelRecordingRef.current = false;
          return;
        }

        const actualMime = recorder.mimeType || mimeType || "audio/webm";
        const blob = new Blob(chunksRef.current, { type: actualMime });
        if (blob.size === 0 || peakRms < MIN_SPEECH_PEAK_RMS) {
          setSttError(
            "Không thu được tín hiệu giọng nói từ micro đang chọn. Hãy kiểm tra nút mute hoặc đổi thiết bị micro bên dưới rồi trả lời lại.",
          );
          return;
        }

        // Phát ngay câu đệm chuyển tiếp đã lưu sẵn trên DB/Storage phù hợp với chặng và thời lượng trả lời (ngắn/dài).
        const answerDurationSec = recordingStartedAtRef.current
          ? Math.max(1, Math.round((Date.now() - recordingStartedAtRef.current) / 1000))
          : undefined;
        const bridgeGroup = resolveBridgeGroup(
          capturedStage,
          capturedTurnIndex,
          capturedTargetCount,
          answerDurationSec,
        );
        const nextBridgeId = pickNextBridgeId(bridgeGroup, usedBridgeIdsRef.current);
        void playTransitionBridge(capturedLanguage, nextBridgeId);

        setProcessingPhase("transcribing");
        try {
          const ext = actualMime.includes("ogg") ? "ogg" : actualMime.includes("mp4") ? "m4a" : "webm";
          const res = await transcribeVmiAudio(sessionId, blob, `answer.${ext}`);
          const recognizedText = res.text.trim();
          if (!recognizedText) {
            // Hủy câu đệm ngay lập tức nếu STT không nghe rõ để tránh AI khen nhầm bản thu lỗi.
            stopBridgePlayback();
            setProcessingPhase("idle");
            setSttError("Không nghe rõ câu trả lời của bạn. Vui lòng kiểm tra micro và ghi âm lại.");
            return;
          }
          // Tự động gửi câu trả lời đã nhận diện sang backend để chuyển thẳng sang câu hỏi kế tiếp.
          await submitTranscribedAnswer(capturedQuestionId, recognizedText);
        } catch (error: unknown) {
          stopBridgePlayback();
          setProcessingPhase("idle");
          setSttError(
            error instanceof VmiApiError
              ? error.message
              : "Không thể nhận diện giọng nói lúc này. Vui lòng kiểm tra micro và ghi âm lại.",
          );
        }
      };

      recorder.start();
      recordingStartedAtRef.current = Date.now();
      setRecordSeconds(0);
      setRecording(true);
    } catch {
      cleanupRecorder();
      setSttError("Không mở được microphone. Vui lòng kiểm tra quyền truy cập micro của trình duyệt rồi thử lại.");
    }
  };

  // Thử gửi lại câu trả lời vừa nhận diện khi gặp lỗi kết nối tạm thời mà không bắt ứng viên nói lại.
  const handleRetrySubmit = async () => {
    const saved = pendingAnswerRef.current;
    if (!saved || isProcessing) return;
    await submitTranscribedAnswer(saved.questionId, saved.text);
  };

  // Gọi POST /next-question/retry sau khi dịch vụ AI gặp lỗi hoặc quá thời gian chờ (FR-VMI-27).
  const handleRetryNextQuestion = async () => {
    setRetryingNext(true);
    setSubmitError(null);
    try {
      const res = await retryVmiNextQuestion(sessionId);
      setPendingNextQuestion(false);
      if (res.completed || res.status === "ENDED") {
        router.push(`/vmi/${sessionId}/report`);
        return;
      }
      await refreshSession();
    } catch (error: unknown) {
      setSubmitError(error instanceof VmiApiError ? error.message : "AI vẫn đang gián đoạn, vui lòng thử lại sau giây lát.");
    } finally {
      setRetryingNext(false);
    }
  };

  // Chủ động kết thúc buổi phỏng vấn sớm: phát câu chào kết thúc sớm đã lưu sẵn trên DB/Storage rồi chuyển sang báo cáo (FR-VMI-16).
  const handleFinishEarly = async () => {
    stopPlayback();
    if (recording) {
      cancelRecordingRef.current = true;
      stopRecording();
    }
    setFinishing(true);
    if (sessionLanguage && isBridgeLanguage(sessionLanguage)) {
      const earlyBridgeId = pickEarlyFinishBridgeId(usedBridgeIdsRef.current);
      void playTransitionBridge(sessionLanguage, earlyBridgeId);
    }
    try {
      await finishVmiSession(sessionId);
      await Promise.race([bridgeFinishedPromiseRef.current, waitMs(6000)]);
      stopBridgePlayback();
      router.push(`/vmi/${sessionId}/report`);
    } catch (error: unknown) {
      stopBridgePlayback();
      setSubmitError(error instanceof VmiApiError ? error.message : "Không thể kết thúc phiên lúc này.");
      setFinishing(false);
      setConfirmFinish(false);
    }
  };

  const isOverThreeMinutes = elapsedSeconds > 180;
  const isFinalQuestion = turnIndex >= targetCount;

  // Suy dẫn lớp hoạt ảnh và nhãn trạng thái trực quan cho quả cầu nhiệt HireUS.
  const orbStateClass = recording
    ? roomStyles.orbRecording
    : isAudioPlaying || isBridgePlaying
      ? roomStyles.orbSpeaking
      : isProcessing || isAudioLoading || pendingNextQuestion
        ? roomStyles.orbThinking
        : "";

  const orbScale = recording ? 1 + Math.min(0.14, liveRms * 1.6) : 1;

  const statusLabel = recording
    ? "Đang lắng nghe bạn trả lời..."
    : isBridgePlaying
      ? "Đang phản hồi chuyển tiếp..."
      : isAudioPlaying
        ? "Đang đặt câu hỏi..."
        : processingPhase === "transcribing"
          ? "Đang tiếp nhận câu trả lời..."
          : processingPhase === "submitting"
            ? "Đang chuẩn bị câu hỏi kế tiếp..."
            : isAudioLoading
              ? "Đang chuẩn bị giọng đọc..."
              : isAudioBlocked
                ? "Sẵn sàng phát câu hỏi"
                : pendingNextQuestion
                  ? "AI tạm gián đoạn"
                  : isQuestionRevealed
                    ? "Đến lượt bạn trả lời"
                    : "Đang kết nối phòng phỏng vấn...";

  const statusToneClass = recording
    ? roomStyles.statusRecording
    : isAudioPlaying || isBridgePlaying
      ? roomStyles.statusSpeaking
      : "";

  const canStartRecording = Boolean(
    currentTurn && isQuestionRevealed && !pendingNextQuestion && !isProcessing && !isBridgePlaying && !loading,
  );
  const canReplayAudio = Boolean(
    currentTurn && isQuestionRevealed && !pendingNextQuestion && !replayingAudio && !recording && !isProcessing && !isBridgePlaying,
  );

  return (
    <div className={styles.panelBody}>
      <div className={roomStyles.stageFrame}>
        {/* Thanh đỉnh phòng phỏng vấn: danh tính phỏng vấn viên, chặng hiện tại, đồng hồ, phụ đề và nút kết thúc */}
        <header className={roomStyles.topBar}>
          <div className={roomStyles.topLeft}>
            <div className={roomStyles.topTitleRow}>
              <Link href="/vmi" className={roomStyles.backLink} aria-label="Quay lại danh sách phiên phỏng vấn">
                <ArrowLeftIcon size={16} />
              </Link>
              <h1 className={roomStyles.interviewerHeading}>
                {session
                  ? `HireUS AI · Phỏng vấn viên ${POSITION_LABELS[session.position]}`
                  : "HireUS AI · Đang tải phòng phỏng vấn..."}
              </h1>
            </div>

            {session ? (
              <div className={roomStyles.topMetaRow}>
                <span className={roomStyles.stageTag}>
                  {currentTurn ? STAGE_LABELS[currentTurn.stage] : "Đang chuẩn bị"}
                </span>
                <span className={roomStyles.liveBadge}>
                  <span className={roomStyles.liveDot} aria-hidden="true" />
                  <span>Trực tiếp</span>
                </span>
                <span className={roomStyles.progressBadge}>
                  Câu {turnIndex} / {targetCount}
                </span>
                <span className={roomStyles.stageTag}>{LANGUAGE_LABELS[session.language]}</span>
              </div>
            ) : null}
          </div>

          <div className={roomStyles.topRight}>
            <div
              className={`${roomStyles.timerChip} ${isOverThreeMinutes ? roomStyles.timerChipWarn : ""}`}
              aria-label="Thời gian câu hỏi hiện tại"
            >
              <ClockIcon size={14} />
              <span>{formatSeconds(elapsedSeconds)} / 03:00</span>
            </div>

            <button
              type="button"
              className={`${roomStyles.captionToggle} ${showCaptions ? roomStyles.captionToggleActive : ""}`}
              aria-pressed={showCaptions}
              onClick={() => setShowCaptions(prev => !prev)}
            >
              <Subtitles size={15} aria-hidden="true" />
              <span>Phụ đề</span>
            </button>

            <button
              type="button"
              className={roomStyles.endButton}
              disabled={finishing || isProcessing}
              onClick={() => setConfirmFinish(true)}
            >
              Kết thúc phỏng vấn
            </button>
          </div>
        </header>

        {/* Thanh xác nhận kết thúc sớm gắn gọn dưới thanh đỉnh */}
        {confirmFinish ? (
          <div className={roomStyles.confirmStrip} role="dialog" aria-label="Xác nhận kết thúc buổi phỏng vấn">
            <div className={roomStyles.confirmText}>
              <div className={roomStyles.confirmTitle}>
                <AlertTriangleIcon size={16} />
                <span>Kết thúc buổi phỏng vấn ngay bây giờ?</span>
              </div>
              <p>
                Toàn bộ câu trả lời đã ghi nhận sẽ được giữ nguyên để Qwen3-ASR tổng hợp bản chép cuối và chấm điểm. Phiên chưa có câu trả lời nào sẽ không được chấm điểm.
              </p>
            </div>
            <div className={styles.actionGroup}>
              <button
                type="button"
                className={styles.btnPrimary}
                disabled={finishing}
                onClick={() => void handleFinishEarly()}
              >
                {finishing ? "Đang kết thúc..." : "Xác nhận kết thúc"}
              </button>
              <button type="button" className={styles.btnSecondary} onClick={() => setConfirmFinish(false)}>
                Tiếp tục phỏng vấn
              </button>
            </div>
          </div>
        ) : null}

        {/* Sân khấu trung tâm tối giản: Quả cầu ánh sáng nhiệt HireUS + trạng thái + câu hỏi đồng bộ giọng đọc */}
        <section className={roomStyles.centerStage} aria-label="Sân khấu phỏng vấn giọng nói">
          <div className={`${roomStyles.orbWrap} ${orbStateClass}`} aria-hidden="true">
            <div
              className={roomStyles.orbHalo}
              style={recording ? { transform: `scale(${orbScale})` } : undefined}
            />
            <div className={roomStyles.orbRing} />
            <div
              className={roomStyles.orbSphere}
              style={recording ? { transform: `scale(${orbScale})` } : undefined}
            />
          </div>

          <div className={roomStyles.identityBlock}>
            <p className={roomStyles.interviewerName}>HireUS AI</p>
            <p className={roomStyles.interviewerRole}>
              {session
                ? `${POSITION_LABELS[session.position]} · ${LEVEL_LABELS[session.level]}`
                : "Phỏng vấn viên kỹ thuật AI"}
            </p>
            <p className={`${roomStyles.statusText} ${statusToneClass}`} aria-live="polite">
              {statusLabel}
            </p>
          </div>

          {/* Vùng câu hỏi trung tâm: ẩn chữ hoàn toàn khi TTS chưa sẵn sàng hoặc đang chuyển tiếp */}
          <div className={roomStyles.questionStage}>
            {loading ? (
              <div className={roomStyles.loadingCaption} aria-busy="true">
                <div className={roomStyles.loadingShimmer} />
                <div className={roomStyles.loadingShimmerShort} />
              </div>
            ) : loadError ? (
              <div className={`${roomStyles.inlineAlert} ${roomStyles.inlineAlertDanger}`} role="alert">
                <div className={roomStyles.inlineAlertHead}>
                  <AlertTriangleIcon size={16} />
                  <span>Không mở được phòng phỏng vấn</span>
                </div>
                <p>{loadError}</p>
              </div>
            ) : pendingNextQuestion ? (
              <div className={`${roomStyles.inlineAlert} ${roomStyles.inlineAlertDanger}`} role="alert">
                <div className={roomStyles.inlineAlertHead}>
                  <AlertTriangleIcon size={16} />
                  <span>Câu trả lời vừa rồi đã được lưu — AI tạm thời chưa sinh được câu tiếp theo</span>
                </div>
                <p>{submitError || "Dịch vụ AI bị gián đoạn hoặc phản hồi quá lâu. Toàn bộ lịch sử trả lời của bạn vẫn còn nguyên."}</p>
                <button
                  type="button"
                  className={styles.btnThermal}
                  disabled={retryingNext}
                  onClick={() => void handleRetryNextQuestion()}
                >
                  <RefreshIcon size={16} />
                  <span>{retryingNext ? "Đang tạo lại câu hỏi..." : "Thử tạo lại câu hỏi tiếp theo"}</span>
                </button>
              </div>
            ) : currentTurn ? (
              <>
                <span className={roomStyles.questionPill}>
                  Câu hỏi {turnIndex} · {STAGE_LABELS[currentTurn.stage]}
                </span>

                {isProcessing || isBridgePlaying || isAudioLoading ? (
                  <div className={roomStyles.loadingCaption} aria-live="polite" aria-busy="true">
                    <p className={roomStyles.leadInText}>
                      {isBridgePlaying
                        ? "Phỏng vấn viên đang chuyển tiếp sang câu hỏi tiếp theo..."
                        : isProcessing
                          ? "Đang ghi nhận câu trả lời và chuẩn bị câu hỏi kế tiếp..."
                          : `Đang chuẩn bị giọng đọc cho câu hỏi ${turnIndex}... Văn bản sẽ hiển thị cùng lúc với âm thanh.`}
                    </p>
                    <div className={roomStyles.loadingShimmer} />
                    <div className={roomStyles.loadingShimmerShort} />
                  </div>
                ) : isAudioBlocked ? (
                  <div className={roomStyles.loadingCaption} aria-live="polite">
                    <p className={roomStyles.leadInText}>{audioNotice}</p>
                    <button
                      type="button"
                      className={styles.btnThermal}
                      disabled={replayingAudio}
                      onClick={() => void playOrReplayQuestionAudio(currentTurn.questionId)}
                    >
                      <VolumeIcon size={18} />
                      <span>Bắt đầu nghe câu hỏi</span>
                    </button>
                  </div>
                ) : showCaptions ? (
                  <>
                    {currentTurn.leadInText ? (
                      <p className={roomStyles.leadInText}>{currentTurn.leadInText}</p>
                    ) : null}
                    <p className={roomStyles.questionCopy}>
                      <span className={roomStyles.speakerPrefix}>HireUS AI:</span>
                      {currentTurn.questionText}
                    </p>
                    {audioNotice ? <p className={roomStyles.leadInText}>{audioNotice}</p> : null}
                  </>
                ) : (
                  <p className={roomStyles.leadInText}>
                    Phụ đề câu hỏi đang ẩn. Bấm nút &ldquo;Phụ đề&rdquo; ở góc trên nếu bạn muốn xem lại văn bản.
                  </p>
                )}
              </>
            ) : null}
          </div>

          {/* Sóng âm trực tiếp chỉ hiển thị trong lúc ứng viên đang ghi âm */}
          {recording ? (
            <div className={roomStyles.liveWaveStrip} aria-label="Tín hiệu micro đang thu âm">
              {waveBars.map((height, idx) => (
                <span key={idx} className={roomStyles.liveWaveBar} style={{ height: `${height}px` }} />
              ))}
            </div>
          ) : null}

          {/* Cảnh báo mềm vượt mốc 3 phút */}
          {isOverThreeMinutes && !pendingNextQuestion ? (
            <div className={`${roomStyles.inlineAlert} ${roomStyles.inlineAlertWarning}`}>
              <div className={roomStyles.inlineAlertHead}>
                <ClockIcon size={16} />
                <span>Đã vượt mốc gợi ý 3 phút (180 giây) cho câu hỏi này</span>
              </div>
              <p>Câu trả lời của bạn vẫn được giữ nguyên — hãy chốt ý chính và bấm dừng ghi âm để qua câu tiếp theo.</p>
            </div>
          ) : null}

          {/* Thông báo lỗi micro/STT hoặc lỗi mạng khi gửi đáp án (tuyệt đối không lộ bản nháp) */}
          {sttError ? (
            <div className={`${roomStyles.inlineAlert} ${roomStyles.inlineAlertDanger}`} role="alert">
              <div className={roomStyles.inlineAlertHead}>
                <AlertTriangleIcon size={16} />
                <span>Chưa ghi nhận được câu trả lời</span>
              </div>
              <p>{sttError}</p>
            </div>
          ) : null}

          {submitError && !pendingNextQuestion ? (
            <div className={`${roomStyles.inlineAlert} ${roomStyles.inlineAlertDanger}`} role="alert">
              <div className={roomStyles.inlineAlertHead}>
                <AlertTriangleIcon size={16} />
                <span>Chưa thể chuyển sang câu tiếp theo</span>
              </div>
              <p>{submitError}</p>
              {hasRetryableAnswer ? (
                <button
                  type="button"
                  className={styles.btnThermal}
                  disabled={isProcessing}
                  onClick={() => void handleRetrySubmit()}
                >
                  <RefreshIcon size={16} />
                  <span>Thử gửi lại câu trả lời vừa thu</span>
                </button>
              ) : null}
            </div>
          ) : null}
        </section>

        {/* Thanh điều khiển đáy: Chọn micro bên trái · Nút đỏ REC trung tâm · Nghe lại câu hỏi bên phải */}
        <footer className={roomStyles.controlDock}>
          <div className={roomStyles.dockLeft}>
            {micDevices.length > 0 ? (
              <label className={roomStyles.micSelectWrap} title="Chọn thiết bị micro đang dùng">
                <MicIcon size={15} />
                <select
                  className={roomStyles.micSelect}
                  aria-label="Thiết bị micro đang dùng"
                  value={selectedDeviceId}
                  disabled={recording || isProcessing}
                  onChange={e => {
                    const nextId = e.target.value;
                    setSelectedDeviceId(nextId);
                    savePreferredMicDeviceId(nextId);
                  }}
                >
                  {micDevices.map((device, idx) => (
                    <option key={device.deviceId || idx} value={device.deviceId}>
                      {device.label || `Micro ${idx + 1}`}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
          </div>

          <div className={roomStyles.dockCenter}>
            {recording ? (
              <button
                type="button"
                className={`${roomStyles.recButton} ${roomStyles.recButtonRecording}`}
                onClick={stopRecording}
              >
                <span className={roomStyles.recStopSquare} aria-hidden="true" />
                <span>
                  {isFinalQuestion
                    ? `Dừng & Hoàn thành · ${formatSeconds(recordSeconds)}`
                    : `Dừng ghi âm · ${formatSeconds(recordSeconds)}`}
                </span>
              </button>
            ) : (
              <button
                type="button"
                className={roomStyles.recButton}
                disabled={!canStartRecording}
                onClick={() => void startRecording()}
              >
                {isProcessing ? (
                  <>
                    <ClockIcon size={16} />
                    <span>{processingPhase === "transcribing" ? "Đang xử lý giọng nói..." : "Đang chuyển câu..."}</span>
                  </>
                ) : (
                  <>
                    <span className={roomStyles.recDot} aria-hidden="true" />
                    <span>Bắt đầu trả lời</span>
                  </>
                )}
              </button>
            )}
          </div>

          <div className={roomStyles.dockRight}>
            <button
              type="button"
              className={roomStyles.repeatButton}
              disabled={!canReplayAudio}
              onClick={() => currentTurn && void playOrReplayQuestionAudio(currentTurn.questionId)}
            >
              <VolumeIcon size={16} />
              <span>
                {replayingAudio ? "Đang tải..." : isAudioPlaying ? "Đang đọc câu hỏi..." : "Nghe lại câu hỏi"}
              </span>
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
