import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { assertEnvironment } from './env.js';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));

describe('env guards', () => {
  it('refuses a mixed environment at startup', () => {
    expect(() =>
      assertEnvironment({
        PADDLE_API_KEY: 'pdl_sdbx_apikey_test',
        PADDLE_API_BASE: 'https://api.paddle.com',
      }),
    ).toThrow(/PADDLE_API_KEY is a sandbox key.*PADDLE_API_BASE.*live API/);
    expect(() =>
      assertEnvironment({
        PADDLE_API_KEY: 'pdl_live_apikey_test',
        PADDLE_API_BASE: 'https://sandbox-api.paddle.com',
      }),
    ).toThrow(/PADDLE_API_KEY is a live key.*PADDLE_API_BASE.*sandbox API/);
    expect(() =>
      assertEnvironment({
        NODE_ENV: 'production',
        CREATOR_ENDPOINT_ALLOWLIST: 'http://127.0.0.1:4100',
      }),
    ).toThrow(/CREATOR_ENDPOINT_ALLOWLIST.*NODE_ENV=production/);
    expect(() =>
      assertEnvironment({ OIDC_ISSUER: 'https://id.example' }),
    ).toThrow(/OIDC_ISSUER.*OIDC_CLIENT_ID.*OIDC_CLIENT_SECRET/);

    // A consistent environment passes, including the staging shape where no
    // Paddle key is in the process and no OIDC credential is set.
    expect(() =>
      assertEnvironment({
        NODE_ENV: 'production',
        TRUST_PROXY: '127.0.0.1',
      }),
    ).not.toThrow();
    expect(() =>
      assertEnvironment({
        PADDLE_API_KEY: 'pdl_sdbx_apikey_test',
        PADDLE_API_BASE: 'https://sandbox-api.paddle.com',
      }),
    ).not.toThrow();
    expect(() =>
      assertEnvironment({
        PADDLE_API_KEY: 'pdl_live_apikey_test',
        PADDLE_API_BASE: 'https://api.paddle.com',
      }),
    ).not.toThrow();
  });

  it('runs the guard before the process builds any adapter', () => {
    const entrypoint = readFileSync(
      join(repoRoot, 'apps/creator-api/src/index.ts'),
      'utf8',
    );
    const guard = entrypoint.indexOf('assertEnvironment(process.env)');
    expect(guard).toBeGreaterThanOrEqual(0);
    expect(guard).toBeLessThan(entrypoint.indexOf('parseTrustProxy('));
    expect(guard).toBeLessThan(entrypoint.indexOf('createAesGcmEncryption('));
  });

  it('writes the boot line once at startup', () => {
    const entrypoint = readFileSync(
      join(repoRoot, 'apps/creator-api/src/index.ts'),
      'utf8',
    );
    expect(entrypoint.match(/assertEnvironment\(process\.env\)/g)).toHaveLength(
      1,
    );
  });

  it('refuses a sandbox Paddle key paired with the live API', () => {
    expect(() =>
      assertEnvironment({
        PADDLE_API_KEY: 'pdl_sdbx_apikey_test',
        PADDLE_API_BASE: 'https://api.paddle.com',
      }),
    ).toThrow(/sandbox key \(pdl_sdbx_\)/);
  });

  it('refuses a sandbox Paddle key when the base is unset, because the default is live', () => {
    expect(() =>
      assertEnvironment({ PADDLE_API_KEY: 'pdl_sdbx_apikey_test' }),
    ).toThrow(/PADDLE_API_BASE.*live API/);
  });

  it('refuses a live Paddle key paired with the sandbox API', () => {
    expect(() =>
      assertEnvironment({
        PADDLE_API_KEY: 'pdl_live_apikey_test',
        PADDLE_API_BASE: 'https://sandbox-api.paddle.com',
      }),
    ).toThrow(/live key \(pdl_live_\)/);
  });

  it('refuses CREATOR_ENDPOINT_ALLOWLIST unless the mode is exactly development or test', () => {
    const allowlist = 'http://127.0.0.1:4100';
    for (const NODE_ENV of [undefined, '', 'Production', 'prd', 'production'])
      expect(() =>
        assertEnvironment({ NODE_ENV, CREATOR_ENDPOINT_ALLOWLIST: allowlist }),
      ).toThrow(/CREATOR_ENDPOINT_ALLOWLIST.*NODE_ENV/);
    for (const NODE_ENV of ['development', 'test'])
      expect(() =>
        assertEnvironment({ NODE_ENV, CREATOR_ENDPOINT_ALLOWLIST: allowlist }),
      ).not.toThrow();
    expect(() => assertEnvironment({ NODE_ENV: 'production' })).not.toThrow();
  });

  it('refuses a Paddle base that names a host Paddle does not publish', () => {
    const sandbox = 'https://sandbox-api.paddle.com';
    const live = 'https://api.paddle.com';

    // The deployed shape: the key lives in the provisioned connection, so the
    // environment states only the host. Both published hosts are allowed.
    for (const NODE_ENV of [undefined, '', 'Production', 'prd', 'production'])
      for (const base of [sandbox, live])
        expect(() =>
          assertEnvironment({ NODE_ENV, PADDLE_API_BASE: base }),
        ).not.toThrow();

    // A third host still redirects checkout somewhere nobody published.
    for (const NODE_ENV of [undefined, '', 'Production', 'prd', 'production'])
      expect(() =>
        assertEnvironment({
          NODE_ENV,
          PADDLE_API_BASE: 'https://checkout.example',
        }),
      ).toThrow(/PADDLE_API_BASE.*redirects checkout/);

    // And with a key in the same environment, the base must match its kind.
    expect(() =>
      assertEnvironment({
        NODE_ENV: 'production',
        PADDLE_API_KEY: 'pdl_sdbx_apikey_test',
        PADDLE_API_BASE: sandbox,
      }),
    ).not.toThrow();
    expect(() =>
      assertEnvironment({
        NODE_ENV: 'production',
        PADDLE_API_KEY: 'pdl_sdbx_apikey_test',
        PADDLE_API_BASE: live,
      }),
    ).toThrow(/sandbox key.*live API/);
    // Development is still free to point a sandbox key anywhere.
    for (const NODE_ENV of ['development', 'test'])
      expect(() =>
        assertEnvironment({
          NODE_ENV,
          PADDLE_API_BASE: 'https://checkout.example',
        }),
      ).not.toThrow();
  });

  it('logs one boot line naming the mode and the active relaxations', () => {
    const development: string[] = [];
    assertEnvironment(
      {
        NODE_ENV: 'development',
        CREATOR_ENDPOINT_ALLOWLIST: 'http://127.0.0.1:4100',
        PADDLE_API_BASE: 'http://127.0.0.1:4100/paddle',
      },
      (line) => development.push(line),
    );
    expect(development).toHaveLength(1);
    expect(development[0]).toMatch(/mode development/);
    expect(development[0]).toMatch(/allowlist/);
    expect(development[0]).toMatch(/paddle api base/);

    const production: string[] = [];
    assertEnvironment({ NODE_ENV: 'production' }, (line) =>
      production.push(line),
    );
    expect(production).toHaveLength(1);
    expect(production[0]).toMatch(/mode production/);
    expect(production[0]).toMatch(/relaxations: none/);
  });

  it('refuses a partial OIDC credential set', () => {
    for (const present of [
      { OIDC_ISSUER: 'https://id.example' },
      { OIDC_CLIENT_ID: 'client' },
      { OIDC_CLIENT_SECRET: 'secret' },
      { OIDC_ISSUER: 'https://id.example', OIDC_CLIENT_ID: 'client' },
    ])
      expect(() => assertEnvironment(present)).toThrow(/all set or all unset/);
  });

  it('accepts a complete or absent OIDC credential set', () => {
    expect(() => assertEnvironment({})).not.toThrow();
    expect(() =>
      assertEnvironment({
        OIDC_ISSUER: 'https://id.example',
        OIDC_CLIENT_ID: 'client',
        OIDC_CLIENT_SECRET: 'secret',
      }),
    ).not.toThrow();
    // SESSION_KEY and the redirect URLs are shared sign-in settings, not part
    // of any provider's credential group; a lone SESSION_KEY still only warns.
    expect(() =>
      assertEnvironment({ SESSION_KEY: 'key', DASHBOARD_URL: 'https://dash' }),
    ).not.toThrow();
  });

  it('refuses a partial GitHub credential set', () => {
    for (const present of [
      { GITHUB_CLIENT_ID: 'client' },
      { GITHUB_CLIENT_SECRET: 'secret' },
    ])
      expect(() => assertEnvironment(present)).toThrow(
        /GITHUB_CLIENT_ID.*GITHUB_CLIENT_SECRET.*all set or all unset/,
      );
  });

  it('accepts a complete or absent GitHub credential set', () => {
    expect(() => assertEnvironment({})).not.toThrow();
    expect(() =>
      assertEnvironment({
        GITHUB_CLIENT_ID: 'client',
        GITHUB_CLIENT_SECRET: 'secret',
      }),
    ).not.toThrow();
  });
});

