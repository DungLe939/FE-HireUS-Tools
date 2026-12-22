"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { getVmiSession, startVmiSession, VmiApiError } from "@/lib/vmi/api-client";
import {
  loadPreferredMicDeviceId,
  requestMicrophoneStream,
  savePreferredMicDeviceId,
} from "@/lib/vmi/audio-prefs";
import { LANGUAGE_LABELS, LEVEL_LABELS, POSITION_LABELS } from "@/lib/vmi/copy";
import type { VmiSessionDetail } from "@/lib/vmi/types";
import {
  AlertTriangleIcon,
  ArrowLeftIcon,
  CheckCircleIcon,
  MicIcon,
  VolumeIcon,
} from "@/components/vmi/VmiIcons";
import styles from "../../vmi.module.css";

interface MicCheckClientProps {
  sessionId: string;
}

// Màn hình kiểm tra micro và loa (VMI-F02 / FR-VMI-07..10 / BR-VMI-02) trước khi gọi POST /start.
export function MicCheckClient({ sessionId }: MicCheckClientProps) {
  const router = useRouter();
  const [session, setSession] = useState<VmiSessionDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Trạng thái thiết bị âm thanh và chỉ báo cường độ tín hiệu real-time.
  const [micStatus, setMicStatus] = useState<"idle" | "active" | "denied">("idle");
  const [micError, setMicError] = useState<string | null>(null);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>(() => loadPreferredMicDeviceId());
  const [rmsPercent, setRmsPercent] = useState<number>(0);
  const [signalDetected, setSignalDetected] = useState<boolean>(false);
  const [silenceWarning, setSilenceWarning] = useState<boolean>(false);

  // Trạng thái nghe thử âm thanh mẫu và xác nhận sẵn sàng (FR-VMI-10).
  const [speakerTested, setSpeakerTested] = useState<boolean>(false);
  const [manualReady, setManualReady] = useState<boolean>(false);
  const [starting, setStarting] = useState<boolean>(false);
  const [startError, setStartError] = useState<string | null>(null);

  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const signalSeenRef = useRef<boolean>(false);

  // Giải phóng triệt để MediaStream, AudioContext và vòng lặp đo âm lượng khi đổi thiết bị hoặc rời trang.
  const cleanupAudio = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (silenceTimerRef.current !== null) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close();
      audioCtxRef.current = null;
    }
  }, []);

  // Tải thông tin phiên để kiểm tra trạng thái; nếu phiên đã IN_PROGRESS thì chuyển thẳng sang phòng phỏng vấn.
  useEffect(() => {
    let active = true;
    getVmiSession(sessionId)
      .then(detail => {
        if (!active) return;
        setSession(detail);
        if (detail.status === "IN_PROGRESS") {
          router.replace(`/vmi/${sessionId}/room`);
        } else if (detail.status === "ENDED" || detail.status === "EVALUATED" || detail.status === "REPORT_FAILED") {
          router.replace(`/vmi/${sessionId}/report`);
        }
      })
      .catch(error => {
        if (!active) return;
        setLoadError(error instanceof VmiApiError ? error.message : "Không tải được phiên phỏng vấn.");
      });
    return () => {
      active = false;
      cleanupAudio();
    };
  }, [sessionId, router, cleanupAudio]);

  // Xin quyền microphone, liệt kê thiết bị đầu vào và đo cường độ RMS theo thời gian thực (BR-VMI-02).
  const startMicCheck = async (deviceId?: string) => {
    cleanupAudio();
    setMicError(null);
    setSilenceWarning(false);
    setSignalDetected(false);
    signalSeenRef.current = false;

    if (!navigator.mediaDevices?.getUserMedia) {
      setMicStatus("denied");
      setMicError("Trình duyệt hiện tại không hỗ trợ API ghi âm (getUserMedia).");
      return;
    }

    try {
      const stream = await requestMicrophoneStream(deviceId || undefined);
      streamRef.current = stream;
      setMicStatus("active");

      // Ghi nhớ đúng deviceId của micro đang hoạt động để phòng phỏng vấn dùng lại cùng nguồn thu.
      const activeTrackDeviceId = stream.getAudioTracks()[0]?.getSettings().deviceId || deviceId || "";
      if (activeTrackDeviceId) {
        setSelectedDeviceId(activeTrackDeviceId);
        savePreferredMicDeviceId(activeTrackDeviceId);
      }

      const allDevices = await navigator.mediaDevices.enumerateDevices();
      setDevices(allDevices.filter(d => d.kind === "audioinput"));

      const ctx = new AudioContext();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      source.connect(analyser);
      const samples = new Uint8Array(analyser.fftSize);

      const measure = () => {
        analyser.getByteTimeDomainData(samples);
        let sumSquares = 0;
        for (let i = 0; i < samples.length; i += 1) {
          const normalized = (samples[i] - 128) / 128;
          sumSquares += normalized * normalized;
        }
        const rms = Math.sqrt(sumSquares / samples.length);
        const pct = Math.min(100, Math.round(rms * 320));
        setRmsPercent(pct);

        if (pct >= 6) {
          signalSeenRef.current = true;
          setSignalDetected(true);
          setSilenceWarning(false);
        }
        rafRef.current = window.requestAnimationFrame(measure);
      };
      rafRef.current = window.requestAnimationFrame(measure);

      // Nếu sau 4 giây nói thử mà tín hiệu vẫn bằng 0, hiển thị cảnh báo kiểm tra lại micro (BR-VMI-02).
      silenceTimerRef.current = setTimeout(() => {
        if (!signalSeenRef.current) {
          setSilenceWarning(true);
        }
      }, 4000);
    } catch {
      setMicStatus("denied");
      setMicError("Chưa được cấp quyền micro hoặc không tìm thấy thiết bị thu âm.");
    }
  };

  // Phát âm thanh mẫu nhẹ bằng Web Audio API để ứng viên xác nhận loa/tai nghe hoạt động (UC-VMI-03).
  const playTestTone = () => {
    try {
      const ctx = new AudioContext();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(523.25, ctx.currentTime);
      osc.frequency.setValueAtTime(659.25, ctx.currentTime + 0.16);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.42);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.44);
      setSpeakerTested(true);
      setTimeout(() => void ctx.close(), 500);
    } catch {
      setSpeakerTested(true);
    }
  };

  const canStart = signalDetected || manualReady;

  // Xác nhận deviceReady=true và gọi POST /api/vmi/sessions/:id/start để AI tạo câu mở đầu.
  const handleStartInterview = async () => {
    if (!canStart) return;
    setStarting(true);
    setStartError(null);
    try {
      savePreferredMicDeviceId(selectedDeviceId);
      cleanupAudio();
      await startVmiSession(sessionId, true);
      router.push(`/vmi/${sessionId}/room`);
    } catch (error: unknown) {
      setStartError(
        error instanceof VmiApiError
          ? error.message
          : "Không thể khởi chạy buổi phỏng vấn. Dữ liệu thiết lập vẫn được giữ nguyên, hãy thử lại.",
      );
      setStarting(false);
    }
  };

  return (
    <div className={styles.panelBody}>
      <div className={styles.narrowWrap}>
        <div className={styles.headerRow}>
          <div className={styles.headerTitles}>
            <p className={styles.sectionLabel}>(01) Kiểm tra thiết bị âm thanh</p>
            <h1 className={styles.detailTitle}>Kiểm tra micro và loa trước khi vào phòng</h1>
            {session ? (
              <p className={styles.caption}>
                {POSITION_LABELS[session.position]} · {LEVEL_LABELS[session.level]} · {LANGUAGE_LABELS[session.language]} · {session.targetQuestionCount} câu hỏi
              </p>
            ) : null}
          </div>
          <Link href="/vmi" className={styles.btnSecondary}>
            <ArrowLeftIcon size={16} />
            <span>Quay lại</span>
          </Link>
        </div>

        {loadError ? (
          <div className={styles.bannerDanger} role="alert">
            <div className={styles.bannerHead}>
              <AlertTriangleIcon size={16} />
              <span>Không tải được phiên phỏng vấn</span>
            </div>
            <p>{loadError}</p>
          </div>
        ) : null}

        {/* Bước 1: Kiểm tra Micro */}
        <section className={styles.cardOutlined} aria-label="Kiểm tra microphone">
          <div className={styles.headerRow}>
            <div>
              <h2 className={styles.cardTitle}>1. Kiểm tra microphone</h2>
              <p className={styles.caption}>
                Bấm cấp quyền micro và nói thử một câu ngắn để kiểm tra thanh tín hiệu hoạt động.
              </p>
            </div>
            <button type="button" className={styles.btnPrimary} onClick={() => void startMicCheck(selectedDeviceId || undefined)}>
              <MicIcon size={18} />
              <span>{micStatus === "active" ? "Thử lại micro" : "Bật kiểm tra micro"}</span>
            </button>
          </div>

          {devices.length > 0 ? (
            <div className={styles.field}>
              <label htmlFor="vmi-mic-select" className={styles.label}>
                Thiết bị thu âm
              </label>
              <select
                id="vmi-mic-select"
                className={styles.select}
                value={selectedDeviceId}
                onChange={event => {
                  const nextId = event.target.value;
                  setSelectedDeviceId(nextId);
                  savePreferredMicDeviceId(nextId);
                  void startMicCheck(nextId);
                }}
              >
                <option value="">Micro mặc định của hệ thống</option>
                {devices.map((dev, index) => (
                  <option key={dev.deviceId} value={dev.deviceId}>
                    {dev.label || `Micro ${index + 1}`}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          <div>
            <div className={styles.headerRow}>
              <span className={styles.caption}>Cường độ tín hiệu hiện tại</span>
              <span className={styles.caption}>{rmsPercent}%</span>
            </div>
            <div className={styles.meterTrack} role="progressbar" aria-valuenow={rmsPercent} aria-valuemin={0} aria-valuemax={100}>
              <div className={styles.meterFill} style={{ width: `${rmsPercent}%` }} />
            </div>
          </div>

          {signalDetected ? (
            <div className={styles.bannerSuccess}>
              <div className={styles.bannerHead}>
                <CheckCircleIcon size={16} />
                <span>Đã nhận tín hiệu micro rõ ràng</span>
              </div>
            </div>
          ) : null}

          {silenceWarning ? (
            <div className={styles.bannerWarning} role="alert">
              <div className={styles.bannerHead}>
                <AlertTriangleIcon size={16} />
                <span>Chưa phát hiện tín hiệu âm thanh từ micro</span>
              </div>
              <ul className={styles.bulletList}>
                <li>Kiểm tra xem micro vật lý hoặc nút mute trên tai nghe có đang tắt không.</li>
                <li>Đổi sang đúng thiết bị đầu vào ở ô chọn phía trên rồi nói thử lại.</li>
              </ul>
            </div>
          ) : null}

          {micStatus === "denied" && micError ? (
            <div className={styles.bannerDanger} role="alert">
              <div className={styles.bannerHead}>
                <AlertTriangleIcon size={16} />
                <span>Không truy cập được microphone</span>
              </div>
              <p>{micError}</p>
              <p className={styles.caption}>
                Mở biểu tượng ổ khóa trên thanh địa chỉ trình duyệt → cho phép quyền Microphone → tải lại trang để kiểm tra micro trước khi vào phòng phỏng vấn giọng nói.
              </p>
            </div>
          ) : null}
        </section>

        {/* Bước 2: Kiểm tra loa / tai nghe */}
        <section className={styles.cardSurface} aria-label="Kiểm tra loa và tai nghe">
          <div className={styles.headerRow}>
            <div>
              <h2 className={styles.cardTitle}>2. Kiểm tra loa / tai nghe</h2>
              <p className={styles.caption}>
                Phát một đoạn âm thanh ngắn để chắc chắn bạn nghe rõ giọng đọc câu hỏi trong phòng phỏng vấn.
              </p>
            </div>
            <button type="button" className={styles.btnSecondary} onClick={playTestTone}>
              <VolumeIcon size={18} />
              <span>{speakerTested ? "Phát lại âm mẫu" : "Phát âm thanh mẫu"}</span>
            </button>
          </div>
          {speakerTested ? (
            <p className={styles.caption}>Đã phát âm thanh mẫu. Nếu chưa nghe thấy, hãy kiểm tra âm lượng thiết bị đầu ra.</p>
          ) : null}
        </section>

        {/* Bước 3: Xác nhận sẵn sàng & bắt đầu */}
        <section className={styles.cardOutlined} aria-label="Xác nhận bắt đầu phỏng vấn">
          <label className={styles.checkboxLabel}>
            <input
              type="checkbox"
              checked={manualReady}
              onChange={event => setManualReady(event.target.checked)}
            />
            <span>
              Tôi xác nhận micro và loa/tai nghe đã sẵn sàng để bắt đầu buổi phỏng vấn bằng giọng nói.
            </span>
          </label>

          {startError ? (
            <div className={styles.bannerDanger} role="alert">
              <div className={styles.bannerHead}>
                <AlertTriangleIcon size={16} />
                <span>Không thể bắt đầu buổi phỏng vấn</span>
              </div>
              <p>{startError}</p>
            </div>
          ) : null}

          <div className={styles.actionGroup}>
            <button
              type="button"
              className={styles.btnThermal}
              disabled={!canStart || starting}
              onClick={() => void handleStartInterview()}
            >
              <MicIcon size={18} />
              <span>{starting ? "AI đang chuẩn bị câu hỏi mở đầu..." : "Bắt đầu phỏng vấn"}</span>
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
