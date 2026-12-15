"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  evaluateVmiSession,
  getVmiSession,
  retryVmiReport,
  VmiApiError,
} from "@/lib/vmi/api-client";
import {
  BAND_META,
  formatDateTimeVi,
  formatSeconds,
  LANGUAGE_LABELS,
  LEVEL_LABELS,
  POSITION_LABELS,
  STAGE_LABELS,
} from "@/lib/vmi/copy";
import type { VmiBand, VmiSessionDetail } from "@/lib/vmi/types";
import {
  AlertTriangleIcon,
  ArrowLeftIcon,
  CheckCircleIcon,
  ClockIcon,
  RefreshIcon,
} from "@/components/vmi/VmiIcons";
import styles from "../../vmi.module.css";

interface ReportClientProps {
  sessionId: string;
}

type ReportTab = "feedback" | "transcript" | "cv";

// Ánh xạ phân loại RED/YELLOW/GREEN sang cặp token màu ngữ nghĩa chuẩn ui_context.md.
function bandStyleClass(band: VmiBand): string {
  if (band === "GREEN") return styles.pillSuccess;
  if (band === "YELLOW") return styles.pillWarning;
  return styles.pillDanger;
}

// Màn hình xử lý đánh giá (VMI-F04) và hiển thị báo cáo tổng kết (VMI-F05) cho một phiên phỏng vấn.
export function ReportClient({ sessionId }: ReportClientProps) {
  const router = useRouter();
  const [session, setSession] = useState<VmiSessionDetail | null>(null);
  const [phase, setPhase] = useState<"loading" | "evaluating" | "ready" | "failed" | "empty_data" | "error">("loading");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ReportTab>("feedback");
  const [retrying, setRetrying] = useState<boolean>(false);

  // Chặn React StrictMode gọi POST /evaluate hai lần khi mount ở chế độ development.
  const evaluateStartedRef = useRef<boolean>(false);

  // Tải phiên và tự động gọi POST /evaluate một lần duy nhất nếu phiên đang ở trạng thái ENDED.
  useEffect(() => {
    let active = true;
    const run = async () => {
      try {
        const detail = await getVmiSession(sessionId);
        if (!active) return;
        setSession(detail);

        if (detail.status === "SETUP") {
          router.replace(`/vmi/${sessionId}/mic-check`);
          return;
        }
        if (detail.status === "IN_PROGRESS") {
          router.replace(`/vmi/${sessionId}/room`);
          return;
        }
        if (detail.status === "EVALUATED" && detail.report) {
          setPhase("ready");
          return;
        }
        if (detail.status === "REPORT_FAILED") {
          setPhase("failed");
          setErrorMessage("Lượt tạo báo cáo trước đó gặp sự cố AI. Toàn bộ câu trả lời của bạn vẫn được giữ nguyên.");
          return;
        }

        // Phiên đang ở trạng thái ENDED: gọi POST /evaluate để tổng hợp điểm 50/30/20 và nhận xét.
        if (evaluateStartedRef.current) return;
        evaluateStartedRef.current = true;
        setPhase("evaluating");
        try {
          const evaluated = await evaluateVmiSession(sessionId);
          if (!active) return;
          setSession(prev =>
            prev
              ? {
                  ...prev,
                  status: "EVALUATED",
                  transcript: evaluated.transcript,
                  report: evaluated.report,
                }
              : prev,
          );
          setPhase("ready");
        } catch (evalErr: unknown) {
          if (!active) return;
          if (evalErr instanceof VmiApiError && evalErr.status === 422) {
            setPhase("empty_data");
            setErrorMessage("Phiên phỏng vấn kết thúc khi chưa có câu trả lời nào nên không đủ dữ liệu để chấm điểm.");
          } else if (evalErr instanceof VmiApiError && (evalErr.status === 502 || evalErr.status === 503 || evalErr.status === 504)) {
            setPhase("failed");
            setErrorMessage(evalErr.message);
          } else {
            setPhase("error");
            setErrorMessage(evalErr instanceof VmiApiError ? evalErr.message : "Không thể hoàn tất đánh giá phiên phỏng vấn.");
          }
        }
      } catch (error: unknown) {
        if (!active) return;
        setPhase("error");
        setErrorMessage(error instanceof VmiApiError ? error.message : "Không tải được báo cáo phỏng vấn.");
      }
    };
    void run();
    return () => {
      active = false;
    };
  }, [sessionId, router]);

  // Gọi POST /report/retry khi phiên ở trạng thái REPORT_FAILED (FR-VMI-28 / NFR-VMI-04).
  const handleRetryReport = async () => {
    setRetrying(true);
    setErrorMessage(null);
    try {
      const recovered = await retryVmiReport(sessionId);
      setSession(prev =>
        prev
          ? {
              ...prev,
              status: "EVALUATED",
              transcript: recovered.transcript,
              report: recovered.report,
            }
          : prev,
      );
      setPhase("ready");
    } catch (error: unknown) {
      setErrorMessage(error instanceof VmiApiError ? error.message : "AI vẫn đang gián đoạn, vui lòng thử lại sau.");
    } finally {
      setRetrying(false);
    }
  };

  const report = session?.report;
  const replayHref = session
    ? `/vmi?position=${session.position}&level=${session.level}&language=${session.language}&count=${session.targetQuestionCount}`
    : "/vmi";

  return (
    <main className={styles.singleColumn}>
      <div className={styles.narrowWrap}>
        {/* Tiêu đề trang báo cáo */}
        <div className={styles.headerRow}>
          <div className={styles.headerTitles}>
            <p className={styles.sectionLabel}>(03) Tổng hợp &amp; Đánh giá buổi phỏng vấn</p>
            <h1 className={styles.detailTitle}>
              {session
                ? `Báo cáo ${POSITION_LABELS[session.position]} · ${LEVEL_LABELS[session.level]}`
                : "Báo cáo phỏng vấn"}
            </h1>
            {session ? (
              <p className={styles.caption}>
                {LANGUAGE_LABELS[session.language]} · Tạo lúc {formatDateTimeVi(session.createdAt)}
              </p>
            ) : null}
          </div>

          <div className={styles.actionGroup}>
            <Link href="/vmi" className="btn-secondary">
              <ArrowLeftIcon size={16} />
              <span>Về lịch sử</span>
            </Link>
            <Link href={replayHref} className="btn-primary">
              Phỏng vấn lại cấu hình này
            </Link>
          </div>
        </div>

        {/* Trạng thái đang tải hoặc đang chấm điểm (VMI-F04) */}
        {phase === "loading" || phase === "evaluating" ? (
          <section className={styles.cardSurface} aria-busy="true">
            <h2 className={styles.cardTitle}>
              {phase === "evaluating"
                ? "Hệ thống đang tổng hợp transcript và tính điểm 50/30/20..."
                : "Đang tải dữ liệu buổi phỏng vấn..."}
            </h2>
            <p className={styles.caption}>
              Quá trình phân tích có thể mất vài giây (hoặc lâu hơn nếu bật hậu xử lý Qwen3-ASR 1.7B). Vui lòng giữ nguyên trang.
            </p>
            <div className={styles.skeleton} />
            <div className={styles.skeleton} />
          </section>
        ) : phase === "failed" ? (
          /* Trạng thái lỗi REPORT_FAILED tách biệt hoàn toàn khỏi điểm thấp (không bao giờ hiện 0%) */
          <section className={styles.cardOutlined}>
            <div className={styles.bannerDanger} role="alert">
              <div className={styles.bannerHead}>
                <AlertTriangleIcon size={16} />
                <span>Chưa thể tạo báo cáo do dịch vụ AI gặp sự cố</span>
              </div>
              <p>{errorMessage || "Toàn bộ câu trả lời của bạn vẫn được bảo toàn nguyên vẹn. Bạn không cần phỏng vấn lại."}</p>
            </div>
            <div className={styles.actionGroup}>
              <button
                type="button"
                className="btn-thermal"
                disabled={retrying}
                onClick={() => void handleRetryReport()}
              >
                <RefreshIcon size={16} />
                <span>{retrying ? "Đang tạo lại báo cáo..." : "Tạo lại báo cáo"}</span>
              </button>
            </div>
          </section>
        ) : phase === "empty_data" ? (
          /* Trường hợp kết thúc sớm khi có 0 câu trả lời (HTTP 422) */
          <section className={styles.cardOutlined}>
            <div className={styles.bannerWarning}>
              <div className={styles.bannerHead}>
                <AlertTriangleIcon size={16} />
                <span>Không đủ dữ liệu để đánh giá</span>
              </div>
              <p>{errorMessage}</p>
            </div>
            <div className={styles.actionGroup}>
              <Link href={replayHref} className="btn-primary">
                Bắt đầu một buổi phỏng vấn mới
              </Link>
            </div>
          </section>
        ) : phase === "error" ? (
          <div className={styles.bannerDanger} role="alert">
            <div className={styles.bannerHead}>
              <AlertTriangleIcon size={16} />
              <span>Không tải được báo cáo</span>
            </div>
            <p>{errorMessage}</p>
          </div>
        ) : report && session ? (
          /* Màn hình báo cáo đầy đủ (VMI-F05) */
          <>
            {/* Dải chỉ số Stat Strip: duy nhất 1 ô --heat-bg cho điểm tổng hợp */}
            <section className={styles.statStrip} aria-label="Điểm đánh giá buổi phỏng vấn">
              <div className={styles.statCellFeatured}>
                <div className={styles.statGlow} aria-hidden="true" />
                <div className={styles.statFeaturedInner}>
                  <span style={{ fontSize: "12px", fontWeight: 500, letterSpacing: "0.06em", textTransform: "uppercase" }}>
                    Điểm tổng hợp (50 / 30 / 20)
                  </span>
                  <div className={styles.bigNumber}>
                    {report.overallScore.toFixed(2)}
                    <span className={styles.bigUnit}> / 100</span>
                  </div>
                </div>
              </div>

              <div className={styles.statCell}>
                <span className={styles.sectionLabel}>Kiến thức kỹ thuật (50%)</span>
                <div className={styles.pageTitle}>{report.technical} / 100</div>
                <span className={styles.caption}>Trọng số 0,5</span>
              </div>

              <div className={styles.statCell}>
                <span className={styles.sectionLabel}>Giải quyết vấn đề (30%)</span>
                <div className={styles.pageTitle}>{report.problemSolving} / 100</div>
                <span className={styles.caption}>Trọng số 0,3</span>
              </div>

              <div className={styles.statCell}>
                <span className={styles.sectionLabel}>Diễn đạt &amp; Giao tiếp (20%)</span>
                <div className={styles.pageTitle}>{report.communication} / 100</div>
                <span className={styles.caption}>Trọng số 0,2</span>
              </div>
            </section>

            {/* Nhãn phân loại ngữ nghĩa + Khuyến nghị + Lưu ý miễn trừ trách nhiệm (FR-VMI-20) */}
            <section className={styles.cardOutlined} aria-label="Phân loại và khuyến nghị">
              <div className={styles.actionGroup}>
                <span className={`${styles.pill} ${bandStyleClass(report.band)}`}>
                  <CheckCircleIcon size={14} />
                  <span>{BAND_META[report.band].label}</span>
                </span>
              </div>
              <p style={{ fontWeight: 500 }}>{report.recommendation}</p>
              <p className={styles.caption}>{BAND_META[report.band].description}</p>
              <div className={styles.bannerInfo}>
                <span className={styles.caption}>{report.disclaimer}</span>
              </div>
            </section>

            {/* Thanh tab chi tiết chuẩn ui_context.md */}
            <div className={styles.tabBar} role="tablist" aria-label="Chi tiết báo cáo phỏng vấn">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "feedback"}
                className={`${styles.tabBtn} ${activeTab === "feedback" ? styles.tabBtnActive : ""}`}
                onClick={() => setActiveTab("feedback")}
              >
                Nhận xét &amp; Ôn tập
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "transcript"}
                className={`${styles.tabBtn} ${activeTab === "transcript" ? styles.tabBtnActive : ""}`}
                onClick={() => setActiveTab("transcript")}
              >
                Toàn văn hội thoại ({session.transcript.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "cv"}
                className={`${styles.tabBtn} ${activeTab === "cv" ? styles.tabBtnActive : ""}`}
                onClick={() => setActiveTab("cv")}
              >
                Bản chụp CV
              </button>
            </div>

            {activeTab === "feedback" ? (
              <div className={styles.formGrid}>
                <section className={styles.cardSurface} style={{ flex: "1 1 320px" }}>
                  <h2 className={styles.cardTitle}>Điểm mạnh</h2>
                  <ul className={styles.bulletList}>
                    {report.strengths.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                </section>

                <section className={styles.cardSurface} style={{ flex: "1 1 320px" }}>
                  <h2 className={styles.cardTitle}>Lỗ hổng kiến thức cần bổ sung</h2>
                  <ul className={styles.bulletList}>
                    {report.knowledgeGaps.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                </section>

                <section className={styles.cardOutlined} style={{ flex: "1 1 320px" }}>
                  <h2 className={styles.cardTitle}>Gợi ý cách trả lời tốt hơn</h2>
                  <ul className={styles.bulletList}>
                    {report.suggestedAnswers.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                </section>

                <section className={styles.cardOutlined} style={{ flex: "1 1 320px" }}>
                  <h2 className={styles.cardTitle}>Chủ đề nên ôn tập</h2>
                  <div className={styles.chipRow}>
                    {report.reviewTopics.map((topic, idx) => (
                      <span key={idx} className={`${styles.pill} ${styles.pillSoftEmber}`}>
                        {topic}
                      </span>
                    ))}
                  </div>
                </section>
              </div>
            ) : activeTab === "transcript" ? (
              <div className={styles.sessionList}>
                {session.transcript.map((turn, idx) => (
                  <article key={turn.questionId} className={styles.turnCard}>
                    <div className={styles.headerRow}>
                      <span className={styles.sectionLabel}>
                        Câu {idx + 1} · {STAGE_LABELS[turn.stage]}
                      </span>
                      <div className={styles.actionGroup}>
                        {turn.elapsedSeconds !== undefined ? (
                          <span className={`${styles.pill} ${turn.timedOut ? styles.pillWarning : styles.pillNeutral}`}>
                            <ClockIcon size={14} />
                            <span>
                              {formatSeconds(turn.elapsedSeconds)}
                              {turn.timedOut ? " (quá 3 phút)" : ""}
                            </span>
                          </span>
                        ) : null}
                      </div>
                    </div>
                    <p style={{ fontWeight: 600 }}>{turn.questionText}</p>
                    {turn.finalAnswerText ? (
                      <>
                        {/* Ưu tiên hiển thị bản chép chuẩn từ Qwen3-ASR 1.7B dùng để chấm điểm báo cáo */}
                        <div className={styles.bannerInfo}>
                          <span className={styles.sectionLabel}>Bản chép chấm điểm (Qwen3-ASR 1.7B)</span>
                          <p>{turn.finalAnswerText}</p>
                        </div>
                        {turn.answerText ? (
                          <p className={styles.caption}>
                            <strong>Bản nháp trong phiên (Whisper):</strong> {turn.answerText}
                          </p>
                        ) : null}
                      </>
                    ) : (
                      <p>
                        <strong>Câu trả lời đã ghi nhận:</strong>{" "}
                        {turn.answerText || <span className={styles.caption}>(Chưa trả lời)</span>}
                      </p>
                    )}
                  </article>
                ))}
              </div>
            ) : (
              <section className={styles.cardOutlined}>
                {session.cvSnapshot ? (
                  <>
                    <h2 className={styles.cardTitle}>Bản chụp CV tại thời điểm tạo phiên</h2>
                    <p className={styles.caption}>Mã CV: {session.cvSnapshot.id}</p>
                    <pre style={{ whiteSpace: "pre-wrap", fontFamily: "var(--font-sans)", fontSize: "14px", lineHeight: 1.55 }}>
                      {session.cvSnapshot.summary}
                    </pre>
                  </>
                ) : (
                  <p className={styles.caption}>
                    Phiên này chạy ở chế độ phỏng vấn không đính kèm CV (FR-VMI-04).
                  </p>
                )}
              </section>
            )}
          </>
        ) : null}
      </div>
    </main>
  );
}
