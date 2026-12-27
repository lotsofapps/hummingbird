# Hummingbird

Digital product distribution and entitlement platform. V1.

- [V1 spec](docs/spec.md) — locked requirements contract.
- [V1 system design](docs/system-design.md) — locked components, data, interfaces.
- [V1 architecture](docs/architecture.md) — locked layers, repository structure and cross-cutting rules.
- [Hummingbird guide](docs/guide/hummingbird-guide.md) — canonical public guide; the dashboard serves it at `/guide`, `/guide.md` and `/llms.txt` without sign-in.
- [Design](design/design-system.md) — frozen design direction, The Counter.

## Development

Use the Nix shell for the pinned Bun and PostgreSQL toolchain:

```bash
nix develop
bun install --frozen-lockfile
```

Start a local PostgreSQL server and create a database, then set `DATABASE_URL` to its connection string. Apply the schema with:

```bash
bun run --filter @hummingbird/db migrate
```

Run the full local check suite:

```bash
bun run check
```

Run the domain unit tests or PostgreSQL integration tests separately:

```bash
bun run --filter @hummingbird/domain test
```

```bash
bun run test:integration
```

The integration suites read the SQL migration themselves and require `DATABASE_URL`. CI runs them against PostgreSQL 17. The Creator API suite drives the real creator client against `apps/fake-creator` over loopback to pin the publish failure map. The fake buyer suite drives `apps/fake-buyer` through the real Creator API and Usage API against the same fake. `nix develop -c bash scripts/demo.sh` starts the development stack and prints one fake buyer run as one story: the journal plus the service log lines carrying its run id. The database adapter exposes `PostgresLedger.expireDue()` for a scheduled database-backed hold-expiry sweep; the host must invoke it periodically. The Usage API requires a migrated database and configured API tokens and operation policies. Its development server command is `bun run --filter @hummingbird/usage-api dev`. The Creator API serves the public purchase, claim, recovery and Direct sale ticket routes, creator offer setup, and creator-scoped reads for orders, entitlements, entitlement balance, connections, provider fee quotes and the audit log. Provider fees come from the `fee_model` table, one row per provider variant with the published rate, fixed amount, currency, eligibility, source URL and `confirmed_at` date. The table is seeded by migration `0011_fee_model.sql`; providers do not publish a machine-readable rate API, so update the row and `confirmed_at` when a rate changes. The dashboard shows the fee suggestion with that confirmation date and source link. `GET /v1/provider-fees` ranks eligible providers for a given price and marks the cheapest as suggested; it never blocks a choice. Set `OPERATOR_TOKEN` to enable the operator routes that provision creators with an optional verified email, set or change that verified email, issue or revoke API tokens, and recover a purchase after the 30-day email window: `POST /v1/operator/orders/<order-id>/support-handle` issues a fresh purchase handle for a paid order whose claim is unredeemed, and records the actor and reason. Set `OPERATOR_ID` to name the actor in the audit log (default `operator`); the request body cannot set it. Dashboard sign-in is a provider registry. Set `OIDC_ISSUER`, `OIDC_CLIENT_ID` and `OIDC_CLIENT_SECRET` (plus optional `OIDC_LABEL`) for the parameterised OIDC provider, which covers Google, Entra, Auth0 and Keycloak, and set `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` for GitHub OAuth. A provider is offered only when its whole credential group is set: `GET /auth/providers` returns the enabled ids, labels and login paths, and the dashboard renders one button per entry. Also set `SESSION_KEY`, `CREATOR_API_PUBLIC_URL` and `DASHBOARD_URL`; creator routes then accept either an API token or the signed session cookie. The routes are `/auth/login/<provider>` and `/auth/<provider>/callback`. With exactly one provider, `/auth/login` is the default; with several it returns 400 and names the provider paths. Register `<CREATOR_API_PUBLIC_URL>/auth/callback` for OIDC when it is the only provider, `<CREATOR_API_PUBLIC_URL>/auth/oidc/callback` when another provider is also enabled, and `<CREATOR_API_PUBLIC_URL>/auth/github/callback` for the GitHub OAuth app. A creator account is keyed by the provider-verified email: Google and GitHub sign-ins that report the same verified address reach the same creator, while `(issuer, subject)` records each login identity. An unverified or missing email is refused; GitHub reads the primary verified address under the `user:email` scope, and OIDC requires `email_verified`. Set `TRUST_PROXY` to a comma-separated proxy address list when the Creator API runs behind a gateway; leave it unset otherwise so client IPs are not trusted from headers. Set `PURCHASE_HANDLE_PREVIOUS_KEYS` to a JSON object mapping older key versions to their hex keys so a checkout resumed after key rotation can still be signed. The dashboard (`bun run --filter @hummingbird/dashboard dev`) provides OIDC or GitHub sign-in, plan and item setup, provider fee suggestions, orders, entitlements with ledger balance, and the audit log. In development it proxies `/v1` and `/auth` to `CREATOR_API_PROXY` (default `http://localhost:3000`); set `CREATOR_API_PUBLIC_URL` to the dashboard dev URL so the OIDC callback returns through the proxy. A deployed static build calls `VITE_CREATOR_API_URL` when set, otherwise same-origin paths. Serve it same-origin with the Creator API, or set `DASHBOARD_ORIGIN` to the dashboard origin to allow credentialed cross-origin requests. Static hosting must rewrite `/guide` to `index.html`; `/guide.md` and `/llms.txt` are emitted as real files and take precedence over that fallback. The guide routes are public and have no sign-in gate. The buyer pages live in `apps/buyer` (`bun run --filter @hummingbird/buyer dev`). Its server serves the buyer build and proxies `/v1/public/*` and exact `POST /v1/orders/<id>/paid-notice` to the Creator API same-origin; set `CREATOR_API_UPSTREAM` for the internal API address. Set `BUYER_URL` and `BUYER_ORIGIN` to the buyer host so checkout returns, ticket links and handoff target it. Those buyer routes show the public item, the purchase status with its claim code, email purchase recovery, and the Direct sale ticket page. A creator mints a ticket with `POST /v1/tickets` for an item in their project; the response carries the one-time `/ticket/<token>` link. That page exchanges the link for one access key or one claim code, and the link dies after the spend. The Creator API answers the link with `Cache-Control: no-store` and `Referrer-Policy: no-referrer`; the ticket is stored by hash and never appears in a read or log. The Creator API carries the purchase handle only in an `HttpOnly` cookie scoped to `/v1/public/purchase`; page script never reads it, and it is never in the URL.

