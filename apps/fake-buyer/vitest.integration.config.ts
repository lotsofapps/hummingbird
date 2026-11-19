import { defineConfig } from 'vitest/config';

// Fail closed: without a database every integration test would skip and pass.
if (!process.env.DATABASE_URL)
  throw new Error('DATABASE_URL is required for integration tests');

export default defineConfig({
  test: {
    include: ['src/**/*.integration.test.ts'],
    fileParallelism: false,
    testTimeout: 60_000,
  },
});
