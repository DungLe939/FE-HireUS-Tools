export type CvTemplateId = "modern-clean" | "engineering-project-focused";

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

export interface CvDocument {
  personalInfo: CvPersonalInfo;
  summary: string;
  education: EducationItem[];
  experience: ExperienceItem[];
  projects: ProjectItem[];
  skills: SkillItem[];
  links: LinkItem[];
}

export type CvFieldErrors = Partial<Record<string, string>>;
