# flea-market

Digital product distribution and entitlement platform. V1.

- [V1 spec](docs/spec.md) — locked requirements contract.
- [V1 system design](docs/system-design.md) — locked components, data, interfaces.
- [V1 architecture](docs/architecture.md) — locked layers, repository structure and cross-cutting rules.
- [Design](design/design-system.md) — frozen design direction, The Counter.

## Development

Use the Nix shell for the pinned Node, pnpm and PostgreSQL toolchain:

```bash
nix develop
pnpm install --frozen-lockfile
```

Start a local PostgreSQL server and create a database, then set `DATABASE_URL` to its connection string. Apply the schema with:

```bash
pnpm --filter @flea-market/db migrate
```

Run the full local check suite:

```bash
pnpm check
```

Run the domain unit tests or PostgreSQL integration tests separately:

```bash
pnpm --filter @flea-market/domain test
```

```bash
pnpm test:integration
```

The integration suites read the SQL migration themselves and require `DATABASE_URL`. CI runs them against PostgreSQL 17. The Creator API suite drives the real creator client against `apps/fake-creator` over loopback to pin the publish failure map. The fake buyer suite drives `apps/fake-buyer` through the real Creator API and Usage API against the same fake. `nix develop -c bash scripts/demo.sh` starts the development stack and prints one fake buyer run as one story: the journal plus the service log lines carrying its run id. The database adapter exposes `PostgresLedger.expireDue()` for a scheduled database-backed hold-expiry sweep; the host must invoke it periodically. The Usage API requires a migrated database and configured creator keys and operation policies. Its development server command is `pnpm --filter @flea-market/usage-api dev`. The Creator API serves the public purchase, claim, recovery and off-platform ticket routes, creator offer setup, and creator-scoped reads for orders, entitlements, entitlement balance, connections, provider fee quotes and the audit log. Provider fees come from the `fee_model` table, one row per provider variant with the published rate, fixed amount, currency, eligibility, source URL and `confirmed_at` date. The table is seeded by migration `0011_fee_model.sql`; providers do not publish a machine-readable rate API, so update the row and `confirmed_at` when a rate changes. The dashboard shows the fee suggestion with that confirmation date and source link. `GET /v1/provider-fees` ranks only the creator's connected providers for a given price and marks the cheapest as suggested; it never blocks a choice. Set `OPERATOR_TOKEN` to enable the operator routes that provision creators with an optional verified email, set or change that verified email, issue or revoke creator API keys, and recover a purchase after the 30-day email window: `POST /v1/operator/orders/<order-id>/support-handle` issues a fresh purchase handle for a paid order whose claim is unredeemed, and records the actor and reason. Set `OPERATOR_ID` to name the actor in the audit log (default `operator`); the request body cannot set it. Dashboard sign-in is a provider registry. Set `OIDC_ISSUER`, `OIDC_CLIENT_ID` and `OIDC_CLIENT_SECRET` (plus optional `OIDC_LABEL`) for the parameterised OIDC provider, which covers Google, Entra, Auth0 and Keycloak, and set `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` for GitHub OAuth. A provider is offered only when its whole credential group is set: `GET /auth/providers` returns the enabled ids, labels and login paths, and the dashboard renders one button per entry. Also set `SESSION_KEY`, `CREATOR_API_PUBLIC_URL` and `DASHBOARD_URL`; creator routes then accept either a creator API key or the signed session cookie. The routes are `/auth/login/<provider>` and `/auth/<provider>/callback`. With exactly one provider, `/auth/login` is the default; with several it returns 400 and names the provider paths. Register `<CREATOR_API_PUBLIC_URL>/auth/callback` for OIDC when it is the only provider, `<CREATOR_API_PUBLIC_URL>/auth/oidc/callback` when another provider is also enabled, and `<CREATOR_API_PUBLIC_URL>/auth/github/callback` for the GitHub OAuth app. A creator account is keyed by the provider-verified email: Google and GitHub sign-ins that report the same verified address reach the same creator, while `(issuer, subject)` records each login identity. An unverified or missing email is refused; GitHub reads the primary verified address under the `user:email` scope, and OIDC requires `email_verified`. Set `TRUST_PROXY` to a comma-separated proxy address list when the Creator API runs behind a gateway; leave it unset otherwise so client IPs are not trusted from headers. Set `PURCHASE_HANDLE_PREVIOUS_KEYS` to a JSON object mapping older key versions to their hex keys so a checkout resumed after key rotation can still be signed. The dashboard (`pnpm --filter @flea-market/dashboard dev`) provides OIDC or GitHub sign-in, plan and item setup, provider fee suggestions, orders, entitlements with ledger balance, and the audit log. In development it proxies `/v1` and `/auth` to `CREATOR_API_PROXY` (default `http://localhost:3000`); set `CREATOR_API_PUBLIC_URL` to the dashboard dev URL so the OIDC callback returns through the proxy. A deployed static build calls `VITE_CREATOR_API_URL` when set, otherwise same-origin paths. Serve it same-origin with the Creator API, or set `DASHBOARD_ORIGIN` to the dashboard origin to allow credentialed cross-origin requests. Static hosting must rewrite `/buy/*`, `/purchase`, `/recover` and `/ticket/*` to `index.html`. Those buyer routes show the public item, the purchase status with its claim code, email purchase recovery, and the off-platform ticket page. A creator mints a ticket with `POST /v1/tickets` for an item in their project; the response carries the one-time `/ticket/<token>` link. That page exchanges the link for one access key or one claim code, and the link dies after the spend. The Creator API answers the link with `Cache-Control: no-store` and `Referrer-Policy: no-referrer`; the ticket is stored by hash and never appears in a read or log. The Creator API carries the purchase handle only in an `HttpOnly` cookie scoped to `/v1/public/purchase`; page script never reads it, and it is never in the URL. Point the provider success URL (`STRIPE_SUCCESS_URL`) at `<dashboard>/purchase` so the buyer returns to the status page after payment.

