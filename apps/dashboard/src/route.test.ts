import { describe, expect, it } from 'vitest';
import { destinationFromPath } from './route';

describe('dashboard routes', () => {
  it('opens the store as the shop destination under /store', () => {
    expect(destinationFromPath('/store')).toBe('shop');
    expect(destinationFromPath('/store/')).toBe('shop');
    expect(destinationFromPath('/store/anything')).toBe('shop');
  });

  it('keeps the shop, Today and the other destinations where they were', () => {
    expect(destinationFromPath('/shop')).toBe('shop');
    expect(destinationFromPath('/')).toBe('today');
    expect(destinationFromPath('/offers/plans')).toBe('offers');
    expect(destinationFromPath('/storefront')).toBe('today');
  });
});
