# Kiến trúc, authentication và API boundaries

## Ownership theo source

Route groups(public)/(app) không thêm URL segment. RootLayout trong src/app/layout.tsx compose AuthProvider ngoài JobMatchingTasksProvider. AppGroupLayout trong src/app/(app)/layout.tsx gọi server auth và render AppShell; public landing/login nằm ngoài shell. Ba CV routes giữ URL khi chuyển vào(app).

Browser Supabase client dùng client flows; server client tạo theo request/cookies cho actions/handlers. Proxy refresh cookie và redirect protected page tới unified /login; API handler không được dựa vào Proxy/layout để xác thực. Không có route /signup riêng: signup là mode trong /login.

sanitizePostLoginPath chỉ nhận internal roots /dashboard,/cv-builder,/job-matching,/vmi; giữ query hợp lệ và từ chối external/protocol-relative/encoded separators/malformed/duplicate next/redirect loops. Email actions, signup/Google initiation và callback dùng chung rule. Default /dashboard; signup không có session vẫn cần confirmation. OAuth cancellation/exchange failure về /login?error=oauth.

Account epoch, token coordinator và authenticated-fetch bảo vệ CV/Achievement/SeekerBot stale responses. JobMatchingTasksProvider giữ background task trong cùng epoch và dọn khi account đổi. Browser/backend-client và VMI API client là consumer paths khác, không giả định tất cả dùng cùng retry/coordinator. Backend vẫn xác minh quyền mỗi request; không ghi access token vào docs/log.

## API ownership và consumer map

Backend là contract owner, không tạo OpenAPI nguồn thứ hai trong Frontend. [contracts/README.md](../contracts/README.md) liệt kê authoritative files và consumer paths.

| Feature | Consumer | API/source contract |
| --- | --- | --- |
| CV/templates | src/features/cv-builder/lib/cv-http-repository.ts | /api/v1/cvs và /api/v1/cv-templates; cv-v1.md |
| Profile autofill | cv-profile-http-adapter.ts | GET /api/v1/me/profile; auth-profile-v1.md |
| Achievement/GitHub import | achievement-http-repository.ts | /api/v1/achievements; achievements-v1.md |
| SeekerBot | cv-ai-assistant-http-adapter.ts | Backend contract seekerbot-v1.md; key/provider phía server |
| Job Matching | src/app/(app)/job-matching/_lib/job-matching-api.ts | /job-matching/cvs và /analyses, retry, skill-gap; job-matching.openapi.yaml |
| VMI | src/lib/vmi/api-client.ts → Next BFF | /api/vmi/* → Backend /vmi/*; vmi.openapi.yaml |
| PDF | cv-pdf-export.ts → Next Node handler | POST /api/cv-builder/export-pdf; không gọi Nest PDF endpoint |

VMI BFF lấy token từ serverAccessToken đã getUser/so session user; thay browser Authorization, chỉ cho mock identity trong NODE_ENV=test. POST kiểm tra Origin/Referer/Sec-Fetch-Site theo configured origin, không thêm PATCH/DELETE. Response upstream status/body được giữ theo handler; lỗi mạng được chuẩn hóa. Source/mock PASS không chứng minh direct Backend endpoint production security.

Job Matching client gửi FormData file/cvFile/jdFile/uploadedCvId/jdText/title/company/persistenceMode theo từng operation, Bearer token từ session. Confirmation endpoint không tồn tại trong current controller/client. PA02 FR-JM-11 vẫn là nguồn yêu cầu; note17/12 trong Backend OpenAPI cần owner cung cấp approval/provenance phù hợp. Không thay behavior ở tài liệu này.

## Configuration và deployment

Browser NEXT_PUBLIC_API_BASE_URL phải truy cập được từ browser; server-only BACKEND_URL/VMI_BACKEND_URL có thể khác trong mạng triển khai. SITE_URL là canonical origin dùng OAuth và BFF origin checks; NEXT_PUBLIC_APP_URL là fallback. Supabase URL/publishable key là public config, service-role/database/AI secrets chỉ ở Backend.

HIREUS_NEXT_DIST_DIR đổi build directory cho isolation. PDF cần Node server + Chromium và output tracing font/CSS; không có cam kết static-export/serverless runtime nếu chưa kiểm chứng. CORS ở NestJS thuộc Backend. Không nới auth hoặc chuyển data target để tránh blocker runtime.
