export type CvPreviewZoomMode = "fit-page" | "fit-width" | "manual";

export interface CvPreviewDimensions {
  viewportWidth: number;
  viewportHeight: number;
  pageWidth: number;
}

export const CV_PREVIEW_MIN_ZOOM = 0.35;
export const CV_PREVIEW_MAX_ZOOM = 1.5;
export const CV_PREVIEW_ZOOM_STEP = 0.1;

// Tính tỷ lệ từ kích thước A4 và vùng nhìn thấy mà không đổi document hay kiểu chữ.
export function getCvPreviewScale(
  mode: CvPreviewZoomMode,
  dimensions: CvPreviewDimensions,
  manualScale: number,
): number {
  const { viewportWidth, viewportHeight, pageWidth } = dimensions;

  if (mode === "manual") {
    return Math.min(CV_PREVIEW_MAX_ZOOM, Math.max(CV_PREVIEW_MIN_ZOOM, manualScale));
  }

  if (viewportWidth <= 0 || pageWidth <= 0) {
    return 1;
  }

  const fitWidthScale = Math.min(1, viewportWidth / pageWidth);

  if (mode === "fit-width") {
    return fitWidthScale;
  }

  // Fit Page cần chiều cao; trước khi layout ổn định, giữ tỷ lệ mặc định.
  if (viewportHeight <= 0) {
    return 1;
  }

  // Tỷ lệ chiều cao giấy A4 là 297/210; chiều cao nội dung dài không làm Fit Page thu nhỏ cả CV.
  const a4Height = pageWidth * (297 / 210);
  return Math.min(fitWidthScale, viewportHeight / a4Height);
}

// Điều chỉnh zoom thủ công theo nấc 10%, giới hạn để bản xem trước vẫn thao tác được.
export function adjustCvPreviewScale(currentScale: number, direction: -1 | 1): number {
  const adjustedScale = currentScale + direction * CV_PREVIEW_ZOOM_STEP;
  const boundedScale = Math.min(
    CV_PREVIEW_MAX_ZOOM,
    Math.max(CV_PREVIEW_MIN_ZOOM, adjustedScale),
  );

  return Number(boundedScale.toFixed(2));
}
