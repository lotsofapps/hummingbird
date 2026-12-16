<!-- specs:locked:6fea838 2026-12-16 type=architecture -->

## Link contract
- **upstream** (this doc relies on): docs/spec.md, docs/system-design.md
- **referrers** (must cite this when they change): README.md, docs/spec.md, docs/system-design.md

# V1 Architecture — Digital Product Distribution and Entitlement Platform
**Status:** locked
**Version:** 1.6
**Upstream:** `docs/spec.md`, `docs/system-design.md` (both locked)
**Scope:** load-bearing choices, layers, repository shape, and cross-cutting rules. Component data and API contracts live in `docs/system-design.md`.

## Load-bearing structure

- `choice-language` **TypeScript on Node LTS, Fastify for APIs, React + Vite for the static dashboard and the buyer pages.** Shared language and schemas reduce handoff and duplication for a team of one. The product meters AI-service calls; it does not run the AI models. **Rejected:** Python for the platform, because it adds a second language for the APIs and front ends without serving model workloads.
- `choice-node` **Node 24 LTS initially; move to Node 26 after it becomes LTS and database-driver tests pass.** Production uses LTS only. The version is an operational pin, not a permanent major. **Rejected:** Node Current/Alpha because stability is a stated priority.
- `choice-database` **Managed PostgreSQL is the sole authoritative writer for claims, entitlements and budget ledger.** Its transactions and uniqueness constraints uphold the locked concurrency invariants. **Rejected:** document/key-value databases without cross-row transactions, because they would need a custom locking layer.
- `choice-hosting` **Render is the provisional first host** for the Node services and managed PostgreSQL in one region, if current PostgreSQL pricing fits the budget. The dashboard is static and the buyer pages run in a small server image on their own host. Start with one small instance per API and for the buyer host; scale from measurements. **Rejected:** self-hosted production infrastructure because backup, patching, failover and recovery burden a solo owner. Reconsider Cloudflare or AWS after measuring volume and validating the ledger path. No exact Render bill is frozen here.
- `choice-dependencies` **Nix flake owns the development toolchain; pnpm owns application libraries.** Nix pins Node, pnpm and native tools in `flake.lock`; pnpm pins JavaScript/TypeScript libraries in `pnpm-lock.yaml`. Build a normal Node application artifact; Nix is not required at runtime. **Rejected:** Nix-packaged npm libraries because they depart from the normal TypeScript ecosystem and complicate provider SDK versioning.
- `choice-monorepo` **One TypeScript monorepo, with Creator API, Usage API and the buyer host as separate deployables.** Shared domain, application, contracts and adapters reduce duplication. **Rejected:** one microservice per system-design component because network hops and deployment work outweigh independent scaling at V1.
- `choice-infra` **PostgreSQL owns authoritative state, the five-minute display-metadata cache, and durable reconciliation state.** Availability is fetched live and is never cached. No Redis, message broker, Kubernetes, separate cache service, or separate reconciliation deployment in V1. A database-backed sweep retries persisted idempotent work. Add infrastructure only after measured need. **Rejected:** speculative infrastructure that adds cost and operational failure modes before evidence.
- `choice-project` **A project is a row-scoped boundary inside the creator tenant, not a second tenant.** Every project-owned table carries `creator_id` and `project_id`, and every query filters on both, so the transaction boundary, migrations and credential model stay one per platform. Orders copy their item's `project_id` at checkout. A project also carries an environment, `sandbox` or `live`; a sandbox project never sells, and promotion to live checks only the creator account's available live slot count. **Rejected:** a schema or database per project, because it multiplies migrations and connections while the security boundary remains the operator-provisioned creator; and a project that is only a UI filter, because it cannot refuse a cross-service endpoint link.
- `choice-service-billing` **Hummingbird charges for its own service through one platform-owned Paddle account, with one account-bound subscription per creator and account-level live project slots.** The creator buys any number of live slots at USD 5 per month per slot; one sandbox project is free and each paid live slot adds one sandbox slot. Verification is a signed Paddle webhook; only subscription id, status, paid live slots and period data are stored. Promotion and live use check only the account's available slot count; no subscription or paid flag binds to a project. **Rejected:** a per-project subscription or paid flag (the owner binds billing to the account so slots can move between projects), manual invoicing, and reusing creator-sale provider credentials (those belong to the creator's own sales). The platform Paddle account is separate from creator-sale provider accounts.