const READ_PATTERNS = [
  /process\.env\.([A-Z][A-Z0-9_]*)/g,
  /process\.env\[\s*['"]([A-Z][A-Z0-9_]*)['"]\s*\]/g,
  /(?:requiredEnv|requiredSecret|readSecret)\(\s*['"]([A-Z][A-Z0-9_]*)['"]/g,
  /import\.meta\.env\.([A-Z][A-Z0-9_]*)/g,
  /\benv\.([A-Z][A-Z0-9_]*)/g,
];

const SKIPPED_DIRECTORIES = new Set([
  'node_modules',
  'dist',
  'coverage',
  'test-results',
]);

function sourceFiles(directory: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIPPED_DIRECTORIES.has(entry.name)) continue;
      files.push(...sourceFiles(join(directory, entry.name)));
    } else if (/\.(?:[cm]?[jt]sx?)$/.test(entry.name)) {
      if (/\.(?:test|spec)\.[cm]?[jt]sx?$/.test(entry.name)) continue;
      files.push(join(directory, entry.name));
    }
  }
  return files;
}

/** Every variable the code reads, mapped to the files that read it. */
function envReads(): Map<string, string[]> {
  const reads = new Map<string, string[]>();
  for (const directory of ['apps', 'packages', 'scripts'])
    for (const file of sourceFiles(join(repoRoot, directory))) {
      const text = readFileSync(file, 'utf8');
      for (const pattern of READ_PATTERNS)
        for (const match of text.matchAll(pattern)) {
          const name = match[1];
          if (!name) continue;
          const files = reads.get(name) ?? [];
          const shown = relative(repoRoot, file);
          if (!files.includes(shown)) files.push(shown);
          reads.set(name, files);
        }
    }
  return reads;
}

const MATRIX_START = '<!-- env-matrix:start -->';
const MATRIX_END = '<!-- env-matrix:end -->';

/** Variable names in the first column of every matrix row. */
function matrixVariables(): Set<string> {
  const document = readFileSync(join(repoRoot, 'docs/operations.md'), 'utf8');
  const start = document.indexOf(MATRIX_START);
  const end = document.indexOf(MATRIX_END);
  expect(
    start,
    'docs/operations.md needs the env-matrix:start marker',
  ).toBeGreaterThanOrEqual(0);
  expect(
    end,
    'docs/operations.md needs the env-matrix:end marker',
  ).toBeGreaterThan(start);
  const block = document.slice(start + MATRIX_START.length, end);
  const variables = new Set<string>();
  for (const line of block.split('\n')) {
    const cells = line.split('|');
    if (cells.length < 4) continue;
    const first = cells[1]?.replaceAll('`', '').trim();
    if (!first || first === 'Variable' || /^-+$/.test(first)) continue;
    variables.add(first);
  }
  return variables;
}

describe('env matrix', () => {
  it('the promotion matrix lists every variable the code reads', () => {
    const matrix = matrixVariables();
    const missing = [...envReads()]
      .filter(([name]) => !matrix.has(name))
      .map(([name, files]) => `${name} (read by ${files.join(', ')})`);
    expect(
      missing.sort(),
      'add each variable to the promotion matrix in docs/operations.md',
    ).toEqual([]);
  });

  it('gives every matrix row a staging and a production value', () => {
    const document = readFileSync(join(repoRoot, 'docs/operations.md'), 'utf8');
    const start = document.indexOf(MATRIX_START);
    const end = document.indexOf(MATRIX_END);
    const block = document.slice(start + MATRIX_START.length, end);
    for (const line of block.split('\n')) {
      const cells = line.split('|');
      if (cells.length < 5) continue;
      const first = cells[1]?.replaceAll('`', '').trim();
      if (!first || first === 'Variable' || /^-+$/.test(first)) continue;
      expect(cells[2]?.trim(), `${first} needs a staging value`).not.toBe('');
      expect(cells[3]?.trim(), `${first} needs a production value`).not.toBe(
        '',
      );
      expect(cells[4]?.trim(), `${first} needs a failure mode`).not.toBe('');
    }
  });
});
