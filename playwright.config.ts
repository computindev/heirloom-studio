import { defineConfig } from "@playwright/test";
import { dirname } from "node:path";
import { existsSync } from "node:fs";
import { fixture, tenClips } from "./tests/fixtures";
const env = process.env.HS_TEST_ENV
  ? JSON.parse(process.env.HS_TEST_ENV)
  : fixture();
if (!process.env.HS_TEST_ENV) tenClips(env);
process.env.HS_TEST_ENV = JSON.stringify(env);
export default defineConfig({
  testDir: "tests",
  testMatch: "**/*.spec.ts",
  // This suite deliberately exercises one local worker and import library.
  // Queueing two unrelated film exports against the same worker can make
  // either browser wait for the entire other journey on slower runners.
  workers: 1,
  timeout: 120000,
  expect: { timeout: 60000 },
  use: {
    baseURL: "http://127.0.0.1:3157",
    launchOptions: {
      executablePath:
        process.env.PLAYWRIGHT_CHROME_PATH ||
        (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined),
    },
  },
  webServer: {
    command:
      'pnpm exec concurrently -k "node --import ./tests/google-transport.mjs node_modules/vite/bin/vite.js --bypass-lock --host 127.0.0.1 --port 3157 --strictPort" "node --import ./tests/google-transport.mjs --import tsx src/server/jobs/worker.ts"',
    url: "http://127.0.0.1:3157",
    env: {
      ...env,
      HEIRLOOM_BACKUP_ROOT: dirname(env.WORKSPACE_ROOT),
      GOOGLE_PHOTOS_CLIENT_ID: "test-local",
      GOOGLE_PHOTOS_CLIENT_TYPE: "web",
      GOOGLE_GENERATIVE_AI_API_KEY: "test-google-local-analysis",
      HEIRLOOM_AGENT_GEMINI_API_KEY: "",
      HEIRLOOM_AGENT_OPENAI_API_KEY: "",
      VISION_MODEL: "gemini-2.5-flash",
      TRANSCRIPTION_MODEL: "gemini-2.5-flash",
      DIRECTOR_MODEL: "gemini-2.5-pro",
      GEMINI_API_KEY: "",
      GOOGLE_PHOTOS_CLIENT_SECRET: "test-only",
    },
    timeout: 90000,
    gracefulShutdown: { signal: "SIGTERM", timeout: 5000 },
  },
});
