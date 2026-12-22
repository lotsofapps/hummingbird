import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    coverage: {
      provider: 'v8',
      reporter: ['text-summary'],
      thresholds: {
        statements: 19,
        branches: 71,
        functions: 67,
        lines: 19,
      },
    },
  },
});
