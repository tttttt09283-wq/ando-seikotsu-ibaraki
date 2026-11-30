import { defineConfig, devices } from "@playwright/test";

// E2E テスト：一時フォルダに専用データベースを作り、本番ビルドを起動して画面操作を確認する
export default defineConfig({
  testDir: "tests/e2e",
  outputDir: "tests/e2e/.out",
  timeout: 120_000,
  workers: 1,
  fullyParallel: false,
  reporter: [["list"]],
  use: { baseURL: "http://127.0.0.1:3331", trace: "off", screenshot: "only-on-failure", locale: "ja-JP", timezoneId: "Asia/Tokyo" },
  webServer: {
    command: "bash scripts/e2e-server.sh",
    url: "http://127.0.0.1:3331/setup",
    reuseExistingServer: false,
    timeout: 120_000,
    ignoreHTTPSErrors: true,
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1400, height: 900 } } },
  ],
});
