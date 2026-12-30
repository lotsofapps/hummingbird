# Operations

V1 runs as four artifacts: the Creator API, the Usage API, the buyer site and
the static dashboard. The buyer site is the `buyer` image on Render now and is
planned for Cloudflare Pages later. PostgreSQL is the only stateful dependency.

## Build

```bash
nix build 'path:.#creator-api' 'path:.#usage-api' 'path:.#buyer' 'path:.#db-migrate' 'path:.#expire-holds' 'path:.#dashboard'
```

Each output is a store path. The API outputs contain `bin/creator-api`,
`bin/creator-provision`, `bin/usage-api`, `bin/db-migrate` and
`bin/expire-holds`; the buyer output contains `bin/buyer`, the buyer server;
the dashboard output is the static build.
Use `path:.` for an uncommitted working tree. A clean, committed tree also
builds with `nix build .#creator-api`.

`nix build .#default` produces one directory with all binaries in `bin/` and the
dashboard at its root.

The five container images (`creator-api-image`, `usage-api-image`,
`buyer-image`, `jobs-image`, `edge-image`) are Linux artifacts. The flake declares `aarch64-linux` and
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

### Buyer site hosting

The buyer site is a static React + Vite build plus one small same-origin proxy.
`bun run build` writes `apps/buyer/dist/client` with `index.html`,
content-hashed `assets/*`, copied `media/*`, and the static-host directives from
`apps/buyer/public/_redirects` and `apps/buyer/public/_headers`. The build and
the proxy share one module, `apps/buyer/src/proxy.ts`, used by both hosts.

**Current staging host: the `buyer` image on Render.** The image runs
`apps/buyer/src/server`: it serves the static build with SPA fallback and
answers `/healthz`, `/readyz` and `/version`. It proxies `/v1/public/*` and
exact `POST /v1/orders/<id>/paid-notice` to `CREATOR_API_UPSTREAM`, forwards
cookies and `x-forwarded-proto`/`x-forwarded-host`/`x-forwarded-for`, and
preserves multiple `Set-Cookie` headers so `hb_purchase` is first-party. A
missing or invalid upstream answers `502 upstream_unavailable`, a 30-second
timeout answers `504 upstream_timeout`, other `/v1` paths answer 404, and proxy
and health responses carry `Cache-Control: no-store`.
`deploy/targets/stg/render.yaml` sets `CREATOR_API_UPSTREAM` to
`https://flea-market-creator-api-sg.onrender.com`. No secret belongs in the
static bundle.

**Planned later host: Cloudflare Pages.** The Cloudflare Pages project uses:

| setting        | value                                            |
| -------------- | ------------------------------------------------ |
| build command  | `bun install --frozen-lockfile && bun run build` |
| build output   | `apps/buyer/dist/client`                         |
| Function entry | `apps/buyer/functions/[[path]].ts`               |
| bindings       | `CREATOR_API_UPSTREAM`, optional `HB_VERSION`, `HB_COMMIT` |

`_redirects` maps `/p/*`, `/buy/*`, `/purchase`, `/purchases`, `/recover`,
`/redeem` and `/ticket/*` to `/index.html` with status 200 for client routing.
`_headers` marks `/assets/*` `public, max-age=31536000, immutable` and the rest
`no-store`. The Pages Function runs the same proxy module: it owns `/healthz`,
`/readyz`, `/version`, `/v1/public/*` and exact
`POST /v1/orders/<id>/paid-notice`, and it extends `x-forwarded-for` from the
Cloudflare peer address. `HB_VERSION` and `HB_COMMIT` are returned by `/version`
for a rollout check. No secret belongs in the static bundle, `_headers` or the
Pages project bindings.

Checks for the current Render buyer host:

1. Verify `/healthz` and `/readyz` answer 200, `/version` names the commit, an
   unknown `/p/...` path returns the SPA shell, `/assets/*` answers immutable,
   `/v1/public/items/<id>` reaches the Creator API, and a `Set-Cookie` response
   from the API arrives on the buyer origin.
2. Confirm a non-proxy `/v1` path answers 404 and does not reach the Creator
   API.

For the later Cloudflare Pages cutover, run
`bun install --frozen-lockfile && bun run check` on the commit, deploy
`apps/buyer/dist/client` with `apps/buyer/functions/[[path]].ts` as the Pages
Function directory, set `CREATOR_API_UPSTREAM` to the Creator API origin and
`HB_VERSION`/`HB_COMMIT` to the commit being deployed, and repeat the checks
above against the Pages host.

For a local check, build and run `apps/buyer/src/server` (the `buyer` image or
`bun apps/buyer/dist/server/index.js`) with `CREATOR_API_UPSTREAM` set to the
local Creator API, for example `http://127.0.0.1:3000`. It serves the same
static output, SPA fallback, health routes and same-origin proxy on port 3002.
Vite's development server proxies `/v1/public` and `/v1/orders` for local
browser work.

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
migrations through the jobs image, then both APIs and the buyer server
probed on `/readyz`. The manifest job waits for that, so a tag that cannot run
is never a tag a host can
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
  scripts/stack.sh up --env-file hb-test.env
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

The five names are `creator-api`, `usage-api`, `buyer`, `jobs` and `edge`. The
jobs image runs `migrate`, `expire-holds` and `purge-run-events`; compose
selects the binary with `command:`. The buyer image serves the buyer build,
answers its health routes and runs the same-origin public proxy; staging runs it
on Render, and Cloudflare Pages with the Pages Function is the planned later
host.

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
4. The Creator API, Usage API and buyer server start and answer `/readyz`.
5. The edge starts once all three `/readyz` probes pass, and the tunnel joins
   if the env file selects its profile.
6. Move traffic to the edge.

Migrations are additive and tracked in `schema_migration`; a second run is a
no-op.

