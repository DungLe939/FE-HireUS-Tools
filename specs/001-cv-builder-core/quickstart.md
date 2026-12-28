# CV Builder — Current Candidate Quickstart

Tài liệu này thay hướng dẫn demo trước integration; bản trước được lưu trong GR-FE-03 evidence. Xem [README](../../README.md) và [CV/PDF guide](../../docs/cv-builder-pdf.md).

1. Tại candidate root, dùng npm ci khi chuẩn bị dependency sạch theo lockfile; cấu hình local từ .env.example mà không ghi đè .env.local đã có.
2. Chạy npm run dev và mở public landing /. Login/signup qua /login; sau authentication về safe deep link hoặc /dashboard. Guest không mở trực tiếp protected editor.
3. Mở /cv-builder/new; thay họ tên/email/URL và kiểm tra validation/live preview. Đổi template không đổi nội dung.
4. Nhấn Save để tạo CV qua Backend; mở /cv-builder/[id] sau khi server cấp UUID. Không có cam kết autosave. Conflict/error giữ draft.
5. Sao chép Achievement vào CV và kiểm tra snapshot độc lập; AI suggestion chỉ Apply/Dismiss/Undo theo trạng thái hợp lệ và không tự Save.
6. Xuất PDF dùng current draft/template qua Node Chromium handler; lỗi không mất CV. Không coi PDF local PASS là ATS/OS sandbox acceptance.

Các bước ghi Backend/database hoặc real AI cần môi trường/approval tương ứng. Unit/mock commands: npm run lint; npx tsc --noEmit --incremental false; npm test; npm run build. Không có script npm run test:e2e. Browser/fullstack/real OAuth evidence thuộc checkpoint riêng.