- `choice-provisional` **Hosting and instance size are provisional.** Compare actual average request volume and a database-backed load test before scaling or changing providers. Cloudflare may reduce API compute cost at high request volume, but requires a different runtime and a tested PostgreSQL connection/transaction path. AWS is an option if its ecosystem or existing operations justify the additional setup.

## Layers & ownership

- `layers-direction` **Dependency direction:** entrypoints → application → domain ← adapters. The core does not import delivery frameworks, databases, or provider SDKs.
- `layer-entrypoints` **Entrypoints:** `apps/creator-api`, `apps/usage-api`, `apps/dashboard`, `apps/buyer`. Creator API hosts identity-provider-authenticated creator routes (including service-plan reads, platform Paddle checkout, project promotion and the signed platform Paddle webhook) and allowlisted public purchase API routes with separate middleware. Dashboard is a static React + Vite console for creators, the landing and the guide. Buyer is a React + Vite app for the buyer item, status, recovery and ticket pages; its host server serves the build and proxies `/v1/public/*` and exact `POST /v1/orders/<id>/paid-notice` to the Creator API same-origin, and those pages call only the public purchase routes. Creator dashboard access requires a platform operator to provision a creator tenant keyed by the user's provider-verified email. Entrypoints parse, authenticate, validate, call use cases, and format responses. They contain no business rules. A browser return is never payment proof.
- `layer-application` **Application:** use cases and ports. Coordinates transactions and invokes domain policies through ports.
- `layer-domain` **Domain:** pure TypeScript rules for entitlement policy, budget rules, state transitions, provider choice and service-plan slot accounting. No network or storage.
- `layer-adapters` **Adapters:** PostgreSQL repositories and transaction boundary, Creator Integration HTTP adapter, the platform Paddle billing adapter with webhook signature verification, and email delivery. They implement application ports. Creator Integration owns metadata fetch, reservation and confirmation calls, plus the PostgreSQL metadata-cache repository. The platform Paddle adapter is separate from creator-sale provider adapters and stores no card data or Paddle credential in logs.
- `layer-contracts` **Contracts:** request/response schemas and generated OpenAPI. Both APIs implement them; the dashboard consumes the generated client. Contracts contain no business behavior.
- `layer-deployables` **Separate deployables:** Creator API, Usage API and the buyer host are separate processes as required by system design. Creator API and Usage API share packages and the same PostgreSQL transaction boundary; neither calls the other's HTTP server internally. The buyer host holds no data and owns no API routes: it serves the buyer build and proxies the public buyer routes to the Creator API same-origin.
- `layer-dependency-rule` Apps may import packages. Domain may not import apps, Fastify, database drivers, or provider SDKs. No app imports another app's implementation. No circular dependencies.
- `layer-alternative` **Rejected:** microservices per component. Split only when measured traffic, a security boundary, or distinct ownership requires it.

## Repo tree

- `tree-apps` `apps/` — deployable Creator API, Usage API, buyer host and dashboard. Creator Integration, service-plan and platform Paddle billing modules, OIDC and GitHub callback/session handling, operator-provisioning boundary and public purchase/recovery routes are modules inside Creator API; buyer item/status/recovery/ticket pages are served by the buyer host, while the dashboard serves the console, landing and guide.
- `tree-packages` `packages/` — reusable domain, application, contracts, database, provider, configuration and buyer UI packages.
- `tree-docs` `docs/` — locked spec, system design, architecture and concise ADRs when a decision needs an independent record.
- `tree-design` `design/` — source product and design inputs; it is the only design.
- `tree-tests` `tests/` — cross-package integration and concurrency tests.
- `tree-nix` Root `flake.nix` and `flake.lock` — reproducible development shell and Nix checks.
- `tree-pnpm` Root `package.json`, `pnpm-workspace.yaml` and `pnpm-lock.yaml` — app scripts, workspace boundaries and exact application dependency versions.

```text
hummingbird/
├── flake.nix
├── flake.lock
├── apps/
│   ├── creator-api/
│   ├── usage-api/
│   ├── buyer/
│   └── dashboard/
├── packages/
│   ├── domain/
│   ├── application/
│   ├── contracts/
│   ├── db/
│   ├── providers/
│   ├── config/
│   └── buyer-ui/
├── docs/
│   ├── adr/
│   ├── spec.md
│   ├── system-design.md
│   └── architecture.md
├── design/
├── tests/
├── package.json
├── pnpm-workspace.yaml
└── pnpm-lock.yaml
```

