# HireUS Tools — Frontend

Chạy `npm ci` rồi `npm run dev` trong repo FE. Mở [trang chủ](http://localhost:3000/) hoặc [đăng nhập](http://localhost:3000/login). Dùng đúng hostname `localhost` từ lúc bắt đầu đến khi quay lại để trình duyệt gửi cookie PKCE.

## Cấu trúc thư mục `src/`

- `src/app/(public)/`: các trang công khai (`/` và `/login`), dùng chung `public.module.css`, `_components/public-ui.tsx` và `_content/vi.ts`.
- `src/app/(app)/`: route group cho các phân hệ sau đăng nhập, có `layout.tsx` chung kiểm tra phiên Supabase bằng `auth.getUser()` và bọc khung `AppShell` (Icon Rail 72px theo `frontend/.agents/rules/ui_context.md`).
- `src/app/(app)/dashboard/`: trang bảng điều khiển tổng quan sau đăng nhập (`/dashboard`).
- `src/app/(app)/job-matching/`: phân hệ Đối chiếu kỹ năng & Skill Gap (`/job-matching`) theo luồng 3 bước (chọn CV/JD → chấm điểm thẳng kèm chặn lệch chuyên môn `BR-JM-01` → hướng cải thiện Skill Gap), tiêu thụ hợp đồng `backend/contracts/job-matching.openapi.yaml` (`v0.2.0`). Hỗ trợ công thức chấm nhị phân `2.0.0` (đồng trọng số, bỏ trần `79%`, vẫn đọc tương thích phiên `1.0.0` cũ), khung đối chiếu nguồn CV/PDF/JD có tô sáng bằng chứng (`source-evidence-viewer.tsx`), mô tả yêu cầu tiếng Việt ngắn gọn (`requirement-display.ts`) và lớp bộ nhớ đệm SWR theo tài khoản (`job-matching-cache.ts`).
- `src/app/(app)/vmi/`: phân hệ Luyện phỏng vấn giọng nói (`/vmi`, `/vmi/[sessionId]/mic-check`, `/vmi/[sessionId]/room`, `/vmi/[sessionId]/report`) theo luồng thuần giọng nói chuẩn `ui_context.md` (Quả cầu nhiệt HireUS, nút đỏ REC, đồng bộ TTS – văn bản, phát song song câu đệm từ Supabase Storage, chỉ hiển thị bản chép Qwen cuối ở trang báo cáo), gọi Backend qua BFF proxy `src/app/api/vmi/[...path]/route.ts` bám sát `backend/contracts/vmi.openapi.yaml` (`v0.10.0`).
- `src/app/auth/callback/route.ts`: xử lý callback PKCE cho Google OAuth và liên kết xác nhận email, sau đó chuyển hướng về `/` khi thành công hoặc `/login?error=oauth` khi lỗi.
- `src/components/job-matching/`: `JobMatchingTasksProvider` quản lý hàng xử lý nền xuyên trang, bộ đếm badge trên Icon Rail và khay thông báo nổi.
- `src/components/shell/`: khung App Shell và thanh điều hướng Icon Rail dùng chung.
- `src/lib/supabase/`: cấu hình (`config.ts`), client server (`server.ts`), client trình duyệt (`browser.ts`) và action đăng xuất dùng chung (`actions.ts`).
- `src/lib/api/backend-client.ts`: HTTP client gọi NestJS backend theo `NEXT_PUBLIC_API_BASE_URL` và tự đính kèm `Authorization: Bearer <token>`.
- `src/proxy.ts`: làm mới cookie phiên Supabase cho các route trang chủ, đăng nhập và khu vực ứng dụng.

## Email và mật khẩu

Tại [Tạo tài khoản](http://localhost:3000/login?mode=signup), nhập email, mật khẩu và nhập lại mật khẩu. Bật Email và cho phép đăng ký trong Supabase Auth. Nếu bật xác nhận email, hãy mở liên kết trong cùng trình duyệt đã đăng ký để callback PKCE tạo phiên và đưa về trang chủ `/`. Nếu đã xác nhận trên thiết bị khác, chọn **Quay lại đăng nhập** và nhập email cùng mật khẩu. Khi tắt xác nhận, Supabase có thể cấp phiên ngay sau đăng ký và chuyển thẳng về `/`.

## Cấu hình chung cho email, Google OAuth và Backend API

Sao chép [.env.example](.env.example) thành `.env.local` cạnh `package.json` và khởi động lại Next.js sau khi thay đổi.

```dotenv
NEXT_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
SITE_URL=http://localhost:3000
NEXT_PUBLIC_API_BASE_URL=http://localhost:3001
```

- Chỉ dùng publishable key. Đặt Google Client Secret trong cấu hình provider Google của Supabase.
- Thêm `http://localhost:3000/auth/callback` vào Redirect URLs của Supabase. Google Cloud nhận callback của Supabase tại `https://<project-ref>.supabase.co/auth/v1/callback`.
- Origin dùng cho OAuth ưu tiên `SITE_URL` ở server, có fallback sang `NEXT_PUBLIC_APP_URL` rồi `http://localhost:3000`. Khi triển khai, đặt `SITE_URL` thành origin HTTPS của frontend và thêm URL callback tương ứng vào Supabase.
- Sau khi xác thực thành công (Google OAuth hoặc email/mật khẩu), trình duyệt tự chuyển hướng về trang chủ `/` và hiển thị tài khoản cùng nút **Đăng xuất** trên thanh đầu trang. Có thể mở `/login` để xem trạng thái phiên hoặc đăng xuất. Thiếu cấu hình Supabase thì toàn bộ biểu mẫu và nút Google đều bị khóa.

Luồng theo `BE-HireUS-Tools/database/docs/google_oauth.md` tại `1ff37f6`. Nội dung bốn phân hệ theo PA02 trong `Docs-HireUS-Tools` tại `87117be`.

## Kiểm tra

Chạy `npx next typegen`, `npm run lint`, `npx tsc --noEmit` và `npm run build` trong thư mục `frontend/`.

Giao diện dùng Inter từ `@fontsource-variable/inter` và biểu tượng `lucide-react`. Hai gói `@supabase/ssr` và `@supabase/supabase-js` trong `package.json` hỗ trợ OAuth và quản lý phiên.
