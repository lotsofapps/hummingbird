# Operations

V1 runs as three artifacts: the Creator API, the Usage API and the static
dashboard. PostgreSQL is the only stateful dependency.

## Build

```bash
nix build 'path:.#creator-api' 'path:.#usage-api' 'path:.#db-migrate' 'path:.#expire-holds' 'path:.#dashboard'
```

Each output is a store path. The API outputs contain `bin/creator-api`,
`bin/creator-provision`, `bin/usage-api`, `bin/db-migrate` and
`bin/expire-holds`; the dashboard output is the static build.
Use `path:.` for an uncommitted working tree. A clean, committed tree also
builds with `nix build .#creator-api`.

`nix build .#default` produces one directory with all binaries in `bin/` and the
dashboard at its root.

The four container images (`creator-api-image`, `usage-api-image`, `jobs-image`,
`edge-image`) are Linux artifacts. The flake declares `aarch64-linux` and
`x86_64-linux` for them, so `nix build .#creator-api-image` on a Mac reports a
missing Linux builder rather than producing a Darwin image that cannot run.
Build them the way the stack does:

```bash
scripts/stack.sh build --env-file deploy/env/local.example.env
```

That runs the flake build inside a Linux nix container for the platform named by
`HB_IMAGE_PLATFORM`, then loads the archives into podman. CI builds the same
outputs on `x86_64-linux`.

A host that does not build pulls instead. It names the registry prefix in
`HB_IMAGE_REGISTRY` and asks for a tag:

```bash
scripts/stack.sh pull --env-file /etc/flea-market/prd.env
```

Nothing else differs between a host that builds and a host that pulls: the
compose file, the deploy order and the env file keys are the same.

The container is disposable; its nix store is not. The build keeps one volume
per target system (`hummingbird-nix-builder-<system>`), so a second build reuses
the toolchain instead of downloading it again. `podman volume rm
hummingbird-nix-builder-aarch64-linux` reclaims the space.

**Image platform.** A container image is built for one architecture. A local
arm64 image and a cloud amd64 image are different artifacts: the same command
produces them with a different `HB_IMAGE_PLATFORM` value (`linux/arm64` or
`linux/amd64`), and the env file on each host carries the right one. Never let
the build inherit whatever builder happens to exist.

## Release

A tag is a release. `.github/workflows/release.yml` builds the same flake
outputs on a runner of each architecture, pushes them, and writes one manifest
list per image:

```bash
git tag v1.4.0 && git push origin v1.4.0
```

```text
ghcr.io/<owner>/hummingbird-creator-api:v1.4.0-amd64   built on x86_64-linux
ghcr.io/<owner>/hummingbird-creator-api:v1.4.0-arm64   built on aarch64-linux
ghcr.io/<owner>/hummingbird-creator-api:v1.4.0         manifest list
```

A host asks for the tag alone and the manifest resolves its own architecture:
`HB_IMAGE_TAG=v1.4.0` in the env file, then `scripts/stack.sh pull`. Nothing is
built under emulation in a release, and an image tag is never overwritten, so a
rollback is the previous tag.

Arm runners are not enabled on every repository, and a release should not fail
because of that. The repository variable `RELEASE_ARM64=false` releases amd64
alone; unset means both. The manifest list then names only the architectures
that were pushed, so an amd64-only release still produces a tag a host pulls —
an arm64 host finds nothing under that tag and says so at pull time.

Every architecture that is built is then **started**, on a runner of that same
architecture, before the manifest list is written: a Postgres container, the
migrations through the jobs image, then both APIs probed on `/readyz`. The
manifest job waits for that, so a tag that cannot run is never a tag a host can
pull. It is the cheapest way to close the gap between "the build exited 0" and
"the image serves" without a deployment.

### Promote

A release is cut once and promoted per environment. A host watches one tag, so
moving that tag is the deploy:

```bash
gh workflow run promote.yml -f tag=v1.4.0 -f environment=stg
```

Nobody has to type that on master: `.github/workflows/pipeline.yml` runs the
whole chain when CI passes on `master` — it computes the next patch version from
the highest existing tag, tags the commit CI just verified, calls `release.yml`,
then calls this workflow for `stg`. The tag is still written, because promotion
and rollback both name it, and a commit that already carries one is not tagged
twice. The command above is for the two cases the pipeline does not cover:
promoting a release that already exists, and moving an environment backwards to
roll back.

Nothing here needs a personal access token. A tag pushed with `GITHUB_TOKEN`
does not trigger workflows, so the pipeline calls the release workflow directly
instead of waiting for the push to start it — the alternative was a
write-scoped PAT in Actions, which is a larger risk than the command it saves.

`promote.yml` re-points `:stg` or `:prd` at the release manifest in the registry.
Nothing is built and no image is copied, so a promotion takes seconds, and a
rollback is the same command with the tag that ran before. A tag that was never
released is refused before anything moves.

The workflow job names a GitHub Environment (`stg`, `prd`), which is where an
approval rule lives if production needs one — a repository setting, not a flag in
the file. Two promotions of one environment cannot overlap: the concurrency group
is the environment, so the tag lands where the last request put it.

Moving the tag is what the fleet should run, not what makes it run: the target
decides the second half. `deploy/targets/<environment>/adapter` names it, so
promotion reads the adapter and either calls the platform's deploy or prints the
two commands a host needs. One command from a human either way:

| adapter   | what happens after the tag moves                            |
| --------- | ----------------------------------------------------------- |
| `render`  | `deploy-render.yml` runs: the platform pulls each image     |
| `compose` | the summary prints `render-env`, `pull` and `up` for a host |

### Proving a release runs

Nothing in the pipeline ever starts an image: the runners build, the registry
stores, a target pulls. So the last check is by hand, from the published tag and
nothing else, on a host of the release's own architecture:

```bash
podman pull --platform linux/arm64 ghcr.io/ianluo/hummingbird-jobs:v0.0.2
HB_IMAGE_REGISTRY=ghcr.io/ianluo/ HB_IMAGE_TAG=v0.0.2 \
  scripts/stack.sh up --env-file fm-test.env
```

`v0.0.2` was checked that way on 2026-11-21, and each line is something the run
showed rather than something the pipeline claims:

| check                        | evidence                                                         |
| ---------------------------- | ---------------------------------------------------------------- |
| the pulled bytes are the tag | per-image digest equals the one GHCR publishes under `v0.0.2`    |
| migrations apply             | `schema_migration` holds 19 rows, last `0019_run_event.sql`      |
| the APIs serve               | both containers `healthy`, `/readyz` 200 through the edge        |
| the edge contract            | `/metrics` 404, a `/v1` miss 404 with `Cache-Control: no-store`  |
| the sweep keeps its cadence  | `holds.expired` at 12:58:32 and again at 12:59:32, once a minute |

The last row is the one the pipeline could not have told us: it is the `sleep`
that was missing from the jobs image, exercised in the artifact that ships.

The arm64 half came from an `ubuntu-24.04-arm` runner, so this repository does
have one and `RELEASE_ARM64` stays `true`.

Since `v0.0.4` the release starts each architecture it builds before publishing
it, and that run printed `migrations applied: 19`, `3000/readyz 200` and
`3001/readyz 200` on the amd64 runner. So this manual pass is no longer the only
evidence that an image executes; it is the evidence for what a container smoke
cannot see: the edge's routing and the sweep's cadence. The container smoke
proves an image boots and serves against an empty, disposable database; what a
migration does to data that already exists is only ever shown by the deploy that
runs it, which is why `deploy-render.yml` polls `/readyz` on the fleet.

### Pull access

A pushed package starts private. Two ways to let a host pull it:

| package visibility | what a host needs                                                           | trade                                                               |
| ------------------ | --------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| public             | nothing — anonymous pull                                                    | anyone can read the image; this deployment bakes no secret into one |
| private            | `podman login ghcr.io` with a token that has `read:packages`, once per host | nothing leaves the org, and every host holds a credential           |

A package's visibility follows the repository's: this repository is private, so
its packages are. A compose host logs in once with a token that has
`read:packages`; the Render workspace holds one as the `ghcr` registry
credential that the staging blueprint names.

Storage grows by one tag per release per architecture. How much is retained is
a decision, not a default: delete older tags through the package page, or keep
the release job to the last N tags. GHCR container storage is free today, with
notice required before that changes, so a retention habit costs nothing and
does not depend on that staying true.

The four names are `creator-api`, `usage-api`, `jobs` and `edge`. The jobs image
runs `migrate`, `expire-holds` and `purge-run-events`; compose selects the
binary with `command:`.

### Without a hosted registry

A fleet can run its own. `deploy/registry/compose.yaml` is a separate deployable
(own project, own port, own volume) holding one `registry:2`; see
[its README](../deploy/registry/README.md). One host runs it and every host pulls
from it:

```bash
scripts/stack.sh build --env-file deploy/env/local.example.env
scripts/stack.sh push  --env-file deploy/env/local.example.env   # push what this host built
scripts/stack.sh pull  --env-file /etc/flea-market/prd.env       # on a host that does not build
```

`HB_IMAGE_REGISTRY` becomes that host, for example `10.231.7.20:5000/`. A
plain-HTTP registry must be named `insecure = true` in
`/etc/containers/registries.conf` on every host that uses it; podman refuses it
otherwise.

What the local registry does not do: no manifest lists, so one push is one
architecture, and no authentication, so it must stay on the fleet's own network.
Moving to GHCR later changes one env value and nothing else.

## Deploy order

Every target moves in this order; only the mechanism differs. On Render step 2
happens inside each API: the image applies pending migrations before it opens
its port, because a free instance has no pre-deploy hook. The compose file is
this order in executable form, and `scripts/stack.sh up` runs it:

1. `postgres` becomes healthy — only when the env file selects the `local`
   profile. A host that names a managed `DATABASE_URL` leaves the profile off,
   starts no database, and skips this step.
2. `migrate` runs `<db-migrate>` against `DATABASE_URL` to completion, in its own
   one-off container, and `up` reads its exit code before starting anything
   else. The packaged migration binary reads the SQL files from its own package.
3. `expire-holds` starts its one-sweep-per-minute loop; it is safe to start
   before or after the APIs, see _Expiring open holds_.
4. The Creator API and Usage API start and answer `/readyz`.
5. The edge starts once both `/readyz` probes pass, and the tunnel joins if the
   env file selects its profile.
6. Move traffic to the edge.

Migrations are additive and tracked in `schema_migration`; a second run is a
no-op.

## Edge deployment (CDN and TLS tunnel)

TLS terminates at the edge and the origin is reached over a tunnel. The origin
never listens on a public address.

- **Cloudflare Tunnel.** The tunnel is a service in the stack, not a step a
  laptop script performs: `cloudflared` sits in `compose.yaml` under the
  `tunnel` profile and forwards every request to the edge over the compose
  network. The env file selects it with `HB_PROFILE=tunnel` and supplies
  `CLOUDFLARE_TUNNEL_TOKEN`.
- **TLS mode.** Set the zone's SSL/TLS mode to **Full (strict)**. Cloudflare
  verifies the connection to the origin; the origin never terminates TLS itself.
- **Proxy contract.** Set `TRUST_PROXY` to the _edge's_ address, which
  `compose.yaml` pins for every host (`10.231.7.10`). The edge is the one proxy
  the Creator API trusts, and the edge trusts only the tunnel, pinned at
  `10.231.7.11` in `Caddyfile`. That chain is what carries the client address
  and the real protocol from the tunnel to the API. Every example env file sets
  the same value; it is not a per-host difference. `NODE_ENV=production` with
  `TRUST_PROXY` unset refuses to start. `TRUST_PROXY=none` is the explicit
  no-proxy answer and is wrong behind the edge; `TRUST_PROXY=true` is refused in
  every environment.

  A wrong value is silent. Every request shares one rate-limit bucket, claim
  redemption and purchase recovery record the proxy as the client, and the
  purchase cookie loses `Secure` because `request.protocol` stays `http`.