Provider adapters support Stripe, Paddle and PayPal. `CHECKOUT_SUCCESS_URL` and `CHECKOUT_CANCEL_URL` set the return URLs for all three; when unset, the Stripe variables are used. Paddle and PayPal API hosts can be overridden with `PADDLE_API_BASE` and `PAYPAL_API_BASE` (useful for sandboxes); `PADDLE_TAX_CATEGORY` defaults to `standard`. Provision each provider connection with `pnpm --filter @flea-market/creator-api provision-connection <creator|stripe|paddle|paypal> <creator-id> <actor-id> <project-id|account-id> [endpoint-url]`; a creator connection also takes the project id and endpoint URL, while provider connections take the account id. Credentials come from the environment, never argv: `STRIPE_API_KEY`/`STRIPE_WEBHOOK_SECRET`, `PADDLE_API_KEY`/`PADDLE_WEBHOOK_SECRET`, or `PAYPAL_CLIENT_ID`/`PAYPAL_CLIENT_SECRET`/`PAYPAL_WEBHOOK_ID`. The account id is the Paddle seller ID or the PayPal merchant ID. Register each webhook at `/v1/public/provider-callbacks/<provider>/<connection-id>`. Paddle webhook signatures use the notification destination secret; subscribe to `transaction.completed`. PayPal verification calls the PayPal API with the webhook ID; subscribe to `CHECKOUT.ORDER.APPROVED` and `PAYMENT.CAPTURE.COMPLETED`, because the adapter captures the approved order and waits for the signed capture event before marking the order paid.

## Operations

Run the platform with one command on every host: `scripts/stack.sh build|up|logs|down --env-file <file>`. There is one `compose.yaml`; the env file is the only difference between a laptop and the cloud. See the [operations guide](docs/operations.md) for the runbook, the environment matrix, the image-platform rule, reverse-proxy routing, alerting, and the HTTP load check.

Build deployables with `nix build 'path:.#creator-api' 'path:.#usage-api' 'path:.#db-migrate' 'path:.#creator-provision' 'path:.#dashboard'`, run `bin/db-migrate` before the new build takes traffic, and point the load balancer at `/healthz` and `/readyz`. Both APIs serve Prometheus metrics at `/metrics`.
