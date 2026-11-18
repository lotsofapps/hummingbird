import { describe, expect, it } from 'vitest';
import { applyStgRuntime, deriveStgRuntime } from './stg-runtime.js';

describe('stg runtime', () => {
  it('derives the checkout URLs and the paddle destination from the tunnel host', () => {
    const runtime = deriveStgRuntime(
      'https://fresh-name.trycloudflare.com',
      '2f4a6c1e-0000-4000-8000-000000000001',
    );

    expect(runtime).toEqual({
      checkoutSuccessUrl: 'https://fresh-name.trycloudflare.com/purchase',
      checkoutCancelUrl: 'https://fresh-name.trycloudflare.com/purchase',
      paddleDestination:
        'https://fresh-name.trycloudflare.com/v1/public/provider-callbacks/paddle/2f4a6c1e-0000-4000-8000-000000000001',
    });
  });

  it('leaves the Paddle destination underived when no connection id is known', () => {
    const runtime = deriveStgRuntime('https://fresh-name.trycloudflare.com');

    expect(runtime.paddleDestination).toBeNull();
  });

  it('rewrites only the checkout lines and keeps every other value', () => {
    const source = [
      '# staging secrets, verbatim',
      'DATABASE_URL=postgresql://user:secret@example.neon.tech/flea',
      'CHECKOUT_SUCCESS_URL=https://dead-tunnel.trycloudflare.com/purchase',
      'PADDLE_API_KEY=pdl_sdbx_secret',
      'CHECKOUT_CANCEL_URL="https://dead-tunnel.trycloudflare.com/cancel"',
      '',
    ].join('\n');
    const runtime = deriveStgRuntime(
      'https://fresh-name.trycloudflare.com',
      'connection-1',
    );

    expect(applyStgRuntime(source, runtime)).toBe(
      [
        '# staging secrets, verbatim',
        'DATABASE_URL=postgresql://user:secret@example.neon.tech/flea',
        'CHECKOUT_SUCCESS_URL=https://fresh-name.trycloudflare.com/purchase',
        'PADDLE_API_KEY=pdl_sdbx_secret',
        'CHECKOUT_CANCEL_URL=https://fresh-name.trycloudflare.com/purchase',
        '',
      ].join('\n'),
    );
  });

  it('adds the checkout lines when the source file omits them', () => {
    const runtime = deriveStgRuntime('https://fresh-name.trycloudflare.com');

    expect(
      applyStgRuntime('DATABASE_URL=postgresql://host/flea', runtime),
    ).toBe(
      [
        'DATABASE_URL=postgresql://host/flea',
        'CHECKOUT_SUCCESS_URL=https://fresh-name.trycloudflare.com/purchase',
        'CHECKOUT_CANCEL_URL=https://fresh-name.trycloudflare.com/purchase',
        '',
      ].join('\n'),
    );
  });
});
