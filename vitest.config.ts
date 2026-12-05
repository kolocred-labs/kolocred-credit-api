import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    environment: "node",
    // The route tests share one PostgreSQL database, so files run one at a time.
    fileParallelism: false,
    testTimeout: 20_000,
  },
});
