import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    testTimeout: 60_000,
    coverage: {
      provider: "v8",
      reporter: ["text", "json-summary"],
      include: ["src/**/*.ts"],
      exclude: ["src/**/*.test.ts", "src/index.ts"],
      thresholds: { lines: 85, functions: 75, branches: 82, statements: 82 },
    },
    
    environment: "node",
    globals: true,
    include: ["src/**/*.test.ts"],
  },
});
