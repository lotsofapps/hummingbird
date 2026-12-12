// Pure derivation of the staging runtime environment from the public tunnel
// host. scripts/stg.sh calls this through stg-runtime-cli, and the unit test
// proves the URLs without a network, a tunnel or a secret.

export interface StgRuntime {
  checkoutSuccessUrl: string;
  checkoutCancelUrl: string;
  paddleDestination: string | null;
}

const CHECKOUT_URL_KEYS = {
  CHECKOUT_SUCCESS_URL: 'checkoutSuccessUrl',
  CHECKOUT_CANCEL_URL: 'checkoutCancelUrl',
} as const;

type CheckoutUrlKey = keyof typeof CHECKOUT_URL_KEYS;

export function deriveStgRuntime(
  tunnelOrigin: string,
  connectionId?: string | null,
): StgRuntime {
  const origin = tunnelOrigin.replace(/\/+$/, '');
  return {
    checkoutSuccessUrl: `${origin}/purchase`,
    checkoutCancelUrl: `${origin}/purchase`,
    paddleDestination: connectionId
      ? `${origin}/v1/public/provider-callbacks/paddle/${connectionId}`
      : null,
  };
}

// Rewrite the two checkout lines in place and leave every other line, comment
// and value untouched. The result is the runtime HB_ENV_FILE that `up` uses.
export function applyStgRuntime(envFile: string, runtime: StgRuntime): string {
  const seen = new Set<CheckoutUrlKey>();
  const lines = envFile.split('\n').map((line) => {
    const key = /^([A-Za-z_][A-Za-z0-9_]*)=/.exec(line)?.[1];
    if (key !== 'CHECKOUT_SUCCESS_URL' && key !== 'CHECKOUT_CANCEL_URL') {
      return line;
    }
    seen.add(key);
    return `${key}=${runtime[CHECKOUT_URL_KEYS[key]]}`;
  });
  for (const key of Object.keys(CHECKOUT_URL_KEYS) as CheckoutUrlKey[]) {
    if (!seen.has(key)) lines.push(`${key}=${runtime[CHECKOUT_URL_KEYS[key]]}`);
  }
  return `${lines.join('\n').replace(/\n+$/, '')}\n`;
}
