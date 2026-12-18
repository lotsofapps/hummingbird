import { describe, expect, it } from 'vitest';
import {
  addPurchaseHandle,
  encodePurchaseHandles,
  parsePurchaseCookie,
  purchaseHandlesFromValues,
} from './purchase-cookie.js';

describe('purchase cookie list', () => {
  it('parses the JSON list and the legacy single-handle format', () => {
    expect(parsePurchaseCookie(JSON.stringify(['a', 'b']))).toEqual({
      list: true,
      handles: ['a', 'b'],
    });
    expect(parsePurchaseCookie('legacy-handle')).toEqual({
      list: false,
      handles: ['legacy-handle'],
    });
    expect(parsePurchaseCookie(JSON.stringify({ a: 1 }))).toEqual({
      list: false,
      handles: [],
    });
    expect(parsePurchaseCookie('')).toEqual({ list: false, handles: [] });
  });

  it('prefers list values, removes duplicates and keeps the newest five', () => {
    const values = [
      JSON.stringify(['new-1', 'new-2', 'new-3']),
      JSON.stringify(['new-2', 'new-4', 'new-5', 'new-6']),
      'legacy-1',
      'new-1',
      'new-3',
    ];
    expect(purchaseHandlesFromValues(values)).toEqual([
      'new-1',
      'new-2',
      'new-3',
      'new-4',
      'new-5',
    ]);
  });

  it('adds a handle newest first without duplicates', () => {
    expect(addPurchaseHandle(['older', 'same'], 'new')).toEqual([
      'new',
      'older',
      'same',
    ]);
    expect(addPurchaseHandle(['older', 'same'], 'older')).toEqual([
      'older',
      'same',
    ]);
    expect(addPurchaseHandle(['1', '2', '3', '4', '5'], 'new')).toEqual([
      'new',
      '1',
      '2',
      '3',
      '4',
    ]);
  });

  it('encodes the list as JSON', () => {
    expect(JSON.parse(encodePurchaseHandles(['a', 'b']))).toEqual(['a', 'b']);
  });
});
