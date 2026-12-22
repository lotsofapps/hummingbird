import { describe, expect, it } from 'vitest';
import {
  buyLink,
  currencyDigits,
  formatDate,
  formatDuration,
  formatMoney,
  majorToMinor,
  minorToMajor,
  offerName,
  pluralize,
  providerStateLabel,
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

  it('uses one claim for one and claims for many', () => {
    expect(pluralize(1, 'claim')).toBe('claim');
    expect(pluralize(0, 'claim')).toBe('claims');
    expect(pluralize(2, 'claim')).toBe('claims');
  });

  it('spells durations without day(s)', () => {
    expect(formatDuration(86_400)).toBe('1 day');
    expect(formatDuration(2_592_000)).toBe('30 days');
    expect(formatDuration(3_600)).toBe('1 hour');
    expect(formatDuration(2)).toBe('2 seconds');
    expect(formatDuration(86_400)).not.toContain('(s)');
  });

  it('falls back to the slug when the display name is missing or blank', () => {
    expect(offerName({ name: 'Buyer name' }, 'offer-slug')).toBe('Buyer name');
    expect(offerName({}, 'offer-slug')).toBe('offer-slug');
    expect(offerName({ name: '   ' }, 'offer-slug')).toBe('offer-slug');
    expect(offerName(undefined, 'offer-slug')).toBe('offer-slug');
  });

  it('builds the buy link on the real buy route', () => {
    expect(buyLink('starter-pack', 'https://shop.example')).toBe(
      'https://shop.example/buy/starter-pack',
    );
    expect(buyLink('two words', 'https://shop.example/')).toBe(
      'https://shop.example/buy/two%20words',
    );
  });

  it('shows provider states as words, never raw keys', () => {
    expect(providerStateLabel('verified')).toBe('Verified');
    expect(providerStateLabel('pending')).toBe('Waiting on Hummingbird');
    expect(providerStateLabel('invalid')).toBe('Needs attention');
  });
});
