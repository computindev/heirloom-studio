import { defineConfig } from "@playwright/test";
import { existsSync } from "node:fs";
export default defineConfig({
  testDir: ".",
  testMatch: ["tv.spec.ts", "tv-household.spec.ts", "tv-relay.spec.ts"],
  workers: 1,
  timeout: 120000,
  expect: { timeout: 15000 },
  use: {
    launchOptions: {
      executablePath:
        process.env.PLAYWRIGHT_CHROME_PATH ||
        (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined),
    },
  },
});