Payments are creator-owned. A project stores one status (`sandbox` | `live` | `archived`) and one config per mode, each naming a payment path list: Provider checkout with an HTTPS `checkout_url` (the buyer pays on the provider page), Direct sale (the creator collects payment directly and the platform issues a claim code), or both. The payment paths are chosen on purpose per mode and never copied between modes; a legacy stored single payment path reads as a one-item list. A new project starts in `sandbox`; `POST /v1/projects/<id>/promote` goes live and `POST /v1/projects/<id>/demote` switches back to sandbox. Archiving works from either status, unarchive always returns a project to `sandbox`, and offers keep their own `draft` | `published` | `archived` stage. An offer sells only when its project is `live`, the live config enables at least one payment path (with a checkout URL when Provider checkout is enabled), and the offer is published. The platform stores the URL and no provider API key, webhook secret or read key. A buyer checkout carries the mode, offer detail and checkout key to the live config URL; with no payment path enabled checkout refuses with `payment_path_missing`, and with only Direct sale enabled on-site checkout refuses with no order and never falls back to the platform purchase page. Create a creator endpoint through the dashboard (Setup -> Your service) or `POST /v1/connections` with `{project_id, endpoint_url}`; the platform generates its service secret and shows it once. `PUT /v1/connections/<id>` changes the URL and keeps the stored secret, and `POST /v1/connections/<id>/secret?project_id=` replaces the secret in place and returns the new one once. `bun run --filter @hummingbird/creator-api provision-connection creator <creator-id> <actor-id> <project-id> <endpoint-url>` provisions an operator connection; its service secret comes from `HUMMINGBIRD_SERVICE_SECRET` or stdin. The creator's service receives its provider's webhook, verifies it, and posts a paid notice to `/v1/orders/<order-id>/paid-notice` with its API token. Creators call the HTTP routes directly: `/v1/orders/<order-id>/paid-notice` for the paid notice, `POST /v1/items/<item-id>/claim-code` to record a Direct sale, and `POST /v1/usage/hold`, `/v1/usage/settle`, `/v1/usage/release` and `/v1/entitlements/<entitlement-id>/balance` for usage. The creator guide has working examples of each call.

A creator has two separate secrets. They are not the same value.

| Value                        | Where it comes from                                       | Direction                                                                                                                         |
| ---------------------------- | --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `HUMMINGBIRD_API_TOKEN`      | Created once in the dashboard under API tokens            | Outbound only: the creator service sends it to Hummingbird. Hummingbird never sends it back.                                      |
| `HUMMINGBIRD_SERVICE_SECRET` | Generated by Hummingbird for one endpoint, shown once     | Inbound only: Hummingbird sends it as `Authorization: Bearer` when it calls the creator service; the service checks it.          |
| `PADDLE_NOTIFICATION_SECRET` | Paddle > Developer tools > Notifications                  | Inbound only: Paddle signs its webhook to the creator service.                                                                    |

## Operations

Run the platform with one command on every host: `scripts/stack.sh build|up|logs|down --env-file <file>`. There is one `compose.yaml`; the env file is the only difference between a laptop and the cloud. See the [operations guide](docs/operations.md) for the runbook, the environment matrix, the image-platform rule, reverse-proxy routing, alerting, and the HTTP load check.

Build deployables with `nix build 'path:.#creator-api' 'path:.#usage-api' 'path:.#db-migrate' 'path:.#creator-provision' 'path:.#dashboard'`, run `bin/db-migrate` before the new build takes traffic, and point the load balancer at `/healthz` and `/readyz`. Both APIs serve Prometheus metrics at `/metrics`.
