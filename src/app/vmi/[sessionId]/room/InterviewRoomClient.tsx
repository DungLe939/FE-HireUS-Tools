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

// Giới hạn thu âm 195 giây theo backend (180 giây trả lời chuẩn + 15 giây dự phòng).
const MAX_RECORD_SECONDS = 195;

// Chọn định dạng MIME ghi âm tương thích tốt nhất với MediaRecorder của trình duyệt hiện tại.
function pickRecorderMime(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  for (const mime of ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"]) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return undefined;
}

// Khóa lưu bản nháp câu trả lời vào sessionStorage để không mất nội dung khi làm mới trang.
function draftStorageKey(sessionId: string, questionId: string): string {
  return `hireus-vmi-draft:${sessionId}:${questionId}`;
}

// Phòng phỏng vấn giọng nói theo lượt (VMI-F03): phát audio câu hỏi, ghi âm, sửa bản nháp STT, nộp đáp án và khôi phục khi AI lỗi.
export function InterviewRoomClient({ sessionId }: InterviewRoomClientProps) {
  const router = useRouter();
  const [session, setSession] = useState<VmiSessionDetail | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Trạng thái phát âm thanh câu hỏi (VieNeu TTS).
  const [audioLoading, setAudioLoading] = useState<boolean>(false);
  const [audioPlaying, setAudioPlaying] = useState<boolean>(false);
  const [audioNotice, setAudioNotice] = useState<string | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const audioBlobUrlRef = useRef<string | null>(null);

  // Trạng thái thu âm, sóng âm real-time và bản nháp văn bản.
  const [recording, setRecording] = useState<boolean>(false);
  const [recordSeconds, setRecordSeconds] = useState<number>(0);
  const [waveBars, setWaveBars] = useState<number[]>([8, 12, 16, 10, 14, 18, 12, 8]);
  const [transcribing, setTranscribing] = useState<boolean>(false);
  const [sttError, setSttError] = useState<string | null>(null);
  const [draftText, setDraftText] = useState<string>("");

  // Đồng hồ mốc thời gian hiện tại (cập nhật mỗi giây để tính thời lượng câu hỏi mà không cần setState đồng bộ trong effect).
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // Trạng thái nộp câu trả lời, khôi phục khi AI lỗi (FR-VMI-27) và kết thúc sớm (FR-VMI-16).
  const [submitting, setSubmitting] = useState<boolean>(false);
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

  // Tìm lượt câu hỏi đang mở (lượt cuối chưa có câu trả lời).
  const currentTurn: VmiTranscriptTurn | null = session?.transcript.length
    ? session.transcript[session.transcript.length - 1]
    : null;
  const activeQuestionId = currentTurn?.questionId ?? null;

  // Dọn tài nguyên phát TTS và thu âm khi chuyển câu hoặc rời khỏi phòng phỏng vấn.
  const stopPlayback = useCallback(() => {
    if (audioElRef.current) {
      audioElRef.current.pause();
      audioElRef.current.currentTime = 0;
    }
    setAudioPlaying(false);
  }, []);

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

  // Khôi phục bản nháp đã lưu của câu hỏi đang mở từ sessionStorage.
  const restoreDraftForTurn = useCallback(
    (questionId: string | undefined) => {
      if (!questionId) {
        setDraftText("");
        return;
      }
      try {
        setDraftText(sessionStorage.getItem(draftStorageKey(sessionId, questionId)) ?? "");
      } catch {
        setDraftText("");
      }
    },
    [sessionId],
  );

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
      restoreDraftForTurn(isPending ? undefined : last?.questionId);
    },
    [router, sessionId, restoreDraftForTurn],
  );

  // Tải lại phiên sau khi nộp câu trả lời hoặc khôi phục câu tiếp theo.
  const refreshSession = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const detail = await getVmiSession(sessionId);
      applySessionDetail(detail);
    } catch (error: unknown) {
      setLoadError(error instanceof VmiApiError ? error.message : "Không tải được phòng phỏng vấn.");
    } finally {
      setLoading(false);
    }
  }, [sessionId, applySessionDetail]);

  // Tải dữ liệu phiên ban đầu khi vào phòng (chỉ setState sau khi Promise hoàn tất).
  useEffect(() => {
    let active = true;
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
    return () => {
      active = false;
      stopPlayback();
      cleanupRecorder();
      if (audioBlobUrlRef.current) {
        URL.revokeObjectURL(audioBlobUrlRef.current);
      }
    };
  }, [sessionId, applySessionDetail, stopPlayback, cleanupRecorder]);

  // Lưu bản nháp câu trả lời vào sessionStorage khi người dùng chỉnh sửa.
  const handleDraftChange = (value: string) => {
    setDraftText(value);
    if (!activeQuestionId) return;
    try {
      sessionStorage.setItem(draftStorageKey(sessionId, activeQuestionId), value);
    } catch {
      // Bỏ qua nếu trình duyệt chặn sessionStorage.
    }
  };

  // Cập nhật đồng hồ hiện tại mỗi giây khi đang có câu hỏi mở.
  useEffect(() => {
    if (!currentTurn?.askedAt || pendingNextQuestion) return;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [currentTurn?.askedAt, pendingNextQuestion]);

  const elapsedSeconds =
    currentTurn?.askedAt && !pendingNextQuestion
      ? Math.max(0, Math.floor((nowMs - new Date(currentTurn.askedAt).getTime()) / 1000))
      : 0;

  // Tạo đối tượng Audio mới để phát WAV câu hỏi và gán lại ref sạch (tuân thủ react-hooks/immutability).
  const startAudioElement = useCallback((wavBlob: Blob) => {
    if (audioElRef.current) {
      audioElRef.current.pause();
    }
    if (audioBlobUrlRef.current) {
      URL.revokeObjectURL(audioBlobUrlRef.current);
    }
    const nextUrl = URL.createObjectURL(wavBlob);
    audioBlobUrlRef.current = nextUrl;

    const freshAudio = new Audio(nextUrl);
    freshAudio.onended = () => setAudioPlaying(false);
    freshAudio.onerror = () => setAudioPlaying(false);
    audioElRef.current = freshAudio;
    return freshAudio;
  }, []);

  // Tải và phát âm thanh câu hỏi từ VieNeu TTS khi người dùng bấm nút Nghe / Nhắc lại (U002).
  const playQuestionAudio = useCallback(
    async (questionId: string) => {
      stopPlayback();
      setAudioLoading(true);
      setAudioNotice(null);
      try {
        const response = await fetch(getQuestionAudioUrl(sessionId, questionId), { cache: "no-store" });
        if (!response.ok) {
          setAudioNotice("Dịch vụ đọc câu hỏi (TTS) hiện chưa bật hoặc tạm gián đoạn. Bạn vẫn có thể đọc câu hỏi trực tiếp trên màn hình.");
          return;
        }
        const wavBlob = await response.blob();
        const audio = startAudioElement(wavBlob);
        try {
          await audio.play();
          setAudioPlaying(true);
        } catch {
          setAudioNotice("Trình duyệt chặn tự phát âm thanh. Bấm nút \"Nghe / Nhắc lại câu hỏi\" để phát thủ công.");
        }
      } catch {
        setAudioNotice("Không tải được âm thanh câu hỏi. Bạn có thể đọc câu hỏi và tiếp tục trả lời.");
      } finally {
        setAudioLoading(false);
      }
    },
    [sessionId, stopPlayback, startAudioElement],
  );

  // Tự động tải và phát âm thanh câu hỏi mới ngay khi câu hỏi xuất hiện (setState chỉ nằm sau await).
  useEffect(() => {
    if (!activeQuestionId || pendingNextQuestion || currentTurn?.answerText !== undefined) return;
    let active = true;
    const autoLoadAudio = async () => {
      try {
        const response = await fetch(getQuestionAudioUrl(sessionId, activeQuestionId), { cache: "no-store" });
        if (!active) return;
        if (!response.ok) {
          setAudioNotice("Dịch vụ đọc câu hỏi (TTS) hiện chưa bật hoặc tạm gián đoạn. Bạn vẫn có thể đọc câu hỏi trực tiếp trên màn hình.");
          return;
        }
        const wavBlob = await response.blob();
        if (!active) return;
        const audio = startAudioElement(wavBlob);
        try {
          await audio.play();
          if (active) setAudioPlaying(true);
        } catch {
          if (active) {
            setAudioNotice("Trình duyệt chặn tự phát âm thanh. Bấm nút \"Nghe / Nhắc lại câu hỏi\" để phát thủ công.");
          }
        }
      } catch {
        if (active) setAudioNotice("Không tải được âm thanh câu hỏi. Bạn có thể đọc câu hỏi và tiếp tục trả lời.");
      }
    };
    void autoLoadAudio();
    return () => {
      active = false;
    };
  }, [sessionId, activeQuestionId, pendingNextQuestion, currentTurn?.answerText, startAudioElement]);

  // Dừng ghi âm và gửi tệp âm thanh sang Whisper STT để lấy bản nháp văn bản (FR-VMI-12/13).
  const stopRecording = useCallback(() => {
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    }
  }, []);

  // Đếm thời gian thu âm và tự dừng khi chạm trần 195 giây.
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

  // Bắt đầu thu âm bằng MediaRecorder và hiển thị sóng âm real-time (tự tắt phát TTS trước khi thu).
  const startRecording = async () => {
    stopPlayback();
    setSttError(null);

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setSttError("Trình duyệt không hỗ trợ ghi âm. Bạn có thể nhập trực tiếp câu trả lời vào ô bản nháp.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];

      const mimeType = pickRecorderMime();
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recorderRef.current = recorder;

      // Dựng bộ phân tích tần số phục vụ thanh sóng âm trực quan (NFR-VMI-02).
      const ctx = new AudioContext();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      source.connect(analyser);
      const bins = new Uint8Array(analyser.frequencyBinCount);

      const drawWave = () => {
        analyser.getByteFrequencyData(bins);
        const nextBars = Array.from({ length: 8 }, (_, idx) => {
          const val = bins[idx * 2] ?? 0;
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
        cleanupRecorder();
        const actualMime = recorder.mimeType || mimeType || "audio/webm";
        const blob = new Blob(chunksRef.current, { type: actualMime });
        if (blob.size === 0) return;

        setTranscribing(true);
        try {
          const ext = actualMime.includes("ogg") ? "ogg" : actualMime.includes("mp4") ? "m4a" : "webm";
          const res = await transcribeVmiAudio(sessionId, blob, `answer.${ext}`);
          const merged = draftText.trim() ? `${draftText.trim()}\n${res.text}` : res.text;
          handleDraftChange(merged);
        } catch (error: unknown) {
          setSttError(
            error instanceof VmiApiError
              ? error.message
              : "Không thể nhận diện giọng nói lúc này. Bạn có thể ghi âm lại hoặc gõ trực tiếp bản nháp.",
          );
        } finally {
          setTranscribing(false);
        }
      };

      recorder.start();
      setRecordSeconds(0);
      setRecording(true);
    } catch {
      cleanupRecorder();
      setSttError("Không mở được microphone. Kiểm tra quyền micro hoặc nhập trực tiếp câu trả lời.");
    }
  };

  // Nộp câu trả lời đã xác nhận qua POST /answers; nếu AI lỗi sinh câu tiếp theo, bật cờ pendingNextQuestion để retry.
  const handleSubmitAnswer = async () => {
    if (!activeQuestionId || !draftText.trim() || submitting) return;
    stopPlayback();
    setSubmitting(true);
    setSubmitError(null);
    try {
      const result = await submitVmiAnswer(sessionId, activeQuestionId, draftText.trim());
      try {
        sessionStorage.removeItem(draftStorageKey(sessionId, activeQuestionId));
      } catch {
        // Không ảnh hưởng luồng chính.
      }
      setDraftText("");
      if (result.completed || result.status === "ENDED") {
        router.push(`/vmi/${sessionId}/report`);
        return;
      }
      await refreshSession();
    } catch (error: unknown) {
      if (error instanceof VmiApiError && error.pendingNextQuestion) {
        // Câu trả lời đã được lưu an toàn; giữ người dùng ở trạng thái retry câu tiếp theo (FR-VMI-27).
        setPendingNextQuestion(true);
        setSubmitError(error.message);
      } else {
        setSubmitError(error instanceof VmiApiError ? error.message : "Không thể gửi câu trả lời lúc này.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  // Gọi POST /next-question/retry sau khi dịch vụ AI gặp lỗi hoặc quá thời gian chờ.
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
    if (recording) stopRecording();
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
              disabled={finishing}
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
              Toàn bộ câu trả lời đã nộp sẽ được giữ nguyên để tổng hợp báo cáo đánh giá. Phiên chưa có câu trả lời nào sẽ không được chấm điểm.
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
            {/* Khối câu hỏi hiện tại + phát âm thanh VieNeu TTS */}
            <section className={styles.cardSurface} aria-label="Câu hỏi hiện tại">
              <div className={styles.headerRow}>
                <span className={styles.sectionLabel}>
                  Câu hỏi {turnIndex} · {STAGE_LABELS[currentTurn.stage]}
                </span>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={audioLoading || recording}
                  onClick={() => void playQuestionAudio(currentTurn.questionId)}
                >
                  <VolumeIcon size={18} />
                  <span>
                    {audioLoading ? "Đang tải giọng đọc..." : audioPlaying ? "Đang phát câu hỏi..." : "Nghe / Nhắc lại câu hỏi"}
                  </span>
                </button>
              </div>

              <p style={{ fontSize: "18px", fontWeight: 500, lineHeight: 1.55 }}>
                {currentTurn.questionText}
              </p>

              {audioNotice ? <p className={styles.caption}>{audioNotice}</p> : null}
            </section>

            {isOverThreeMinutes ? (
              <div className={styles.bannerWarning}>
                <div className={styles.bannerHead}>
                  <ClockIcon size={16} />
                  <span>Đã vượt mốc gợi ý 3 phút (180 giây) cho câu hỏi này</span>
                </div>
                <p>
                  Câu trả lời của bạn sẽ không bị hủy — hãy hoàn tất ý chính và bấm xác nhận gửi để chuyển sang câu kế tiếp.
                </p>
              </div>
            ) : null}

            {/* Khối thu âm + chỉnh sửa bản chép nháp trước khi nộp (FR-VMI-12..15) */}
            <section className={styles.cardOutlined} aria-label="Ghi âm và xác nhận bản nháp">
              <div className={styles.headerRow}>
                <div>
                  <h2 className={styles.cardTitle}>Trả lời bằng giọng nói hoặc chỉnh sửa bản nháp</h2>
                  <p className={styles.caption}>
                    Bản nhận diện từ Whisper chỉ ở dạng nháp — hệ thống chỉ nộp câu trả lời khi bạn bấm nút Xác nhận &amp; Gửi.
                  </p>
                </div>

                {recording ? (
                  <button type="button" className="btn-primary" onClick={stopRecording}>
                    <StopCircleIcon size={18} />
                    <span>Dừng ghi âm ({formatSeconds(recordSeconds)})</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={transcribing || submitting}
                    onClick={() => void startRecording()}
                  >
                    <MicIcon size={18} />
                    <span>{transcribing ? "Đang nhận diện giọng nói..." : "Ghi âm trả lời"}</span>
                  </button>
                )}
              </div>

              {recording ? (
                <div className={styles.bannerInfo}>
                  <div className={styles.headerRow}>
                    <span className={styles.caption}>Đang thu âm câu trả lời... (tối đa 03:15)</span>
                    <div className={styles.waveBars} aria-hidden="true">
                      {waveBars.map((height, idx) => (
                        <span key={idx} className={styles.waveBar} style={{ height: `${height}px` }} />
                      ))}
                    </div>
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

              <div className={styles.fieldFull}>
                <label htmlFor="vmi-answer-draft" className={styles.label}>
                  Bản nháp câu trả lời (có thể sửa trực tiếp trước khi gửi)
                </label>
                <textarea
                  id="vmi-answer-draft"
                  className={styles.textarea}
                  value={draftText}
                  onChange={event => handleDraftChange(event.target.value)}
                  placeholder="Bấm Ghi âm trả lời để chuyển giọng nói thành văn bản, hoặc nhập trực tiếp câu trả lời tại đây..."
                  disabled={submitting}
                />
              </div>

              {submitError ? (
                <div className={styles.bannerDanger} role="alert">
                  <div className={styles.bannerHead}>
                    <AlertTriangleIcon size={16} />
                    <span>Gửi câu trả lời chưa thành công</span>
                  </div>
                  <p>{submitError}</p>
                </div>
              ) : null}

              <div className={styles.actionGroup}>
                <button
                  type="button"
                  className="btn-thermal"
                  disabled={!draftText.trim() || submitting || recording || transcribing}
                  onClick={() => void handleSubmitAnswer()}
                >
                  <span>
                    {submitting
                      ? "Đang gửi & tạo câu hỏi tiếp theo..."
                      : turnIndex >= targetCount
                        ? "Xác nhận gửi & Hoàn thành buổi phỏng vấn"
                        : "Xác nhận & Gửi câu trả lời"}
                  </span>
                </button>
              </div>
            </section>
          </>
        ) : null}
      </div>
    </main>
  );
}
