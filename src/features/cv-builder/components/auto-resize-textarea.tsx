"use client";

import { useEffect, useLayoutEffect, useRef, type TextareaHTMLAttributes } from "react";

interface AutoResizeTextareaProps
  extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "onChange" | "value"> {
  value: string;
  onValueChange: (value: string) => void;
}

/** Đặt chiều cao theo nội dung hiện tại để không cắt dòng và không tạo cuộn trong textarea. */
export function resizeTextAreaToFit(textarea: HTMLTextAreaElement): void {
  textarea.style.height = "auto";
  textarea.style.overflowY = "hidden";
  const borderHeight = Math.max(0, textarea.offsetHeight - textarea.clientHeight);
  textarea.style.height = `${textarea.scrollHeight + borderHeight}px`;
}

/** Tự co giãn khi value đổi và tính lại khi cột chứa thay đổi chiều rộng. */
export function AutoResizeTextarea({
  value,
  onValueChange,
  ...textareaProps
}: AutoResizeTextareaProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  // Đồng bộ với dữ liệu khởi tạo, nội dung mới và thao tác xóa để chiều cao tăng hoặc giảm đúng.
  useLayoutEffect(() => {
    if (textareaRef.current) {
      resizeTextAreaToFit(textareaRef.current);
    }
  }, [value, textareaProps.rows]);

  // Theo dõi riêng chiều rộng cột; thay đổi chiều cao của textarea không kích hoạt resize lặp.
  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) {
      return;
    }

    const observedElement = textarea.parentElement ?? textarea;
    let previousWidth = observedElement.getBoundingClientRect().width;
    let animationFrame = 0;
    const resizeAfterWidthChange = (nextWidth: number) => {
      if (Math.abs(nextWidth - previousWidth) < 0.5) {
        return;
      }
      previousWidth = nextWidth;
      window.cancelAnimationFrame(animationFrame);
      animationFrame = window.requestAnimationFrame(() => {
        if (textarea.isConnected) {
          resizeTextAreaToFit(textarea);
        }
      });
    };

    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver((entries) => {
        const width = entries[0]?.contentRect.width;
        if (width !== undefined) {
          resizeAfterWidthChange(width);
        }
      });
      observer.observe(observedElement);
      return () => {
        observer.disconnect();
        window.cancelAnimationFrame(animationFrame);
      };
    }

    const handleWindowResize = () => {
      resizeAfterWidthChange(observedElement.getBoundingClientRect().width);
    };
    window.addEventListener("resize", handleWindowResize);
    return () => {
      window.removeEventListener("resize", handleWindowResize);
      window.cancelAnimationFrame(animationFrame);
    };
  }, []);

  return (
    <textarea
      {...textareaProps}
      ref={textareaRef}
      value={value}
      onChange={(event) => onValueChange(event.currentTarget.value)}
    />
  );
}
