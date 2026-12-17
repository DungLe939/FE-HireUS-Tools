import type { Metadata } from "next";
import "@fontsource-variable/inter";
import "./globals.css";
import { vi } from "./(public)/_content/vi";

// Dùng mô tả chung khi chia sẻ liên kết tới các trang công khai.
export const metadata: Metadata = {
  title: { default: "HireUS Tools", template: "%s | HireUS Tools" },
  description: vi.intro,
};

// Khai báo ngôn ngữ cho trình đọc màn hình và dùng Inter từ gói cục bộ.
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="vi" data-scroll-behavior="smooth">
      <body>{children}</body>
    </html>
  );
}
