import { describe, expect, it, vi } from 'vitest';
import { createAesGcmEncryption } from './commerce.js';
import {
  createNotificationUseCases,
  maskEmail,
  type CreatorSettingsStore,
} from './notifications.js';

const encryption = createAesGcmEncryption('55'.repeat(32));
const now = new Date('2026-03-01T00:00:00Z');

function fixture() {
  const store = {
    setNotificationEmail: vi.fn<CreatorSettingsStore['setNotificationEmail']>(
      async () => {},
    ),
  };
  return {
    store,
    useCases: createNotificationUseCases({
      store,
      encryption,
      now: () => now,
    }),
  };
}

describe('notification email', () => {
  it('masks every character after the first in the local part', () => {
    expect(maskEmail('alice@example.com')).toBe('a****@example.com');
    expect(maskEmail('a@example.com')).toBe('a***@example.com');
    expect(maskEmail('not-an-email')).toBe('***');
  });

  it('stores the address encrypted and never returns it in full', async () => {
    const f = fixture();
    const view = await f.useCases.set('creator-1', 'owner@example.com');
    expect(view).toEqual({ email: 'o****@example.com' });
    const written = f.store.setNotificationEmail.mock.calls[0]![0];
    expect(written.ciphertext).not.toBeNull();
    expect(written.ciphertext).not.toContain('owner@example.com');
    expect(encryption.decrypt(written.ciphertext!)).toBe('owner@example.com');
    expect(written.now).toEqual(now);
  });

  it('clears the address when the creator sets null', async () => {
    const f = fixture();
    expect(await f.useCases.set('creator-1', null)).toEqual({ email: null });
    expect(
      f.store.setNotificationEmail.mock.calls[0]![0].ciphertext,
    ).toBeNull();
  });

  it('trims the address before storing it', async () => {
    const f = fixture();
    await f.useCases.set('creator-1', '  owner@example.com ');
    const written = f.store.setNotificationEmail.mock.calls[0]![0];
    expect(encryption.decrypt(written.ciphertext!)).toBe('owner@example.com');
  });
});
