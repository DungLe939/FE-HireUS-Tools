import type { NextConfig } from "next";

// Cấu hình Next.js của HireUS Frontend; bật chế độ gợi ý nâng cấp bảo mật cho agent.
const nextConfig: NextConfig = {
  experimental: {
    // Chỉ cho phép gợi ý nâng cấp tự động đối với các bản vá bảo mật.
    agentUpgrade: "security",
  },
};

export default nextConfig;
