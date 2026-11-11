# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working in this repository.

## Project state

The repository has a pnpm workspace and Nix development shell. Enter the shell with `nix develop` before running workspace commands. Use `pnpm install --frozen-lockfile` to install, `pnpm check` for formatting, lint, typecheck, boundary checks, unit tests and builds, and `pnpm --filter @flea-market/domain test` for the domain tests. PostgreSQL integration tests need `DATABASE_URL`; run them with `pnpm test:integration`. The Usage API budget ledger is implemented. The Creator API serves commerce, read, alert, and notification routes backed by PostgreSQL, and the dashboard calls them.

## Locked design documents

- [`docs/spec.md`](docs/spec.md) defines product scope, requirements, acceptance criteria, and security rules.
- [`docs/system-design.md`](docs/system-design.md) defines components, data, interfaces, and failure behavior.
- [`docs/architecture.md`](docs/architecture.md) defines layers, deployment boundaries, and repository shape.

These documents are locked. To change a decision, rerun `/specs` for the relevant document with `--force`; do not edit a locked document directly. The original input is [`design/design-doc.md`](design/design-doc.md).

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
- Derive creator scope from a validated API key or verified OIDC session mapped to an operator-provisioned tenant. Never trust a caller-supplied tenant ID.
- Buyers do not have platform accounts. Checkout email is optional and used only for disclosed purchase recovery; it is deleted no later than 30 days after checkout.
