<!-- specs:locked:8ec35f1 2026-10-24 type=architecture -->

## Link contract
- **upstream** (this doc relies on): docs/spec.md, docs/system-design.md
- **referrers** (must cite this when they change): README.md, docs/spec.md, docs/system-design.md

# V1 Architecture — Digital Product Distribution and Entitlement Platform
**Status:** locked
**Version:** 1.0
**Upstream:** `docs/spec.md`, `docs/system-design.md` (both locked)
**Scope:** load-bearing choices, layers, repository shape, and cross-cutting rules. Component data and API contracts live in `docs/system-design.md`.

## 1 · Load-bearing structure

- `choice-language` **TypeScript on Node LTS, Fastify for APIs, React + Vite for the static dashboard.** Shared language and schemas reduce handoff and duplication for a team of one. The product meters AI-service calls; it does not run the AI models. **Rejected:** Python for the platform, because it adds a second language for the APIs and dashboard without serving model workloads.
- `choice-node` **Node 24 LTS initially; move to Node 26 after it becomes LTS and database-driver tests pass.** Production uses LTS only. The version is an operational pin, not a permanent major. **Rejected:** Node Current/Alpha because stability is a stated priority.
- `choice-database` **Managed PostgreSQL is the sole authoritative writer for claims, entitlements and budget ledger.** Its transactions and uniqueness constraints uphold the locked concurrency invariants. **Rejected:** document/key-value databases without cross-row transactions, because they would need a custom locking layer.
- `choice-hosting` **Render is the provisional first host** for the Node services and managed PostgreSQL in one region, if current PostgreSQL pricing fits the budget. The dashboard is static. Start with one small instance per API; scale from measurements. **Rejected:** self-hosted production infrastructure because backup, patching, failover and recovery burden a solo owner. Reconsider Cloudflare or AWS after measuring volume and validating the ledger path. No exact Render bill is frozen here.
- `choice-dependencies` **Nix flake owns the development toolchain; pnpm owns application libraries.** Nix pins Node, pnpm and native tools in `flake.lock`; pnpm pins JavaScript/TypeScript libraries in `pnpm-lock.yaml`. Build a normal Node application artifact; Nix is not required at runtime. **Rejected:** Nix-packaged npm libraries because they depart from the normal TypeScript ecosystem and complicate provider SDK versioning.
- `choice-monorepo` **One TypeScript monorepo, with Creator API and Usage API as separate deployables.** Shared domain, application, contracts and adapters reduce duplication. **Rejected:** one microservice per system-design component because network hops and deployment work outweigh independent scaling at V1.
- `choice-infra` **No Redis, queue, Kubernetes or cache in V1.** PostgreSQL owns authoritative state; hold expiry uses a database-backed sweeper. Add infrastructure only when measurement shows the current shape cannot meet locked targets. **Rejected:** speculative infrastructure that adds cost and operational failure modes before evidence.

- `choice-provisional` **Hosting and instance size are provisional.** Compare actual average request volume and a database-backed load test before scaling or changing providers. Cloudflare may reduce API compute cost at high request volume, but requires a different runtime and a tested PostgreSQL connection/transaction path. AWS is an option if its ecosystem or existing operations justify the additional setup.

## 2 · Layers & ownership

- `layers-direction` **Dependency direction:** entrypoints → application → domain ← adapters. The core does not import delivery frameworks, databases, or provider SDKs.
- `layer-entrypoints` **Entrypoints:** `apps/creator-api`, `apps/usage-api`, `apps/dashboard`. They parse, authenticate, validate, call use cases, and format responses. They contain no business rules.
- `layer-application` **Application:** use cases and ports. Coordinates transactions and invokes domain policies through ports.
- `layer-domain` **Domain:** pure TypeScript rules for entitlement policy, budget rules, state transitions and provider choice. No network or storage.
- `layer-adapters` **Adapters:** PostgreSQL repositories and transaction boundary, payment-provider adapters, and email delivery. They implement application ports.
- `layer-contracts` **Contracts:** request/response schemas and generated OpenAPI. Both APIs implement them; the dashboard consumes the generated client. Contracts contain no business behavior.
- `layer-deployables` **Separate deployables:** Creator API and Usage API are separate processes as required by system design. They share packages and the same PostgreSQL transaction boundary. Neither calls the other's HTTP server internally.
- `layer-dependency-rule` Apps may import packages. Domain may not import apps, Fastify, database drivers, or provider SDKs. No app imports another app's implementation. No circular dependencies.
- `layer-alternative` **Rejected:** microservices per component. Split only when measured traffic, a security boundary, or distinct ownership requires it.

