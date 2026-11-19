<!-- specs:locked:4441383 2026-11-18 type=system-design -->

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
| `comp-api` Creator API | Identity-provider-authenticated, operator-provisioned creator control plane: Plans and versions, sellable items, provider connections, keys, orders and reads. Hosts the allowlisted buyer purchase routes with separate public-route middleware. | Let an unprovisioned user access creator data or a buyer route access creator management data. Move money. Initiate refunds. |
| `comp-usage` Usage API | Hot path: `authorize`, `settle`, `release`, balance read. Separate deployable. | Create offers. Read audit history. |
| `comp-commerce` Commerce | Authoritative platform state for orders, provider events, reservation attempts, fulfillment, purchase handles, claim issuance and order alerts. Coordinates checkout, verified payment, reservation consumption, purchase recovery, claim creation, and alert delivery from stored rows. | Meter usage. Evaluate budgets. Infer payment from a browser redirect. Send a webhook to a creator-chosen endpoint. |
| `comp-entitlement` Entitlement | Entitlement lifecycle, access secrets, revocation and policy. | Create orders. Hold budget. |
| `comp-ledger` Budget ledger | Holds, settles, releases. The single authority for remaining quota. | Judge validity. Know offer or payment rules. |
| `comp-creator-integration` Creator Integration | Creator API adapter for creator metadata, atomic fulfillment reservation and idempotent reservation confirmation. Validates responses and writes validated metadata cache. | Own orders or provider state. Decide payment. Cache availability. |
| `comp-provider` Provider adapters | Create hosted checkout, verify signed inbound payment notifications, pass verified events to Commerce. | Write order state. Initiate refunds. Treat browser redirects as proof of payment. |
| `comp-delivery` Delivery | Shows the claim on the purchase status page; email is optional and best-effort, retried three times. | Generate claim codes. Retry beyond three attempts. |
| `comp-dashboard` Dashboard | OIDC or GitHub sign-in plus creator UI for Plan and sellable-item setup, provider choice, fees, orders, entitlements and reads. A creator tenant must be operator-provisioned and linked to the signed-in user. | Perform state changes the API cannot perform. |
| `comp-audit` Audit | Append-only log of every state change, including operator tenant provisioning and recovery. | Update or delete a row. Act as a decision cache. |

- `comp-purchase` Purchase routes are an allowlisted module in the Creator API deployment. They serve public item view, checkout start, purchase-status/claim retrieval, and purchase-handle recovery. They use separate public-route middleware. They are not a separate deployable.
- `comp-deploy` The Usage API is a **separate deployable** from Commerce. Different scaling curve, different failure budget (fail-closed). Purchase routes and Creator Integration add no V1 deployable.
- `comp-owner` One owner in V1. No team split yet.
- `comp-tenant` One creator account is one tenant. Services and database are shared. Creator-owned reads and writes are tenant-scoped. Teams and organizations that group creator accounts are out of scope.

## 2 · Data model

- `data-principle` **Budget is a sum over an append-only ledger, not a column updated in place.** A column cannot answer "why is the balance 42?" and cannot be replayed after a bug.
- `data-units` Usage quota is count-based integer units. Price is stored as integer minor currency units with a currency code.
- `data-tenant` One creator account is one tenant and has exactly one linked platform user in V1. A platform user may be linked to at most one tenant. A platform operator provisions the tenant and user mapping in one transaction and writes an audit record; self-service tenant creation and user-to-tenant management are out of scope. Creator-owned records carry `creator_id`: provider connection, Plan, Plan version, sellable item, metadata cache, order, reservation attempt, order alert, claim, entitlement and audit record. For dashboard requests, derive `creator_id` only from the verified provider session's provisioned `(issuer, subject)` mapping. For creator server calls, derive it from the validated API key. Never trust caller-supplied tenant IDs. Scope every creator read and write to trusted identity context. Tenant-aware foreign keys and uniqueness constraints prevent cross-creator links. Per-creator databases, schemas, compute, teams and multi-creator organizations are out of scope.
- `data-tree` Entity tree:

