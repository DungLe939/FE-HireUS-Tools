# HireUS Frontend

Giao diện Next.js (App Router, React 19, TypeScript strict, CSS Modules) cho hệ thống **HireUS Tools**, tuân thủ quy chuẩn thiết kế [ui_context.md](.agents/rules/ui_context.md).

## Chạy thử cục bộ (cùng Backend VMI)

1. Cài đặt thư viện:

   ```bash
   npm ci
   ```

2. Sao chép [.env.example](.env.example) thành `.env.local` và đặt đúng cổng máy chủ NestJS (mặc định `3001`):

   ```bash
   cp .env.example .env.local
   ```

3. Khởi chạy Backend VMI ở cổng `3001` (từ thư mục `../backend`):

   ```bash
   PORT=3001 ./scripts/start-vmi-local.sh --no-testbed
   ```

4. Khởi chạy Frontend Next.js ở cổng `3000` (từ thư mục `frontend/`):

   ```bash
   npm run dev
   ```

5. Mở trình duyệt tại `http://localhost:3000/vmi` để trải nghiệm trọn bộ 4 màn hình VMI:
   - `/vmi` — Thiết lập buổi phỏng vấn (`VMI-F01`) và Lịch sử phiên (`VMI-F06`).
   - `/vmi/[sessionId]/mic-check` — Kiểm tra microphone real-time và âm thanh mẫu (`VMI-F02`).
   - `/vmi/[sessionId]/room` — Phòng phỏng vấn giọng nói thuần: đồng bộ phát TTS với hiển thị câu hỏi, giữ đúng micro đã chọn, tự động xử lý và chuyển câu ngay khi dừng ghi âm, cùng cơ chế khôi phục khi AI lỗi (`VMI-F03`).
   - `/vmi/[sessionId]/report` — Đánh giá, chấm điểm 50/30/20, phân loại và toàn văn hội thoại (`VMI-F04`, `VMI-F05`).

## Kiểm tra chất lượng

```bash
npm run lint
npx tsc --noEmit
npm run build
```
