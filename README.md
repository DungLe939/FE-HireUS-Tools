# HireUS Frontend

Ứng dụng Frontend dùng Next.js App Router, React, TypeScript và CSS Modules. Route `/` chuyển đến `/cv-builder`.

## Chạy ứng dụng

- Cài dependency từ lockfile bằng `npm ci` khi chưa có `node_modules`.
- Khởi động bằng `npm run dev`.
- Mở `http://localhost:3000`.

CV Builder mặc định bắt đầu với CV trống và cho phép chọn thêm CV ví dụ để chỉnh sửa. Dữ liệu ví dụ không lấy từ Profile. Nội dung chỉ tồn tại trong React state; tải lại trang sẽ xóa thay đổi. Khi thay nguồn khởi tạo có dữ liệu, ứng dụng yêu cầu xác nhận. Trình duyệt cảnh báo trước thao tác rời trang đầy đủ khi bản nháp đã đổi. SeekerBot có thể gọi Backend local trong development; Profile, Save/Open và auto-save chưa thuộc Frontend flow hiện tại.

## Kiểm tra

- `npm run lint` chạy ESLint.
- `npx tsc --noEmit` kiểm tra TypeScript.
- `npm test` chạy unit test bằng Vitest cho model trống, thao tác danh sách bất biến, validation, dữ liệu preview, template và dirty state.
- `npm run build` tạo bản production.

Vitest là dev dependency vì Frontend chưa có test runner. Không thêm môi trường DOM hoặc thư viện test UI; thao tác tương tác trên trình duyệt vẫn cần kiểm tra thủ công.

## Print Preview

Print Preview tải Paged.js khi người dùng mở chế độ này để phân trang HTML của template thành các trang A4 và báo đúng số trang. Nó nhận cùng `CvDocument` và template đã chọn trong workspace. Nút Xuất PDF dùng `html2canvas` để kết xuất từng trang và `jsPDF` để tạo, tải tệp trực tiếp; luồng này không mở hộp thoại in của trình duyệt. Hai thư viện chỉ được tải khi người dùng yêu cầu xuất. Các trang PDF hiện là ảnh raster nên văn bản trong file chưa thể chọn hoặc tìm kiếm. Type declaration tối thiểu của Paged.js nằm tại `src/types/pagedjs.d.ts`.

## SeekerBot

Composer SeekerBot nhận một dòng yêu cầu và tự suy ra mục CV phù hợp. Kết quả được hiển thị để xem trước; CV chỉ thay đổi khi người dùng nhấn **Áp dụng gợi ý vào CV**. Sau đó có thể hoàn tác thay đổi gần nhất nếu mục đó chưa được sửa tiếp. Khung chỉ hiển thị trạng thái xử lý, hướng dẫn trả về và nội dung trước/sau; không hiển thị suy luận nội bộ của mô hình. Trong development, tạo `.env.local` từ `.env.example`, đặt `NEXT_PUBLIC_API_BASE_URL=http://localhost:3001` và `NEXT_PUBLIC_SEEKERBOT_MODE=backend`, rồi khởi động lại Next.js. Khi đã đăng nhập Supabase Auth, adapter SeekerBot tự đính kèm `Authorization: Bearer <access_token>` (và refresh token 1 lần nếu nhận `401`). API key AI chỉ nằm trong Backend `.env`; lỗi Backend không tự chuyển sang dữ liệu demo.

## Xác thực Supabase & Lưu CV theo tài khoản (Stage 9.5A–9.5B)

- **Biến môi trường công khai (`.env.local`, sao chép từ `.env.example`):**
  - `NEXT_PUBLIC_API_BASE_URL=http://localhost:3001`
  - `NEXT_PUBLIC_SUPABASE_URL=https://vnweiekdhponsnfwgurk.supabase.co`
  - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=...` (chỉ dùng Publishable Key của cùng project với Backend; tuyệt đối không đặt `service_role`, secret key hay mật khẩu DB ở Frontend).
- **Routes & Session:**
  - `/login` hỗ trợ đăng nhập Email/Password và Google OAuth PKCE qua `/auth/callback`.
  - `src/proxy.ts` (theo chuẩn Next.js 16 `proxy`) làm mới cookie phiên Supabase qua `@supabase/ssr`; trong `next build` / production, các route `/cv-builder` chưa đăng nhập sẽ chuyển hướng sang `/login?next=...`.
- **Chế độ lưu dữ liệu:**
  - Khi đã đăng nhập (`authenticated`), CV Dashboard, Workspace và Profile Auto-fill (`GET /api/v1/me/profile`) dùng trực tiếp Backend API (`http://localhost:3001/api/v1/cvs`, `/api/v1/cv-templates`), giữ nguyên chuỗi `updatedAt` có microsecond từ PostgreSQL và xử lý xung đột `409 CV_REVISION_CONFLICT` mà không tự ghi đè hay fallback về `localStorage` / Profile fixture.
  - Khi đăng xuất hoặc chuyển sang tài khoản khác, dữ liệu CV cũ trong state UI được dọn sạch ngay lập tức; khi phiên hết hạn (`401`), bản nháp đang chỉnh sửa vẫn được giữ để người dùng đăng nhập lại và lưu tiếp.
  - `Development Storage` chỉ hoạt động khi chưa đăng nhập trong `NODE_ENV=development` và người dùng bật opt-in thủ công.
- **Kiểm thử trình duyệt thật (`scripts/verify-tc-cv-01-real.mjs`):**
  - Mặc định không tự chạy ghi dữ liệu thật; chỉ chạy sau khi database owner áp dụng migration `003` và `004` trên Supabase remote:
    ```powershell
    $env:TC_CV_01_ALLOW_REAL_RUN = "true"
    node scripts/verify-tc-cv-01-real.mjs
    ```