```text
platform_user (issuer, subject; unique)
creator (tenant) ─┬─ one linked platform_user
                  ├─ creator_key (several, revocable)
                  ├─ notification_email (encrypted at rest)
                  ├─ provider_connection (one per provider)
                  ├─ plan ── plan_version (immutable offer)
                  │           └─ plan_operation (name → maximum cost)
                  └─ sellable_item ─┬─ plan_version_id
                                   ├─ creator endpoint + product_ref
                                   └─ metadata_cache (display fields, fetched_at, expires_at)
operator_provisioning_audit (actor, platform_user, creator_id, timestamp)
order ─┬─ creator_id + plan_version + purchase_snapshot
       ├─ optional recovery_email + deletion_at
       ├─ provider_event (provider + event_id, deduplicated)
       ├─ reservation_attempt (attempt key, result, reservation_id, expiry)
       ├─ checkout_session (idempotency-key hash, provider checkout URL encrypted)
       ├─ purchase_handle (order_id, nonce, key version, token hash, issued_at, expires_at)
       ├─ claim_code (one claimable unit after fulfillment)
       └─ alert (one per type; created_at, next_attempt_at, attempts, delivered_at, last_error)
recovery_challenge (email_hash, code_hash, expires_at, attempts, used_at)
recovery_session (session_hash, eligible_order_ids, expires_at)
claim_attempt (every redemption try, success or fail)
entitlement ─┬─ creator_id + access_secret_hash + revoked_at
             ├─ usage_event
             └─ ledger_entry (hold | settle | release | expire)
audit_log (append-only, creator_id)
fee_model (provider rate table, with confirmed_at)
```

