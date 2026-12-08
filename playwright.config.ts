import { defineConfig } from "@playwright/test";

const localPreview = "http://127.0.0.1:3100";
const demo = process.env.CHMS_TEST_DEMO === "1";
const suite = demo ? "demo" : "production";
const baseURL = process.env.CHMS_TEST_BASE_URL ?? (demo ? "http://localhost:3000" : localPreview);

export default defineConfig({
  testDir: "./tests",
  use: { baseURL },
  reporter: [["list"], ["html", { open: "never", outputFolder: "playwright-report/" + suite }]],
  outputDir: "test-results/" + suite,
  workers: 2,
  webServer: process.env.CHMS_TEST_BASE_URL || demo ? undefined : {
    command: "npm run start -- --hostname 127.0.0.1 --port 3100",
    url: localPreview,
    reuseExistingServer: false,
  },
  projects: demo ? [{ name: "demo", testMatch: "demo.spec.ts" }] : [
    { name: "production-api", testMatch: ["api.spec.ts", "giving.spec.ts"] },
    { name: "chromium", testMatch: "browser.spec.ts", use: { browserName: "chromium" } },
    { name: "firefox", testMatch: "browser.spec.ts", use: { browserName: "firefox" } },
    { name: "webkit", testMatch: "browser.spec.ts", use: { browserName: "webkit" } },
  ],
});
