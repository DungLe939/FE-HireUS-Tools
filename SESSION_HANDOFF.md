> **Ghi chú GR-FE-03 (26/12/2026): tài liệu lịch sử.** Nội dung dưới ghi lại core/demo hoặc checkpoint cũ, không là current setup, approved behavior hoặc integrated verification. Xem [README hiện tại](README.md) và [CV/PDF guide](docs/cv-builder-pdf.md); source hierarchy ở PROJECT_SOURCES.md. Không kế thừa claims runtime/counter cũ cho candidate hiện tại.

# HireUS Frontend — Session Handoff

## Trạng thái mới nhất — Pre-Integration Git Readiness (19/12/2026)

- **Stage 9.2, 9.3, 9.4:** `REMOTE VERIFIED` (Supabase `vnweiekdhponsnfwgurk.supabase.co`).
- **Stage 9.5:** `FULLY REAL VERIFIED` (đã đóng cả `ISOLATION-CV-01` và `CV-CONFLICT-409` trên production build `next start` + Backend `dist/main.js`).
- **Migration `003` / `004` / `004b`:** đã áp dụng và xác minh trên remote.
- **Migration `005` (`005_cross_module_cv_fks_optional.sql`):** chưa triển khai.
- **ATS-01 đến ATS-04:** hoàn thành chức năng và local production acceptance (Frontend `POST /api/cv-builder/export-pdf`, Inter Static TTF, Playwright/Chromium `chromiumSandbox: true`; giữ nguyên `isAtsFriendly = null`).
- **Linux sandbox verification:** `BLOCKED` (máy local chưa cài Docker; chưa kiểm chứng sandbox trên Linux container đích).
- **Cross-module Integration:** `WAITING FOR MEMBER SOURCE` (Hoàng và Dũng chưa push source mới nhất của VMI / Job Matching tích hợp).
- **Kết quả kiểm thử xác nhận:**
  - Frontend: **36 files / 311 tests PASS**.
  - Backend: **106 unit tests**, **49 HTTP E2E tests**, **15 PostgreSQL local scenarios PASS**.
- **Lưu ý Git Readiness:** nhánh `main` local (`c4c98df`) đang đi trước `origin/main` (`78fc6c2`) **3 commits** và đứng sau **2 commits** (chỉ khác `PROJECT_SOURCES.md`). Chưa commit/push; giữ nguyên toàn bộ working tree chờ review kế hoạch commit và loại trừ `output/`, `*.zip`, `.env.local`.

---

## Trạng thái trước đó — ATS-04: PDF Security & Deployment Closeout (15/12/2026)

- **Trạng thái hoàn thành:**
  - **Bảo mật PDF P0/P1 & Kiểm chứng Production `next start` (Windows + Backend thật `dist/main.js` + Supabase Cloud `vnweiekdhponsnfwgurk` + Edge `159.0.4402.55`):** **`PASS`** ([`ATS_04_CLOSEOUT_REPORT.md`](output/ats-04-security-deployment-closeout/ATS_04_CLOSEOUT_REPORT.md)).
  - **Linux Container Deployment Readiness:** **`BLOCKED / NOT VERIFIED`** do máy kiểm thử không cài Docker (`dockerInstalled = false`) — chưa tuyên bố sẵn sàng triển khai trên Linux container trước khi kiểm chứng sandbox trên hạ tầng Linux đích.
- **1. Các điểm P0/P1 đã khắc phục & kiểm chứng:**
  - **P0 — Chromium Sandbox tường minh (`chromiumSandbox: true`):** Khác với mặc định Playwright vốn chèn `--no-sandbox`, [`ChromiumCvPdfRenderer`](src/features/cv-builder/lib/server/cv-pdf-chromium-renderer.ts) nay truyền tường minh `chromiumSandbox: true` mặc định, **không fallback unsandboxed** khi lỗi (`503 PDF_RENDERER_UNAVAILABLE`), tách rõ `sandboxRequested` & `sandboxVerificationStatus`. Trên `next start` thật ([`sandbox-verification.json`](output/ats-04-security-deployment-closeout/sandbox-verification.json)): quan sát trực tiếp `6` tiến trình `msedge.exe` con (`browserMainObserved = true`) với **`0` cờ `--no-sandbox`**.
  - **P1 — Nhất quán Payload (`256 KiB` / `200.000 B`) & Stream Timeout:** [`cv-pdf-validation.ts`](src/features/cv-builder/lib/server/cv-pdf-validation.ts) tách `MAX_CV_PDF_REQUEST_BODY_BYTES = 262_144` (256 KiB) trên stream (kèm timeout `10s` gọi `reader.cancel()` trả `504`) và giữ `MAX_CV_PDF_DOCUMENT_BYTES = 200_000` UTF-8 bytes cho `CvDocument`. Đã kiểm chứng trên `next start`: `CvDocument` tiếng Việt đúng `200.000` bytes vượt size check (chạm limit 10 trang `422`), `200.001` bytes trả `413`, chunked `>256 KiB` trả `413`.
  - **P1 — Per-user Limiting (`2` req/user):** [`cv-pdf-route-handler.ts`](src/features/cv-builder/lib/server/cv-pdf-route-handler.ts) truyền `authResult.userId` (từ server auth) vào `ChromiumCvPdfRenderer` giới hạn tối đa `2` request đồng thời mỗi user, dọn khóa về `0` trong `finally`. Trên `next start`: User A gửi `4` song song nhận `[200, 429, 200, 429]`, User A+B song song `[200, 200]`, sau abort `[200, 200]`.
  - **P1 — Lifecycle Hardening (8/8 unit tests):** Vá triệt để timeout khi `newContext`/`newPage` chưa resolve, `launchBrowser` hoàn tất sau `dispose()`, không `invalidateBrowser()` khi browser vẫn `isConnected()`, bảo vệ request user khác khi request lỗi, và client abort trong queue / đang render.
  - **P1 — PDF Verification tái lập ([`verify-pdfs-ats04.py`](output/ats-04-security-deployment-closeout/scripts/verify-pdfs-ats04.py), [`requirements-pdf-verify.txt`](output/ats-04-security-deployment-closeout/requirements-pdf-verify.txt)):** Ghim `PyMuPDF==2.0`, `pypdf==6.21.1`, `Pillow==13.0.0` (Python `3.14.4`) vào JSON, bắt buộc đủ `3×3` ma trận, giữ strict `fullTextExactMatch`, bổ sung `separatorWhitespaceCompatMatch` chỉ quanh `'·'`/`'•'` (không che lỗi dính từ), `5/5` Python unit tests `OK`. Trên bản thật: **9/9 PDF** + **`ats04-ui-saved.pdf`** (`1209/1209`) + **`ats04-ui-unsaved-draft.pdf`** (`1967/1967`) đều đạt `fullTextExactMatch = True` và `PUA = 0` trên cả `PyMuPDF` & `pypdf`, `0` mutation DB, dọn sạch test records (`residualUserACvs = 0`, `residualUserBCvs = 0`).
- **2. Quality Gates cuối cùng & Gói bàn giao:**
  - `D:\Frontend`: Vitest **`36 files / 311 tests PASS`**, `npx tsc --noEmit` PASS, `npm run lint` PASS (`0` lỗi, `0` cảnh báo), `npm run build` PASS (`3.6s`), `test_verify_pdfs_ats04.py` `5/5 OK`, `node --check` & `git diff --check` `PASS` (`tsconfig.json` sạch, `output/ats-01..03` nguyên vẹn).
  - Gói bàn giao: [`ats-04-security-deployment-closeout-20261215.zip`](ats-04-security-deployment-closeout-20261215.zip); chi tiết hướng dẫn reverse proxy và kiểm tra Linux sandbox xem [`ATS_04_CLOSEOUT_REPORT.md`](output/ats-04-security-deployment-closeout/ATS_04_CLOSEOUT_REPORT.md).

---

## Trạng thái trước đó — ATS-03: Real End-to-End Verification & Deployment Readiness (15/12/2026)

- **Trạng thái hoàn thành:**
  - **Real E2E trên hệ thống thật (`next start :3000` + Backend `dist/main.js :3001` + Supabase Cloud `vnweiekdhponsnfwgurk` + Microsoft Edge `159.0.4402.55` + 2 tài khoản QA A/B): `REAL E2E VERIFIED` (`EXIT=0`).**
  - **Deployment Readiness trên Windows Node.js local:** **PASS (`EXIT=0`)**; **Linux Container sandbox:** **`BLOCKED` (`NOT_VERIFIED_NO_DOCKER`)** do máy kiểm thử không cài Docker (`docker = NONE`, cần nghiệm thu trực tiếp trên container đích trước khi go-live Linux).
  - **Không sửa code FE/BE, không chạy migration remote, giữ nguyên `isAtsFriendly = null`, không bật `HIREUS_PDF_ALLOW_UNSANDBOXED_CHROMIUM=true`.**
- **1. Regression nền (Frontend & Backend):**
  - `D:\Frontend`: Vitest **36 files / 302 tests PASS**; `npx tsc --noEmit` PASS; `npm run lint` PASS (`0` lỗi/cảnh báo); `npm run build` PASS.
  - `D:\Backend`: Jest Unit **16 suites / 106 tests PASS**; HTTP E2E **5 suites / 49 tests PASS**.
