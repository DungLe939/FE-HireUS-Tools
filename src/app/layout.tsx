import type { Metadata } from "next";
import "@fontsource-variable/inter";
import { JobMatchingTasksProvider } from "@/components/job-matching/background-tasks-provider";
import { AuthProvider } from "@/lib/auth/auth-provider";
import { cvBuilderMessages } from "@/features/cv-builder/i18n/vi";
import "./globals.css";

// Metadata chung giữ tên HireUS và mô tả CV Builder đã được dùng trước khi tích hợp route groups.
export const metadata: Metadata = {
  title: { default: cvBuilderMessages.metadata.appTitle, template: "%s | HireUS Tools" },
  description: cvBuilderMessages.metadata.appDescription,
};

// AuthProvider bao ngoài hàng đợi Job Matching để mọi phân hệ đọc cùng phiên và epoch tài khoản.
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="vi" data-scroll-behavior="smooth">
      <body>
        <AuthProvider><JobMatchingTasksProvider>{children}</JobMatchingTasksProvider></AuthProvider>
      </body>
    </html>
  );
}
