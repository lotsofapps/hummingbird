<!-- specs:locked:942cf9e 2026-10-22 type=spec -->

## Link contract
- **upstream** (this doc relies on): none
- **referrers** (must cite this when they change): README.md, design/design-doc.md, docs/architecture.md

# V1 Spec — Digital Product Distribution and Entitlement Platform
**Status:** locked
**Version:** 1.0
**Input:** `design/design-doc.md` (frozen copy of the original draft). This spec supersedes it where they disagree.

## 1 · Problem & who breaks

- **Who breaks:** a small AI-service operator. They sell access to a model-backed service.
- **Break:** inference costs money on every call. Today they hand out keys by hand, cannot cap spend per customer, and cannot tell a leaked key from a sold one. One heavy or shared key can burn a month of margin.
- **Second who:** the buyer. They pay for a budget and cannot see how much is left.
- **Why load-bearing:** a key that only proves identity is not enough. The creator needs usage metered and capped at a fine grain. That is the product.

## 2 · Non-negotiable outcome

- A buyer **can never spend past the budget they bought**.
- Every billable operation is authorized and deducted atomically.
- Exhausted, expired and revoked access are denied.
- **Falsifiable test:** 100 concurrent consumes against a budget of 99 leave exactly 99 deductions and one denial (AC-4).

## 3 · Scope in / out + primary flow

### In scope

- `scope-creator` Creator identity. Several active server API keys per creator, each revocable. No forced rotation schedule in V1.
- `scope-product` Product definition. Unit name, budget per unit, validity window, cost per operation type, provider, price.
- `scope-inventory` Inventory and purchase links. One sellable unit per order. A link names one product.
- `scope-orders` Orders. Created by the creator, or confirmed by a provider callback. The creator connects their own provider account.
- `scope-claim` Claim codes. One-time, unguessable, rate-limited redemption.
- `scope-entitlement` Entitlements. States: active, exhausted, expired, revoked. Created active at redemption. No creator confirmation step.
- `scope-secret` Access secrets. Opaque, hashed at rest, revocable, with expiry.
- `scope-usage` Usage API. `authorize` (hold), `settle`, `release`. Idempotent on every call.
- `scope-balance` Balance read. Remaining budget queryable by the creator and by the buyer through the creator's UI.
- `scope-dashboard` Dashboard. Product create/edit, provider selection, orders, entitlements, balance, audit log. Read for history, write for product setup.
- `scope-audit` Audit log. Every state change recorded and queryable for support.
- `scope-callbacks` Inbound provider callbacks. Signature verified before an order becomes paid.
- `scope-provider` Provider adapters. Stripe, Paddle, PayPal. Any further provider is an adapter, not a core change.
- `scope-fee` Fee model configuration. Rate, fixed fee, currency, eligibility, region coverage per provider. Data, not code. Each shown with its last-confirmed date.

### Out of scope, and what keeps it out

- `out-n1` **N1 Buyer accounts on the platform.** The creator owns identity. The access secret is the buyer's only platform credential. A platform login would create a second identity system.
- `out-n2` **N2 Subscriptions and auto-renew.** V1 sells prepaid budgets. A new budget means a new purchase and a new code. No renewal scheduler exists.
- `out-n3` **N3 Device limits and anti-sharing.** Bearer-secret model. Rate limits are the only anti-abuse control. No device identity is stored.
- `out-n4` **N4 Traffic proxy or gateway.** Creator's service calls the platform. No customer traffic touches the platform.
- `out-n5` **N5 Money refunds.** Failed operations release the hold. Funds land in the creator's provider account; the platform never moves money.
- `out-n6` **N6 Marketplace and payouts.** Buyers arrive through creator links only. No discovery surface, no payout ledger.
- `out-n7` **N7 Batch usage allocation.** One hold per operation. Revisit only with measured load evidence. Optional batch settle is a creator-side choice, not a platform feature.
- `out-n8` **N8 Outbound webhooks to creators.** The claim result is returned synchronously. The creator polls for anything else. No retry queue in V1.

### Primary flow (buyer path)

The buyer path is primary. A failure there loses money. The creator path runs once per product and can be repaired by support.

1. Buyer opens a creator purchase link naming one product.
2. Buyer pays at the creator's chosen provider. Card data never reaches the platform.
3. Provider callback reaches the platform. Order recorded paid. Duplicate callbacks change nothing.
4. Platform allocates one inventory unit and issues one claim code. Code shown to the buyer.
5. Buyer submits the code once. Code burns. Entitlement created **active** with the product's budget. An access secret is returned. A second submission is refused.
6. Buyer calls the creator's service with the secret. The creator service validates server-to-server.
7. Creator service calls `authorize` with a maximum cost before the operation. It calls `settle` with the actual cost after. The difference returns to the budget.
8. Buyer sees remaining budget in the creator's UI, read from the platform.

### Metering model

