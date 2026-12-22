import type { NextConfig } from "next";

// Cho phép kịch bản kiểm thử trình duyệt cục bộ dùng thư mục build riêng để không xung đột khóa .next/dev/lock.
const customDistDir = process.env.HIREUS_NEXT_DIST_DIR?.trim();

const nextConfig: NextConfig = {
  ...(customDistDir ? { distDir: customDistDir } : {}),
  // Giữ playwright-core chạy bằng Node require gốc thay vì bị Turbopack/Webpack đóng gói sai.
  serverExternalPackages: ["playwright-core"],
  // Đưa các tệp font Inter tĩnh và CSS mẫu CV vào bundle triển khai của Route xuất PDF.
  outputFileTracingIncludes: {
    "/api/cv-builder/export-pdf": [
      "./assets/fonts/inter/**/*",
      "./src/app/globals.css",
      "./src/features/cv-builder/styles/cv-templates.module.css",
    ],
  },
  experimental: {
    // Giới hạn chế độ nâng cấp do agent đề xuất vào các bản cập nhật bảo mật.
    agentUpgrade: "security",
  },
};

export default nextConfig;
