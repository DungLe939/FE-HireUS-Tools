import type { Metadata } from "next";
import { CvBuilderWorkspace } from "@/features/cv-builder/components/cv-builder-workspace";
import { cvBuilderMessages } from "@/features/cv-builder/i18n/vi";

export const metadata: Metadata = {
  title: cvBuilderMessages.metadata.pageTitle,
  description: cvBuilderMessages.metadata.pageDescription,
};

export default function CvBuilderPage() {
  return <CvBuilderWorkspace />;
}
