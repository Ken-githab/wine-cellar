import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  turbopack: {
    root: process.cwd(),
  },
  experimental: {
    // セキュリティ修正のみ自動アップグレードの対象にする（2026-11-28に 16.4.2 → 16.4.6 で設定）
    agentUpgrade: "security",
  },
};

export default nextConfig;
