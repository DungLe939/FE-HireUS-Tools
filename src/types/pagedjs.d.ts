// Khai báo API của bundle ESM cài kèm Paged.js vì package chưa công bố TypeScript types.
declare module "*node_modules/pagedjs/dist/paged.esm.js" {
  export interface PagedPreviewFlow {
    total: number;
  }

  export type PagedInlineStylesheet = Readonly<Record<string, string>>;

  export class Previewer {
    readonly chunker: {
      // Mỗi trang có observer nội bộ; Print Preview là ảnh chụp cố định sau khi render.
      pages: Array<{ removeListeners(): void }>;
      removePages(): void;
    };
    readonly polisher: {
      styleEl?: HTMLStyleElement;
      destroy(): void;
    };
    constructor(options?: Record<string, unknown>);
    preview(
      content: HTMLElement | DocumentFragment | string,
      stylesheets?: Array<string | PagedInlineStylesheet>,
      renderTo?: HTMLElement | string,
    ): Promise<PagedPreviewFlow>;
  }
}
