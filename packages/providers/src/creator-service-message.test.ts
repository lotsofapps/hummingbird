import { describe, expect, it } from 'vitest';
import { sanitizeServiceMessage } from './creator-service-message.js';

describe('creator service message sanitizer', () => {
  it('decodes decimal and hexadecimal character references', () => {
    expect(sanitizeServiceMessage('A&#66;C&#67;')).toBe('ABCC');
    expect(sanitizeServiceMessage('&#x41;&#x42;&#X43;')).toBe('ABC');
  });

  it('replaces an out-of-range character reference with a space', () => {
    expect(sanitizeServiceMessage('a&#x110000;b')).toBe('a b');
    expect(sanitizeServiceMessage('a&#999999999;b')).toBe('a b');
  });
});