## 3 · Repository tree

- `tree-apps` `apps/` — deployable Creator API, Usage API and dashboard.
- `tree-packages` `packages/` — reusable domain, application, contracts, database, provider and configuration packages.
- `tree-docs` `docs/` — locked spec, system design, architecture and concise ADRs when a decision needs an independent record.
- `tree-design` `design/` — source product and design inputs; the original design doc remains the frozen input.
- `tree-tests` `tests/` — cross-package integration and concurrency tests.
- `tree-nix` Root `flake.nix` and `flake.lock` — reproducible development shell and Nix checks.
- `tree-pnpm` Root `package.json`, `pnpm-workspace.yaml` and `pnpm-lock.yaml` — app scripts, workspace boundaries and exact application dependency versions.

```text
flea-market/
├── flake.nix
├── flake.lock
├── apps/
│   ├── creator-api/
│   ├── usage-api/
│   └── dashboard/
├── packages/
│   ├── domain/
│   ├── application/
│   ├── contracts/
│   ├── db/
│   ├── providers/
│   └── config/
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

## 4 · Cross-cutting concerns

- `cross-auth` **Authentication:** shared middleware in `packages/config`. Creator API checks creator keys. Usage API checks creator service keys and access secrets. Never accept a buyer access secret where a creator key is required.
- `cross-secrets` **Secrets:** local environment variables; production platform secret environment. Parse and validate once at process start. No secret in logs, errors, fixtures or URLs.
- `cross-errors` **Errors:** stable `{code, message, request_id}` envelope in `packages/contracts`. No stack trace or raw provider payload reaches a client.
- `cross-logging` **Logging:** structured JSON and request IDs from `packages/config`. Redact credentials and access secrets before serialization.
- `cross-state` **State:** each application use case opens a database transaction. Ledger writes and audit append commit together. No cross-request in-memory state.
- `cross-migrations` **Migrations:** SQL migrations live in `packages/db`. Apply additive changes first, deploy compatible code, then remove old columns in a later migration. No production schema edits through a dashboard.
- `cross-ci` **Dependency boundaries:** CI checks import direction and cycles. Every new package follows the layer rule above.
- `cross-toolchain` **Toolchain:** enter the Nix dev shell before install, test or build. Nix supplies Node 24 LTS, pnpm and native tools. pnpm installs app libraries with a frozen lockfile. Production receives compiled app output and production dependencies only.
- `cross-platforms` **Nix systems:** development shell supports macOS Apple Silicon and Linux x86_64 (CI). Keep the flake package set small. Do not assume Linux builds execute locally on Darwin; use evaluation where cross-build is unavailable.
- `cross-runtime-update` **Runtime updates:** use LTS only. Move the Node major only after its LTS start and green CI for database drivers and provider adapters.
- `cross-scale` **Capacity:** do not claim the assumed 100 billable operations/second until the concurrent authorize/settle workload passes on the selected database and host. Scale API processes horizontally; keep one authoritative database writer.

## 5 · Pointers

- `docs/spec.md` — locked V1 requirements contract; upstream.
- `docs/system-design.md` — locked components, data, interfaces, failures and scale; upstream.
- `docs/adr/` — no ADRs exist yet. Add one when a future choice needs a standalone record.
- `CONVENTIONS.md` — not present. Cross-cutting conventions live in this doc and shared packages; do not duplicate them without a team need.
- `AGENTS.md` — not present. Add via init-context when implementation starts; it should index verified commands and point back here for rationale.

## 6 · Link contract

- Upstream: `docs/spec.md`, `docs/system-design.md`.
- Referrers: `README.md`, `docs/spec.md`, `docs/system-design.md`. Future dev and design task docs must cite this architecture when their work changes its choices.