On the Render staging target the buyer site is the `buyer` service: the image
runs the buyer server, serves the static build and proxies `/v1/public/*` and
paid notices to `CREATOR_API_UPSTREAM` same-origin. The compose target's buyer
service runs the same server behind the edge. Cloudflare Pages with the Pages
Function is the planned later host; deploy that build, bindings and checks under
[Buyer site hosting](#buyer-site-hosting) when the cutover is approved.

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
- **Proxy contract.** Set `TRUST_PROXY` to the edge's and, for local or fleet
  previews, the buyer server's addresses, which `compose.yaml` pins
  (`10.231.7.10,10.231.7.12`). The edge trusts only the tunnel, pinned at
  `10.231.7.11` in `Caddyfile`. The buyer server and the Cloudflare Pages
  Function send `x-forwarded-proto`, `x-forwarded-host` and `x-forwarded-for`;
  the Creator API trusts the buyer server now and the Pages proxy after the
  later Cloudflare Pages cutover. That chain is what carries the client address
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
  `/readyz`, `/metrics`, `/p/*`, `/buy/*`, `/purchase`, `/purchases`,
  `/recover`, `/redeem`, `/ticket/*` and `/index.html`.
  Only the dashboard's and buyer site's content-hashed `/assets/*` files are
  cached, with a one-year immutable lifetime; the buyer server sends that header
  and Cloudflare Pages applies the buyer site's `_headers` rule after the
  cutover. A cached purchase status or claim
  response leaks one buyer's access to another.
- **Metrics.** `/metrics` is never published. Return 404 for it at the edge and
  scrape it from the private network. The API also refuses a scrape that
  carries a forwarded client address, so a misrouted edge rule does not expose
  it.
- **Health.** Move traffic only after `/readyz` answers 200 on the Creator API,
  Usage API and the buyer site. The APIs query PostgreSQL; the buyer server and
  the Pages Function hold no database; `/healthz` proves only that the process
  answers.
- **Access.** Put Cloudflare Access in front of the **staging** dashboard only.
  Production creator access is the OIDC sign-in plus the operator-provisioned
  keyed by the provider-verified email, and staging is the environment Access protects by hand. Never
  put Access or an interactive challenge on the public buyer paths
  (`/v1/public/*`, `/p/*`, `/buy/*`, `/purchase`, `/purchases`, `/recover`,
  `/redeem`, `/ticket/*`).
- **Rate limiting.** Claim redemption, purchase recovery and usage decisions are
  limited in the application (per code, per client address and per keyed email
  hash), and the ledger fails closed. An edge rate-limit rule is a bonus layer
  against floods, never the control that protects a budget.

For creator sales, the platform accepts no provider webhook. Each creator's
service receives its provider's event, verifies it there and calls
`POST /v1/orders/<order-id>/paid-notice` with the API token. Do not route any
creator-sale provider webhook to this API. The one platform-owned payment
webhook is `POST /v1/billing/waffo/webhook` for Hummingbird's own service-plan
billing; Waffo signs it with the platform webhook key and the route verifies
`X-Waffo-Signature` over the raw body.

## Topology

```text
browser ──TLS──> buyer site: buyer server on Render now, Pages Function later
                    ├─ static build + SPA fallback
                    └─ same-origin proxy ──/v1/public/*, paid-notice──> creator-api :3000

browser ──TLS──> reverse proxy ─┬─ /v1/usage/*, /v1/entitlements/* ─> usage-api :3001
                                ├─ /v1/*, /auth/* ──────────────────> creator-api :3000
                                └─ everything else ─────────────────> dashboard static files
```

The buyer server and the Pages Function serve `/healthz`, `/readyz` and
`/version` and proxy `/v1/public/*` and exact `POST /v1/orders/<id>/paid-notice`
to the Creator API same-origin, so the HttpOnly purchase cookie stays
first-party. The buyer server in `apps/buyer/src/server` serves the static build
and SPA fallback on Render and on `buyer.localhost`; the Cloudflare Pages
Function is the planned later host. On the dashboard host, route by path prefix. The two APIs share the `/v1` prefix,
so route `/v1/usage/` and `/v1/entitlements/` to the Usage API first, then all
other `/v1` paths to the Creator API.

`/metrics` is not published. Return 404 for it at the edge and scrape it from
the private network; the API refuses a scrape that carries a forwarded client
address. `/healthz` and `/readyz` are safe to expose to
the load balancer only.

The dashboard must be served same-origin with the Creator API, or
`DASHBOARD_ORIGIN` must name its origin. Static hosting must rewrite console
routes to `index.html`.

Prefer same-origin on both the console and buyer sites. When the API sits on a
different host from a page, a cookie the API sets for its own host is
third-party to that page, and mobile browsers withhold third-party cookies even
with `SameSite=None; Secure`. The Render target avoids this without a proxy of
ours for the console: the static host's rewrite rules proxy `/v1/*` and
`/auth/*` to the APIs, so the browser stays on the dashboard's origin for
console and sign-in requests. The buyer site meets the same rule through its
buyer server (and the planned Cloudflare Pages Function), which proxies
`/v1/public/*` and `POST /v1/orders/<id>/paid-notice` same-origin. See
[A target with a control plane](#a-target-with-a-control-plane).

## Health and metrics

Both APIs expose:

| Route          | Behavior                                                  |
| -------------- | --------------------------------------------------------- |
| `GET /healthz` | 200 while the process answers. No dependency check.       |
| `GET /readyz`  | Queries PostgreSQL. 503 when the database is unreachable. |
| `GET /metrics` | Prometheus text format.                                   |

The buyer server and the Cloudflare Pages Function expose `GET /healthz`,
`GET /readyz` and `GET /version`. Neither holds a database; both answer
`/healthz` and `/readyz` with 200 while they serve `/version` with
`HB_VERSION` and `HB_COMMIT`. All three responses are `no-store`.

Metrics:

| Name                                      | Type      | Meaning                                                                                                                    |
| ----------------------------------------- | --------- | -------------------------------------------------------------------------------------------------------------------------- |
| `http_requests_total`                     | counter   | Requests by method, route pattern and status.                                                                              |
| `http_request_duration_seconds`           | histogram | Request latency by the same labels.                                                                                        |
| `usage_authorize_decisions_total`         | counter   | Usage hold decisions by outcome.                                                                                           |
| `hummingbird_forwarded_for_ignored_total` | counter   | Creator API requests that carried `X-Forwarded-For` while no proxy was trusted. Only registered when `TRUST_PROXY` is off. |
| `hummingbird_claims_issued`               | gauge     | Claim codes issued.                                                                                                        |
| `hummingbird_claims_redeemed`             | gauge     | Claim codes redeemed.                                                                                                      |
| `hummingbird_orders_pending_confirmation` | gauge     | Legacy paid orders still waiting for confirmation; drains to zero.                                                         |
| `hummingbird_orders_resolution_required`  | gauge     | Orders that need creator resolution.                                                                                       |

Alert suggestions:

- `hummingbird_orders_pending_confirmation > 0` for more than 15 minutes: a legacy
  order remains in `pending_confirmation`; the platform already sends one
  `confirmation_pending` webhook, and this gauge is the backstop until it drains.
- `hummingbird_orders_resolution_required > 0`: a creator must resolve or refund.
- `increase(http_request_duration_seconds_count{route="/v1/usage/hold"}[5m])`
  and the matching `_bucket` series measure the hold p99 KPI.
- `increase(hummingbird_forwarded_for_ignored_total[5m]) > 0`: traffic arrived through a
  proxy that `TRUST_PROXY` does not name. Request addresses, the per-address
  rate limit and the purchase cookie's `Secure` flag are wrong until it does.

Health, readiness and metrics requests are not counted in `http_requests_total`.

The `hummingbird_*` names replaced the former `fm_*` series in this release. Any
Grafana panel or alert rule outside this repository must be pointed at the new
names; none is declared here.

## Load check

```bash
BASE_URL=https://usage.example HUMMINGBIRD_API_TOKEN=<API token> \
ENTITLEMENT_ID=<uuid> ACCESS_SECRET=<access-secret> \
REQUESTS=1000 CONCURRENCY=100 bun scripts/load.mjs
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
bun run --filter @hummingbird/creator-api test
```

<!-- env-matrix:start -->

This table is the only environment reference. Every variable any process or
script reads must appear here, and a test fails the build when one is missing
(`env.test.ts`). The `deploy/env/*.example.env` files carry values only and
mirror this list; read this table to learn what a variable means, where it is
read, and what it costs to get it wrong. Deployed processes
(`apps/creator-api`, `apps/usage-api`, `apps/buyer`, `packages/db`,
`apps/dashboard`) and the provisioning CLI:

| Variable                        | Staging (`deploy/env/staging.env`)                        | Production (`/etc/flea-market/prd.env`)                                              | If wrong                                                                                                                                                                                                                                     |
| ------------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                  | Neon pooled URL, secret                                   | Production PostgreSQL URL, secret                                                    | Unset: `createPool` throws `DATABASE_URL is required`. Wrong: `/readyz` fails and migrations write the wrong database.                                                                                                                       |
| `COMMERCE_ENCRYPTION_KEY`       | 32-byte hex generated for staging                         | A different 32-byte hex from the production secret store                             | Unset: startup throws `COMMERCE_ENCRYPTION_KEY is required`. Wrong: stored creator tokens, checkout links, claim codes and recovery emails cannot be decrypted. Reusing the staging key exposes staging ciphertext to production.            |
| `PURCHASE_HANDLE_KEY_VERSION`   | `1`                                                       | `1`                                                                                  | Unset: startup throws. A different label stops existing purchase handles from verifying during rotation.                                                                                                                                     |
| `PURCHASE_HANDLE_KEY`           | 32-byte hex generated for staging                         | A different 32-byte hex                                                              | Unset: startup throws. Wrong: every purchase handle is unverifiable, so buyers cannot recover a purchase.                                                                                                                                    |
| `PURCHASE_HANDLE_PREVIOUS_KEYS` | unset                                                     | unset                                                                                | Invalid JSON or a non-string value throws at startup. A missing previous key makes handles signed by that version unverifiable during rotation.                                                                                              |
| `HUMMINGBIRD_SERVICE_SECRET`          | Per-creator token in the environment or on standard input | Per-creator token in the environment or on standard input                            | Empty: the provisioning CLI throws `creator bearer token is required`. Wrong: the creator endpoint rejects availability and legacy confirmation calls.                                                                                       |
| `TRUST_PROXY`                   | `10.231.7.10,10.231.7.12`, the edge's and buyer server's pinned addresses | `10.231.7.10,10.231.7.12`, same                                      | Unset in production: refuses to start. `true`: refused everywhere. `none`: every client is seen as the edge, so one rate-limit bucket is shared and the purchase cookie loses `Secure`.                                                      |
| `NODE_ENV`                      | `production` under `up`; `development` under `check`      | `production`                                                                         | Anything other than exactly `development` or `test`, including unset, keeps the production rule for the allowlist. The proxy requirement still keys off exactly `production`.                                                                |
| `CREATOR_ENDPOINT_ALLOWLIST`    | unset                                                     | unset                                                                                | Set unless `NODE_ENV` is exactly `development` or `test`: refuses to start. A non-empty value permits plain HTTP and loopback or private creator endpoints.                                                                                  |
| `DASHBOARD_ORIGIN`              | `https://<dashboard-host>` or unset, same origin          | `https://<dashboard-host>`                                                           | Unset disables credentialed CORS to the dashboard; a wrong origin blocks the console or allows the wrong one.                                                                                                                               |
| `BUYER_URL`                     | `https://<buyer-host>`                                    | `https://<buyer-host>`                                                               | Checkout returns, ticket links and the creator handoff base name the wrong host. Unset falls back to `DASHBOARD_URL` for ticket links and `CREATOR_API_PUBLIC_URL` for the handoff base.                                                      |
| `BUYER_ORIGIN`                  | `https://<buyer-host>`                                    | `https://<buyer-host>`                                                               | The origin guard and credentialed CORS allow the wrong buyer origin. Unset defaults to `BUYER_URL`'s origin.                                                                                                                                  |
| `ALERT_WEBHOOK_URL`             | unset                                                     | HTTPS operations webhook, or unset                                                   | Unset stores alerts but delivers none. A wrong or non-HTTPS URL drops deliveries with capped backoff.                                                                                                                                        |
| `SMTP_URL`                      | unset                                                     | SMTP URL, or unset                                                                   | Recovery email is sent only when `SMTP_URL` and `SMTP_FROM` are both set. A wrong URL drops every recovery email.                                                                                                                            |
| `SMTP_FROM`                     | unset                                                     | A verified sender address, or unset                                                  | A missing or unverified sender makes the SMTP server reject the message.                                                                                                                                                                     |
| `PLATFORM_WAFFO_MERCHANT_ID` | Waffo test merchant ID, or unset | Waffo prod merchant ID | Empty: plan checkout, plan changes and webhooks stay closed, so creators cannot buy or change plans. Wrong: Waffo rejects signed requests. |
| `PLATFORM_WAFFO_PRIVATE_KEY` | Waffo merchant RSA private key, secret | Waffo merchant RSA private key, secret | Empty: billing stays closed. Wrong: every Waffo API call has an invalid signature. |
| `PLATFORM_WAFFO_WEBHOOK_PUBLIC_KEY` | Waffo platform webhook RSA public key | Waffo platform webhook RSA public key | Empty: billing stays closed. Wrong: every service-plan webhook is refused and plan capacity is never granted. |
| `PLATFORM_WAFFO_STORE_SLUG` | Waffo store slug for staging | Waffo store slug for production | Empty: billing stays closed. Wrong: checkout URLs fail store validation and no checkout opens. |
| `PLATFORM_WAFFO_PRODUCT_STARTER` | Waffo product ID for the Starter plan | Waffo product ID for the Starter plan | Empty: billing stays closed. Wrong: checkout or webhooks refer to the wrong product. |
| `PLATFORM_WAFFO_PRODUCT_BUILDER` | Waffo product ID for the Builder plan | Waffo product ID for the Builder plan | Empty: billing stays closed. Wrong: checkout or webhooks refer to the wrong product. |
| `PLATFORM_WAFFO_PRODUCT_STUDIO` | Waffo product ID for the Studio plan | Waffo product ID for the Studio plan | Empty: billing stays closed. Wrong: checkout or webhooks refer to the wrong product. |
| `PLATFORM_WAFFO_PRODUCT_STUDIO_EXTRA_BLOCK` | Waffo product ID for one Studio extra block | Waffo product ID for one Studio extra block | Empty: billing stays closed. Wrong: an add-block checkout starts the wrong product or is not granted. |
| `PLATFORM_WAFFO_ENVIRONMENT` | `test`, or unset for `prod` | `prod`, or unset for `prod` | Empty means `prod`. Any value other than `test` or `prod` makes billing unavailable. `test` appends `test=true` to checkout URLs and requires webhook events with mode `test`. |
| `OIDC_ISSUER`                   | unset                                                     | OIDC issuer URL, for example `https://accounts.google.com`, set with the client pair | A partial set refuses at startup. All three unset removes the provider from `/auth/providers`; its login and callback paths answer 404. A wrong issuer rejects every sign-in.                                                                |
| `OIDC_CLIENT_ID`                | unset                                                     | OIDC client ID, set with the issuer and secret                                       | A partial set refuses at startup. All three unset removes the provider from `/auth/providers`; its login and callback paths answer 404. A wrong ID fails the token exchange.                                                                 |
| `OIDC_CLIENT_SECRET`            | unset                                                     | OIDC client secret, set with the issuer and ID                                       | A partial set refuses at startup. All three unset removes the provider from `/auth/providers`; its login and callback paths answer 404. A wrong secret fails the token exchange.                                                             |
| `OIDC_LABEL`                    | unset, shows `OIDC`                                       | The button label, for example `Google`                                               | A wrong label misnames the dashboard button. It changes no routing or identity.                                                                                                                                                              |
| `GITHUB_CLIENT_ID`              | unset                                                     | GitHub OAuth app client ID, set with the secret                                      | A partial set refuses at startup. Both unset removes GitHub from `/auth/providers`; `/auth/login/github` and `/auth/github/callback` answer 404. A wrong ID fails every GitHub sign-in at the authorization request.                         |
| `GITHUB_CLIENT_SECRET`          | unset                                                     | GitHub OAuth app client secret, set with the ID                                      | A partial set refuses at startup. Both unset removes GitHub from `/auth/providers`; its login and callback paths answer 404. A wrong secret fails the token exchange, so GitHub sign-in returns `signin_failed`.                             |
| `SESSION_KEY`                   | 32-byte hex generated for staging                         | A different 32-byte hex                                                              | Missing while a provider is complete disables sign-in with one warning naming the variable. A wrong key invalidates every session cookie.                                                                                                    |
| `CREATOR_API_PUBLIC_URL`        | unset                                                     | `https://<api-host>` with the sign-in group                                          | A wrong value registers the wrong redirect URI, so the callback fails. With one provider the redirect URI is `<url>/auth/callback` for OIDC or `<url>/auth/github/callback` for GitHub; with several it is `<url>/auth/<provider>/callback`. It is also the fallback handoff base when `BUYER_URL` is unset. |
| `DASHBOARD_URL`                 | unset                                                     | `https://<dashboard-host>` with the sign-in group                                    | A wrong value sends a signed-in user to the wrong host. It is also the fallback ticket link base when `BUYER_URL` is unset.                                                                                                                  |
| `OPERATOR_TOKEN`                | 32-byte hex generated for staging                         | A different 32-byte hex                                                              | Unset leaves every operator route closed. Reusing the staging token gives staging credentials operator access to production.                                                                                                                 |
| `OPERATOR_ID`                   | `stg-operator`                                            | `prd-operator` or the named operator                                                 | Audit rows name the wrong actor.                                                                                                                                                                                                             |
| `PORT`                          | `3000` Creator API, `3001` Usage API, `3002` buyer server | `3000` Creator API, `3001` Usage API, `3002` buyer server                    | A wrong port makes the edge and healthcheck call nothing; a non-numeric value fails to bind.                                                                                                                                                 |

The staging and production columns describe an env file that a fleet host
renders. The Render target keeps its environment in the provider instead, so it
is the one place where a value differs: `DASHBOARD_ORIGIN`,
`CREATOR_API_PUBLIC_URL` and `DASHBOARD_URL` all name the static dashboard
site's origin, because the static host proxies `/v1/*` and `/auth/*` there.
`BUYER_URL` and `BUYER_ORIGIN` name the buyer site's origin, because the buyer
server proxies its public API paths same-origin. The Render buyer service sets
`CREATOR_API_UPSTREAM` to the Creator API's public origin, as the Cloudflare
Pages project will after the later cutover; the Cloudflare Pages project may
also set `HB_VERSION` and `HB_COMMIT` from the deployed commit. See [Buyer site
hosting](#buyer-site-hosting) and [The dashboard is the one artifact Render
builds](#the-dashboard-is-the-one-artifact-render-builds).

Deployment and build inputs (`compose.yaml`, `Caddyfile`, `scripts/stack.sh`,
`scripts/stg.sh`, `apps/dashboard/vite.config.ts`, `apps/buyer/vite.config.ts`,
`apps/buyer/src/server/index.ts`):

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
| `CREATOR_API_UPSTREAM`    | `http://creator-api:3000`                                 | `https://<creator-api-host>` on Render/Pages; unset uses the compose service | A wrong upstream makes the edge, buyer server or Pages Function reach nothing and buyer API calls answer 502 or 504. The Render buyer service and later Pages project set it to the Creator API's public host. |
| `USAGE_API_UPSTREAM`      | unset, the edge uses the compose service name             | unset, same                                                           | Usage and entitlement routes return 502.                                                                                                                                          |
| `BUYER_HOST`              | `buyer.localhost`                                         | `buyer.<domain>`                                                      | The local edge does not match the buyer host and serves the dashboard instead. Production uses the buyer site hostname (the Render buyer service now, Cloudflare Pages later). |
| `BUYER_UPSTREAM`          | `buyer:3002`                                              | `buyer:3002`                                                          | The local buyer host route reaches nothing. The buyer server proxies `/v1/public/*` and paid notices.                                                                              |
| `DASHBOARD_ROOT`          | unset, the edge image serves `/srv/dashboard`             | unset, same                                                           | The edge serves 404s instead of the dashboard.                                                                                                                                    |
| `HB_ENV_FILE`             | `~/.local/state/flea-market/stg.env`                      | `/etc/flea-market/prd.env`                                            | `up` reads the wrong source file. `stack.sh` falls back to `deploy/env/local.example.env` when neither the flag nor this variable is set.                                         |
| `HB_STG_STATE`            | `~/.local/state/flea-market/stg`                          | not used                                                              | `down` cannot find the derived runtime environment file, so it is left behind.                                                                                                    |
| `HB_VERSION`              | Baked into the image by the release; unset in development | Baked into the image by the release; set on the Pages project        | `GET /version` answers `null`, and the deploy job's commit check fails: a rollout cannot be proved, so it is refused.                                                             |
| `HB_COMMIT`               | Baked into the image by the release; unset in development | Baked into the image by the release; set on the Pages project        | Same: the rollout poll cannot tell the new container or Pages build from the old one, which is exactly how `v0.0.12` shipped while the fleet kept serving `v0.0.11`.             |
| `VITE_CREATOR_API_URL`    | unset, same origin                                        | unset, same origin                                                    | The dashboard calls the wrong API origin or breaks same-origin routing. The buyer bundle always calls its own host.                                                                |
| `VITE_SUPPORT_URL`        | unset, the warning has no `Contact support` link          | unset, the warning has no `Contact support` link                      | Baked into the bundle at build. Unset omits the link; a wrong URL sends a blocked seller nowhere.                                                                                 |
| `CREATOR_API_PROXY`       | unset, Vite dev server default                            | unset, not part of a deployment                                       | The dashboard or buyer Vite dev server proxies to the wrong port.                                                                                                                 |

Local smoke and test scripts (`scripts/buyer-smoke.mjs`, `scripts/load.mjs`,
`scripts/stg-fixtures.mjs`, `apps/fake-creator`, `apps/fake-buyer`,
`scripts/creator-contract.mjs`, `deploy/creator-test/compose.yaml`):

| Variable                     | Staging (`deploy/env/staging.env`)                                                                        | Production (`/etc/flea-market/prd.env`) | If wrong                                                                                                |
| ---------------------------- | --------------------------------------------------------------------------------------------------------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `BASE_URL`                   | Set to the edge URL for a run                                                                             | not used                                | The smoke or load check targets the wrong host.                                                         |
| `USAGE_BASE_URL`             | Set to the edge URL for a run; for the fake creator's `/use` page, the origin that proxies `/v1/usage/*`   | not used                                | The metering phase or the fake creator's use face targets the wrong host.                              |
| `FAKE_PORT`                  | Fake creator port, default `4100`                                                                         | not used                                | The smoke check reaches nothing or the wrong process.                                                   |
| `HOST`                       | Fake creator bind address; unset means `127.0.0.1`, and `deploy/creator-test/compose.yaml` sets `0.0.0.0` | not used                                | The loopback default answers only inside the container, so a published port reaches nothing.            |
| `HUMMINGBIRD_API_TOKEN`     | Fake creator fault and report face bearer, and the token its checkout and use faces present to the platform; unset outside production means `dev-api-token` | not used | The fake rejects the request with 401; unset in production refuses those calls. |
| `HUMMINGBIRD_SERVICE_SECRET` | Fake creator creator face bearer, contract-check bearer and operator-path attach bearer; unset outside production means `dev-service-secret` | not used | Availability answers 401 and the offer shows the seller's service is not answering; unset in production answers 401. |
| `FAKE_USAGE_OPERATION`       | Fake creator use face: the plan operation its `/use` page charges; unset means `answer`                   | not used                                | The Usage API denies the operation, or the fake charges a different plan operation than expected.        |
| `CREATOR_ENDPOINT`           | Contract-check creator origin                                                                             | not used                                | The contract check calls the wrong endpoint.                                                            |
| `PRODUCT_REF`                | Contract-check product reference                                                                          | not used                                | The contract check asks availability for an unknown product.                                           |
| `HUMMINGBIRD_API_TOKEN`                | Load-check API token                                                                                | not used                                | The load check receives 401.                                                                            |
| `ENTITLEMENT_ID`             | Load-check entitlement ID                                                                                 | not used                                | The load check spends against nothing.                                                                  |
| `ACCESS_SECRET`              | Load-check access secret                                                                                  | not used                                | Every hold call is denied.                                                                              |
| `OPERATION`                  | Load-check operation, default `call`                                                                      | not used                                | The plan may not price the named operation.                                                             |
| `UNITS`                      | Load-check units held per request, default `1`                                                            | not used                                | The hold asks for a block the entitlement cannot cover, or the run holds fewer units than intended.       |
| `REQUESTS`                   | Load-check request count, default `200`                                                                   | not used                                | The measurement is too small to mean anything.                                                          |
| `CONCURRENCY`                | Load-check concurrency, default `50`                                                                      | not used                                | The measurement does not reach the intended load.                                                       |
| `PADDLE_NOTIFICATION_SECRET` | Fake creator checkout face: the secret Paddle signs its notice with                                       | not used                                | The fake cannot verify the signed notice, so the checkout face stays closed and no paid notice is sent. |
| `HUMMINGBIRD_PLATFORM`       | Fake creator checkout face: the platform whose links it completes, `development`, `staging` or `production`; unset means `development` | `production` for a production sale | The paid notice and the buyer's return go to the wrong platform, and the sale never completes.          |
| `FAKE_ALLOWED_PLATFORM_ORIGINS` | Fake creator checkout face: extra handoff origins it may finish on, comma separated                     | Same as the platform base URL           | A handoff from the platform that made the sale is ignored, so the buyer returns to the configured platform instead. |
| `FAKE_CHECKOUT_URL`          | Staging fixture: the fake creator's `/checkout` page, saved as Provider checkout in both mode configs     | not used                                | The mode configs have no checkout page, so the buyer lands on the platform purchase page and pays nothing. |
| `JOURNAL_DIR`                | `var/runs` for the demo                                                                                   | not used                                | The fake buyer writes its journal somewhere the demo does not print.                                    |
| `SMOKE_TOKEN`                | A random value of at least 16 characters on the smoke page service                                        | not used                                | Every run is refused, or a weak value makes the page a public trigger.                                  |
| `SMOKE_REQUEST_TIMEOUT_MS`   | `75000`                                                                                                   | not used                                | A cold service takes longer than the timeout, so the wake fails the run.                                |

<!-- env-matrix:end -->

Variables read only by tests (for example `DASHBOARD_TEST_CHROMIUM`) are not
part of a promoted run and are not listed here.

The Creator API refuses a mixed environment at startup: a
`CREATOR_ENDPOINT_ALLOWLIST` outside `NODE_ENV=development` and
`NODE_ENV=test`, a partial set of `OIDC_ISSUER`,
`OIDC_CLIENT_ID` and `OIDC_CLIENT_SECRET`, and a partial set of
`GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` each stop the process before an
adapter is built. The error names the variable, the stated mode and the reason.
A successful start writes one line naming the mode and the active relaxations.

The project names the creator's own hosted checkout page in its optional
`checkout_url`, shared by every offer in that project. When it is unset,
checkout sends the buyer to the platform purchase page. The platform stores the
item's provider name and acknowledged
price link, and no provider API key, webhook secret, provider account id or
read key. Checkout appends the order, amount and checkout key to that page. The
provider notifies the creator service, not the platform: the creator verifies
the notice with its own notification secret, converts it in its own service and
sends the paid notice with its API token. The platform accepts no
provider webhook and stores no provider credential. The paid notice must
carry the order's checkout key, so a notice for one order cannot complete
another.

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
key in the same transaction as the creator, identity mapping and API token; the audit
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
`creator-provision creator <creator-id> <actor-id> <project-id> <endpoint-url>`.
The bearer token comes from `HUMMINGBIRD_SERVICE_SECRET` or standard input. The
command attaches a creator endpoint and carries no provider credential. With
the API reachable, prefer the operator route in
[Connection provisioning](#connection-provisioning); the CLI is for a direct
database run.

## Background work

The Creator API runs a 30-second sweep in-process: unpaid-order expiry after
the 30-minute payment window, legacy confirmation retries, alert delivery,
coupon release, and deletion of recovery data older than 30 days. The sweep is
idempotent, so several replicas may run it. Expiry marks due pending platform
checkouts `expired` and writes one `payment_window_closed` audit row per order;
it makes no creator call, sends no alert and releases no capacity. The Usage API has no
in-process scheduler. Open holds also expire inside every ledger transaction,
which covers all normal traffic; the scheduled sweep below releases budget on
entitlements that get no traffic, and deletes `run_event` rows past their
retention period.

### Expiring open holds

`<expire-holds>` releases every open `budget_hold` whose `expires_at` has
passed and returns its units to the entitlement budget. Without it, an expired
hold on an idle entitlement keeps its units and the creator's next `hold`
is denied. Run it on a timer; two hosts may run it at the same time, and a
repeated run releases nothing. On the Render target the timer is
`.github/workflows/sweep-stg.yml`, described under
[A target with a control plane](#a-target-with-a-control-plane).

systemd, one run per minute:

```ini
# /etc/systemd/system/hummingbird-expire-holds.service
[Unit]
Description=Release expired Hummingbird budget holds

[Service]
Type=oneshot
Environment=DATABASE_URL=postgresql://user:password@host/flea
ExecStart=/nix/store/...-expire-holds/bin/expire-holds
```

```ini
# /etc/systemd/system/hummingbird-expire-holds.timer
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
systemctl enable --now hummingbird-expire-holds.timer
```

Equivalent cron line:

```cron
* * * * * DATABASE_URL=postgresql://user:password@host/flea /nix/store/...-expire-holds/bin/expire-holds >>/var/log/hummingbird-expire-holds.log 2>&1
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
removal is a direct database change. API tokens are revoked with the
operator API token route.

## Sign-in cookie rename

The dashboard cookies are `hb_session`, `hb_oidc` and `hb_github`. They were
`fm_session`, `fm_oidc` and `fm_github`; sign-in now sets only the new names.

For one release the Creator API still reads the old name when the new one is
absent and clears both names on logout (`legacyCookieNames` in
`apps/creator-api/src/cookies.ts`), so a session or a sign-in started before
the rename keeps working. During that release the dashboard shows the
`SignInNotice` message in the signed-in creator's top-bar Messages menu. The
next release removes the fallback and asks every creator to sign in once;
deploy that removal only after the message has run for a release, because the
message is the notice that makes the one-time sign-out acceptable.

## Purchase cookie rename

The buyer purchase cookie is `hb_purchase`; it was `fm_purchase`. The API
writes only `hb_purchase` and reads both names, merging their handles newest
first, so a browser that still holds an `fm_purchase` cookie keeps its purchase
list. A status or list read that resolves a valid handle writes the list under
`hb_purchase` and clears `fm_purchase` at `/v1/public` and the legacy
`/v1/public/purchase` path. When every handle is stale, the status and list
routes clear both names at both paths. A pre-list single-handle cookie is
still read as one handle and migrated the same way. Buyers have no account or
sign-in, so there is no notice or sign-out. Keep the `hb_purchase` entry in
`legacyCookieNames` (`apps/creator-api/src/cookies.ts`) for at least 30 days
after deploy, then remove it once existing purchase cookies have expired.

## API token and entitlement revocation

Neither API caches API tokens, entitlement state or access secrets. Every
usage request reads the API token from `creator_key` with `revoked_at IS NULL`, and
every ledger transaction reads the entitlement's `revoked_at`, `expires_at` and
access-secret hash under a row lock. A revocation takes effect on the next
request. Revoke an API token with
the operator API token route. Revoke an entitlement with the operator route:

```
POST /v1/operator/entitlements/<entitlement-id>/revoke
Authorization: Bearer <OPERATOR_TOKEN>
```

The route sets `revoked_at`, purges the stored access-secret hash, and appends
an audit row with before and after state. It is idempotent. Every
`POST /v1/usage/hold` call must present the entitlement's access secret;
a missing, mismatched, revoked or purged secret is denied. A hold taken before
revocation still settles or releases, and the TTL sweep still expires open
holds.

### Usage hold order and error codes

The ledger decides a hold call in one transaction, in this order. Each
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

The operator plane attaches a creator endpoint. Provider checkout pages are
project settings: a project's optional HTTPS `checkout_url` names the creator's
hosted checkout page for every offer in the project, and checkout falls back to
the platform purchase page when it is unset. Migration `0042_project_checkout_url`
backfills each project from its newest non-null plan-version `checkout_url`
(latest `created_at`, then highest `version`, then `id`), leaves the immutable
plan versions unchanged, and checkout reads only the project URL. The creator's service receives its provider's webhook, verifies it
with its own notification secret, and posts the paid notice with its creator
credentials.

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

The route writes the same `operator_connection_audit` row the provisioning CLI
writes. On staging, with an operator token and the API reachable, provisioning a
creator connection no longer needs SQL or a database shell.

The dashboard's `Test` action asks the platform to test every call it makes for
the project:

```
POST /v1/connections/<connection-id>/test?project_id=<project-id>
Authorization: Bearer <API token or session cookie>
```

The platform sends `{"product_ref":"probe", ...active mode context}` to
`POST <endpoint>/v1/availability` (or the active mode's `service_url` override)
with the stored bearer, and sends one GET to each checkout URL where Provider
checkout is enabled. The checkout GET is built by the same handoff helper as a
buyer checkout with fixed fake probe values and that mode's stored params, so
it carries the same query parameter names and encoding (`order_id`,
`creator_id`, `checkout_key`, `amount_minor`, `currency`,
`custom_data[order_id]`, `custom_data[checkout_nonce]`,
`custom_data[creator_id]`, `mode`, `offer_id`, `offer_slug`, `offer_name`,
`plan_version_id`, `quota`, `quota_unit`, `validity_seconds`, `params` as the
JSON of that mode's stored params and `platform_base_url` when set). Every
call uses the same guard, resolution, 5-second deadline and response cap as an
offer load. It answers
`200 {"checks": [...]}` with one plain passed or failed result per call:
availability outcomes `available`, `unavailable`, `not_answering`,
`service_secret_rejected`, `wrong_status` or `invalid_response`; checkout
outcomes `answered`, `wrong_status` or `not_answering`. Each failed check
carries a plain `diagnosis`, an optional sanitized `serviceMessage` from the
bounded response body (query values, Authorization headers and secret-looking
values removed) and, for no answer, a `cause` (`timeout`, `dns`, `connection`,
`tls`, `unsafe_host` or `unknown`). A checkout 2xx/3xx passes with outcome
`answered`; a 4xx about missing order details or missing, invalid or unknown
parameters fails with outcome `wrong_status` and a diagnosis to check how the
page reads the query parameters; a 4xx that clearly rejects only the test order
(for example order not found or does not exist) passes with outcome `answered`
and a message that the page read the handoff and rejected only the fake test
order; 401/403 fails as a login wall; a 404 without test-order meaning fails as
no checkout page; 5xx fails as a server error. A failed check is reported in
`checks`, not as an HTTP error. Test writes nothing. The
save-time probe refuses a 401 or 403 with `422 service_secret_rejected` and
message `service secret rejected`; any other HTTP answer is reachable.

## Creator endpoint contract

The platform calls one route on the creator endpoint configured for a creator
connection. Paths are relative to that endpoint:

| Route                  | Request         | Response                                        |
| ---------------------- | --------------- | ----------------------------------------------- |
| `POST v1/availability` | `{product_ref}` | `{available: true}` or `{available: false, reason?}` |

The platform asks on each offer page load with no cache. Any timeout, transport
error, non-2xx answer or invalid body means the offer is not available with the
reason `the seller's service is not answering`. The optional `reason` is shown
to the buyer and is at most 200 characters. The reachability probe uses the
same route with `product_ref: "probe"`; a 401 or 403 answer refuses the save.

Public checkout and Direct sale tickets make no reservation. `POST
v1/availability` is the only creator check for the ticket-link path, made on
each offer page load; ticket mint, redeem, claim code and integration links
make no creator call. Legacy reservation calls (`POST v1/reservations` and
`POST v1/reservations/confirm`) remain only for already-recorded
`pending_confirmation` orders.

Before an item is published on a new creator connection, run the contract
check against a test product on that endpoint:

```bash
CREATOR_ENDPOINT=https://creator.example/api \
HUMMINGBIRD_SERVICE_SECRET=<the connection's service secret> \
PRODUCT_REF=<product-ref> \
bun scripts/creator-contract.mjs
```

The check calls availability for the product and for the `probe` sentinel and
exits non-zero on any contract breach.
The check itself is covered by
`packages/providers/src/creator-contract-check.test.ts`, which runs in
`bun run check`: a reference endpoint that answers availability must pass, and one
that returns a malformed availability answer must fail. `apps/fake-creator`
passes the same check; the local smoke check below uses it for the whole buyer
path.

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

- `build` builds the five platform images from the flake for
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
independent of where. Five roles: `creator-api`, `usage-api` and `buyer` are
web roles, each stating its port and that readiness is proved by `/readyz`;
`jobs` is one task role whose three commands run and exit; `edge` is a proxy,
marked optional, for a target that does not route traffic itself.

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
the fleet: three web services for the three web roles, on the free plan, a
static site for the dashboard, a fixture service for the fake creator, and
nothing else. There is no database, because staging's database is Neon; there
is no `edge`, because the platform terminates TLS and routes; and there are no
task services, because Render's cron services are paid-only.
`deploy/targets/stg/adapter` says `render`, which is how the renderer knows not
to produce an env file for it — a file no process on that target would read.

The static site is not a role. The `edge` role's job — routing, plus serving
the dashboard build — splits on this target. The platform terminates TLS and
routes to each service's own host; the static host serves the dashboard build
and proxies the API paths for the console, so its browser never leaves the
dashboard's origin. The buyer site runs as the `buyer` image on Render: its server serves the
static build, health routes and proxies `/v1/public/*` and
`POST /v1/orders/<id>/paid-notice` to the Creator API same-origin, so the
purchase cookie stays first-party there. Cloudflare Pages with one small Pages
Function is the planned later host for the same build and proxy. The static
dashboard host runs no process of ours, so the contract's rule (a target may not
add a process the file does not name) is intact.

The API rewrites are what make console sign-in work. `onrender.com` is on the
public suffix list, so `flea-market-dashboard.onrender.com` and
`flea-market-creator-api-sg.onrender.com` are different sites: a cookie the API
sets on its own host is third-party to the dashboard, and a mobile browser
withholds it, so the redirect back from Google lands on the login page again.
Five ordered rewrites fix this with no application change. `/v1/usage/*` and
`/v1/entitlements/*` go to the Usage API, `/v1/*` and `/auth/*` to the Creator
API, and `/*` falls back to `index.html`. Each destination repeats its source
prefix, because `*` carries only the part after the prefix. The bundle names no
API base (`VITE_CREATOR_API_URL` is unset), so it calls those same-origin paths.
The `hb_oidc`, `hb_session` and `hb_github` cookies are then first-party to the
browser, which stores them. The buyer site's server proxy (later the Pages Function) keeps the public
purchase cookie first-party on the buyer site instead.

Render does not document whether an external rewrite returns the upstream's
`Set-Cookie` response header. Sign-in depends on it, so verify it after the
first deploy of the routes, before calling the site fixed:

```bash
curl -si https://flea-market-dashboard.onrender.com/auth/login/oidc | grep -i set-cookie
```

A 302 to Google with `hb_oidc=…` means the header passes through. No
`Set-Cookie` means it does not, and the routes must be reverted: the session
would still never reach the browser.

**The fake creator is a fixture, not a role.** It stands in for the buyer path's
counterparty — availability, the checkout page — so the path can be exercised
by hand with no laptop awake, no tunnel, and no re-attach after every restart. Three properties keep that honest:

- It is **built from this repository**, not pulled as an image. A test double is
  not a released artifact, so no tag points at one and no release smoke-tests
  one.
- Its probe is **liveness** (`/health`), not readiness. It holds no database,
  and waking it cheaply is the whole point: a free service stops after 15 idle
  minutes, and its cold start is **longer than the creator client's 5-second
  deadline** (`creator-http.ts`), which is not configurable and is not meant to
  be. Measured on staging: 24 s from sleep, 2.7 s warm. So the first creator
  call after any idle period fails by timeout, and the offer page shows
  `the seller's service is not answering` while the fixture's own log shows no
  request at all — the platform gave up before the request arrived. Begin a
  manual test with one `GET /health`; calls that follow then answer in seconds.
  Nothing is wrong with the platform when this happens, and nothing should be
  relaxed to hide it: a real creator service is warm.
- Its **creator face is availability only**. `POST /v1/availability` answers
  `{available: true}` for any `product_ref`, including `probe`, and retired
  metadata and reservation paths answer 404. Its bearer is the connection's
  service secret, `HUMMINGBIRD_SERVICE_SECRET`, not the creator's API token.
  There is no capacity variable to set.
- Its **fault face is always on, behind the API token**. Every `/fake` route
  requires `Authorization: Bearer <HUMMINGBIRD_API_TOKEN>`; a wrong or missing
  bearer answers 401 without saying whether a token is set. A public host is safe
  because the token is a secret, not because the routes are absent.
- Its **checkout face completes the buyer path**. A project's mode config names
  `<fake>/checkout` as its Provider checkout page for every offer in that mode;
  the page renders the order from the handoff link. Pay builds a Paddle
  `transaction.completed` notice and signs it with
  `PADDLE_NOTIFICATION_SECRET`; the fake verifies that signature, converts the
  event, and posts the paid notice to the platform with
  `HUMMINGBIRD_API_TOKEN`. The platform never receives a Paddle event. No money
  moves.
  The face is off unless both values are set. `HUMMINGBIRD_PLATFORM` names the
  platform: `production` or `staging` (the deployed buyer site host) or
  `development`
  (`http://buyer.localhost:8080`, the default). A Pay uses the handoff's
  `platform_base_url` instead when its origin is the platform's own or one named
  in `FAKE_ALLOWED_PLATFORM_ORIGINS`; any other origin is ignored, so a crafted
  checkout link cannot make the fake send the API token to a stranger. The
  buyer returns to the chosen origin's `/purchase`, where the purchase cookie
  lives. Inside a container `127.0.0.1` is the container itself, so a local run
  of this face belongs on the host. The fake never shows or logs a secret or the
  checkout key; one line per Pay names the order id, the target host and the
  outcome. `scripts/stg-fixtures.mjs` with `FAKE_CHECKOUT_URL` saves that page
  as Provider checkout in both mode configs.

Attach the service URL to a creator once, with the service's
`HUMMINGBIRD_SERVICE_SECRET` as the endpoint bearer. The platform generates
that secret when the connection is created or regenerated and shows it once;
it is separate from the API token the service holds for the fault face and
its outbound calls. Once attached the endpoint stays attached: a stable host is
the reason this exists, since a quick tunnel's host changes every run. Instance
hours accrue only while it is awake, so the cost of this fixture is the time
you spend testing, not the month.

The free plan is its own shape rather than the paid one with a smaller bill:

- A workspace gets 750 instance hours a month and a month is about 744, so one
  service can stay awake. `creator-api` awake all month leaves roughly 6 hours
  for the other services, so `usage-api`, `buyer` and the fixture fit only
  while they are mostly idle.
- A free service stops after 15 idle minutes and takes about a minute to wake.
  A cold start is part of the request budget, not a defect.
- The buyer service is a third image instance, and the fake creator is a fourth
  service. They are affordable only because they sleep: a few hours of manual
  testing a day is tens of hours a month. The buyer service is the current
  staging buyer host; Cloudflare Pages will serve the buyer site without a
  Render instance after the planned cutover. A schedule that pings one service
  would hold 730 hours by itself and suspend the workspace.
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
`hummingbird-jobs:stg` image, which `promote.yml` moves with the three web
services, so the sweep is the same release staging serves; it reaches Neon with
`DATABASE_URL` from the `stg` environment secret `STG_DATABASE_URL`. That is the
one copy of the database URL outside the services — `deploy-render.yml` still
holds none. Without the sweep, budget decisions stay correct: `hold`,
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
URLs that name this deployment and do not exist until the first deploy does.
Render asks for them when the blueprint is created — after that they live under
**Service → Environment** — and they come from the deployment's secret store,
the same source `scripts/render-env.sh` reads on a compose host. The buyer site
host is the Render buyer service's hostname now (the Cloudflare Pages custom
domain after the planned cutover), so `BUYER_URL`, `BUYER_ORIGIN` and the fake
creator's `FAKE_ALLOWED_PLATFORM_ORIGINS` are committed `value` entries.

No creator-sale provider credential is in this inventory: the platform stores
none. The creator service holds its own provider notification secret and
verifies its own webhook. The platform's Waffo service-plan credentials are the
`PLATFORM_WAFFO_*` entries above and are entered in the dashboard with
`sync: false`.

What must exist before the first deploy, once per workspace:

| thing                        | where                                                      |
| ---------------------------- | ---------------------------------------------------------- |
| blueprint sync               | Render, from this repository                               |
| GHCR credential named `ghcr` | Render workspace — required while the packages are private |
| `RENDER_HOOK_CREATOR_API`    | GitHub environment `stg`, secret — the hook URL            |
| `RENDER_HOOK_USAGE_API`      | GitHub environment `stg`, secret — the hook URL            |
| `RENDER_HOOK_BUYER`          | GitHub environment `stg`, secret — the hook URL            |
| `RENDER_HOOK_DASHBOARD`      | GitHub environment `stg`, secret — the hook URL            |
| `RENDER_READY_URL`           | environment `stg` variable, the creator API's URL          |
| `RENDER_BUYER_URL`           | environment `stg` variable, the buyer service's URL |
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

That run re-points `:stg` for all five images, then its deploy job refuses
because no hook exists yet. The refusal is the expected end of the first run,
and the tag is left in place. Sync the blueprint next, copy each service's
deploy hook from its Settings page into the four hook secrets above, and every
promote after that deploys.

A deploy hook is a secret: it authorises a deploy with no other authentication,
so it belongs in the `stg` environment and is regenerated from the dashboard if
it ever leaks. `RENDER_READY_URL` is what proves a deploy: `deploy-render.yml`
polls `<url>/readyz` for eight minutes and fails the run if it never answers
200, because a hook only reports that the request was accepted. A free instance
has to wake, and the window allows for it.

### The dashboard is the one artifact Render builds

The dashboard is a static site in the same blueprint. It is not an instance, so
it costs no instance hours — which keeps the fleet to five services in a
750-hour workspace — and it is the one artifact here whose bytes a release did
not smoke. The images (including the buyer image) are built once by Nix and
deployed by digest; the static site is built by Render on every deploy, from the
same lockfile. The dashboard bundle imports `@hummingbird/buyer-ui/storefront`,
which resolves to buyer-ui's built `dist`, so the dashboard build needs
buyer-ui built first (after contracts); the dashboard's own `build` script runs
that prerequisite. `bun run check` builds the same app on every push, so a broken build
never reaches Render, but the bytes are not the ones a release produced.
Recording the exception is the point: the alternative is a fourth image
instance, which the free plan cannot run.

The deploy workflow owns it too. It holds its own hook,
`RENDER_HOOK_DASHBOARD`, and `deploy-render.yml` POSTs it after the three image
services with no `imgURL`: a static site has no image digest, so the deploy
builds `master` from the same commit CI just verified. The blueprint still sets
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
release, so a fleet without the secret still deploys the four platform roles.
A hook that answers other than 2xx is an error, because a stale service id or
key would otherwise look like a successful deploy.

The console site is same-origin with the API, and the buyer site is same-origin
with its public API proxy, so these values have to agree, or the pages load and
then fail silently:

| value                             | lives in                           | names                                       |
| --------------------------------- | ---------------------------------- | ------------------------------------------- |
| `DASHBOARD_ORIGIN`                | creator API env, `sync: false`     | the static site's origin exactly            |
| `CREATOR_API_PUBLIC_URL`          | creator API env, `sync: false`     | the static site's origin                    |
| `DASHBOARD_URL`                   | creator API env, `sync: false`     | the static site's origin                    |
| `BUYER_URL`                       | creator API env, blueprint `value` | the buyer site's origin                     |
| `BUYER_ORIGIN`                    | creator API env, blueprint `value` | the buyer site's origin                     |
| `CREATOR_API_UPSTREAM`            | buyer service env (Render); Pages bindings later | the Creator API's public origin   |
| `VITE_CREATOR_API_URL`            | nowhere; the bundle calls the site | the API paths the console's rewrites proxy  |

`CREATOR_API_PUBLIC_URL` sets the OAuth redirect base, so the callback
registered with Google is `<site>/auth/callback` — the dashboard's host, not the
API's. Register both while moving an existing deployment: the old API-host
callback still works until the new one is verified, and removing it early only
breaks sign-in. `DASHBOARD_ORIGIN` stays set even though the browser is
same-origin: the API's `Host` is still its own host under the proxy, so the
origin guard's same-host check does not match and the named origin is what
allows the request. The session cookie therefore stays `SameSite=None; Secure`,
which is correct and now first-party.

The static site renders the console bundle and the buyer service renders the
buyer bundle (Cloudflare Pages is the planned later host). The creator's API
token never reaches the browser. A changed console setting needs a site rebuild,
not a service restart.

`VITE_SUPPORT_URL` is optional. Set it to the support page's URL and the
payment warning shows a `Contact support` link; leave it unset and the link is
omitted.

The creator's checkout page takes the payment; the platform renders no payment
form and loads no provider script. When the creator returns the buyer to
`<buyer-host>/purchase`, the page shows the order status and, once the paid
notice arrives, the claim code.

A dashboard on a different origin than the API remains a supported shape in the
code: the session cookie switches to `SameSite=None` when `DASHBOARD_ORIGIN`
names an origin other than the API's own, and the API allows exactly that origin.
Staging does not use it, because `SameSite=None` is not enough on mobile: Safari
blocks third-party cookies by default, and sign-in silently returns to the login
page. Same-origin, either through the static host's rewrites or through one host
serving both, is the shape that works on a phone. The buyer site meets the same
rule through its buyer server proxy on Render (later the Cloudflare Pages
Function), so the purchase cookie stays first-party there.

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
| Public hostnames, checkout URLs | `127.0.0.1` and `buyer.localhost`        | the dashboard and buyer tunnel hosts   |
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
env file, check the variables a run needs, and print the public edge.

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
   # DASHBOARD_ORIGIN, DASHBOARD_URL, BUYER_URL, BUYER_ORIGIN, BUYER_HOST,
   # CLOUDFLARE_TUNNEL_TOKEN,
   # COMMERCE_ENCRYPTION_KEY, PURCHASE_HANDLE_KEY, SESSION_KEY, OPERATOR_TOKEN
   ```

   The default path is not under `/tmp`: the OS empties that directory, and a
   missing environment file is a stack that cannot start after a reboot.

   `up` reads `HB_ENV_FILE` (default `~/.local/state/flea-market/stg.env`). It
   refuses a file that is readable by group or others, a line that is not
   `KEY=VALUE`, a file that does not set `HB_PROFILE=tunnel`, and it names
   every missing variable. It never prints a value.

2. Create the named tunnel in the Cloudflare dashboard, point its public
   hostnames for the API and dashboard at `http://edge:8080` (the compose
   service name, reachable on the compose network), and put the tunnel token in
   `CLOUDFLARE_TUNNEL_TOKEN`. The edge routes a local buyer host by its
   `Host` header, so set `BUYER_HOST` to that local buyer hostname; the
   production buyer hostname points at the Render buyer service now and
   Cloudflare Pages after the planned cutover. The tunnel
   is a container in the stack, so there is nothing to start beside it. Set
   `CREATOR_API_PUBLIC_URL`, `DASHBOARD_URL`, `DASHBOARD_ORIGIN`, `BUYER_URL`
   and `BUYER_ORIGIN` to the matching public hosts.

3. Build and start. `up` refuses a missing variable from the set it needs and
   starts the stack with the source file itself; no value is printed:

   ```bash
   nix run .#stg -- up
   ```

   It prints the public hostname and the env file path. `HB_STG_STATE` names
   where an older release left a derived runtime env file; `down` removes such
   a file when it finds one.

4. Configure the platform Waffo webhook destination at
   `https://<creator-api-host>/v1/billing/waffo/webhook` and set the
   `PLATFORM_WAFFO_*` values in the env file. There is no creator-sale provider
   notification destination to re-point on the platform: configure creator-sale
   provider destinations in each creator's service, not here. That service
   verifies its own event and posts the paid notice with its API token.

5. Prepare the staging fixture with `scripts/stg-fixtures.mjs`; see
   [Staging money-path fixture](#staging-money-path-fixture).

6. Stop the stack when finished:

   ```bash
   nix run .#stg -- down
   ```

   `down` runs `scripts/stack.sh down`; it also removes a derived runtime
   environment file left by an older release.

Two limits to know. The edge publishes its port on the host, so on a shared
network it is reachable from other hosts; use a firewall or a trusted network.
The APIs and buyer server publish nothing. `check` states
`NODE_ENV=development` because it uses the stack's compose postgres and the
dashboard and buyer origins on loopback; every mode except `development` and `test` refuses the creator
endpoint allowlist. `up` runs in production mode and sets no allowlist.

### Logs

`scripts/stack.sh logs [--follow] [service...]` reads the containers' output;
that is the only place a service writes now. There are no per-process log files
beside a checkout.

Compose gives every service the `json-file` driver with `max-size: 10m` and
`max-file: 5`, so a container rotates its own output and holds at most five
10 MB files. That bound is smaller than the 14 days `NFR-28` states,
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
the tail of each process log when it fails. The dashboard and buyer page
builds are static files and no smoke step reads them, so the wrapper does not
start the dashboard or buyer server.

This is a test fixture on the host, not a deploy path. It runs the built
binaries directly so the money path can be driven without a container build.
What a host deploys is `scripts/stack.sh`; the fixture and the stack share the
same code, images and env file shape.

A green run proves:

- the creator endpoint is reached over loopback and availability is checked on
  each public offer load;
- the item is published with its saved display metadata and readable on the
  public buyer route;
- checkout writes a 30-minute payment window with no creator call and hands the
  buyer to the creator checkout page;
- the creator's paid notice is accepted inside the window, the order becomes
  `paid` and `fulfilled` at once, and exactly one claim code exists for it;
- repeating the same paid notice changes nothing: it is reported as a
  duplicate, the purchase status is unchanged and no second claim is issued;
- the claim code redeems into exactly one active entitlement carrying the plan
  budget, with an access secret, and a second redemption is refused with 409;
- the Usage API denies an operation that costs more than the remaining budget
  without changing it, allows an operation that holds the whole budget, settles
  less than the hold and returns the difference, and returns the full amount of
  a fresh hold on release.

No real creator endpoint or provider account is needed for this. The wrapper
runs `apps/fake-creator` as the creator endpoint and checkout page, and
`scripts/buyer-smoke.mjs` holds the API token in memory to send the paid
notice. No provider webhook secret is set anywhere.

To drive the same phases by hand, start the pieces yourself.
`apps/fake-creator` answers the creator endpoint contract and serves the fake
checkout and use pages on the loopback interface:

```bash
PORT=4100 HUMMINGBIRD_API_TOKEN=dev-api-token \
  HUMMINGBIRD_SERVICE_SECRET=dev-service-secret \
  USAGE_BASE_URL=http://127.0.0.1:3001 bun apps/fake-creator/dist/index.js   # 127.0.0.1:4100
```

The use page is at `/use`; the buyer's use link puts the access secret in the
`hb_use` query parameter, which the fake creator's server reads on the request
and validates with the Usage API. Leave `USAGE_BASE_URL` unset and `/use`
answers 404.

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
bun run build
cat > /tmp/local.env <<'ENV'
NODE_ENV=development
DATABASE_URL=postgresql://postgres@127.0.0.1:5432/flea
COMMERCE_ENCRYPTION_KEY=<64 hex characters>
PURCHASE_HANDLE_KEY_VERSION=1
PURCHASE_HANDLE_KEY=<64 hex characters>
OPERATOR_TOKEN=dev-operator
TRUST_PROXY=none
CREATOR_ENDPOINT_ALLOWLIST=http://127.0.0.1:4100
PORT=3000
ENV
set -a; . /tmp/local.env; set +a
bun apps/creator-api/dist/index.js
```

Start the API in a third terminal, or send it to the background, so the smoke
check runs against it.

Then start the Usage API against the same database, because the last phase of
the check drives the ledger:

```bash
set -a; . /tmp/local.env; set +a
PORT=3001 bun apps/usage-api/dist/index.js
```

Then run the smoke check. It provisions a fresh creator and its creator
endpoint, creates and publishes an item, reads it as a buyer, drives checkout,
sends the creator's paid notice, redeems the claim code and drives the metering
calls:

```bash
set -a; . /tmp/local.env; set +a
bun scripts/buyer-smoke.mjs
```

It prints one `PASS` line per step and exits non-zero on the first failure. The
run provisions through the same `creator-provision` CLI the deployment uses, so
`DATABASE_URL` and `COMMERCE_ENCRYPTION_KEY` must be set. `BASE_URL` and
`USAGE_BASE_URL` select the two APIs (defaults `http://127.0.0.1:3000` and
`http://127.0.0.1:3001`).

The fake answers `POST /v1/availability` with `{available: true}` and enforces
the bearer token, so a credential mistake fails the same way a real endpoint
would. Its `/fake/report` route reports call counts per route and the last
request, so the check can assert availability calls and one checkout handoff.
The check reads the checkout key from the handoff URL and sends a paid notice
that names the same order the buyer paid for. `POST /fake/fault` arms
deterministic `slow`, `500` and `429` faults for the next creator calls, and
`DELETE /fake/fault` clears them. The smoke check
reuses a fake that already answers on the port and starts one otherwise.

The fault and report face is always served, behind the `HUMMINGBIRD_API_TOKEN`
bearer. The creator face requires the connection's service secret instead,
separate from the API token: the platform sends it as the bearer on `POST
/v1/availability`, and the smoke scripts attach the endpoint with it. A wrong
or missing bearer answers 401 without revealing whether a token is set, so a fake
reachable through a public tunnel exposes no way to arm a fault or read what it
saw; the platform stack never starts the fake at all (both sides assert that in
`stack.test.ts`), and the smoke scripts send both bearers because they need
both faces. The health route stays unconditional; readiness probes use
`/health`, and it returns 200 and nothing else.

## Watching one purchase end to end

`scripts/demo.sh` starts the same development stack as the smoke check, runs
`apps/fake-buyer` once and prints the story of that one run:

```bash
nix develop -c bash scripts/demo.sh
```

The fake buyer walks the whole money path against the real Creator API and
Usage API: it provisions a creator and a creator endpoint through the operator
routes, creates a project and sets its checkout URL, creates a plan, a plan
version and an item, publishes the item, reads it as a buyer, starts checkout,
sends the creator's
paid notice twice, redeems the claim twice (the second must be refused) and
drives usage hold, settle and release. It carries one run id on every request, prints
one line per step and writes the same lines to `var/runs/<run-id>.jsonl`.

After the run the wrapper prints that journal, then the lines from the fake
creator, Creator API and Usage API logs whose `run_id` is the same, so one
filter answers what happened to the purchase. It tears its processes down on
exit and on failure; the journal stays for inspection. A failing step exits
non-zero and names the step and its cause; the buyer itself never stops the
stack, so a hand-run fake buyer leaves the stack up.

The fake buyer reads `BASE_URL`, `USAGE_BASE_URL`, `OPERATOR_TOKEN`,
`CREATOR_ENDPOINT`, `HUMMINGBIRD_SERVICE_SECRET`, optional `BUYER_URL` (defaults to
the platform buyer origin), optional `JOURNAL_DIR` (default `var/runs`). It refuses to run with
`NODE_ENV=production`, and no production entrypoint imports it.

## Staging money-path fixture

Staging needs a checkout page before a buyer can pay. Each project mode config
names the creator's HTTPS hosted checkout page as Provider checkout: `sandbox`
and `live` are saved side by side, and every offer in that mode uses its
config's page. The platform accepts no provider webhook, so the paid notice
comes from the creator's service. `scripts/stg-fixtures.mjs` saves the fake page
in both mode configs and, with `--verify`, drives that notice:

```bash
DATABASE_URL=<Neon URL> \
CREATOR_ENDPOINT=https://creator.example/api \
FAKE_CHECKOUT_URL=https://<fake-creator>/checkout \
HUMMINGBIRD_API_TOKEN=<the creator's API token> \
BASE_URL=https://<tunnel> nix develop -c bun scripts/stg-fixtures.mjs --verify
```

The script uses only the public HTTP routes and no SQL. It reuses one project
named `stg-fixture` for this creator and creates it only when absent. On a
rerun it updates the project's `sandbox` and `live` mode configs, creator
endpoint, service `stg-fixture` at path `/use`, plan `stg-fixture` and its
version (a new version only when price, quota or operations differ), and item
slug `stg-fixture` in place. It then acknowledges the provider price, publishes
the item and promotes the project from `sandbox` to `live` (Go live). It does
not create a new numbered `stg-fixture-<runId>` project on each run. A new
project starts in `sandbox`; the last step promotes it to `live` and needs
active plan capacity for its one live service.

The creator endpoint's bearer is the connection's service secret, not the
creator's API token. With `HUMMINGBIRD_API_TOKEN` (the creator's existing
API token, passed as an environment variable), the token names the creator, so
the run needs no creator id and no operator token, calls no `/v1/operator`
route, and registers the endpoint through `POST /v1/connections` with the
API token. When that call creates the connection the platform generates the
service secret and returns it once; the script prints it so the fake's
`HUMMINGBIRD_SERVICE_SECRET` can be set to it. Reusing an existing connection
updates it in place with `PUT /v1/connections/:id`, which keeps the stored
secret; the script prints a note that the fake must hold that stored secret
and does not print the secret again. Without `HUMMINGBIRD_API_TOKEN` the run
needs `OPERATOR_TOKEN` and `HUMMINGBIRD_SERVICE_SECRET` (the fake's service
secret), provisions or reuses a creator, issues a fresh API token, and
attaches the endpoint through `POST /v1/operator/creators/:id/endpoint` with
`HUMMINGBIRD_SERVICE_SECRET` as the bearer. It prints a note that the fake's
`HUMMINGBIRD_API_TOKEN` must be set to the issued API token or its outbound paid
notice and metering calls answer 401. The API token is never printed.
An existing project created before the migration keeps the Provider checkout
URL backfilled into its live config from its newest non-null legacy plan URL; a
project with no checkout URL keeps the platform purchase page until its creator
sets one in Settings → Project or with
`PUT /v1/projects/:id/config/live`.

### Seeding the plan before the first run

A creator needs active live-service capacity before the fixture can take a
project live (Go live). On an account with no capacity, set its
`creator_service_plan` row first with the developer fixture command:

```bash
DATABASE_URL=<Neon URL> \
nix develop -c bun scripts/stg-fixture-seed.mjs --creator-id <creator uuid>
```

`scripts/stg-fixture-seed.mjs` connects to `DATABASE_URL`, which is required
and must be a PostgreSQL URL, and updates only that creator's
`creator_service_plan` row. It sets status `active`, tier `starter` (default:
one live service), `updated_at` now, and clears any pending tier change. It
sets no Waffo order identifiers. `--tier starter|builder|studio` raises the tier,
and `--studio-extra-blocks N` adds Studio blocks and is refused unless the tier
is `studio`. `--project-id <uuid>` resolves the creator from one of its
projects instead of `--creator-id <uuid>`. It requires exactly one of those two
targets, refuses an unknown id, never creates a creator, and never updates any
other creator. It is safe on a creator with no plan row, is idempotent, and
prints only the creator id and the before and after status, tier and extra
blocks. This is a developer fixture command, never a server; the fixture HTTP
script never runs SQL.

### Resetting old fixture projects

`--reset` archives older fixture projects created by previous runs. It uses
the creator API with the existing API token and needs `DATABASE_URL` and
`HUMMINGBIRD_API_TOKEN` (plus `BASE_URL` on staging); it calls no operator
route and does not connect to the database:

```bash
DATABASE_URL=<Neon URL> \
HUMMINGBIRD_API_TOKEN=<the creator's API token> \
BASE_URL=https://<tunnel> nix develop -c bun scripts/stg-fixtures.mjs --reset
```

It lists this creator's projects and archives only projects whose name starts
with `stg-fixture-` (the older per-run names), printing one line for each
archived project. It never selects or touches `Default`, `test`, the reused
`stg-fixture` project, or any other name; it refuses to archive a project
outside that prefix. Archiving sets the project status to `archived`, which
removes the project and its services from the live-service and sandbox capacity
counts, so the reset frees used services for the next fixture run. `--reset`
cannot be combined with `--verify` or `--creator`.

Both fixture commands affect only records the fixture owns: the seed updates
only the named creator's plan row, `--reset` archives only `stg-fixture-*`
projects, and the HTTP run updates only `stg-fixture` records for this creator.
They never touch manually created records such as the `Default` and `test`
projects, and neither is a server feature.

The fake creator verifies the signed Paddle notice and sends the paid notice
itself, so its env needs the signing secret, the same creator's API token and
the connection's service secret:

```
PADDLE_NOTIFICATION_SECRET=<the secret Paddle signs with>
HUMMINGBIRD_API_TOKEN=<the creator's API token>
HUMMINGBIRD_SERVICE_SECRET=<the connection's generated service secret>
```

On staging, the fake creator runs with `HUMMINGBIRD_PLATFORM=production`:
staging stands in as the production target until a production domain exists.

`--verify` clicks Pay the way a browser does: it reads the handoff URL, posts
the fake's pay form, and waits for the paid, fulfilled order and one
entitlement. The fake posts the paid notice; no Paddle event reaches the
platform, and the script signs nothing.

It prints the creator id on the operator path, the project id, the endpoint
connection id and the item slug, plus the order id, the claim id and the
entitlement id under `--verify`. It never prints an API token. When it creates
the connection it prints the generated service secret once, because the
platform does not show it again; a reuse run does not print it. A normal run
refuses to start without `DATABASE_URL`, `CREATOR_ENDPOINT` and
`FAKE_CHECKOUT_URL`, plus `OPERATOR_TOKEN` and `HUMMINGBIRD_SERVICE_SECRET`
when `HUMMINGBIRD_API_TOKEN` is unset; `--reset` needs `DATABASE_URL` and
`HUMMINGBIRD_API_TOKEN` instead. It names every missing variable in one line.

`PRODUCT_REF` defaults to `stg-fixture`. `CREATOR_ENDPOINT` names the creator
service the item calls for availability.

To prove a rerun resumes and reuses the fixture project, run again with the
same `HUMMINGBIRD_API_TOKEN`:

```bash
BASE_URL=https://<tunnel> ... nix develop -c bun scripts/stg-fixtures.mjs
```

The second run updates the `stg-fixture` project and item in place and reuses
or refreshes the creator's existing endpoint, which keeps its stored service
secret. It issues an API token only when `HUMMINGBIRD_API_TOKEN` is unset, and it
never prints the API token.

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
