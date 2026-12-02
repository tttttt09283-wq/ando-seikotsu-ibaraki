import type { NextConfig } from "next";
const nextConfig: NextConfig = {
  serverExternalPackages: ["playwright", "playwright-core", "@sparticuz/chromium", "postgres", "google-auth-library"],
  // サーバーレスでも日本語フォントと Chromium をPDF作成の関数に含める
  outputFileTracingIncludes: { "/**": ["./node_modules/@fontsource/noto-sans-jp/400.css", "./node_modules/@fontsource/noto-sans-jp/700.css", "./node_modules/@fontsource/noto-sans-jp/files/*-400-normal.woff2", "./node_modules/@fontsource/noto-sans-jp/files/*-700-normal.woff2", "./node_modules/@sparticuz/chromium/bin/**"] },
  poweredByHeader: false,
  experimental: { serverActions: { bodySizeLimit: "10mb" } },
  async headers() {
    return [{ source: "/:path*", headers: [{ key: "X-Frame-Options", value: "SAMEORIGIN" }, { key: "X-Content-Type-Options", value: "nosniff" }, { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" }] }];
  },
};
export default nextConfig;
