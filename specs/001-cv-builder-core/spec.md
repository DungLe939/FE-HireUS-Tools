> **Ghi chú GR-FE-03 (26/12/2026): tài liệu lịch sử.** Nội dung dưới ghi lại core/demo hoặc checkpoint cũ, không là current setup, approved behavior hoặc integrated verification. Xem [README hiện tại](../../README.md) và [CV/PDF guide](../../docs/cv-builder-pdf.md); source hierarchy ở PROJECT_SOURCES.md. Không kế thừa claims runtime/counter cũ cho candidate hiện tại.

# Feature Specification: CV Builder Core — Trình chỉnh sửa, xem trước trực tiếp và mẫu CV

**Feature Branch**: 001-cv-builder-core (Spec Kit directory; Git branch remains main)
**Created**: 2026-11-14
**Status**: Draft
**Input**: Yêu cầu triển khai lát cắt Frontend đầu tiên cho CV Builder: trình chỉnh sửa, live preview và hai mẫu CV; dữ liệu demo độc lập, không tích hợp Backend.

## User Scenarios & Testing

### User Story 1 - Nhập và chỉnh sửa nội dung CV (Priority: P1)

Là sinh viên hoặc người tìm việc, tôi muốn nhập và chỉnh sửa các thông tin CV cơ bản để xem ngay nội dung mình đang tạo.

**Why this priority**: Đây là tác vụ cốt lõi để người dùng bắt đầu tạo CV.

**Independent Test**: Mở trình chỉnh sửa, sửa thông tin cá nhân hoặc phần giới thiệu, rồi xác nhận nội dung tương ứng xuất hiện trong bản xem trước mà không tải lại trang.

**Acceptance Scenarios**:

1. **Given** người dùng mở trình chỉnh sửa với dữ liệu demo, **When** họ thay đổi họ tên, thông tin liên hệ hoặc phần giới thiệu, **Then** bản xem trước phản ánh giá trị mới ngay.
2. **Given** người dùng xóa họ tên, **When** họ rời trường nhập, **Then** trình chỉnh sửa báo họ tên là bắt buộc và bản xem trước vẫn ở trạng thái an toàn, không bị lỗi.
3. **Given** email hoặc đường dẫn được nhập sai định dạng, **When** người dùng rời trường tương ứng, **Then** giao diện hiển thị thông báo tại trường đó.

### User Story 2 - Quản lý các mục CV (Priority: P1)

Là người tạo CV, tôi muốn thêm và xóa các mục học vấn, kinh nghiệm, dự án, kỹ năng và liên kết để điều chỉnh nội dung theo hồ sơ của mình.

**Why this priority**: Các mục này cung cấp nội dung cần thiết cho một CV kỹ thuật và phải cùng phản ánh trong preview.

**Independent Test**: Thêm một mục dự án, nhập nội dung, rồi xóa mục đó; xác nhận preview thay đổi tương ứng.

**Acceptance Scenarios**:

1. **Given** người dùng đang sửa CV, **When** họ thêm hoặc xóa học vấn, kinh nghiệm hay dự án, **Then** biểu mẫu và preview cập nhật cùng nội dung.
2. **Given** một phần không có mục nào, **When** người dùng xem preview, **Then** phần trống không chiếm chỗ hoặc hiển thị dữ liệu giả.
3. **Given** người dùng thêm hoặc xóa kỹ năng hay liên kết, **When** nội dung thay đổi, **Then** preview phản ánh đúng danh sách hiện tại.

### User Story 3 - Chọn mẫu trình bày (Priority: P2)

Là người tạo CV, tôi muốn đổi giữa hai mẫu để chọn cách trình bày phù hợp mà không phải nhập lại nội dung.

**Why this priority**: Đổi cách trình bày là giá trị chính của mẫu CV, nhưng cần có nội dung chỉnh sửa trước.

**Independent Test**: Nhập dữ liệu, chuyển qua lại giữa Modern Clean và Engineering Project-Focused, rồi xác nhận toàn bộ dữ liệu vẫn còn.

**Acceptance Scenarios**:

1. **Given** một CV đang được chỉnh sửa, **When** người dùng chọn mẫu còn lại, **Then** preview đổi bố cục nhưng giữ nguyên dữ liệu.
2. **Given** người dùng mở CV Builder lần đầu, **When** preview được hiển thị, **Then** Modern Clean là mẫu mặc định.

### Edge Cases

- Họ tên để trống hoặc chỉ chứa khoảng trắng.
- Email hoặc URL không hợp lệ; scheme của URL không phải HTTP/HTTPS.
- Danh sách học vấn, kinh nghiệm, dự án, kỹ năng hoặc liên kết rỗng.
- Nội dung dài trong mô tả dự án hoặc kinh nghiệm.
- Người dùng xóa mục cuối cùng trong một danh sách.
- Màn hình hẹp không đủ chỗ cho form và preview cạnh nhau.
- Chuyển mẫu khi một hoặc nhiều trường còn trống.

## Requirements

### Functional Requirements