- **2. Real E2E Verification ([`real-e2e-results.json`](output/ats-03-verification/real-e2e-results.json), [`execution.log`](output/ats-03-verification/execution.log)):**
  - **Bảo mật phiên thật & CSRF:** `GET /api/v1/cvs` thiếu token (`401`), `/cv-builder` chưa đăng nhập (`307 /login`), `/api/cv-builder/export-pdf` thiếu cookie kèm header giả bypass hoặc cookie hỏng (`401 UNAUTHENTICATED`), cross-origin / thiếu Origin (`403 FORBIDDEN_ORIGIN`), cùng `400`/`413` chunked không `Content-Length`/`422` (`>10` trang) với cookie thật.
  - **Persistence & Regression thật:** `GET /api/v1/me/profile` (`200`), `GET /api/v1/cv-templates` (`200`, 3 mẫu `isAtsFriendly = null`), Achievement CRUD (`201/200/204`), tạo 3 CV qua Backend (`201`), reload `/cv-builder/:id` giữ nguyên dữ liệu DB (không `localStorage`), mở Print Preview & Xuất PDF trực tiếp (`0` mutation tới `/api/v1/cvs`, không gọi `window.print()`).
  - **Kiểm chứng PDF thật (`verify-pdfs.py` trên bản thật -> [`real-e2e-verify.json`](output/ats-03-verification/real-e2e-verify.json)):** **9/9 PDF** (`57.000–95.107 bytes`) + `real-e2e-ui-saved.pdf` (`alex-tran-demo.pdf`, `1209/1209` ký tự) + `real-e2e-unsaved-draft.pdf` (`nguyen-thi-bao-tram.pdf`, `1967/1967` ký tự chứa `ATS03_UNSAVED_DRAFT_MARKER_2026`) đều đạt `type3FontCount = 0`, `4` font Inter, `embeddedImages = 0`, **`0` ký tự PUA** trên cả `PyMuPDF` lẫn `pypdf`, `fullTextExactMatch = true` và `fullReadingOrderOk = true`.
  - **Bản nháp chưa lưu, Lỗi 503, Logout đa tab & Cách ly A/B:** Xuất bản nháp tiếng Việt không làm đổi DB; giả lập `503` không fallback raster và giữ nguyên Editor; bấm `Đăng xuất` ở Tab 2 hủy tải PDF đang chạy ở Tab 1 (`downloadsDuringLogout = 0`) và vô hiệu hóa phiên (`401`); User B bị chặn `404` khi mở/PATCH/DELETE CV User A, CV A nguyên vẹn, và User B tự xuất PDF thành công (`200`). Đã dọn sạch toàn bộ 3 CV + 1 Achievement (`residualUserACvs = 0`, `residualUserBCvs = 0`, `residualUserAAchievements = 0`).
- **3. Hiệu năng & Độ ổn định ([`perf-stability.json`](output/ats-03-verification/perf-stability.json)):**
  - Tuần tự `10` lần (`P50 = 1197 ms`, `P95 = 2804 ms`), song song `2×3` (`P50 = 1275 ms`, `P95 = 1499 ms`), burst `10` (`7×200`, `3×429 PDF_RENDER_BUSY`, `0` lỗi `5xx`), phục hồi sau client abort (`200` trong `1186 ms`), soak `20` lần (`P50 = 1345 ms`, `P95 = 2173 ms`, `20/20` thành công). Chromium pool giữ ổn định `5–6` tiến trình (`~385–399 MB`) sau `47` lượt gọi, không rò rỉ context/tiến trình. Có phân tích rủi ro chiếm dụng queue toàn cục và đề xuất thiết kế rate limit theo `userId` tại [`ATS_03_VERIFICATION_REPORT.md`](output/ats-03-verification/ATS_03_VERIFICATION_REPORT.md).
- **4. Deployment Readiness ([`deployment-readiness.json`](output/ats-03-verification/deployment-readiness.json)):**
  - Route `runtime = "nodejs"` + `force-dynamic`, `.nft.json` (`221` files) đủ 4 font Inter TTF + CSS + `playwright-core`, Edge headless `sandboxEnabled = true` không `--no-sandbox`. Proxy bắt buộc chuyển nguyên `Host` không kèm `:443` và `X-Forwarded-Proto`.
  - Gói bàn giao ATS-03: [`ats-03-verification-20261215.zip`](ats-03-verification-20261215.zip); báo cáo chi tiết: [`ATS_03_VERIFICATION_REPORT.md`](output/ats-03-verification/ATS_03_VERIFICATION_REPORT.md).

---

## Trạng thái trước đó — ATS-02: Production PDF Export Implementation (15/12/2026)

- **Trạng thái hoàn thành:** **`IMPLEMENTED & LOCAL PRODUCTION-BUILD VERIFIED`** trên `D:\Frontend` (`next start` + Microsoft Edge headless + mock Supabase Auth cục bộ). Giữ nguyên `isAtsFriendly = null`, không thay đổi `D:\Backend`, database schema/migration, `CvDocument` schema, [`output/ats-01-technical-spike/`](output/ats-01-technical-spike/ATS_01_Technical_Spike_Report.md), và không chạy Supabase remote ở bước này (chờ ATS-03 Real Verification).
- **1. ATS-02A — Inter Static TTF & Verification Hardening:**
  - Đóng gói bộ **Inter v4.1 Static TTF** hợp nhất (`400 normal`, `400 italic`, `500 normal`, `600 normal`) từ bản phát hành chính thức `rsms/inter` vào [`assets/fonts/inter/`](assets/fonts/inter/FONT_PROVENANCE.md) kèm [`LICENSE.txt`](assets/fonts/inter/LICENSE.txt) (`SIL Open Font License 1.1`) và SHA-256 provenance (`has_fvar = False`, `74/74` ký tự tiếng Việt trên cả 4 tệp).
  - Cải thiện [`verify-pdfs.py`](output/ats-02-implementation/scripts/verify-pdfs.py) kiểm tra full-text độc lập từ `CvDocument`, tách bạch `tokenCoverage` / `fullTextExactMatch` / `charCount`, reading order đầy đủ trên **cả `PyMuPDF` lẫn `pypdf`**, tập hyperlink chính xác, font Inter nhúng, `type3FontCount = 0`, khổ A4 dọc và thoát `sys.exit(1)` khi có bất kỳ lỗi nào.
  - Phát hiện và xử lý dứt điểm lỗi glyph PUA (`\ue0xx`) của Inter v4.1 với `pypdf` bằng `font-variant-ligatures: none; font-feature-settings: "calt" 0, "case" 0, "liga" 0, "dlig" 0;` cùng `break-inside: avoid` trên `.entryHeading`: cổng ATS-02A đạt **`9/9` PASS** (`type3=0`, `cid=4`, `fitzFull=True`, `pypdfFull=True`, `order=(True,True)`).
- **2. ATS-02B + Bảo mật + Route Handler (`POST /api/cv-builder/export-pdf`):**
  - Triển khai [`route.ts`](src/app/api/cv-builder/export-pdf/route.ts) (`runtime = "nodejs"`), [`cv-pdf-route-handler.ts`](src/features/cv-builder/lib/server/cv-pdf-route-handler.ts), [`cv-pdf-auth.ts`](src/features/cv-builder/lib/server/cv-pdf-auth.ts), [`cv-pdf-validation.ts`](src/features/cv-builder/lib/server/cv-pdf-validation.ts), [`cv-pdf-html-builder.ts`](src/features/cv-builder/lib/server/cv-pdf-html-builder.ts), [`cv-pdf-chromium-renderer.ts`](src/features/cv-builder/lib/server/cv-pdf-chromium-renderer.ts) và cấu hình `serverExternalPackages` + `outputFileTracingIncludes` trong [`next.config.ts`](next.config.ts).
  - Tái sử dụng trực tiếp 3 React template thật qua React 19 `prerender` (`react-dom/static`) + CSS Modules + Native CSS `@page`; không phụ thuộc Vite SSR runtime ở production.
  - Tài nguyên & Bảo mật: pool Chromium phục hồi sau crash; semaphore chuyển slot trực tiếp không dính microtask race (`maxConcurrent = 2`, `maxQueueSize = 4`, `429`); deadline `15s` (`504` đóng thật `page`+`context`); tối đa `10` trang (`422`); xác thực Supabase SSR bắt buộc trên production; CSRF `Origin`/`Host` (`403`); giới hạn stream `200.000` UTF-8 bytes trước `JSON.parse` kể cả chunked không có `Content-Length` (`413`); allowlist schema/Unicode ID/link an toàn (`400`); `javaScriptEnabled: false`, `offline: true`, chặn `serviceWorkers` và network requests (`externalRequestsBlocked >= 2`, HTTP spy server nhận `0` request); sandbox mặc định bật (ghi chú blocker Linux container tại [`ATS_02_IMPLEMENTATION_REPORT.md`](output/ats-02-implementation/ATS_02_IMPLEMENTATION_REPORT.md)); vá kiểm tra ký tự điều khiển trước `.trim()` trong [`sanitizePostLoginPath()`](src/lib/auth/auth-session.ts).
- **3. ATS-02C — Tích hợp Giao diện Xuất PDF:**
  - Cập nhật [`cv-pdf-export.ts`](src/features/cv-builder/lib/cv-pdf-export.ts) (`exportCvPdfFromServer` + giữ `downloadLegacyRasterCvPdf` không tự động fallback), [`cv-print-preview.tsx`](src/features/cv-builder/components/cv-print-preview.tsx) và [`vi.ts`](src/features/cv-builder/i18n/vi.ts): xuất trực tiếp bản nháp hiện hành không auto-save, không `window.print()`, khóa double-click, giữ nguyên dữ liệu Editor khi lỗi, hủy thao tác khi `accountEpoch`/`userId` thay đổi.
