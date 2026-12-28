# Nguồn gốc & Giấy phép bộ phông chữ Inter Static TTF (`assets/fonts/inter/`)

- **Tên họ phông chữ:** Inter
- **Phiên bản:** `v4.1` (bản phát hành chính thức của tác giả Rasmus Andersson)
- **Nguồn tải hợp lệ:** `https://github.com/rsms/inter/releases/download/v4.1/Inter-4.1.zip` (từ kho mã nguồn chính thức `rsms/inter`, trích xuất trong thư mục `extras/ttf/`)
- **Giấy phép:** **SIL Open Font License, Version 1.1** (xem tệp [`LICENSE.txt`](./LICENSE.txt) đi kèm nguyên văn trong cùng thư mục).
- **Lý do đóng gói bộ Static TTF hợp nhất:**
  - Bộ `.woff2` từ `next/font/google` trong `.next/static` là variable font tách 7 mảnh theo `unicode-range` (`vietnamese` tách khỏi `latin`), khiến Chromium Print Engine phát sinh Type3 fonts và làm `pypdf` chèn khoảng trắng giữa ký tự tiếng Việt có dấu.
  - 4 tệp static TrueType hợp nhất dưới đây chứa **đầy đủ glyph Latin và tiếng Việt (`74/74` ký tự tổ hợp kiểm chứng + đầy đủ dấu thanh) trong cùng một tệp** và **không có bảng variable `fvar`**, giúp Chromium nhúng TrueType/CIDFont chuẩn xác.

## Danh sách tệp đóng gói & ánh xạ CSS trong CV Templates

Kiểm tra thực tế tại [`cv-templates.module.css`](../../../src/features/cv-builder/styles/cv-templates.module.css): 3 mẫu CV sử dụng các trọng số `400` (`normal`, `italic`), `500` (`normal`) và `600` (`normal`).

| Tệp phông chữ | `font-weight` | `font-style` | Kích thước (bytes) | `fvar` | Tiếng Việt (`74` mẫu) | SHA-256 |
| --- | :---: | :---: | ---: | :---: | :---: | --- |
| `Inter-Regular.ttf` | `400` | `normal` | `411.640` | Không | `74/74` | `40d692fce188e4471e2b3cba937be967878f631ad3ebbbdcd587687c7ebe0c82` |
| `Inter-Italic.ttf` | `400` | `italic` | `417.388` | Không | `74/74` | `bbc051dd204b5019a1aa0bc0ae2aa8a05ab13e7a3f979fa357631dc7feb6833a` |
| `Inter-Medium.ttf` | `500` | `normal` | `417.300` | Không | `74/74` | `97ad806f526e41546d46365bb3a393145f75b7b1568913db74549ad8b8dba872` |
| `Inter-SemiBold.ttf` | `600` | `normal` | `419.744` | Không | `74/74` | `78a843fade9d4612a5567302fb595b56976eb5fcebf4fea5a5912d638bafcde3` |
