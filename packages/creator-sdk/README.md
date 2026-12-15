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

A paid buyer's use link carries the access secret in its fragment:
`<service_url>#hb_use=<secret>`. The browser sends the fragment to your page
only; read it there and pass it to the Usage API in a request body. Never copy
it into a URL, a query string, a log, or a page asset.

```js
import {
  authorizeUsage,
  settleUsage,
  releaseUsage,
  UsageApiError,
} from 'hummingbird-creator-sdk';

const secret = new URLSearchParams(location.hash.slice(1)).get('hb_use');
const auth = await authorizeUsage({
  target: 'staging',
  apiKey: process.env.HUMMINGBIRD_SERVER_KEY,
  accessSecret: secret,
  operation: 'answer',
  idempotencyKey: crypto.randomUUID(),
});
// auth.decision is 'allowed' or 'denied'; an allowed call returns auth.hold_id.

if (auth.decision === 'allowed') {
  try {
    const result = await settleUsage({
      target: 'staging',
      apiKey: process.env.HUMMINGBIRD_SERVER_KEY,
      holdId: auth.hold_id,
      actualUnits: 1,
      idempotencyKey: crypto.randomUUID(),
    });
    // result = { settled, units_returned, remaining }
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

Call these helpers from your server, not the buyer's browser: `apiKey` is the
creator server API key and must stay server-side. `accessSecret` alone resolves
the entitlement; pass `entitlementId` too when your service already has it.
`target`, `origin`, `fetch` and `signal` behave as they do for
`postPaidNotice`. A refused Usage API call throws `UsageApiError` with the HTTP
`status` and a message that never includes the secret.

## Record an off-platform sale for a claim code

```js
import { issueClaimCode } from 'hummingbird-creator-sdk';

const response = await issueClaimCode({
  target: 'staging',
  apiKey: process.env.HUMMINGBIRD_SERVER_KEY,
  itemId,
  projectId,
  idempotencyKey: otherChannelTransactionNumber,
  channel: 'wechat',
  amountMinor: 1999,
});

const { claim_code } = await response.json();
```

`issueClaimCode` sends `{"project_id", "idempotency_key"}` plus the optional
`"channel"` and `"amount_minor"` to `POST /v1/items/<itemId>/claim-code`.
`idempotencyKey` is any printable ASCII string from 8 to 128 characters; use
the other channel's transaction number. A repeat with the same key returns the
same claim code and creates no second order or reservation. Omit `channel` and
`amountMinor` when they are not needed: the amount defaults to the item's
price.

The response is the raw `fetch` response, as with `postPaidNotice`. The body is
`{ "claim_code": "..." }`. The platform reserves one fulfillment unit from the
item's creator endpoint before it issues the code; an unavailable reservation
answers 503 and writes no code.

## License

MIT
