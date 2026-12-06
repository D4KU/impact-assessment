import { defineConfig } from "vitest/config";

// One test run for the whole repository: `pnpm test`. The files sit next to the code they test (*.test.ts).
export default defineConfig({
  test: {
    include: ["apps/api/src/**/*.test.ts", "packages/*/src/**/*.test.ts"],
    environment: "node",
    // The mock provider waits MOCK_LATENCY_MS per call so that progress is visible in the UI; tests do not wait.
    // dotenv does not override variables that are already set, so the values in .env do not matter here.
    env: { MOCK_LATENCY_MS: "0", LLM_PROVIDER: "mock" },
  },
});
