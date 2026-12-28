"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  createVmiSession,
  fetchVmiOptions,
  getVmiSession,
  listVmiSessions,
  VmiApiError,
} from "@/lib/vmi/api-client";
import {
  BAND_META,
  formatDateTimeVi,
  LANGUAGE_LABELS,
  LEVEL_LABELS,
  POSITION_LABELS,
  POSITION_SHORT,
  STATUS_LABELS,
} from "@/lib/vmi/copy";
import type {
  VmiLanguage,
  VmiLevel,
  VmiOptionsResponse,
  VmiPosition,
  VmiSessionDetail,
  VmiSessionStatus,
  VmiSessionSummaryItem,
} from "@/lib/vmi/types";
import { AppShellColumns, AppShellDetail, AppShellList } from "@/components/shell/app-shell";
import { AlertTriangleIcon, MicIcon, RefreshIcon } from "@/components/vmi/VmiIcons";
import styles from "./vmi.module.css";

type HistoryFilter = "ALL" | "EVALUATED" | "IN_PROGRESS" | "REPORT_FAILED";

const DEFAULT_OPTIONS: VmiOptionsResponse = {
  positions: ["FRONTEND", "BACKEND", "FULLSTACK", "MOBILE", "AI_DATA"],
  levels: ["INTERN", "FRESHER"],
  languages: ["vi", "en"],
  targetQuestionCount: { min: 5, max: 8, default: 6 },
};

// Chọn lớp màu ngữ nghĩa phù hợp cho nhãn phân loại RED/YELLOW/GREEN theo ui_context.md.
function bandPillClass(band: "RED" | "YELLOW" | "GREEN"): string {
  if (band === "GREEN") return styles.pillSuccess;
  if (band === "YELLOW") return styles.pillWarning;
  return styles.pillDanger;
}

// Chọn lớp màu nhãn trạng thái phiên phỏng vấn.
function statusPillClass(status: VmiSessionStatus): string {
  if (status === "EVALUATED") return styles.pillSuccess;
  if (status === "REPORT_FAILED") return styles.pillDanger;
  if (status === "IN_PROGRESS") return styles.pillSoftEmber;
  return styles.pillNeutral;
}

