import type { CvDocument } from "@/features/cv-builder/types/cv-document";

export function hasCvText(...values: string[]) {
  return values.some((value) => value.trim().length > 0);
}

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
  };
}
