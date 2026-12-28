# Kiểm tra, triển khai và giới hạn evidence

## Commands thực có

Chạy tại root candidate, không đổi Frontend/Backend gốc. Manifest chỉ có dev/build/start/lint/test; không có npm run test:e2e.

```powershell
# Kiểm tra dependency tree và advisory; audit chỉ đọc, không tự audit fix.
npm ls --all
npm audit --json
npm audit --omit=dev --json
# Source gates và toàn bộ Vitest, không skip hoặc giảm tests.
npm run lint
npx tsc --noEmit --incremental false
npm test
npm run build
# Chạy server local sau build khi môi trường/runtime đã được cấp phép.
npm run start
```

npm ci dùng cho setup sạch theo lockfile, không cần lặp chỉ vì sửa Markdown; không --force/--legacy-peer-deps/peer override. Tests mặc định Vitest là unit/mock; fullstack runtime và browser harness không tự chạy bởi npm test.

## Deployment checklist kỹ thuật

Cấu hình NEXT_PUBLIC_* trước build và restart/build khi đổi public settings. SITE_URL là canonical Frontend origin đã đăng ký callback; BFF server base có thể dùng BACKEND_URL/VMI_BACKEND_URL. Browser API base phải reachable từ client và Backend CORS phải cho phép origin dự kiến. Không lấy service-role/DB/AI secrets sang Frontend.

Next production server cần output build, traced font/CSS và Chromium cho PDF. HIREUS_NEXT_DIST_DIR hỗ trợ build directory riêng; runtime start phải dùng cùng setting/build. Không hứa static export hoặc serverless Chromium khi chưa chứng minh platform support.

Giữ HIREUS_PDF_ALLOW_DEV_NO_AUTH=false và HIREUS_PDF_ALLOW_UNSANDBOXED_CHROMIUM=false. Trong production, API auth boundary vẫn độc lập Proxy/layout. Sandbox requested không chứng minh OS enforcement.

## Baseline và exception

GR-FE-02 đã nghiệm thu npm ci, audit full/production0 findings, lint/type/build, Vitest345/345, targeted32/32, browser mock45/45 và local PDF HTTP200. Đây là historical checkpoint evidence; GR-FE-03 ghi kết quả fresh riêng ở reports ngoài repository. Không cộng Job Tracking152 tests hoặc Backend tests vào345 Vitest.

ESLint9.39.5 EOL được Tech Lead duyệt tạm theo EXC-FE-ESLINT-001 ngày26/12/2026, owner Tech Lead, hết hạn25/01/2027 00:00+07. Không weaken rules, force/legacy-peer-deps hoặc ép ESLint10. Theo dõi advisory/compatible upgrade path; reassess khi có thay đổi và trước release, không gia hạn tự động. Audit0 không loại bỏ EOL risk.

Sáu optional WASM packages có lock entries được phân loại informational theo GR-FE-02E; npm ls extraneous không tự là missing/invalid. Nhánh sharp có optional production reachability theo platform nên không gọi cả sáu là dev-only hoặc xóa thủ công.

## Các bước cần approval/môi trường riêng

Scripts verify-*-real và scripts/ats có thể gọi Backend/Supabase hoặc ghi dữ liệu; không chạy như smoke mặc định. Chỉ dùng dedicated synthetic accounts, explicit mutation approval và isolated data boundary theo owner. Không chạy migration/sync database hoặc AI/models để làm docs PASS.

OPEN: Google OAuth thật, production Backend/VMI fail-closed/ownership, real fullstack E2E, cross-user runtime isolation, OS Chromium sandbox enforcement, Job Tracking independent verification, supported ESLint upgrade. PA04/screenshots hoặc local PDF không đóng các mục này. GR-FE-03 không phải release acceptance.