- `data-ledger` `ledger_entry`: `entitlement_id`, `kind`, `units`, `idempotency_key`, `hold_id`, `created_at`. Balance = settles and expires, minus open holds.
- `data-hold` `hold`: `entitlement_id`, `units`, `idempotency_key`, `expires_at`, `state` (open / settled / released). A separate row so the TTL sweeper can find it. The ledger records usage; the hold row records pending state.
- `data-plan` `plan_version`: immutable price, currency, quota amount and unit, validity duration, and metering rules. A sellable item points to one Plan version. Editing a Plan creates another version; existing orders retain their purchased version.
- `data-metadata` `metadata_cache`: validated `product_ref`, `name`, `description`, `image_url`, `fetched_at`, and `expires_at`. Five-minute TTL. Availability is never stored here.
- `data-order` Order snapshot: Plan version, price, currency, quota, validity, provider, creator product reference, optional recovery email encrypted at rest, keyed email hash for lookup, deletion time, and displayed metadata used at purchase. Later edits do not change the snapshot. Delete the email and keyed hash no later than 30 days after checkout. After deletion, support may recover an unredeemed claim only after verifying payment in the provider dashboard.
- `data-reservation` `reservation_attempt`: order ID, persisted attempt key, state, reservation ID, expiry, and last result. Each deliberate replacement reservation uses a new attempt key; retrying one attempt reuses its key.
- `data-alert` `alert`: `creator_id`, `order_id`, `type` (`confirmation_pending`, `replacement_unavailable`, `resolution_required`), `created_at`, `next_attempt_at`, `attempts`, `delivered_at` and `last_error`. The primary key is `(creator_id, order_id, type)`, so one order records at most one alert of each type. Write the row before any delivery attempt. Delivery retries from the row with capped backoff until the operator webhook accepts it. A row exists whether or not delivery succeeds, so the creator dashboard reads the same facts. No creator-chosen endpoint is called.
- `data-creator-email` Store one notification email per creator, encrypted at rest with the commerce encryption key. Its only purpose is creator account notices. Order alerts do not use it. The creator sets or clears it from the dashboard; removing the creator tenant deletes it.
- `data-checkout-session` `checkout_session`: creator ID, sellable-item ID, order ID, checkout-start idempotency-key hash, provider checkout idempotency key, provider checkout URL encrypted at rest, and expiry. The key hash is unique on `(creator_id, sellable_item_id, idempotency_key_hash)`. A repeated checkout-start key returns the same order and provider checkout URL; it creates no new order, reservation, or provider checkout.
- `data-purchase-handle` `purchase_handle`: order ID, random nonce, handle-key version, purchase-handle hash, issue time, and expiry. Derive the same high-entropy handle from the nonce and versioned server key on retry. Retain each key version until all handles that use it expire. A handle lasts 30 days from issuance. Verified email recovery issues a fresh 30-day handle for one selected order. Store only its hash. For browser checkout and recovery, the Creator API sets the raw handle in an `HttpOnly` cookie scoped to `/v1/public/purchase` and omits it from the JSON body. Non-browser clients may read the `Set-Cookie` value and use the existing authorization-header transport. The operator support-recovery route continues to return the handle to the authorized operator.
- `data-order-states` Payment and fulfillment are separate facts. Payment: `pending | paid | failed`. Fulfillment: `awaiting_reservation | awaiting_payment | pending_confirmation | fulfilled | resolution_required`. A timeout remains pending and retryable. `resolution_required` follows an explicit expiry/unavailable response and failed replacement reservation. A claim is issued only when payment is paid and fulfillment is fulfilled. A support recovery must not change payment or fulfillment state.
- `data-idem` Idempotency keys live on ledger entries (unique per entitlement), claim attempts (unique per code), provider events (unique per provider + event ID), reservation attempts, provider checkout, reservation confirmation, checkout-session creation, purchase-handle creation, and recovery-code verification. A repeated checkout-start request with the same item and idempotency key returns the original order and checkout URL; it creates no new order, reservation, or provider checkout. Persist the provider checkout idempotency key before the outbound call and reuse it to recover an uncertain result. Encrypt the provider checkout URL at rest. Consume each recovery code atomically at most once; consume a code and create its recovery session in one transaction. Create replacement handles idempotently for the selected order.
- `data-stale` Dashboard reads may lag by seconds. A Usage API decision never reads a replica. Expired metadata is not presented as current. A purchase decision never uses cached availability. Recovery requests do not disclose whether an order/email match exists. A recovery session exposes only the eligible orders bound to the verified email and expires after 10 minutes.
- `data-empty` An entitlement with no usage event is accepted. Balance equals the Plan quota. Valid until expiry. An unprovisioned user has no creator tenant context and is denied creator-management routes. A sellable item without a valid Plan version, HTTPS endpoint, or stable product reference is rejected. Empty, malformed, oversized or mismatched metadata is rejected.
- `data-writers` Creator API writes platform-user mappings, creator keys, provider connections, Plans, Plan versions and sellable items, and writes or clears the creator notification email. An operator-provisioning action creates a tenant and its one-user mapping atomically and appends an audit record. Creator Integration writes metadata cache rows. Commerce writes orders, purchase handles, checkout sessions, recovery emails, challenges, reservation attempts, provider events, claim codes and order alerts. Recovery verification writes short-lived recovery sessions with eligible order IDs captured at verification time. Entitlement writes entitlements and secrets. The operator revocation route sets the revocation time, purges the secret hash and appends an audit row. Ledger writes ledger entries and holds. Every creator-owned write is tenant-scoped. Audit is appended by every component and read by none.

## 3 · Boundaries & interfaces

- `if-principle` Every cross-component call has a frozen request and response. A shared schema is frozen here so the two sides can change independently.

### Call graph

```text
BUYER ──► PUBLIC PURCHASE ROUTES ──► COMMERCE ──► CREATOR INTEGRATION ──► CREATOR SERVICE
                     │                 │                                  (metadata / reserve / confirm)
                     │                 ├────────► PROVIDER ADAPTERS ◄──────── PAYMENT PROVIDER
                     │                 │           (checkout / verify)       (hosted checkout / signed event)
                     │                 ├────────► ENTITLEMENT ──► DELIVERY (claim status page)
                     │                 └────────► AUDIT
                     │
DASHBOARD ──► CREATOR API ──► COMMERCE (creator-scoped management)
                                  │
CREATOR SERVICE ──► USAGE API ──► BUDGET LEDGER
                                  │
                                  └──────────────► AUDIT
```

