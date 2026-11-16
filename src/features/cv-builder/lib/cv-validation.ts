import type { CvDocument, CvFieldErrors } from "@/features/cv-builder/types/cv-document";
import { cvBuilderMessages } from "@/features/cv-builder/i18n/vi";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function getSafeExternalHref(value: string): string | null {
  const trimmedValue = value.trim();

  if (!trimmedValue) {
    return null;
  }

  try {
    const url = new URL(trimmedValue);

    if (
      (url.protocol !== "http:" && url.protocol !== "https:") ||
      url.username ||
      url.password
    ) {
      return null;
    }

    return url.href;
  } catch {
    return null;
  }
}

export function validateCvDocument(document: CvDocument): CvFieldErrors {
  const errors: CvFieldErrors = {};

  if (!document.personalInfo.fullName.trim()) {
    errors.fullName = cvBuilderMessages.validation.fullNameRequired;
  }

  const email = document.personalInfo.email.trim();

  if (email && !EMAIL_PATTERN.test(email)) {
    errors.email = cvBuilderMessages.validation.invalidEmail;
  }

  for (const link of document.links) {
    if (link.url.trim() && !getSafeExternalHref(link.url)) {
      errors[`linkUrl:${link.id}`] =
      cvBuilderMessages.validation.unsafeLink;
    }
  }

  return errors;
}
