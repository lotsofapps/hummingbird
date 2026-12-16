# hummingbird-creator-sdk

Helpers for a creator service on the Hummingbird platform. The package converts
a Paddle payment webhook into the order fields, sends the paid notice that
proves the payment, calls the Usage API to authorize, settle and release quota
for a buyer's access secret, and records an off-platform sale for a claim code.

## Install

```bash
npm install hummingbird-creator-sdk
```

Node.js 22 or later. The package is an ES module.

## Convert a Paddle webhook

```js
import { convertPaddleWebhook } from 'hummingbird-creator-sdk';

const { orderId, checkoutKey, amountMinor, currency } =
  convertPaddleWebhook(event);
```

`convertPaddleWebhook` reads four values:

- `data.custom_data.order_id` becomes `orderId`.
- `data.custom_data.checkout_nonce` becomes `checkoutKey`.
- `data.details.totals.subtotal` becomes `amountMinor`, a safe positive integer.
- `data.currency_code` becomes `currency`, three upper-case letters.

It throws before any network call when a value is missing or invalid. It does
not verify the Paddle signature. The platform checks the key, amount, currency,
tenant and order state when it receives the paid notice.

## Send the paid notice

```js
import { postPaidNotice } from 'hummingbird-creator-sdk';

const response = await postPaidNotice({
  target: 'staging',
  apiKey: process.env.HUMMINGBIRD_SERVER_KEY,
  orderId,
  checkoutKey,
  amountMinor,
  currency,
});

const result = await response.json();
// { outcome: 'paid' } or { outcome: 'duplicate' }
```

`apiKey` is the creator server API key. `target` selects the platform:

- `production` is `https://hummingbird-buyer-sg.onrender.com`.
- `staging` is `https://hummingbird-buyer-sg.onrender.com`, the buyer host that
  fronts the staging fleet and proxies the public API same-origin.
- `development` is `http://buyer.localhost:8080`.
- An unset target uses `development` outside production.
- `NODE_ENV=production` has no default: name `target`, or pass `origin`.

`origin` is an exact platform origin, for a caller that already checked it
against its own allowlist. It takes the place of `target`, so a service that
returns buyers to the platform that made the sale can use the origin from the
checkout handoff after checking it. Both options post to `<origin><path>`.

`postPaidNotice` sends `{"checkout_key", "amount_minor", "currency"}` to
`POST /v1/orders/<orderId>/paid-notice`. Pass `signal` to cancel the request or
`fetch` to replace the fetch used for the call.

## Authorize, settle and release usage

A paid buyer's use link carries the access secret in the `hb_use` query
parameter: `<service_url>?hb_use=<secret>`. When the creator's service URL
already has a query string, the platform appends `&hb_use=<secret>` instead.
The buyer opens the link, and your server reads `hb_use` from the request
query and sends it to the Usage API as `access_secret` in the request body.

Read the code on your server. Never print it, echo it in the page, copy it
into another URL or a redirect, send it to analytics, or forward the original
request URL to a logger. Set `Referrer-Policy: no-referrer` on the response,
or redirect to your clean service URL after you read the code.

```js
import {
  authorizeUsage,
  settleUsage,
  releaseUsage,
  UsageApiError,
} from 'hummingbird-creator-sdk';

// In your server's handler for the item's service_url, for example GET /use.
export async function handleUse(request, response) {
  const url = new URL(request.url, 'https://creator.example');
  const secret = url.searchParams.get('hb_use');
  if (!secret) {
    response.writeHead(400, { 'content-type': 'text/plain' });
    response.end('Open this page from the use link in your purchase page.');
    return;
  }

  let auth;
  try {
    auth = await authorizeUsage({
      target: 'staging',
      apiKey: process.env.HUMMINGBIRD_SERVER_KEY,
      accessSecret: secret,
      operation: 'answer',
      idempotencyKey: crypto.randomUUID(),
    });
  } catch (error) {
    // 401 bad server key, 403 invalid or revoked code or unknown operation,
    // 409 idempotency conflict, or a transport or 5xx failure.
    const status = error instanceof UsageApiError && error.status === 403 ? 403 : 502;
    response.writeHead(status, { 'content-type': 'text/plain' });
    response.end(status === 403 ? 'Access denied.' : 'Could not check access.');
    return;
  }

  if (auth.decision !== 'allowed') {
    // Quota is exhausted or the entitlement has expired. No hold was created.
    response.writeHead(200, { 'content-type': 'text/plain' });
    response.end('Access denied: quota is exhausted or access has expired.');
    return;
  }

  // auth.hold_id holds quota for 5 minutes. Run the work, then settle the
  // units actually used, or release the hold if the work did not start.
  try {
    const result = await settleUsage({
      target: 'staging',
      apiKey: process.env.HUMMINGBIRD_SERVER_KEY,
      holdId: auth.hold_id,
      actualUnits: 1,
      idempotencyKey: crypto.randomUUID(),
    });
    response.writeHead(200, { 'content-type': 'text/plain' });
    response.end(`Done. Remaining quota: ${result.remaining}.`);
  } catch (error) {
    await releaseUsage({
      target: 'staging',
      apiKey: process.env.HUMMINGBIRD_SERVER_KEY,
      holdId: auth.hold_id,
      idempotencyKey: crypto.randomUUID(),
    });
    throw error;
  }
}
```

`authorizeUsage` answers `decision: 'allowed'` with a `hold_id`, `units_held`,
`remaining` and `expires_at`, or `decision: 'denied'` with no hold. A denied
decision covers exhausted quota and an expired entitlement. A bad, missing or
revoked access secret, or an operation not in the purchased plan, throws
`UsageApiError` with status `403`. Call these helpers from your server, not
the buyer's browser: `apiKey` is the creator server API key and must stay
server-side. `accessSecret` alone resolves the entitlement; pass
`entitlementId` too when your service already has it. `target`, `origin`,
`fetch` and `signal` behave as they do for `postPaidNotice`. `UsageApiError`
carries the HTTP `status` and a message that never includes the secret.

## Record an off-platform sale for a claim code

```js
import { issueClaimCode } from 'hummingbird-creator-sdk';

const response = await issueClaimCode({
  target: 'staging',
  apiKey: process.env.HUMMINGBIRD_SERVER_KEY,
  itemId,
  projectId,
  idempotencyKey: crypto.randomUUID(),
  paymentCode: otherChannelTransactionNumber,
  channel: 'wechat',
  amountMinor: 1999,
});

const { claim_code } = await response.json();
```

`issueClaimCode` sends `{"project_id", "idempotency_key"}` plus the optional
`"payment_code"`, `"channel"` and `"amount_minor"` to
`POST /v1/items/<itemId>/claim-code`. `idempotencyKey` is the retry key: any
printable ASCII string from 8 to 128 characters. A repeat with the same key
returns the same claim code and creates no second order or reservation.
`paymentCode` is the other platform's transaction or receipt reference (1 to
128 printable ASCII characters after trimming). It is stored and shown on the
sale and claim, and is never used as the idempotency key. Omit `paymentCode`,
`channel` and `amountMinor` when they are not needed: the amount defaults to
the item's price.

The response is the raw `fetch` response, as with `postPaidNotice`. The body is
`{ "claim_code": "..." }`. The platform reserves one fulfillment unit from the
item's creator endpoint before it issues the code; an unavailable reservation
answers 503 and writes no code.

## License

MIT