- **Cache bypass.** Every `/v1` and `/auth` response carries
  `Cache-Control: no-store`. Keep the edge from storing those paths as well:
  add Cloudflare Cache Rules that bypass `/v1/*`, `/auth/*`, `/healthz`,
  `/readyz`, `/metrics`, `/buy/*`, `/purchase`, `/recover`, `/ticket/*` and
  `/index.html`.
  Only the dashboard's content-hashed `/assets/*` files are cached, with a
  one-year immutable lifetime. A cached purchase status or claim response leaks
  one buyer's access to another.
- **Metrics.** `/metrics` is never published. Return 404 for it at the edge and
  scrape it from the private network. The API also refuses a scrape that
  carries a forwarded client address, so a misrouted edge rule does not expose
  it.
- **Health.** Move traffic only after `/readyz` answers 200 on both APIs. It
  queries PostgreSQL; `/healthz` proves only that the process answers.
- **Access.** Put Cloudflare Access in front of the **staging** dashboard only.
  Production creator access is the OIDC sign-in plus the operator-provisioned
  creator keyed by the provider-verified email, and staging is the environment Access protects by hand. Never
  put Access or an interactive challenge on the public buyer paths
  (`/v1/public/*`, `/buy/*`, `/purchase`, `/recover`, `/ticket/*`) or on
  `/v1/public/provider-callbacks/*`.
- **Rate limiting.** Claim redemption, purchase recovery and usage decisions are
  limited in the application (per code, per client address and per keyed email
  hash), and the ledger fails closed. An edge rate-limit rule is a bonus layer
  against floods, never the control that protects a budget.

Provider callbacks must reach the API with the raw body and the provider's
signature headers unchanged. Do not let the edge buffer, rewrite or challenge
`POST /v1/public/provider-callbacks/*`.

## Topology

```text
browser ──TLS──> reverse proxy ─┬─ /v1/usage/*, /v1/entitlements/* ─> usage-api :3001
                                ├─ /v1/*, /auth/* ──────────────────> creator-api :3000
                                └─ everything else ─────────────────> dashboard static files
```

Route by path prefix. The two APIs share the `/v1` prefix, so route
`/v1/usage/` and `/v1/entitlements/` to the Usage API first, then all other
`/v1` paths to the Creator API.

`/metrics` is not published. Return 404 for it at the edge and scrape it from
the private network; the API refuses a scrape that carries a forwarded client
address. `/healthz` and `/readyz` are safe to expose to
the load balancer only.

The dashboard must be served same-origin with the Creator API, or
`DASHBOARD_ORIGIN` must name its origin. Static hosting must rewrite `/buy/*`,
`/purchase`, `/recover` and `/ticket/*` to `index.html`.

