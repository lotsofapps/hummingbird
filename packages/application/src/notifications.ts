import type { NotificationView } from '@flea-market/contracts';
import type { CommerceEncryption } from './commerce.js';

export type CreatorSettingsStore = {
  setNotificationEmail(input: {
    creatorId: string;
    ciphertext: string | null;
    now: Date;
  }): Promise<void>;
};

export type NotificationDependencies = {
  store: CreatorSettingsStore;
  encryption: CommerceEncryption;
  now?: (() => Date) | undefined;
};

export type NotificationUseCases = ReturnType<
  typeof createNotificationUseCases
>;

// Show enough of the local part to recognise the address, never the whole value.
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  if (at < 1) return '***';
  const local = email.slice(0, at);
  return `${local.slice(0, 1)}${'*'.repeat(Math.max(3, local.length - 1))}@${email.slice(at + 1)}`;
}

export function createNotificationUseCases({
  store,
  encryption,
  now = () => new Date(),
}: NotificationDependencies) {
  return {
    async set(
      creatorId: string,
      email: string | null,
    ): Promise<NotificationView> {
      const normalized = email?.trim() ?? null;
      await store.setNotificationEmail({
        creatorId,
        ciphertext: normalized === null ? null : encryption.encrypt(normalized),
        now: now(),
      });
      return { email: normalized === null ? null : maskEmail(normalized) };
    },
  };
}
