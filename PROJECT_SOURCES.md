# Nguồn yêu cầu và trạng thái tài liệu HireUS

Nguồn hành vi ưu tiên là Docs-HireUS-Tools docs/PA02/Submission/Requirements_Analysis.md v1.1 (13/11/2026). Checkout chính thức đã review tại revision87117be061e86a5f23037ef61953dfb34b0e0edd. Khi cùng nội dung có revision mới, đối chiếu nội dung/lịch sử, không dùng mtime hoặc code hiện tại để sửa lại requirement.

Trong workspace chuẩn, documents là repository song song với Frontend. Với isolated candidate, đường dẫn ../documents có thể không tồn tại; dùng checkout documents được người dùng cấp, không tự clone/fetch/sync hoặc đổi tên để làm link hợp lệ. Source quy tắc là .agents/rules/source-of-truth.md trong repo tài liệu.

| Loại nguồn | File trong documents checkout | Cách dùng |
| --- | --- | --- |
| PA01 | docs/PA01/Submission/Project_Proposal.md | Bối cảnh/kế hoạch, chỉ phần chưa bị PA02 thay |
| PA02 v1.1 | docs/PA02/Submission/Requirements_Analysis.md | FR/BR/NFR/UC và behavior ưu tiên |
| PA03 v1.0 | docs/PA03/Submission/Design_Report.md | Kiến trúc/schema design target, không tự là business approval |
| PA04 v1.0 | docs/PA04/Submission/Test_Report.md | Test/evidence lịch sử, không chứng minh current integrated runtime |

Approved route/auth decisions GR-FE-01.2A.1/1.2B bổ sung nơi PA02 chưa chốt: public /, unified /login có signup/Google, safe deep-link return/default /dashboard, protected App Shell và independent API auth. Không tự chốt Profile mapping còn thiếu.

Requirement/code conflict phải được ghi gap và owner. Ví dụ FR-JM-11 yêu cầu confirmation trước scoring; code/Backend contract một bước có note17/12 nhưng approval provenance cần Dũng/Tech Lead đối chiếu. Không đổi PA02 hoặc thêm lại feature chỉ để docs khớp.

Backend sở hữu contracts, xem [contracts/README.md](contracts/README.md). Frontend consumer adapters không là contract nguồn thứ hai. Current operational guides: [README](README.md), [architecture/auth/API](docs/architecture-api.md), [CV/PDF](docs/cv-builder-pdf.md), [testing/deployment](docs/testing-deployment.md).

Core demo specs và SESSION_HANDOFF giữ lịch sử theo thời điểm, không thay current source hoặc verification. Chỉ sửa repo tài liệu khi có phạm vi riêng; không commit/push/pull/merge do tác vụ đọc/đối chiếu này.
