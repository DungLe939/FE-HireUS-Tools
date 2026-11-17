# HireUS Frontend — Session Handoff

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

- Next.js 16.4.6, React/React DOM 19.3.0, TypeScript 5.9.3, npm, App Router, alias @/*; không dùng Tailwind.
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
