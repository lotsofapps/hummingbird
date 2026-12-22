import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    coverage: {
      provider: 'v8',
      reporter: ['text-summary'],
      thresholds: {
        statements: 79,
        branches: 73,
        functions: 90,
        lines: 79,
      },
    },
  },
});
