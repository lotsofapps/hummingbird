import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    coverage: {
      provider: 'v8',
      reporter: ['text-summary'],
      thresholds: {
        statements: 86,
        branches: 73,
        functions: 94,
        lines: 86,
      },
    },
  },
});
