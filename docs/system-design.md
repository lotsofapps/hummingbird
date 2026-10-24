<!-- specs:locked:b52b5c8 2026-10-23 type=system-design -->

## Link contract
- **upstream** (this doc relies on): docs/spec.md
- **referrers** (must cite this when they change): README.md, docs/spec.md, design/design-doc.md, docs/architecture.md

# V1 System Design — Digital Product Distribution and Entitlement Platform
**Status:** locked
**Version:** 1.0
**Upstream:** `docs/spec.md`. This doc holds the component-level how. It never restates spec scope.
**Scope note:** product rules, acceptance criteria and NFRs live in the spec. This doc covers components, data, interfaces, failure and scale.

## 1 · Components & ownership

- **Rule:** each component has one job and an explicit refusal. A missing refusal becomes a feature nobody asked for.
- **Ownership:** one owner for all components in V1. Recorded so a future split is a rename, not a redesign.

| component | job | refuses to |
|---|---|---|
| `comp-api` Creator API | Creator-authenticated control plane: products, provider connections, keys, orders, reads. | Serve buyer traffic. Move money. |
| `comp-usage` Usage API | Hot path: `authorize`, `settle`, `release`, balance read. Separate deployable. | Create products. Read audit history. |
| `comp-commerce` Commerce | Orders, inventory allocation, claim issue, claim redemption. | Meter usage. Evaluate budgets. |
| `comp-entitlement` Entitlement | Entitlement lifecycle, access secrets, revocation, policy. | Create orders. Hold budget. |
| `comp-ledger` Budget ledger | Holds, settles, releases. The single authority for remaining budget. | Judge validity. Know product rules. |
| `comp-provider` Provider adapters | One adapter per provider: checkout, callback verification, refund. | Store product or order state beyond its own mapping. Write order state. |
| `comp-delivery` Delivery | Shows the code; sends it if an email was given. | Generate codes. Retry beyond 3 attempts. |
| `comp-dashboard` Dashboard | Creator UI: setup, provider choice, fees, reads. | Perform state changes the API cannot perform. |
| `comp-audit` Audit | Append-only log of every state change. | Update or delete a row. Act as a read cache. |

- `comp-deploy` The Usage API is a **separate deployable** from Commerce. Different scaling curve, different failure budget (fail-closed).
- `comp-owner` One owner in V1. No team split yet.

## 2 · Data model

- `data-principle` **Budget is a sum over an append-only ledger, not a column updated in place.** A column cannot answer "why is the balance 42?" and cannot be replayed after a bug.
- `data-units` Count-based integer units. One `units` column. Rejected: money in cents (kept out by spec N5).
- `data-tree` Entity tree:

```text
creator ─┬─ creator_key (several, revocable)
         ├─ provider_connection (one per provider)
         └─ product ──┬─ product_operation (name → max cost)
                      ├─ inventory_unit ── claim_code
                      └─ entitlement ──┬─ access_secret
                                       ├─ usage_event   (operation audit)
                                       └─ ledger_entry  (hold | settle | release | expire)
order ── claim_code   (one unit per order in V1)
claim_attempt         (every redemption try, success or fail)
provider_event        (inbound callback, deduplicated on provider + event_id)
audit_log             (every state change, append-only)
fee_model             (provider rate table, with confirmed_at)
```

- `data-ledger` `ledger_entry`: `entitlement_id`, `kind`, `units`, `idempotency_key`, `hold_id`, `created_at`. Balance = settles and expires, minus open holds.
- `data-hold` `hold`: `entitlement_id`, `units`, `idempotency_key`, `expires_at`, `state` (open / settled / released). A separate row so the TTL sweeper can find it. The ledger records money; the hold row records pending state.
- `data-idem` Idempotency keys live on `ledger_entry` (unique per entitlement) and `claim_attempt` (unique per code). A duplicate key returns the original result and writes nothing.
- `data-stale` Dashboard reads may lag by seconds. A Usage API decision **never** reads a replica.
- `data-empty` An entitlement with no usage event is accepted. Balance equals the product budget. Valid until expiry.
- `data-writers` Who writes: Commerce writes orders, codes, claim attempts. Entitlement writes entitlements and secrets. Ledger writes ledger entries and holds. Audit is written by every component and read by none.

## 3 · Boundaries & interfaces

- `if-principle` Every cross-component call has a frozen request and response. A shared schema is frozen here so the two sides can change independently.