- `meter-model` **Hold, then settle.** Token cost is known only after the call. A post-hoc-only model overshoots under concurrency.
- `meter-authorize` `authorize` merges permission check and hold. It reserves the operation's **maximum** cost.
- `meter-cost` Cost per operation is set on the creator's server. A client-sent cost is ignored (AC-9).
- `meter-settle` `settle` records the actual cost and returns the difference. `authorize` and `settle` share one idempotency key.
- `meter-release` `release` returns the full hold on failure or cancellation.
- `meter-ttl` Holds have a short TTL. An expired hold returns its budget exactly once.
- `meter-volume` Two calls per billable operation (`authorize`, `settle`; `release` replaces `settle` on failure). No third call.
- `meter-grain` The budget counts a creator-named integer unit: tokens, calls or credits.

### Provider selection

- `req-provider-per-item` **REQ-P1.** Each product carries its own provider. One creator may sell product A through Stripe and product B through Paddle. Provider is set at product create/edit and cannot change after the first order exists; the creator duplicates the product instead.
- `req-provider-explainer` **REQ-P2.** The dashboard shows real money, not rates: "Buyer pays $5.00. Stripe keeps $0.45. You receive $4.55. That is 9.0% of the sale." Plus one plain sentence on why small sales pay more. No percentage-only view.
- `req-provider-suggest` **REQ-P3.** The platform ranks the creator's connected providers for the current price and marks one suggested. Inputs: price, creator country, buyer region if known, eligibility. Output: ordered list with effective fee in dollars and one reason line each. Advisory only. It never blocks a choice and never connects an account.
- `req-provider-warn` Warn when the effective fee exceeds 15%, and show the minimum price that brings it under 10%.
- `req-provider-fixed` Provider of a live product is immutable because a change breaks buyers' receipts and the provider's tax records.

### Provider fee reference (not spec content — provider documentation)

- Every candidate charges **percentage + fixed per successful transaction**. Never a choice between the two.
- Stripe 2.9% + $0.30 (US list), Paddle 5% + $0.50, Creem 3.9% + $0.40, PayPal standard 2.99% + $0.49, PayPal micropayments 5% + $0.05 under $10 (approval required).
- Crossover: PayPal micropayments wins below about $12.
- Stripe Alipay / WeChat Pay require an overseas entity (EU, AU, CA, HK, JP, NZ, SG, US). Paddle and Creem accept individual creators, including mainland China.
- Exact current numbers live in provider docs and in the fee-model configuration, not in this spec.

## 4 · Acceptance criteria

- `ac-1` Given a paid order, when the provider callback arrives three times, then exactly one order, one unit and one claim code exist.
- `ac-2` Given a claim code, when redeemed twice, then the second attempt is refused and exactly one entitlement exists.
- `ac-3` Given one code, when 50 redemptions run concurrently, then exactly one succeeds.
- `ac-4` Given a budget of 100, when 100 concurrent `authorize` calls request 2 units each, then accepted holds total at most 100 and the rest are denied.
- `ac-5` Given a hold of 10, when `settle` reports 6, then 4 return to the budget and the ledger shows hold 10, settle 6, release 4.
- `ac-6` Given a hold, when `release` is called or the TTL expires, then the full amount returns exactly once.
- `ac-7` Given one idempotency key, when `settle` is retried five times, then the budget is deducted once.
- `ac-8` Given an expired entitlement or a revoked secret, when `authorize` is called, then it is denied. Revocation takes effect within 5 seconds.
- `ac-9` Given a creator config of 3 units per operation, when the request claims 1 unit, then 3 units are held. Client-sent cost is ignored.
- `ac-10` Given a budget of 1 unit, when a 2-unit operation is requested, then it is denied without a hold. A 1-unit operation at exactly the remaining budget is accepted.
- `ac-11` Given any state change, when support queries the audit log, then actor, time, before and after values are present.
- `ac-12` Given a product with a provider, when it has one paid order, then changing its provider is refused.

## 5 · KPIs & failure signal

- **Good:** claim success rate above 99%.
- **Good:** zero overspend incidents per month.
- **Good:** `authorize` p99 under 300 ms.
- **Good:** at least 30% of claimed entitlements show usage within 14 days.
- **Off-switch:** fewer than 30% of creators sell a second product within 60 days. Likely cause: creators still meter by hand.

## 6 · Non-functional requirements

- **Security:** no secret in logs. Access secrets and API keys stored hashed or encrypted. 10× worse = unshippable.
- **Consistency:** one claim creates at most one entitlement, under concurrency. 10× worse = support fixes oversell by hand.
- **Latency:** `authorize` and `settle` p99 under 300 ms.
- **Availability:** 99.9% per month.
- **Webhooks:** inbound callbacks tolerate duplicate delivery. No outbound webhook retry queue in V1.
- **Audit:** every state change has an immutable log row. 10× worse = disputes become unwinnable.
- **Retention:** orders, claims and entitlements kept 7 years. Secrets purged on revocation.
- **Cost:** platform cost per 1k claim codes under $1, **excluding provider fees**. Provider fees are paid by the creator.
- **All targets are provisional.** No volume figure was given. Revisit after 30 days of real traffic.

