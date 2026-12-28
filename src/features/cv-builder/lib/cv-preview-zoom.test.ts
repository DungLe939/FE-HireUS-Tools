import { describe, expect, it } from "vitest";
import {
  adjustCvPreviewScale,
  CV_PREVIEW_MAX_ZOOM,
  CV_PREVIEW_MIN_ZOOM,
  getCvPreviewScale,
} from "@/features/cv-builder/lib/cv-preview-zoom";

describe("CV Preview zoom", () => {
  // Xác nhận Fit Page dùng cả chiều rộng lẫn chiều cao của một trang A4.
  it("chọn tỷ lệ nhỏ hơn để toàn bộ một trang A4 vừa vùng xem", () => {
    const scale = getCvPreviewScale(
      "fit-page",
      { viewportWidth: 500, viewportHeight: 500, pageWidth: 800 },
      1,
    );

    expect(scale).toBeCloseTo(500 / (800 * (297 / 210)), 5);
  });

  // Xác nhận Fit Width chỉ dựa vào chiều rộng và không ép CV dài thành một trang.
  it("Fit Width chỉ thu theo bề ngang trang A4", () => {
    const scale = getCvPreviewScale(
      "fit-width",
      { viewportWidth: 500, viewportHeight: 100, pageWidth: 800 },
      1,
    );

    expect(scale).toBe(0.625);
  });

  // Fit Width vẫn tính đúng khi panel chưa có chiều cao do flex layout chưa hoàn tất.
  it("Fit Width không phụ thuộc chiều cao viewport", () => {
    const scale = getCvPreviewScale(
      "fit-width",
      { viewportWidth: 680, viewportHeight: 0, pageWidth: 800 },
      1,
    );

    expect(scale).toBe(0.85);
  });

  // Xác nhận hai chế độ vừa khung không phóng lớn trang vượt quá kích thước logic.
  it("không phóng lớn trong Fit Page hoặc Fit Width", () => {
    const dimensions = {
      viewportWidth: 1400,
      viewportHeight: 1400,
      pageWidth: 800,
    };

    expect(getCvPreviewScale("fit-page", dimensions, 1)).toBe(1);
    expect(getCvPreviewScale("fit-width", dimensions, 1)).toBe(1);
  });

  // Xác nhận không dùng viewport rỗng để tạo tỷ lệ nhỏ bất thường trước khi layout ổn định.
  it("giữ tỷ lệ mặc định khi viewport chưa có kích thước khả dụng", () => {
    expect(
      getCvPreviewScale(
        "fit-page",
        { viewportWidth: 500, viewportHeight: 0, pageWidth: 800 },
        1,
      ),
    ).toBe(1);
    expect(
      getCvPreviewScale(
        "fit-width",
        { viewportWidth: 0, viewportHeight: 400, pageWidth: 800 },
        1,
      ),
    ).toBe(1);
  });

  // Xác nhận cùng chế độ Fit Page được tính lại từ kích thước viewport mới.
  it("tính lại tỷ lệ Fit Page sau khi viewport đổi kích thước", () => {
    const beforeResize = getCvPreviewScale(
      "fit-page",
      { viewportWidth: 800, viewportHeight: 1200, pageWidth: 800 },
      1,
    );
    const afterResize = getCvPreviewScale(
      "fit-page",
      { viewportWidth: 400, viewportHeight: 600, pageWidth: 800 },
      1,
    );

    expect(beforeResize).toBe(1);
    expect(afterResize).toBe(0.5);
  });

  // Xác nhận zoom thủ công được giới hạn trong khoảng dễ thao tác.
  it("giữ zoom thủ công trong khoảng cho phép", () => {
    expect(getCvPreviewScale("manual", { viewportWidth: 0, viewportHeight: 0, pageWidth: 0 }, 0.1))
      .toBe(CV_PREVIEW_MIN_ZOOM);
    expect(getCvPreviewScale("manual", { viewportWidth: 0, viewportHeight: 0, pageWidth: 0 }, 2))
      .toBe(CV_PREVIEW_MAX_ZOOM);
  });

  // Xác nhận mỗi lần bấm nút zoom thay đổi 10% và không vượt giới hạn.
  it("điều chỉnh zoom theo nấc 10%", () => {
    expect(adjustCvPreviewScale(1, 1)).toBe(1.1);
    expect(adjustCvPreviewScale(CV_PREVIEW_MAX_ZOOM, 1)).toBe(CV_PREVIEW_MAX_ZOOM);
    expect(adjustCvPreviewScale(CV_PREVIEW_MIN_ZOOM, -1)).toBe(CV_PREVIEW_MIN_ZOOM);
  });
});
