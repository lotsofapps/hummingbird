const ENTRY_POINTS =
  'apps/[^/]+/src/(?:index\\.ts|main\\.tsx|server\\/index\\.ts|provision-connection\\.ts)' +
  '|apps/buyer/functions/[^/]+\\.ts' +
  '|packages/[^/]+/src/index\\.ts' +
  '|packages/buyer-ui/src/(?:BuyerOffer|StorefrontPages|StorefrontView)\\.tsx' +
  '|packages/application/src/(?:creator-endpoints|commerce|offers|operator|reads|notifications|run-events|session|service-plan)\\.ts' +
  '|packages/contracts/src/commerce\\.ts' +
  '|packages/db/src/(?:commerce|connections|migrate|expire-holds|purge-run-events)\\.ts' +
  '|packages/domain/src/(?:errors|service-plan|service-path|sales)\\.ts' +
  '|packages/providers/src/commerce\\.ts';
const TEST_FILES = '(?:apps|packages)/[^/]+/src/.*\\.test\\.tsx?';
const ROOTS = `^(?:${ENTRY_POINTS}|${TEST_FILES})$`;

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
      to: { path: '^apps/(?:creator-api|dashboard|buyer)/' },
    },
    {
      name: 'creator-api-does-not-import-other-apps',
      severity: 'error',
      from: { path: '^apps/creator-api/' },
      to: { path: '^apps/(?:usage-api|dashboard|buyer)/' },
    },
    {
      name: 'dashboard-does-not-import-other-apps',
      severity: 'error',
      from: { path: '^apps/dashboard/' },
      to: { path: '^apps/(?:usage-api|creator-api|buyer)/' },
    },
    {
      name: 'buyer-does-not-import-other-apps',
      severity: 'error',
      from: { path: '^apps/buyer/' },
      to: { path: '^apps/(?:usage-api|creator-api|dashboard)/' },
    },
    {
      name: 'fake-creator-is-not-imported-by-production-code',
      severity: 'error',
      from: {
        path: '^apps/(?:creator-api|usage-api|buyer)/src/(?!.*\\.test\\.ts$)',
      },
      to: { path: '^apps/fake-creator/' },
    },
    {
      name: 'fake-buyer-is-not-imported-by-production-code',
      severity: 'error',
      from: {
        path: '^apps/(?:creator-api|usage-api|dashboard|buyer)/src/(?!.*\\.test\\.ts$)',
      },
      to: { path: '^apps/fake-buyer/' },
    },
    {
      name: 'no-circular-dependencies',
      severity: 'error',
      from: {},
      to: { circular: true },
    },
    {
      name: 'no-orphans',
      severity: 'error',
      from: {
        orphan: true,
        // Public config entry point is unused until env validation wires it.
        pathNot:
          '^(?:.*\\.d\\.ts|(?:apps|packages)/[^/]+/(?:vite|vitest)[^/]*\\.config\\.ts|packages/config/src/index\\.ts)$',
      },
      to: {},
    },
    {
      name: 'no-unreachable-modules',
      severity: 'error',
      from: { path: ROOTS },
      to: {
        path: '^(?:apps|packages)/[^/]+/src/',
        pathNot: `^(?:.*\\.d\\.ts|${ENTRY_POINTS}|${TEST_FILES})$`,
        reachable: false,
      },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '(?:^|/)(?:dist|coverage)/' },
    tsConfig: { fileName: 'tsconfig.json' },
    enhancedResolveOptions: { extensions: ['.js', '.jsx', '.ts', '.tsx'] },
  },
};
