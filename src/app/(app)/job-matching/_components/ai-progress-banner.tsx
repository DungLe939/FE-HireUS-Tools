"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import s from "../job-matching.module.css";

interface AiProgressBannerProps {
  active: boolean;
  title: string;
  description: string;
}

// Thành phần bên trong chỉ mount khi đang xử lý để bộ đếm giây tự đặt lại từ 0 mỗi lần chạy.
function AiProgressBannerBody({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  // Đếm thời gian thực giúp người dùng yên tâm trong lúc chờ AI hoặc trích xuất PDF.
  useEffect(() => {
    const timer = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => {
      window.clearInterval(timer);
    };
  }, []);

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
          <p className={s.mutedText}>Đã xử lý {elapsedSeconds} giây…</p>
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
}: AiProgressBannerProps) {
  if (!active) return null;
  return <AiProgressBannerBody title={title} description={description} />;
}
