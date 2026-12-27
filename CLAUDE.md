# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working in this repository.

## Project state

The repository has a Bun workspace and Nix development shell. Enter the shell with `nix develop` before running workspace commands. Use `bun install --frozen-lockfile` to install, `bun run check` for formatting, lint, typecheck, boundary checks, unit tests and builds, and `bun run --filter @hummingbird/domain test` for the domain tests. PostgreSQL integration tests need `DATABASE_URL`; run them with `bun run test:integration`. The Usage API budget ledger is implemented. The Creator API serves commerce, read, alert, and notification routes backed by PostgreSQL, and the dashboard calls them.

## Locked design documents

- [`docs/spec.md`](docs/spec.md) defines product scope, requirements, acceptance criteria, and security rules.
- [`docs/system-design.md`](docs/system-design.md) defines components, data, interfaces, and failure behavior.
- [`docs/architecture.md`](docs/architecture.md) defines layers, deployment boundaries, and repository shape.

These documents are locked. To change a decision, rerun `/specs` for the relevant document with `--force`; do not edit a locked document directly.

## Architecture and invariants

The platform sells prepaid entitlements for creator-run AI services; it does not run the AI models. Buyer checkout and creator usage are separate paths:

```text
Buyer → Creator API public purchase routes → Commerce → creator reservation + hosted payment
                                              ← signed payment event ← provider
                                              → idempotent fulfillment confirmation
                                              → claim → one-time redemption → entitlement
Creator service → Usage API → atomic budget ledger (authorize / settle / release)
```

The Creator API and Usage API are separate deployables. The dashboard is a static React + Vite app. Code follows `entrypoints → application → domain ← adapters`: keep domain rules independent of frameworks, storage, and provider SDKs. Shared contracts define API boundaries.

PostgreSQL is the sole authoritative writer for orders, claims, entitlements, and the budget ledger. The ledger is append-only; transactions and uniqueness constraints enforce concurrent spending and claim-redemption limits. PostgreSQL also holds metadata cache and durable reconciliation state. V1 has no Redis, message broker, or separate reconciliation service.

Keep these boundaries intact:

- Issue a claim only after verified payment **and** confirmed reservation consumption. A browser redirect is never payment proof.
- A confirmation timeout keeps fulfillment pending and retryable. Alert once after 15 minutes; continue retrying. A timeout alone never sets `resolution_required` or permits a support override.
- Overspend is the primary system-wide failure. Usage decisions must be atomic and fail closed.
- Derive creator scope from a validated API token or verified OIDC session mapped to an operator-provisioned tenant. Never trust a caller-supplied tenant ID.
- Buyers do not have platform accounts. Checkout email is optional and used only for disclosed purchase recovery; it is deleted no later than 30 days after checkout.


## Working rules

Every project rule falls in one tier: **Always** (no judgment), **Ask first**
(get approval before acting), or **Never** (no exception). The six areas below
cover the repository; the global guidelines still apply when they are stricter.

### Commands
- **Always:** enter `nix develop` before workspace commands; use
  `bun install --frozen-lockfile`; run `bun run check` before reporting done.
- **Ask first:** add a dependency, or change `flake.nix` / CI / deploy config.
- **Never:** run bare `bun test` at the repository root (use
  `bun run --filter <pkg> test`); claim a check passed without running it.

### Testing
- **Always:** put unit tests in `*.test.ts(x)` beside the source; put
  PostgreSQL tests in `*.integration.test.ts`; run integration tests with
  `DATABASE_URL` via `bun run test:integration`; keep integration suites fail-closed.
- **Ask first:** delete or skip a test.
- **Never:** call work done while a test or check is red.

### Project structure
- **Always:** keep `entrypoints → application → domain ← adapters`; keep
  domain rules free of frameworks, storage, and provider SDKs; share request
  contracts in `packages/contracts`; keep app isolation enforced by
  dependency-cruiser.
- **Ask first:** move a layer boundary or add a package or app.
- **Never:** import another app's source or a production path from a fake app.

### Code style
- **Always:** think before coding, choose the smallest change that solves the
  task, keep changes surgical, and define how success is verified; match
  Prettier and strict TypeScript; leave ESLint at zero warnings.
- **Ask first:** change a public contract or a locked design document.
- **Never:** use `any`, a non-null assertion, a silent exception, or a lint or
  type suppression in source; lower a security rule or a fail-closed check.

### Git workflow
- **Always:** stage only the paths you changed, by name; inspect
  `git status --short` before touching a dirty path; report proof (the exact
  command and its result) in the final answer.
- **Ask first:** commit, push, or delete files.
- **Never:** run `git checkout --`, `git restore`, `git reset --hard`,
  `git stash drop`, or `git clean -f`; stage by sweep with `git add -A` or
  `git add .`; commit secrets, tokens, `.env` files, or credentials; add agent
  attribution trailers to commits.