- `if-usage` **IF-1 · Usage decision.** `POST /v1/usage/authorize` → `{entitlement_id, access_secret, operation, idempotency_key}`. The caller presents the creator API key and the buyer's access secret. The platform compares the secret's hash with the stored value and reads the entitlement in the same transaction as the balance check. A missing, mismatched, revoked or purged secret is denied. Response: `{decision, hold_id, units_held, remaining, expires_at}`. Check and reserve are one transaction. No cached decision: revocation applies to the next call.
- `if-settle` **IF-2 · Settle.** `POST /v1/usage/settle` → `{hold_id, actual_units, idempotency_key}`. Response: `{settled, units_returned, remaining}`. The same key is accepted by authorize and settle; a retry returns the original response.
- `if-release` **IF-3 · Release.** `POST /v1/usage/release` → `{hold_id, idempotency_key}`. Response: `{released, remaining}`. Called on failure, or by the TTL sweeper.
- `if-commerce` **IF-4 · Commerce → Entitlement.** `create_entitlement(order_id, plan_version_id)` → entitlement row when the buyer redeems the issued claim. The order must already have confirmed payment and fulfillment. Entitlement becomes active at redemption. Idempotent on `order_id`.
- `if-callback` **IF-5 · Provider → Commerce.** The adapter verifies signature and provider account, then calls `payment_confirmed(provider, event_id, order_id, amount, currency)`. Idempotent on `(provider, event_id)`. The adapter never writes order state.
- `if-audit` **IF-6 · Audit.** Every component calls `audit.append(actor, creator_id, entity, action, before, after)`. Append-only. No component reads audit to make a decision.
- `if-balance` **IF-7 · Balance read.** `GET /v1/entitlements/{id}/balance` → `{remaining, held, state}`. Read-only.
- `if-entitlement-list` **IF-19 · Entitlement list.** `GET /v1/entitlements?limit=` returns one row per entitlement with `id`, `order_id`, `plan_version_id`, `quota`, `expires_at`, `revoked_at`, `created_at`, `slug`, `buyer_ref`, `used`, `held`, `remaining` and one `state` word. One SQL statement aggregates settled units from `ledger_entry` and open units from `budget_hold`, so the page makes one request and no per-row balance request. `buyer_ref` is a mask derived from the checkout's `purchase_handle_hash`, never the handle and never an email: the platform does not keep a buyer email in the clear. State precedence is `revoked` over `expired` over `issued` (no settled or held units) over `spent` (nothing remains) over `nearly_spent` (at most 20 percent remains) over `active`.
- `if-revoke` **IF-18 · Entitlement revocation.** `POST /v1/operator/entitlements/{id}/revoke` requires the operator token. In one transaction it sets `revoked_at`, purges `access_secret_hash`, and appends an audit row with before and after state. It is the only revocation path in V1. New `authorize` calls are denied; `settle` and `release` for holds taken before revocation still work; the TTL sweeper still expires open holds.
- `if-item-view` **IF-8 · Public item view.** `GET /v1/public/items/{slug}` returns validated display metadata and Plan price, currency, quota and validity. It does not return cached availability. If display metadata is expired, Creator Integration refreshes it before responding. Invalid or failed refresh returns unavailable. This route exposes one published item only.
- `if-checkout` **IF-9 · Start checkout.** `POST /v1/public/checkouts` accepts `{sellable_item_slug, idempotency_key}`. Scope the key to `(creator_id, sellable_item_id)` and store its hash. A repeated key returns the original order result. Commerce snapshots the Plan and metadata, persists the order and reservation-attempt key, then calls Creator Integration. After a valid reservation, Provider Adapter creates hosted checkout with a persisted order-scoped idempotency key. Encrypt and persist the provider checkout URL. Derive the same purchase handle from a random persisted nonce and versioned server key; store only its hash. Set the handle in an `HttpOnly` cookie and return `{checkout_url}` in the JSON body. A retry after an uncertain result returns the same URL and resets the same cookie without creating another order, reservation, or provider checkout. The buyer's HTTP request ends here; it does not stay open through payment. Do not start provider checkout without a valid reservation.
- `if-metadata` **IF-10 · Creator metadata.** Creator Integration fetches a bounded, versioned JSON response from the configured HTTPS endpoint using the stable `product_ref`. Required fields: matching `product_ref`, `name`, `description`, `image_url`. Reject malformed, oversized or mismatched responses. Cache validated fields in PostgreSQL for five minutes. Availability is not part of metadata.
- `if-reserve` **IF-11 · Reserve fulfillment.** Send `{product_ref, attempt_key}`. Creator service atomically returns `{status: "unavailable"}` or `{status: "reserved", reservation_id, expires_at}`. Repeating one attempt key returns the same result. Creator service owns capacity and expiry. Require enough remaining reservation lifetime to complete provider checkout.
- `if-confirm` **IF-12 · Consume reservation.** After verified payment, send `{reservation_id, confirmation_key}`. Confirmation is idempotent. Creator returns `consumed` on success, including retries, or a typed `expired | unknown` rejection. Commerce issues a claim only after confirmation succeeds. Abandoned reservations expire at the creator; V1 has no explicit release call.
- `if-payment` **IF-13 · Provider payment notification.** Verify signature, provider account, amount, currency and event ID, then pass the event to Commerce. Deduplicate by `(provider, event_id)`. A browser redirect never changes payment state. Duplicate notifications return the recorded result and create no duplicate claim.
- `if-status` **IF-14 · Purchase status and claim.** `GET /v1/public/purchase` accepts the purchase handle in an `HttpOnly` cookie or an authorization header, never in a URL. Browser clients use the cookie; non-browser clients may use the header. If both are present, the handle values must match or the request is denied. The route returns payment and fulfillment state and includes the claim only after both are complete and until the claim is redeemed. The handle authorizes one order only, cannot call creator or Usage API routes, and is stored hashed. It expires 30 days after issuance. A redeemed claim's access secret cannot be recovered. After email-code verification, `GET /v1/public/purchase-recovery/orders` accepts the short-lived recovery session and returns only eligible unredeemed orders bound to that session. `POST /v1/public/purchase-recovery/handle` accepts the session and one selected order ID, then idempotently issues a fresh handle for that order only. For browser clients, it sets the handle in the `HttpOnly` purchase cookie and omits the handle from the JSON body; non-browser clients can use the existing authorization-header transport.
- `if-browser-status` Provider redirects the buyer to a generic status page. The Creator API sets the purchase handle in an `HttpOnly` cookie scoped to `/v1/public/purchase` when checkout or recovery issues it; set `Secure` on HTTPS and use a 30-day cookie lifetime. Use `SameSite=Lax` for same-site deployments. For a cross-site dashboard, use `SameSite=None; Secure`, credentialed CORS, and the exact configured `DASHBOARD_ORIGIN`. The browser never reads the handle. On return, the page calls `GET /v1/public/purchase` with credentials; the API reads the cookie. The JSON response never includes the handle. On checkout or recovery, the API does not include the handle in the JSON body. The cookie holds one handle at a time; a later checkout or recovery replaces it. A buyer who needs an earlier order can use email recovery to select it and receive a fresh handle. For a dashboard on a different site, use `SameSite=None; Secure` and credentialed CORS restricted to `DASHBOARD_ORIGIN`. If a request includes both cookie and authorization-header handles, accept only if they match. When status returns the existing generic not-found response for an invalid or expired handle, clear the cookie using the same path and cookie attributes. On return, check immediately, then poll every five seconds for up to two minutes. Offer a manual “Check status” button. Stop polling when fulfilled or `resolution_required`; after two minutes, keep manual checking available. Browser return is not payment proof. The optional checkout email has a collapsed “Why add an email?” disclosure with this text when expanded: “We’ll use this email only to help you recover access to this purchase if you lose the purchase link. It is not a buyer account and we will not use it for marketing.” The buyer can continue without email.
- `if-reconcile` Persist payment and fulfillment independently. A PostgreSQL-backed sweep retries timed-out reservation or confirmation calls with the same idempotency key. Record one alert when reservation confirmation remains pending for 15 minutes; notify the platform operator on the operator alert webhook and show the alert in the creator dashboard; continue retrying without a deadline. A timeout never sets `resolution_required` or permits a support override. Explicit expiry/unavailability permits one replacement reservation with a new persisted attempt key. Duplicate provider events cannot create duplicate attempts. If replacement is rejected, set `resolution_required`; creator resolves fulfillment or refund directly with the provider. No broker or platform refund API in V1.
- `if-recovery` **IF-15 · Purchase recovery.** `POST /v1/public/purchase-recovery` accepts the buyer's email and always returns the same generic response. If one or more unredeemed orders match an email still within their 30-day retention window, send a six-digit code to that address. Do not identify order count, order status, or whether a match exists. `POST /v1/public/purchase-recovery/verify` accepts email and code; return a short-lived recovery session only if the code is valid. The code expires in 15 minutes, is single-use, stored hashed, and permits at most five attempts. Rate-limit both routes by IP and keyed email hash. The recovery session expires after 10 minutes and grants access only to eligible unredeemed orders associated with that verified email. A recovery-session order-list route returns only those orders; selecting one issues a new 30-day handle idempotently. Delete the email, keyed hash, challenges and sessions no later than day 30 after checkout. Recovery never returns a redeemed access secret. After deletion, automated recovery is unavailable.
- `if-alerts` **IF-16 · Creator alert list.** `GET /v1/alerts?limit=` requires a verified OIDC or GitHub session or creator API key and derives the creator from it. Returns `{alerts: [{type, order_id, created_at, attempts, delivered_at, last_error}]}` for that creator only, newest first, with the same bounded limit as the audit read. Read-only; it changes no state and reads no audit row.
- `if-notifications` **IF-17 · Creator notification email.** `PUT /v1/notifications` accepts `{email}` or `{email: null}` from a verified OIDC or GitHub session or creator API key. It encrypts and stores the email, or deletes it when null. It returns only a masked form, never the stored value. The address is not verified in V1 and no order alert reads it.
- `if-endpoint-security` Creator endpoint requests require HTTPS and per-creator encrypted credentials. Disable redirects. Reject loopback, private and link-local destinations; validate resolved destinations on every request. Enforce strict timeouts and response-size limits. Never forward creator credentials across hosts.
- `if-tenant-security` Creator dashboard routes require a verified OIDC or GitHub session mapped to a provisioned creator tenant; derive creator identity from that mapping and pass it as trusted context. Creator server routes derive identity from the validated creator API key. Every creator query and write includes trusted creator ID. Composite tenant-aware constraints reject cross-creator references. Unprovisioned users are denied creator-management routes. Public routes authorize by published item slug, a matching purchase-handle hash, or a short-lived recovery session created after email-code verification. The recovery session lists only its bound eligible orders and cannot read another buyer's order. A handle or recovery response cannot enumerate or infer other orders. Operator provisioning is performed through a controlled, audited admin-only procedure; it is not an ordinary creator route.
- `if-oidc` **Creator sign-in.** Complete the OIDC or GitHub OAuth 2.0 authorization-code flow with state and PKCE; OIDC also carries a nonce. GitHub returns no `id_token`: read the identity from `GET /user` and use the numeric account id as the subject, never the email. Use a server-managed session cookie with `Secure`, `HttpOnly` and `SameSite`. Do not store provider tokens or creator API keys in browser storage. The platform user is keyed by `(issuer, subject)`; only an operator-provisioned user-to-tenant mapping grants creator access. Sign-in alone does not create a tenant.

