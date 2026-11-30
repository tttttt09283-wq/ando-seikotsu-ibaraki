import { defineConfig, devices } from "@playwright/test";
export default defineConfig({
  testDir: "tests/e2e",
  outputDir: "tests/e2e/.out",
  timeout: 180_000,
  workers: 1,
  reporter: [["list"]],
  use: { baseURL: "http://127.0.0.1:3401", trace: "off", screenshot: "only-on-failure", locale: "ja-JP", timezoneId: "Asia/Tokyo" },
  webServer: { command: "bash scripts/e2e-server.sh", url: "http://127.0.0.1:3401/login", reuseExistingServer: false, timeout: 180_000 },
  projects: [{ name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1400, height: 900 } } }],
});
