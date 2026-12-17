"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import s from "../job-matching.module.css";

interface AiProgressBannerProps {
  active: boolean;
  title: string;
  description: string;
  startedAt?: number | string | null;
}

// Quy đổi mốc thời gian bắt đầu (epoch ms hoặc chuỗi ISO) về timestamp hợp lệ.
function resolveStartedAtMs(startedAt?: number | string | null): number | null {
  if (typeof startedAt === "number" && Number.isFinite(startedAt)) {
    return startedAt;
  }
  if (typeof startedAt === "string" && startedAt.trim()) {
    const parsed = Date.parse(startedAt);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return null;
}

// Định dạng số giây đã trôi qua sang chuỗi tiếng Việt dễ đọc.
function formatElapsedVi(seconds: number): string {
  if (seconds < 60) {
    return `${seconds} giây`;
  }
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins} phút ${secs} giây`;
}

// Thành phần bên trong neo bộ đếm giây theo startedAt thật (giữ nguyên thời gian đã chạy kể cả sau khi reload trang).
function AiProgressBannerBody({
  title,
  description,
  startedAt,
}: {
  title: string;
  description: string;
  startedAt?: number | string | null;
}) {
  const [elapsedSeconds, setElapsedSeconds] = useState<number | null>(null);

  // Tính khoảng thời gian từ mốc startedAt thật của tác vụ/server để không bị reset về 0 sau khi F5.
  useEffect(() => {
    const anchorMs = resolveStartedAtMs(startedAt) ?? Date.now();
    const updateElapsed = () => {
      setElapsedSeconds(Math.max(0, Math.floor((Date.now() - anchorMs) / 1000)));
    };
    const immediate = window.setTimeout(updateElapsed, 0);
    const timer = window.setInterval(updateElapsed, 1000);
    return () => {
      window.clearTimeout(immediate);
      window.clearInterval(timer);
    };
  }, [startedAt]);

  return (
    <div
      role="status"
      aria-live="polite"
      className={`${s.banner} ${s.toneWarning} ${s.progressBanner}`}
    >
      <div className={s.bannerContent}>
        <Loader2 size={18} className={s.spinner} aria-hidden="true" />
        <div>
          <strong>{title}</strong>
          <p className={s.bodyText}>{description}</p>
          <p className={s.mutedText}>
            {elapsedSeconds === null
              ? "Đang xử lý…"
              : `Đã xử lý ${formatElapsedVi(elapsedSeconds)}…`}
          </p>
        </div>
      </div>
    </div>
  );
}

/**
 * Hiển thị trạng thái xử lý bất đồng bộ kèm bộ đếm thời gian cho các tác vụ AI/PDF kéo dài.
 */
export function AiProgressBanner({
  active,
  title,
  description,
  startedAt = null,
}: AiProgressBannerProps) {
  if (!active) return null;
  return (
    <AiProgressBannerBody
      title={title}
      description={description}
      startedAt={startedAt}
    />
  );
}