## 7 · Assumptions & dependencies

- `assume-a1` Creators can run server-side code and store a secret. If false: V1 drops that creator. No browser SDK.
- `assume-a2` Creators have their own login and user registry. If false: platform accounts enter V1 scope.
- `assume-a3` HTTPS server-to-server calls are feasible. If false: refuse. The token is a bearer secret.
- `assume-a4` V1 traffic fits one region. If false: multi-region moves into V1.
- `assume-a5` Creators accept that the platform does not enforce their integration. If false: a proxy or gateway enters V1 scope.
- `assume-a6` Quota is the unit of value. Usage matters more than time. If false: validity rules carry more weight than quota.
- `assume-a7` Each creator connects their own provider account and pays provider fees directly. The platform stores that creator's provider key and callback secret, encrypted. The platform never holds buyer money. If false: the platform becomes merchant of record, which changes the business model.
- **Dependencies:** creator identity with key rotation, a durable transactional store, a delivery channel for claim codes, provider sandbox accounts. None is fixed. Each sits behind an adapter. Each gets a health check and an alert before launch.
- **Parked legal item:** PIPL applies if mainland buyers are served. Data residency is a legal question for counsel, not an engineering choice. Not resolved in this spec.

## 8 · Data requirements

- **Must exist:** creator, creator API key, provider connection, product, inventory unit, order, claim code, claim attempt, entitlement, access secret, budget ledger entry, hold, usage event, audit log row, fee-model configuration row.
- **Must survive a crash or redeploy:** paid orders, issued codes, entitlements, ledger entries, audit rows. Holds are durable with a TTL; a lost hold is a silent budget leak.
- **Edge cases:**
  - A product with no units cannot be purchased.
  - An entitlement with zero usage stays valid until its expiry.
  - Buyer email is optional. The code is shown on screen.
  - A zero-cost operation is rejected. The minimum is 1 unit.
  - A missing or unknown access secret is rejected, never defaulted.
- **Retention:** financial records 7 years. Secrets purged on revocation. Buyer personal data minimal and deletable within 30 days, except where financial records require it.

## 9 · Rollback & recovery

- **Hold made, operation fails:** creator calls `release`, or the TTL returns the budget. No manual action.
- **Settle fails:** retry with the same idempotency key. The hold remains, so spend stays bounded.
- **Crash between hold and settle:** the hold expires and returns its budget. The audit log records an orphan hold.
- **Payment confirmed, issue fails:** retry the issue job. Idempotent on the order id. The buyer sees a pending-delivery message.
- **Provider refund:** the refund callback revokes the entitlement. Revoked access is denied at once.
- **Platform outage:** **fail-closed** for billable calls. Cached read decisions may last up to 30 seconds. This is documented to creators.
- **Worst failure:** overspend. It breaks the one promise R2 makes. Prevent it with atomic holds; prove it with AC-4.

## 10 · Security & compliance

- Access secrets and API keys stored hashed or encrypted. Never logged, never in URLs.
- Claim redemption rate-limited per code, per IP and per creator. A code locks after 10 failed attempts.
- Provider callbacks verified by signature before an order becomes paid.
- Card data never touches the platform. Checkout is provider-hosted. PCI scope stays at SAQ A.
- Buyer email stored only when the creator supplies it. Honest deletion policy within 30 days, except financial records.
- PIPL: applies if mainland buyers are served. Parked as a legal item (see §7).
- No other compliance regime is claimed. No SOC 2, no PCI beyond SAQ A.

## 11 · Verification plan

- **AC-1, AC-2, AC-5, AC-7:** automated integration tests with duplicate and retry injection.
- **AC-3, AC-4:** concurrency harness, 50 and 100 parallel requests against one code and one budget.
- **AC-6, AC-8, AC-9, AC-11:** unit tests for TTL expiry, revocation, cost override, audit assertions.
- **AC-10, AC-12:** unit tests for boundary budgets and provider immutability.
- **Latency, availability:** load test at 2× expected peak. Synthetic probe every minute in staging and production.
- **Provider adapters:** provider sandbox end-to-end run per adapter before launch.
- **REQ-P1, REQ-P2, REQ-P3:** manual check of the dashboard. Two products with two providers; fee shown in dollars; suggestion ordering matches the fee table.
- **Dashboard:** manual check that an order and its entitlement are visible.

## 12 · Link contract

- Upstream: none. This is the root doc.
- Downstream docs must cite this spec when they change: system design (`docs/system-design.md`), architecture (`docs/architecture.md`), and dev tasks in this repo.
- `design/design-doc.md` is the frozen original input. Where this spec and that draft disagree, this spec wins.
