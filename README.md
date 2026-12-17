# HireUS Tools — Frontend

Chạy `npm ci` rồi `npm run dev` trong repo FE. Mở [trang chủ](http://localhost:3000/) hoặc [đăng nhập](http://localhost:3000/login). Dùng đúng hostname `localhost` từ lúc bắt đầu đến khi quay lại để trình duyệt gửi cookie PKCE.

## Email và mật khẩu

Tại [Tạo tài khoản](http://localhost:3000/login?mode=signup), nhập email, mật khẩu và nhập lại mật khẩu. Bật Email và cho phép đăng ký trong Supabase Auth. Nếu bật xác nhận email, hãy mở liên kết trong cùng trình duyệt đã đăng ký để callback PKCE tạo phiên. Nếu đã xác nhận trên thiết bị khác, quay lại trang đăng nhập và nhập email cùng mật khẩu. Khi tắt xác nhận, Supabase có thể cấp phiên ngay sau đăng ký.

## Cấu hình chung cho email và Google OAuth

Sao chép [.env.example](.env.example) thành `.env.local` cạnh `package.json` (hoặc tạo mới theo mẫu bên dưới; mẫu dự phòng sẵn `NEXT_PUBLIC_API_BASE_URL` ở cổng `3001` cho API backend) và khởi động lại Next.js sau khi thay đổi.

```dotenv
NEXT_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
SITE_URL=http://localhost:3000
```

- Chỉ dùng publishable key. Đặt Google Client Secret trong cấu hình provider Google của Supabase.
- Thêm `http://localhost:3000/auth/callback` vào Redirect URLs của Supabase. Google Cloud nhận callback của Supabase tại `https://<project-ref>.supabase.co/auth/v1/callback`.
- Khi triển khai, đặt `SITE_URL` thành origin HTTPS của frontend và thêm URL callback tương ứng vào Supabase.
- Sau khi xác thực, trang `/login` hiển thị email. Tải lại để kiểm tra phiên rồi chọn **Đăng xuất** để kết thúc phiên ở trình duyệt hiện tại. Thiếu cấu hình thì nút Google bị khóa.

Luồng theo `BE-HireUS-Tools/database/docs/google_oauth.md` tại `1ff37f6`. Nội dung bốn phân hệ theo PA02 trong `Docs-HireUS-Tools` tại `87117be`. Trang chủ giới thiệu các phân hệ, chưa có dashboard sau đăng nhập.

## Kiểm tra

Chạy `npm run lint`, `npx tsc --noEmit` và `npm run build`. Nếu vừa đổi nhánh và kiểu route Next.js còn cũ, khởi động dev server để Next tạo lại kiểu trong `.next/dev/types`.

Giao diện dùng Inter từ `@fontsource-variable/inter` và biểu tượng `lucide-react`. Hai gói `@supabase/ssr` và `@supabase/supabase-js` trong `package.json` hỗ trợ OAuth và quản lý phiên.
