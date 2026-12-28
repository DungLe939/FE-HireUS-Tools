# HireUS Tools — Frontend integration candidate

Ứng dụng Next.js App Router cho CV Builder, Achievement Library, SeekerBot, Job Matching/Skill Gap và Voice Mock Interview (VMI). Job Tracking là module riêng, chưa có source trong Frontend candidate này.

## Stack và cài đặt

Baseline lockfile: Next.js/eslint-config-next16.5.1, React/React DOM19.3.0, TypeScript5.9.3, Supabase SSR/client, CSS Modules, Inter, lucide-react, Vitest4.1.12 và playwright-core1.66.0. ESLint9.39.5 được giữ theo EXC-FE-ESLINT-001 đã duyệt, hết hạn25/01/2027 00:00+07; EOL risk vẫn mở. Xem [testing/deployment](docs/testing-deployment.md).

Dùng Node/npm tương thích installed package engines; environment kiểm tra baseline là Node24.15.0/npm11.12.1. Chạy từ thư mục Frontend candidate đã được cấp phép:

```powershell
# Cài đúng lockfile khi chuẩn bị môi trường, không dùng force hoặc legacy peer overrides.
npm ci
# Tạo cấu hình local từ template; tự nhập public settings bằng cơ chế quản lý cấu hình của bạn.
if (-not (Test-Path -LiteralPath '.env.local')) { Copy-Item .env.example .env.local }
# Khởi động development server sau khi cấu hình đúng Supabase và Backend.
npm run dev
```

Không ghi đè .env.local đã có. NEXT_PUBLIC_* được đóng vào browser bundle tại build; chỉ chứa public URL/publishable key. Không đặt Supabase service-role, database, Google Client Secret hoặc AI keys trong Frontend. Xem [.env.example](.env.example) và [kiến trúc/auth/API](docs/architecture-api.md).

## Routes và authentication

| URL | Ownership / boundary |
| --- | --- |
| / | Public landing, route group(public) |
| /login | Một entry point cho login/signup/email/Google OAuth |
| /auth/callback | Supabase PKCE code exchange, safe redirect |
| /dashboard | Protected App Shell home |
| /cv-builder, /cv-builder/new, /cv-builder/[id] | Protected CV list/editor |
| /job-matching | Protected Job Matching/Skill Gap |
| /vmi và /vmi/[sessionId]/{mic-check,room,report} | Protected VMI |
| POST /api/cv-builder/export-pdf | Node handler tự auth + same-origin |
| GET/POST /api/vmi/[...path] | BFF tự auth; POST cùng origin |

Sau authentication, safe deep link thuộc allowlist được giữ cả pathname/query; mặc định /dashboard. Signup chưa có authenticated session vẫn cần xác nhận email. Cấu hình Supabase Redirect URLs cho origin Frontend + /auth/callback; SITE_URL phải là origin tin cậy, dùng nhất quán hostname trong PKCE flow. Google OAuth mới source/mock verified, chưa real-provider acceptance.

## Backend dependency và features

CV/Profile/Achievement/SeekerBot và Job Matching gọi NestJS bằng Bearer access token; NEXT_PUBLIC_API_BASE_URL mặc định localhost:3001. Backend sở hữu contracts và dữ liệu; Frontend auth/Proxy không thay authorization Backend. VMI đi qua BFF cùng origin, ưu tiên BACKEND_URL rồi VMI_BACKEND_URL, public API base và fallback127.0.0.1:3001. Không khởi tạo/sync database hoặc sửa Backend để chạy Frontend.

CV creation/edit/preview/template/save, Achievement snapshot và SeekerBot explicit review được mô tả trong [CV/PDF guide](docs/cv-builder-pdf.md). **Save là thao tác tường minh**, không hứa autosave. Account epoch loại stale responses khi logout/account switch; lỗi Backend không được báo thành lưu thành công hoặc fallback dữ liệu demo cho tài khoản đã đăng nhập.

Job Matching hiện thực dùng create-analysis một bước, retry, history và Skill Gap. **Gap còn mở:** PA02 FR-JM-11 yêu cầu xác nhận extraction trước scoring, trong khi Backend contract/source ghi bỏ cổng xác nhận; cần Dũng/Tech Lead đối chiếu nguồn phê duyệt. Tài liệu này mô tả implementation, không sửa yêu cầu PA02 để hợp thức hóa gap. Job Matching không phải Job Tracking.

VMI UI và BFF được bảo toàn; production fail-closed/owner isolation phải được kiểm chứng ở Backend checkpoint riêng. Không có Frontend workaround cho PostgreSQL/VMI blockers.

## PDF và kiểm tra

PDF production path là server-side Playwright Chromium qua POST /api/cv-builder/export-pdf; cần Chromium executable ở server và traced font/CSS assets. Không dùng html2canvas/jsPDF raster helper làm đường export production. Sandbox được requested, OS enforcement chưa independently verified; ATS compatibility đầy đủ chưa được chứng minh.

```powershell
# Chạy lint, strict types và toàn bộ Vitest trong candidate.
npm run lint
npx tsc --noEmit --incremental false
npm test
# Build trước khi chạy Next production server local.
npm run build
npm run start
```

Không có script npm run test:e2e trong manifest. Browser smoke/PDF runtime evidence là checkpoint riêng, không suy từ build/test PASS. Real scripts có thể ghi dữ liệu và chỉ chạy với approval/môi trường cô lập; xem [testing/deployment](docs/testing-deployment.md).

## Nguồn và giới hạn

[PROJECT_SOURCES.md](PROJECT_SOURCES.md) phân loại PA01 context, PA02 v1.1 business requirements, PA03 design, PA04 evidence. ADRs GR-FE-01.2A.1/1.2B giữ public root/unified auth/App Shell. [SESSION_HANDOFF.md](SESSION_HANDOFF.md) và core specs giữ lịch sử, không thay current candidate verification.

OPEN: real OAuth, real fullstack/cross-user runtime isolation, Backend/VMI production security, OS Chromium sandbox, Job Tracking independent verification, supported ESLint upgrade và requirement gap Job Matching nêu trên. Candidate này chưa được nghiệm thu production release.
