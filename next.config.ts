import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // Giới hạn chế độ nâng cấp do agent đề xuất vào các bản cập nhật bảo mật.
    agentUpgrade: "security",
  },
};

export default nextConfig;
