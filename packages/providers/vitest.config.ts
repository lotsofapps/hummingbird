import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    coverage: {
      provider: 'v8',
      reporter: ['text-summary'],
      thresholds: {
        statements: 91,
        branches: 84,
        functions: 93,
        lines: 91,
      },
    },
  },
});
