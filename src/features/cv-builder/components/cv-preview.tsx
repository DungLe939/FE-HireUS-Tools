"use client";

import { useEffect, useRef, useState } from "react";
import { CvTemplateSelector } from "@/features/cv-builder/components/cv-template-selector";
import { getCvTemplateDefinition } from "@/features/cv-builder/components/cv-template-registry";
import type { CvDocument, CvTemplateId } from "@/features/cv-builder/types/cv-document";
import type { CvTemplateCatalogItem } from "@/features/cv-builder/types/cv-record";
import {
  adjustCvPreviewScale,
  getCvPreviewScale,
  type CvPreviewZoomMode,
} from "@/features/cv-builder/lib/cv-preview-zoom";
import { cvBuilderMessages } from "@/features/cv-builder/i18n/vi";
import styles from "@/features/cv-builder/styles/cv-builder.module.css";

interface CvPreviewProps {
  document: CvDocument;
  selectedTemplate: CvTemplateId;
  templateCatalog?: Partial<Record<CvTemplateId, CvTemplateCatalogItem>>;
  onSelectTemplate: (template: CvTemplateId) => void;
  onOpenPrintPreview: () => void;
}

const A4_WIDTH_PX = (210 / 25.4) * 96;
const A4_HEIGHT_PX = (297 / 25.4) * 96;

interface PreviewMeasurements {
  viewportWidth: number;
  viewportHeight: number;
  pageWidth: number;
  pageHeight: number;
}

const initialMeasurements: PreviewMeasurements = {
  viewportWidth: 0,
  viewportHeight: 0,
  pageWidth: A4_WIDTH_PX,
  pageHeight: A4_HEIGHT_PX,
};

// Render cùng document trong canvas cuộn riêng và giữ mọi điều khiển trên toolbar cố định.
export function CvPreview({
  document,
  selectedTemplate,
  templateCatalog,
  onSelectTemplate,
  onOpenPrintPreview,
}: CvPreviewProps) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const [measurements, setMeasurements] =
    useState<PreviewMeasurements>(initialMeasurements);
  const [zoomMode, setZoomMode] = useState<CvPreviewZoomMode>("fit-width");
  const [manualScale, setManualScale] = useState(1);
  const copy = cvBuilderMessages.preview;
  const scale = getCvPreviewScale(zoomMode, measurements, manualScale);

  // Theo dõi kích thước canvas để Fit Width được tính lại khi đổi panel hoặc thay nội dung.
  useEffect(() => {
    const currentViewport = viewportRef.current;
    const currentPage = pageRef.current;

    if (!currentViewport || !currentPage) {
      return;
    }

    const viewport: HTMLDivElement = currentViewport;
    const page: HTMLDivElement = currentPage;
    let measurementFrame = 0;

    // Đo vùng hiển thị và trang A4 để phép Fit Width không làm tràn canvas.
    function measurePreview() {
      const viewportStyle = window.getComputedStyle(viewport);
      const viewportWidth = Math.max(
        0,
        viewport.clientWidth -
          Number.parseFloat(viewportStyle.paddingLeft) -
          Number.parseFloat(viewportStyle.paddingRight),
      );
      const viewportHeight = Math.max(
        0,
        viewport.clientHeight -
          Number.parseFloat(viewportStyle.paddingTop) -
          Number.parseFloat(viewportStyle.paddingBottom),
      );

      // Fit Width chỉ cần chiều rộng; chiều cao trang chỉ phục vụ vùng cuộn dọc.
      if (viewportWidth <= 0 || page.offsetWidth <= 0) {
        return;
      }

      const nextMeasurements: PreviewMeasurements = {
        viewportWidth,
        viewportHeight,
        pageWidth: page.offsetWidth,
        pageHeight: Math.max(page.offsetHeight, A4_HEIGHT_PX),
      };

      // Bỏ qua chênh lệch dưới một pixel để tránh state update lặp lại do làm tròn trình duyệt.
      setMeasurements((current) => {
        const unchanged = Object.keys(nextMeasurements).every((key) => {
          const measurementKey = key as keyof PreviewMeasurements;
          return Math.abs(
            current[measurementKey] - nextMeasurements[measurementKey],
          ) < 1;
        });

        return unchanged ? current : nextMeasurements;
      });
    }

    // Đợi browser hoàn tất một frame layout trước khi dùng kích thước cho công thức zoom.
    function scheduleMeasurement() {
      if (measurementFrame) {
        window.cancelAnimationFrame(measurementFrame);
      }

      measurementFrame = window.requestAnimationFrame(() => {
        measurementFrame = 0;
        measurePreview();
      });
    }

    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(scheduleMeasurement);
      observer.observe(viewport);
      observer.observe(page);

      return () => {
        observer.disconnect();
        if (measurementFrame) {
          window.cancelAnimationFrame(measurementFrame);
        }
      };
    }

    // Dự phòng cho trình duyệt chưa có ResizeObserver; luôn gỡ listener khi rời component.
    scheduleMeasurement();
    window.addEventListener("resize", scheduleMeasurement);
    return () => {
      window.removeEventListener("resize", scheduleMeasurement);
      if (measurementFrame) {
        window.cancelAnimationFrame(measurementFrame);
      }
    };
  }, []);

  // Chuyển sang zoom thủ công từ tỷ lệ đang nhìn thấy để nút cộng/trừ không nhảy mức bất ngờ.
  function adjustManualZoom(direction: -1 | 1) {
    setManualScale(adjustCvPreviewScale(scale, direction));
    setZoomMode("manual");
  }

  const PreviewTemplate = getCvTemplateDefinition(selectedTemplate).Component;

  return (
    <>
      <div className={styles.previewToolbar}>
        <CvTemplateSelector
          selectedTemplate={selectedTemplate}
          templateCatalog={templateCatalog}
          onSelect={onSelectTemplate}
        />
        <div
          className={styles.zoomControlGroup}
          role="group"
          aria-label={copy.zoomControlsLabel}
        >
          <button
            type="button"
            className={styles.zoomAdjustButton}
            aria-label={copy.zoomOut}
            disabled={scale <= 0.35}
            onClick={() => adjustManualZoom(-1)}
          >
            −
          </button>
          <output className={styles.zoomReadout} aria-live="polite">
            {Math.round(scale * 100)}%
          </output>
          <button
            type="button"
            className={styles.zoomAdjustButton}
            aria-label={copy.zoomIn}
            disabled={scale >= 1.5}
            onClick={() => adjustManualZoom(1)}
          >
            +
          </button>
          <button
            type="button"
            className={styles.fitWidthButton}
            aria-pressed={zoomMode === "fit-width"}
            aria-label={copy.fitWidth}
            title={copy.fitWidth}
            onClick={() => setZoomMode("fit-width")}
          >
            {copy.fitWidthShort}
          </button>
        </div>
        <button
          type="button"
          className={styles.printPreviewButton}
          aria-label={copy.openPrintPreview}
          title={copy.openPrintPreview}
          onClick={onOpenPrintPreview}
        >
          {copy.printShortLabel}
        </button>
      </div>

      <div className={styles.previewStage} ref={viewportRef}>
        <div
          className={styles.previewPageFrame}
          style={{
            width: measurements.pageWidth * scale,
            height: measurements.pageHeight * scale,
          }}
        >
          <div
            className={styles.previewScaledPage}
            ref={pageRef}
            style={{ transform: `scale(${scale})` }}
          >
            <PreviewTemplate document={document} />
          </div>
        </div>
      </div>
    </>
  );
}