## Cross-cutting concerns

- `cross-auth` **Authentication and tenant isolation:** shared middleware in `packages/config`. The buyer host serves the buyer build and proxies `/v1/public/*` and exact `POST /v1/orders/<id>/paid-notice` same-origin, so the `HttpOnly` purchase cookie remains first-party on the buyer host; the Creator API still owns the public routes. Creator dashboard uses an OIDC or GitHub OAuth 2.0 authorization-code flow with state and PKCE; OIDC also carries a nonce, and GitHub identifies the user by the numeric account id. The callback then sets a server-managed `Secure`, `HttpOnly`, `SameSite` session cookie. A creator account is keyed by the provider-verified email: the verified address must resolve to an operator-provisioned creator before creator routes grant access, one creator may link several sign-in identities that share that email, and each identity is recorded by `(issuer, subject)`. An unverified or missing email is refused, and so is an already-linked identity presenting a different verified email. Creator API derives `creator_id` from the validated creator server key for service calls and from the verified-email account for dashboard calls; callers cannot choose another tenant ID. Service-plan reads, checkout and project promotion use the same creator identity; the platform Paddle webhook authenticates by Paddle signature, never by a creator credential, and maps the subscription to the creator account. No caller-supplied creator id is accepted on service-plan routes. Composite tenant-aware keys prevent cross-creator references. A project id is caller-selected but must resolve within the trusted creator; every project-owned query filters on both ids, and a missing or foreign project answers 404. A sandbox or restricted live project never sells: its public item view answers unavailable, and checkout and ticket routes refuse it. Usage API verifies the service key and entitlement belong to the same creator; an authorize may name the entitlement by id or resolve it from the access secret's stored hash alone, failing closed on an unknown or ambiguous secret. Public purchase routes allow only published-item lookup, checkout start, one-order purchase-handle status/claim retrieval, off-platform ticket view and spend, item integration-link claim-code issuance scoped to one live item, and email-code recovery scoped to a short-lived recovery session. The session can access only eligible orders bound to its verified email, including a paid order whose entitlement is still active. Purchase handles and recovery codes are never placed in URLs or logs. A ticket link authorizes one ticket by its unguessable token alone: the API hashes the token, scopes the spend to that ticket's row, and returns no other order or tenant data. An item integration link authorizes only claim-code issuance for one item by its unguessable token alone: the API hashes the token, derives the creator, project and item from the stored link, rejects a revoked link with one generic 404, namespaces retry keys by the link id, and accepts no caller-supplied tenant, project or item id. Never accept a buyer access secret where a creator key is required.
- `cross-secrets` **Secrets:** local environment variables; production platform secret environment. Parse and validate once at process start. OIDC and GitHub client credentials, session-signing keys and the platform Paddle API key and webhook secret use the platform secret store. The platform stores only the creator account's Paddle subscription id, status, paid live slots and period data; it never stores card data, and no Paddle credential appears in logs, errors, responses, fixtures, server URLs or script-readable browser storage. No secret appears in logs, errors, fixtures, server URLs or script-readable browser storage. Three deliberate link exceptions exist. A ticket token lives only in the minted link and the mint response: the database stores its hash and a persisted nonce from which the token is derived for idempotent replay, and no read or log returns it. An item integration-link token lives only in the create response as a callable item-scoped endpoint: the database stores only its hash, the link is revocable, and no list, audit row or log returns the token or link. A paid buyer's use link is `<service_url>?hb_use=<secret>`, or `&hb_use=<secret>` when the service URL already has a query: the code is in the query because the creator's server must receive it on the buyer request to validate the purchase with the Usage API. The platform never puts the code in an outbound server URL or log, and request logs record route patterns, not query strings. The creator service reads `hb_use` on its server and must not log, echo, or redirect the code; it sends the code to the Usage API only in a JSON request body. An access secret is stored as a hash for usage decisions plus an encrypted copy at rest so a valid purchase handle or recovered handle can re-display the use link only while the entitlement is active and unrevoked; expiry stops re-display, and revocation purges both copies. A browser purchase handle may be held only in the `HttpOnly` cookie specified by `docs/system-design.md`; page scripts cannot read it.
- `cross-errors` **Errors:** stable `{code, message, request_id}` envelope in `packages/contracts`. No stack trace or raw provider payload reaches a client.
- `cross-logging` **Logging:** one JSON line per event in the shape `docs/logging.md` defines, carrying `service`, `event` from one catalogue, `req_id` and the run id of any buyer's run. A line carrying a credential, an identity-provider or session secret, a platform Paddle API key or webhook secret, card data, a purchase handle, a recovery code, a claim code, a ticket token or link, an integration-link token or link, a buyer email, an access secret or a use-link code is **refused, not redacted** — `packages/observability` holds independent refusals (field-name pattern, allowed set, email and `hb_use=` value patterns). The use-link secret travels only in the buyer's use-link query, the creator's authorize request body to the Usage API and the platform's use-link response, so no log line may carry it; request logs record routes, never query strings or bodies. Money-path steps also write a durable `run_event` row, so the story of a purchase outlives the process that logged it.
- `cross-provisioning` **Creator provisioning:** no public tenant-creation endpoint in V1. A platform operator provisions a tenant keyed by the user's provider-verified email through a controlled, audited admin procedure; sign-in links an identity to that tenant only when the verified email matches. Use an explicit operator identity and require confirmation before provisioning or changing a key.
- `cross-state` **State:** each local state transition uses a short database transaction. Never hold a transaction across provider or creator HTTP calls. Persist idempotency keys and pending state before outbound calls; record results afterward. PostgreSQL-backed reconciliation retries durable work after restart. Ledger writes and audit append commit together. Project ownership is copied from the item to the order at checkout or mint and never re-derived from a join. A ticket mint reserves the creator unit before it writes the order and ticket; a ticket spend confirms the reservation before one row-locked transaction writes the entitlement or claim and purges the token. Project promotion and sandbox creation lock the creator's `creator_service_plan` row and count projects in the same transaction, so concurrent promotions cannot oversell slots; archiving a live project frees one slot. Service-plan webhook updates are idempotent on subscription id and event order; the grace sweep marks each restricted account once. No project row carries a paid flag.
- `cross-migrations` **Migrations:** SQL migrations live in `packages/db`. Apply additive changes first, deploy compatible code, then remove old columns in a later migration. No production schema edits through a dashboard. Service-plan schema adds an account-bound `creator_service_plan` row and a project `environment`; it adds no per-project paid flag or subscription column. The project backfill is one migration: it creates one "Default" project for each creator with existing resources and sets `project_id` in the same transaction, or rolls back whole.
- `cross-ci` **Dependency boundaries:** CI checks import direction and cycles. Every new package follows the layer rule above.
- `cross-toolchain` **Toolchain:** enter the Nix dev shell before install, test or build. Nix supplies Node 24 LTS, pnpm and native tools. pnpm installs app libraries with a frozen lockfile. Production receives compiled app output and production dependencies only.
- `cross-platforms` **Nix systems:** development shell supports macOS Apple Silicon and Linux x86_64 (CI). Keep the flake package set small. Do not assume Linux builds execute locally on Darwin; use evaluation where cross-build is unavailable.
- `cross-runtime-update` **Runtime updates:** use LTS only. Move the Node major only after its LTS start and green CI for database drivers.
- `cross-cache` **Metadata cache:** PostgreSQL table with a five-minute expiry. It stores validated display fields only. No in-process cache, Redis, stale-if-error response, or cached availability. Refresh expired metadata on item view; failed refresh makes the item unavailable.
- `cross-scale` **Capacity:** do not claim the assumed 100 billable operations/second until the concurrent authorize/settle workload passes on the selected database and host. Scale API processes horizontally; keep one authoritative database writer. Buyer-status polling is bounded to two minutes; manual checks remain available.

## Pointers

- `docs/spec.md` — locked V1 requirements contract; upstream.
- `docs/system-design.md` — locked components, data, interfaces, failures and scale; upstream.
- `docs/adr/` — no ADRs exist yet. Add one when a future choice needs a standalone record.
- `CONVENTIONS.md` — not present. Cross-cutting conventions live in this doc and shared packages; do not duplicate them without a team need.
- `AGENTS.md` — not present. Add via init-context when implementation starts; it should index verified commands and point back here for rationale.

## Link contract

- Upstream: `docs/spec.md`, `docs/system-design.md`.
- Referrers: `README.md`, `docs/spec.md`, `docs/system-design.md`. Future dev and design task docs must cite this architecture when their work changes its choices.
