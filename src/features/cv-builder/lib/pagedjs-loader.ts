import type { Previewer } from "../../../../node_modules/pagedjs/dist/paged.esm.js";

export type PagedJsPreviewerInstance = InstanceType<typeof Previewer>;
export type PagedJsPreviewerConstructor = typeof Previewer;

let pagedJsRenderQueue: Promise<void> = Promise.resolve();

// Xếp hàng các lượt preview để hai Previewer không cùng sửa DOM/stylesheet toàn cục của Paged.js.
export function runPagedJsRender<T>(render: () => Promise<T>): Promise<T> {
  const result = pagedJsRenderQueue.then(render, render);
  pagedJsRenderQueue = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

// Nạp bundle ESM dựng sẵn để tránh Turbopack làm sai interop CommonJS của es5-ext.
export async function loadPagedJsPreviewer(): Promise<PagedJsPreviewerConstructor> {
  const { Previewer: bundledPreviewer } = await import(
    "../../../../node_modules/pagedjs/dist/paged.esm.js"
  );

  return bundledPreviewer;
}

// Sau khi phân trang xong, ngắt reflow nội bộ trước khi chuyển DOM sang khung có CSS/zoom khác.
export function freezePagedJsPreviewer(previewer: PagedJsPreviewerInstance): void {
  for (const page of previewer.chunker.pages) {
    page.removeListeners();
  }
}

// Ngắt observer của từng trang trước khi gỡ stylesheet để tránh callback resize trên DOM đã tháo.
export function cleanupPagedJsPreviewer(previewer: PagedJsPreviewerInstance): void {
  previewer.chunker.removePages();

  // Paged.js chỉ tạo styleEl sau khi bắt đầu xử lý stylesheet; có thể lỗi trước bước đó.
  if (previewer.polisher.styleEl) {
    previewer.polisher.destroy();
  }
}
