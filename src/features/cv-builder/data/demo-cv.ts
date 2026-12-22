import type { CvDocument } from "@/features/cv-builder/types/cv-document";

// Tạo một hồ sơ tổng hợp nhất quán để minh họa CV Intern mà không giả làm người có thật.
export function createDemoCv(): CvDocument {
  return {
    personalInfo: {
      fullName: "Nguyễn Minh An",
      headline: "Frontend Developer Intern · Sinh viên Công nghệ thông tin",
      email: "minh.an@example.com",
      phone: "+84 000 000 000",
      location: "TP. Hồ Chí Minh, Việt Nam",
    },
    summary:
      "Sinh viên Công nghệ thông tin đã xây dựng giao diện React và TypeScript trong các dự án học phần. Có kinh nghiệm tách giao diện thành component, xử lý biểu mẫu và trạng thái lỗi, đồng thời phối hợp công việc qua Git. Tìm cơ hội thực tập Frontend để tham gia phát triển sản phẩm web có trải nghiệm rõ ràng và dễ sử dụng.",
    education: [
      {
        id: "education-demo-1",
        school: "Trường đại học (dữ liệu tổng hợp)",
        program: "Cử nhân Công nghệ thông tin · Định hướng phát triển web",
        period: "2023 — 2027",
        details:
          "• Môn học liên quan: Phát triển web, Cấu trúc dữ liệu và Kiểm thử phần mềm.\n• Thực hành làm việc nhóm với Git và tài liệu hóa tính năng.",
      },
    ],
    experience: [
      {
        id: "experience-demo-1",
        organization: "Dự án học phần Web",
        role: "Thành viên nhóm Frontend",
        period: "2025 — 2026",
        description:
          "• Chuyển yêu cầu chức năng thành giao diện responsive bằng React, TypeScript và CSS Modules.\n• Xây dựng biểu mẫu nhập liệu, trạng thái rỗng và thông báo lỗi để làm rõ phản hồi của ứng dụng.\n• Phối hợp với nhóm qua Git, rà soát thay đổi và cập nhật hướng dẫn sử dụng tính năng.",
      },
    ],
    projects: [
      {
        id: "project-demo-1",
        name: "Taskboard · Bảng theo dõi công việc nhóm",
        technologies: "React, TypeScript, CSS Modules",
        description:
          "• Xây dựng luồng tạo, cập nhật và lọc nhiệm vụ theo trạng thái.\n• Tách biểu mẫu và thẻ nhiệm vụ thành component có thể tái sử dụng.\n• Bổ sung trạng thái rỗng và thông báo lỗi để hướng dẫn người dùng khi thao tác.",
      },
      {
        id: "project-demo-2",
        name: "Study Notes · Ghi chú học tập",
        technologies: "Next.js, TypeScript, CSS Modules",
        description:
          "• Tạo giao diện ghi chú theo môn học với bố cục ưu tiên khả năng đọc.\n• Xây dựng điều hướng danh sách và trang chi tiết bằng App Router.\n• Kiểm tra hiển thị trên màn hình nhỏ và điều chỉnh khoảng cách cho nội dung dài.",
      },
    ],
    skills: [
      { id: "skill-demo-1", name: "TypeScript" },
      { id: "skill-demo-2", name: "React" },
      { id: "skill-demo-3", name: "Next.js" },
      { id: "skill-demo-4", name: "HTML & CSS" },
      { id: "skill-demo-5", name: "CSS Modules" },
      { id: "skill-demo-6", name: "Git" },
    ],
    // CV mẫu không chứa URL giả hoặc tự tạo giải thưởng; nội dung thành tựu do người dùng chọn.
    links: [],
    achievements: [],
  };
}