- **4. Quality Gates & Nghiệm thu thực tế sau chỉnh sửa cuối:**
  - Vitest: **36 files / 302 tests PASS**; `npx tsc --noEmit`: **PASS**; `npm run lint`: **PASS** (`0` lỗi, `0` cảnh báo); `npm run build`: **PASS** (`0` cảnh báo Turbopack); cú pháp `.mjs`/`.py` & `git diff --check`: **PASS** (`tsconfig.json` sạch, `.next-ats02-qa` đã xóa).
  - Production `next start` QA ([`verify-ats02-next-start.mjs`](output/ats-02-implementation/scripts/verify-ats02-next-start.mjs) -> [`results.json`](output/ats-02-implementation/results.json)): **EXIT=0**, `9/9` PDFs PASS tuyệt đối (`562–785 ms`, `57.000–95.107 bytes`, `fitzFull=True`, `pypdfFull=True`), toàn bộ mã lỗi bảo mật/contract (`400/401/403/413/422`), burst 8 (`[200×6, 429×2]`), UI bản nháp chưa lưu (`0` mutation `/api/v1/cvs`, không `window.print()`, không fallback raster), RAM/CPU đo từ tiến trình Node (`96.02–233.73 MB`) + Chromium (`0` idle ban đầu → `638.11 MB / 10 tiến trình` lúc burst → `395.92 MB / 6 tiến trình` sau burst).
  - Chi tiết báo cáo: [`output/ats-02-implementation/ATS_02_IMPLEMENTATION_REPORT.md`](output/ats-02-implementation/ATS_02_IMPLEMENTATION_REPORT.md); gói bàn giao ZIP: [`ats-02-implementation-20261215.zip`](ats-02-implementation-20261215.zip).

---

## Trạng thái trước đó — ATS-01: ATS PDF Technical Spike & Vá bảo mật `sanitizePostLoginPath` (15/12/2026)