### Storage contract

- `store-req` **Required properties:** multi-row transactions; unique constraints that block concurrent claim redemption and concurrent ledger holds; durable before a response is returned; read-your-writes inside a transaction; database-backed TTL and reconciliation sweeps.
- `store-choice` The database product is selected by the architecture layer.
- `store-mandate` A **relational store is mandatory** for the ledger, claims, tenant constraints and order state. A document store without cross-row transactions cannot uphold spec AC-3, AC-4 or AC-15 without a custom locking layer. Do not build that layer in V1.

## 4 · Failure modes

- `fail-f1` **Storage down:** Usage API denies every call (fail-closed). Dashboard shows an error banner. New checkout does not start without durable order and reservation state. Reconciliation work is never queued only in memory. Dashboard sign-in and creator access fail closed if identity validation or the user-to-tenant mapping is unavailable.
- `fail-f2` **Ledger slow:** Usage API has a hard 250 ms timeout. Past it, deny.
- `fail-f3` **Callback invalid:** reject with 400, log the attempt, never mark the order paid.
- `fail-f4` **Callback duplicate:** accept with 200, change nothing, reply from the recorded event.
- `fail-f5` **Delivery down:** the claim remains available on the purchase status page. Claim-delivery email is best-effort, retried three times. Recovery-code email is required for recovery; if email delivery fails, return the same generic response and allow the buyer to retry within the 30-day window.
- `fail-f6` **Audit write fails:** the state change is rejected. No state change without a trail.
- `fail-f7` **Entitlement expired or revoked, ledger has balance:** the entitlement decision wins. Deny new decisions; open holds still settle or expire.
- `fail-creator-timeout` **Creator metadata or reservation timeout:** do not start checkout. Retry the same persisted attempt key to recover an uncertain reservation result. Never create a second reservation because a response was lost.
- `fail-creator-invalid` **Creator response invalid or endpoint unsafe:** reject and audit it; item is not purchasable. Do not start checkout.
- `fail-browser-return` **Buyer returns before provider notification:** show payment pending. Status checks read stored server state only. Never trust browser parameters as payment proof.
- `fail-confirm-timeout` **Reservation confirmation times out after payment:** retain payment as paid, keep fulfillment `pending_confirmation`, retry with the same confirmation key using capped backoff, and issue no claim. If still pending after 15 minutes, record one alert, notify the platform operator on the operator alert webhook, and show the alert in the creator dashboard; keep retrying and leave the order pending. A timeout alone never sets `resolution_required`. Set that state only after an explicit expiry/unavailability result and a failed replacement reservation. Support cannot override the fulfillment state.
- `fail-late-payment` **Reservation expired after payment:** attempt one replacement reservation. If explicitly unavailable, set `resolution_required`, issue no claim, record one alert, notify the platform operator, and show it in the creator dashboard. Creator handles any refund directly in the provider dashboard; platform does not initiate refunds.
- `fail-purchase-handle` **Purchase handle invalid or expired:** return a generic not-found/denied response. Do not reveal whether another order exists. A buyer with a recovery email may request a one-time recovery code and fresh handle within 30 days of checkout. Recovery codes expire after 15 minutes, are single-use and stored hashed, allow at most five attempts, and are rate-limited by IP and email hash. Delete the optional email and its searchable hash no later than 30 days after checkout. A buyer without email or whose recovery email has expired contacts creator support; support verifies payment in the provider dashboard before helping recover an unredeemed claim. Never recover a redeemed access secret.
- `fail-cross-tenant` **Cross-tenant ID supplied:** return generic not-found/denied and make no state change. Audit the rejected attempt without exposing another tenant's data.
- `fail-unprovisioned-user` **User has no operator-provisioned tenant mapping:** allow identity-provider sign-in, but deny creator-management routes and return no tenant data. If identity validation or the mapping store is unavailable, fail closed.
- `fail-garbage` **Garbage in:** unknown operation, negative units, unknown hold, unknown secret, malformed metadata or cross-tenant reference → 4xx plus an audit row. No defaults.
- `fail-worst` **Worst system-wide failure:** overspend. It breaks the non-negotiable outcome in spec §2 and the recovery rule in spec §9. Additional critical purchase failures are payment captured without confirmed fulfillment, and cross-tenant data access. Prevent premature access with verified payment and idempotent reservation consumption before claim creation. Prevent cross-tenant access with tenant-scoped queries and constraints; prove with isolation tests.
- `fail-decision` Fail-closed is the default for every billable and purchase path. Fail-open exists nowhere in V1.

## 5 · Scale assumptions

- `scale-assumed` **All numbers are assumptions, not measurements.** Revisit at 30 days.
- `scale-peak` 100 operations per second at peak.
- `scale-creators` 100 creators.
- `scale-entitlements` 100k active entitlements in year one.
- `scale-writes` About 10 ledger rows per operation.
- `scale-size` About 10 GB of ledger per year.
- `scale-10x` At 10× the peak, the Usage API needs horizontal scaling. The ledger stays one write authority until measurement says otherwise. Buyer-status polling is bounded to two minutes; manual checks remain available.

## 6 · Link contract

- Upstream: `docs/spec.md`.
- Referrers: `README.md`, `docs/spec.md`, `design/design-doc.md`, `docs/architecture.md`. Future dev-task docs must cite this design when they change its component, data, interface, failure or scale decisions.
