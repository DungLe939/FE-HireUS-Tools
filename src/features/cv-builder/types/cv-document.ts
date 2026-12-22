// Mã mẫu được lưu cùng CV; giữ các ID cũ để mở lại tài liệu đã tạo ở các giai đoạn trước.
export type CvTemplateId =
  | "modern-clean"
  | "engineering-project-focused"
  | "harvard-classic";

export interface CvPersonalInfo {
  fullName: string;
  headline: string;
  email: string;
  phone: string;
  location: string;
}

export interface EducationItem {
  id: string;
  school: string;
  program: string;
  period: string;
  details: string;
}

export interface ExperienceItem {
  id: string;
  organization: string;
  role: string;
  period: string;
  description: string;
}

export interface ProjectItem {
  id: string;
  name: string;
  technologies: string;
  description: string;
}

export interface SkillItem {
  id: string;
  name: string;
}

export interface LinkItem {
  id: string;
  label: string;
  url: string;
}

// Bản thành tựu được sao chép vào CV chỉ giữ nội dung cần trình bày, không liên kết ngược thư viện.
export interface CvAchievementItem {
  id: string;
  title: string;
  description: string;
}

export interface CvDocument {
  personalInfo: CvPersonalInfo;
  summary: string;
  education: EducationItem[];
  experience: ExperienceItem[];
  projects: ProjectItem[];
  skills: SkillItem[];
  links: LinkItem[];
  achievements: CvAchievementItem[];
}

export type CvFieldErrors = Partial<Record<string, string>>;
