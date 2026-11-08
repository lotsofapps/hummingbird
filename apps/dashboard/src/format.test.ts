import { describe, expect, it } from 'vitest';
import {
  currencyDigits,
  formatDate,
  formatMoney,
  majorToMinor,
  minorToMajor,
  shortId,
} from './format';

describe('dashboard formatting', () => {
  it('converts between major and minor units by currency', () => {
    expect(currencyDigits('USD')).toBe(2);
    expect(currencyDigits('JPY')).toBe(0);
    expect(majorToMinor(5, 'USD')).toBe(500);
    expect(majorToMinor(500, 'JPY')).toBe(500);
    expect(minorToMajor(500, 'USD')).toBe(5);
  });

  it('formats money for the currency', () => {
    expect(formatMoney(500, 'USD')).toMatch(/5\.00/);
    expect(formatMoney(500, 'JPY')).toMatch(/500/);
    expect(formatMoney(500, 'JPY')).not.toMatch(/\./);
  });

  it('formats missing dates and short ids', () => {
    expect(formatDate(null)).toBe('—');
    expect(shortId('12345678-aaaa-bbbb-cccc-ddddeeeeffff')).toBe('12345678');
  });
});
