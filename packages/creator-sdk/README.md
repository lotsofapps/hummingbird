# hummingbird-creator-sdk

Helpers for a creator service on the Hummingbird platform. The package converts
a Paddle payment webhook into the order fields and sends the paid notice that
proves the payment.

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

- `staging` is the hosted platform.
- `development` is `http://127.0.0.1:8080`.
- An unset target uses `development` outside production.

`postPaidNotice` sends `{"checkout_key", "amount_minor", "currency"}` to
`POST /v1/orders/<orderId>/paid-notice`. Pass `signal` to cancel the request or
`fetch` to replace the fetch used for the call.

## License

MIT
