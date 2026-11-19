module.exports = {
  forbidden: [
    {
      name: 'domain-has-no-outward-dependencies',
      severity: 'error',
      from: { path: '^packages/domain/src' },
      to: { path: '^(apps|packages)/(?!domain/src)' },
    },
    {
      name: 'packages-do-not-import-apps',
      severity: 'error',
      from: { path: '^packages/' },
      to: { path: '^apps/' },
    },
    {
      name: 'usage-api-does-not-import-other-apps',
      severity: 'error',
      from: { path: '^apps/usage-api/' },
      to: { path: '^apps/(?:creator-api|dashboard)/' },
    },
    {
      name: 'creator-api-does-not-import-other-apps',
      severity: 'error',
      from: { path: '^apps/creator-api/' },
      to: { path: '^apps/(?:usage-api|dashboard)/' },
    },
    {
      name: 'dashboard-does-not-import-other-apps',
      severity: 'error',
      from: { path: '^apps/dashboard/' },
      to: { path: '^apps/(?:usage-api|creator-api)/' },
    },
    {
      name: 'fake-creator-is-not-imported-by-production-code',
      severity: 'error',
      from: {
        path: '^apps/(?:creator-api|usage-api)/src/(?!.*\\.test\\.ts$)',
      },
      to: { path: '^apps/fake-creator/' },
    },
    {
      name: 'fake-buyer-is-not-imported-by-production-code',
      severity: 'error',
      from: {
        path: '^apps/(?:creator-api|usage-api|dashboard)/src/(?!.*\\.test\\.ts$)',
      },
      to: { path: '^apps/fake-buyer/' },
    },
    {
      name: 'no-circular-dependencies',
      severity: 'error',
      from: {},
      to: { circular: true },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    tsConfig: { fileName: 'tsconfig.json' },
    enhancedResolveOptions: { extensions: ['.js', '.jsx', '.ts', '.tsx'] },
  },
};