### Call graph

```text
DASHBOARD ──► CREATOR API ──► PROVIDER ADAPTERS ◄── CREATOR SERVICE (checkout + callback)
                  │                    │
                  ▼                    ▼
              COMMERCE ──────────► ENTITLEMENT ◄──── CREATOR SERVICE (authorize / settle)
                  │                    │
                  ▼                    ▼
              BUDGET LEDGER ◄──────────┘
                  ▲
                  │
                 AUDIT ◄── all components
DELIVERY ◄── ENTITLEMENT
```

- `if-usage` **IF-1 · Usage decision.** `POST /v1/usage/authorize` → `{entitlement_id, operation, idempotency_key}`. Response: `{decision, hold_id, units_held, remaining, expires_at}`. Check and reserve are one transaction.
- `if-settle` **IF-2 · Settle.** `POST /v1/usage/settle` → `{hold_id, actual_units, idempotency_key}`. Response: `{settled, units_returned, remaining}`. The same key is accepted by authorize and settle; a retry returns the original response.
- `if-release` **IF-3 · Release.** `POST /v1/usage/release` → `{hold_id, idempotency_key}`. Response: `{released, remaining}`. Called on failure, or by the TTL sweeper.
- `if-commerce` **IF-4 · Commerce → Entitlement.** `create_entitlement(order_id, product_id, budget_units)` → entitlement row. Idempotent on `order_id`.
- `if-callback` **IF-5 · Provider → Commerce.** The adapter verifies the signature, then calls `order_paid(provider, event_id, amount, currency)`. Idempotent on `(provider, event_id)`. The adapter never writes order state.
- `if-audit` **IF-6 · Audit.** Every component calls `audit.append(actor, entity, action, before, after)`. Append-only. No component reads audit to make a decision.
- `if-balance` **IF-7 · Balance read.** `GET /v1/entitlements/{id}/balance` → `{remaining, held, state}`. Read-only.

### Storage contract

- `store-req` **Required properties:** multi-row transactions; a unique constraint that can block concurrent claim redemption and concurrent holds; durable before a response is returned; read-your-writes inside a transaction; explicit TTL or a sweeper for holds.
- `store-choice` The database product is **not** chosen here. That is the architecture layer's decision, made against these requirements.
- `store-mandate` A **relational store is mandatory** for the ledger and claims. A document store without cross-row transactions cannot uphold spec AC-3 and AC-4 without a custom locking layer. Do not build that layer in V1.

## 4 · Failure modes

- `fail-f1` **Storage down:** Usage API denies every call (fail-closed). Dashboard shows an error banner. No local write queue.
- `fail-f2` **Ledger slow:** Usage API has a hard 250 ms timeout. Past it, deny.
- `fail-f3` **Callback invalid:** reject with 400, log the attempt, never mark the order paid.
- `fail-f4` **Callback duplicate:** accept with 200, change nothing, reply from the recorded event.
- `fail-f5` **Delivery down:** the code is still shown on screen. Email is best-effort, retried three times.
- `fail-f6` **Audit write fails:** the state change is rejected. No state change without a trail.
- `fail-f7` **Entitlement expired, ledger has balance:** the entitlement decision wins. Deny.
- `fail-garbage` **Garbage in:** unknown operation, negative units, unknown hold, unknown secret → 4xx plus an audit row. No defaults.
- `fail-worst` **Worst failure:** overspend. Two concurrent holds read the same balance and both pass. Prevented by a single serializable transaction. Proven by spec AC-4. It breaks the spec's only non-negotiable promise.
- `fail-decision` Fail-closed is the default for every billable path. Fail-open exists nowhere in V1.

## 5 · Scale assumptions

- `scale-assumed` **All numbers are assumptions, not measurements.** Revisit at 30 days.
- `scale-peak` 100 operations per second at peak.
- `scale-creators` 100 creators.
- `scale-entitlements` 100k active entitlements in year one.
- `scale-writes` About 10 ledger rows per operation.
- `scale-size` About 10 GB of ledger per year.
- `scale-10x` At 10× the peak, the Usage API needs horizontal scaling. The ledger stays one write authority until measurement says otherwise.

## 6 · Link contract

- Upstream: `docs/spec.md`.
- Architecture referrer: `docs/architecture.md`. Future dev-task docs must cite this design when they change its component, data, interface, failure or scale decisions.
