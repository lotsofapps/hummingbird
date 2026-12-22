import { describe, expect, it } from 'vitest';
import {
  normalizeCreatorEndpoint,
  parseCreatorEndpoint,
} from './endpoint-url.js';

describe('normalizeCreatorEndpoint', () => {
  it('removes a trailing slash from the path', () => {
    expect(normalizeCreatorEndpoint(new URL('https://creator.example/'))).toBe(
      'https://creator.example',
    );
    expect(
      normalizeCreatorEndpoint(new URL('https://creator.example/api/')),
    ).toBe('https://creator.example/api');
  });

  it('keeps a path with no trailing slash, and any query or hash', () => {
    expect(
      normalizeCreatorEndpoint(
        new URL('https://creator.example:8443/v1/api?mode=test#top'),
      ),
    ).toBe('https://creator.example:8443/v1/api?mode=test#top');
  });
});

describe('parseCreatorEndpoint', () => {
  it('returns the normalized form of a valid URL', () => {
    expect(parseCreatorEndpoint('https://creator.example/api/')).toBe(
      'https://creator.example/api',
    );
  });

  it('returns null for a value that does not parse', () => {
    expect(parseCreatorEndpoint('creator.example/api')).toBeNull();
    expect(parseCreatorEndpoint('')).toBeNull();
  });
});
