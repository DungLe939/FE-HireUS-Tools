import type { NextConfig } from "next";

// Cấu hình Next giữ chế độ build cô lập, runtime Chromium cho PDF và các thiết lập bảo vệ của upstream.
const customDistDir = process.env.HIREUS_NEXT_DIST_DIR?.trim();
const nextConfig: NextConfig = {
  ...(customDistDir ? { distDir: customDistDir } : {}),
  devIndicators: false,
  agentRules: false,
  serverExternalPackages: ["playwright-core"],
  outputFileTracingIncludes: {
    "/api/cv-builder/export-pdf": [
      "./assets/fonts/inter/**/*",
      "./src/app/globals.css",
      "./src/features/cv-builder/styles/cv-templates.module.css",
    ],
  },
  experimental: {
    // Tắt việc Next tự ghi lại tài liệu agent trong workspace khi chạy dev/build.
    agentUpgrade: false,
  },
};

export default nextConfig;