- **Chưa thay thế luồng PDF production ([`src/features/cv-builder/lib/cv-pdf-export.ts`](src/features/cv-builder/lib/cv-pdf-export.ts)) và chưa đặt `isAtsFriendly = true`:** Toàn bộ prototype và bằng chứng được cô lập tại [`output/ats-01-technical-spike/`](output/ats-01-technical-spike/ATS_01_Technical_Spike_Report.md).
- **1. Vá lỗi hồi quy bảo mật `sanitizePostLoginPath()`:**
  - Cập nhật [`src/lib/auth/auth-session.ts`](src/lib/auth/auth-session.ts): từ chối ký tự điều khiển (`[\u0000-\u001f\u007f]`), kiểm tra lại `parsed.pathname` sau chuẩn hóa `new URL(...)` (chặn `//`, `\`, `/%2f`, `/%5c`) và parse vòng lần hai để chặn hoàn toàn biến thể dot-segment như `/a/..//evil.test`, `/a/%2e%2e//evil.test`.
  - Đã rà soát 4 điểm gọi (`login-card.tsx`, `auth-provider.tsx`, `app/auth/callback/route.ts`, `app/login/page.tsx`) và bổ sung regression tests trong [`src/lib/auth/auth-session.test.ts`](src/lib/auth/auth-session.test.ts) + [`src/components/auth/login-card.test.tsx`](src/components/auth/login-card.test.tsx).
- **2. Kết quả thực nghiệm ATS-01 Technical Spike ([`output/ats-01-technical-spike/`](output/ats-01-technical-spike/results.json)):**
  - Prototype ([`prototype/render-cv-pdf-prototype.mjs`](output/ats-01-technical-spike/prototype/render-cv-pdf-prototype.mjs)) dùng Vite SSR render **trực tiếp 3 React template thật** (`modern-clean`, `engineering-project-focused`, `harvard-classic`) + CSS Modules + Chromium headless (`msedge.exe` qua `playwright-core`, `javaScriptEnabled: false`, `offline: true`, `externalRequestsBlocked = 0`) trên 3 fixture giả ([`prototype/fixtures.mjs`](output/ats-01-technical-spike/prototype/fixtures.mjs)): `en-one-page`, `vi-accented`, `vi-multi-page-long`.
  - **Phát hiện quan trọng về Font & Phân trang:**
    - `pagedjs-chromium` (Mode 2) bị Chromium xuất khổ **US Letter (`215,9 × 279,4 mm`)** và tăng trang (`3 -> 4`).
    - `native-css` dùng `.woff2` variable font tách 7 `unicode-range` từ `.next/static` tạo **14–26 Type3 fonts (`type3=14..26`, `tt_cid=0`)**, khiến `pypdf` chèn khoảng trắng giữa chữ tiếng Việt có dấu (`6/6` PDF tiếng Việt FAIL `pypdf`).
    - **`native-css-static-ttf` (Mode 1B — font TrueType tĩnh hợp nhất không tách `unicode-range`):** **9/9 PDF PASS** toàn bộ kiểm tra trên cả `PyMuPDF` lẫn `pypdf` (`fitzExactMatchOk = True`, `pypdfExactMatchOk = True`, số ký tự khớp tuyệt đối `1209..5796`), **`type3FontCount = 0`**, **`trueTypeOrCidFontCount = 2`**, **`embeddedImages = 0`**, khổ **A4 dọc (`209,89 × 297,01 mm`)**, bảo toàn hyperlink (`linksPreserved = True`) và reading order (`readingOrderOk = True`), dung lượng **48,7–83,9 KB** (nhỏ hơn ~19–20 lần so với raster `html2canvas + jsPDF` `1,61–1,64 MB` vốn có `0` text chars và `9` ảnh).
  - **Kiến trúc đề xuất chính thức cho ATS-02:** Next.js Server Route (`POST /api/cv-builder/export-pdf`, `runtime = "nodejs"`, xác thực Supabase SSR, tách sau interface `CvPdfServerRenderer`) + `playwright-core` Chromium (`javaScriptEnabled: false`, `offline: true`, semaphore, timeout `15s`, tối đa `10` trang, `finally` cleanup) + **Inter static TTF hợp nhất** + Native CSS `@page`. Chi tiết thiết kế bảo mật, danh sách file dự kiến, HTTP contract và Acceptance Criteria xem [`ATS_01_Technical_Spike_Report.md`](output/ats-01-technical-spike/ATS_01_Technical_Spike_Report.md).
- **3. Quality Gates ATS-01:** Vitest **32 files / 282 tests PASS**; `npx tsc --noEmit` PASS; `npm run lint` PASS (`0` lỗi, `0` cảnh báo); `node --check` 3 script `.mjs` & `py_compile` `verify-pdfs.py` PASS; `git diff --check` PASS.

---

## Trạng thái trước đó — Stage 9.5 Final Closeout sau Migration 004b (`FULLY REAL VERIFIED`, 14–15/12/2026)

Đã hoàn tất đóng **Stage 9.5** sau khi Database Owner áp dụng migration [`004b_patch_cv_rpc_postgrest_conflict_and_size.sql`](../Backend/database/migrations/004b_patch_cv_rpc_postgrest_conflict_and_size.sql) và Backend hoàn tất nghiệm thu Stage 9.2–9.4 (`REMOTE VERIFIED`).

- **Trạng thái Stage 9.5 cho phạm vi nghiệm thu thật đã định nghĩa: `FULLY REAL VERIFIED` (`EXIT=0`).**
- **Bổ sung & thay thế evidence cho `ISOLATION-CV-01` và `CV-CONFLICT-409`:**
  - Thư mục [`output/stage-9-5-real-acceptance/`](output/stage-9-5-real-acceptance/results.json) được **giữ nguyên hoàn toàn** (trong đó `results.json` và `execution.log` ngày 14/12/2026 ghi nhận `ISOLATION-CV-01` `FAIL` trước khi sửa `AuthTokenCoordinator`, và `CV-CONFLICT-409` `BLOCKED` trước khi chạy `004b`; raw log lần chạy lại `task-687` không còn trên đĩa).
  - Thư mục mới [`output/stage-9-5-final-closeout/`](output/stage-9-5-final-closeout/results.json) (chạy trên production build `next start -p 3000` + Backend `dist/main.js` `:3001` + Edge thật + Supabase thật `vnweiekdhponsnfwgurk`, `HIREUS_ONLY_SECTIONS=isolation,conflict`, `HIREUS_MIGRATION_004B_APPLIED=true`) **bổ sung và thay thế kết quả `FAIL`/`BLOCKED` trước đó với `EXIT=0`:**
    1. **`ISOLATION-CV-01` — `REAL VERIFIED` (`CV 7e662ed0-8041-46fb-a698-aa06f91113af`):**
       - User A tạo & lưu CV (`POST 201`); User B đăng nhập context sạch nhận `GET /api/v1/cvs` `200` (không chứa UUID CV của A), Profile B thuộc đúng User B, mở URL CV của A trả **`404 CV_NOT_FOUND`** kèm thông báo UI không có quyền truy cập ([`01-account-isolation-cv-404.png`](output/stage-9-5-final-closeout/screenshots/01-account-isolation-cv-404.png)).
       - Chuyển tài khoản **A → B → A** trong cùng browser context: `GET /api/v1/cvs` và `GET /api/v1/me/profile` khớp từng tài khoản đang đăng nhập, không còn CV/Profile/state sót lại từ tài khoản trước.
       - User A xóa CV qua nút `Xóa CV` trên Dashboard (`DELETE 204`) và xác nhận `GET /api/v1/cvs/:id` trả `404 CV_NOT_FOUND`.
    2. **`CV-CONFLICT-409` — `REAL VERIFIED` (`CV 60207350-69dd-4ea8-b952-f4e883b1c06a`):**
       - **Scenario A:** Hai tab A và B cùng mở CV ở revision `R1` (`2026-12-15T00:35:07.588847+00:00`). Tab A sửa `markerA` và lưu thành công (`PATCH 200` -> `R2 = 2026-12-15T00:35:11.870184+00:00`). Tab B sửa `markerB` và bấm lưu gửi `expectedUpdatedAt = R1` → nhận **`HTTP 409 CV_REVISION_CONFLICT` trong `288 ms`** (không timeout). Banner conflict hiện rõ, `markerB` giữ nguyên trong Editor, không báo lưu thành công, gọi `GET` trực tiếp Backend xác nhận server vẫn giữ `markerA` và `R2`; đóng banner (`Đóng thông báo`) vẫn giữ nguyên `markerB` ([`02-cv-conflict-409-banner.png`](output/stage-9-5-final-closeout/screenshots/02-cv-conflict-409-banner.png)).
       - **Scenario B:** Khi bấm `Tải lại phiên bản mới nhất`, hộp thoại `window.confirm` chặn mất dữ liệu: chọn **Cancel** (`dismiss`) không gọi `GET`, giữ nguyên `markerB` và banner; chọn **Confirm** (`accept`) gọi `GET 200` tải đúng `markerA` và `R2` ([`03-cv-conflict-reloaded-r2.png`](output/stage-9-5-final-closeout/screenshots/03-cv-conflict-reloaded-r2.png)); sau đó sửa thành `markerC` và lưu thành công (`PATCH 200`, gửi `expectedUpdatedAt = R2` → `R3 = 2026-12-15T00:35:14.233559+00:00`), đối chiếu `GET 200` Backend khớp `markerC` và không ghi `localStorage` ([`04-cv-conflict-recovered-saved-r3.png`](output/stage-9-5-final-closeout/screenshots/04-cv-conflict-recovered-saved-r3.png)); cleanup `DELETE 204` và `GET 404 CV_NOT_FOUND`.
- **Lỗi production `/login` Router Cache phát hiện & đã sửa trong đợt closeout:**
  - _Nguyên nhân:_ `<Link href="/cv-builder">` trong `src/components/auth/login-card.tsx` tự prefetch khi chưa đăng nhập trên `next start` (`NODE_ENV=production`), bị `src/lib/supabase/proxy.ts` trả `307 /login?next=%2Fcv-builder`, khiến `router.replace(safeNext)` sau khi `signInWithPassword` dùng nhầm cache redirect và đứng yên tại `/login`.
  - _Khắc phục & regression test:_ Thêm `prefetch={false}` cho `<Link>` tới route bảo vệ và dùng điều hướng toàn trang qua helper `navigateAfterLogin()` (`window.location.assign(safePath)`) trong [`src/components/auth/login-card.tsx`](src/components/auth/login-card.tsx); bổ sung [`src/components/auth/login-card.test.tsx`](src/components/auth/login-card.test.tsx) (`2` tests PASS).
- **Dọn sạch dữ liệu sau closeout:** Đã xóa đủ 2 CV kiểm thử (`DELETE 204` + `GET 404`), truy vấn PostgreSQL remote read-only xác nhận `cvs_count = 0`, `cv_documents_count = 0`, `user_achievements_count = 0`, `public_users_count = 2`, `non_idle_count = 0`.

### Bảng phân loại trạng thái kiểm thử sau Stage 9.5 Final Closeout

| Hạng mục                                                                                                                                           | Trạng thái          | Bằng chứng & ghi chú                                                                                                                                                                            |
| -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Authentication, Protected Routes (Dev + Prod `next start` `307`), Production `/login` Submit, Session Refresh, Logout, Account Switching A → B → A | **`REAL VERIFIED`** | `AUTH-01`, `AUTH-02` (`output/stage-9-5-real-acceptance/results.json`), `ISOLATION-CV-01` (`output/stage-9-5-final-closeout/results.json` trên `next start -p 3000`)                            |
| Profile Auto-fill thật (`GET /api/v1/me/profile`) & chỉ điền ô trống                                                                               | **`REAL VERIFIED`** | `PROFILE-01`, `PROFILE-02` (`output/stage-9-5-real-acceptance/results.json`) + `ISOLATION-CV-01` Profile B/A (`output/stage-9-5-final-closeout/results.json`)                                   |
| CV Persistence thật (Create, Reload, Edit, Switch Template, Save, 2nd Context, Isolation, Delete `204`/`404`)                                      | **`REAL VERIFIED`** | `CV-01`, `CV-02` (`output/stage-9-5-real-acceptance/results.json`) & `ISOLATION-CV-01` (`output/stage-9-5-final-closeout/results.json`)                                                         |
| **Multi-tab `409 CV_REVISION_CONFLICT` + giữ bản nháp (Dismiss/Cancel) + Confirm tải R2 + lưu R3 (`200`)**                                         | **`REAL VERIFIED`** | **`CV-CONFLICT-409`** (`output/stage-9-5-final-closeout/results.json`, screenshots `02`, `03`, `04`)                                                                                            |
| Achievement Library thật & Snapshot Independence & Isolation B                                                                                     | **`REAL VERIFIED`** | `ACH-01` (`output/stage-9-5-real-acceptance/results-ach-github.json`, screenshots `05`, `06`, `07b`)                                                                                            |
| SeekerBot thật (JWT thật, chặn `401`, DeepSeek `200`, Reject/Edit/Accept, Save)                                                                    | **`REAL VERIFIED`** | `SEEKERBOT-01` (`output/stage-9-5-real-acceptance/results.json`, screenshot `08`)                                                                                                               |
| GitHub Import thật (URL sai 0 request, `404`, `octocat/Hello-World` + `BR-CV-06`)                                                                  | **`REAL VERIFIED`** | `GITHUB-01` (`output/stage-9-5-real-acceptance/results-ach-github.json`, screenshot `09`)                                                                                                       |
| Single-flight Refresh & Race Conditions đa request / 401 trễ                                                                                       | **`MOCK VERIFIED`** | Vitest (`auth-token-coordinator.test.ts`, `authenticated-fetch.test.ts`, `achievement-account-boundary.test.tsx`) + Edge headless `verify-achievement-and-auth-mock-browser.mjs` (4/4 kịch bản) |
| ATS PDF text layer (`cv-pdf-export.ts`)                                                                                                            | **`NOT RUN`**       | Ngoài phạm vi Stage 9.5 (thuộc backlog kế tiếp)                                                                                                                                                 |

### Quality Gates sau lần chỉnh sửa code cuối (`login-card.tsx` & `verify-stage-9-5-real-acceptance.mjs`)

- `node .\node_modules\vitest\vitest.mjs run --configLoader runner`: **PASS — 32 files / 281 tests** (`login-card.test.tsx` +2 tests)
- `npx tsc --noEmit`: **PASS**
- `npm run lint`: **PASS** (`0` lỗi, `0` cảnh báo)
- `npm run build`: **PASS**
- `node --check scripts/verify-stage-9-5-real-acceptance.mjs`: **PASS**
- Real browser closeout (`isolation,conflict`): **`EXIT=0`** (`output/stage-9-5-final-closeout/results.json`)
- `git diff --check`: **PASS** (`0`)

### Thông tin bàn giao để đồng bộ `D:\Backend\output\HireUS_Development_Context.md`

_(Ghi chú đồng bộ cho phiên tiếp theo cập nhật tài liệu tổng hợp Backend; không chỉnh sửa source Backend trong nhiệm vụ này)_:

1. **Achievement Library (Frontend):** Không còn `Development Only` — đã tích hợp [`achievement-http-repository.ts`](src/features/cv-builder/lib/achievement-http-repository.ts) + [`cv-builder-dashboard.tsx`](src/features/cv-builder/components/cv-builder-dashboard.tsx) + [`cv-editor-form.tsx`](src/features/cv-builder/components/cv-editor-form.tsx) nối `/api/v1/achievements` thật và đã `REAL VERIFIED` ở `ACH-01` (`results-ach-github.json`); Development Storage chỉ là opt-in dev khi chưa đăng nhập.
2. **GitHub Import:** Đã `REAL VERIFIED` trên trình duyệt thật với `https://api.github.com/repos/octocat/Hello-World`, URL sai (`0` request), repo `404` và `BR-CV-06` (`GITHUB-01` trong `results-ach-github.json`).
3. **Migration `004b`:** Đã `REMOTE VERIFIED` trên `vnweiekdhponsnfwgurk` (cả Backend `npm run test:integration:cv` `EXIT=0` lẫn Frontend `CV-CONFLICT-409` `EXIT=0`).
4. **CV API contract (`contracts/cv-v1.md`):** Hiện ở phiên bản `1.0.0` (đã áp dụng remote và nghiệm thu thật cả Backend + Frontend).
5. **Khóa ngoại `cv_snapshots.source_cv_id → cvs(id)`:** Thuộc migration tùy chọn [`005_cross_module_cv_fks_optional.sql`](../Backend/database/migrations/005_cross_module_cv_fks_optional.sql), **chưa triển khai**, không nằm trong `004` hay `004b`.
6. **Browser Real Evidence:** Cả 5 mảng **Auth**, **Profile Auto-fill**, **CV Persistence** (kèm Isolation & `409`), **Achievement Library/Snapshot** và **SeekerBot** (cùng GitHub Import) đều đã có evidence trình duyệt Edge thật trong `output/stage-9-5-real-acceptance/` + `output/stage-9-5-final-closeout/`.

### Evidence cập nhật PA4 (`TC-CV-01` & `TC-CV-02`)

- **`TC-CV-01` — Đạt `Passed`:**
  - Luồng chính & lưu nhiều CV/Profile/2nd browser context: `PROFILE-01`, `CV-01`, `PROFILE-02`, `CV-02` tại `output/stage-9-5-real-acceptance/results.json` (ảnh `01`–`04`).
  - Cách ly tài khoản B (`404 CV_NOT_FOUND`), chuyển tài khoản A → B → A sạch và xung đột 2 tab (`409 CV_REVISION_CONFLICT`, giữ bản nháp, tải lại R2 & lưu R3): `ISOLATION-CV-01`, `CV-CONFLICT-409` tại `output/stage-9-5-final-closeout/results.json` (ảnh `01`–`04`).
- **`TC-CV-02` — Đạt `Passed`:**
  - `SEEKERBOT-01` tại `output/stage-9-5-real-acceptance/results.json` (JWT thật, chặn `401` token giả, DeepSeek `deepseek-flash` `200`, Bỏ qua giữ nguyên, Sửa trước khi Chấp nhận chỉ đổi Dự án 1, không tự lưu, Lưu CV & tải lại khớp Supabase, ảnh `08`).

---

## Trạng thái trước đó — Stage 9.5 Real Frontend Acceptance (14/12/2026)

> **Lưu ý:** Kết quả `ISOLATION-CV-01 (FAIL)` và `CV-CONFLICT-409 (BLOCKED)` dưới đây thuộc lần chạy ngày 14/12/2026 và đã được bổ sung, thay thế bằng lần chạy đạt `EXIT=0` tại `output/stage-9-5-final-closeout/`.

Đã thực thi nghiệm thu trình duyệt thật trên **Microsoft Edge + Playwright Core**, kết nối **Frontend (`http://localhost:3000`) ↔ Backend (`http://localhost:3001`) ↔ Supabase thật (`vnweiekdhponsnfwgurk.supabase.co`)** với 2 tài khoản test xác nhận email (`khoa.qa.a@example.test` / `khoa.qa.b@example.test`, mật khẩu và JWT không lưu/không in).

### 1. Bảng phân loại trạng thái kiểm thử sau lần chỉnh code cuối

| Hạng mục                                                                                                                                                                                                    | Trạng thái          | Bằng chứng & ghi chú                                                                                                                                                                                                                 |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Authentication, Protected Routes (Dev + Prod SSR `307`), Session Refresh thật, Logout/Re-login, Account Switching cùng context                                                                              | **`REAL VERIFIED`** | `AUTH-01`, `AUTH-02`, `ISOLATION-CV-01` (`task-687`); `next start -p 3019` (`task-811`): `/cv-builder` & `/cv-builder/new` trả `HTTP 307 -> /login?next=...`; cookie phiên ép hết hạn tự refresh lấy token mới trả `HTTP 200`.       |
| Profile Auto-fill thật (`GET /api/v1/me/profile`) & không ghi đè                                                                                                                                            | **`REAL VERIFIED`** | `PROFILE-01`, `PROFILE-02` (`task-687`): tự điền đủ cả 3 trường (`fullName`, `email`, `phone`); khi mở lại CV có `phone` trống chỉ điền `phone`; đổi Profile trên DB qua `PATCH` và reload giữ nguyên 100% dữ liệu đã nhập.          |
| CV Persistence thật (Create UUID, Reload, Dashboard, Edit + Switch Template + Save 2 `PATCH`, Independent Browser Context, User B `404` Isolation, Delete `204`)                                            | **`REAL VERIFIED`** | `CV-01`, `CV-02`, `ISOLATION-CV-01` (`task-687`): không ghi `localStorage`, `PATCH` gửi `expectedUpdatedAt`, User B nhận `GET /api/v1/cvs` `200` rỗng + `GET /api/v1/cvs/:id` `404`, context thứ 2 khôi phục khớp Supabase.          |
| Multi-tab `409 CV_REVISION_CONFLICT` + banner giữ bản nháp                                                                                                                                                  | **`BLOCKED`**       | Chưa kiểm thử thật vì migration `004b` chưa được DB owner áp dụng lên remote (`update_cv_with_document` đang ném `40001` gây timeout PostgREST); giữ `MOCK VERIFIED` qua unit/mock browser.                                          |
| Achievement Library thật (Create, Reload, Details Metadata, `PATCH` giữ nguyên metadata ẩn, Delete `204`, Picker -> CV -> Save -> Edit/Delete gốc giữ Snapshot độc lập, User B `GET 200` + `404` Isolation) | **`REAL VERIFIED`** | `ACH-01` (`task-789`): `PATCH` chỉ gửi `{ title }`, `role`/`techStack`/`personalContribution`/`githubRepoUrl` nguyên vẹn; User B chờ `GET /api/v1/achievements` `200` trước khi kiểm tra trống và nhận `404` khi truy cập trực tiếp. |
| SeekerBot thật (JWT thật, chặn `401` token giả, DeepSeek thật `200`, Reject, Edit before accept, Accept chỉ sửa 1 field, không tự lưu, Save + Reload khớp Supabase)                                         | **`REAL VERIFIED`** | `SEEKERBOT-01` (`task-687`): đã được người dùng cấp phép gọi `deepseek-flash` thật; xác nhận không có request `PATCH` tự lưu sau phản hồi AI hay sau Accept.                                                                         |
| GitHub Import thật (URL sai 0 request mạng, repo `404`, repo công khai `octocat/Hello-World` + `BR-CV-06`)                                                                                                  | **`REAL VERIFIED`** | `GITHUB-01` (`task-789`): xác nhận mock checkbox tắt, không tự biến README hay mô tả repo thành đóng góp cá nhân trước khi người dùng tự nhập và tick xác nhận.                                                                      |
| Single-flight Refresh & Race Conditions đa request / 401 trễ                                                                                                                                                | **`MOCK VERIFIED`** | Đã xác minh ở Vitest (`auth-token-coordinator.test.ts`, `authenticated-fetch.test.ts`, `achievement-account-boundary.test.tsx`) và 4/4 kịch bản Edge headless (`verify-achievement-and-auth-mock-browser.mjs`).                      |
| ATS PDF text layer (`cv-pdf-export.ts`)                                                                                                                                                                     | **`NOT RUN`**       | Ngoài phạm vi đợt tích hợp & nghiệm thu Stage 9.5 (thuộc task kế tiếp).                                                                                                                                                              |

### 2. Lỗi Frontend phát hiện khi nghiệm thu thật & bản sửa

- **Lỗi phát hiện (`src/lib/auth/auth-token-coordinator.ts`, `cv-builder-workspace.tsx`, `cv-builder-dashboard.tsx`):** `AuthTokenCoordinator.syncSession()` trước đây tạo object `user` mới và luôn gọi `emitState()` mỗi khi Supabase phát lặp `INITIAL_SESSION` / `getSession()` / `TOKEN_REFRESHED` cùng một tài khoản, làm `useEffect` phụ thuộc `auth` tự chạy cleanup hủy ngang (`AbortController`) các request `GET /api/v1/me/profile` / `GET /api/v1/cvs/:id` khi reload.
- **Khắc phục:** Cập nhật `syncSession()` giữ nguyên tham chiếu `user` và chỉ `emitState()` khi `status`, `accountEpoch`, `userId` hoặc `email` thực sự thay đổi (vẫn cập nhật `latestToken`), đồng thời tách callback ổn định ở `CvBuilderWorkspace` và `CvBuilderDashboard`.
- **Regression test bổ sung:** `src/lib/auth/auth-token-coordinator.test.ts` (_"không emit trạng thái dư thừa khi đồng bộ lại cùng tài khoản/email nhưng vẫn cập nhật token mới"_).

### 3. Bằng chứng ảnh chụp Edge thật (đã kiểm tra trực quan, sạch password/token/PII thật)

Thư mục `output/stage-9-5-real-acceptance/screenshots/`:

1. `01-profile-autofill.png` — Tự điền đủ `Họ và tên`, `Email`, `Điện thoại` từ `GET /api/v1/me/profile` thật.
2. `02-cv-saved.png` — CV tạo mới lưu thật thành công (`Đã lưu vào tài khoản`, mẫu `Engineering & Projects`).
3. `03-dashboard-with-cv.png` — Dashboard hiển thị CV thật đã lưu trên tài khoản.
4. `04-cv-second-browser-context.png` — Mở lại CV từ browser context thứ 2 độc lập sau sửa nội dung + giữ nguyên mẫu.
5. `05-achievement-crud-details.png` — Chi tiết Achievement hiển thị đầy đủ metadata ẩn (`Vai trò`, `Công nghệ`, `Đóng góp cá nhân`, `Thời gian`, `Kho lưu trữ GitHub`).
6. `06-achievement-snapshot-independence.png` — Mở lại CV sau khi sửa và xóa thành tựu gốc trong thư viện, snapshot trong CV vẫn giữ nguyên giá trị lúc chọn.
7. `07a-account-isolation-cv.png` — Tài khoản B bị từ chối khi mở URL CV của tài khoản A (`HTTP 404`).
8. `07b-account-isolation-achievements.png` — Tài khoản B ở tab `Ngân hàng thành tựu` sau khi `GET /api/v1/achievements` trả `200` hoàn toàn không thấy dữ liệu của A.
9. `08-seekerbot-accept-and-save.png` — SeekerBot DeepSeek + JWT thật: `Bỏ qua` lần 1 giữ nguyên CV, sửa trước khi `Chấp nhận gợi ý` lần 2 chỉ đổi Dự án 1, lưu thật (`Đã lưu vào tài khoản`), Dự án 2 giữ nguyên.
10. `09-github-import-br-cv-06.png` — GitHub Import thật `octocat/Hello-World` giữ trống ô công nghệ và đóng góp cá nhân theo `BR-CV-06`.

- **Nhật ký & kết quả JSON:** `output/stage-9-5-real-acceptance/results.json` (`task-687`: `AUTH-01`, `AUTH-02`, `PROFILE-01`, `CV-01`, `PROFILE-02`, `CV-02`, `SEEKERBOT-01` `REAL VERIFIED`; `CV-CONFLICT-409` `BLOCKED`) và `results-ach-github.json` (`task-789`: `ACH-01`, `GITHUB-01` `REAL VERIFIED`).
- **Dọn dẹp dữ liệu:** Toàn bộ CV UUID và Achievement UUID tạo trong các lượt kiểm thử đều đã xóa (`DELETE 204`, `residualErrors: []`), Profile tài khoản A đã khôi phục nguyên trạng (`profileRestored: true`), hai tài khoản test được giữ nguyên.

### 4. Quality Gates sau lần chỉnh code cuối

- `node .\node_modules\vitest\vitest.mjs run --configLoader runner`: **PASS — 31 files / 279 tests**
- `npx tsc --noEmit`: **PASS**
- `npm run lint`: **PASS** (`0` lỗi, `0` cảnh báo)
- `npm run build`: **PASS** (`/`, `/_not-found`, `/auth/callback`, `/cv-builder`, `/cv-builder/[id]`, `/cv-builder/new`, `/login`, `Proxy`)
- Production Proxy smoke (`next start -p 3019`, đã dừng tiến trình): `/cv-builder` -> `307 /login?next=%2Fcv-builder`; `/cv-builder/new` -> `307 /login?next=%2Fcv-builder%2Fnew`
- `node --check`: `scripts/verify-tc-cv-01-real.mjs`, `scripts/verify-achievement-browser-real.mjs`, `scripts/verify-stage-9-5-real-acceptance.mjs` đều **PASS**
- `git diff --check`: **PASS**

### 5. Bằng chứng chuẩn bị cập nhật PA4 cá nhân (Võ Minh Khoa — `TC-CV-01` & `TC-CV-02`)

- **`TC-CV-01` — Đủ điều kiện đánh giá `Passed` (đã đạt 100% Expected Output trên hệ thống thật):**
  - Đã chứng minh tạo CV trống, `GET /api/v1/me/profile` tự điền đủ 3 trường (`fullName`, `email`, `phone`) vào ô trống, báo lỗi email sai định dạng, sửa & đổi mẫu `Engineering & Projects` không mất nội dung, `POST /api/v1/cvs` (`201`) cấp UUID thật + không ghi `localStorage`, Dashboard hiện đúng bản ghi, mở lại + `PATCH /api/v1/cvs/:id` (`200`), đổi Profile trên DB không ghi đè dữ liệu đã nhập, **đăng nhập lại cùng tài khoản trên browser context thứ 2 độc lập mở đúng nội dung và mẫu**, và **tài khoản B nhận `404` cách ly hoàn toàn** (`01`, `02`, `03`, `04`, `07a`).
  - _Lưu ý minh bạch:_ Kịch bản 2 tab gây `409 CV_REVISION_CONFLICT` nằm ngoài Expected Output của `TC-CV-01` và đang được ghi riêng là `BLOCKED` chờ DB owner chạy `004b`.
- **`TC-CV-02` — Đủ điều kiện đánh giá `Passed` (đã đạt 100% Expected Output trên hệ thống thật):**
  - Chạy trên CV đã lưu thật ở PostgreSQL/Supabase với JWT thật (`401` khi gửi token giả) và DeepSeek `deepseek-flash` thật qua Backend cục bộ: ô trống khóa nút gửi (`0` request), lần 1 trả `200` + `1` gợi ý nhắm đúng Dự án 1 và **Bỏ qua** giữ nguyên CV, lần 2 sửa ô **Nội dung thay thế** trước khi chấp nhận vẫn giữ nguyên gốc, **Chấp nhận gợi ý** chỉ cập nhật Dự án 1 + Live Preview (Dự án 2, summary, personalInfo, education, skills nguyên vẹn), không tự lưu khi AI trả gợi ý hay sau Accept, và bấm **Lưu CV** (`PATCH 200`) + reload xác nhận lưu thật trên Supabase (`08`).

### 6. Kiểm thử lại sau khi migration `004b` được áp dụng

Sau khi DB owner chạy `D:\Backend\database\migrations\004b_patch_cv_rpc_postgrest_conflict_and_size.sql` trên `vnweiekdhponsnfwgurk`:

1. Đảm bảo Backend `:3001` và Frontend `:3000` đang chạy, chạy lại kịch bản hai tab bằng:
   - `$env:HIREUS_REAL_ACCEPTANCE='true'; $env:HIREUS_ALLOW_LIVE_DEEPSEEK='false'; $env:HIREUS_MIGRATION_004B_APPLIED='true'` (hoặc mở 2 tab cùng CV -> Tab 1 `Lưu CV` -> Tab 2 sửa & bấm `Lưu CV`) để xác nhận `HTTP 409 CV_REVISION_CONFLICT`, banner conflict giữ nguyên bản nháp của Tab 2 và không ghi đè dữ liệu của Tab 1, rồi chụp thêm screenshot bằng chứng conflict.

---

## Trạng thái trước đó — Stage 9.5C: Achievement Frontend Integration & Authentication Hardening (14/12/2026)

### 1. Achievement HTTP Repository đã hoàn thành

- Tạo `src/features/cv-builder/lib/achievement-http-repository.ts` (`createHttpAchievementRepository`) tuân thủ [`../Backend/contracts/achievements-v1.md`](../Backend/contracts/achievements-v1.md) (`1.0.0-proposed`, ghi nhận thêm trong [`contracts/README.md`](contracts/README.md)):
  - Tích hợp đủ 5 endpoint: `GET /api/v1/achievements` (kèm query filter `itemType`, `sourceType` và đọc `{ items }`), `GET /api/v1/achievements/:id`, `POST /api/v1/achievements` (hỗ trợ payload tối thiểu `{ title, description }` lẫn đầy đủ metadata; không gửi `id`, `userId`, `ownerId`), `PATCH /api/v1/achievements/:id` (partial update, từ chối body rỗng `{}` và từ chối `null` cho trường non-nullable), `DELETE /api/v1/achievements/:id` (xử lý HTTP `204 No Content` rỗng, không gọi `response.json()`).
  - Gắn `Authorization: Bearer <access_token>`, refresh tối đa 1 lần khi `401` trong đúng phiên ban đầu, không tự retry thao tác ghi sau lỗi mạng/timeout và **không fallback sang `localStorage`** khi Backend lỗi.
  - Ánh xạ lỗi theo contract: `400 VALIDATION_ERROR -> "invalid-data"`, `401 UNAUTHENTICATED -> "unauthenticated"`, `404 ACHIEVEMENT_NOT_FOUND -> "not-found"`, `503 ACHIEVEMENT_STORAGE_UNAVAILABLE` / network / timeout -> `"unavailable"`.
- Mở rộng model & validation (`src/features/cv-builder/types/achievement.ts`, `achievement-repository.ts`, `achievement-development-storage.ts`):
  - Hỗ trợ đủ 14 trường theo contract (`id`, `title`, `description`, `itemType`, `sourceType`, `githubRepoUrl`, `repoDescriptionRaw`, `role`, `techStack`, `personalContribution`, `startDate`, `endDate`, `createdAt`, `updatedAt`) với các trường mở rộng tùy chọn để giữ tương thích ngược 100% với bản ghi cục bộ hiện tại.
  - Bổ sung `buildAchievementFormPatch()` để form chỉnh sửa tối giản `{ title, description }` chỉ gửi các trường thực sự thay đổi và không ghi đè metadata ẩn; cập nhật `createDevelopmentAchievementRepository().update()` giữ nguyên metadata chưa sửa; bổ sung `createGitHubAchievementInput()` mapping đúng metadata GitHub theo `BR-CV-06` (không tự sao chép `description`/README thành `personalContribution` khi người dùng chưa xác nhận).

### 2. Các màn hình đã tích hợp Backend

- **Tab Achievement Library trên Dashboard (`src/features/cv-builder/components/cv-builder-dashboard.tsx`):**
  - Chuyển sang `resolveAchievementPersistenceMode()`: đã đăng nhập bắt buộc dùng `createHttpAchievementRepository`, chưa đăng nhập trong `development` có opt-in mới dùng Development Storage; lỗi API hiển thị trạng thái lỗi + nút `Thử lại`, không fallback `localStorage` và không tự đồng bộ dữ liệu `localStorage` lên tài khoản thật.
  - Hoàn thiện luồng tải danh sách, tạo mới, xem chi tiết (hiển thị read-only metadata mở rộng nếu có), chỉnh sửa (chỉ PATCH trường thay đổi), xóa có xác nhận (`window.confirm`), cùng các trạng thái loading, empty, validation, `auth-required`, `auth-expired` và lỗi.
- **Achievement Picker & CV Editor (`src/features/cv-builder/components/cv-editor-form.tsx`, `cv-builder-workspace.tsx`, `src/features/cv-builder/i18n/vi.ts`):**
  - Nối `activeAchievementRepository` và `achievementPersistenceMode` từ Workspace vào `CvEditorForm`.
  - Giữ nguyên `createCvAchievementSnapshot()`: sao chép dữ liệu theo giá trị vào `CvDocument.achievements` (ID độc lập, chỉ ghi xuống DB khi người dùng bấm `Lưu CV`; sửa hoặc xóa thành tựu gốc trong thư viện không làm đổi CV đã lưu).
  - Giữ nguyên chức năng GitHub Import (`github-project-import-dialog.tsx`) hoạt động bình thường.

### 3. Xử lý 4 vấn đề Authentication

1. **Single-flight token refresh (`src/lib/auth/auth-session.ts`, `src/lib/auth/auth-token-coordinator.ts`, `src/lib/auth/auth-provider.tsx`):**
   - Tạo `AuthTokenCoordinator`: các request đồng thời cùng phiên dùng chung một `inFlightRefresh` promise, không gọi `refreshSession()` trùng lặp; request đến sau mang `failedAccessToken` cũ khi phiên đã refresh nhận ngay token mới; đổi tài khoản (`syncSession`) hoặc đăng xuất (`beginSignOut`) tăng `accountEpoch` đồng bộ ngay lập tức, xóa `inFlightRefresh` và hủy/bỏ qua mọi kết quả refresh cũ đang chờ.
2. **Session expiration & account switching (`src/lib/auth/authenticated-fetch.ts` + cả 4 HTTP adapters):**
   - `notifySessionExpired(context)` nhận `{ expectedAccountEpoch, expectedUserId, failedAccessToken }`, bỏ qua 401 trễ của phiên/tài khoản cũ hoặc token cũ sau khi đã refresh thành công.
   - Tạo helper dùng chung `executeAuthenticatedFetch()` và áp dụng cho cả 4 HTTP adapters (`cv-http-repository.ts`, `cv-profile-http-adapter.ts`, `cv-ai-assistant-http-adapter.ts`, `achievement-http-repository.ts`): khóa request theo `(expectedAccountEpoch, expectedUserId)` ban đầu, không retry bằng token tài khoản mới khi 401 đến sau lúc đổi tài khoản, và không cập nhật UI/lưu nháp sang tài khoản mới.
3. **SeekerBot account boundary (`src/features/cv-builder/lib/cv-persistence-mode.ts`, `cv-builder-workspace.tsx`, `cv-ai-assistant-panel.tsx`):**
   - Dùng `buildAssistantScopeKey()` gồm `persistenceMode`, `userId`/`guest`/`development-local`, `accountEpoch`, `recordId` và `startingPoint`.
   - Khi đổi tài khoản/phiên: remount và reset sạch hội thoại, hủy request AI đang chạy (`AbortController`/`controller.cancel()`), chặn phản hồi AI trễ (`previousScopeRef.current !== requestScopeKey`), và lọc bỏ pending inline suggestions thuộc scope cũ (`assistantScopeKeyRef`).
4. **Dashboard, Modal & Achievement Picker account boundary (`cv-builder-dashboard.tsx`, `cv-builder-workspace.tsx`, `cv-editor-form.tsx`):**
   - Hardening `deleteCvRecord()` và mọi thao tác bất đồng bộ sau `await` (load/create/edit/detail/delete CV & Achievement, `saveCv()`, `selectAchievement()`) bằng `isDashboardSessionCurrent()` / `auth.getSessionContext()` kết hợp version ref.
   - Modal Achievement lưu `(openedAccountEpoch, openedUserId)` và tự đóng/chặn lưu nếu phiên đã đổi; đổi tài khoản trên `CvBuilderWorkspace` dọn sạch bản nháp và đóng/reset `CvEditorForm` Achievement Picker ngay lập tức.

### 4. Các file đã tạo / chỉnh sửa

- **Auth & Shared HTTP:** `src/lib/auth/auth-session.ts`, `src/lib/auth/auth-token-coordinator.ts` (mới), `src/lib/auth/auth-provider.tsx`, `src/lib/auth/authenticated-fetch.ts` (mới).
- **Achievement & Persistence:** `src/features/cv-builder/types/achievement.ts`, `src/features/cv-builder/lib/achievement-repository.ts`, `src/features/cv-builder/lib/achievement-development-storage.ts`, `src/features/cv-builder/lib/achievement-http-repository.ts` (mới), `src/features/cv-builder/lib/cv-persistence-mode.ts`, `src/features/cv-builder/lib/cv-http-repository.ts`, `src/features/cv-builder/lib/cv-profile-http-adapter.ts`, `src/features/cv-builder/lib/cv-ai-assistant-http-adapter.ts`.
- **UI & Copy:** `src/features/cv-builder/components/cv-builder-dashboard.tsx`, `src/features/cv-builder/components/cv-builder-workspace.tsx`, `src/features/cv-builder/components/cv-editor-form.tsx`, `src/features/cv-builder/components/cv-ai-assistant-panel.tsx`, `src/features/cv-builder/i18n/vi.ts`.
- **Cấu hình & Tài liệu:** `next.config.ts` (hỗ trợ `HIREUS_NEXT_DIST_DIR` tùy chọn cho mock browser test), `contracts/README.md`, `SESSION_HANDOFF.md`.
- **Tests & Scripts:** `src/lib/auth/auth-token-coordinator.test.ts` (mới), `src/lib/auth/authenticated-fetch.test.ts` (mới), `src/lib/auth/auth-session.test.ts`, `src/features/cv-builder/lib/achievement-http-repository.test.ts` (mới), `src/features/cv-builder/lib/achievement-repository.test.ts`, `src/features/cv-builder/lib/cv-http-repository.test.ts`, `src/features/cv-builder/lib/cv-profile-http-adapter.test.ts`, `src/features/cv-builder/lib/cv-ai-assistant-http-adapter.test.ts`, `src/features/cv-builder/components/achievement-account-boundary.test.tsx` (mới), `scripts/verify-achievement-and-auth-mock-browser.mjs` (mới), `scripts/verify-achievement-browser-real.mjs` (mới).

### 5. Kết quả kiểm thử (14/12/2026 — Mock verified / Local build)

- `node .\node_modules\vitest\vitest.mjs run --configLoader runner`: **PASS — 31 files / 278 tests** (gồm unit tests cho Achievement HTTP Repository, snapshot independence, GitHub metadata mapping `BR-CV-06`, single-flight refresh, `authenticated-fetch`, race conditions ở cả 4 HTTP adapters, và component/scope tests).
- `node scripts\verify-achievement-and-auth-mock-browser.mjs` (Microsoft Edge headless + Playwright Core + mock HTTP cục bộ cô lập, 0 request ra ngoài): **PASS 4/4 kịch bản** (Achievement CRUD + giữ metadata ẩn khi PATCH + lỗi 503 không fallback `localStorage` + Snapshot Independence; Single-flight refresh 1 lần khi nhiều API cùng gặp `401`; Account switching đa tab cô lập Dashboard/`deleteCvRecord` 401 trễ, đóng Modal Achievement đang mở, reset SeekerBot & Achievement Picker).
- `npx tsc --noEmit`: **PASS**
- `npm run lint`: **PASS** (`0` lỗi, `0` cảnh báo)
- `npm run build`: **PASS** (`/`, `/_not-found`, `/auth/callback`, `/cv-builder`, `/cv-builder/[id]`, `/cv-builder/new`, `/login`, `Proxy`)
- `node --check scripts\verify-achievement-and-auth-mock-browser.mjs` & `node --check scripts\verify-achievement-browser-real.mjs` (kèm dry-run an toàn): **PASS**
- `git diff --check`: **PASS**

### 6. Chức năng còn dùng Development Storage

- Chỉ kích hoạt khi **chưa đăng nhập**, `NODE_ENV === "development"`, và có opt-in thủ công qua `sessionStorage` trong menu Developer:
  - CV cục bộ (`createDevelopmentCvRepository`).
  - Achievement Library cục bộ (`createDevelopmentAchievementRepository`).
  - Profile Auto-fill mô phỏng (`createCvProfileAdapter`).
  - GitHub Import mock (`createGitHubRepositoryDevelopmentMock` trong dialog).
- Khi đã đăng nhập, CV, Profile, SeekerBot và Achievement Library đều dùng Backend HTTP API và **không fallback về `localStorage`/fixture**.

### 7. Blocker còn lại

- **Chưa chạy migration `003` và `004` trên Supabase remote (`vnweiekdhponsnfwgurk`):** đang chờ database owner review và áp dụng, do đó **chưa nghiệm thu Supabase thật** cho Achievement Library, CV Persistence hay Profile Auto-fill (chỉ mới verified bằng mock HTTP + build/test cục bộ).
- Xuất PDF (`cv-pdf-export.ts`) vẫn là raster (`html2canvas` + `jsPDF`), chưa có lớp text cho ATS (thuộc task tiếp theo, ngoài phạm vi đợt này).

### 8. Hướng dẫn nghiệm thu sau khi migration `003` và `004` được triển khai

1. Database owner áp dụng `003_user_profiles_auth_profile.sql` và `004_cv_builder_cluster1.sql` trên Supabase (`vnweiekdhponsnfwgurk`) theo hướng dẫn của Backend (`D:\Backend\database\MIGRATION_GUIDE_003_004.md`).
2. Tại `D:\Backend`, khởi động server và chạy các script nghiệm thu tích hợp thật với 2 tài khoản test chuyên dụng (`test:integration:supabase`, `test:integration:cv`, `test:integration:achievement` — bật cờ cho phép mutation theo hướng dẫn Backend).
3. Tại `D:\Frontend`, khởi động `npm run dev` (hoặc `npm run start` sau build) và chạy lần lượt:
   - Kịch bản CV thật: `$env:TC_CV_01_ALLOW_REAL_RUN='true'; node scripts/verify-tc-cv-01-real.mjs`
   - Kịch bản Achievement Library thật: `$env:ACHIEVEMENT_REAL_RUN='true'; node scripts/verify-achievement-browser-real.mjs`
4. Xác minh trên trình duyệt thật 2 tài khoản A và B: tạo/sửa/xóa Achievement, reload trang, chọn vào CV -> lưu CV -> sửa/xóa gốc -> kiểm tra snapshot giữ nguyên, và xác nhận cách ly dữ liệu khi logout / đổi tài khoản.

---

## Trạng thái trước đó — Stage 9.5A–9.5B: Frontend Supabase Auth & Real CV HTTP Persistence (14/12/2026)

- **Đã triển khai ở Frontend (chờ DB owner chạy migration `003` và `004` trên Supabase remote để nghiệm thu thật):**
  - **Stage 9.5A — Authentication (`@supabase/supabase-js` + `@supabase/ssr`):**
    - Đã đồng bộ `.env.local` và `.env.example` với `NEXT_PUBLIC_SUPABASE_URL` (`https://vnweiekdhponsnfwgurk.supabase.co`) và `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (không dùng service-role/secret key).
    - Tạo Supabase client/server/proxy (`src/lib/supabase/config.ts`, `client.ts`, `server.ts`, `proxy.ts`, `src/proxy.ts` chuẩn Next.js 16), `AuthProvider` (`src/lib/auth/auth-session.ts`, `auth-provider.tsx`), `/auth/callback` (`src/app/auth/callback/route.ts`), và `/login` (`src/app/login/page.tsx`, `src/components/auth/login-card.tsx`, `login-card.module.css` theo token `ui_context.md`), bọc `<AuthProvider>` trong `src/app/layout.tsx`.
  - **Stage 9.5B — HTTP Persistence, Profile Auto-fill thật & SeekerBot JWT:**
    - `src/features/cv-builder/lib/cv-persistence-mode.ts`: tài khoản đã đăng nhập luôn ưu tiên `"backend"`, không fallback về `localStorage` hay fixture khi API lỗi.
    - `src/features/cv-builder/lib/cv-http-repository.ts`: tích hợp đủ `GET /api/v1/cv-templates`, `GET /api/v1/cvs`, `POST /api/v1/cvs` (server cấp UUID, không gửi `userId`/`ownerId`), `GET /api/v1/cvs/:id`, `PATCH /api/v1/cvs/:id` (giữ nguyên chuỗi microsecond `updatedAt` làm `expectedUpdatedAt`), `DELETE /api/v1/cvs/:id`, refresh token 1 lần khi `401`.
    - `src/features/cv-builder/lib/cv-profile-http-adapter.ts`: gọi `GET /api/v1/me/profile` kèm Bearer token, không fallback fixture khi lỗi.
    - `src/features/cv-builder/lib/cv-ai-assistant-http-adapter.ts` + `cv-ai-assistant-panel.tsx`: gắn Bearer token từ `useAuth()` + refresh 1 lần khi `401`, không tự lưu CV sau Accept.
    - Cập nhật `cv-builder-dashboard.tsx` (Auth bar, tải danh sách từ Backend, xóa `records` khi logout/đổi tài khoản, nút `Xóa CV` có xác nhận), `cv-builder-workspace.tsx` (POST tạo CV chuyển route, PATCH `expectedUpdatedAt`, banner `409 CV_REVISION_CONFLICT` giữ bản nháp + tải lại sau xác nhận, giữ bản nháp khi `401`, xóa state khi logout/đổi tài khoản, Profile Auto-fill thật), `cv-template-selector.tsx` & `cv-preview.tsx` (tôn trọng catalog `isActive` và `isAtsFriendly: null`), `i18n/vi.ts`, `styles/cv-builder.module.css`.
  - **Kịch bản nghiệm thu thật PA4 (`TC-CV-01`):** Đã chuẩn bị `scripts/verify-tc-cv-01-real.mjs` (`playwright-core` + Edge, có cờ bảo vệ `TC_CV_01_ALLOW_REAL_RUN=true`).
- **Kết quả kiểm tra Frontend (14/12/2026 — Mock verified / Local build):**
  - `npx tsc --noEmit`: **PASS**
  - `npm run lint`: **PASS**
  - `node .\node_modules\vitest\vitest.mjs run --configLoader runner`: **PASS — 27 files / 256 tests** (gồm thêm test Auth/PersistenceMode, `cv-http-repository.test.ts`, `cv-profile-http-adapter.test.ts`, `cv-ai-assistant-http-adapter.test.ts`, `cv-persistence.test.ts`).
  - `npm run build` (`next build`): **PASS** (`/login`, `/auth/callback`, `/cv-builder`, `/cv-builder/new`, `/cv-builder/[id]`, `Proxy`).
  - `node --check scripts\verify-tc-cv-01-real.mjs`: **PASS**
  - `git diff --check`: **PASS**
- **Chưa hoàn thành / Chưa chạy:**
  - Chưa chạy nghiệm thu Supabase thật (`scripts/verify-tc-cv-01-real.mjs`) vì DB owner chưa chạy migration `003` và `004` trên `vnweiekdhponsnfwgurk`.
  - Achievement Library trên Frontend vẫn dùng Development Storage (Stage 9.4 Backend chưa triển khai).
  - PDF export vẫn là raster (`html2canvas` + `jsPDF`), chưa có lớp text cho ATS.

---

## Snapshot lịch sử trước đó (Core Demo Slice)

Trạng thái tại main, HEAD 8a464d4a418704fc303292dee41084dde3bb6471. Working tree còn thay đổi local, chưa commit/push.

## 1. Đã triển khai

- CV Builder demo tại /cv-builder; route / redirect đến đó.
- Form chỉnh sửa thông tin cá nhân, giới thiệu, học vấn, kinh nghiệm, dự án, kỹ năng và liên kết. Chỉ họ tên bắt buộc; email và URL được kiểm tra khi nhập.
- Live Preview dùng cùng một CvDocument với form; đổi template không làm mất nội dung. Có Modern Clean và Engineering Project-Focused.
- Có trạng thái bản nháp chưa lưu, dữ liệu demo tổng hợp, thông báo lỗi tại trường, xử lý section rỗng và URL ngoài an toàn.
- Dữ liệu chỉ ở React state trong phiên; tải lại trang trở về demo. Chưa có auth, API, Profile, persistence hay xuất PDF.

## 2. Cấu trúc và file quan trọng

- src/app/layout.tsx: lang vi, Inter và metadata.
- src/app/globals.css: design tokens và base styles.
- src/app/page.tsx: redirect từ /.
- src/app/cv-builder/page.tsx: route Server Component.
- src/features/cv-builder/components/: workspace, form, preview, selector và hai template.
- src/features/cv-builder/data/demo-cv.ts: dữ liệu minh họa.
- src/features/cv-builder/i18n/vi.ts: copy tiếng Việt và validation messages.
- src/features/cv-builder/lib/: validation, safe URL và section helpers.
- src/features/cv-builder/styles/: CSS Modules cho editor và CV paper.
- src/features/cv-builder/types/cv-document.ts: model CV và template.
- specs/001-cv-builder-core/: spec, plan, research, model, quickstart và tasks.
- contracts/README.md: ranh giới sở hữu REST contract.

Route page là Server Component; CvBuilderWorkspace là Client Component sở hữu document, template, touched fields và mobile view mode. Không thêm state layer, API client hay UI dependency.

## 3. Design System và UI

Quy chuẩn chuẩn là .agents/rules/ui_context.md, được làm rõ trong commit hiện tại. UI dùng palette ember/ash và semantic status tokens; Inter có Vietnamese subset; typography, spacing, radius, control size và focus ring dùng tokens trong src/app/globals.css. Phong cách warm-minimal, hairline borders, không hard shadow; lỗi dùng cặp danger foreground/background và luôn có nhãn. Copy giao diện tập trung trong i18n/vi.ts. Local spec/plan/research đã được cập nhật để bỏ quyết định Palette A cũ.

Giữ giao diện tiếng Việt. Hai pane editor/preview và mobile switcher phục vụ luồng live preview; không thêm điều hướng/auth chưa có yêu cầu.

## 4. Quyết định kỹ thuật đã chốt

- Next.js 16.4.6, React/React DOM 19.3.0, TypeScript 5.9.3, npm, App Router, alias @/\*; không dùng Tailwind.
- Đã pin next và eslint-config-next ở 16.4.6 trong package.json cùng package-lock.json để nhận bản vá bảo mật và giữ đồng bộ rule lint với framework.
- next.config.ts bật experimental.agentUpgrade = "security" theo chế độ bảo mật mà Next.js 16.4.6 hỗ trợ.
- Tên đầy đủ là trường bắt buộc duy nhất; UI lát cắt này dùng tiếng Việt.
- Frontend không tự định nghĩa API: Backend sở hữu contract. contracts/README.md hiện chỉ có hướng dẫn, chưa có schema CV/Profile/OpenAPI.
- Dữ liệu là demo trong memory; không giả lập lưu thành công hay tích hợp tài khoản.

## 5. Git và thay đổi local

- Branch main đang đồng bộ origin/main tại HEAD nêu trên.
- Tracked modified: src/app/globals.css, src/app/layout.tsx, src/app/page.tsx.
- Untracked: specs/001-cv-builder-core/, src/app/cv-builder/, src/features/cv-builder/.
- package.json và lockfile không đổi. Không có entry trong git stash list tại lúc tạo handoff.
- Chưa commit/push. Hãy giữ nguyên toàn bộ thay đổi này; không reset/clean hoặc ghi đè.

## 6. Kiểm tra

- Sau lần đồng bộ UI mới nhất: npm run lint, npx tsc --noEmit, npm run build đều pass; route được prerender.
- Production smoke test: / trả 307 đến /cv-builder; HTML route có nội dung tiếng Việt và Modern Clean.
- git diff --check pass.
- 10 assertion trực tiếp cho validation đã pass trước khi chuyển message sang file i18n; nên chạy lại sau thay đổi đó. Repository chưa cấu hình test script/framework.
- Chưa kiểm tra trực quan hoặc chạy acceptance flow đầy đủ trên browser. Trong tasks.md, T011, T015, T019 và T020 còn unchecked.

## 7. Còn thiếu và bước tiếp theo

- Chạy manual flow trong specs/001-cv-builder-core/quickstart.md: sửa/blur field, thêm-xóa từng section, URL không an toàn, đổi template, empty/long content, mobile không cuộn ngang và trạng thái chưa lưu.
- Có contract được Backend duyệt trước khi làm save/open, Profile, auth/session hoặc API integration. Ghi contract path và source revision vào spec/report.
- Persistence, Profile auto-fill, dashboard, AI/SeekerBot, tailoring theo JD, GitHub import, print/PDF đều ngoài phạm vi slice hiện tại.
- Yêu cầu trước đó về nghiên cứu RenderCV và cải thiện CV Builder bị ngắt; chưa có nghiên cứu RenderCV hay thay đổi nào dựa trên yêu cầu đó.
- Nguồn nghiệp vụ đã tham khảo qua PROJECT_SOURCES.md; revision CNPM-Docs được ghi trong spec là 5777fba54cb0817b1497cf6a8c164835b78143a1. Khi tiếp tục feature nghiệp vụ, xác minh lại checkout/tài liệu theo chỉ dẫn hiện tại trong PROJECT_SOURCES.md.

## 8. Bảo vệ công việc thành viên khác

Không xóa, stash-pop, reset, rebase hoặc ghi đè thay đổi local nếu chưa xác định rõ quyền sở hữu. Không sửa Backend/CNPM-Docs, generated Spec Kit integration, dependencies hay file ngoài phạm vi. Trước khi bàn giao, xem cả tracked và untracked diff; chỉ commit/push khi được yêu cầu.
