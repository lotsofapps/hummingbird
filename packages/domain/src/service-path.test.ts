import { describe, expect, it } from 'vitest';
import {
  isValidServicePath,
  normalizeServicePath,
  resolveServiceUrl,
  ServicePathError,
} from './service-path.js';

describe('service path normalization', () => {
  it('normalizes dot segments, trailing slashes and keeps query strings', () => {
    expect(normalizeServicePath(' /api/chat/ ')).toEqual({
      path: '/api/chat/',
      normalizedPath: '/api/chat',
    });
    expect(normalizeServicePath('/a/b/../c')).toEqual({
      path: '/a/b/../c',
      normalizedPath: '/a/c',
    });
    expect(normalizeServicePath('/api/chat/?model=x')).toEqual({
      path: '/api/chat/?model=x',
      normalizedPath: '/api/chat?model=x',
    });
    expect(normalizeServicePath('/')).toEqual({
      path: '/',
      normalizedPath: '/',
    });
    expect(normalizeServicePath('/api//chat')).toEqual({
      path: '/api//chat',
      normalizedPath: '/api//chat',
    });
  });

  it('rejects invalid paths', () => {
    for (const value of [
      '',
      '   ',
      'api/chat',
      '//host/path',
      '/has space',
      '/has#fragment',
      '/has\\backslash',
      '/control\nchar',
      `/${'a'.repeat(2000)}`,
    ]) {
      expect(() => normalizeServicePath(value)).toThrow(ServicePathError);
      expect(isValidServicePath(value)).toBe(false);
    }
    expect(isValidServicePath('/api/chat')).toBe(true);
  });
});

describe('service URL resolution', () => {
  it('resolves a normalized path against the endpoint origin', () => {
    expect(resolveServiceUrl('https://creator.example/api', '/chat?x=1')).toBe(
      'https://creator.example/chat?x=1',
    );
    expect(resolveServiceUrl('http://localhost:3000/base', '/')).toBe(
      'http://localhost:3000/',
    );
    expect(
      resolveServiceUrl('https://creator.example:8443/base', '/chat'),
    ).toBe('https://creator.example:8443/chat');
  });

  it('returns null for a missing or invalid endpoint or path', () => {
    expect(resolveServiceUrl(null, '/chat')).toBeNull();
    expect(resolveServiceUrl('https://creator.example', null)).toBeNull();
    expect(resolveServiceUrl('not a url', '/chat')).toBeNull();
    expect(resolveServiceUrl('ftp://creator.example', '/chat')).toBeNull();
    expect(
      resolveServiceUrl('https://user:pass@creator.example', '/chat'),
    ).toBeNull();
    expect(resolveServiceUrl('https://creator.example', 'relative')).toBeNull();
    expect(
      resolveServiceUrl('https://creator.example', '/has space'),
    ).toBeNull();
    expect(
      resolveServiceUrl('https://creator.example', `/${'a'.repeat(2000)}`),
    ).toBeNull();
  });
});