Prefer same-origin. When the API sits on a different host from the dashboard, a
cookie the API sets for its own host is third-party to the dashboard, and mobile
browsers withhold third-party cookies even with `SameSite=None; Secure`. The
Render target avoids this without a third instance: the static host's rewrite
rules proxy `/v1/*` and `/auth/*` to the APIs, so the browser stays on the
dashboard's origin for every request. See [A target with a control
plane](#a-target-with-a-control-plane).

## Health and metrics

Both APIs expose:

| Route          | Behavior                                                  |
| -------------- | --------------------------------------------------------- |
| `GET /healthz` | 200 while the process answers. No dependency check.       |
| `GET /readyz`  | Queries PostgreSQL. 503 when the database is unreachable. |
| `GET /metrics` | Prometheus text format.                                   |

Metrics:

| Name                              | Type      | Meaning                                                                                                                    |
| --------------------------------- | --------- | -------------------------------------------------------------------------------------------------------------------------- |
| `http_requests_total`             | counter   | Requests by method, route pattern and status.                                                                              |
| `http_request_duration_seconds`   | histogram | Request latency by the same labels.                                                                                        |
| `usage_authorize_decisions_total` | counter   | Usage authorize decisions by outcome.                                                                                      |
| `fm_forwarded_for_ignored_total`  | counter   | Creator API requests that carried `X-Forwarded-For` while no proxy was trusted. Only registered when `TRUST_PROXY` is off. |
| `fm_claims_issued`                | gauge     | Claim codes issued.                                                                                                        |
| `fm_claims_redeemed`              | gauge     | Claim codes redeemed.                                                                                                      |
| `fm_orders_pending_confirmation`  | gauge     | Paid orders waiting for confirmation.                                                                                      |
| `fm_orders_resolution_required`   | gauge     | Orders that need creator resolution.                                                                                       |

Alert suggestions:

- `fm_orders_pending_confirmation > 0` for more than 15 minutes: the platform
  already sends one `confirmation_pending` webhook; this gauge is the backstop.
- `fm_orders_resolution_required > 0`: a creator must resolve or refund.
- `increase(http_request_duration_seconds_count{route="/v1/usage/authorize"}[5m])`
  and the matching `_bucket` series measure the authorize p99 KPI.
- `increase(fm_forwarded_for_ignored_total[5m]) > 0`: traffic arrived through a
  proxy that `TRUST_PROXY` does not name. Request addresses, the per-address
  rate limit and the purchase cookie's `Secure` flag are wrong until it does.

Health, readiness and metrics requests are not counted in `http_requests_total`.

## Load check

```bash
BASE_URL=https://usage.example CREATOR_KEY=<creator-key> \
ENTITLEMENT_ID=<uuid> ACCESS_SECRET=<access-secret> \
REQUESTS=1000 CONCURRENCY=100 node scripts/load.mjs
```

The script sends unique idempotency keys and prints statuses and p50/p90/p99.
It exits non-zero when any request fails. Size the entitlement quota for the
number of calls. A development-machine reference run measured p99 150 ms at 100
concurrency; measure the deployment before launch.

## Environment

A promotion is a file swap. The same code, image, Caddyfile and migrations run
in staging and production; only the values in the environment file differ.
`scripts/stack.sh up --env-file <file>` starts the stack on any host, and for
staging `scripts/stg.sh up` wraps it with the tunnel work. Production runs the
same command:

```bash
scripts/stack.sh up --env-file /etc/flea-market/prd.env
```

The two committed examples are
[`deploy/env/local.example.env`](../deploy/env/local.example.env) and
[`deploy/env/staging.example.env`](../deploy/env/staging.example.env); they name
the same variables. A real file is a copy of one of them with the values for
that host, named by `--env-file` or `HB_ENV_FILE`. Copying the staging file and
filling in its values is the whole promotion.

The matrix is the complete list of variables the code reads. A test reads the
source for `process.env`, `requiredEnv` and `import.meta.env` and fails when a
variable is read but missing from this matrix, so the list cannot drift:

```bash
pnpm --filter @hummingbird/creator-api test
```

<!-- env-matrix:start -->

This table is the only environment reference. Every variable any process or
script reads must appear here, and a test fails the build when one is missing
(`env.test.ts`). The `deploy/env/*.example.env` files carry values only and
mirror this list; read this table to learn what a variable means, where it is
read, and what it costs to get it wrong. Deployed processes
(`apps/creator-api`, `apps/usage-api`, `packages/db`, `apps/dashboard`) and the
provisioning CLI:

| Variable                        | Staging (`deploy/env/staging.env`)                        | Production (`/etc/flea-market/prd.env`)                                              | If wrong                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                  | Neon pooled URL, secret                                   | Production PostgreSQL URL, secret                                                    | Unset: `createPool` throws `DATABASE_URL is required`. Wrong: `/readyz` fails and migrations write the wrong database.                                                                                                                                                                                                                                                                                                                                                                                                          |
| `COMMERCE_ENCRYPTION_KEY`       | 32-byte hex generated for staging                         | A different 32-byte hex from the production secret store                             | Unset: startup throws `COMMERCE_ENCRYPTION_KEY is required`. Wrong: stored provider credentials and recovery emails cannot be decrypted. Reusing the staging key exposes staging ciphertext to production.                                                                                                                                                                                                                                                                                                                      |
| `PURCHASE_HANDLE_KEY_VERSION`   | `1`                                                       | `1`                                                                                  | Unset: startup throws. A different label stops existing purchase handles from verifying during rotation.                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `PURCHASE_HANDLE_KEY`           | 32-byte hex generated for staging                         | A different 32-byte hex                                                              | Unset: startup throws. Wrong: every purchase handle is unverifiable, so buyers cannot recover a purchase.                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `PURCHASE_HANDLE_PREVIOUS_KEYS` | unset                                                     | unset                                                                                | Invalid JSON or a non-string value throws at startup. A missing previous key makes handles signed by that version unverifiable during rotation.                                                                                                                                                                                                                                                                                                                                                                                 |
| `CHECKOUT_SUCCESS_URL`          | `https://<public-host>/purchase`                          | `https://<production-host>/purchase`                                                 | Unset: falls back to `STRIPE_SUCCESS_URL`; both unset throws `STRIPE_SUCCESS_URL is required`. Wrong: the buyer lands on a dead page after payment.                                                                                                                                                                                                                                                                                                                                                                             |
| `CHECKOUT_CANCEL_URL`           | `https://<public-host>/purchase`                          | `https://<production-host>/purchase`                                                 | Unset: falls back to `STRIPE_CANCEL_URL`; both unset throws. Wrong: the buyer cannot return to the purchase page after cancelling.                                                                                                                                                                                                                                                                                                                                                                                              |
| `STRIPE_SUCCESS_URL`            | unset                                                     | unset                                                                                | Only read when the checkout URL is unset. A stale value silently changes the provider return URL.                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `STRIPE_CANCEL_URL`             | unset                                                     | unset                                                                                | Only read when the checkout URL is unset. A stale value silently changes the provider cancel URL.                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `PADDLE_API_KEY`                | `pdl_sdbx_…` sandbox key                                  | `pdl_live_…` live key                                                                | Read by the provisioning scripts, never by the running API: the key a request uses belongs to one creator and lives in that connection, encrypted. In an environment that also sets it, a prefix that disagrees with `PADDLE_API_BASE` refuses at startup; a stored key is compared to the base on every checkout, so a sandbox key against the live API (or the reverse) stops the order before any request is sent. Without that, the mismatch surfaces as `provider checkout unavailable` and the buyer sees nothing useful. |
| `PADDLE_API_BASE`               | `https://sandbox-api.paddle.com`                          | `https://api.paddle.com`                                                             | Outside `NODE_ENV=development` and `NODE_ENV=test`, a set base must name the host Paddle publishes, and must agree with `PADDLE_API_KEY` when that variable is set in this environment. Keys stored per creator connection are not visible at startup, so each checkout compares the key's prefix to this host first. Unset means the live API, so a sandbox key plus an unset base fails at the first buyer.                                                                                                                   |
| `PADDLE_WEBHOOK_SECRET`         | Sandbox notification-destination secret                   | Live notification-destination secret                                                 | Wrong: callbacks fail signature verification, so paid orders never become paid and no claim is issued.                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `PADDLE_TAX_CATEGORY`           | unset, defaults to `standard`                             | unset, defaults to `standard`                                                        | An unknown category is rejected by Paddle at checkout.                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `PAYPAL_API_BASE`               | unset                                                     | unset                                                                                | A wrong base sends PayPal calls to the wrong environment.                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `PAYPAL_CLIENT_ID`              | unset unless a PayPal connection is provisioned           | unset unless a PayPal connection is provisioned                                      | Wrong: provisioning stores a client ID that cannot create a checkout.                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `PAYPAL_CLIENT_SECRET`          | unset unless a PayPal connection is provisioned           | unset unless a PayPal connection is provisioned                                      | Wrong: PayPal rejects the token request and every checkout fails.                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `PAYPAL_WEBHOOK_ID`             | unset unless a PayPal connection is provisioned           | unset unless a PayPal connection is provisioned                                      | Wrong: callbacks cannot be matched to the connection and paid orders stay unconfirmed.                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `STRIPE_API_KEY`                | unset unless a Stripe connection is provisioned           | unset unless a Stripe connection is provisioned                                      | Wrong: provisioning stores a key that fails every checkout.                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `STRIPE_WEBHOOK_SECRET`         | unset unless a Stripe connection is provisioned           | unset unless a Stripe connection is provisioned                                      | Wrong: callbacks fail signature verification.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `CREATOR_BEARER_TOKEN`          | Per-creator token in the environment or on standard input | Per-creator token in the environment or on standard input                            | Empty: the provisioning CLI throws `creator bearer token is required`. Wrong: the creator endpoint rejects metadata and reservation calls.                                                                                                                                                                                                                                                                                                                                                                                      |
| `TRUST_PROXY`                   | `10.231.7.10`, the edge's pinned address                  | `10.231.7.10`, same                                                                  | Unset in production: refuses to start. `true`: refused everywhere. `none`: every client is seen as the edge, so one rate-limit bucket is shared and the purchase cookie loses `Secure`.                                                                                                                                                                                                                                                                                                                                         |
| `NODE_ENV`                      | `production` under `up`; `development` under `check`      | `production`                                                                         | Anything other than exactly `development` or `test`, including unset, keeps the production rule for the allowlist and a custom `PADDLE_API_BASE`. The proxy requirement still keys off exactly `production`.                                                                                                                                                                                                                                                                                                                    |
| `CREATOR_ENDPOINT_ALLOWLIST`    | unset                                                     | unset                                                                                | Set unless `NODE_ENV` is exactly `development` or `test`: refuses to start. A non-empty value permits plain HTTP and loopback or private creator endpoints.                                                                                                                                                                                                                                                                                                                                                                     |
| `DASHBOARD_ORIGIN`              | unset, same origin                                        | unset, same origin                                                                   | Unset disables credentialed CORS; a wrong origin blocks the dashboard or allows the wrong one.                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `ALERT_WEBHOOK_URL`             | unset                                                     | HTTPS operations webhook, or unset                                                   | Unset stores alerts but delivers none. A wrong or non-HTTPS URL drops deliveries with capped backoff.                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `SMTP_URL`                      | unset                                                     | SMTP URL, or unset                                                                   | Recovery email is sent only when `SMTP_URL` and `SMTP_FROM` are both set. A wrong URL drops every recovery email.                                                                                                                                                                                                                                                                                                                                                                                                               |
| `SMTP_FROM`                     | unset                                                     | A verified sender address, or unset                                                  | A missing or unverified sender makes the SMTP server reject the message.                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `OIDC_ISSUER`                   | unset                                                     | OIDC issuer URL, for example `https://accounts.google.com`, set with the client pair | A partial set refuses at startup. All three unset removes the provider from `/auth/providers`; its login and callback paths answer 404. A wrong issuer rejects every sign-in.                                                                                                                                                                                                                                                                                                                                                   |
| `OIDC_CLIENT_ID`                | unset                                                     | OIDC client ID, set with the issuer and secret                                       | A partial set refuses at startup. All three unset removes the provider from `/auth/providers`; its login and callback paths answer 404. A wrong ID fails the token exchange.                                                                                                                                                                                                                                                                                                                                                    |
| `OIDC_CLIENT_SECRET`            | unset                                                     | OIDC client secret, set with the issuer and ID                                       | A partial set refuses at startup. All three unset removes the provider from `/auth/providers`; its login and callback paths answer 404. A wrong secret fails the token exchange.                                                                                                                                                                                                                                                                                                                                                |
| `OIDC_LABEL`                    | unset, shows `OIDC`                                       | The button label, for example `Google`                                               | A wrong label misnames the dashboard button. It changes no routing or identity.                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `GITHUB_CLIENT_ID`              | unset                                                     | GitHub OAuth app client ID, set with the secret                                      | A partial set refuses at startup. Both unset removes GitHub from `/auth/providers`; `/auth/login/github` and `/auth/github/callback` answer 404. A wrong ID fails every GitHub sign-in at the authorization request.                                                                                                                                                                                                                                                                                                            |
| `GITHUB_CLIENT_SECRET`          | unset                                                     | GitHub OAuth app client secret, set with the ID                                      | A partial set refuses at startup. Both unset removes GitHub from `/auth/providers`; its login and callback paths answer 404. A wrong secret fails the token exchange, so GitHub sign-in returns `signin_failed`.                                                                                                                                                                                                                                                                                                                |
| `SESSION_KEY`                   | 32-byte hex generated for staging                         | A different 32-byte hex                                                              | Missing while a provider is complete disables sign-in with one warning naming the variable. A wrong key invalidates every session cookie.                                                                                                                                                                                                                                                                                                                                                                                       |
| `CREATOR_API_PUBLIC_URL`        | unset                                                     | `https://<api-host>` with the sign-in group                                          | A wrong value registers the wrong redirect URI, so the callback fails. With one provider the redirect URI is `<url>/auth/callback` for OIDC or `<url>/auth/github/callback` for GitHub; with several it is `<url>/auth/<provider>/callback`.                                                                                                                                                                                                                                                                                    |
| `DASHBOARD_URL`                 | unset                                                     | `https://<dashboard-host>` with the sign-in group                                    | A wrong value sends a signed-in user to the wrong host.                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `OPERATOR_TOKEN`                | 32-byte hex generated for staging                         | A different 32-byte hex                                                              | Unset leaves every operator route closed. Reusing the staging token gives staging credentials operator access to production.                                                                                                                                                                                                                                                                                                                                                                                                    |
| `OPERATOR_ID`                   | `stg-operator`                                            | `prd-operator` or the named operator                                                 | Audit rows name the wrong actor.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `PORT`                          | `3000` Creator API, `3001` Usage API                      | `3000` Creator API, `3001` Usage API                                                 | A wrong port makes the edge and healthcheck call nothing; a non-numeric value fails to bind.                                                                                                                                                                                                                                                                                                                                                                                                                                    |

The staging and production columns describe an env file that a fleet host
renders. The Render target keeps its environment in the provider instead, so it
is the one place where a value differs: `DASHBOARD_ORIGIN`,
`CREATOR_API_PUBLIC_URL` and `DASHBOARD_URL` all name the static site's origin,
because the static host proxies `/v1/*` and `/auth/*` there. See [The dashboard
is the one artifact Render
builds](#the-dashboard-is-the-one-artifact-render-builds).

Deployment and build inputs (`compose.yaml`, `Caddyfile`, `scripts/stack.sh`,
`scripts/stg.sh`, `scripts/stg-paddle.mjs`, `apps/dashboard/vite.config.ts`):

| Variable                  | Staging (`deploy/env/staging.env`)                        | Production (`/etc/flea-market/prd.env`)                               | If wrong                                                                                                                                                                          |
| ------------------------- | --------------------------------------------------------- | --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POSTGRES_DB`             | not used, staging uses Neon                               | not used, production uses a managed server                            | Only the `local` profile reads it. With the profile off, compose runs no database.                                                                                                |
| `POSTGRES_USER`           | not used, staging uses Neon                               | not used, production uses a managed server                            | Only the `local` profile reads it.                                                                                                                                                |
| `POSTGRES_PASSWORD`       | not used, staging uses Neon                               | not used, production uses a managed server                            | Only the `local` profile reads it; the healthcheck fails without it.                                                                                                              |
| `HB_IMAGE_TAG`            | `0.1.0`                                                   | `0.1.0`                                                               | The stack asks for an image tag that was not built or pulled.                                                                                                                     |
| `HB_IMAGE_REGISTRY`       | unset, the host builds its own images                     | The registry prefix with a trailing slash, for example `ghcr.io/org/` | Empty: `pull` refuses, because compose would look for the image under `docker.io/library/`.                                                                                       |
| `HB_IMAGE_PLATFORM`       | `linux/amd64`                                             | `linux/amd64`                                                         | `build` produces an artifact for the wrong architecture; it fails to start or runs emulated.                                                                                      |
| `HB_PROFILE`              | `tunnel`                                                  | `tunnel`                                                              | Empty, the tunnel service never starts and the public hostname answers nothing. It is a space-separated list: `local` selects the bundled database, `tunnel` selects cloudflared. |
| `CLOUDFLARE_TUNNEL_TOKEN` | The named tunnel's token                                  | The production tunnel's token                                         | Empty: cloudflared exits and the stack is unreachable from outside the host.                                                                                                      |
| `HB_EDGE_PORT`            | `8080`                                                    | `8080`                                                                | The edge publishes a port the tunnel or firewall does not expect.                                                                                                                 |
| `CREATOR_API_UPSTREAM`    | unset, the edge uses the compose service name             | unset, same                                                           | A wrong upstream makes the edge proxy to nothing and `/readyz` fails.                                                                                                             |
| `USAGE_API_UPSTREAM`      | unset, the edge uses the compose service name             | unset, same                                                           | Usage and entitlement routes return 502.                                                                                                                                          |
| `DASHBOARD_ROOT`          | unset, the edge image serves `/srv/dashboard`             | unset, same                                                           | The edge serves 404s instead of the dashboard.                                                                                                                                    |
| `HB_ENV_FILE`             | `~/.local/state/flea-market/stg.env`                      | `/etc/flea-market/prd.env`                                            | `up` reads the wrong source file. `stack.sh` falls back to `deploy/env/local.example.env` when neither the flag nor this variable is set.                                         |
| `HB_STG_STATE`            | `~/.local/state/flea-market/stg`                          | not used                                                              | `down` cannot find the derived runtime environment file, so it is left behind.                                                                                                    |
| `HB_PADDLE_CONNECTION_ID` | unset, chosen when one Paddle connection exists           | not used                                                              | The printed callback URL names no connection or the wrong one.                                                                                                                    |
| `HB_VERSION`              | Baked into the image by the release; unset in development | Baked into the image by the release                                   | `GET /version` answers `null`, and the deploy job's commit check fails: a rollout cannot be proved, so it is refused.                                                             |
| `HB_COMMIT`               | Baked into the image by the release; unset in development | Baked into the image by the release                                   | Same: the rollout poll cannot tell the new container from the old one, which is exactly how `v0.0.12` shipped while the fleet kept serving `v0.0.11`.                             |
| `VITE_CREATOR_API_URL`    | unset, same origin                                        | unset, same origin                                                    | The dashboard calls the wrong API origin or breaks same-origin routing.                                                                                                           |
| `VITE_PADDLE_CLIENT_TOKEN` | Paddle sandbox client-side token                         | Paddle live client-side token                                         | Baked into the bundle at build; unset, Paddle.js never loads and checkout links open no payment form.                                                                              |
| `VITE_SUPPORT_URL`        | unset, the warning has no `Contact support` link          | unset, the warning has no `Contact support` link                      | Baked into the bundle at build. Unset omits the link; a wrong URL sends a blocked seller nowhere.                                                                                   |
| `CREATOR_API_PROXY`       | unset, Vite dev server default                            | unset, not part of a deployment                                       | The dev server proxies to the wrong port.                                                                                                                                         |

Local smoke and test scripts (`scripts/buyer-smoke.mjs`, `scripts/load.mjs`,
`scripts/stg-fixtures.mjs`, `apps/fake-creator`, `apps/fake-buyer`,
`scripts/creator-contract.mjs`, `deploy/creator-test/compose.yaml`):

| Variable                  | Staging (`deploy/env/staging.env`)                                                                        | Production (`/etc/flea-market/prd.env`) | If wrong                                                                                                                                                                |
| ------------------------- | --------------------------------------------------------------------------------------------------------- | --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `BASE_URL`                | Set to the edge URL for a run                                                                             | not used                                | The smoke or load check targets the wrong host.                                                                                                                         |
| `USAGE_BASE_URL`          | Set to the edge URL for a run                                                                             | not used                                | The metering phase targets the wrong host.                                                                                                                              |
| `FAKE_PORT`               | Fake creator port, default `4100`                                                                         | not used                                | The smoke check reaches nothing or the wrong process.                                                                                                                   |
| `HOST`                    | Fake creator bind address; unset means `127.0.0.1`, and `deploy/creator-test/compose.yaml` sets `0.0.0.0` | not used                                | The loopback default answers only inside the container, so a published port reaches nothing.                                                                            |
| `CREATOR_TOKEN`           | Fake creator and contract-check bearer token                                                              | not used                                | The fake creator rejects the request with 401.                                                                                                                          |
| `CAPACITY`                | Fake creator capacity, default `5`                                                                        | not used                                | The contract check reserves against a capacity the fake creator does not have.                                                                                          |
| `RESERVATION_TTL_SECONDS` | Fake reservation lifetime, default `3600`                                                                 | not used                                | Reservations expire before the smoke checkout completes.                                                                                                                |
| `FAKE_FAULTS`             | `1` in the smoke wrappers; unset wherever the fake port is reachable                                      | not used                                | Unset, the fault face answers 404, so a check that arms a fault or reads the report fails.                                                                              |
| `FAKE_ITEM_NAME`          | Fake metadata name                                                                                        | not used                                | The smoke check sees metadata it does not expect.                                                                                                                       |
| `FAKE_ITEM_DESCRIPTION`   | Fake metadata description                                                                                 | not used                                | The smoke check sees metadata it does not expect.                                                                                                                       |
| `FAKE_ITEM_IMAGE_URL`     | Fake metadata image URL                                                                                   | not used                                | The smoke check sees metadata it does not expect.                                                                                                                       |
| `CREATOR_ENDPOINT`        | Contract-check creator origin                                                                             | not used                                | The contract check calls the wrong endpoint.                                                                                                                            |
| `PRODUCT_REF`             | Contract-check product reference                                                                          | not used                                | The contract check reserves an unknown product.                                                                                                                         |
| `CREATOR_KEY`             | Load-check creator API key                                                                                | not used                                | The load check receives 401.                                                                                                                                            |
| `ENTITLEMENT_ID`          | Load-check entitlement ID                                                                                 | not used                                | The load check spends against nothing.                                                                                                                                  |
| `ACCESS_SECRET`           | Load-check access secret                                                                                  | not used                                | Every authorize call is denied.                                                                                                                                         |
| `OPERATION`               | Load-check operation, default `call`                                                                      | not used                                | The plan may not price the named operation.                                                                                                                             |
| `REQUESTS`                | Load-check request count, default `200`                                                                   | not used                                | The measurement is too small to mean anything.                                                                                                                          |
| `CONCURRENCY`             | Load-check concurrency, default `50`                                                                      | not used                                | The measurement does not reach the intended load.                                                                                                                       |
| `PADDLE_BUSINESS_ID`      | Real Paddle business id, or unset for `biz_stgplaceholder`                                                | not used                                | The fixture signs its event with this value; a real Paddle notification for the connection needs the true business id or the verifier refuses it as `account_mismatch`. |
| `PADDLE_WEBHOOK_SECRET`   | Fake creator and staging fixture: that connection's notification secret. Its only checkout env value    | not used                                | The signature check fails and every notice is refused as `invalid_signature`. |
| `CHECKOUT_RETURN_URL`     | Fake creator checkout face: where Pay sends the buyer, default the platform origin plus `/purchase` | not used                                | The buyer lands somewhere other than the purchase page and cannot see the claim code. |
| `FAKE_CHECKOUT_URL`       | Staging fixture: the fake creator's `/checkout` page; makes the connection seller-owned                   | not used                                | The fixture wants a write key it does not need, and the fake page is never handed the buyer. |
| `JOURNAL_DIR`             | `var/runs` for the demo                                                                                   | not used                                | The fake buyer writes its journal somewhere the demo does not print.                                                                                                    |
| `SMOKE_TOKEN`             | A random value of at least 16 characters on the smoke page service                                        | not used                                | Every run is refused, or a weak value makes the page a public trigger.                                                                                                  |
| `SMOKE_REQUEST_TIMEOUT_MS` | `75000`                                                                                                  | not used                                | A cold service takes longer than the timeout, so the wake fails the run.                                                                                                |

<!-- env-matrix:end -->

Variables read only by tests (for example `DASHBOARD_TEST_CHROMIUM`) are not
part of a promoted run and are not listed here.

The Creator API refuses a mixed environment at startup: a sandbox Paddle key
with the live API base, a live key with the sandbox base, a
`CREATOR_ENDPOINT_ALLOWLIST` outside `NODE_ENV=development` and
`NODE_ENV=test`, a custom `PADDLE_API_BASE` that does not name the host of its
key outside those modes, a partial set of `OIDC_ISSUER`,
`OIDC_CLIENT_ID` and `OIDC_CLIENT_SECRET`, and a partial set of
`GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` each stop the process before an
adapter is built. The error names the variable, the stated mode and the reason.
A successful start writes one line naming the mode and the active relaxations.

A Paddle connection is bound to a seller by two things, not three. Paddle sets
`business_id` on a transaction only for a **secondary** business; an account's
primary business sends `null`, which is the normal case for a creator who has
one business. The verifier therefore compares `business_id` to the provisioned
account id only when Paddle sends a string, and accepts `null`. The remaining
binding is unchanged and sufficient: the signature is checked with that
connection's own callback secret, and `recordVerifiedPayment` refuses an order
whose provider connection is not the one the callback arrived on. Before this,
every `transaction.completed` from a primary-business account was refused as
`account_mismatch`, so the buyer paid and the order never left `pending`.

Sign-in is a registry. Each provider is one entry with an id, a display label,
its credential group and its adapter. A provider is offered exactly when its
whole credential group is set; an absent provider is missing from
`GET /auth/providers`, and `/auth/login/<provider>` and
`/auth/<provider>/callback` answer 404. The routes are derived from the
registry, so adding a provider changes configuration and the adapter list, not
the route code. Adding Google is configuration only: set `OIDC_ISSUER`,
`OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` and `OIDC_LABEL=Google` and register
`<CREATOR_API_PUBLIC_URL>/auth/oidc/callback` at Google when another provider is
also enabled. With exactly one provider enabled, `/auth/login` is the default
and redirects to it; with several, `/auth/login` answers 400 and names the
per-provider paths.

An unprovisioned sign-in is refused with `?error=unprovisioned` and no session
cookie. The Creator API writes one `warn` line to its log for it:
`msg` is `dashboard sign-in refused: the verified identity is not provisioned`
and the fields are `issuer`, `subject` and `provider`. No email, name or token
is written. Read that line, then provision the pair with the operator-authenticated
`POST /creators` request body `{ "issuer": ..., "subject": ..., "email": ... }`.
The email is normalized to lower case and written as the creator's verified-email
key in the same transaction as the creator, identity mapping and key; the audit
row is `operator_provisioning_audit`. Omit `email` only when it is not known yet:
the next verified sign-in with that identity binds the key, and any provider that
reports the same verified email then reaches the same tenant. To set or change
the key later, call `PUT /creators/<creator-id>/verified-email` with
`{ "email": ... }`. It answers 204, records nothing when the email is already
the key, and otherwise appends one `audit_log` row,
`creator_verified_email_set` when the key was empty and
`creator_verified_email_changed` otherwise; an unknown creator answers 404.
Both routes refuse with 409 when
another creator already holds the email. A Google `sub` is opaque, so take the
values from this log line rather than looking them up in advance.

A sign-in whose provider reports no verified email is refused with
`?error=email_unverified` and no session cookie. Its `warn` line has `msg`
`dashboard sign-in refused: the provider did not verify an email address` and
the same `issuer`, `subject` and `provider` fields. GitHub must grant the
`user:email` scope and mark the primary address verified; an OIDC provider must
send `email_verified: true`. No email is logged.

Provisioning CLI (`bin/creator-provision`):
`creator-provision <creator|stripe|paddle|paypal> <creator-id> <actor-id> [account-id]`.
Credentials come from `STRIPE_API_KEY` / `STRIPE_WEBHOOK_SECRET`,
`PADDLE_API_KEY` / `PADDLE_WEBHOOK_SECRET`, or `PAYPAL_CLIENT_ID` /
`PAYPAL_CLIENT_SECRET` / `PAYPAL_WEBHOOK_ID`. With the API reachable, prefer the
operator routes in [Connection provisioning](#connection-provisioning); the CLI
is for a direct database run.

## Background work

The Creator API runs a 30-second sweep in-process: confirmation and reservation
retries, alert delivery, and deletion of recovery data older than 30 days. The
sweep is idempotent, so several replicas may run it. The Usage API has no
in-process scheduler. Open holds also expire inside every ledger transaction,
which covers all normal traffic; the scheduled sweep below releases budget on
entitlements that get no traffic, and deletes `run_event` rows past their
retention period.

### Expiring open holds

`<expire-holds>` releases every open `budget_hold` whose `expires_at` has
passed and returns its units to the entitlement budget. Without it, an expired
hold on an idle entitlement keeps its units and the creator's next `authorize`
is denied. Run it on a timer; two hosts may run it at the same time, and a
repeated run releases nothing. On the Render target the timer is
`.github/workflows/sweep-stg.yml`, described under
[A target with a control plane](#a-target-with-a-control-plane).

systemd, one run per minute:

```ini
# /etc/systemd/system/fm-expire-holds.service
[Unit]
Description=Release expired Hummingbird budget holds

[Service]
Type=oneshot
Environment=DATABASE_URL=postgresql://user:password@host/flea
ExecStart=/nix/store/...-expire-holds/bin/expire-holds
```

```ini
# /etc/systemd/system/fm-expire-holds.timer
[Unit]
Description=Run the expired-hold sweep every minute

[Timer]
OnBootSec=30s
OnUnitActiveSec=60s

[Install]
WantedBy=timers.target
```

```bash
systemctl daemon-reload
systemctl enable --now fm-expire-holds.timer
```

Equivalent cron line:

```cron
* * * * * DATABASE_URL=postgresql://user:password@host/flea /nix/store/...-expire-holds/bin/expire-holds >>/var/log/fm-expire-holds.log 2>&1
```

One run reads `DATABASE_URL`, then calls `expireDue` in batches of 100, one
transaction per batch, until a batch releases nothing or 50 batches have run.
The 50-batch cap keeps one run bounded; the next run continues with whatever
remains. The run uses one timestamp for every batch, so a hold that expires
mid-run is released by the next run.

Output is the total released on standard output and one JSON log line on
standard error, with the same fields the API logger writes (`level` 30 is info
and 50 is error, `time` is epoch milliseconds):

```json
{
  "level": 30,
  "time": 1767225600000,
  "msg": "expired holds swept",
  "expired": 12,
  "batches": 2,
  "capped": false
}
```

Exit code 0 means the sweep finished; 1 means a database error, reported in a
`level` 50 line. Alert on both a missing log line (the timer is not
running) and `"capped":true` (the sweep did not finish; holds are piling up). A
steady `expired` above zero is normal traffic and needs no action.

### Purging run events

`<purge-run-events>` deletes `run_event` rows older than
`RETENTION_RUN_EVENT_DAYS` (default 400), in one statement, with no cascade. It
runs after the hold sweep in the same 60-second loop, so one timer covers both
jobs. Output is the deleted count on standard output and one JSON line on
standard error:

```json
{
  "ts": "2026-11-20T10:00:00.000Z",
  "level": "info",
  "service": "jobs",
  "event": "run.events.purged",
  "purged": 3,
  "retention_days": 400
}
```

Exit code 0 means the purge finished; 1 means a database or configuration
error. A non-positive or non-integer `RETENTION_RUN_EVENT_DAYS` is refused
rather than treated as a purge-everything. `audit_log` and `orders` are not
touched: they are kept 7 years.

## Alerts and creator notifications

Alerts are stored in `commerce_alert`, one row per creator, order and alert type
(`confirmation_pending`, `replacement_unavailable`, `resolution_required`). The
30-second sweep delivers each row to `ALERT_WEBHOOK_URL` with capped backoff and
keeps the row when delivery fails. Without `ALERT_WEBHOOK_URL`, alerts are stored
and visible in the dashboard but not delivered.

The creator reads its own alerts in the dashboard Alerts tab, or with
`GET /v1/alerts`. A creator binds one notification email with
`PUT /v1/notifications`. The email is encrypted with `COMMERCE_ENCRYPTION_KEY`,
returned only masked, and used for creator account notices only. Order alerts
never use it.

## Dashboard access revocation

Dashboard access depends on the creator's `creator_user` mapping. Each request
reads that mapping again, so removing the mapping ends dashboard access on the
next request. The signed session cookie stays valid until its 8-hour expiry,
but it grants nothing without a mapping. V1 has no route that removes a mapping;
removal is a direct database change. Creator API keys are revoked with the
operator key route.

## Key and entitlement revocation

Neither API caches creator keys, entitlement state or access secrets. Every
usage request reads the key from `creator_key` with `revoked_at IS NULL`, and
every ledger transaction reads the entitlement's `revoked_at`, `expires_at` and
access-secret hash under a row lock. A revocation takes effect on the next
request. Revoke a creator key with
the operator key route. Revoke an entitlement with the operator route:

```
POST /v1/operator/entitlements/<entitlement-id>/revoke
Authorization: Bearer <OPERATOR_TOKEN>
```

The route sets `revoked_at`, purges the stored access-secret hash, and appends
an audit row with before and after state. It is idempotent. Every
`POST /v1/usage/authorize` call must present the entitlement's access secret;
a missing, mismatched, revoked or purged secret is denied. A hold taken before
revocation still settles or releases, and the TTL sweep still expires open
holds.

### Usage authorize order and error codes

The ledger decides an authorize call in one transaction, in this order. Each
step can refuse the call. Every refusal after step 1 appends one `audit_log`
row with the decision and its reason; step 1 has no entitlement row to attach
one to.

| Order | Check                                      | Status                        | Code            | Cause                                                                                       |
| ----- | ------------------------------------------ | ----------------------------- | --------------- | ------------------------------------------------------------------------------------------- |
| 1     | Entitlement row for the trusted creator    | 404                           | `not_found`     | No such entitlement for that creator.                                                       |
| 2     | Access-secret hash, compared every call    | 403                           | `forbidden`     | Missing, mismatched or purged secret.                                                       |
| 3     | Plan configuration                         | 500                           | `misconfigured` | Operator fault: the entitlement has no plan version, or the plan has no operation-cost map. |
| 4     | Operation cost for the requested operation | 403                           | `forbidden`     | The plan does not price that operation.                                                     |
| 5     | Budget                                     | 200 with `decision: "denied"` | —               | Expired entitlement or insufficient remaining units.                                        |

A successful call returns 200 with `decision: "allowed"` and a hold.

The access secret is compared before the plan is read, so a wrong secret is
always a 403 credential refusal, never a plan error. The two causes are
separate: a misconfigured entitlement answers 500 `misconfigured` only to a
caller that presents the correct secret, and an operator who sees it must
restore the entitlement's plan version or the plan's operation costs. The
hash comparison and the budget decision run in one transaction under the
entitlement row lock, so a revocation that lands during the call still denies
it. Refusals at steps 2 to 4 keep no idempotency record; a retry with the same
key after the client or the operator fixes the cause is judged again.

## Connection provisioning

The operator plane creates the two connection rows a sellable item needs. Both
routes take `Authorization: Bearer <OPERATOR_TOKEN>`, answer 404 for a creator
id that is not a UUID, and never echo a credential.

Attach a provider connection:

```
POST /v1/operator/creators/<creator-id>/connections
Authorization: Bearer <OPERATOR_TOKEN>

{"provider": "stripe", "provider_account_id": "acct_123", "api_key": "sk_...", "webhook_secret": "whsec_..."}
```

Paddle takes `api_key` and `webhook_secret`; PayPal takes `client_id`,
`client_secret` and `webhook_id`. The response is `201 {"connection_id": "<id>"}`.
A connection row is immutable. A repeated provider and provider account id
answers `409` with the existing id in `connection_id` and the reason in
`message`; a different account id creates a new row. To rotate a credential,
create a new connection and repoint the sellable item at it.

Attach a creator endpoint:

```
POST /v1/operator/creators/<creator-id>/endpoint
Authorization: Bearer <OPERATOR_TOKEN>

{"url": "https://creator.example/api", "bearer_token": "<token>"}
```

The response is `201 {"connection_id": "<id>"}`. The URL must be HTTPS with no
embedded credentials; the only exception is an exact origin named in
`CREATOR_ENDPOINT_ALLOWLIST`, which startup refuses unless `NODE_ENV` is exactly
`development` or `test`. The unsafe-address guard still runs on every call to
the endpoint, so a host that resolves to a loopback, private or link-local
address is refused at checkout even when the row exists.

Both routes write the same `operator_connection_audit` row the provisioning CLI
writes. On staging, with an operator token and the API reachable, provisioning a
connection no longer needs SQL or a database shell: call these routes.

### Two Paddle steps no API can do

A Paddle account has to be told where checkout goes, and the sandbox has no
public API for either setting. Both live in the Paddle dashboard:

- **Default payment link** — Checkout settings → Default payment link. Without
  it `POST /transactions` refuses, the buyer never sees a payment page, and the
  platform answers `503 provider checkout unavailable`.
- **Approved checkout domain** — Website approval → add the host that links to
  checkout (the dashboard's origin, and `localhost` while developing). A page
  on an unapproved domain is refused at the same call.

The failure looks like a platform bug and is not one: the run log carries the
provider's own code (`run.failed · cause=provider checkout unavailable ·
outcome=checkout_unavailable`), so read that first. Nothing retries its way out
of this; only the dashboard setting clears it.

### Where a provider key lives, and why

The creator's own provider credential is never in `render.yaml` and never in a
service's environment. It belongs to one creator, it is encrypted into
`provider_connection.credentials_ciphertext`, and `provision-connection` reads
it from an operator's laptop. A blueprint sync cannot carry it, and a dashboard
env field would be wrong for it: that value is per creator, not per service.

A platform-owned seller account would be a different credential — one key on
the service environment, `sync: false`, which is exactly what the startup check
in `apps/creator-api/src/env.ts` expects when it validates `PADDLE_API_KEY`
against `PADDLE_API_BASE`. That is deferred with creator settings, not missing.

## Creator endpoint contract

The platform calls three routes on the creator endpoint configured for a
creator connection. Paths are relative to that endpoint:

| Route                          | Request                              | Response                                                                        |
| ------------------------------ | ------------------------------------ | ------------------------------------------------------------------------------- |
| `POST v1/metadata`             | `{product_ref}`                      | `{product_ref, name, description, image_url}`                                   |
| `POST v1/reservations`         | `{product_ref, attempt_key}`         | `{status: "unavailable"}` or `{status: "reserved", reservation_id, expires_at}` |
| `POST v1/reservations/confirm` | `{reservation_id, confirmation_key}` | `{status: "consumed"}`, `"expired"` or `"unknown"`                              |

The creator service owns capacity and reservation lifetime. It must:

- Reserve atomically. Concurrent reservation requests never grant more than the
  available capacity.
- Return the same result when an attempt key is repeated, and `consumed` on a
  repeated confirmation.
- Reject a confirmation it cannot resolve with `expired` or `unknown`.
- Return `expires_at` far enough ahead for the provider checkout to complete.

Before an item is published on a new creator connection, run the contract
check against a test product on that endpoint:

```bash
CREATOR_ENDPOINT=https://creator.example/api CREATOR_TOKEN=<bearer-token> \
PRODUCT_REF=<product-ref> CAPACITY=<available-reservations> \
node scripts/creator-contract.mjs
```

The check reserves one unit per available reservation, confirms one of them,
and repeats the confirmation. Use a product whose reservations expire. It exits
non-zero on any contract breach, including over-allocation under concurrency.
The check itself is covered by
`packages/providers/src/creator-contract-check.test.ts`, which runs in
`pnpm check`: a reference endpoint that reserves atomically must pass, and one
that over-allocates under concurrency must fail. `apps/fake-creator` passes the
same check; the local smoke check below uses it for the whole buyer path.

## Run the stack (local, staging, cloud)

`scripts/stack.sh` is the one command on every host. There is one compose file
at the repository root, and the env file it is given is the only thing that
differs between a laptop, staging and production:

```bash
scripts/stack.sh build  --env-file deploy/env/local.example.env
scripts/stack.sh up     --env-file deploy/env/local.example.env
scripts/stack.sh logs   --env-file deploy/env/local.example.env creator-api
scripts/stack.sh status --env-file deploy/env/local.example.env
scripts/stack.sh down   --env-file deploy/env/local.example.env
```

- `build` builds the four platform images from the flake for
  `HB_IMAGE_PLATFORM` (default: the engine's platform) inside a Linux nix
  container, then loads them into podman. See _Build_ for the platform rule.
- `up` starts postgres and waits for it to report healthy, runs the one-shot
  `migrate` job in its own container, starts the long-running services through
  `podman compose`, and does not return until `GET /readyz` answers 200 through
  the edge port. The migration is not a compose dependency: podman-compose
  renders every `depends_on` as `podman --requires`, and podman refuses to start
  a container that requires one which already exited. Waiting for the job's exit
  code is what keeps it in the deploy order.

  `up` returning therefore means the stack serves, not that the containers
  exist. `/readyz` queries PostgreSQL on every call, so a stack that answers it
  can take traffic; `/healthz` would only prove the process is alive. The probe
  is bash's own `/dev/tcp` rather than `curl`, because a deployment host has
  bash and not much else and the gate must not depend on a client that is
  missing. It gives up after 120 seconds and names the command that shows why.

- `logs` prints the last 200 lines from the named services, or all of them.
  Add `--follow` to keep reading.
- `status` lists the containers. `down` stops and removes them; `down
--volumes` also removes the postgres volume.
- Every verb prints the env file path it read and never a value from inside it.
- Without `--env-file` the script reads `HB_ENV_FILE`, then
  `deploy/env/local.example.env`.
- It refuses with one line when podman, the podman machine or the compose
  provider is missing, and names what to install.

The script holds no PID file, no per-process log and no free-port probe. Podman
owns the containers, `podman compose logs` owns their output, and the edge port
is a value in the env file. Nothing in it asks which operating system is
running.

### The role contract

[`deploy/roles.json`](../deploy/roles.json) names what the platform runs,
independent of where. Four roles: `creator-api` and `usage-api` are web roles,
each stating its port and that readiness is proved by `/readyz`; `jobs` is one
task role whose three commands run and exit; `edge` is a proxy, marked optional,
for a target that does not route traffic itself.

A target implements the contract: `compose.yaml` on a VM, image-backed services
on a PaaS, a deployment on a cluster. A target may change how a role is scheduled
and how traffic reaches the platform — compose loops the task every minute, a PaaS
would use a cron, a platform that terminates TLS needs no edge — and it may not
add a process the contract does not name, nor change what a role does. Two things
may exist outside it on any target, because they are the target's own business:
where the database lives, and how traffic arrives.

`test stack contract > names exactly the roles the contract names` checks the
compose target against the contract, and
`implements the contract where traffic and TLS are the platform's job` checks
the Render target against it. A new target adds its own check when it is
written; the contract does not change to accommodate a target.

### A target with a control plane

Staging runs on Render, which is a target like any other except that it owns
scheduling and traffic. Nothing is built there and no host exists to reach: the
release has already published the images, and the deploy is a request that
names one.

```text
scripts/render-env.sh  ← only for a compose target; a render target keeps its
                        environment in the provider
.github/workflows/deploy-render.yml
  for each web role: GET <deploy hook>?imgURL=ghcr.io/lotsofapps/hummingbird-<role>%40<digest>
  for the dashboard: POST <deploy hook>, which builds master (no image digest)
  Render pulls that manifest with the workspace credential and swaps the container
```

The credential is a **deploy hook**, one per service, taken from that service's
Settings page. It is narrower than an account API key: it starts one service's
deploy and cannot read environment values, create services or delete anything.
The service id is already inside the URL, so there is no id variable to keep in
step, and the deploy names a _digest_ — the exact manifest the release smoke
started — rather than a tag that could move underneath it. A manual run has no
digest to pass, so it asks for the image the blueprint configures, which is the
tag promotion has just moved.

Render's deploy hooks answer `GET` or `POST` with no headers, so the request is
`curl --get --data-urlencode`, and the encoding of `@` and `/` is curl's job
rather than a hand-built query string.

Normally nobody runs this directly: `promote.yml` reads the target's adapter and
calls it once the tag has moved. Run it alone to re-deploy a tag that is already
promoted, for example after a dashboard change:

```bash
gh workflow run promote.yml  -f tag=v1.4.0 -f environment=stg   # move the tag, then deploy
gh workflow run deploy-render.yml -f tag=v1.4.0 -f environment=stg
```

[`deploy/targets/stg/render.yaml`](../deploy/targets/stg/render.yaml) declares
the fleet: two web services for the two web roles, on the free plan, a static
site for the dashboard, a fixture service for the fake creator, and nothing
else. There is no database, because staging's database is Neon; there is no
`edge`, because the platform terminates TLS and routes; and there are no task
services, because Render's cron services are paid-only. `deploy/targets/stg/adapter` says `render`, which is how the
renderer knows not to produce an env file for it — a file no process on that
target would read.

The static site is not a fifth role. The `edge` role's job — routing, plus
serving the dashboard build — splits on this target. The platform terminates TLS
and routes to each service's own host; the static host serves the same build and
also proxies the API paths, so the browser never leaves the dashboard's origin.
Neither half runs a process of ours, so the contract's rule (a target may not add
a process the file does not name) is intact.

The API rewrites are what make sign-in work. `onrender.com` is on the public
suffix list, so `hummingbird-dashboard.onrender.com` and
`hummingbird-creator-api-sg.onrender.com` are different sites: a cookie the API
sets on its own host is third-party to the dashboard, and a mobile browser
withholds it, so the redirect back from Google lands on the login page again.
Five ordered rewrites fix this with no application change. `/v1/usage/*` and
`/v1/entitlements/*` go to the Usage API, `/v1/*` and `/auth/*` to the Creator
API, and `/*` falls back to `index.html`. Each destination repeats its source
prefix, because `*` carries only the part after the prefix. The bundle names no
API base (`VITE_CREATOR_API_URL` is unset), so it calls those same-origin paths.
The `fm_oidc`, `fm_session` and `fm_purchase` cookies are then first-party to
the browser, which stores them.

Render does not document whether an external rewrite returns the upstream's
`Set-Cookie` response header. Sign-in depends on it, so verify it after the
first deploy of the routes, before calling the site fixed:

```bash
curl -si https://hummingbird-dashboard.onrender.com/auth/login/oidc | grep -i set-cookie
```

A 302 to Google with `fm_oidc=…` means the header passes through. No
`Set-Cookie` means it does not, and the routes must be reverted: the session
would still never reach the browser.

**The fake creator is a fixture, not a role.** It stands in for the buyer path's
counterparty — metadata, reservations, the Paddle face — so the path can be
exercised by hand with no laptop awake, no tunnel, and no re-attach after every
restart. Three properties keep that honest:

- It is **built from this repository**, not pulled as an image. A test double is
  not a released artifact, so no tag points at one and no release smoke-tests
  one.
- Its probe is **liveness** (`/health`), not readiness. It holds no database,
  and waking it cheaply is the whole point: a free service stops after 15 idle
  minutes, and its cold start is **longer than the creator client's 5-second
  deadline** (`creator-http.ts`), which is not configurable and is not meant to
  be. Measured on staging: 24 s from sleep, 2.7 s warm. So the first creator
  call after any idle period fails by timeout, and publish answers 503 with
  `metadata.fetch.failed` while the fixture's own log shows no request at all —
  the platform gave up before the request arrived. Begin a manual test with one
  `GET /health`; the publish that follows then answers in seconds. Nothing is
  wrong with the platform when this happens, and nothing should be relaxed to
  hide it: a real creator service is warm.
- Its **`CAPACITY` is a lifetime counter, not a concurrency limit**: the fake
  increments it on every reservation, idempotency key aside, and never
  decrements — not on confirm, not on expiry. At the local default of five, the
  sixth checkout is told `fulfillment reservation unavailable` while nothing is
  wrong with the platform. The staging fixture therefore starts at 50, and a
  restart resets the counter.
- Its **fault face is off** (`FAKE_FAULTS=0`). Those routes are unauthenticated
  by design, so on a public host anyone could arm a fault; turn it on for a
  single test only, and accept that it is public while it is on.
- Its **checkout face completes the buyer path**. A seller-owned Paddle
  connection points its checkout page at `<fake>/checkout`; the page renders the
  order from the handoff link, and Pay signs a Paddle `transaction.completed`
  notice and posts it to the platform callback. No money moves. The face is off
  unless `PADDLE_WEBHOOK_SECRET` is set. The fake picks the platform:
  `NODE_ENV=production` pins staging
  (`https://hummingbird-creator-api-sg.onrender.com`), and every other run posts
  to the local platform (`http://127.0.0.1:8080`). Inside a container that
  address is the container itself, so a local run of this face belongs on the
  host. Only the connection id comes from the checkout link; no origin allowlist
  is needed. The fake never shows or logs the secret.
  `scripts/stg-fixtures.mjs` with `FAKE_CHECKOUT_URL` creates that connection.

Attach the service URL to a creator once, with the same `CREATOR_TOKEN` the
service holds, and it stays attached: a stable host is the reason this exists,
since a quick tunnel's host changes every run. Instance hours accrue only while
it is awake, so the cost of this fixture is the time you spend testing, not the
month.

The free plan is its own shape rather than the paid one with a smaller bill:

- A workspace gets 750 instance hours a month and a month is about 744, so one
  service can stay awake. `creator-api` awake all month leaves roughly 6 hours
  for `usage-api`, which therefore fits only while it is mostly idle.
- A free service stops after 15 idle minutes and takes about a minute to wake.
  A cold start is part of the request budget, not a defect.
- The fake creator is a third instance, and it is affordable only because it
  sleeps: a few hours of manual testing a day is tens of hours a month. A
  schedule that pings it would hold 730 hours by itself and suspend the
  workspace.
- No `preDeployCommand` and no cron service. The first absence is why the
  migration runs inside each service; the second is why the sweep is scheduled
  by `.github/workflows/sweep-stg.yml` instead of by a process here.

Three things differ from the compose target, and each is what the spec permits a
target to decide:

| the platform decides    | how                                                  | why                                               |
| ----------------------- | ---------------------------------------------------- | ------------------------------------------------- |
| the migration           | each API at startup, before it listens               | a free instance has no pre-deploy hook            |
| the sweep               | `.github/workflows/sweep-stg.yml`, every ten minutes | no free cron, and a sleeping service cannot sweep |
| TLS, routing, the proxy | absent; the platform terminates and routes           | `edge` is optional in the contract                |

**The sweep is scheduled off the target.**
[`.github/workflows/sweep-stg.yml`](../.github/workflows/sweep-stg.yml) runs one
`/bin/expire-holds` every ten minutes. The run pulls the promoted
`hummingbird-jobs:stg` image, which `promote.yml` moves with the two web
services, so the sweep is the same release staging serves; it reaches Neon with
`DATABASE_URL` from the `stg` environment secret `STG_DATABASE_URL`. That is the
one copy of the database URL outside the services — `deploy-render.yml` still
holds none. Without the sweep, budget decisions stay correct: `authorize`,
`settle`, `release` and `balance` each expire their own entitlement's due holds
before reading the balance, so an active creator always sees the true figure.
What is late is the `ledger_entry(kind='expire')` row, the `audit_log` row, and
the `held` column the dashboard reads from `packages/db/src/reads.ts` — that
query has no `expires_at` filter, so an entitlement nobody calls keeps showing
stale held units until it is touched. A failed run is the alert; the log line
carries `expired`, `batches` and `capped` as the binary does everywhere.

GitHub bills a scheduled run at one minute minimum, so ten minutes is about
4,300 minutes a month — half what a five-minute cadence would cost, and the
reason the cadence is not shorter.

**The migration runs in the container.** Both API images apply pending migrations
before they open their port, so step 2 of the deploy order happens once per
service start rather than once per deploy. `packages/db/src/migrate.ts` takes a
transaction-scoped advisory lock around the marker check, so two services booting
together queue instead of racing the same file. The cost is a few schema reads on
every cold start; the gain is that the database credential never leaves the
service that already needs it to serve, and a deploy cannot move code past an
unmoved schema. The compose target still runs its own `migrate` container first;
the second pass finds every file applied and does nothing.

`TRUST_PROXY=none` is the consequence of that last row. Render's proxy
addresses are not fixed, so there is no address to trust and no way to bound the
list; leaving the forwarded headers unread means every buyer shares one
rate-limit bucket. That is a staging-shaped compromise, and it is written down
here so nobody re-derives it as a bug.

### Where an env value lives

`deploy/targets/stg/render.yaml` declares every key the fleet's inventory names,
so a platform target's environment is reviewable in the same place as a compose
target's. The file says where each value comes from:

| in the blueprint | who owns the value                        | example                                   |
| ---------------- | ----------------------------------------- | ----------------------------------------- |
| `value`          | the file, committed                       | `NODE_ENV=production`, `TRUST_PROXY=none` |
| `sync: false`    | the dashboard; a sync never overwrites it | `DATABASE_URL`, `COMMERCE_ENCRYPTION_KEY` |

The Neon URL is `sync: false` in both API services, so it is typed twice in
the dashboard and never appears in this repository. The static site holds no
database credential at all.

`sync: false` is for the values that may not be in git: the secrets, and the
four URLs that name this deployment and do not exist until the first deploy
does. Render asks for them when the blueprint is created — after that they live
under **Service → Environment** — and they come from the deployment's secret
store, the same source `scripts/render-env.sh` reads on a compose host.

Two inventory keys are deliberately absent: `PADDLE_API_KEY` and
`PADDLE_WEBHOOK_SECRET` belong to `provision-connection`, a command no role runs
on a schedule, and the compose target does not give them to a service either.
Per-role parity with compose is a test, so a key added to one target and not the
other fails before a deploy does.

What must exist before the first deploy, once per workspace:

| thing                        | where                                                      |
| ---------------------------- | ---------------------------------------------------------- |
| blueprint sync               | Render, from this repository                               |
| GHCR credential named `ghcr` | Render workspace — required while the packages are private |
| `RENDER_HOOK_CREATOR_API`    | GitHub environment `stg`, secret — the hook URL            |
| `RENDER_HOOK_USAGE_API`      | GitHub environment `stg`, secret — the hook URL            |
| `RENDER_HOOK_DASHBOARD`      | GitHub environment `stg`, secret — the hook URL            |
| `RENDER_READY_URL`           | environment `stg` variable, the creator API's URL          |
| `RENDER_DASHBOARD_URL`       | environment `stg` variable, the static site's URL          |
| `STG_DATABASE_URL`           | environment `stg`, secret — the Neon URL                   |
| a `:stg` tag in the registry | `promote.yml`, run once before the first sync              |

The order is not free. Render resolves each `image.url` while it validates the
blueprint, so a pinned tag that does not exist is a sync error and no services
are created: `image "...:stg" not found` means the tag has never been promoted,
not that the path is wrong. Promote a release before the first sync:

```bash
gh workflow run promote.yml -f tag=v0.0.4 -f environment=stg
```

That run re-points `:stg` for all four images, then its deploy job refuses
because no hook exists yet. The refusal is the expected end of the first run,
and the tag is left in place. Sync the blueprint next, copy each service's
deploy hook from its Settings page into the three secrets above, and every
promote after that deploys.

A deploy hook is a secret: it authorises a deploy with no other authentication,
so it belongs in the `stg` environment and is regenerated from the dashboard if
it ever leaks. `RENDER_READY_URL` is what proves a deploy: `deploy-render.yml`
polls `<url>/readyz` for eight minutes and fails the run if it never answers
200, because a hook only reports that the request was accepted. A free instance
has to wake, and the window allows for it.

### The dashboard is the one artifact Render builds

The dashboard is a static site in the same blueprint. It is not an instance, so
it costs no instance hours — which is the only reason a third service fits in a
750-hour workspace — and it is the one artifact here whose bytes a release did
not smoke. The images are built once by Nix and deployed by digest; the static
site is built by Render on every deploy, from the same lockfile. `pnpm check`
builds the same app on every push, so a broken build never reaches Render, but
the bytes are not the ones a release produced. Recording the exception is the
point: the alternative is a third instance, which the free plan cannot run.

The deploy workflow owns it too. It holds a third hook,
`RENDER_HOOK_DASHBOARD`, and `deploy-render.yml` POSTs it after the two APIs
with no `imgURL`: a static site has no image digest, so the deploy builds
`master` from the same commit CI just verified. The blueprint still sets
`autoDeploy: true`, but its commit trigger stopped reaching this site after the
repository moved to the `lotsofapps` org, so relying on it left the dashboard
at an old build. One verified deploy path beats a silent second build that may
never fire. The workflow still fetches the site's URL afterwards, because a
hook only reports that the build was accepted: a 200 proves a build is live,
not that it is this commit's — Render keeps the previous build in place until
the new one publishes.

The fake creator has the same story and its own optional hook,
`RENDER_HOOK_FAKE_CREATOR`. Its commit trigger also stopped reaching the
service after the repository move, so `deploy-render.yml` POSTs the hook when
the secret exists and otherwise warns and leaves the fixture at its last build.
Optional on purpose: the fixture is a test double built from the branch, not a
release, so a fleet without the secret still deploys the three platform roles.
A hook that answers other than 2xx is an error, because a stale service id or
key would otherwise look like a successful deploy.

The site is same-origin with the API, so these values have to agree, or the page
loads and then fails silently:

| value                             | lives in                           | names                            |
| --------------------------------- | ---------------------------------- | -------------------------------- |
| `DASHBOARD_ORIGIN`                | creator API env, `sync: false`     | the static site's origin exactly |
| `CREATOR_API_PUBLIC_URL`          | creator API env, `sync: false`     | the static site's origin         |
| `DASHBOARD_URL`                   | creator API env, `sync: false`     | the static site's origin         |
| `CHECKOUT_SUCCESS_URL`, `_CANCEL` | creator API env, `sync: false`     | `<site>/purchase`                |
| `VITE_PADDLE_CLIENT_TOKEN`        | static site env, `sync: false`     | the Paddle client-side token     |
| `VITE_CREATOR_API_URL`            | nowhere; the bundle calls the site | the API paths the rewrites proxy |

`CREATOR_API_PUBLIC_URL` sets the OAuth redirect base, so the callback
registered with Google is `<site>/auth/callback` — the dashboard's host, not the
API's. Register both while moving an existing deployment: the old API-host
callback still works until the new one is verified, and removing it early only
breaks sign-in. `DASHBOARD_ORIGIN` stays set even though the browser is
same-origin: the API's `Host` is still its own host under the proxy, so the
origin guard's same-host check does not match and the named origin is what
allows the request. The session cookie therefore stays `SameSite=None; Secure`,
which is correct and now first-party.

The static site is the only place on this target that renders the bundle, so
`VITE_PADDLE_CLIENT_TOKEN` is entered there and baked at build. It is public; the
creator's API key never reaches the browser. A changed token needs a site
rebuild, not a service restart.

`VITE_SUPPORT_URL` is optional. Set it to the support page's URL and the
payment warning shows a `Contact support` link; leave it unset and the link is
omitted.

Paddle's checkout link lands on `<site>/purchase?_ptxn=<transaction>`, and only
Paddle.js opens the payment overlay from that query parameter. Without the
client-side token the buyer sees the purchase slip with no payment form. A `test_`
token also needs `Paddle.Environment.set('sandbox')` before `Initialize`, or
Paddle rejects it as `invalid_client_token`; the page sets it from the token's
prefix.

The purchase page shows the payment state beside the slip and keeps the
transaction, so a buyer who closes the overlay presses **Pay now** to reopen it
instead of reloading the page.

A dashboard on a different origin than the API remains a supported shape in the
code: the session cookie switches to `SameSite=None` when `DASHBOARD_ORIGIN`
names an origin other than the API's own, and the API allows exactly that origin.
Staging does not use it, because `SameSite=None` is not enough on mobile: Safari
blocks third-party cookies by default, and sign-in silently returns to the login
page. Same-origin, either through the static host's rewrites or through one host
serving both, is the shape that works on a phone.

GitHub holds no database credential for this target: migrations run inside the
services, which already carry `DATABASE_URL` to serve. No Render Postgres is
provisioned — staging's database is Neon, and a Render one would be the only
paid resource in the fleet.

### The env file a fleet host runs

A laptop edits its env file. A fleet host does not: its env file is rendered on
the host by `scripts/render-env.sh <target>`, from three sources and no fourth.

| source                                | holds                                                                                   |
| ------------------------------------- | --------------------------------------------------------------------------------------- |
| `deploy/targets/<target>/target.conf` | knobs: registry, platform, profile, edge port, `NODE_ENV`, `TRUST_PROXY`, `OPERATOR_ID` |
| the deployment's secret store         | every secret the inventory names, read from `--secrets FILE` or the process environment |
| the run's `HB_IMAGE_TAG`              | the tag this deploy puts live                                                           |

```bash
HB_IMAGE_TAG=v1.4.0 scripts/render-env.sh prd --secrets /run/secrets/prd.env
# renders /etc/flea-market/prd.env, mode 0600)
```

Two rules make this safe rather than merely convenient. A target file is
committed, so the renderer refuses any key that is not a knob: a secret cannot
be added to one, and a test pins the knob list exactly. And the output is
written whole or not at all: a key that came from nowhere exits non-zero and
names every missing key, so a host never starts on half an env file.

The inventory is [`deploy/env/staging.example.env`](../deploy/env/staging.example.env),
minus the `POSTGRES_*` block a fleet never runs. That keeps one list of what the
stack reads; the matrix below stays the place that explains each value.

### What differs between the env files

[`deploy/env/local.example.env`](../deploy/env/local.example.env) and
[`deploy/env/staging.example.env`](../deploy/env/staging.example.env) name the
same variables. Only values differ:

| Value                          | Local                                    | Staging                                |
| ------------------------------ | ---------------------------------------- | -------------------------------------- |
| `DATABASE_URL`                 | the compose `postgres` service           | the external database (Neon)           |
| `POSTGRES_PASSWORD`            | the local postgres password              | unused; the local postgres starts idle |
| `NODE_ENV`                     | `development`                            | `production`                           |
| `HB_PROFILE`                   | empty                                    | `tunnel`                               |
| `HB_IMAGE_PLATFORM`            | the laptop's architecture, `linux/arm64` | the cloud host's, `linux/amd64`        |
| Public hostname, checkout URLs | `127.0.0.1`                              | the tunnel hostname                    |
| Secrets                        | clearly fake placeholders                | real values from the secret store      |
| `CLOUDFLARE_TUNNEL_TOKEN`      | empty; the profile is off                | the named tunnel's token               |

A real file is `deploy/env/local.env` or the file `HB_ENV_FILE` names; both are
git-ignored. A promotion is a file swap: same compose file, same command, same
images, a different env file.

Some values are identical in both files: `HB_IMAGE_TAG`, `HB_EDGE_PORT`,
`TRUST_PROXY`, `POSTGRES_DB` and `POSTGRES_USER`. They are in the env file
because the compose file carries no host-specific default for them, not because
a host must change them.

If the database is external, the compose `postgres` service still starts and
stays idle. That waste is accepted for V1: a second compose file or a mode
switch would be a second deploy path, which is the defect this rule exists to
prevent.

### Staging on one machine (the compose target)

The staging _environment_ runs on Render, above. This section is the other
shape: the whole stack on one machine, which is what `scripts/stg.sh` drives,
and how the stack runs end to end against the managed database with no platform
in the way. Useful for a money-path change you want to watch in one place, and
for reproducing a fault the platform hides.

`scripts/stg.sh` is the staging wrapper. It adds nothing to how the stack runs:
`up` and `down` call `scripts/stack.sh`. Its only jobs are to read the staging
env file, derive the checkout URLs and the Paddle destination from the public
hostname, and print them.

```bash
nix run .#stg -- check      # offline gate against the real stack; no secrets
nix run .#stg -- up         # the stack with the tunnel profile, against Neon
nix run .#stg -- down       # stop it
```

`check` builds the images, starts the stack with a throwaway env file (fake
keys, `NODE_ENV=development`, the stack's own postgres), then proves the edge
contract: `/readyz` answers 200, `/metrics` answers 404, and a `/v1` response
carries `Cache-Control: no-store`. It removes the containers and the volume
afterwards. It refuses while another stack of this project is running, because
that stack shares the compose project name and the check would replace it. The
money-path smoke is `scripts/smoke-local.sh` and `scripts/demo.sh`; see below.

1. Write the environment file. Keep it outside the repository and set its mode:

   ```bash
   mkdir -p ~/.local/state/flea-market
   install -m 600 deploy/env/staging.example.env ~/.local/state/flea-market/stg.env
   # then replace the values: DATABASE_URL, CREATOR_API_PUBLIC_URL,
   # CLOUDFLARE_TUNNEL_TOKEN, PADDLE_API_KEY, PADDLE_WEBHOOK_SECRET,
   # COMMERCE_ENCRYPTION_KEY, PURCHASE_HANDLE_KEY, SESSION_KEY, OPERATOR_TOKEN
   ```

   The default path is not under `/tmp`: the OS empties that directory, and a
   missing environment file is a stack that cannot start after a reboot.

   `up` reads `HB_ENV_FILE` (default `~/.local/state/flea-market/stg.env`). It
   refuses a file that is readable by group or others, a line that is not
   `KEY=VALUE`, a file that does not set `HB_PROFILE=tunnel`, and it names
   every missing variable. It never prints a value.

2. Create the named tunnel in the Cloudflare dashboard, point its public
   hostname at `http://edge:8080` (the compose service name, reachable on the
   compose network), and put the tunnel token in `CLOUDFLARE_TUNNEL_TOKEN`.
   The tunnel is a container in the stack, so there is nothing to start beside
   it. Set `CREATOR_API_PUBLIC_URL` to that public hostname.

3. Build and start. `up` derives a runtime environment file under
   `HB_STG_STATE` (mode 600): the source file with `CHECKOUT_SUCCESS_URL` and
   `CHECKOUT_CANCEL_URL` rewritten to `<public>/purchase`, then starts the stack
   with that file. The source file is not modified, and no value from either
   file is printed:

   ```bash
   nix run .#stg -- up
   ```

   It prints the public hostname and the Paddle destination URL,
   `<public>/v1/public/provider-callbacks/paddle/<connectionId>`. The connection
   ID is `HB_PADDLE_CONNECTION_ID` when you set it, else the only Paddle
   connection in `provider_connection`, else none.

4. `up` re-points the Paddle notification destination at that URL. It calls
   `PADDLE_API_BASE` with `PADDLE_API_KEY`, and prefers the destination that
   already names `/v1/public/provider-callbacks/paddle/` when the account has
   more than one webhook. This is best effort: on 401, 403 or any refusal it
   prints the status and the Paddle error code, leaves staging running, and
   still exits 0. Set the destination by hand only when `up` reports that it
   could not. The webhook secret in Paddle must equal
   `PADDLE_WEBHOOK_SECRET`.

5. A connection that can verify a notification needs both credentials. Create
   a fresh one through the operator routes with `scripts/stg-fixtures.mjs`, and
   use the callback URL it prints as the destination; see [Staging money-path
   fixture](#staging-money-path-fixture).

6. Stop the stack when finished:

   ```bash
   nix run .#stg -- down
   ```

   `down` runs `scripts/stack.sh down` and removes the derived runtime
   environment file.

Two limits to know. The edge publishes its port on the host, so on a shared
network it is reachable from other hosts; use a firewall or a trusted network.
The APIs themselves publish nothing. `check` states `NODE_ENV=development`
because it uses the stack's compose postgres and the dashboard origin on
loopback; every mode except `development` and `test` refuses the creator
endpoint allowlist and a plain-HTTP Paddle base. `up` runs in production mode
and sets no allowlist.

### Logs

`scripts/stack.sh logs [--follow] [service...]` reads the containers' output;
that is the only place a service writes now. There are no per-process log files
beside a checkout.

Compose gives every service the `json-file` driver with `max-size: 10m` and
`max-file: 5`, so a container rotates its own output and holds at most five
10 MB files. That bound is smaller than the 14 days `nfr-log-retention` states,
so ship the lines to durable storage; a container removal also takes its own
logs with it. Money-path events do not depend on the log: they are `run_event`
rows in PostgreSQL, kept 400 days, alongside the 7-year financial records in
`audit_log` and the orders they describe. `podman compose logs` and `podman
inspect <container>` are the two views an operator needs; container state,
restart counts and health status are podman's.

## Local buyer and metering smoke check

One command brings up every dependency and runs the whole path from checkout to
the budget ledger:

```bash
nix develop -c bash scripts/smoke-local.sh
```

The wrapper creates a temporary PostgreSQL cluster on free loopback ports,
applies the migrations, builds the workspace, starts `apps/fake-creator`, the
Creator API and the Usage API, runs `scripts/buyer-smoke.mjs` against them,
and tears everything down. It exits non-zero on the first failure and prints
the tail of each process log when it fails. The dashboard is static files and
no smoke step reads it, so the wrapper does not start it.

This is a test fixture on the host, not a deploy path. It runs the built
binaries directly so the money path can be driven without a container build.
What a host deploys is `scripts/stack.sh`; the fixture and the stack share the
same code, images and env file shape.

A green run proves:

- the creator endpoint is reached over loopback and its metadata is stored;
- the item is published and readable on the public buyer route;
- checkout takes one reservation and creates one Paddle transaction;
- a signed Paddle `transaction.completed` event is accepted by the callback
  route, the order becomes `paid` and `fulfilled`, and exactly one claim code
  exists for it;
- repeating the same event changes nothing: it is reported as a duplicate, the
  purchase status is unchanged and no second reservation confirmation is sent;
- the claim code redeems into exactly one active entitlement carrying the plan
  budget, with an access secret, and a second redemption is refused with 409;
- the Usage API denies an operation that costs more than the remaining budget
  without changing it, allows an operation that holds the whole budget, settles
  less than the hold and returns the difference, and returns the full amount of
  a fresh hold on release.

No real creator endpoint or provider account is needed for this. The wrapper
sets `DATABASE_URL`, `COMMERCE_ENCRYPTION_KEY` and the fake creator's Paddle
webhook secret `pdl_ntfset_local_smoke`, and the run provisions through the same
`creator-provision` CLI the deployment uses.

To drive the same phases by hand, start the pieces yourself.
`apps/fake-creator` answers the creator endpoint contract and the Paddle
transaction endpoint on the loopback interface:

```bash
PORT=4100 FAKE_FAULTS=1 node apps/fake-creator/dist/index.js   # 127.0.0.1:4100, token dev-creator-token
```

To run it as its own container instead, with its own project name, image and
log, see [`deploy/creator-test/README.md`](../deploy/creator-test/README.md).

Start it in its own terminal; the environment below sets `PORT=3000` for the
Creator API and `PORT=3001` for the Usage API.

Point the Creator API at it. `CREATOR_ENDPOINT_ALLOWLIST` names the exact origin
the API may call over plain HTTP. It is empty by default, so the unsafe-address
guard stays on. It is permitted only when `NODE_ENV` is exactly `development`
or `test`, so the environment below states development. The database
accepts a loopback `http://` endpoint for the creator connection and the item
(migration `0016`) and still refuses every other plain-HTTP host.

```bash
pnpm -r build
cat > /tmp/local.env <<'ENV'
NODE_ENV=development
DATABASE_URL=postgresql://postgres@127.0.0.1:5432/flea
COMMERCE_ENCRYPTION_KEY=<64 hex characters>
PURCHASE_HANDLE_KEY_VERSION=1
PURCHASE_HANDLE_KEY=<64 hex characters>
CHECKOUT_SUCCESS_URL=https://dashboard.local/purchase
CHECKOUT_CANCEL_URL=https://dashboard.local/purchase
OPERATOR_TOKEN=dev-operator
TRUST_PROXY=none
CREATOR_ENDPOINT_ALLOWLIST=http://127.0.0.1:4100
PADDLE_API_BASE=http://127.0.0.1:4100/paddle
PORT=3000
ENV
set -a; . /tmp/local.env; set +a
node apps/creator-api/dist/index.js
```

Start the API in a third terminal, or send it to the background, so the smoke
check runs against it.

Then start the Usage API against the same database, because the last phase of
the check drives the ledger:

```bash
set -a; . /tmp/local.env; set +a
PORT=3001 node apps/usage-api/dist/index.js
```

Then run the smoke check. It provisions a fresh creator and both connections,
creates and publishes an item, reads it as a buyer, drives checkout, sends the
signed provider callback, redeems the claim code and drives the metering calls:

```bash
set -a; . /tmp/local.env; set +a
PADDLE_WEBHOOK_SECRET=pdl_ntfset_local_smoke node scripts/buyer-smoke.mjs
```

It prints one `PASS` line per step and exits non-zero on the first failure. The
run provisions through the same `creator-provision` CLI the deployment uses, so
`DATABASE_URL` and `COMMERCE_ENCRYPTION_KEY` must be set. `BASE_URL` and
`USAGE_BASE_URL` select the two APIs (defaults `http://127.0.0.1:3000` and
`http://127.0.0.1:3001`).

The fake grants five reservations by default, expires them after an hour (longer
than the 30-minute provider checkout), and enforces the bearer token, so a
credential mistake fails the same way a real endpoint would. Its `/fake/report`
route reports call counts per route, the last request and the last Paddle
transaction, the way a provider dashboard would, so the check can sign an event
that names the same transaction the buyer was sent to. `POST /fake/fault` arms
deterministic `slow`, `500`, `bad-metadata`, `dup-reservation` and `429` faults
for the next creator calls, and `DELETE /fake/fault` clears them. The smoke check
reuses a fake that already answers on the port and starts one otherwise.

The fault and report face is opt-in: start the fake with `FAKE_FAULTS=1` to
serve it. Without that variable every `/fake/*` route answers 404 like any other
unknown path, so a fake reachable through a public tunnel exposes no way to arm
a fault or read what it saw; the platform stack never starts the fake at all
(both sides assert that in `stack.test.ts`), and the two smoke scripts set the
variable because they need both routes. The creator
face, the Paddle face and `GET /health` stay unconditional; readiness probes
use `/health`, which returns 200 and nothing else.

## Watching one purchase end to end

`scripts/demo.sh` starts the same development stack as the smoke check, runs
`apps/fake-buyer` once and prints the story of that one run:

```bash
nix develop -c bash scripts/demo.sh
```

The fake buyer walks the whole money path against the real Creator API and
Usage API: it provisions a creator, a Paddle connection, a creator endpoint,
a plan, a plan version and an item through the operator routes, publishes the
item, reads it as a buyer, starts checkout, posts a signed Paddle callback
twice, redeems the claim twice (the second must be refused) and drives usage
authorize, settle and release. It carries one run id on every request, prints
one line per step and writes the same lines to `var/runs/<run-id>.jsonl`.

After the run the wrapper prints that journal, then the lines from the fake
creator, Creator API and Usage API logs whose `run_id` is the same, so one
filter answers what happened to the purchase. It tears its processes down on
exit and on failure; the journal stays for inspection. A failing step exits
non-zero and names the step and its cause; the buyer itself never stops the
stack, so a hand-run fake buyer leaves the stack up.

The fake buyer reads `BASE_URL`, `USAGE_BASE_URL`, `OPERATOR_TOKEN`,
`CREATOR_ENDPOINT`, `CREATOR_BEARER_TOKEN`, `PADDLE_API_KEY`,
`PADDLE_WEBHOOK_SECRET`, optional `PADDLE_BUSINESS_ID` and optional
`JOURNAL_DIR` (default `var/runs`). It refuses to run with
`NODE_ENV=production`, and no production entrypoint imports it.

## Staging money-path fixture

Staging needs a Paddle connection with real credentials before a notification
can be verified. The rows made out of band cannot be repaired: the
`provider_connection` immutability trigger refuses an update and the operator
contract requires both credentials, so the only legitimate route is a new
connection created through the operator routes. `scripts/stg-fixtures.mjs`
creates one and, with `--verify`, drives one signed `transaction.completed`
through it:

```bash
DATABASE_URL=<Neon URL> OPERATOR_TOKEN=<token> \
PADDLE_API_KEY=<sandbox key> PADDLE_WEBHOOK_SECRET=<notification secret> \
CREATOR_ENDPOINT=https://creator.example/api CREATOR_BEARER_TOKEN=<token> \
BASE_URL=https://<tunnel> nix develop -c node scripts/stg-fixtures.mjs --verify
```

The script uses only the public HTTP routes and no SQL. It provisions a
creator, a project, a Paddle connection, a creator endpoint, a plan, a second
plan version and a sellable item, acknowledges the provider price and publishes
the item. `--verify` starts a checkout,
posts one notification signed with `PADDLE_WEBHOOK_SECRET` (HMAC-SHA256 over
`<ts>:<body>`, sent as `paddle-signature`), waits for the order to become `paid`
and `fulfilled`, redeems the claim and asserts the order produced one
entitlement.

With `FAKE_CHECKOUT_URL=https://<fake-creator>/checkout` the connection is
seller-owned instead: it carries no write key, and its checkout page is the
staging fake. `PADDLE_API_KEY` is then optional. The fake needs its checkout
env set to the same secret. Code selects the staging platform origin, not the
checkout link; only the connection id arrives in the checkout link:

```
PADDLE_WEBHOOK_SECRET=<the same notification secret>
PADDLE_BUSINESS_ID=<the business id, when the fixture sets one>
```

`--verify` then clicks Pay the way a browser does: it reads the handoff URL,
posts the fake's pay form, and waits for the paid, fulfilled order and one
entitlement. The fake signs the notice and sends it to the callback route, so
no signed event is made by the script in this mode.

It prints the creator id, the project id, the connection id, the item slug and
the callback URL, plus the order id, the claim id and the entitlement id under
`--verify`. It never prints a
secret or a creator key. It refuses to start without `DATABASE_URL`,
`OPERATOR_TOKEN`, `PADDLE_WEBHOOK_SECRET`, `CREATOR_ENDPOINT` and
`CREATOR_BEARER_TOKEN`, and with no `PADDLE_API_KEY` unless `FAKE_CHECKOUT_URL`
is set; it names every missing variable in one line.

`PADDLE_BUSINESS_ID` defaults to `biz_stgplaceholder`, because the fixture signs
its event with the same value. Set it to the real Paddle business id when the
connection must also accept live Paddle notifications. `PRODUCT_REF` defaults
to `stg-fixture`. `CREATOR_ENDPOINT` and `CREATOR_BEARER_TOKEN` name the creator
service the item calls for metadata, reservations and confirmations.

To prove the duplicate guard, run again against the same creator:

```bash
BASE_URL=https://<tunnel> ... nix develop -c node scripts/stg-fixtures.mjs \
  --creator <creator-id>
```

The second run issues a fresh creator key through the operator route and stops
at the connection route, which names the Paddle connection that already exists.

The callback URL the first run prints is what the Paddle notification
destination must name.

This fixture is for staging only. `scripts/smoke-local.sh` already covers the
same money path locally, against a temporary PostgreSQL cluster and
`apps/fake-creator`, so do not point this script at production.

## Support recovery

Automated recovery ends at day 30, when the recovery email and its hash are
deleted. After that, support recovers an unredeemed claim with the operator
route:

```
POST /v1/operator/orders/<order-id>/support-handle
Authorization: Bearer <OPERATOR_TOKEN>
{ "reason": "<why this is needed>" }
```

The route returns a fresh 30-day purchase handle for that order. It requires a
confirmed payment (`payment_status = 'paid'`), an existing claim, and an
unredeemed claim. It refuses unknown orders, unpaid orders, orders without a
claim, and redeemed claims, and it never returns an access secret. Each call
appends one `audit_log` row with the actor (`OPERATOR_ID`), the reason, and the
handle's key version and expiry before and after, so support reads the change
from `GET /v1/audit`. A retry with the same deterministic handle appends no
second row and returns the same value.

Verify the payment in the provider dashboard before calling the route. The
route does not change payment or fulfillment state.
