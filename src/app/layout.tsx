import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Inter } from "next/font/google";
import "./globals.css";

// Nạp font Inter đầy đủ subset tiếng Việt (400/500/600) theo quy định ui_context.md.
const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin", "vietnamese"],
  weight: ["400", "500", "600"],
});

export const metadata: Metadata = {
  title: "HireUS Tools — Luyện phỏng vấn giọng nói (VMI)",
  description: "Nền tảng hỗ trợ chuẩn bị phỏng vấn và ứng tuyển CNTT — HireUS Tools.",
};

// Layout gốc áp dụng biến font Inter và ngôn ngữ mặc định tiếng Việt cho toàn bộ App Router.
export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="vi" className={inter.variable}>
      <body>{children}</body>
    </html>
  );
}
