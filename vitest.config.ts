import { defineConfig } from "vitest/config";
export default defineConfig({
  test: {
    setupFiles: ["./tests/isolated-library.ts"],
    include: ["tests/*.test.ts"],
    testTimeout: 120000,
  },
});
