# Five-area re-review — 2026-11-11

Re-review of the five areas whose review tasks recorded no verdict. No verdict is
recorded for those closed tasks. This note reports what is still wrong.

- Reviewed tree: `219e20d` (master, clean).
- Inputs: locked `docs/spec.md`, `docs/system-design.md`, `docs/operations.md`, the code and its tests.
- Checks: `nix develop -c pnpm check` → exit 0. `env -u DATABASE_URL nix develop -c pnpm test:integration` → exit 1 with `DATABASE_URL is required for integration tests`.

## 1. Operator support recovery — finding

Area: `t-8b47555fdd74` / dev `t-439ee1556a915551`.

Verified in code and tests:

- The route requires the operator token and takes the actor from `OPERATOR_ID`, not the body (`apps/creator-api/src/server.ts:708-729`; `apps/creator-api/src/server.test.ts:1356-1499`).
- The order row and its claim are locked `FOR UPDATE`; the order must be `payment_status = 'paid'` with an existing unredeemed claim (`packages/db/src/commerce.ts:1611-1668`; `packages/db/src/support.integration.test.ts`).
- The handle is replaced in one transaction; payment and fulfillment are untouched; a retry returns the same deterministic handle.
- `support_recovery_audit` is append-only in the database (`packages/db/migrations/0013_support_recovery.sql`).

**Still wrong: the reissue is not in the audit log.** `issueSupportHandle` writes only `support_recovery_audit` (`packages/db/src/commerce.ts:1661-1667`). It does not append to `audit_log`, and nothing reads `support_recovery_audit` — no route and no store method. So support cannot query this state change through the audit log, and the row carries `actor_id`, `reason` and `occurred_at` but no before/after values. This contradicts:

- spec `ac-11` — "Given any state change, when support queries the audit log, then actor, time, before and after values are present" (`docs/spec.md:113`);
- spec `scope-audit` — every state change recorded and queryable (`docs/spec.md:43`);
- system design `if-audit` — every component calls `audit.append(...)` (`docs/system-design.md:115`).

The equivalent email-recovery handle replacement does append to `audit_log` with `before`/`after` (`packages/db/src/commerce.ts:1605`; use case at `packages/application/src/commerce.ts:1345-1384`). The support path is the outlier. `docs/operations.md:241-243` documents the dedicated table, so this is a design gap, not an implementation slip.

Fix shape: append an `audit_log` row in the same transaction with before/after handle state (for example `{keyVersion, expiresAt}`), and either drop `support_recovery_audit` or read it from an audit route. `GET /v1/audit` reads only `audit_log` (`packages/db/src/reads.ts:169-190`).

## 2. Stripe account binding and security fixes 1-7 — no remaining defect found

Area: `t-959feb6dd7e5` / dev `t-cfbe5bd6c5bbd1aa`.

- Checkout is created on the connected account (`stripeAccount`, `packages/providers/src/stripe.ts:98`) and the webhook event account must match the provisioned account (`packages/providers/src/stripe.ts:135-139`; tests `stripe.test.ts:200-236`).
- Payment is bound to the order's provider connection, provider session, amount and currency (`packages/application/src/commerce.ts:773-791`; `packages/db/src/commerce.ts:592-606`).
- `resolution_required` is refused by `completeFulfillment` (`packages/db/src/commerce.ts:1152-1156`), the confirmation sweep selects only `pending_confirmation` (`packages/db/src/commerce.ts:979`), and payment recording skips confirmation in that state (`packages/application/src/commerce.ts:804-808`).
- The checkout idempotency payload hash covers the normalized recovery email (`packages/application/src/commerce.ts:925-933`) and a changed payload is rejected (`packages/application/src/commerce.ts:979-983`; DB test `commerce.integration.test.ts:457`).
- Paddle verifies the pre-tax subtotal and `business_id` (`packages/providers/src/paddle.ts:205-223`; test `paddle.test.ts:164`).
- `TRUST_PROXY=true` is refused at startup (`apps/creator-api/src/index.ts:58-66`).
- Cookie-authenticated unsafe methods require same-origin or the configured dashboard origin (`apps/creator-api/src/server.ts:160-171`; test `server.test.ts:898`).

Observation, not a defect: no test proves that changing only `recovery_email` changes the checkout payload hash. The DB test covers changed payloads generically.

## 3. Dashboard access revocation note — no defect found

Area: `t-954027205734` / dev `t-2dcf25a1f0e70c4a`.

The note (`docs/operations.md:159-166`) matches the code: `sessionCreator` re-reads the `creator_user` mapping on every request (`packages/application/src/session.ts:177-187`; `packages/db/src/reads.ts:65-75`); the session cookie lifetime is 8 hours (`packages/application/src/session.ts:8`); no route removes a mapping, so removal is a direct database change; API tokens are revoked by the operator API token route.

## 4. Integration suite fails closed — verified

Area: `t-1880bf915b35` / dev `t-c45d0b4747fac4f6`.

`packages/db/vitest.integration.config.ts:5` throws `DATABASE_URL is required for integration tests` when the variable is unset. Ran the declared command: `env -u DATABASE_URL nix develop -c pnpm test:integration` exits 1 with that message.

Observation: this guarantee covers `test:integration` only. `pnpm test` (part of `pnpm check`) still skips the `*.integration.test.ts` suites when `DATABASE_URL` is unset. That matches the spec's verification plan (`docs/spec.md:206`), but `pnpm check` alone does not prove the integration suite ran.

## 5. Security review outcome — claim stands

Area: `t-60f7133a4736` / dev `t-210e9e83de4c6e84`.

Re-read the security-sensitive paths: OIDC state/nonce/PKCE and signed session cookie (`packages/providers/src/oidc.ts`, `packages/application/src/session.ts`); usage authorize secret hash, revocation and atomic ledger (`packages/db/src/ledger.ts`); claim and recovery rate limits, generic responses and hashing (`packages/application/src/commerce.ts:1180-1345`, `packages/db/src/commerce.ts:1200-1520`); provider signature and account binding for Stripe, Paddle and PayPal; creator-endpoint SSRF defenses (`packages/providers/src/creator-http.ts`); tenant scoping of creator reads; encrypted credential storage.

I found no finding at or above the review's >=8 confidence threshold on this tree. The audit gap in section 1 is a spec deviation (audit completeness), not a data-exposure finding. Below-threshold observations already noted by that review still hold:

- The CSRF hook lets any request that carries an `Authorization` header skip the cookie-origin check (`apps/creator-api/src/server.ts:163`). A cross-site page cannot set that header without a preflight the CORS policy refuses.
- The purchase cookie sets `Secure` only when `request.protocol` is `https` or the dashboard is cross-site (`apps/creator-api/src/server.ts:981-994`). Behind a TLS proxy this depends on `TRUST_PROXY` being set to a proxy address list.
