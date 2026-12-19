import type { NextConfig } from "next";

// Cấu hình Next.js của HireUS Frontend: giữ nguyên AGENTS.md nhóm, ẩn dev badge khi test màn hình nhỏ và tắt tự chèn nhắc nâng cấp vào AGENTS.md.
const nextConfig: NextConfig = {
  devIndicators: false,
  agentRules: false,
  experimental: {
    // Tắt hẳn agentUpgrade (mặc định Next.js 16.5.1 là "security") để next dev/build không tự ghi đè AGENTS.md của nhóm.
    agentUpgrade: false,
  },
};

export default nextConfig;
