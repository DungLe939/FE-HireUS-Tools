import type { NextConfig } from "next";

// Giữ nguyên AGENTS.md của nhóm và ẩn huy hiệu môi trường phát triển để kiểm tra giao diện công khai ở màn hình nhỏ.
const nextConfig: NextConfig = { devIndicators: false, agentRules: false };

export default nextConfig;
