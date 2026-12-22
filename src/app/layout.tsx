import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { AuthProvider } from "@/lib/auth/auth-provider";
import { cvBuilderMessages } from "@/features/cv-builder/i18n/vi";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin", "vietnamese"],
  weight: ["400", "500", "600"],
});

export const metadata: Metadata = {
  title: cvBuilderMessages.metadata.appTitle,
  description: cvBuilderMessages.metadata.appDescription,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="vi" className={inter.variable}>
      <body>
        {/* Bọc AuthProvider dùng chung để mọi route đọc cùng phiên Supabase Auth. */}
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