- **FR-001**: Người dùng có thể mở một CV nháp demo tại điểm truy cập CV Builder mà không cần đăng nhập.
- **FR-002**: Người dùng có thể nhập và chỉnh sửa thông tin cá nhân, liên hệ, phần giới thiệu, học vấn, kinh nghiệm, dự án, kỹ năng và liên kết.
- **FR-003**: Họ tên là trường bắt buộc. Email là tùy chọn nhưng phải đúng định dạng khi được nhập. Liên kết chỉ được mở như đường dẫn khi dùng giao thức HTTP hoặc HTTPS.
- **FR-004**: Bản xem trước phản ánh cùng dữ liệu đang chỉnh sửa ngay trong phiên hiện tại, không cần tải lại trang hoặc gọi dịch vụ bên ngoài.
- **FR-005**: Người dùng có thể thêm và xóa các mục học vấn, kinh nghiệm, dự án, kỹ năng và liên kết; mục bị xóa không còn xuất hiện trong preview.
- **FR-006**: Người dùng có thể chuyển giữa Modern Clean và Engineering Project-Focused. Modern Clean được chọn mặc định; đổi mẫu không làm mất hoặc thay đổi nội dung CV.
- **FR-007**: Nội dung của section rỗng được xử lý gọn; văn bản dài không làm bố cục chính tràn khỏi vùng xem trước.
- **FR-008**: Giao diện dùng tiếng Việt, có nhãn trường rõ ràng, thông báo lỗi gắn với trường, trạng thái focus nhìn thấy được, đáp ứng tương phản WCAG AA và có thể sử dụng bằng bàn phím trên desktop, tablet và mobile. Trạng thái không được biểu đạt chỉ bằng màu sắc.
- **FR-009**: Giao diện CV Builder sử dụng semantic tokens và typography chung được định nghĩa trong `.agents/rules/ui_context.md`; hai mẫu CV có thể khác bố cục nhưng không tạo bảng màu ứng dụng riêng.
- **FR-010**: Giao diện phải thể hiện rõ đây là bản nháp demo chưa được lưu. Không được thông báo lưu thành công hoặc ngụ ý dữ liệu được lưu bền vững.
- **FR-011**: Các liên kết ngoài không an toàn hoặc sai định dạng không được render thành liên kết có thể bấm.

### Key Entities

- **CV Draft**: Nội dung hiện tại của CV gồm thông tin cá nhân/liên hệ, phần giới thiệu, học vấn, kinh nghiệm, dự án, kỹ năng và liên kết.
- **CV Section Item**: Một mục độc lập thuộc học vấn, kinh nghiệm, dự án, kỹ năng hoặc liên kết.
- **Template Selection**: Lựa chọn giữa Modern Clean và Engineering Project-Focused; thay đổi cách trình bày, không đổi CV Draft.

### Success Criteria

- **SC-001**: Thay đổi thông tin trong form được phản ánh trong preview mà không tải lại trang hay gửi request đến Backend.
- **SC-002**: Thêm hoặc xóa mục và chuyển mẫu giữ dữ liệu còn lại chính xác.
- **SC-003**: Họ tên trống, email sai định dạng và URL không an toàn được phát hiện tại trường liên quan.
- **SC-004**: Các section rỗng không hiển thị nội dung giả; văn bản dài vẫn đọc được trong preview.
- **SC-005**: Người dùng có thể thao tác trên màn hình hẹp mà không cần cuộn ngang toàn trang.
- **SC-006**: Dữ liệu demo được nhận diện rõ là chưa lưu và không tạo cảm giác đã tích hợp tài khoản hay Backend.

## Assumptions and Boundaries

- Đây là một lát cắt frontend dùng dữ liệu demo trong phiên hiện tại. Tải lại trang sẽ khôi phục dữ liệu mẫu.
- Người dùng đã xác nhận họ tên là trường duy nhất bắt buộc và giao diện của lát cắt này dùng tiếng Việt.
- Hai mẫu CV là lựa chọn cho phạm vi feature này. Hình thức giao diện tuân theo UI context mới nhất của repository.
- Chưa có API contract trong Frontend hoặc Backend để lưu CV, lấy Profile, hoặc đăng nhập. Các phần đó không thuộc lát cắt này.
- Ngoài phạm vi: authentication, Profile Auto-fill, Save/Open bền vững, SeekerBot/AI, STAR, tailoring theo JD, Achievement Library, GitHub Import, Print Preview/PDF Export, CV Dashboard và các Epic khác.
- Lỗi của AI hoặc Backend không áp dụng vì lát cắt này không gọi các dịch vụ đó.

## Source Traceability

- Nguồn yêu cầu chung: CNPM-Docs, revision 5777fba54cb0817b1497cf6a8c164835b78143a1.
- Đường dẫn đã tham khảo: docs/Week01/Submission/Project_Proposal.md, docs/PROJECT_CONTEXT.md, docs/Week01/Team_Decision/Material/HireUS_Implementation_Plan.md, docs/Week02/Submission/Requirements_Analysis.md và docs/Week02/Submission/README.md.
- Requirements Analysis liên quan: FR-CV-02, FR-CV-05, BR-CV-04 và NFR-CV-01. Tài liệu cũng ghi nhận auth/Profile, lưu/mở và các Story khác nhưng chúng được loại khỏi lát cắt này theo scope đã giao.
- CNPM-Docs local checkout đang sau origin/main một commit; diff đã kiểm tra chỉ đổi ảnh Job Matching, không đổi nội dung CV. File Week02.zip chưa được theo dõi nhưng Requirements_Analysis.md bên trong trùng khớp byte-for-byte với file Submission đang dùng.
- API ownership và cách ghi nhận contract theo contracts/README.md; hiện chưa có schema API.
- Quy chuẩn visual được đối chiếu với `.agents/rules/ui_context.md` tại commit `8a464d4a418704fc303292dee41084dde3bb6471`; quy chuẩn này thay thế lựa chọn palette cục bộ trong bản plan trước đó.
