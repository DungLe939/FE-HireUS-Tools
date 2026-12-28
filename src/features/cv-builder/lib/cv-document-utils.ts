import type { CvDocument } from "@/features/cv-builder/types/cv-document";

export function hasCvText(...values: string[]) {
  return values.some((value) => value.trim().length > 0);
}

// Xác định bản nháp có nội dung hoặc mục người dùng đã thêm cần được bảo vệ khi đổi cách bắt đầu.
export function hasCvDocumentData(document: CvDocument) {
  const { personalInfo } = document;

  return (
    hasCvText(
      personalInfo.fullName,
      personalInfo.headline,
      personalInfo.email,
      personalInfo.phone,
      personalInfo.location,
      document.summary,
    ) ||
    document.education.length > 0 ||
    document.experience.length > 0 ||
    document.projects.length > 0 ||
    document.skills.length > 0 ||
    document.links.length > 0 ||
    (document.achievements?.length ?? 0) > 0
  );
}

// Chuẩn hóa nội dung có thể trình bày để các template, thumbnail và bản in dùng cùng dữ liệu.
export function getCvPreviewContent(document: CvDocument) {
  const { personalInfo } = document;

  return {
    contacts: [
      { id: "email", value: personalInfo.email },
      { id: "phone", value: personalInfo.phone },
      { id: "location", value: personalInfo.location },
    ].filter((contact) => contact.value.trim()),
    education: document.education.filter((item) =>
      hasCvText(item.school, item.program, item.period, item.details),
    ),
    experience: document.experience.filter((item) =>
      hasCvText(item.organization, item.role, item.period, item.description),
    ),
    projects: document.projects.filter((item) =>
      hasCvText(item.name, item.technologies, item.description),
    ),
    skills: document.skills.filter((item) => hasCvText(item.name)),
    links: document.links.filter((item) => hasCvText(item.label, item.url)),
    // Chỉ đưa thành tựu có nội dung vào preview để không tạo section rỗng trong bản in.
    achievements: (document.achievements ?? []).filter((item) =>
      hasCvText(item.title, item.description),
    ),
  };
}

// Nhận diện CV có nội dung thật để Print Preview hướng dẫn khi bản nháp còn trống.
export function hasCvPreviewContent(document: CvDocument): boolean {
  const { personalInfo } = document;
  const preview = getCvPreviewContent(document);

  return (
    hasCvText(personalInfo.fullName, personalInfo.headline, document.summary) ||
    preview.contacts.length > 0 ||
    preview.education.length > 0 ||
    preview.experience.length > 0 ||
    preview.projects.length > 0 ||
    preview.skills.length > 0 ||
    preview.links.length > 0 ||
    preview.achievements.length > 0
  );
}
