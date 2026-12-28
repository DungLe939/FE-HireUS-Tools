import type { Metadata } from "next";
import { CvBuilderDashboard } from "@/features/cv-builder/components/cv-builder-dashboard";
import { cvBuilderMessages } from "@/features/cv-builder/i18n/vi";

export const metadata: Metadata = {
  title: cvBuilderMessages.metadata.pageTitle,
  description: cvBuilderMessages.metadata.pageDescription,
};

// Trang gốc CV Builder là Dashboard; Editor được mở qua route riêng.
export default function CvBuilderPage() {
  return <CvBuilderDashboard />;
}