// Không gian làm việc chính của VMI gồm cột Lịch sử phiên (VMI-F06) bên trái và Thiết lập phiên mới / Xem nhanh (VMI-F01) bên phải.
export function VmiWorkspaceClient() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [options, setOptions] = useState<VmiOptionsResponse>(DEFAULT_OPTIONS);
  const [sessions, setSessions] = useState<VmiSessionSummaryItem[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [filter, setFilter] = useState<HistoryFilter>("ALL");

  // Trạng thái cột chi tiết: tạo phiên mới hoặc xem tóm tắt phiên đã chọn từ lịch sử.
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<VmiSessionDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  // Giá trị biểu mẫu tạo phiên mới (nhận prefill trực tiếp từ query URL khi người dùng chọn "Phỏng vấn lại").
  const [position, setPosition] = useState<VmiPosition>(() => {
    const qPos = searchParams.get("position") as VmiPosition | null;
    return qPos && DEFAULT_OPTIONS.positions.includes(qPos) ? qPos : "BACKEND";
  });
  const [level, setLevel] = useState<VmiLevel>(() => {
    const qLevel = searchParams.get("level") as VmiLevel | null;
    return qLevel && DEFAULT_OPTIONS.levels.includes(qLevel) ? qLevel : "INTERN";
  });
  const [language, setLanguage] = useState<VmiLanguage>(() => {
    const qLang = searchParams.get("language") as VmiLanguage | null;
    return qLang && DEFAULT_OPTIONS.languages.includes(qLang) ? qLang : "vi";
  });
  const [targetQuestionCount, setTargetQuestionCount] = useState<number>(() => {
    const qCount = Number(searchParams.get("count"));
    return Number.isInteger(qCount) && qCount >= 5 && qCount <= 8 ? qCount : 6;
  });
  const [cvId, setCvId] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Nạp cấu hình tùy chọn và danh sách lịch sử phiên khi người dùng bấm nút Tải lại.
  const loadWorkspace = useCallback(async () => {
    setLoadingList(true);
    setListError(null);
    try {
      const [optRes, listRes] = await Promise.all([fetchVmiOptions(), listVmiSessions(30, 0)]);
      setOptions(optRes);
      setSessions(listRes.items);
    } catch (error: unknown) {
      const message =
        error instanceof VmiApiError
          ? error.message
          : "Không thể tải danh sách phiên phỏng vấn. Hãy kiểm tra Backend NestJS đang chạy.";
      setListError(message);
    } finally {
      setLoadingList(false);
    }
  }, []);

  // Tải dữ liệu ban đầu trong effect (chỉ gọi setState sau khi Promise phản hồi để tuân thủ chuẩn React 19).
  useEffect(() => {
    let active = true;
    Promise.all([fetchVmiOptions(), listVmiSessions(30, 0)])
      .then(([optRes, listRes]) => {
        if (!active) return;
        setOptions(optRes);
        setSessions(listRes.items);
        setListError(null);
      })
      .catch((error: unknown) => {
        if (!active) return;
        setListError(
          error instanceof VmiApiError
            ? error.message
            : "Không thể tải danh sách phiên phỏng vấn. Hãy kiểm tra Backend NestJS đang chạy.",
        );
      })
      .finally(() => {
        if (active) setLoadingList(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Khi người dùng bấm vào một phiên trong cột danh sách, tải chi tiết phiên để xem nhanh ở cột phải.
  const handleSelectSession = async (id: string) => {
    setSelectedId(id);
    setLoadingDetail(true);
    setSelectedDetail(null);
    try {
      const detail = await getVmiSession(id);
      setSelectedDetail(detail);
    } catch {
      setSelectedDetail(null);
    } finally {
      setLoadingDetail(false);
    }
  };

  // Lọc danh sách lịch sử phiên theo chip đang chọn.
  const filteredSessions = useMemo(() => {
    if (filter === "ALL") return sessions;
    return sessions.filter(item => item.status === filter);
  }, [sessions, filter]);

  // Gửi POST /api/vmi/sessions tạo phiên SETUP mới rồi chuyển thẳng sang màn hình kiểm tra thiết bị.
  const handleCreateSession = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitting(true);
    setSubmitError(null);
    try {
      const trimmedCv = cvId.trim();
      const created = await createVmiSession({
        position,
        level,
        language,
        targetQuestionCount,
        ...(trimmedCv ? { cvId: trimmedCv } : {}),
      });
      router.push(`/vmi/${created.id}/mic-check`);
    } catch (error: unknown) {
      setSubmitError(
        error instanceof VmiApiError
          ? error.message
          : "Không thể khởi tạo buổi phỏng vấn lúc này. Vui lòng thử lại.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const questionCounts = useMemo(() => {
    const arr: number[] = [];
    for (let i = options.targetQuestionCount.min; i <= options.targetQuestionCount.max; i += 1) {
      arr.push(i);
    }
    return arr;
  }, [options.targetQuestionCount.min, options.targetQuestionCount.max]);

  return (
    <AppShellColumns>
      {/* Cột trái: Lịch sử các phiên phỏng vấn (VMI-F06) dùng AppShellList chuẩn main */}
      <AppShellList>
        <div className={styles.headerRow}>
          <div className={styles.headerTitles}>
            <p className={styles.sectionLabel}>(01) Lịch sử phiên</p>
            <h1 className={styles.pageTitle}>Phỏng vấn thử</h1>
          </div>
          <button
            type="button"
            className={styles.btnSecondary}
            onClick={() => void loadWorkspace()}
            aria-label="Tải lại danh sách phiên"
          >
            <RefreshIcon size={16} />
            <span>Tải lại</span>
          </button>
        </div>

        <div className={styles.chipRow} role="group" aria-label="Lọc theo trạng thái phiên">
          {(
            [
              ["ALL", "Tất cả"],
              ["EVALUATED", "Đã chấm"],
              ["IN_PROGRESS", "Đang diễn ra"],
              ["REPORT_FAILED", "Lỗi báo cáo"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`${styles.chip} ${filter === key ? styles.chipActive : ""}`}
              onClick={() => setFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>

        {loadingList ? (
          <div className={styles.sessionList} aria-busy="true">
            <div className={styles.skeleton} />
            <div className={styles.skeleton} />
            <div className={styles.skeleton} />
          </div>
        ) : listError ? (
          <div className={styles.bannerDanger} role="alert">
            <div className={styles.bannerHead}>
              <AlertTriangleIcon size={16} />
              <span>Chưa kết nối được Backend VMI</span>
            </div>
            <p>{listError}</p>
            <p className={styles.caption}>
              Chạy backend tại cổng 3001 (hoặc đặt biến <code>BACKEND_URL</code> trong <code>frontend/.env.local</code>) rồi bấm Tải lại.
            </p>
          </div>
        ) : filteredSessions.length === 0 ? (
          <div className={styles.emptyBox}>
            <p className={styles.caption}>
              Chưa có buổi phỏng vấn nào khớp bộ lọc. Tạo phiên mới ở cột bên phải để bắt đầu luyện tập.
            </p>
            <button
              type="button"
              className={styles.btnPrimary}
              onClick={() => {
                setSelectedId(null);
                setSelectedDetail(null);
              }}
            >
              Tạo buổi phỏng vấn mới
            </button>
          </div>
        ) : (
          <div className={styles.sessionList}>
            {filteredSessions.map(item => (
              <button
                key={item.id}
                type="button"
                className={`${styles.sessionRow} ${selectedId === item.id ? styles.sessionRowSelected : ""}`}
                onClick={() => void handleSelectSession(item.id)}
              >
                <span className={styles.avatar} aria-hidden="true">
                  {POSITION_SHORT[item.position]}
                </span>
                <span className={styles.rowBody}>
                  <span className={styles.rowTitle}>
                    {POSITION_LABELS[item.position]} · {LEVEL_LABELS[item.level]}
                  </span>
                  <span className={styles.rowSub}>
                    {LANGUAGE_LABELS[item.language]} · {formatDateTimeVi(item.createdAt)}
                  </span>
                </span>
                <span className={styles.rowMeta}>
                  {item.band && item.overallScore !== undefined ? (
                    <span className={`${styles.pill} ${bandPillClass(item.band)}`}>
                      {item.overallScore.toFixed(1)}
                    </span>
                  ) : (
                    <span className={`${styles.pill} ${statusPillClass(item.status)}`}>
                      {STATUS_LABELS[item.status]}
                    </span>
                  )}
                </span>
              </button>
            ))}
          </div>
        )}
      </AppShellList>

      {/* Cột phải: Thiết lập phiên mới (VMI-F01) hoặc xem tóm tắt phiên đã chọn dùng AppShellDetail chuẩn main */}
      <AppShellDetail>
        {selectedId ? (
          <>
            <div className={styles.headerRow}>
              <div className={styles.headerTitles}>
                <p className={styles.sectionLabel}>(02) Chi tiết phiên đã lưu</p>
                <h2 className={styles.detailTitle}>
                  {selectedDetail
                    ? `${POSITION_LABELS[selectedDetail.position]} · ${LEVEL_LABELS[selectedDetail.level]}`
                    : "Đang tải chi tiết phiên..."}
                </h2>
              </div>
              <div className={styles.actionGroup}>
                <button
                  type="button"
                  className={styles.btnSecondary}
                  onClick={() => {
                    setSelectedId(null);
                    setSelectedDetail(null);
                  }}
                >
                  Tạo phiên mới
                </button>
                {selectedDetail && (selectedDetail.status === "EVALUATED" || selectedDetail.status === "ENDED" || selectedDetail.status === "REPORT_FAILED") ? (
                  <Link href={`/vmi/${selectedDetail.id}/report`} className={styles.btnThermal}>
                    Mở báo cáo chi tiết
                  </Link>
                ) : selectedDetail && selectedDetail.status === "IN_PROGRESS" ? (
                  <Link href={`/vmi/${selectedDetail.id}/room`} className={styles.btnThermal}>
                    Tiếp tục phỏng vấn
                  </Link>
                ) : selectedDetail ? (
                  <Link href={`/vmi/${selectedDetail.id}/mic-check`} className={styles.btnThermal}>
                    Kiểm tra micro &amp; Bắt đầu
                  </Link>
                ) : null}
              </div>
            </div>

            {loadingDetail ? (
              <div className={styles.skeleton} aria-busy="true" />
            ) : selectedDetail ? (
              <div className={styles.cardOutlined}>
                <div className={styles.actionGroup}>
                  <span className={`${styles.pill} ${statusPillClass(selectedDetail.status)}`}>
                    {STATUS_LABELS[selectedDetail.status]}
                  </span>
                  <span className={`${styles.pill} ${styles.pillNeutral}`}>
                    {LANGUAGE_LABELS[selectedDetail.language]}
                  </span>
                  <span className={`${styles.pill} ${styles.pillNeutral}`}>
                    {selectedDetail.transcript.length} / {selectedDetail.targetQuestionCount} câu hỏi
                  </span>
                  {selectedDetail.report ? (
                    <span className={`${styles.pill} ${bandPillClass(selectedDetail.report.band)}`}>
                      {selectedDetail.report.overallScore.toFixed(2)} điểm · {BAND_META[selectedDetail.report.band].label}
                    </span>
                  ) : null}
                </div>

                {selectedDetail.report ? (
                  <p>{selectedDetail.report.recommendation}</p>
                ) : (
                  <p className={styles.caption}>
                    Phiên này chưa có báo cáo hoàn chỉnh. Bấm nút hành động ở góc trên phải để tiếp tục hoặc đánh giá.
                  </p>
                )}

                <div className={styles.actionGroup}>
                  <Link
                    href={`/vmi?position=${selectedDetail.position}&level=${selectedDetail.level}&language=${selectedDetail.language}&count=${selectedDetail.targetQuestionCount}`}
                    className={styles.btnSecondary}
                    onClick={() => {
                      setSelectedId(null);
                      setSelectedDetail(null);
                    }}
                  >
                    Phỏng vấn lại với cấu hình này
                  </Link>
                </div>
              </div>
            ) : (
              <div className={styles.bannerWarning}>
                Không tải được thông tin chi tiết phiên này.
              </div>
            )}
          </>
        ) : (
          <>
            <div className={styles.headerRow}>
              <div className={styles.headerTitles}>
                <p className={styles.sectionLabel}>(02) Thiết lập buổi phỏng vấn</p>
                <h2 className={styles.detailTitle}>Bắt đầu phiên phỏng vấn giọng nói</h2>
                <p className={styles.caption}>
                  Chọn vị trí, cấp độ và ngôn ngữ để AI chuẩn bị kế hoạch câu hỏi. Bạn sẽ kiểm tra micro trước khi vào phòng hỏi đáp.
                </p>
              </div>
            </div>

            <form className={styles.cardOutlined} onSubmit={handleCreateSession}>
              <div className={styles.formGrid}>
                <div className={styles.field}>
                  <label htmlFor="vmi-position" className={styles.label}>
                    Vị trí ứng tuyển
                  </label>
                  <select
                    id="vmi-position"
                    className={styles.select}
                    value={position}
                    onChange={event => setPosition(event.target.value as VmiPosition)}
                  >
                    {options.positions.map(pos => (
                      <option key={pos} value={pos}>
                        {POSITION_LABELS[pos]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className={styles.field}>
                  <label htmlFor="vmi-level" className={styles.label}>
                    Cấp độ kinh nghiệm
                  </label>
                  <select
                    id="vmi-level"
                    className={styles.select}
                    value={level}
                    onChange={event => setLevel(event.target.value as VmiLevel)}
                  >
                    {options.levels.map(lv => (
                      <option key={lv} value={lv}>
                        {LEVEL_LABELS[lv]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className={styles.field}>
                  <label htmlFor="vmi-language" className={styles.label}>
                    Ngôn ngữ phỏng vấn
                  </label>
                  <select
                    id="vmi-language"
                    className={styles.select}
                    value={language}
                    onChange={event => setLanguage(event.target.value as VmiLanguage)}
                  >
                    {options.languages.map(lang => (
                      <option key={lang} value={lang}>
                        {LANGUAGE_LABELS[lang]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className={styles.field}>
                  <span className={styles.label}>Số lượng câu hỏi (5–8 câu)</span>
                  <div className={styles.chipRow} role="group" aria-label="Chọn số câu hỏi">
                    {questionCounts.map(count => (
                      <button
                        key={count}
                        type="button"
                        className={`${styles.chip} ${targetQuestionCount === count ? styles.chipActive : ""}`}
                        onClick={() => setTargetQuestionCount(count)}
                      >
                        {count} câu
                      </button>
                    ))}
                  </div>
                </div>

                <div className={styles.fieldFull}>
                  <label htmlFor="vmi-cv-id" className={styles.label}>
                    Mã CV đính kèm (tùy chọn — bỏ trống để phỏng vấn không cần CV)
                  </label>
                  <input
                    id="vmi-cv-id"
                    type="text"
                    className={styles.input}
                    value={cvId}
                    onChange={event => setCvId(event.target.value)}
                    placeholder="Để trống để dùng chế độ phỏng vấn không CV (FR-VMI-04)"
                  />
                </div>
              </div>

              {submitError ? (
                <div className={styles.bannerDanger} role="alert">
                  <div className={styles.bannerHead}>
                    <AlertTriangleIcon size={16} />
                    <span>Không thể tạo phiên</span>
                  </div>
                  <p>{submitError}</p>
                </div>
              ) : null}

              <div className={styles.actionGroup}>
                <button type="submit" className={styles.btnThermal} disabled={submitting}>
                  <MicIcon size={18} />
                  <span>{submitting ? "Đang tạo phiên..." : "Tạo phiên & Kiểm tra micro"}</span>
                </button>
              </div>
            </form>

            <section className={styles.cardSurface} aria-label="Quy trình một buổi phỏng vấn">
              <h3 className={styles.cardTitle}>Quy trình buổi phỏng vấn VMI</h3>
              <ol className={styles.bulletList}>
                <li>Kiểm tra quyền micro và nghe âm thanh mẫu trước khi bắt đầu.</li>
                <li>AI đọc câu hỏi bằng giọng nói (có thể bấm nghe lại nhiều lần).</li>
                <li>Thu âm câu trả lời bằng giọng nói; khi ngừng ghi âm hệ thống tự phiên âm và chuyển câu tiếp theo.</li>
                <li>Nhận báo cáo chấm điểm theo tỷ lệ 50% Kỹ thuật · 30% Giải quyết vấn đề · 20% Giao tiếp.</li>
              </ol>
            </section>
          </>
        )}
      </AppShellDetail>
    </AppShellColumns>
  );
}
