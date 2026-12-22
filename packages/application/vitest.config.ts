import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    coverage: {
      provider: 'v8',
      reporter: ['text-summary'],
      thresholds: {
        statements: 79,
        branches: 82,
        functions: 76,
        lines: 79,
      },
    },
  },
});
