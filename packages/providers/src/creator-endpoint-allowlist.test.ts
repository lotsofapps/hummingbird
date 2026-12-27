import { describe, expect, it } from 'vitest';
import {
  isAllowedCreatorEndpoint,
  noCreatorEndpoints,
  parseCreatorEndpointAllowlist,
} from './creator-endpoint-allowlist.js';

describe('creator endpoint allowlist', () => {
  it('allows nothing when the variable is unset', () => {
    const allowlist = parseCreatorEndpointAllowlist(undefined);
    expect(allowlist.origins).toEqual([]);
    expect(allowlist.allows('http://127.0.0.1:4100')).toBe(false);
    expect(allowlist.allows('https://creator.example')).toBe(false);
  });

  it('allows nothing when the variable is empty or only separators', () => {
    for (const value of ['', ' ', ',', ' , , '])
      expect(parseCreatorEndpointAllowlist(value).origins).toEqual([]);
  });

  it('allows exactly the listed origins', () => {
    const allowlist = parseCreatorEndpointAllowlist(
      ' http://127.0.0.1:4100 , http://localhost:4100/ ',
    );
    expect(allowlist.origins).toEqual([
      'http://127.0.0.1:4100',
      'http://localhost:4100',
    ]);
    expect(allowlist.allows('http://127.0.0.1:4100')).toBe(true);
    expect(allowlist.allows('http://localhost:4100')).toBe(true);
    expect(allowlist.allows('http://127.0.0.1:4101')).toBe(false);
    expect(allowlist.allows('https://127.0.0.1:4100')).toBe(false);
    expect(allowlist.allows('http://127.0.0.1:4100/creator')).toBe(false);
  });

  it('drops repeats', () => {
    const allowlist = parseCreatorEndpointAllowlist(
      'http://127.0.0.1:4100,http://127.0.0.1:4100',
    );
    expect(allowlist.origins).toEqual(['http://127.0.0.1:4100']);
  });

  it('refuses every entry in production', () => {
    expect(() =>
      parseCreatorEndpointAllowlist('http://127.0.0.1:4100', {
        production: true,
      }),
    ).toThrow(/must be unset in production/);
    expect(() =>
      parseCreatorEndpointAllowlist(undefined, { production: true }).allows(
        'https://creator.example',
      ),
    ).not.toThrow();
  });

  it.each([
    ['a relative value', '127.0.0.1:4100'],
    ['a path', 'http://127.0.0.1:4100/creator'],
    ['credentials', 'http://user:pass@127.0.0.1:4100'],
    ['a query', 'http://127.0.0.1:4100?x=1'],
    ['a non-HTTP scheme', 'ftp://127.0.0.1:4100'],
  ])('rejects %s', (_case, value) => {
    expect(() => parseCreatorEndpointAllowlist(value)).toThrow(
      'must be an http(s) origin',
    );
  });

  it('exposes a deny-everything allowlist', () => {
    expect(noCreatorEndpoints.allows('http://127.0.0.1:4100')).toBe(false);
  });
});

describe('isAllowedCreatorEndpoint', () => {
  it('allows HTTPS without credentials and allowlisted HTTP only', () => {
    const allowlist = parseCreatorEndpointAllowlist('http://127.0.0.1:4100');
    expect(
      isAllowedCreatorEndpoint(new URL('https://creator.example'), allowlist),
    ).toBe(true);
    expect(
      isAllowedCreatorEndpoint(
        new URL('https://user:pass@creator.example'),
        allowlist,
      ),
    ).toBe(false);
    expect(
      isAllowedCreatorEndpoint(new URL('http://127.0.0.1:4100'), allowlist),
    ).toBe(true);
    expect(
      isAllowedCreatorEndpoint(
        new URL('http://127.0.0.1:4100'),
        noCreatorEndpoints,
      ),
    ).toBe(false);
  });
});
