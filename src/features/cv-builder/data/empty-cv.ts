import type { CvDocument } from "@/features/cv-builder/types/cv-document";

// Tạo một CV mới với đúng cấu trúc dữ liệu nhưng chưa điền nội dung người dùng.
export function createEmptyCv(): CvDocument {
  return {
    personalInfo: {
      fullName: "",
      headline: "",
      email: "",
      phone: "",
      location: "",
    },
    summary: "",
    education: [],
    experience: [],
    projects: [],
    skills: [],
    links: [],
    achievements: [],
  };
}
