import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./scripts/auth-tests",
  workers: 1,
  timeout: 60000,
  expect: { timeout: 10000 },
  reporter: "list",
  outputDir: "artifacts/auth-tests",
  use: {
    baseURL: "http://localhost:3100",
    channel: "chrome",
    headless: true,
    trace: "retain-on-failure",
  },
  webServer: {
    command: "node scripts/run-test-server.mjs",
    url: "http://localhost:3100",
    reuseExistingServer: false,
    timeout: 120000,
  },
});
