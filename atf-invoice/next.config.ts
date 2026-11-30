import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Playwright・Prisma はサーバー側だけで使う（バンドルしない）
  serverExternalPackages: ["playwright", "playwright-core", "@prisma/client", ".prisma/client", "iconv-lite"],
  poweredByHeader: false,
  experimental: {
    serverActions: { bodySizeLimit: "25mb", allowedOrigins: ["localhost:3330", "127.0.0.1:3330"] },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      },
    ];
  },
};
export default nextConfig;
