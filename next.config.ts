import type { NextConfig } from "next";

// Cấu hình Next.js của HireUS Frontend: giữ nguyên AGENTS.md nhóm, ẩn dev badge khi test màn hình nhỏ và chỉ gợi ý nâng cấp bảo mật cho agent.
const nextConfig: NextConfig = {
  devIndicators: false,
  agentRules: false,
  experimental: {
    // Chỉ cho phép gợi ý nâng cấp tự động đối với các bản vá bảo mật.
    agentUpgrade: "security",
  },
};

export default nextConfig;
