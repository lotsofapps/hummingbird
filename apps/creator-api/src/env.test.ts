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

  it('refuses CREATOR_ENDPOINT_ALLOWLIST only in production', () => {
    const allowlist = 'http://127.0.0.1:4100';
    expect(() =>
      assertEnvironment({
        NODE_ENV: 'production',
        CREATOR_ENDPOINT_ALLOWLIST: allowlist,
      }),
    ).toThrow(/CREATOR_ENDPOINT_ALLOWLIST/);
    expect(() =>
      assertEnvironment({
        NODE_ENV: 'development',
        CREATOR_ENDPOINT_ALLOWLIST: allowlist,
      }),
    ).not.toThrow();
    expect(() => assertEnvironment({ NODE_ENV: 'production' })).not.toThrow();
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
    // SESSION_KEY and the redirect URLs are part of the six-variable sign-in
    // group but not of this guard; a lone SESSION_KEY still only warns.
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
        /GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET must be both set or both unset/,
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
