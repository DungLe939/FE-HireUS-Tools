# CV Builder, Achievement, SeekerBot và PDF

## Create/edit/template/save

/cv-builder là danh sách CV; /cv-builder/new mở draft mới; /cv-builder/[id] mở bản đã lưu. App routes yêu cầu authenticated session. Profile autofill chỉ điền basic fields còn trống theo adapter hiện có; Profile mapping chưa được nguồn yêu cầu chốt đầy đủ, không tự thêm schema/field semantics.

CvBuilderWorkspace giữ document/template và live preview. Template selector đổi presentation, giữ nội dung. Save là nút tường minh: createCvDraftSnapshot chụp document/template/fingerprint, POST khi tạo, PATCH với nguyên chuỗi expectedUpdatedAt khi cập nhật. Không hứa autosave. Conflict409 giữ draft, yêu cầu người dùng quyết định reload; lỗi auth/network không giả lưu thành công. Kết quả về muộn bị bỏ khi route/account epoch/revision không còn đúng.

Authenticated mode dùng Backend HTTP, không fallback localStorage khi lỗi. Development adapters là opt-in development fixtures, không chứng minh persistence/account access thật và không thay page auth. Chỉ Save xác nhận thành công mới cập nhật saved baseline.

## Achievement và SeekerBot

Achievement Library cho quản lý bản ghi có quyền truy cập và sao chép mục được chọn vào CvDocument. Bản sao độc lập: sửa/xóa library gốc không tự đổi CV đã chụp. GitHub README/mô tả không chứng minh đóng góp cá nhân; người dùng phải xác nhận trước khi thêm.

SeekerBot nằm trong CV Builder, gửi phần CV được chọn/mode/prompt tới Backend contract, không giữ AI key ở browser. Gợi ý/advice không tự ghi vào CV hoặc tự Save. Người dùng xem original/suggestion, chọn Apply hoặc Dismiss; Undo áp dụng theo trạng thái gợi ý còn phù hợp, không dùng response cũ để ghi đè phiên/account mới. Lỗi provider giữ draft. SeekerBot không phải CV–JD scoring/Skill Gap.

## Server-side PDF path

CvPrintPreview gọi exportCvPdfFromServer từ cv-pdf-export.ts → POST /api/cv-builder/export-pdf → cv-pdf-route-handler.ts → ChromiumCvPdfRenderer. Handler chạy Node, xác minh Supabase user và cùng origin, validation/size/concurrency/deadline. Không dựa vào protected page layout để bảo vệ API.

Export dùng current document/template, có thể gồm unsaved draft hợp lệ; không tự Save CV hoặc ghi DB. Renderer dùng HTML/CSS + fonts để xuất PDF có text; html2canvas/jsPDF helper/dependencies còn được giữ như legacy, không xóa chỉ vì production path khác. Cleanup dead-code proposal cần riêng và call-graph evidence.

HTTP envelope tối đa256KiB; CvDocument tối đa200,000 UTF8 bytes; giới hạn10 trang và2 outstanding requests/user theo source. Các lỗi401/403/413/422/429/503/504 được ánh xạ để người dùng giữ CV và thử lại phù hợp; không biến lỗi renderer thành thành công.

## Deployment assets và security

playwright-core không tự bảo đảm có browser binary. Server phải có Chromium/Chrome/Edge tương thích; HIREUS_PDF_CHROMIUM_EXECUTABLE_PATH là optional server path, nếu đặt phải trỏ file có thật. Renderer tìm browser hệ thống/Playwright path theo source. Không ghi private machine-specific path vào template.

next.config.ts externalize playwright-core và trace assets/fonts/inter, src/app/globals.css, cv-templates.module.css. Production artifact phải mang các assets và browser/library dependencies phù hợp OS. Xem assets/fonts/inter/FONT_PROVENANCE.md.

Default yêu cầu chromiumSandbox=true, không fallback unsandboxed khi lỗi. HIREUS_PDF_ALLOW_UNSANDBOXED_CHROMIUM là escape hatch nguy hiểm trong source, không bật ở deployment được nghiệm thu. HIREUS_PDF_ALLOW_DEV_NO_AUTH chỉ dành development loopback; để false. **Sandbox requested khác OS enforcement independently verified**; hiện chưa có acceptance enforcement trên deployment OS.

Local PDF HTTP200/%PDF- đã verified ở GR-FE-02 bằng synthetic session; không đồng nghĩa universal ATS compatibility, pixel-perfect mọi CV hoặc production sandbox. isAtsFriendly chưa được chứng nhận không được ghi thành true trong docs. Browser/PDF runtime mới cần checkpoint riêng.
