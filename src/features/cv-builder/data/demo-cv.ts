import type { CvDocument } from "@/features/cv-builder/types/cv-document";

export function createDemoCv(): CvDocument {
  return {
    personalInfo: {
      fullName: "Nguyễn Minh Anh",
      headline: "Sinh viên Công nghệ thông tin · Ứng viên Frontend Intern",
      email: "minhanh.demo@example.com",
      phone: "0900 000 000",
      location: "Thành phố Hồ Chí Minh",
    },
    summary:
      "Sinh viên Công nghệ thông tin yêu thích xây dựng giao diện web rõ ràng, dễ sử dụng. Đang rèn luyện TypeScript, React và cách phối hợp trong các dự án nhóm.",
    education: [
      {
        id: "education-demo-1",
        school: "Đại học Công nghệ thông tin",
        program: "Cử nhân Công nghệ thông tin",
        period: "2023 — 2027",
        details: "Định hướng phát triển phần mềm và ứng dụng web.",
      },
    ],
    experience: [
      {
        id: "experience-demo-1",
        organization: "Dự án học thuật",
        role: "Thành viên nhóm Frontend",
        period: "2025 — 2026",
        description:
          "Phối hợp cùng nhóm xây dựng các màn hình quản lý công việc; tập trung vào biểu mẫu, trạng thái giao diện và khả năng sử dụng trên màn hình nhỏ.",
      },
    ],
    projects: [
      {
        id: "project-demo-1",
        name: "Taskboard — Bảng theo dõi công việc nhóm",
        technologies: "React, TypeScript, CSS Modules",
        description:
          "Ứng dụng học tập giúp nhóm sắp xếp công việc theo trạng thái, giao diện được tối ưu cho quy trình sử dụng hằng ngày.",
      },
      {
        id: "project-demo-2",
        name: "Study Notes — Ghi chú học tập",
        technologies: "Next.js, TypeScript",
        description:
          "Trang ghi chú theo môn học với bố cục tập trung vào khả năng đọc và tìm lại nội dung.",
      },
    ],
    skills: [
      { id: "skill-demo-1", name: "TypeScript" },
      { id: "skill-demo-2", name: "React" },
      { id: "skill-demo-3", name: "HTML & CSS" },
      { id: "skill-demo-4", name: "Git" },
    ],
    links: [
      {
        id: "link-demo-1",
        label: "Portfolio demo",
        url: "https://example.com/portfolio",
      },
      {
        id: "link-demo-2",
        label: "GitHub demo",
        url: "https://example.com/github",
      },
    ],
  };
}
