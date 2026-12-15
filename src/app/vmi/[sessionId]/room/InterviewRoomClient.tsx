"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  finishVmiSession,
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
  formatSeconds,
  LANGUAGE_LABELS,
  LEVEL_LABELS,
  POSITION_LABELS,
  STAGE_LABELS,
} from "@/lib/vmi/copy";
import type { VmiSessionDetail, VmiTranscriptTurn } from "@/lib/vmi/types";
import {
  AlertTriangleIcon,
  ArrowLeftIcon,
  ClockIcon,
  MicIcon,
  RefreshIcon,
  StopCircleIcon,
  VolumeIcon,
} from "@/components/vmi/VmiIcons";
import styles from "../../vmi.module.css";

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

// Ngưỡng biên độ tối thiểu (RMS chuẩn hóa) để phát hiện micro bị tắt tiếng hoàn toàn trước khi gửi sang Whisper.
const MIN_SPEECH_PEAK_RMS = 0.0015;

// Chọn định dạng MIME ghi âm tương thích tốt nhất với MediaRecorder của trình duyệt hiện tại.
function pickRecorderMime(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  for (const mime of ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"]) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return undefined;
}

// Phòng phỏng vấn giọng nói thuần (VMI-F03): đồng bộ phát TTS với hiển thị câu hỏi, ghi âm dùng đúng micro đã kiểm tra và tự chuyển câu khi ngừng ghi âm.
export function InterviewRoomClient({ sessionId }: InterviewRoomClientProps) {
  const router = useRouter();
  const [session, setSession] = useState<VmiSessionDetail | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Trạng thái phát âm thanh câu hỏi (VieNeu TTS) và cache WAV theo questionId để phát lại không bị trễ.
  const [ttsState, setTtsState] = useState<QuestionTtsState | null>(null);
  const [replayingAudio, setReplayingAudio] = useState<boolean>(false);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const audioBlobUrlRef = useRef<string | null>(null);
  const audioBlobCacheRef = useRef<Map<string, Blob>>(new Map());

  // Trạng thái thiết bị micro đang dùng (khởi tạo từ lựa chọn đã kiểm tra ở bước mic-check).
  const [micDevices, setMicDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>(() => loadPreferredMicDeviceId());

  // Trạng thái thu âm, sóng âm real-time và tiến trình nhận diện + chuyển câu tự động.
  const [recording, setRecording] = useState<boolean>(false);
  const [recordSeconds, setRecordSeconds] = useState<number>(0);
  const [waveBars, setWaveBars] = useState<number[]>([8, 12, 16, 10, 14, 18, 12, 8]);
  const [processingPhase, setProcessingPhase] = useState<"idle" | "transcribing" | "submitting">("idle");
  const [sttError, setSttError] = useState<string | null>(null);

  // Lưu nội bộ câu trả lời đã nhận diện trong trường hợp gửi mạng lỗi tạm thời (không hiển thị/cho chỉnh tay).
  const [hasRetryableAnswer, setHasRetryableAnswer] = useState<boolean>(false);
  const pendingAnswerRef = useRef<{ questionId: string; text: string } | null>(null);

  // Đồng hồ mốc thời gian hiện tại (chỉ tính thời lượng sau khi câu hỏi thực sự hiện và phát giọng đọc).
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [revealedAtMs, setRevealedAtMs] = useState<number | null>(null);

  // Trạng thái lỗi nộp đáp án, khôi phục khi AI lỗi (FR-VMI-27) và kết thúc sớm (FR-VMI-16).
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
  const cancelRecordingRef = useRef<boolean>(false);

  // Tìm lượt câu hỏi đang mở (lượt cuối cùng trong transcript).
  const currentTurn: VmiTranscriptTurn | null = session?.transcript.length
    ? session.transcript[session.transcript.length - 1]
    : null;
  const activeQuestionId = currentTurn?.questionId ?? null;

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

  // Dừng phát audio TTS hiện tại nếu đang chạy.
  const stopPlayback = useCallback(() => {
    if (audioElRef.current) {
      audioElRef.current.pause();
      audioElRef.current.currentTime = 0;
    }
    setTtsState(prev => (prev && prev.status === "playing" ? { ...prev, status: "ready" } : prev));
  }, []);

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
    setWaveBars([8, 12, 16, 10, 14, 18, 12, 8]);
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
      cleanupRecorder();
      if (audioBlobUrlRef.current) {
        URL.revokeObjectURL(audioBlobUrlRef.current);
      }
      blobCache.clear();
    };
  }, [sessionId, applySessionDetail, stopPlayback, cleanupRecorder]);

  // Cập nhật đồng hồ đếm thời lượng cho câu hỏi đang mở (chỉ chạy sau khi câu hỏi đã hiện cùng giọng đọc).
  useEffect(() => {
    if (!isQuestionRevealed || pendingNextQuestion) return;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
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

  // Tải xong WAV từ VieNeu TTS rồi mới bắt đầu phát và hiển thị văn bản câu hỏi cùng một thời điểm.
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
            setRevealedAtMs(Date.now());
            setNowMs(Date.now());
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
          // Trình duyệt chặn autoplay: giữ câu hỏi ở trạng thái chờ bấm để phát âm thanh và hiện chữ cùng lúc (0ms trễ).
          setTtsState({
            questionId: activeQuestionId,
            status: "blocked",
            notice: "Trình duyệt chặn tự phát âm thanh. Bấm \"Bắt đầu nghe câu hỏi\" để vừa nghe vừa xem câu hỏi cùng lúc.",
          });
        }
      } catch {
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
    [sessionId, stopPlayback, createAudioFromBlob],
  );

  // Gửi câu trả lời đã nhận diện từ Whisper sang backend để tự động chuyển câu tiếp theo (không hiển thị bản nháp cho ứng viên sửa tay).
  const submitTranscribedAnswer = useCallback(
    async (questionId: string, answerText: string) => {
      setProcessingPhase("submitting");
      setSubmitError(null);
      try {
        const result = await submitVmiAnswer(sessionId, questionId, answerText);
        pendingAnswerRef.current = null;
        setHasRetryableAnswer(false);
        if (result.completed || result.status === "ENDED") {
          router.push(`/vmi/${sessionId}/report`);
          return;
        }
        await refreshSession();
      } catch (error: unknown) {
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
    [sessionId, router, refreshSession],
  );

  // Dừng ghi âm (kích hoạt sự kiện onstop để tự động nhận diện Whisper và chuyển sang câu hỏi kế tiếp).
  const stopRecording = useCallback(() => {
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    }
  }, []);

  // Đếm thời gian thu âm và tự dừng + gửi khi chạm trần 195 giây.
  useEffect(() => {
    if (!recording) return;
    const timer = setInterval(() => {
      setRecordSeconds(prev => {
        if (prev + 1 >= MAX_RECORD_SECONDS) {
          stopRecording();
          return MAX_RECORD_SECONDS;
        }
        return prev + 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [recording, stopRecording]);

  // Bắt đầu thu âm bằng đúng micro đã chọn ở mic-check; tự nhận diện và chuyển câu ngay sau khi ngừng ghi âm.
  const startRecording = async () => {
    if (!activeQuestionId || !isQuestionRevealed || isProcessing) return;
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

    const capturedQuestionId = activeQuestionId;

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

      // Dựng bộ phân tích tín hiệu để vừa vẽ sóng âm real-time vừa phát hiện micro bị im lặng hoàn toàn.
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

        const nextBars = Array.from({ length: 8 }, (_, idx) => {
          const val = freqBins[idx * 3] ?? 0;
          return Math.max(6, Math.round((val / 255) * 42));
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

        setProcessingPhase("transcribing");
        try {
          const ext = actualMime.includes("ogg") ? "ogg" : actualMime.includes("mp4") ? "m4a" : "webm";
          const res = await transcribeVmiAudio(sessionId, blob, `answer.${ext}`);
          const recognizedText = res.text.trim();
          if (!recognizedText) {
            setProcessingPhase("idle");
            setSttError("Không nghe rõ câu trả lời của bạn. Vui lòng kiểm tra micro và ghi âm lại.");
            return;
          }
          // Tự động gửi câu trả lời đã nhận diện sang backend để chuyển thẳng sang câu hỏi kế tiếp.
          await submitTranscribedAnswer(capturedQuestionId, recognizedText);
        } catch (error: unknown) {
          setProcessingPhase("idle");
          setSttError(
            error instanceof VmiApiError
              ? error.message
              : "Không thể nhận diện giọng nói lúc này. Vui lòng kiểm tra micro và ghi âm lại.",
          );
        }
      };

      recorder.start();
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

  // Chủ động kết thúc buổi phỏng vấn sớm để chuyển sang màn hình đánh giá (FR-VMI-16).
  const handleFinishEarly = async () => {
    stopPlayback();
    if (recording) {
      cancelRecordingRef.current = true;
      stopRecording();
    }
    setFinishing(true);
    try {
      await finishVmiSession(sessionId);
      router.push(`/vmi/${sessionId}/report`);
    } catch (error: unknown) {
      setSubmitError(error instanceof VmiApiError ? error.message : "Không thể kết thúc phiên lúc này.");
      setFinishing(false);
      setConfirmFinish(false);
    }
  };

  const turnIndex = session?.transcript.length ?? 0;
  const targetCount = session?.targetQuestionCount ?? 6;
  const isOverThreeMinutes = elapsedSeconds > 180;
  const isFinalQuestion = turnIndex >= targetCount;

  return (
    <main className={styles.singleColumn}>
      <div className={styles.narrowWrap}>
        {/* Thanh tiêu đề tiến độ phỏng vấn */}
        <div className={styles.headerRow}>
          <div className={styles.headerTitles}>
            <p className={styles.sectionLabel}>
              (02) Phòng phỏng vấn giọng nói · Câu {turnIndex} / {targetCount}
            </p>
            <h1 className={styles.detailTitle}>
              {session
                ? `${POSITION_LABELS[session.position]} · ${LEVEL_LABELS[session.level]}`
                : "Đang tải phòng phỏng vấn..."}
            </h1>
            {session ? (
              <div className={styles.actionGroup}>
                <span className={`${styles.pill} ${styles.pillSoftEmber}`}>
                  {currentTurn ? STAGE_LABELS[currentTurn.stage] : "Đang chuẩn bị"}
                </span>
                <span className={`${styles.pill} ${styles.pillNeutral}`}>
                  {LANGUAGE_LABELS[session.language]}
                </span>
                <span className={`${styles.pill} ${isOverThreeMinutes ? styles.pillWarning : styles.pillNeutral}`}>
                  <ClockIcon size={14} />
                  <span>{formatSeconds(elapsedSeconds)} / 03:00</span>
                </span>
              </div>
            ) : null}
          </div>

          <div className={styles.actionGroup}>
            <Link href="/vmi" className="btn-secondary">
              <ArrowLeftIcon size={16} />
              <span>Danh sách</span>
            </Link>
            <button
              type="button"
              className="btn-secondary"
              disabled={finishing || isProcessing}
              onClick={() => setConfirmFinish(true)}
            >
              Kết thúc phiên
            </button>
          </div>
        </div>

        {confirmFinish ? (
          <div className={styles.bannerWarning} role="dialog" aria-label="Xác nhận kết thúc buổi phỏng vấn">
            <div className={styles.bannerHead}>
              <AlertTriangleIcon size={16} />
              <span>Kết thúc buổi phỏng vấn ngay bây giờ?</span>
            </div>
            <p>
              Toàn bộ câu trả lời đã ghi nhận sẽ được giữ nguyên để tổng hợp báo cáo đánh giá. Phiên chưa có câu trả lời nào sẽ không được chấm điểm.
            </p>
            <div className={styles.actionGroup}>
              <button type="button" className="btn-primary" disabled={finishing} onClick={() => void handleFinishEarly()}>
                {finishing ? "Đang kết thúc..." : "Xác nhận kết thúc"}
              </button>
              <button type="button" className="btn-secondary" onClick={() => setConfirmFinish(false)}>
                Tiếp tục phỏng vấn
              </button>
            </div>
          </div>
        ) : null}

        {loading ? (
          <div className={styles.skeleton} aria-busy="true" />
        ) : loadError ? (
          <div className={styles.bannerDanger} role="alert">
            <div className={styles.bannerHead}>
              <AlertTriangleIcon size={16} />
              <span>Không mở được phòng phỏng vấn</span>
            </div>
            <p>{loadError}</p>
          </div>
        ) : pendingNextQuestion ? (
          /* Trạng thái khôi phục câu hỏi khi AI gặp lỗi hoặc hết thời gian chờ (FR-VMI-27) */
          <section className={styles.cardOutlined} aria-label="Khôi phục câu hỏi tiếp theo">
            <div className={styles.bannerDanger} role="alert">
              <div className={styles.bannerHead}>
                <AlertTriangleIcon size={16} />
                <span>Câu trả lời vừa rồi đã được lưu — AI tạm thời chưa sinh được câu tiếp theo</span>
              </div>
              <p>{submitError || "Dịch vụ AI bị gián đoạn hoặc phản hồi quá lâu. Toàn bộ lịch sử trả lời của bạn vẫn còn nguyên."}</p>
            </div>
            <div className={styles.actionGroup}>
              <button
                type="button"
                className="btn-thermal"
                disabled={retryingNext}
                onClick={() => void handleRetryNextQuestion()}
              >
                <RefreshIcon size={16} />
                <span>{retryingNext ? "Đang tạo lại câu hỏi..." : "Thử tạo lại câu hỏi tiếp theo"}</span>
              </button>
            </div>
          </section>
        ) : currentTurn ? (
          <>
            {/* Khối câu hỏi hiện tại: chỉ hiển thị chữ đồng thời khi âm thanh TTS bắt đầu phát */}
            <section className={styles.cardSurface} aria-label="Câu hỏi hiện tại">
              <div className={styles.headerRow}>
                <span className={styles.sectionLabel}>
                  Câu hỏi {turnIndex} · {STAGE_LABELS[currentTurn.stage]}
                </span>

                {isQuestionRevealed ? (
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={replayingAudio || recording || isProcessing}
                    onClick={() => void playOrReplayQuestionAudio(currentTurn.questionId)}
                  >
                    <VolumeIcon size={18} />
                    <span>
                      {replayingAudio
                        ? "Đang phát lại..."
                        : isAudioPlaying
                          ? "Đang đọc câu hỏi..."
                          : "Nghe lại câu hỏi"}
                    </span>
                  </button>
                ) : null}
              </div>

              {isAudioLoading ? (
                <div aria-live="polite" aria-busy="true">
                  <p className={styles.caption}>
                    Người phỏng vấn đang chuẩn bị giọng đọc cho câu hỏi {turnIndex}... Câu hỏi sẽ hiển thị đồng thời khi âm thanh bắt đầu phát.
                  </p>
                  <div className={styles.skeleton} style={{ height: "64px", marginTop: "12px" }} />
                </div>
              ) : isAudioBlocked ? (
                <div aria-live="polite">
                  <p className={styles.caption}>{audioNotice}</p>
                  <div className={styles.actionGroup} style={{ marginTop: "12px" }}>
                    <button
                      type="button"
                      className="btn-thermal"
                      disabled={replayingAudio}
                      onClick={() => void playOrReplayQuestionAudio(currentTurn.questionId)}
                    >
                      <VolumeIcon size={18} />
                      <span>Bắt đầu nghe câu hỏi</span>
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <p style={{ fontSize: "18px", fontWeight: 500, lineHeight: 1.55 }}>
                    {currentTurn.questionText}
                  </p>
                  {audioNotice ? <p className={styles.caption}>{audioNotice}</p> : null}
                </>
              )}
            </section>

            {isOverThreeMinutes ? (
              <div className={styles.bannerWarning}>
                <div className={styles.bannerHead}>
                  <ClockIcon size={16} />
                  <span>Đã vượt mốc gợi ý 3 phút (180 giây) cho câu hỏi này</span>
                </div>
                <p>
                  Câu trả lời của bạn sẽ không bị hủy — hãy hoàn tất ý chính và bấm dừng ghi âm để chuyển sang câu tiếp theo.
                </p>
              </div>
            ) : null}

            {/* Khối trả lời thuần bằng giọng nói: dừng ghi âm là tự động nhận diện và chuyển sang câu tiếp theo */}
            <section className={styles.cardOutlined} aria-label="Trả lời bằng giọng nói">
              <div className={styles.headerRow}>
                <div>
                  <h2 className={styles.cardTitle}>Trả lời bằng giọng nói</h2>
                  <p className={styles.caption}>
                    {isFinalQuestion
                      ? "Bấm ghi âm để trả lời câu cuối cùng. Khi bạn dừng ghi âm, hệ thống sẽ tự động ghi nhận và chuyển sang phần đánh giá."
                      : "Bấm ghi âm để trả lời trực tiếp. Khi bạn dừng ghi âm, hệ thống sẽ tự động xử lý và chuyển sang câu hỏi kế tiếp."}
                  </p>
                </div>

                {recording ? (
                  <button type="button" className="btn-thermal" onClick={stopRecording}>
                    <StopCircleIcon size={18} />
                    <span>
                      {isFinalQuestion
                        ? `Dừng & Hoàn thành (${formatSeconds(recordSeconds)})`
                        : `Dừng & Sang câu tiếp (${formatSeconds(recordSeconds)})`}
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={!isQuestionRevealed || isProcessing}
                    onClick={() => void startRecording()}
                  >
                    <MicIcon size={18} />
                    <span>
                      {processingPhase === "transcribing"
                        ? "Đang nhận diện giọng nói..."
                        : processingPhase === "submitting"
                          ? isFinalQuestion
                            ? "Đang hoàn tất buổi phỏng vấn..."
                            : "Đang chuyển sang câu hỏi tiếp theo..."
                          : isAudioLoading
                            ? "Đang chờ câu hỏi..."
                            : "Bắt đầu trả lời"}
                    </span>
                  </button>
                )}
              </div>

              {recording ? (
                <div className={styles.bannerInfo} aria-live="polite">
                  <div className={styles.headerRow}>
                    <span className={styles.caption}>
                      Đang ghi âm câu trả lời... (tối đa 03:15 · bấm nút phía trên để dừng và gửi ngay)
                    </span>
                    <div className={styles.waveBars} aria-hidden="true">
                      {waveBars.map((height, idx) => (
                        <span key={idx} className={styles.waveBar} style={{ height: `${height}px` }} />
                      ))}
                    </div>
                  </div>
                </div>
              ) : null}

              {isProcessing ? (
                <div className={styles.bannerInfo} aria-live="polite" aria-busy="true">
                  <div className={styles.bannerHead}>
                    <RefreshIcon size={16} />
                    <span>
                      {processingPhase === "transcribing"
                        ? "Đang xử lý âm thanh câu trả lời..."
                        : isFinalQuestion
                          ? "Đã ghi nhận câu trả lời — đang chuyển sang báo cáo đánh giá..."
                          : "Đã ghi nhận câu trả lời — AI đang chuẩn bị câu hỏi kế tiếp..."}
                    </span>
                  </div>
                </div>
              ) : null}

              {sttError ? (
                <div className={styles.bannerWarning} role="alert">
                  <div className={styles.bannerHead}>
                    <AlertTriangleIcon size={16} />
                    <span>Chưa nhận diện được giọng nói</span>
                  </div>
                  <p>{sttError}</p>
                </div>
              ) : null}

              {submitError ? (
                <div className={styles.bannerDanger} role="alert">
                  <div className={styles.bannerHead}>
                    <AlertTriangleIcon size={16} />
                    <span>Chưa thể chuyển câu hỏi tiếp theo</span>
                  </div>
                  <p>{submitError}</p>
                  {hasRetryableAnswer ? (
                    <div className={styles.actionGroup}>
                      <button
                        type="button"
                        className="btn-thermal"
                        disabled={isProcessing}
                        onClick={() => void handleRetrySubmit()}
                      >
                        <RefreshIcon size={16} />
                        <span>Thử gửi lại câu trả lời vừa thu</span>
                      </button>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {/* Cho phép kiểm tra và đổi nhanh thiết bị micro ngay trong phòng phỏng vấn */}
              {micDevices.length > 0 ? (
                <div className={styles.field}>
                  <label htmlFor="vmi-room-mic-select" className={styles.label}>
                    Micro đang sử dụng
                  </label>
                  <select
                    id="vmi-room-mic-select"
                    className={styles.select}
                    value={selectedDeviceId}
                    disabled={recording || isProcessing}
                    onChange={event => {
                      const nextId = event.target.value;
                      setSelectedDeviceId(nextId);
                      savePreferredMicDeviceId(nextId);
                    }}
                  >
                    <option value="">Micro mặc định của hệ thống</option>
                    {micDevices.map((dev, index) => (
                      <option key={dev.deviceId} value={dev.deviceId}>
                        {dev.label || `Micro ${index + 1}`}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}
            </section>
          </>
        ) : null}
      </div>
    </main>
  );
}
