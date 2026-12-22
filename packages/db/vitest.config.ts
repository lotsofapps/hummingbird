import { configDefaults, defineConfig } from 'vitest/config';

// Integration tests share one Postgres and run serially under
// vitest.integration.config.ts. Keep them out of the unit run so `pnpm test`
// never drives two files against the same database at once.
export default defineConfig({
  test: {
    coverage: {
      provider: 'v8',
      reporter: ['text-summary'],
      thresholds: {
        statements: 3,
        branches: 72,
        functions: 40,
        lines: 3,
      },
    },
    exclude: [...configDefaults.exclude, 'src/**/*.integration.test.ts'],
  },
});
