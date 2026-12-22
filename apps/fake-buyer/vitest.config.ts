import { configDefaults, defineConfig } from 'vitest/config';

// Integration tests share one Postgres and run serially under
// vitest.integration.config.ts. Keep them out of the unit run so `pnpm test`
// never drives them without DATABASE_URL.
export default defineConfig({
  test: {
    coverage: {
      provider: 'v8',
      reporter: ['text-summary'],
      thresholds: {
        statements: 19,
        branches: 89,
        functions: 48,
        lines: 19,
      },
    },
    exclude: [...configDefaults.exclude, 'src/**/*.integration.test.ts'],
  },
});
