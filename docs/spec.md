<!-- specs:locked:1d7e84d 2026-12-27 type=spec -->

## Link contract
- **upstream** (this doc relies on): none
- **referrers** (must cite this when they change): README.md, docs/system-design.md, docs/architecture.md, design/design-system.md

# V1 Spec — Digital Product Distribution and Entitlement Platform

**Status:** locked
**Version:** 1.54
**Last owner decision:** 2026-12-27 — Bun 1.5 runtime and toolchain (item 450). Every app, job and script runs on Bun 1.5.0; the full test map runs with `bun run check` and the PostgreSQL integration suites with `bun run test:integration`.
**Previous owner decision:** 2026-12-25 — Six-theme Marketplace storefront (item 441, owner approval via ann msg_f60d0119c699). The buyer storefront has six themes: Slip (default), Exhibit, Index, Pillow, Prompt and Stamp. Each theme offers three closed accent choices: Slip Rust/Pine/Navy, Exhibit Amber/Sky/Lime, Index Cobalt/Green/Plum, Pillow Bubblegum/Grape/Sea, Prompt Phosphor/Ice/Ember, Stamp Tomato/Acid/Bubblegum; changing theme resets the accent to the new theme's default. Three closed toggles apply to all six themes: project Offer list `cards` | `rows` (default rows for Slip, Index and Prompt; cards for Exhibit, Pillow and Stamp), project Cover style `image` | `art` | `type` (default `image`), and per-offer Gallery layout `grid` | `large` (default `grid`); a null toggle means the theme default. The platform serves 36 bundled theme SVGs (cover, four offer covers and mark per theme) under `/media/defaults/`; they count zero creator quota. An empty or failed project cover falls back to `<theme>-cover.svg` for `image`/`art`, or to the theme's typographic cover for `type`; an empty or failed offer cover falls back to `<theme>-offer-N.svg` by 1-based offer position cycling `((position - 1) mod 4) + 1`. There are no default marks or galleries. The seller-facing Marketplace settings and offer Edit sheet expose these choices, theme art buttons, type covers and a non-blocking missing-media checklist.
**Earlier owner decision:** 2026-12-25 — three-state availability and buyer retry (item 442). Public item and project-offer responses add `availability`: `available` when the creator answers true, `unavailable` when it answers false (trimmed reason, or `the seller's service is not answering` when empty), and `unknown` when the answer times out, fails or is invalid (no reason). `available` is true only for `available`; `unavailable_reason` is set only for explicit `unavailable`; `purchasable` still requires available, on sale and Provider checkout. Unavailable keeps the paused buy state with its reason; unknown keeps the buy form with `Try again`, which re-checks availability without starting checkout and returns to `Buy now` once available; a project page keeps unknown offers as normal links without the `Unavailable` tag. Checkout behavior is unchanged.
**Earlier owner decision:** 2026-12-24 — Marketplace storefront and the unlisted project page. N13/N6 are re-opened to record one unlisted page per live project reached only by its random link `hmb.sh/p/<random-id>`, listing its offers in console order with no discovery surface, directory, search or payout ledger, and no change to buy link ids, checkout or buyer accounts. Project settings add theme (Slip default, Exhibit, Index), a per-theme accent, and mark, cover and intro-video links; offers store cover, video and gallery links (up to six), replacing the old layout, icon, hero and gallery fields; buyer pages are server-rendered in the three themes; the creator edits marketplace settings in Setup → Project → Marketplace and offer media in the offer Edit sheet. Owner follow-up 2026-12-24 (item 424): buyer pages are server-rendered HTML + CSS and must render and work without JavaScript, with email validation still blocking an invalid value server-side; inline JavaScript is allowed only as progressive enhancement — hiding media that fails to load, and clearing the email error while typing — and must not change layout, content or appearance. The earlier meaningful-errors decision remains.
**Earlier owner decision:** 2026-12-23 — meaningful API errors. The Creator API answers every request validation failure and business refusal with `{code, message, request_id}` where `message` is one short plain sentence stating the problem: validation names the field and rule it broke (for example `Offer name can use only lowercase letters, numbers, and hyphens, and must start with a letter or number.` for a bad item `slug`, or `The request includes an unknown field: extra. Remove it.` for an extra field on a strict body) instead of `Invalid request`, and schema failures keep `400 invalid_request`. Existing `CommerceError` and `LedgerError` codes and messages pass through unchanged, with the operator endpoint allowlist refusal answering `400 endpoint_not_allowed` and `Creator endpoint must be an HTTPS URL with no username or password.`. Unreadable bodies answer `400 invalid_request` with a plain body message, an unsupported content type `415 invalid_request` with `The request body must be JSON.`, and an oversized body `413 invalid_request` with `The request body is too large.`. Unexpected failures stay generic with `503 unavailable` and `Service unavailable`, keeping `request_id`, and no error leaks a stack trace, SQL, or secret. The console error alert shows `message` with `(request <request_id>)`. No success response, status code, auth check, or log changes.
**Earlier owner decision:** 2026-12-23 — endpoint Test sends the buyer handoff parameters to each checkout URL and reports the result (item 363 follow-up). Each enabled Provider checkout URL is called with one GET built by the same helper as the buyer handoff: the same query parameter names and encoding (`order_id`, `creator_id`, `checkout_key`, `amount_minor`, `currency`, `custom_data[order_id]`, `custom_data[checkout_nonce]`, `custom_data[creator_id]`, `mode`, `offer_id`, `offer_slug`, `offer_name`, `plan_version_id`, `quota`, `quota_unit`, `validity_seconds`, `params` as the JSON of that mode's stored params, and `platform_base_url` when set), carrying fixed fake probe values for the order, key, amount, offer and plan, the real creator id and that mode's stored params. It writes nothing and keeps the guard and 5-second deadline. Results are plain: 2xx/3xx passes because the page accepted the handoff and opened checkout for a test order; a 4xx about missing/required order details or missing, invalid or unknown parameters fails with a diagnosis that the page did not receive or does not read the handoff parameters and to check how it reads query parameters; a 4xx clearly rejecting only the fixed test order (order not found, does not exist, unknown or invalid order) passes with a message that the page read the handoff and rejected only the fake test order; 401/403 fails as a login wall buyers cannot open; a 404 not about the test order fails as no checkout page; 5xx fails as a server error; and no answer keeps its named cause. Every passed checkout check reads `Passed`; the `Reachable` label is removed. Availability checks are unchanged.
**Earlier owner decision:** 2026-12-22 — offer edit names, one plan option per plan, and quiet help placement (item 381), and rename the two credentials to API token and Service secret (item 379). The offer Name is the item `slug`: lowercase letters, digits and hyphens matching `^[a-z0-9][a-z0-9-]{0,127}$`, unique per project. It is the console offer title, list and link name, and `PATCH /v1/items/:id` may change it; a duplicate slug is refused with `409` and the message `an item with this name already exists in this project`, an invalid slug with `400`, and an archived offer refuses every change except `service_id`. When `display_metadata.name` is blank or omitted (optional, at most 200 characters), buyers and console reads show the slug every place an offer name appears, including the public item, private preview, checkout handoff `offer_name`, order snapshots, purchase status, ticket and claim reads, Sales, console lists and confirm dialogs; an order snapshot records that fallback as its offer name, and existing orders keep their stored name. The item editor shows Name (the slug) and an optional Display name whose hint says a blank value shows Name; the offer wizard requires a Name that it slugifies with a unique suffix and offers an optional Display name defaulting to it; duplicating an offer creates an editable slug and display name. The item editor's Plan picker shows one option per plan: the offer's own `plan_version_id` for its current plan so an older version stays selected, and the plan's current version for every other plan; each option shows that version's price and quota, and saving a changed version keeps the confirmation flow. A quiet-help `?` mark sits on the same line as its field label text, not raised, with a 44 px tap area inside the label row, without covering inputs, buttons or links or changing row height. The credential a creator service sends to Hummingbird is an API token (`HUMMINGBIRD_API_TOKEN`; routes `/v1/api-tokens`, `/v1/api-tokens/:tokenId` and operator `/v1/operator/creators/:creatorId/api-tokens[/:tokenId]`; fields `api_token`, `token_id` and `api_tokens`; console Setup → API tokens at `/setup/api-tokens`). The credential Hummingbird sends to a creator service is a Service secret (`HUMMINGBIRD_SERVICE_SECRET`; field `service_secret`; outcome `service_secret_rejected`). The former credential names are retired; internal database names `creator_key`, `key_hash` and `bearer_token_ciphertext` stay.
**Earlier owner decision:** 2026-12-22 — endpoint Test diagnosis and service words (item 363). Every failed endpoint Test check carries a plain `diagnosis` saying what the answer means and what to do: availability 401/403 names a mismatched or unset `HUMMINGBIRD_SERVICE_SECRET` and how to make it match; 404 means no availability route at that URL; 5xx means a service error; `invalid_response` means the 200 body is not an availability answer; `not_answering` names a `cause` (`timeout`, `dns`, `connection`, `tls`, `unsafe_host` or `unknown`); `unavailable` shows the seller's reason and says the endpoint is reachable but the offer is not on sale; checkout 404/401/403/5xx/not answering each say what it means and what to check. A readable service message is read from at most 16 KiB of the response, HTML is reduced to text or a JSON error field read, and it is trimmed to a short line with query values, the Authorization header, the service secret and secret-looking values removed; it is returned as optional `serviceMessage`. A checkout URL that answers 4xx asking for the order's details is reachable, because a bare GET is not a real order: the check passes with outcome `answered`, its message says reachable, and it carries the page's words and a note that a checkout page only opens with the order's details. Checkout 404 and 5xx stay failures. The console shows each failed check's diagnosis and service words compactly, and a reachable checkout check reads `Reachable` rather than `Passed`. The save-time probe is unchanged.
**Earlier owner decision:** 2026-12-21 — endpoint Test checks every platform call (item 358). `POST /v1/connections/:id/test?project_id=` writes nothing and tests every call the platform makes for the selected project's connection: it sends `POST /v1/availability` with `product_ref: "probe"`, the stored service secret as `Authorization: Bearer`, and the active mode context (`mode`, `params` and the active mode's `service_url` override when set), and sends a GET to every mode config's `checkout_url` where Provider checkout is enabled, each within the creator client's 5-second deadline and guard. It answers `200 {checks: [EndpointTestCheck]}` with one check per call carrying `kind`, `mode`, `passed`, `outcome`, a plain `message` and optional `status` or `reason`. Availability passes only for a 2xx JSON body `{available: true}`; `{available: false, reason}` reports `unavailable` with the seller's reason; no answer or timeout reports `not_answering`; 401 or 403 reports `service_secret_rejected`; other non-2xx reports `wrong_status` with the code; a 2xx invalid body reports `invalid_response`. Checkout passes for HTTP 200-399 and reports `wrong_status` or `not_answering`. The console Setup → Your service Test area shows each check as passed or failed with its plain message and removes the hard-coded `Answered · 200`. Save also refuses a 401 or 403 answer from `POST /v1/availability` with `422 service_secret_rejected` and plain message `service secret rejected`; no answer or timeout still refuses with `422 endpoint_unreachable`, and other HTTP statuses still count as reachable.
**Earlier owner decision:** 2026-12-21 — Account pages (design b7d7854). The header account chip links to `/account` and is the only current marker on Account pages; the rail keeps Sales, Offers and Setup with no rail item current. The Account index lists Plan, Notifications and Identity rows with icons and live summaries; each topic opens at `/account/plan`, `/account/notifications` or `/account/identity` with a trail back to Account, and Back falls back to `/account` when opened directly. Account / Plan shows the plan facts, coverage, tier rows with a Studio extra-block stepper, selection summary and single action in a sticky footer, with plan notices kept in Messages. Account / Notifications reads `GET /v1/notifications`, saves and confirms removing the email through `PUT /v1/notifications`, and shows the masked address or no-email state; both routes return only the masked address or null, never the stored value. Account / Identity shows the account id, platform-managed sign-in and Sign out.
**Earlier owner decision:** 2026-12-19 — restore the header bird-and-word brand on the console top bar (item 326). The console top bar shows the bird-and-word lockup from `app-icon.svg` over the `Creator console` subline with the version suffix dropped. An always-visible Sandbox / Live env picker sits directly beside the brand: its button shows the current view with a matching swatch, and its menu lists both rows with descriptions, marks the current row `Current`, and closes on choosing a row, Escape or an outside click. Choosing the other row switches the local console view through the same view-only path and sends no write. The project name and Guide link on the right are plain mono controls without a border or underline, and the avatar keeps its ink square.
**Earlier owner decision:** 2026-12-19 — top bar env picker beside the brand (item 321). The console top bar shows a static orange square brand over the `Creator console` subline with the version suffix dropped. An always-visible Sandbox / Live env picker sits directly beside the brand: its button shows the current view with a matching swatch, and its menu lists both rows with descriptions, marks the current row `Current`, and closes on choosing a row, Escape or an outside click. Choosing the other row switches the local console view through the same view-only path and sends no write. The project name and Guide link on the right are plain mono controls without a border or underline, and the avatar keeps its ink square.
**Earlier owner decision:** 2026-12-19 — offer edit plan picker and moving offers on plan version change (item 311). The item editor lists the project's plans grouped by name with each plan's current version first and its versions newest first, each with its price and quota, and states that changing the plan changes price and quota for new buyers while open checkouts and existing orders keep what they bought. Saving a changed plan asks for confirmation spelling the price and quota change and noting open checkouts keep their price, then sends one `PATCH /v1/items/:id` including `plan_version_id` only when it changed and writes one `item_updated` audit row; an unchanged save omits `plan_version_id`. Adding a Plan version or rolling back moves every sellable item on that Plan, across all its versions, to the new current version in the same transaction and records the moved offer ids and count in the `plan_version_created` or `plan_rolled_back` audit row; no `plan_version` row is edited or deleted, other plans and projects are untouched, and existing orders, entitlements and snapshots keep what they bought. The Plans page add-version and rollback dialogs state the number and names of offers that move, capped at five names plus `+N more`.
**Earlier owner decision:** 2026-12-19 — payment providers are removed from Hummingbird (item 310). Seller payment-provider selection, provider price links, provider fees and discount references are removed from offers, coupons and checkout. Payment path names `provider_checkout` and `direct_sale` remain: `provider_checkout` sends the buyer to the project mode's configured checkout URL. An offer create or update takes `service_id` only; the server derives `endpoint_url` and `creator_connection_id` from the project's latest Creator endpoint and refuses with `Set the Creator endpoint URL first.` when none exists. The optional `product_ref` defaults to the offer slug when blank, and a blank update resets it to the slug. Coupons and handoffs carry no provider fields, and `amount_minor` remains the final coupon-discounted price. Migration `0050_remove_payment_provider_fields` relaxes the legacy provider constraints and drops `provider_price_link` while keeping old rows readable. The offer wizard and editor remove Service endpoint, Payment provider and Provider discount reference fields, label the optional reference Product reference, and place field help behind accessible `?` toggles.
**Earlier owner decision:** 2026-12-18 — rename and delete a Plan (item 305). A creator renames a plan through `PATCH /v1/plans/:name` with `{project_id, name}`: the trimmed name applies to every version and the `plan_current` pointer while version terms stay immutable and offers keep their version ids; an empty, over-200-character or duplicate project name is refused with a named reason, and one `plan_renamed` audit row is written. A creator deletes a plan through `DELETE /v1/plans/:name?project_id=` only when no offer or stored record references any version: an offer reference answers `409` naming the offer slugs, other stored references answer `409` in plain words, nothing is deleted, and a successful delete removes every version and the pointer with one `plan_deleted` audit row. The console plan sheet offers Rename and a confirmed Delete that names the plan and its versions. Migration `0049_plan_rename_delete` allows a name-only update on `plan_version` and drops its delete trigger.
**Earlier owner decision:** 2026-12-18 — service secret is separate from the account API token (item 304). The account API token (`creator_key` table, Setup → API tokens) is stored hashed, shown once and sent by the creator service as `Authorization: Bearer` on calls into Hummingbird. A creator endpoint's service secret is generated by the platform, shown once when the endpoint is created or regenerated, stored encrypted at rest, and sent by the platform as `Authorization: Bearer` when calling the creator service; the creator never types it. `POST /v1/connections` accepts `{project_id, endpoint_url}` only and returns `{connection_id, service_secret}` once; `PUT /v1/connections/:id` accepts `{project_id, endpoint_url}` and keeps the stored secret; `POST /v1/connections/:id/secret?project_id=` replaces the stored secret in place without a probe, returns the new one once and audits the actor. Reads never return the secret. The dashboard Setup → Your service sheet shows a Service secret row with Generate on add and "Secret stored — write-only" with Regenerate on replace, and no API tokens link.
**Earlier owner decision:** 2026-12-18 — project status follows the project lifecycle (item 300). A project has one `status` word — Sandbox (`sandbox`, not published), Live (`live`, published), or Archived (`archived`) — replacing the separate project `stage` and `mode`/`environment`. A new project starts in `sandbox`. `POST /v1/projects/:id/promote` (Go live) moves `sandbox` to `live` using the existing active-plan and live-service capacity checks; a live project is a no-op, and an archived project answers `project_archived`. `POST /v1/projects/:id/demote` (Switch to sandbox) moves `live` to `sandbox` through the existing warning alarm and double-confirm dialog, sandbox-limit refusal, audit row and freed live slots; archived projects answer `project_archived`, and sandbox projects are a no-op. Archiving works from sandbox or live, stops selling and frees live slots, while reads keep working. Unarchive always returns the project to `sandbox`, never directly to live, and checks the sandbox limit; the creator must Go live again. Migration `0048_project_status` maps archived stage to `archived`, live environment with published stage to `live`, and every other row to `sandbox`; it preserves `made_live_at`, clears it on demote or unarchive, drops the old columns and rebuilds the live-order index on `status = 'live'`. Offers keep their own `stage` (`draft` | `published` | `archived`). An offer sells only when the project status is `live`, the active live config has at least one payment path enabled (with a checkout URL when Provider checkout is enabled), the plan is active and the offer's live service is within capacity, and the offer is published; the derived codes in order are `project_archived`, `project_sandbox`, `payment_path_missing`, `plan_unpaid`, `over_live_slots`, `offer_draft`, `offer_archived`. The project header shows one status badge and the status switch, with no separate mode chip or `Project mode` label, and the console view switch still filters projects and orders locally without changing any project status.
**Earlier owner decision:** 2026-12-18 — per-mode payment paths and automatic mode delivery (item 299). Each mode config stores a `payment_paths` list of `provider_checkout`, `direct_sale`, or both in canonical order, so a creator can enable one or both paths for one mode; saving one mode never copies or changes the other. Provider checkout needs an HTTPS `checkout_url` without credentials and checkout validation applies only when Provider checkout is enabled; Direct sale needs no URL and stays available alongside Provider checkout. The console asks only for payment paths and, when Provider checkout is enabled, a clearly labeled separate Checkout URL field; it asks for no Service URL and no editable params. A short plain note on the config page says the platform sends the active mode and its stored params automatically in `X-Hummingbird-Mode`, `X-Hummingbird-Params` and the JSON `mode`/`params` fields; the Creator endpoint URL and project services define where the platform calls. Per-mode `service_url` and `params` stay in the API and storage for compatibility, and legacy single `payment_path` values read as a one-item `payment_paths` list.
**Earlier owner decision (2026-12-18):** console view switch for sandbox and live projects and orders (item 292). The console view is a local view switch, not a project change: switching views changes nothing about any project, config, offer, order or live slot, and each project keeps its own mode. The console header shows an always-visible Sandbox / Live env picker beside the brand on every console page; the button shows the current view with a matching swatch, the menu lists both rows with their descriptions and marks the current row. The default view is Live when the account has any live project, otherwise Sandbox; choosing the other row switches the view and the choice persists locally. The Projects list shows only projects whose mode matches the current view, with archived projects folded and dimmed within their mode; Sales shows only orders whose stored mode matches the current view, so past live orders stay hidden in Sandbox view. The selected project is always a project in the current view: switching views selects a project in the new view or shows an empty state with a one-click return to the other view; project-scoped tabs never show a project of the other mode. Account-level pages (Account index and its Plan, Notifications and Identity topic pages, Settings, Plans, Connections) are not filtered by view mode. An item-id offer link to another mode's project switches the view to that project's mode. Per-project mode controls stay explicit project actions separate from the view switch: a "Project mode" label and strong mode chip identify the project's own mode beside "Go live" and "Switch to sandbox"; the demote dialog carries the prominent alarm "Warning: live sales stop now", lists selling offers with a count, and states that it changes only the project mode, not the console view, and other projects keep their own modes.
**Earlier owner decision:** 2026-12-18 — Direct sale ticket links drop creator reservations (item 270). Direct sale ticket mint, redeem, claim-code and integration-link routes make no creator call and no creator reservation or confirm call; they succeed for a valid active item and ticket regardless of creator reachability. `POST /v1/availability` remains the only creator check in the ticket-link path, on offer page load. Legacy `pending_confirmation` retries still confirm through the creator. Migration `0047_ticket_drop_reservations` drops `ticket.reservation_id` and `ticket.reservation_expires_at`; a ticket order still starts `awaiting_reservation` and becomes `fulfilled` when the ticket is spent.
**Earlier owner decision (2026-12-18):** two-way project mode switching. A creator can switch a project from live back to sandbox with `POST /v1/projects/:id/demote`; the mode becomes sandbox, offers stop selling with `test_mode`, the project's live service slots are freed, and the sandbox and live configs stay separate and untouched. Demotion is refused with `sandbox_limit` when the account has no free sandbox project slot (the same sandbox limit as creation and sandbox unarchive), audits `project_demoted`, and is a no-op when already sandbox. Past live orders keep their stored mode and stay stored and valid for buyers, claims still redeem, and the sales list filters by the project's current mode, so past live sales do not show in Sales while the project is in sandbox. The dashboard project header carries a strong mode badge and a switch control: "Go live" for sandbox (using the existing disabled reasons) and "Switch to sandbox" for live. Switching to sandbox opens a dialog that lists every offer selling now with its name, price and slug or buy link, states that these offers stop selling immediately, live service slots are freed, and past live sales will not show in Sales while sandbox, and requires two confirmations: an acknowledgement checkbox and a final confirm button that stays disabled until the acknowledgement is checked. A `sandbox_limit` refusal shows the reason and plan fix path.
**Earlier owner decision (2026-12-18, item 250):** unpaid checkout orders expire without reservations (item 250). Public checkout makes no reservation anywhere: an offer is on sale while the creator service serves, checked through `POST /v1/availability` on each offer page load with no cache, and any timeout, transport error, non-2xx answer or invalid body shows the offer unavailable with reason `the seller's service is not answering`. Display metadata lives only in the platform and is never fetched from the creator; the save-time reachability probe calls `POST /v1/availability` with `product_ref: "probe"` and any HTTP answer is reachable. `POST /v1/public/checkouts` creates an order with `payment_due_at = created_at + 30 minutes` and `fulfillment_status = awaiting_payment`. A paid notice before `payment_due_at` marks the order paid and `fulfilled` and issues the claim at once in one transaction; a duplicate on a paid order is `duplicate`, while a notice at or after `payment_due_at` or on an `expired` order answers `409 the payment window has closed` and changes nothing. A 30-second sweep marks due unpaid platform checkouts `expired` with one `payment_window_closed` audit row and no creator call or alert. The sales dashboard adds an `expired` stage; the buyer page shows `The payment window closed` with a link to the offer. Direct sale tickets keep reservations, legacy `pending_confirmation` retries drain, and migration `0046_unpaid_order_expiry` adds `expired` and `payment_due_at` and backfills existing platform checkouts.
**Earlier owner decision (2026-12-18):** service plan tiers and service paths (item 262). The account-bound plan has four tiers: Free at USD 0 with 0 live services and 1 sandbox project; Starter at USD 5 per month with 1 live service and 2 sandbox projects; Builder at USD 10 per month with 3 live services and 4 sandbox projects; Studio at USD 20 per month with 10 live services and 6 sandbox projects. Studio may add any number of extra blocks at USD 5 per month each; each block adds 5 live services and 1 sandbox project, and blocks are refused on other tiers. Plans and offers are unlimited. Capacity applies while the plan is `active` or `past_due` before the 7-day grace ends; `restricted` and `canceled` fall back to Free capacity (0 live services, 1 sandbox project). A live service is every `project_service` row of a live non-archived project, even when no offer uses it; sandbox and archived projects do not count, and archiving frees capacity. Live services are ordered oldest first by `max(coalesce(project.made_live_at, project.created_at), service.created_at)` then service id; a restriction covers the newest services beyond the allowed count and a restore walks back in reverse through that derived order. During the 14-day launch grace all live services serve, but available live services is `max(0, live_service_limit - live_services)` while active and 0 otherwise, and the sweep records restrictions when grace ends. Creating a service in a live project is refused when the plan is not active (`service_plan_restricted`) or no live service is available (`over_live_slots`, with a reason and plan fix link); sandbox projects have no live-capacity check. Promoting a sandbox project to live requires an active plan and enough available live services for every service on the project, otherwise it is refused with `over_live_slots` and the project stays sandbox; a project with no services promotes using 0 capacity. Unarchiving a live project uses the same check, and sandbox create and unarchive check the sandbox limit, all under the creator plan lock. Service-level restrictions are derived from live service order and the allowed count, with no per-row paid flag: a restricted service pauses new sales on every offer that references it, while existing buyers keep access and no data is deleted. An offer whose service is restricted reports `over_live_slots` naming live-service capacity with a plan fix link; an inactive plan reports `plan_unpaid`. A project's on-sale view is within live services when the project is not live or at least one of its live services is unrestricted (zero services counts as within); each offer row uses its own service. Restrictions, restores and plan changes audit at service level (`project_service_restricted`, `project_service_restored`, including the project id), and dashboard notices and emails name restricted live services and show tier, blocks and limits. The platform Paddle integration needs six environment variables: `PLATFORM_PADDLE_API_KEY`, `PLATFORM_PADDLE_WEBHOOK_SECRET`, `PLATFORM_PADDLE_PRICE_STARTER`, `PLATFORM_PADDLE_PRICE_BUILDER`, `PLATFORM_PADDLE_PRICE_STUDIO` and `PLATFORM_PADDLE_PRICE_STUDIO_EXTRA_BLOCK`; if any is missing, billing is unavailable and fails closed, and the old `PLATFORM_PADDLE_PRICE_ID` is removed. `POST /v1/service-plan/checkout` accepts `{tier, studio_extra_blocks?}` and charges the base price once plus one extra-block price per block; `POST /v1/service-plan/change` accepts the same body, requires a current Paddle subscription and active plan, and treats the same target as a no-op or conflict without calling Paddle. An upgrade patches the subscription immediately and estimates the prorated charge from the stored period; below 70 minor units it uses `prorated_next_billing_period`, otherwise `prorated_immediately`. A downgrade patches with `effective_from: next_billing_period` and `proration_billing_mode: do_not_bill`, stores the pending tier, blocks and effective date (the current period end), and keeps current capacity until a signed webhook moves to the target; pending change clears on an accepted upgrade, a webhook reaching the target, or cancellation. Capacity changes only from signed webhook state. The webhook maps subscription items by configured price id to tier and block quantity and rejects unknown or missing base prices, base quantity other than 1, and blocks on a non-Studio tier. Migration `0045_service_plan_tiers_and_service_paths` resets existing plan rows to Free/active with zero blocks, clearing subscription, customer, period, grace and last-event fields while keeping launch grace timestamps; `project_service` stores `path` and `normalized_path` and resolves the URL against the project's current Creator endpoint origin when read or sold, with a shared normalization helper, unique `(creator_id, project_id, normalized_path)`, and duplicate create/update returning 409. A service delete is refused 409 while a non-archived offer references it, with a message that shows the actual number of offers: `1 offer uses this service. Archive that offer first.` for one offer, and `N offers use this service. Archive those offers first.` with the real count (for example `2 offers use this service. Archive those offers first.`) for more than one; archived offers may keep or lose their link, and unarchiving or publishing an offer requires a linked service. `sellable_item` references `service_id` (nullable only for legacy rows) with same creator and project integrity instead of storing `service_url`; item views return `service_id`, the service name and the resolved current URL. The order snapshot captures the resolved offer service URL at sale or ticket mint separately from the project-mode creator-call `serviceUrl`, and purchase status, claim redemption and the use link read that snapshot so editing or deleting a service cannot remove buyer access; migration backfills existing order snapshots before dropping the old URL columns, links items by normalized path, creates services for unmatched item URLs, and merges duplicate service paths into the oldest row.
**Earlier owner decision (2026-12-17):** usage metering holds blocks of units through `POST /v1/usage/hold` with `units` and `ttl_seconds` (1–3600 s, default 300). The caller holds one block per buyer session, counts units locally per request, and settles the units used or releases the block; unused units return at settle or expiry. The Plan's operation entry validates the operation and does not set the hold size. The Usage API authorize route and the creator SDK are removed.

**Input:** none. The original draft was superseded by this spec and retired with the old design docs; `design/` is the only design. Git history holds the draft.

## Problem & who breaks

- **Who breaks:** a small AI-service operator. They sell access to a model-backed service.
- **Break:** inference costs money on every call. Today they hand out credentials by hand, cannot cap spend per customer, and cannot tell a leaked credential from a sold one. One heavy or shared credential can burn a month of margin.
- **Second who:** the buyer. They pay for a budget and cannot see how much is left.
- **Third who:** the creator who sells through their own payment service or checkout page. They will not hand over a full-access payment-account key, and the platform does not hold or operate a payment account for creator sales. The platform must record a paid order without becoming the seller.
- **Break:** holding an unrestricted key makes the platform liable for the seller's account. A browser redirect or a buyer message is not proof of payment. The creator's own authenticated notice, bound to the order by a one-time key, is the proof the platform accepts.
- **Fourth who:** a creator running more than one AI service. Their endpoints, plans, items and orders sit in one flat list under the creator, so they cannot read or change one service without risking another.
- **Fifth who:** the creator setting up a new project. The tabs, forms and references do not show what needs a project, which field has few valid answers, or what links to what. They stall and ask the operator for routine choices.
- **Break:** a setup that needs operator help does not scale, and a buyer who meets a half-configured item loses trust. A product that cannot be set up without support is not self-service.
- **Sixth who:** the creator who already sells an AI service through WeChat, Alipay, a bot, a bundle or a private deal. Their buyer has paid, but the platform's only built-in checkout runs on the seller's checkout page or needs a creator-prepared claim code, so the creator must refuse the sale or run a second, unmetered delivery path.
- **Break:** a paid direct sale buyer cannot get a budget-capped service link, and the creator's direct sales never appear in the same ledger. The platform covers only card checkout, so the creator's real business runs outside it.
- **Seventh who:** the creator running a live project, and the platform that hosts it. Every project is free today, so a creator can run any number of live services while the platform earns nothing to cover hosting and operations.
- **Break:** with no charge for live use, platform cost has no revenue source, and no line separates a free sandbox test from a live service. A paid account-level service plan keeps sandbox testing free while each live service consumes paid live-service capacity.
- **Why load-bearing:** a key that only proves identity is not enough. The creator needs usage metered and capped at a fine grain. That is the product. The project boundary keeps one service's offers and buyers from being changed by another service's setup, and a setup that anyone can finish is what makes the boundary usable. The ticket path keeps one ledger: a buyer who paid directly gets the same capped entitlement as a card buyer, so the creator does not run a second, unmetered product. The service plan funds the platform: one free sandbox project, with tier live-service and sandbox limits that keep testing free while live services consume paid capacity on the creator account.

## Non-negotiable outcome

- A buyer **can never spend past the budget they bought**.
- Every creator endpoint, Plan and sellable item belongs to exactly one project; orders, claims and entitlements inherit their item's project; no creator view or action crosses projects.
- Every billable operation holds its units atomically before it runs.
- Exhausted, expired and revoked access are denied.
- A platform checkout becomes paid only when a creator-authenticated paid notice carrying the order's one-time checkout key reaches a pending order before its 30-minute payment window closes. The same transaction marks it paid and `fulfilled` and issues the claim code at once. The platform records the actual paid amount and currency the creator service reports, even when they differ from the order snapshot, for example after currency conversion. A browser redirect or a buyer message never counts. A Direct sale ticket is issued only by an authenticated creator for an item in their tenant; the platform records that attestation as the sale's source and never claims a payment service processed the payment.
- A ticket is spent exactly once: direct redeem and code generation are the only two ways, exactly one succeeds, and the link dies after the spend.
- A Direct sale ticket makes no creator reservation call; spending it creates the claim or entitlement once. Its sale appears in the creator's sales list like any other sale, marked source `direct_sale`.
- A ticket-issued entitlement is the same budget-capped entitlement as a card sale; a leaked service link can spend no more than the purchased budget.
- For creator sales, the platform never owns or operates a payment account. Every creator sale is settled through the creator's own payment service. For Hummingbird's own service charge, the platform uses its own Paddle account only for account-bound creator subscriptions and stores only subscription id, status, tier, Studio extra blocks, period and grace data, never card data.
- The service plan binds to the creator account, never to one project. One platform-owned Paddle subscription grants the creator a tier (Free, Starter, Builder or Studio) and any number of Studio extra blocks; each tier and block carries a live-service limit and a sandbox-project limit. Creating a service, Going live, creating a sandbox project and unarchiving a project check the account's available live-service or sandbox capacity; Switch to sandbox checks the sandbox capacity; no project carries a paid flag.
- Live capacity and status are granted only by a verified signed Paddle webhook; a browser return is never proof. Activation, plan changes and renewal are idempotent. A billing outage never cuts existing live services at once. After 7 days unpaid, the account is restricted: live services stop new sales, extra sandbox projects are locked read-only, and existing buyers keep access until their entitlement expires, with data kept.
- A coupon changes price only. No claim is issued until payment is verified by a paid notice inside the payment window; a Direct sale ticket needs no reservation.
- For creator sales, the platform saves no payment-service credential: no notification secret, no API key, no read key. For its own service charge, it stores only the platform Paddle subscription id, status, tier, Studio extra blocks, period and grace data. No plaintext secret is stored or logged.
- A redeemed claim is payment-independent: a payment-service outage never blocks redemption or usage.
- **Falsifiable test:** 100 concurrent consumes against a budget of 99 leave exactly 99 deductions and one denial (AC-4).
- **Falsifiable test (project):** two projects each hold one item and one order; project A's Orders shows exactly one order, no request carries B's id, and an item that names B's endpoint is refused (AC-63, AC-64).
- **Falsifiable test (service plan):** an account on Starter (one live service) cannot create a second live service or take a sandbox project with two services live; two concurrent creations or Go live requests for the last live service leave exactly one success and one `over_live_slots` refusal, and no project stores a paid flag (AC-118); Switch to sandbox frees a live project's live services, stops its offers selling with `project_sandbox`, and is refused with `sandbox_limit` when no sandbox slot is free (AC-131).

## Scope in / out + primary flow

- Sales are named as `scope-*` units below; each `out-n*` line names what is refused and the mechanism that keeps it out; the buyer path is the one primary flow V1 runs, and the direct sale ticket is a variant that joins it at redemption.

### In scope

- `scope-creator` Creator identity. A person can create one platform user through one of the supported sign-in providers. The platform supports one or more sign-in providers. Each provider has an id, a display label, an issuer and an adapter, and is enabled only when its credentials are complete. OIDC is one parameterised adapter: its issuer plus client id and secret cover Google, Microsoft Entra, Auth0 and Keycloak unchanged. GitHub is its own OAuth 2.0 adapter. Adding a provider changes configuration and the adapter list, never the route code. A creator account is keyed by the provider-verified email address, normalized to lower case; each sign-in identity is recorded by `(issuer, subject)` behind that account, and one creator may link several identities when each presents the same verified email. A sign-in must carry a provider-verified email: an unverified or missing address is refused. For GitHub the issuer is `https://github.com` and the subject is the numeric account id, never the email; the primary address is read from `GET /user/emails`, which requires the `user:email` scope, and is used only when GitHub marks it verified. An OIDC identity is used only when `email_verified` is true. User sign-up does not create a creator account or tenant. In V1, a platform operator provisions the creator tenant and sets its verified-email key; sign-in links an identity to the creator already keyed by that verified email. An identity linked to a creator that presents a different verified email is refused. A user without a provisioned creator cannot create Plans or sellable items, or read creator data. Creator-facing tenant creation, account management, invitations and team membership are out of scope. API tokens remain separate, revocable credentials; several active API tokens per creator are allowed, with no forced rotation schedule. A linked creator manages its own API tokens from a signed-in session: list their ids and state, issue one, and revoke one. A new API token is shown once; no read returns an API token or its hash. API tokens stay creator-wide (`out-n12`). A creator's own endpoint and display name are self-service once the tenant is linked (`scope-creator-endpoint`); provisioning the tenant stays operator-only, and a new sign-in links to it only through the matching verified email.
- `scope-project` Project definition. A project is one AI service the creator runs. Every creator endpoint, Plan and sellable item belongs to exactly one project; orders, claims and entitlements inherit the project from their sellable item. A creator creates, renames, archives and unarchives projects. A project also carries one `status` (`sandbox` | `live` | `archived`) and one config per mode side by side (`config.sandbox` and `config.live`); a live status uses the live config and every other status uses the sandbox config. Each mode config holds a `payment_paths` list (Provider checkout with an HTTPS checkout URL, Direct sale, or both) plus legacy `service_url` and mode-specific params kept for compatibility; the payment paths are chosen on purpose for each mode and never copied or carried over between them. The console asks for payment paths and the checkout URL only; it asks for no Service URL and no editable params, because the Creator endpoint URL and project services define where the platform calls and the platform sends the active mode and its stored params automatically. A new project starts in `sandbox` with both mode configs empty. A sandbox project can be set up and tested, but it never sells: its public item view answers unavailable, and checkout, ticket mint and claim-code calls are refused with `project_sandbox`. A creator moves a sandbox project to `live` with `POST /v1/projects/:id/promote` (Go live) only when their account has an active plan and enough available live services for every service on the project (`scope-service-plan`), otherwise the promotion is refused with `over_live_slots` and the project stays sandbox; a project with no services promotes using no live capacity, a live project is an idempotent no-op, and an archived project answers `project_archived`. Promotion checks only the account's live-service capacity and stores no paid flag on the project. A creator moves a live project back to sandbox with `POST /v1/projects/:id/demote` (Switch to sandbox): the status becomes sandbox, offers stop selling through the derived on-sale check (`project_sandbox`), its services stop counting as live services, the sandbox and live configs stay separate and untouched, and stored orders and claims remain valid and redeemable. Demotion is refused with `sandbox_limit` when the account has no free sandbox project slot, using the same sandbox limit as project creation and sandbox unarchive; an archived project answers `project_archived`, and an already sandbox project is an idempotent no-op without an audit row. Past live orders keep their stored mode and stay stored and valid for buyers and claims redeem; reads for an active project filter by the project's current status while an archived project's reads include all stored modes, and the console sales list filters by stored mode matching the console view, so past live sales do not show in Sales while the console is in Sandbox view. The console view switch changes only what the console shows, never project data: each project keeps its own status, and switching the console between Sandbox view and Live view changes no project, config, offer, order or live slot. Live means the creator intends the project to be public; sandbox and archived are never public, and the active config with no payment path enabled, or with Provider checkout enabled without a checkout URL, cannot be public or sell. A project can be archived from sandbox or live. An archived project refuses every selling write with `project_archived` and writes nothing, stops new checkout, and keeps its orders, claims, entitlements and other reads available; archiving a live project frees its live services. Unarchiving always returns the project to `sandbox`, clears `made_live_at`, checks the sandbox limit, and never makes it sell directly: the creator must Go live again, when its live config and published offers allow. An endpoint, Plan or item cannot move to another project; the creator duplicates it instead. A project carries an offer-option set for the choices a Plan and item make with few valid answers: currency, quota unit, validity presets and the billable operation names. A new project starts from the platform template and the creator edits its copy; plans and orders keep the values they already store when an option changes or is archived. The payment paths and checkout URL live only in the per-mode config, edited in project Settings. Provider checkout hands every offer of the project to the active mode's checkout URL; Direct sale records the sale and issues a claim code, and is always available alongside Provider checkout because choosing Provider checkout names only the on-site checkout path; one mode may enable both paths. Archived projects refuse config writes. A project also carries a service list: each service has a name unique within the project and a path on the project's Creator endpoint URL. The Creator endpoint URL supplies the base origin (scheme, host and port). The path starts with `/`, resolves against that origin to the same origin, carries no scheme or host, no credentials, no `#` fragment and no whitespace, and may include an optional query string. A shared normalization helper resolves the path, collapses dot segments and strips trailing slashes except the root while keeping any query string; the project stores the entered path and its normalized path, and the service's resolved URL is computed at read and sale time from the project's current Creator endpoint origin plus the normalized path. A duplicate normalized path within a project is refused with a clear 409. If the project has no Creator endpoint URL, the service view resolves `service_url` as null and adding or editing a service is refused with a clear message to set the Creator endpoint URL first. The creator lists, adds, edits and removes project services; each change is audited. The service list shows the linked offer count (non-archived offers on that service). Removing a service is refused with 409 while any non-archived offer references it, with a message that shows the actual number of offers: `1 offer uses this service. Archive that offer first.` for one offer, and `N offers use this service. Archive those offers first.` with the real count (for example `2 offers use this service. Archive those offers first.`) for more than one. Archived offers may keep or lose the link, and an unarchived offer with no service must pick one before it can publish. Changing the Creator endpoint URL later changes resolved service URLs and offer links at read and sale time without rewriting stored rows; existing buyers keep access through the order snapshot. A project is an ownership and view boundary inside the creator tenant, never an authentication boundary. Project creation, rename, Go live (`project_promoted`), Switch to sandbox (`project_demoted`), config save, archive and unarchive are audited.
- `scope-service-plan` Hummingbird service plan and live-service capacity. Hummingbird charges creators for its own service with a platform-owned Paddle account. One subscription is bound to the creator account, never to a project. Tiers are Free (USD 0, 0 live services, 1 sandbox project), Starter (USD 5 per month, 1 live service, 2 sandbox projects), Builder (USD 10 per month, 3 live services, 4 sandbox projects) and Studio (USD 20 per month, 10 live services, 6 sandbox projects). Studio may add any number of extra blocks at USD 5 per month each; each block adds 5 live services and 1 sandbox project, and blocks are refused on other tiers. Plans and offers are unlimited. Capacity applies while the plan is `active` or `past_due` before the 7-day grace ends; `restricted` and `canceled` fall back to Free capacity (0 live services, 1 sandbox project). A live service is every `project_service` row of a live non-archived project, even with no offer; sandbox and archived projects do not count, and archiving frees capacity. Live services are ordered oldest first by `max(coalesce(project.made_live_at, project.created_at), service.created_at)` then service id; a restriction covers the newest services beyond the allowed count, and a restore walks back in reverse through that derived order. During the 14-day launch grace all live services serve, but available live services is `max(0, live_service_limit - live_services)` while active and 0 otherwise, and the sweep records restrictions when grace ends. Creating a service in a live project is refused when the plan is not active (`service_plan_restricted`) or no live service is available (`over_live_slots`, with a reason and plan fix link); sandbox projects have no live-capacity check. Go live (promoting a sandbox project to live) requires an active plan and enough available live services for every service on the project, otherwise it is refused with `over_live_slots` and the project stays sandbox; a project with no services promotes using 0 capacity. Unarchive always returns the project to sandbox, and sandbox create, sandbox unarchive and demotion to sandbox check the sandbox limit under the creator plan lock; a live project is never unarchived directly. Demoting a live project to sandbox frees its services from live-service capacity and checks the sandbox limit, refusing with `sandbox_limit` when full. A verified signed Paddle webhook updates the account's subscription id, tier, Studio extra blocks, status, period and grace state; a browser return is never proof. Service-level restrictions are derived from live service order and the allowed count, with no per-row paid flag: a restricted service pauses new sales on every offer that references it, while existing buyers keep access and no data is deleted. An offer whose service is restricted reports `over_live_slots` naming live-service capacity with a plan fix link; an inactive plan reports `plan_unpaid`. A project's on-sale view is within live services when the project is not live or at least one of its live services is unrestricted (zero services counts as within); each offer row uses its own service. When a renewal payment fails, the account stays `past_due` for 7 days and live services keep serving. If still unpaid after day 7, the account is restricted: live services stop new sales, extra sandbox projects beyond the free one are locked read-only, and no new live service is available; existing buyers keep access until expiry, and no data is deleted. A verified payment restores `active` status, tier capacity and sandbox capacity. For this service charge the platform stores only the subscription id, status, tier, Studio extra blocks, period and grace data; it stores no card data, and its Paddle API key and webhook secret stay in the platform secret store and never appear in a log. The Paddle integration needs six environment variables: `PLATFORM_PADDLE_API_KEY`, `PLATFORM_PADDLE_WEBHOOK_SECRET`, `PLATFORM_PADDLE_PRICE_STARTER`, `PLATFORM_PADDLE_PRICE_BUILDER`, `PLATFORM_PADDLE_PRICE_STUDIO` and `PLATFORM_PADDLE_PRICE_STUDIO_EXTRA_BLOCK`; if any is missing, billing is unavailable and fails closed, and the old `PLATFORM_PADDLE_PRICE_ID` is removed. `POST /v1/service-plan/checkout` accepts `{tier, studio_extra_blocks?}` and starts a Paddle transaction with the base price once plus the extra-block price per block; `POST /v1/service-plan/change` accepts the same body, requires a current Paddle subscription and active plan, and treats the same target as a no-op or conflict without calling Paddle. An upgrade patches the subscription immediately with an estimated prorated charge; below 70 minor units it uses `prorated_next_billing_period`, otherwise `prorated_immediately`. A downgrade patches with `effective_from: next_billing_period` and `proration_billing_mode: do_not_bill`, stores the pending tier, blocks and effective date (the current period end), and keeps current capacity until a signed webhook moves to the target; pending change clears on an accepted upgrade, a webhook reaching the target, or cancellation. Capacity changes only from signed webhook state. The webhook maps subscription items by configured price id to tier and block quantity and rejects unknown or missing base prices, base quantity other than 1, and blocks on a non-Studio tier. Every service-plan read, checkout, plan change, webhook change, promotion, demotion, restriction and restore is audited; restriction and restore audit rows are service-level (`project_service_restricted`, `project_service_restored`, including the project id). The dashboard shows tier, price, live services used and limit, Studio blocks, sandbox projects used and limit, restricted services, pending downgrade date and notices; notices and emails name restricted live services. At launch, every project that exists live stays live under a 14-day launch grace period; the dashboard and stored notification email show the grace notice, and after grace excess live services are restricted newest first. When capacity drops below the live service count, the platform notifies the creator on the dashboard and by email and restricts the newest live services so serving live services equal the allowed count; a later verified payment restores restricted services in reverse order. The console view switch never changes capacity or any project's mode; the Account pages (Account index and its Plan, Notifications and Identity topic pages) stay visible in either view. No project carries a paid flag.
- `scope-creator-endpoint` Creator endpoint and display name, self-service. A signed-in creator whose tenant is linked may list, attach, replace and remove their own creator endpoints and edit one display name. Endpoints belong to a project: a list returns only the endpoints of the project named by the request, and an item may name only an endpoint in its own project. A save takes the HTTPS base URL only: for a new endpoint the platform generates a high-entropy service secret and returns it once in the create response; for a replace it keeps the stored service secret. A save replaces the endpoint items call only after the candidate answers a `POST /v1/availability` probe carrying `product_ref: "probe"` with the service secret as `Authorization: Bearer` within the creator client's deadline; a 401 or 403 answer is refused as `service secret rejected`, any other HTTP answer is reachable, and no answer is refused as `endpoint_unreachable`. Until then the previous endpoint keeps serving, and a failed save writes nothing. That probe proves the host answers and accepts the service secret, not that it serves valid availability: the next offer load is where that is found. `POST /v1/connections/:id/test` writes nothing and checks every platform call for the project: it sends the same availability call with the stored service secret and active mode context, plus one GET to each checkout URL where Provider checkout is enabled, built by the same helper and with the same query parameter names and shape as a buyer handoff with fixed fake probe values and that mode's stored params, and reports one passed or failed check per call with a plain message, diagnosis and sanitized service words; a 4xx about missing or invalid handoff parameters fails with a diagnosis to check how the page reads query parameters, and only a 4xx clearly rejecting the fake test order passes. `POST /v1/connections/:id/secret` regenerates the stored service secret in place without a probe, returns the new secret once, and the old secret stops being sent at once. The service secret is separate from the creator account API token: the platform sends the service secret when it calls the creator endpoint, and the creator service sends its API token only on its own calls into Hummingbird. The operator route keeps its own bar and attaches without a reachability read, because an operator can retry and a command cannot wait on a dead host. A removal is refused while a sellable item still names that endpoint. No payment-service credential is entered here, and a saved service secret is never displayed again.
- `scope-plan` Plan definition. A platform-managed, versioned offer containing price, currency, quota amount and unit, validity duration, and metering rules for each operation. A Plan belongs to one project; its name is unique within that project, and only sellable items in the same project may link its versions. Validity starts when the buyer redeems the claim code or directly redeems a ticket. Adding a Plan version or rolling back makes that version current and moves every sellable item on the Plan, across all its versions, to it in the same transaction; existing orders, entitlements and stored snapshots keep the version they purchased, and an item can be repointed to another Plan version through an item update. A Plan can be renamed across every version without changing version terms; a Plan can be deleted only when no offer or stored record references any version. A Plan version carries no checkout URL; the item's project checkout URL applies to every offer in the project (`scope-project`). The editor takes currency, quota unit and validity from the project's offer options. An operation cost is the number of budget units deducted for one billable call; the editor says this in plain words, and a plan with no operations does not use the ledger.
- `scope-sellable-item` Sellable item. The creator creates an item in a project and links one Plan version, one project service and a stable creator product reference. The Plan version and service must belong to the item's project. The server derives the item's `endpoint_url` and `creator_connection_id` from the project's latest Creator endpoint, and refuses create or update with `Set the Creator endpoint URL first.` when the project has none. An optional `product_ref` defaults to the item slug when blank, and a blank update resets it to the slug. The item slug is the offer's console Name and title and is unique per project, so two creators, or two projects of one creator, may choose the same name; an item update may change the slug under the same lowercase pattern and duplicate-slug conflict rule, an archived item refuses every change except `service_id`, and a blank update to `product_ref` resets it to the resulting slug, including a slug changed in the same update. Each item also gets a random 12-character buy link id, unique across the platform. The public buy link uses the link id, never the slug, so one buy link never needs a project qualifier. The creator endpoint supplies availability, not display metadata; it cannot change Plan price, quota, validity or metering rules. Display metadata is saved on the item in the platform. Each item stores optional buyer media links: one cover image URL, one video URL for a direct `.mp4` or `.webm` file, and zero to six gallery image URLs. Each link is the creator's own HTTPS URL of at most 2000 characters; the platform hosts no media; an empty value hides that slot; and a media link that fails to load is hidden from the buyer. An item with no stored media renders no media slots. A ticket mint is not a platform checkout and needs no checkout handoff (`scope-ticket`). The item links one project service by `service_id` (validated to belong to the item's project), not a URL snapshot; the service resolves to an HTTPS URL on the project's current Creator endpoint origin with no credentials and no fragment, and it is the base of a paid buyer's use link `<service_url>?hb_use=<secret>`, or `<service_url>&hb_use=<secret>` when the service URL already has a query. Creating an item or an offer without `service_id` is refused, an update can change `service_id` but cannot clear it, and an item without a linked service cannot be published or unarchived. A legacy item stored before this rule may keep a null `service_id` and its existing buyer page until the creator sets one. The offer wizard and item editor pick a service from the project's service list; item reads return `service_id`, the service name and the resolved current URL. At sale or ticket mint the platform captures the resolved offer service URL in the order snapshot separately from the project-mode creator-call config URL, and purchase status, claim redemption and the use link read that snapshot so editing or removing a service never removes access for an existing buyer. An offer has its own `stage` (`draft` | `published` | `archived`): one definition, promoted with the project, with no per-mode copies, inheriting the project status and enabled payment paths. Publishing an offer requires a current Plan version, a linked service, a creator endpoint and saved display metadata; publishing does not call the creator endpoint; archiving one stops it selling while keeping its orders and reads, and unarchiving an offer with no linked service requires picking one. The dashboard shows each item's detail, and a private preview of the buyer view that renders the item's current draft media with its project's theme and accent; the preview writes nothing and is never a public link.
- `scope-provider-price` Retired: provider price links and catalog pulls are removed (item 310). The creator service receives the order and product reference in the checkout handoff and sets its own price; the platform stores no provider price link.
- `scope-metadata` Display metadata. The platform stores an optional buyer-facing display name (at most 200 characters), description, and image URL on the item and in order snapshots. When the display name is blank or omitted, every buyer and console read shows the offer's slug instead, and a new order snapshot records the slug as its offer name; an existing order keeps the name stored in its snapshot. It is never fetched from the creator endpoint and has no cache or refresh. The public item response also carries the item's cover, video and gallery links, its offer state, and its project's name, status, theme, accent and marketplace media so the buyer pages can render.
- `scope-availability` Availability check. On each offer page load, with no cache, the platform asks the creator service `POST /v1/availability` with the product reference. `{"available": true}` means `availability: "available"`; `{"available": false, "reason"?}` means `availability: "unavailable"` with the trimmed optional reason (at most 200 characters), or `the seller's service is not answering` when it is empty. Any timeout, transport error, non-2xx answer or invalid body means `availability: "unknown"` with `available: false` and no reason. `available` is true only for `available`, and `unavailable_reason` is set only for `unavailable`. An `unavailable` offer shows the paused buy state with its reason; an `unknown` offer keeps the buy form with `Try again`, which re-checks availability instead of starting checkout, returns to `Buy now` when available and shows the paused state when unavailable. A project page keeps an unknown offer as a normal link and marks only unavailable offers `Unavailable`. Public checkout makes no reservation and calls no creator endpoint. Direct sale ticket mint, redeem, claim-code and integration-link calls also make no creator call; the offer page availability check is the only creator call on the ticket path.
- `scope-inventory` Inventory and purchase links. Each paid order issues one claimable unit when its paid notice is accepted inside the payment window; a direct sale ticket issues the same unit when it is spent. A link names one sellable item by its buy link id.
- `scope-ticket` Direct sale ticket issuance. An authenticated creator whose tenant is linked may mint one one-time ticket for a sellable item in the selected project after the creator has been paid by any channel. The mint resolves the item in the creator's tenant and project, requires the item's current Plan version and a creator endpoint, uses the display metadata already known for the item (an item with no known metadata is refused), records a direct sale order snapshot with the item's project, Plan version, price and currency (or the amount the creator attests was paid) and an optional channel label. It makes no creator call and creates no reservation. The mint accepts an optional external `payment_code` (the other channel's transaction or receipt reference), separate from the idempotency key, records it on the direct sale order and ticket, and returns it on the minted ticket. The mint returns one unguessable ticket link and one ticket row; a repeated mint with the same idempotency key returns the same ticket and creates no second order. No checkout handoff or coupon is involved. The ticket is the same claimable unit as a paid checkout: same Plan, same claim, same entitlement and same usage ledger.
- `scope-ticket-redeem` Ticket redemption. A ticket link is single-use and expires 30 days after mint. When the buyer opens it, direct redeem is the default: it atomically consumes the ticket, creates the entitlement with the purchased Plan budget, and returns the access secret once; no claim code is created. The buyer may instead generate a claim code: it atomically consumes the ticket, returns one claim code once, and the link dies; the code is redeemed later through `scope-claim`. Exactly one of the two spends succeeds; a second opener is refused. Either successful spend also creates or extends the order's purchase handle and adds it to the browser's remembered purchase list without returning the handle in the response. An expired, spent or unknown link is refused without revealing whether a ticket exists. Once spent, the sale appears in the creator's sales list like any other sale, marked source `direct_sale`; before it is spent it appears with its ticket state. An archived project refuses new tickets but leaves an already-minted ticket spendable.
- `scope-ticket-code` Creator-issued claim code. An authenticated creator whose tenant is linked may, for a sellable item in the selected project, record one direct sale and receive one claim code without a ticket link. The call takes the same fields as a ticket mint: the selected project, the item, an idempotency key of any opaque 8–128 printable characters used only as the retry key (hashed with SHA-256 before storage and unique per creator), an optional external `payment_code` of 1–128 printable ASCII characters naming the other platform's payment or transaction, an optional channel label and an optional attested amount in the item's currency. The payment code is persisted on the order and ticket and returned on direct sale order and claim reads; it never replaces or changes the idempotency key. It applies every `scope-ticket` refusal: a missing credential, an item outside the tenant or selected project, an archived project, a non-live item, missing display metadata, a non-current Plan version, or a missing creator endpoint is refused, and a fresh refused call writes no order or ticket. The call is one mint plus an immediate spend with spend kind `claim_code`: it makes no creator call, writes the direct sale order and ticket, marks the ticket spent, and purges the token in the same call. No ticket link, token, payment reference or coupon takes part, and the response carries one `claim_code` and nothing else. A repeated call with the same idempotency key returns the same code and creates no second order or spend; concurrent repeats serialize on the mint key and the ticket row lock. The code follows `scope-claim` exactly: it is unguessable, single-use, redeemable until used, and redeemed through the existing public claim route to the same Plan version, quota, entitlement and usage ledger as a card sale or a redeemed ticket. The sale appears in the creator's sales list like any other sale, marked source `direct_sale`.
- `scope-integration-link` Item integration link. An authenticated creator may create, list and revoke revocable integration links for one live, ready sellable item in the selected project. A link is a high-entropy random token shown only in the create response as a callable public endpoint for that item's claim-code path; the platform stores only its SHA-256 hash and no read, audit row or log returns the token or link. A link carries no API token and does not change `out-n12`: it authorizes only claim-code issuance for its one item, derives the creator, project and item from the token alone, and accepts the same strict request body as a direct claim code except that `project_id` and item id are not accepted. Its retry keys are namespaced by the link id so they do not collide with direct creator calls or other links. A link can be revoked by the creator; unknown, malformed and revoked tokens answer the same generic not-found response. The public route is rate-limited, no-store and no-referrer, and never logs the token. The dashboard offer page shows the item's API usage facts and routes and lets the creator create, copy once, list and revoke its integration links.
- `scope-orders` Orders. Created when checkout starts, or at ticket mint for a Direct sale. Checkout names the item by its buy link id. Orders, claims and tickets store the mode (`sandbox` | `live`) at creation. For a non-archived project the server filters orders and claims by stored mode matching the project's current status (`sandbox` or `live`), and for an archived project reads include all stored modes; the console sales list additionally filters by stored mode matching the console view, so switching the view changes nothing about orders, and each sale keeps its stored mode. After a live project is switched to sandbox, its past live orders do not appear in the sales list while the project is in sandbox; those orders and their claims remain stored and valid, and buyers can still redeem claims. Every order snapshot stores the mode and the resolved handoff URL and result so a later config change never rewrites an open order. Checkout accepts an optional buyer email for recovery. Beside the field, show a collapsed “Why add an email?” explanation. Expanded text: “We’ll use this email only to help you recover access to this purchase if you lose the purchase link. It is not a buyer account and we will not use it for marketing.” Checkout works without an email. Keep the email only for recovery and delete it no later than 30 days after checkout. A creator-authenticated paid notice records payment, the actual paid amount and currency reported by the creator service (which may differ from the order price snapshot, for example after currency conversion), the notice actor and time; the price and currency snapshot never changes. Fulfillment status records `awaiting_payment`, `expired`, legacy `pending_confirmation`, `fulfilled` or `resolution_required`; a public checkout order keeps `payment_due_at` 30 minutes after creation. Each order keeps the Plan version, sellable item, price and currency, quota and validity, and display-metadata snapshot. Each order records its item's project, and a creator order read is scoped to the selected project and filters by the project's current status (all stored modes when archived). Each order also keeps the coupon id, coupon-code snapshot, discount amount and final price. For a creator sale, the creator owns its payment account and receives its payment service's webhook; the platform accepts no creator-sale payment webhook and holds no secret for one. The platform accepts only its own Paddle service-plan webhook (`scope-service-plan`). A direct sale ticket order records source `direct_sale`, the creator attestor and time, the optional channel label, and the same Plan, price, currency and project snapshot; its payment state is `paid` from the attestation with the attested amount and the item currency recorded as its actual paid amount and currency, and its fulfillment stays `awaiting_reservation` until the ticket is spent, then becomes `fulfilled`.
- `scope-claim` Claim codes. One-time, unguessable, rate-limited redemption. Once issued, the code is shown to the buyer on the purchase status page. A code generated from a ticket is returned on the ticket page and the ticket link dies; the ticket spend creates or extends the order's purchase handle, so the buyer can retrieve the unredeemed code from purchase status as on any other order. A purchase handle allows the buyer to retrieve the claim until the claim is redeemed or the handle expires; once the claim is redeemed, the purchase status route returns the use link while the entitlement is active and unrevoked. The browser remembers a short list of up to five purchase handles in the `hb_purchase` `HttpOnly` cookie scoped to `/v1/public`, newest first with no duplicates, each lasting 30 days; checkout creates the order's 30-day handle and adds it to that list, email recovery issues and adds a fresh 30-day handle, and claim redemption, ticket redeem and ticket claim-code reuse an unexpired handle for the order (extending its expiry to 30 days) or create or replace an expired or missing one, adding it to that list; a pre-list single-handle cookie, and a cookie under the legacy `fm_purchase` name, are read as one handle and merged into the list with `hb_purchase`; a set writes only `hb_purchase`, and a status or list read that resolves a valid handle writes the list to `hb_purchase` and clears the legacy cookie at `/v1/public` and `/v1/public/purchase`. `GET /v1/public/purchase` returns the first handle in the list that resolves, or selects one by optional `order_id`; when both a cookie list and an authorization header are sent, the header handle must be in the list or the request is refused with 404. `GET /v1/public/purchases` returns the remembered orders newest first, skipping unknown handles and duplicate orders, each with `order_id`, `offer_name`, created time, payment and fulfillment status, `claimed_at`, `access_active`, and `use_link` while access is active. When a cookie read resolves no valid order (every remembered handle is stale or unusable), the status and list routes clear both cookie names at `/v1/public` and `/v1/public/purchase`; a request that uses an authorization header, or asks for an `order_id` the list cannot resolve while some handle is valid, does not clear it. The email recovery path can issue a replacement handle for an unredeemed claim or for an order whose entitlement is still active; an active order's replacement handle returns the same use link on the purchase page, and expiry or revocation ends it. The creator reads claim state, never the code: a reveal returns the decrypted code once in that response, is never cacheable, and appends one audit row naming the claim and the creator. Creator claim reads are scoped to the selected project through the order. A buyer who has only the claim code can open the standalone `/redeem` page on the buyer host: the page takes the code in a form and never in the URL, calls `POST /v1/public/claims/preview` to resolve the item from the paid order snapshot, shows the item name, description, image, price, quota, validity window, seller and endpoint host, and asks the buyer to confirm before claiming. The preview is read-only: it consumes and changes nothing, resolves from the order snapshot rather than live item visibility so a later item edit, unpublish or archive still resolves an issued unredeemed code, writes no audit or state, never returns the code, its hash, order, item or creator ids, payment reference or secret, and answers every unknown or redeemed code with one generic not-found. The preview route is rate-limited, sends no-store and no-referrer, and never logs the code. After redemption the redeeming buyer sees the same receipt and access controls as on `/purchase`, in the same buyer design and copy.
- `scope-entitlement` Entitlements. States: active, nearly spent, spent, issued, expired, revoked. Each entitlement inherits its order's project, and creator entitlement reads are scoped to the selected project. Created with the purchased Plan's budget at redemption; no creator confirmation step. It reads `issued` until a unit is metered or held, then `active` while more than 20 percent remains, `nearly spent` at 20 percent or less, and `spent` at none; `expired` follows the access window and `revoked` wins over expiry. The dashboard's buyer column is a masked reference derived from the purchase handle, never an email: the platform does not keep a buyer email in the clear, and the optional recovery email is encrypted and deleted no later than 30 days after checkout. The drawn frame shows an email the system cannot honestly print.
- `scope-secret` Access secrets. Opaque, hashed at rest, revocable, with expiry. The secret is returned to the buyer at successful claim redemption or at a ticket direct redeem, and is re-displayed on the purchase page through a valid purchase handle or a recovered handle while the entitlement is active and unrevoked. The platform keeps a hash for every usage decision plus an encrypted copy at rest only for that re-display; every usage decision presents the secret with the API token, and the platform compares its stored hash, resolving the entitlement from the hash alone when `entitlement_id` is omitted. Re-display stops at expiry or revocation. Revocation purges both the hash and the encrypted copy.
- `scope-usage` Usage API. `hold` (block hold), `settle`, `release`. Idempotent on every call.
- `scope-balance` Balance read. Remaining budget queryable by the creator and by the buyer through the creator's UI.
- `scope-dashboard` Dashboard. Sign-in through any enabled provider for platform users; creator functions require an operator-provisioned creator tenant linked to that user. The dashboard shows the service plan on Account / Plan: subscription status, tier, Studio extra blocks, used and available live services, sandbox projects and limit, restricted services, pending plan change date, a tier picker with Studio extra blocks, a checkout or plan-change action, and each project's status and paused state. The header account chip links to the Account index, which lists the Plan, Notifications and Identity topic pages with live summaries; the console rail keeps Sales, Offers and Setup with no current item on Account pages, and each topic opens with a trail back to Account. Account / Plan shows the plan facts, coverage, tier rows with a Studio extra-block stepper, selection summary and single action in a sticky footer, with plan notices kept in Messages. Account / Notifications shows the masked notification email or no email, with change, add and confirmed remove email actions. Account / Identity shows the account id, the platform-managed sign-in explanation and Sign out. The dashboard reads the notification email masked through `GET /v1/notifications` and sets or clears it through `PUT /v1/notifications`; both return only a masked address or null, never the stored value. The console header sits an always-visible Sandbox / Live env picker directly beside the bird-and-word lockup and `Creator console` subline on every console page: the picker button shows the current view with a matching swatch, and its menu lists both rows with descriptions and marks the current row. Switching view is a local view switch, not a project change: it sends no write and changes nothing about any project, config, offer, order or live slot. The default view is Live when the account has any live project, otherwise Sandbox; choosing the other row switches the view and the view choice persists locally. The Setup / Project mode page shows one status badge (Sandbox, Live or Archived), a Go live switch for a sandbox project or a Switch to sandbox switch for a live project, and one on-sale line: "On sale" or "Not selling — <reason>" linking to Settings. Plan or live-service problems show as a paused notice, never as a status. Per-project status controls stay explicit project actions separate from the console view switch. A sandbox project shows a "Go live" switch; when the plan is not active or no live service is available, the switch is disabled with the reason beside it and a link to choose a plan. A live project shows a "Switch to sandbox" switch; it opens a confirmation dialog with the prominent warning alarm "Warning: live sales stop now" that states the change applies to the project status only, not the console view, and that other projects keep their own statuses, and lists every offer selling now with its name, price and slug or buy link and a count, stating that those offers stop selling immediately, the project's live service slots are freed, and past live sales will not show in Sales while the project is in sandbox. The dialog requires two confirmations: an acknowledgement checkbox that enables the final "Switch to sandbox" button, which stays disabled until the acknowledgement is checked and while offers load or fail to load; a refused demotion with `sandbox_limit` shows the reason and plan fix link. Switching in either direction updates the status badge and switch control to the new status, and leaves the console view unchanged. An archived project shows only its Archived badge and no status switch. A Projects view lists only active projects whose status matches the current console view, with archived projects folded and dimmed, and offers create, rename, archive and unarchive; unarchive always returns a project to Sandbox, and the creator must Go live again. The project sheet explains that it shows only the current view's projects, and a project created from it starts in Sandbox and moves the console to Sandbox view. An archived project shows Archived there, on its Setup page, offer list and item detail, its Setup page offers unarchive, and its selling actions are disabled with the reason beside them. Offer rows show their own stage plus the inherited reason when the project blocks selling. Settings explains Provider checkout ("Buyers pay on your checkout page — any payment service or link. Clicking Buy sends them there." Needs: the URL) and Direct sale ("You collect payment your own way; every cent stays with you. We record the sale and hand your buyer a claim code." Needs: nothing), lets each mode enable Provider checkout, Direct sale, or both with its own clearly labeled Checkout URL field when Provider checkout is enabled, asks for no Service URL and no editable params, and edits the sandbox and live configs side by side. A short plain note on the config page says that the platform sends the active mode and its stored params automatically in `X-Hummingbird-Mode`, `X-Hummingbird-Params` and the JSON `mode`/`params` fields. The sales list shows only orders whose stored mode matches the current console view and the selected project (the server filters by the project's current status for an active project and includes all stored modes for an archived project, so past live orders stay hidden in Sandbox view while stored and valid for buyers), and the offer list and sale pane say Direct sale, never off platform. Choosing a project scopes Plans, Items, Orders, Claims and Entitlements to it; the selected project is always a project in the current view, and switching views selects a project in the new view or shows an empty state with a one-click return to the other view. Project-scoped tabs (Sales, Offers, Plans, item setup and Setup pages) never show a project of the other mode while the console view is the current mode. The Account pages, Settings, Plans and Connections pages are not filtered by view mode. Connections shows that project's endpoints read-only. Each item's detail shows its buy link, built from the item's buy link id. An offer page linked by item id opens even when another project is selected: the dashboard looks up that item id within the creator's tenant, switches the console view to the item's project mode and the selected project to the item's project, and then reads the offer inside that project; a slug-only link resolves only inside the selected project. The offer page shows per-item API usage information: the item and project ids, the direct claim-code route, the public item route and the item's integration links with create, copy-once and revoke controls. The claim-code sheet lets the creator enter an optional external payment code, shows the issued code bound to that payment code, and the sale pane and order/claim reads show the stored payment code for direct sales. Project settings sits in the account area and is the one write surface for the creator's API tokens and the selected project's endpoint. Setup is the project configuration page: the Project page shows the sandbox and live mode configs side by side, each with its payment paths (Provider checkout with its own checkout URL row, Direct sale, or both), explains both paths, that both can be enabled together and why each mode chooses its own, shows a plain note naming the automatic X-Hummingbird-Mode and X-Hummingbird-Params delivery and the JSON mode and params fields, and disables edits on an archived project; the Your service page names the creator service endpoint URL the platform calls, explains in plain words how offers use it, manages the project's service list with add, edit and remove, showing each service's path, resolved URL and linked-offer count and blocking removal while offers use the service, and links to the public guide for the Creator API base URL, API token auth, endpoint contract and paid-notice integration, and shows no stored secret. The rail groups the project tabs apart from Projects and Connections, marks the group as needing a project, and disables it until one is chosen. The dashboard offers Plan and sellable-item lists with a detail view for each, the checkout-flow diagram, coupon create/list/edit/deactivate, orders, claims, entitlements, balance, alerts and audit log. Plan and endpoint references in a list open their detail; one back control returns to the list. The plan editor takes its few-choice values from the project's offer options. The plan sheet offers Rename and a confirmed Delete: Rename edits the plan name for every version and keeps the selection on the new name; Delete names the plan and how many versions it removes, and a refusal shows the message naming the offers that still use the plan. Offer options are edited as one suite of structured lists — currencies, quota units, validity presets and operation names — with one row per option, add and remove controls, inline validation and a clear empty state. Orders that wait for the creator's paid notice are listed with a resend control, and direct sale ticket sales appear with their source, ticket state and optional channel. Order rows and the sale pane show the recorded actual paid amount and currency, and note the expected snapshot when they differ. Setup → Project → Marketplace edits the project's marketplace settings: the fixed project link `/p/<random-id>`, six theme cards (Slip default, Exhibit, Index, Pillow, Prompt and Stamp) with previews, descriptions and shown-slot lines, the theme's three accent options (switching theme resets the accent to that theme's default), the closed Offer list and Cover style toggles, the project mark, cover and intro video HTTPS links, one-click `Use theme mark`, `Use theme art`, `Use a type cover` and `Remove image` buttons, a non-blocking missing-media checklist, and a save-time link load check; it keeps hidden slots and closed options across theme switches and shows the saved theme and toggles on buyer pages. The offer Edit sheet replaces the old layout section with its media block: the project's page theme, cover image link with `Use theme art` and `Remove image`, Exhibit-only video link, gallery image links up to six with add and remove rows, and the Gallery layout toggle (Grid (Default) | Large); hidden video and gallery slots stay saved, Save is all-or-nothing, and Cancel restores the last saved values. The item editor also edits Name (the slug), with the field hint naming its pattern, and an optional Display name whose hint says a blank value shows Name; the offer wizard requires a Name, slugifies it with a unique suffix, and offers the same optional Display name. The item editor's Plan picker shows one option per plan, using the offer's own plan version for its current plan and the plan's current version for every other plan, each with that version's price and quota. The offer wizard and item editor pick a service from the project's service list and show its resolved HTTPS URL, and an item that has none shows a prompt to pick one before publishing; the console refuses to publish it without one. The buyer-page preview keeps its draft notice and shows the composed page beneath it with the item's current media and its project's theme and accent. Read for history, write for offer setup, coupons, the creator's own endpoint and display name.
- `scope-audit` Audit log. Every state change recorded and queryable for support, including project create, rename, Go live (`project_promoted`), Switch to sandbox (`project_demoted`), config save, archive and unarchive, and offer publish and archive. Project-scoped reads filter on the selected project.
- `scope-provider` Payment path names. Creator sales are paid through the creator's own payment service or checkout page; the platform stores no creator-sale payment-provider account, catalog, price link or credentials. `payment_paths` keeps only the stored names `provider_checkout` (send the buyer to the configured checkout URL) and `direct_sale`. The platform's own Paddle account serves only the creator service plan (`scope-service-plan`) and never processes a creator sale. One plain-language diagram explains the checkout flow.
- `scope-fee` Retired: provider fees and fee ranking are removed (item 310).
- `scope-payment-verification` Payment verification. Checkout starts on the platform only when the derived on-sale check passes and the active live config enables `provider_checkout`; it hands the buyer to the live config's checkout URL with the mode, offer and plan detail, platform order id and an unguessable checkout key in `custom_data`. When the project is not on sale, checkout refuses with the derived reason and creates no order; it never falls back to the platform purchase page. Checkout creates an order with `payment_due_at = created_at + 30 minutes`, `payment_status = pending` and `fulfillment_status = awaiting_payment`, and makes no creator call or reservation. The creator's paid notice is the payment proof. When the creator's checkout page confirms the payment, the creator's service calls `POST /v1/orders/{id}/paid-notice` with the order id and key. The platform accepts it only from the authenticated creator, only while the order is pending and only before `payment_due_at` (whether or not the expiry sweep has run), and only with a matching key hash. In one transaction it records the paid notice, records the amount and currency the creator service reports as the order's actual paid amount and currency even when they differ from the order snapshot, commits any coupon use, marks the order paid and `fulfilled`, and issues the claim code at once. The snapshot stays unchanged. A notice on a paid order is `duplicate`. A late notice, or one on an `expired` order, answers `409 the payment window has closed` and changes nothing. A browser redirect or a buyer message is never proof. The key is one per order, never reissued, and reaches the creator's checkout page in the handoff link; it is not shown on the buyer's item page or claim. No payment-service call marks a creator-sale payment paid in V1. A direct sale ticket never enters this path: it has no checkout handoff and no checkout key, and its sale is the creator's attestation (`scope-ticket`).
- `scope-coupon` Discount coupons. A creator can create, list, edit and deactivate item-scoped coupon codes for their own sellable items. A coupon is a percentage (1–99%) or a fixed amount in the item's currency; one coupon per order, no stacking; optional start/end and maximum redemptions. The platform reserves one use at checkout atomically, snapshots the discount on the order, and passes the final price in the checkout handoff. The final price must be at least one minor unit. A coupon changes price only: it never weakens payment verification, and it cannot create a claim.
- `scope-coupon-provider` Retired: provider discount references are removed (item 310). Every item can carry a coupon with no external reference, and the platform stores only the coupon terms and order snapshot.

### Out of scope, and what keeps it out

- `out-n1` **N1 Buyer accounts on the platform.** Buyers use a purchase handle and optional recovery email; no platform login is required. A buyer login would create a second identity system.
- `out-n2` **N2 Buyer subscriptions and auto-renew.** V1 sells prepaid buyer budgets. A new budget means a new purchase and a new code. No buyer renewal scheduler exists. The creator's own service-plan subscription (`scope-service-plan`) is separate and never changes a buyer budget.
- `out-n3` **N3 Device limits and anti-sharing.** Bearer-secret model. Rate limits are the only anti-abuse control. No device identity is stored.
- `out-n4` **N4 Traffic proxy or gateway.** Creator's service calls the platform. No customer traffic touches the platform.
- `out-n5` **N5 Money refunds.** Failed operations release the hold. Funds are handled by the payment service that processed the sale; the platform never moves money.
- `out-n6` **N6 Marketplace and payouts.** Buyers arrive through creator links only. One unlisted per-project page is reached only by its link (`hmb.sh/p/<random-id>`); there is no discovery surface, directory, search or listing. No payout ledger.
- `out-n7` **N7 Batch usage allocation.** One hold per buyer session, not per operation; the creator counts units locally per request. Multiple holds per session or platform batch settlement are out of scope. Revisit only with measured load evidence.
- `out-n8` **N8 Outbound webhooks to creators.** The claim result is returned synchronously. The creator polls for anything else. No retry queue in V1.
- `out-n9` **N9 Platform-held payment data for creator sales.** For creator sales the platform saves no payment credential: no notification secret, no API key, no read key, nothing about a creator-sale payment account. A stored write key would let the platform change the seller's catalog, prices or payouts. For its own service charge the platform stores only its platform Paddle subscription id, status, tier, Studio extra blocks, period and grace data; its platform Paddle credentials stay in the platform secret store and are not creator-sale payment data.
- `out-n10` **N10 Store-wide and stacked coupons.** V1 coupons are item-scoped and one per order. A store-wide coupon would need a discount mapping for every item; stacking would make the final price and refund rules ambiguous.
- `out-n11` **N11 Project deletion and resource moves.** A project is archived, never deleted; an archived project can be unarchived only back to sandbox, and going live again requires an active plan and enough available live services. An endpoint, Plan or item is duplicated into another project instead of moved. A move would rewrite the parent of live orders and claims.
- `out-n12` **N12 Project-level API tokens.** API tokens stay creator-wide. A second credential boundary would split the Usage API token without changing who can spend. An item-scoped integration link (`scope-integration-link`) is not an API token: it is a revocable capability for one item's claim-code route only and cannot call any other API route.
- `out-n13` **N13 Buyer-visible projects and project-scoped buy URLs.** One global buy link id per sellable item, and one random public id per project. A live project has one unlisted page reached only by its link, listing its offers in console order; sandbox and archived projects have no public page. Buy link ids, checkout and the rule that the buyer never needs an account are unchanged. A project page is not a discovery surface or second storefront.
- `out-n14` **N14 Platform-owned or operated payment accounts for creator sales.** The platform never provides, owns or operates a payment account for creator sales. Every creator-sale payment account is the creator's, and every creator sale settles there. The platform's own Paddle account serves only the account-bound creator service plan and never processes a creator's sale. Providing a creator-sale account would make the platform the seller and take on the financial and regulatory risk.
- `out-n15` **N15 Verified payment for direct sale tickets.** The platform cannot see money on a creator-owned account. A direct sale ticket records the creator's authenticated attestation, not a verified payment: no payment-service call, no amount match and no chargeback handling. The creator bears the risk, as with a paid notice. A mint is refused without a creator session or API token.
- `out-n16` **N16 A ticket-specific entitlement, plan or ledger.** A ticket issues the existing claimable unit into the same Plan, entitlement and usage ledger. There is no ticket budget, ticket usage API or second access system.
- `out-n17` **N17 Ticket cancel, reissue or platform refund.** V1 mints and spends a ticket. It has no cancel, reissue or refund path. A lost unspent link is not recoverable, so the creator must keep the link they were given at mint.
- `out-n18` **N18 Project-bound service subscriptions and per-project paid flags.** The service subscription and its live-service capacity bind to the creator account. Go live, creating or unarchiving a live service checks only the account's available live-service capacity, and Switch to sandbox frees a project's live services. A per-project subscription or paid flag would duplicate capacity accounting and block moving capacity between projects.
- `out-n19` **N19 Per-feature billing and arbitrary paid add-ons.** The plan is sold as four account tiers (Free, Starter, Builder, Studio) plus unbounded Studio extra blocks that each add live services and a sandbox project; plans and offers are unlimited. V1 adds no per-feature billing or other paid benefits beyond live-service and sandbox capacity.
- `out-n20` **N20 Buyer card data and Paddle credentials held by the platform.** Hummingbird uses Paddle's hosted checkout for its own service charge and stores only subscription id, status, tier, Studio extra blocks, period and grace data. No card data reaches the platform, and Paddle API keys and webhook secrets stay in the secret store and never appear in logs.

### Primary flow (buyer path)

The buyer path is primary. A failure there loses money. The creator path runs once per product and can be repaired by support.

1. Buyer opens a sellable-item link and sees saved display metadata with the platform Plan while the platform asks the creator endpoint for availability on each load. The item belongs to a project, but the buyer never sees the project.
2. Buyer may enter one coupon code. The platform resolves it against that item and creator, checks active state, dates and remaining uses, reserves one use atomically, and computes the final price. An invalid coupon refuses checkout with a generic message and creates no order.
3. Buyer starts checkout. The platform runs the derived on-sale check and refuses with its reason code, plain sentence and fix link (sandbox or archived project, no payment path, unpaid plan, over live-service capacity, draft or archived offer); a Direct sale path refuses on-site checkout with no order. It records the order snapshot with the mode, resolved handoff, `payment_due_at = created_at + 30 minutes` and `fulfillment_status = awaiting_payment`; it makes no creator call and no reservation, and an unavailable offer display does not block checkout.
4. The platform records an order snapshot of the Plan version, original price, coupon id, code snapshot, discount amount, final price, currency, quota, validity, displayed metadata, the item's project, the mode, the resolved offer service URL and the resolved handoff. It builds the checkout handoff to the live config's checkout URL with the mode, offer and plan detail, platform order id and an unguessable checkout key. Card data never reaches the platform.
5. When the creator's checkout page confirms the payment, the creator's service calls the paid notice with the order id and key. The creator, order id and key hash must match the order. The notice's reported amount and currency are recorded as the order's actual paid amount and currency even when they differ from the order's final price, for example after currency conversion. If the notice arrives before `payment_due_at`, the order is recorded paid and `fulfilled`, the coupon use is committed, and one claim code is issued at once in the same transaction. Duplicate notices on a paid order change nothing and return `duplicate`.
6. If the creator's service does not call the notice before `payment_due_at`, the 30-second sweep marks the order `expired` and the dashboard lists it as expired; a late notice answers `409 the payment window has closed` and the creator refunds through their payment service. The dashboard offers resend only while the order is awaiting payment.
7. If payment arrives at or after `payment_due_at`, the paid notice is refused and no claim is issued; the buyer can buy again and the creator resolves the payment with their payment service.
8. Buyer submits the claim code once. Code burns. Entitlement is created **active** with the purchased Plan's budget. An access secret is returned. When the order snapshot carries an offer service URL, the redemption response and the purchase page carry the use link `<service_url>?hb_use=<secret>`, or `&hb_use=<secret>` when the service URL already has a query, while the entitlement is active. A second submission is refused. This step calls no payment service.
9. Buyer calls the creator's service with the secret. The creator service validates server-to-server.
10. Creator service calls `hold` with a block of units before the operation. It calls `settle` with the units used after. Unused units return to the budget.
11. Buyer sees remaining budget in the creator's UI, read from the platform.

### Direct sale flow (a variant of the buyer path)

The ticket path adds a way to issue the same claimable unit. It is not a second product; it joins the buyer path at redemption.

1. The creator is paid by any channel and calls the authenticated mint route with the item and an idempotency key.
2. The platform resolves the item in the creator's tenant and project, requires it on sale under the derived check, its current Plan version and endpoint, and records the direct sale order with its mode, its resolved offer service URL and its attestor. It makes no creator call and creates no reservation.
3. The platform returns one ticket link with an unguessable, single-use token. The ticket is one claimable unit in `issued` state.
4. The creator sends the link to the buyer through the channel they used. The buyer opens the public ticket page.
5. The page offers direct redeem as the default and code generation as the other choice.
6. Direct redeem atomically spends the ticket, creates the entitlement with the purchased Plan budget, and returns the access secret once. The link dies. The buyer uses the service link through the creator's service, and usage follows the existing hold/settle/release ledger.
7. Code generation atomically spends the ticket, returns one claim code once, and the link dies. The buyer redeems the code later through the existing claim path, which creates the same entitlement and access secret.
8. Exactly one opener spends the ticket. A second opener is refused. The sale appears in the creator's sales list like any other sale, marked as a direct sale.

A creator who sells outside any checkout may ask for the code directly. The authenticated claim-code call on the item performs steps 1–2, then immediately spends the ticket as in step 7 and returns the code. The buyer never sees a link, and the code joins the buyer path at step 8.

### Service-plan flow (creator path)

1. The creator signs in and creates one free sandbox project.
2. The creator sets up its service config, endpoint, Plan and offer in the sandbox project, enables its sandbox payment paths and publishes its offers when ready. A sandbox project never sells to buyers. Sandbox projects have no live-capacity check, and the sandbox project limit is 1 on Free and 2/4/6 on Starter/Builder/Studio plus one per Studio extra block.
3. The creator picks a tier (Starter USD 5, Builder USD 10 or Studio USD 20) and, for Studio, a number of extra blocks at USD 5 each through the platform-owned Paddle checkout; the subscription is bound to the creator account. A plan change on an existing subscription upgrades immediately with prorated billing, or schedules a downgrade for the next billing period.
4. Paddle sends a signed subscription webhook. The platform verifies the signature, maps the configured price IDs to tier and block quantity, records the subscription id, tier, blocks, status, period and grace state on the creator account, and computes live-service and sandbox limits. A browser return never grants capacity. Pending downgrades stay pending until a signed webhook moves to the target.
5. The creator sets up the live mode config on purpose (sandbox values never carry over), publishes its offers and uses Go live to move the project to `live`. The platform checks that the account has an active plan and enough available live services for the project's service count, then promotes it; no per-project paid flag is stored. A project with no services promotes using 0 capacity. Promoting another project repeats the check, creating a live service checks one available live service, and archiving a live project frees its services. The creator can switch a live project back to sandbox; the status becomes sandbox, its services free live capacity, its offers stop selling with `project_sandbox`, the sandbox limit is checked, configs stay separate, and past live orders stay stored and claimable while hidden from Sales until the project is live again. Archiving works from sandbox or live and stops selling while keeping reads; unarchive always returns the project to sandbox and the creator must Go live again.
6. If a renewal payment fails, the account is `past_due` for 7 days and live services keep serving. If still unpaid after day 7, the account is restricted: capacity falls back to Free (0 live services, 1 sandbox project), live services stop new sales, extra sandbox projects are locked read-only, existing buyers keep access until expiry, and no data is deleted.
7. A later verified Paddle payment restores active status, tier capacity and sandbox capacity.
8. At launch, projects that exist today stay live under a 14-day launch grace period (an owner-tunable constant). All live services serve during grace, the dashboard and stored notification email receive a notice, and the sweep records restrictions when grace ends.
9. When the allowed live-service count drops below the live service count, the dashboard and stored notification email receive a notice naming the restricted services. The newest live services are restricted so serving services equal the allowed count; older services keep serving, restricted services pause new sales on all offers referencing them, and existing buyers keep access. A later verified payment restores restricted services in reverse restriction order.

### Metering model

- `meter-model` **Hold, then settle.** Token cost is known only after the call. A post-hoc-only model overshoots under concurrency.
- `meter-hold` `hold` merges permission check and block reservation. It reserves the caller's requested `units` until `now + ttl_seconds` (1–3600 seconds, default 300).
- `meter-cost` The Plan's metering rules name the operations it allows; a hold refuses an unknown operation. The hold size is the requested `units`, not a plan cost (AC-9).
- `meter-settle` `settle` records the units used and returns the unused units. `hold` and `settle` share one idempotency key.
- `meter-release` `release` returns the full hold when no work ran or on failure or cancellation.
- `meter-ttl` Holds have a short TTL. An expired hold returns its unused units exactly once.
- `meter-volume` One hold per buyer session and one settlement (`hold`, then `settle`; `release` replaces `settle` when no work ran). No platform call per request.
- `meter-grain` The budget counts a creator-named integer unit: tokens, calls or credits.

### Creator checkout paths


- `req-checkout-path` Every creator sale uses the project mode's `payment_paths`: `provider_checkout` sends the buyer to that mode's configured checkout URL, and `direct_sale` records the sale and issues a claim code. The two path names remain; no payment-provider account, catalog, price link, fee ranking or discount reference exists in V1 (item 310).
- `req-product-ref` A product reference is optional; blank means the item's slug, and a blank update resets it to the slug. The checkout handoff carries the order id and checkout key, and the creator service supplies its own price and product details.
- `req-offer-endpoint` An offer names its service by `service_id` only; the server derives `endpoint_url` and `creator_connection_id` from the project's latest Creator endpoint and refuses with `Set the Creator endpoint URL first.` when none exists.

### Coupon model

- `coupon-scope` Coupons are item-scoped. A coupon names one sellable item; a code is unique per creator. One coupon applies per order; stacking is refused.
- `coupon-value` A coupon is a percentage from 1 to 99, or a fixed amount in the item's currency. The final price must be at least one minor unit. A coupon that would zero the price is refused.
- `coupon-window` `starts_at` and `ends_at` are optional. `max_redemptions` is optional; when present it counts reserved and committed uses. An edit cannot set the maximum below uses already reserved or committed. A late verified payment after a release is honored and may exceed the maximum; it is a payment already taken, not a new checkout.
- `coupon-reserve` Checkout validates the coupon and reserves one use in the same transaction that creates the order. Concurrent checkouts for the last use have exactly one winner. A failure before handoff or checkout page release releases the reservation immediately; an abandoned post-handoff session releases it at session expiry. A later verified payment still honors the order snapshot.
- `coupon-proof` The coupon changes price only. The final discounted price is passed to the checkout page in the handoff; the platform never lowers the expected amount from a browser redirect or a buyer message. A paid notice with a different charged amount or currency is accepted and records the actual paid amount and currency on the order; the snapshot stays unchanged.
- `coupon-manage` The creator can create, list, edit and deactivate their own coupons from the dashboard. Existing orders keep their snapshot; edits apply to future checkouts. Code values are not secrets, but they are rate-limited at checkout and never logged with payment data.

## Claims

Claim blocks replace the former acceptance criteria and verification plan. Each Rule keeps the locked criterion or requirement text; Pass, Reject and Verify restate it without adding a new requirement. NFR targets are provisional: no volume figure was given, and they are revisited after 30 days of real traffic.

### AC-1: Issues one claim when the same paid notice arrives three times
- **Rule**: Given a pending order inside its payment window, when the same paid notice arrives three times, then exactly one order, one claim and one claim code exist and the order is `paid` and `fulfilled`.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: The scenario produces a different result, or a state the Rule forbids is accepted.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7
- **From**: V1 spec v1.54 — ac-1
- **Status**: current

### AC-2: Refuses a second redemption and keeps one entitlement
- **Rule**: Given a claim code, when redeemed twice, then the second attempt is refused and exactly one entitlement exists.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-2
- **Status**: current

### AC-3: Creates exactly one entitlement under concurrent redemption
- **Rule**: Given one code, when 50 redemptions run concurrently, then exactly one succeeds.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: The scenario produces a different result, or a state the Rule forbids is accepted.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: system-design#storage-contract @ sha256:3167a23f542cb913229a8c9748804063fdec713df738eb4a8e6fce92ce654190
- **From**: V1 spec v1.54 — ac-3
- **Status**: current

### AC-4: Does not overspend under 100 concurrent two-unit authorizations
- **Rule**: Given a budget of 100, when 100 concurrent `hold` calls request 2 units each, then accepted holds total at most 100 and the rest are denied.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: system-design#storage-contract @ sha256:3167a23f542cb913229a8c9748804063fdec713df738eb4a8e6fce92ce654190; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-4
- **Status**: current

### AC-5: Settles partial usage and replays the result
- **Rule**: Given a hold of 10, when `settle` reports 6, then 4 return to the budget and the ledger shows hold 10, settle 6, release 4.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: The scenario produces a different result, or a state the Rule forbids is accepted.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: system-design#storage-contract @ sha256:3167a23f542cb913229a8c9748804063fdec713df738eb4a8e6fce92ce654190
- **From**: V1 spec v1.54 — ac-5
- **Status**: current

### AC-6: Releases a hold and returns the full amount once
- **Rule**: Given a hold, when `release` is called or the TTL expires, then the full amount returns exactly once.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: The scenario produces a different result, or a state the Rule forbids is accepted.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: system-design#storage-contract @ sha256:3167a23f542cb913229a8c9748804063fdec713df738eb4a8e6fce92ce654190; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-6
- **Status**: current

### AC-7: Replays settle five times without deducting twice
- **Rule**: Given one idempotency key, when `settle` is retried five times, then the budget is deducted once.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: The scenario produces a different result, or a state the Rule forbids is accepted.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: system-design#storage-contract @ sha256:3167a23f542cb913229a8c9748804063fdec713df738eb4a8e6fce92ce654190
- **From**: V1 spec v1.54 — ac-7
- **Status**: current

### AC-8: Denies authorization for expired and revoked entitlements
- **Rule**: Given an expired entitlement or a revoked access secret, when `hold` is called with a valid API token and the access secret, then it is denied. The entitlement may be named by `entitlement_id` or resolved from the secret hash alone; a missing, unknown or ambiguous secret is denied. The secret is verified against its stored hash on every call, with no cached decision, so revocation takes effect on the next call. Holds taken before revocation still settle or release.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit, integration | oracle: assertion | double allowed: no
- **Points to**: system-design#storage-contract @ sha256:3167a23f542cb913229a8c9748804063fdec713df738eb4a8e6fce92ce654190; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7
- **From**: V1 spec v1.54 — ac-8
- **Status**: current

### AC-9: Passes the operation check and holds the requested units
- **Rule**: Given a Plan operation with a configured cost of 3 units, when a hold requests 5 units, then 5 units are held, not the plan cost; an unknown operation is refused.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit, integration | oracle: assertion | double allowed: no
- **Points to**: system-design#storage-contract @ sha256:3167a23f542cb913229a8c9748804063fdec713df738eb4a8e6fce92ce654190; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7
- **From**: V1 spec v1.54 — ac-9
- **Status**: current

### AC-10: Allows exactly the budget boundary and denies the next unit
- **Rule**: Given a budget of 1 unit, when a hold of 2 units is requested, then it is denied without a hold. A hold of 1 unit at exactly the remaining budget is accepted.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: system-design#storage-contract @ sha256:3167a23f542cb913229a8c9748804063fdec713df738eb4a8e6fce92ce654190; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-10
- **Status**: current

### AC-11: Records actor, time, before and after for each state change
- **Rule**: Given any state change, when support queries the audit log, then actor, time, before and after values are present.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: The scenario produces a different result, or a state the Rule forbids is accepted.
- **Verify**: unit | oracle: assertion | double allowed: n/a
- **Points to**: architecture#cross-cutting-concerns @ sha256:0f9a224fb74442ab6b39305e4f4813b9f2edeaad775ae2cf5feeb61b67ee5498; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7
- **From**: V1 spec v1.54 — ac-11
- **Status**: current

### AC-12: Updates product_ref after the first order
- **Rule**: Given a sellable item with one paid order, when the creator changes its product reference, then the update succeeds after the first order.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: The scenario produces a different result, or a state the Rule forbids is accepted.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7
- **From**: V1 spec v1.54 — ac-12
- **Status**: current

### AC-13: Serves saved display metadata and checks creator availability on each offer load
- **Rule**: Given a published item with saved display metadata, when the buyer opens it, then the platform serves that stored metadata and asks the creator endpoint `POST /v1/availability` once with the item's `product_ref`; opening it again asks again with no cache. Availability is never taken from a stored cache.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit, integration | oracle: assertion | double allowed: no
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#boundaries--interfaces @ sha256:d7c79d966c32a84fff329d6cfe7ee5d5b061a920fbe50ad74c5254997b605784
- **From**: V1 spec v1.54 — ac-13
- **Status**: current

### AC-14: Shows the reason the creator returned when availability is false
- **Rule**: Given the creator availability answer is `available: false`, when the buyer opens the offer, then the public item is `unavailable` with the trimmed creator reason or `the seller's service is not answering` when empty; given a timeout, transport error, non-2xx answer or invalid body, then it is `unknown` with `available: false`, `unavailable_reason: null` and one warning logged, keeps the buy form with `Try again` (which re-checks without starting checkout), and public checkout still creates the order with its 30-minute payment window and makes no creator call.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit, integration, UI | oracle: assertion | double allowed: no
- **Points to**: design/marketplace/design-system.md#states @ sha256:88f0f9581105e594d2b46eee5a2f146f6818e6a701ee33fec6a20e3d8c5cb85d; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-14
- **Status**: current

### AC-15: Passes an endpoint that answers availability and its probe
- **Rule**: Given a creator endpoint and its probe, when the contract check runs, then an endpoint that answers `POST /v1/availability` and its `probe` call passes and an endpoint that breaks the availability contract fails; public checkout and Direct sale tickets create no reservation.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit | oracle: assertion | double allowed: n/a
- **Points to**: system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf; system-design#boundaries--interfaces @ sha256:d7c79d966c32a84fff329d6cfe7ee5d5b061a920fbe50ad74c5254997b605784
- **From**: V1 spec v1.54 — ac-15
- **Status**: current

### AC-16: Records one paid notice and issues one claim atomically
- **Rule**: Given a pending order inside its payment window, when duplicate paid notices arrive, then the first marks the order paid and `fulfilled` and issues one claim code in one transaction, and repeated notices return `duplicate` with no second claim.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit, integration | oracle: assertion | double allowed: no
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-16
- **Status**: current

### AC-17: Refuses a paid notice at or after payment_due_at without changing the order
- **Rule**: Given the payment window closed, when a paid notice arrives at or after `payment_due_at` or for an `expired` order, then it answers `409 the payment window has closed`, the order stays unchanged, and no claim or entitlement is issued; the sweep marks due unpaid orders `expired` with one audit row.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit, integration | oracle: assertion | double allowed: no
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-17
- **Status**: current

### AC-18: Keeps the order snapshot after the source plan and metadata change
- **Rule**: Given a Plan or metadata edit after an order is created, when the order is read, then it retains the Plan version, price, quota, validity, and display metadata snapshot from purchase.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: The scenario produces a different result, or a state the Rule forbids is accepted.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: system-design#storage-contract @ sha256:3167a23f542cb913229a8c9748804063fdec713df738eb4a8e6fce92ce654190; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7
- **From**: V1 spec v1.54 — ac-18
- **Status**: current

### AC-19: Reports a verified identity without a provisioned tenant
- **Rule**: Given a newly registered but unprovisioned user, when they call a creator dashboard route, then access is denied and no tenant data is returned. Given a user whose provider-verified email identifies an operator-provisioned creator, when they sign in, then they can access only the linked creator tenant.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit | oracle: assertion | double allowed: n/a
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-19
- **Status**: current

### AC-20: Stores the recovery email encrypted and finds unpaid-free orders by hash
- **Rule**: Given a buyer supplies an email and loses the purchase link within 30 days of checkout, when they verify a valid recovery code, then they receive a short-lived recovery session, select one eligible order, and receive a new handle for that order to retrieve its unredeemed claim or, while its entitlement is active and unrevoked, to view the same use link on the purchase page. Unknown email/order, expired code, reused code, or a sixth attempt does not reveal order existence or grant access. A revoked or expired entitlement is not eligible, and after day 30 the recovery email is deleted and automated email recovery is unavailable.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-20
- **Status**: current

### AC-21: Alerts once at fifteen minutes after payment and keeps retrying without a claim
- **Rule**: Given a legacy order already in `pending_confirmation` remains timed out for 15 minutes after payment, then the order remains pending, exactly one alert is recorded for the order, the platform operator is notified on the operator alert webhook, the alert is visible in the creator dashboard, retries continue, and no claim is issued.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#boundaries--interfaces @ sha256:d7c79d966c32a84fff329d6cfe7ee5d5b061a920fbe50ad74c5254997b605784
- **From**: V1 spec v1.54 — ac-21
- **Status**: current

### AC-22: Is collapsed by default and shows the approved recovery-only text
- **Rule**: Given checkout is shown, then the optional email field has a collapsed “Why add an email?” explanation with the approved recovery-only text; when the buyer omits the email, checkout and claim display still work.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: The scenario produces a different result, or a state the Rule forbids is accepted.
- **Verify**: UI | oracle: assertion | double allowed: n/a
- **Points to**: design/marketplace/design-system.md#behaviour-and-interaction @ sha256:f702e0b5d3e906925c0635ac3a80d37689eceed31aacfe19a4ac37cc945c4f53; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#boundaries--interfaces @ sha256:d7c79d966c32a84fff329d6cfe7ee5d5b061a920fbe50ad74c5254997b605784
- **From**: V1 spec v1.54 — ac-22
- **Status**: current

### AC-23: Stores the address encrypted and never returns it in full
- **Rule**: Given a creator binds a notification email, when it is stored, then it is encrypted at rest and used only for creator account notices; order alerts do not use it. When the creator clears it, or the creator tenant is removed, the stored value is deleted. Reads and writes return only a masked address or null, never the stored value.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit | oracle: assertion | double allowed: n/a
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#boundaries--interfaces @ sha256:d7c79d966c32a84fff329d6cfe7ee5d5b061a920fbe50ad74c5254997b605784
- **From**: V1 spec v1.54 — ac-23
- **Status**: current

### AC-24: Lists alerts newest first, scoped to the tenant, with delivery state
- **Rule**: Given stored alerts for several creators, when a creator opens the dashboard alerts view, then they see only their own alerts, newest first, each with type, order, time and delivery state. No alert shows another tenant's data.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#boundaries--interfaces @ sha256:d7c79d966c32a84fff329d6cfe7ee5d5b061a920fbe50ad74c5254997b605784
- **From**: V1 spec v1.54 — ac-24
- **Status**: current

### AC-25: Signs a provisioned GitHub identity in and scopes the session to its tenant
- **Rule**: Given an operator provisions a creator keyed by a user's verified email, when that user signs in with GitHub, then the server requests the `user:email` scope, reads the primary verified address, resolves the identity to the creator keyed by that address, and the session reaches only that tenant.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: The scenario produces a different result, or a state the Rule forbids is accepted.
- **Verify**: unit | oracle: assertion | double allowed: n/a
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#boundaries--interfaces @ sha256:d7c79d966c32a84fff329d6cfe7ee5d5b061a920fbe50ad74c5254997b605784
- **From**: V1 spec v1.54 — ac-25
- **Status**: current

### AC-26: Signs a second provider in with the same verified email and denies a different email
- **Rule**: Given a sign-in whose provider-verified email matches no provisioned creator, then sign-in is refused with no session and no tenant data; and a sign-in with an unverified or missing email, or an identity already linked that presents a different verified email, is refused the same way.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit | oracle: assertion | double allowed: n/a
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-26
- **Status**: current

### AC-27: Offers only the providers whose credentials are complete and refuses the rest
- **Rule**: Given a provider whose credentials are complete, when the dashboard asks for sign-in options, then that provider is offered and can complete a sign-in; a provider with incomplete credentials is absent from the options and its sign-in and callback paths answer 404; and with zero complete providers sign-in is disabled and `/auth/me` answers 404.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit | oracle: assertion | double allowed: n/a
- **Points to**: system-design#boundaries--interfaces @ sha256:d7c79d966c32a84fff329d6cfe7ee5d5b061a920fbe50ad74c5254997b605784
- **From**: V1 spec v1.54 — ac-27
- **Status**: current

### AC-28: Signs in the same creator through either provider when the verified email matches
- **Rule**: Given a platform that supports several providers, when a provider is added, then the change is configuration and the adapter list only, never the route code; and the same provider-verified email reached through any provider signs in to the one keyed by that email.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit | oracle: assertion | double allowed: n/a
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#boundaries--interfaces @ sha256:d7c79d966c32a84fff329d6cfe7ee5d5b061a920fbe50ad74c5254997b605784
- **From**: V1 spec v1.54 — ac-28
- **Status**: current

### AC-29: Every dashboard page renders at 390 and 1280 px without console error or 5xx
- **Rule**: Given any dashboard page, when it is opened at phone width or desktop width, then its heading and API-backed content render, no uncaught console error is raised, and no request answers 5xx.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: UI | oracle: assertion | double allowed: n/a
- **Points to**: design/ux.md#interaction-rules @ sha256:68a9783cccb75e13b7ea97bf3c78e58be135c473d332e05313bb30333dacbd86; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf; system-design#boundaries--interfaces @ sha256:d7c79d966c32a84fff329d6cfe7ee5d5b061a920fbe50ad74c5254997b605784
- **From**: V1 spec v1.54 — ac-29
- **Status**: current

### AC-30: Records the issuer and subject of an unprovisioned sign-in
- **Rule**: Given a sign-in whose provider-verified email matches no operator-provisioned creator, when it is refused, then there is no session and no tenant data, and the operator can read the issuer, subject and provider id it carried from one structured warn line in the Creator API log.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit | oracle: assertion | double allowed: n/a
- **Points to**: architecture#cross-cutting-concerns @ sha256:0f9a224fb74442ab6b39305e4f4813b9f2edeaad775ae2cf5feeb61b67ee5498; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-30
- **Status**: current

### AC-31: Attaches a creator endpoint without SQL
- **Rule**: Given an operator holding the operator token, when the operator attaches a creator endpoint to that creator, then the request answers 201 with the new connection id, no service secret appears in the response, and a reservation reaches the attached creator endpoint with its service secret.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit | oracle: assertion | double allowed: n/a
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#boundaries--interfaces @ sha256:d7c79d966c32a84fff329d6cfe7ee5d5b061a920fbe50ad74c5254997b605784
- **From**: V1 spec v1.54 — ac-31
- **Status**: current

### AC-32: Refuses an unauthenticated attach, a plaintext endpoint and an unknown creator
- **Rule**: Given the operator plane, when an attach request carries no operator token, a creator endpoint is plaintext HTTP outside the development allowlist, or the named creator does not exist, then the request is refused: 401 without the token, 400 for the plaintext endpoint and 404 for an unknown creator.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit | oracle: assertion | double allowed: n/a
- **Points to**: system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf; system-design#boundaries--interfaces @ sha256:d7c79d966c32a84fff329d6cfe7ee5d5b061a920fbe50ad74c5254997b605784
- **From**: V1 spec v1.54 — ac-32
- **Status**: current

### AC-33: Staging up and down use the environment file
- **Rule**: Given a staging `up` and the environment file it names, when the stack starts, then `scripts/stg.sh` runs `scripts/stack.sh` with that file and prints the public edge; `down` stops the stack and clears a stale runtime environment file.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: The scenario produces a different result, or a state the Rule forbids is accepted.
- **Verify**: E2E | oracle: manual | double allowed: n/a
- **Points to**: architecture#cross-cutting-concerns @ sha256:0f9a224fb74442ab6b39305e4f4813b9f2edeaad775ae2cf5feeb61b67ee5498; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf; system-design#boundaries--interfaces @ sha256:d7c79d966c32a84fff329d6cfe7ee5d5b061a920fbe50ad74c5254997b605784
- **From**: V1 spec v1.54 — ac-33
- **Status**: current

### AC-34: Names the three first-run steps, their owners and their live state
- **Rule**: Given a creator whose plans, items and orders are all empty, when the cover renders, then it names three first-run steps in order — creator endpoint, first plan, first sellable item — each with its owner and one state word read from `GET /v1/connections` (`creator_connections`), `GET /v1/plans` or `GET /v1/items`; the endpoint step says the creator can add or replace the row and names the operator as a fallback in prose; no operator token or key appears, the dashboard sends no operator request on the creator's behalf, and the plan and item steps link to their tabs.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: UI | oracle: assertion | double allowed: n/a
- **Points to**: design/design-system.md#components @ sha256:51ff979dcc60e4bff0406375f9bdb869d61f3cd2dc3821eec6be3b74d934d225; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#boundaries--interfaces @ sha256:d7c79d966c32a84fff329d6cfe7ee5d5b061a920fbe50ad74c5254997b605784
- **From**: V1 spec v1.54 — ac-34
- **Status**: current

### AC-35: Shows the first-run block only while plans, items and orders are empty
- **Rule**: Given the first-run cover, when the plan, item and order reads are all empty, then the block is shown and the endpoint step states what `GET /v1/connections` actually answered — `ready`, `open`, `reading` while the read is in flight, or `unknown` with one red line in words when it fails; when a plan, an order or an item exists, the block is absent, and an item retires it on the next read of the cover. The block carries no checklist chrome and no disabled form.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: UI | oracle: assertion | double allowed: n/a
- **Points to**: design/ux.md#interaction-rules @ sha256:68a9783cccb75e13b7ea97bf3c78e58be135c473d332e05313bb30333dacbd86; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-35
- **Status**: current

### AC-36: Every place and Setup page renders at 390 and 1280 px without console error or 5xx
- **Rule**: Given a creator with creator endpoints, when the Connections page renders, then each creator endpoint shows its id, endpoint-url host and creation time, all read from `GET /v1/connections`; each row shows the count and slugs of the sellable items that name it, computed from `GET /v1/items`, with one state word, `in use` or `unused`; the page offers replace and remove for a creator endpoint, and states that a saved endpoint is tested once for reachability; no token or secret is shown.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: UI | oracle: assertion | double allowed: n/a
- **Points to**: design/design-system.md#components @ sha256:51ff979dcc60e4bff0406375f9bdb869d61f3cd2dc3821eec6be3b74d934d225; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#boundaries--interfaces @ sha256:d7c79d966c32a84fff329d6cfe7ee5d5b061a920fbe50ad74c5254997b605784
- **From**: V1 spec v1.54 — ac-36
- **Status**: current

### AC-38: Lists claims with state and budget, never the code, and hides another tenant claim
- **Rule**: Given a creator with claim codes, when a sale is opened, then the sale pane reads the claim rows from `GET /v1/claims`, selects the row for that order, and shows a claim reference, the order short id, the offer slug, the issue time, the access window end once redeemed, the remaining and total budget from the entitlement, and exactly one state word — `issued`, `redeemed`, `expired` or `void`, where `void` means the order never completed; the response and the page never carry the code in any form, so the first column is a mask derived from the claim id; and another creator's claim is refused 404 on reveal.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit | oracle: assertion | double allowed: n/a
- **Points to**: system-design#storage-contract @ sha256:3167a23f542cb913229a8c9748804063fdec713df738eb4a8e6fce92ce654190; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7
- **From**: V1 spec v1.54 — ac-38
- **Status**: current

### AC-39: Reveals the code once, writes one audit row, and the list never contains it
- **Rule**: Given one of the creator's claims, when reveal is requested, then the decrypted code is returned once in that response with `Cache-Control: no-store`, exactly one append-only `audit_log` row names the claim and the consumer and never the code, the code is absent from every `GET /v1/claims` response, and closing the sale removes the code from the page.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit | oracle: assertion | double allowed: n/a
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#boundaries--interfaces @ sha256:d7c79d966c32a84fff329d6cfe7ee5d5b061a920fbe50ad74c5254997b605784
- **From**: V1 spec v1.54 — ac-39
- **Status**: current

### AC-40: Records the previous values of exactly the columns an item update changed
- **Rule**: Given an item update, when the audit log is read, then its one row records as `before_state` only the previous values of the columns the update actually changed, including the old plan version when the item is repointed, and `after_state` remains the requested changes.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: The scenario produces a different result, or a state the Rule forbids is accepted.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: architecture#cross-cutting-concerns @ sha256:0f9a224fb74442ab6b39305e4f4813b9f2edeaad775ae2cf5feeb61b67ee5498; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#boundaries--interfaces @ sha256:d7c79d966c32a84fff329d6cfe7ee5d5b061a920fbe50ad74c5254997b605784
- **From**: V1 spec v1.54 — ac-40
- **Status**: current

### AC-41: Repoints an item across the project and refuses a version outside it
- **Rule**: Given an item in the editor, when the creator selects another plan version in the same project, then the editor lists one option per plan: the offer's own plan version for its current plan and the plan's current version for every other plan, each with that version's price and quota, asks for confirmation that spells the price and quota change, notes that open checkouts keep their price, and saves with exactly one `PATCH /v1/items/:id` that includes `plan_version_id` only when it changed and exactly one `item_updated` audit row; an unchanged plan omits `plan_version_id`; a version that belongs to another project is refused as belonging to another project, and a version that belongs to another creator is refused as not the creator's.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: integration, UI | oracle: assertion | double allowed: no
- **Points to**: design/design-system.md#components @ sha256:51ff979dcc60e4bff0406375f9bdb869d61f3cd2dc3821eec6be3b74d934d225; system-design#storage-contract @ sha256:3167a23f542cb913229a8c9748804063fdec713df738eb4a8e6fce92ce654190; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7
- **From**: V1 spec v1.54 — ac-41
- **Status**: current

### AC-42: Marks the offer unknown and warns once when availability returns 500
- **Rule**: Given a published item, when the creator endpoint answers `POST /v1/availability` with an error, invalid body or misses the request deadline, then the public item is served with its saved display metadata and `availability: "unknown"`, `available: false`, `unavailable_reason: null` and `purchasable: false`, one warning is logged, and public checkout still starts an order with its 30-minute payment window without calling the creator; the display metadata is never fetched from the creator.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit, integration | oracle: assertion | double allowed: no
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-42
- **Status**: current

### AC-43: Fills every entitlement row from one list read and asks for no balance
- **Rule**: Given a creator with entitlements, when the Entitlements page reads `GET /v1/entitlements`, then one response fills every row with the item slug, a masked buyer reference derived from the purchase handle, the used and remaining units and the held units from the budget ledger, and exactly one state word — `active`, `nearly spent`, `spent`, `issued`, `expired` or `revoked`, where nearly spent means at most 20 percent remains, spent means none remains, issued means nothing has been metered or held yet, and revoked wins over expiry; the page makes no further request per row, and loading, error and empty each read as themselves. The response and the page never carry a buyer email, because the system does not keep one in the clear; the drawn frame's email is replaced by the masked reference.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: UI | oracle: assertion | double allowed: n/a
- **Points to**: design/design-system.md#components @ sha256:51ff979dcc60e4bff0406375f9bdb869d61f3cd2dc3821eec6be3b74d934d225; system-design#storage-contract @ sha256:3167a23f542cb913229a8c9748804063fdec713df738eb4a8e6fce92ce654190; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7
- **From**: V1 spec v1.54 — ac-43
- **Status**: current

### AC-44: Keeps spent rows red with the word and sums the footer from the rows
- **Rule**: Given the entitlements table, when its rows render, then each row carries one filled green bar beside the words `used / quota · left` and its state word; an exhausted row turns its bar red and prints the word `spent` in red, carries no green, and red appears once in that row, never beside a green bar; the footer band reads `Across N entitlements · U / Q spent · P%` with `U` and `Q` equal to the sums of the rows and `P` rounded, and it is absent when the list is empty; at 390 the row stacks to key and value with no horizontal scroll.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: UI | oracle: assertion | double allowed: n/a
- **Points to**: design/design-system.md#components @ sha256:51ff979dcc60e4bff0406375f9bdb869d61f3cd2dc3821eec6be3b74d934d225; system-design#storage-contract @ sha256:3167a23f542cb913229a8c9748804063fdec713df738eb4a8e6fce92ce654190; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7
- **From**: V1 spec v1.54 — ac-44
- **Status**: current

### AC-45: Makes a new plan version current and supersedes exactly one
- **Rule**: Given a creator whose plan has a current version, when the creator creates a new version, then exactly one version of that plan is current — the new one — and the version it replaced stops being current without being edited or deleted; every version stays readable with the numbers it was created with; every sellable item on that plan moves to the new current version in the same transaction while items on other plans stay unchanged; one audit row names the new version, the version it superseded and the moved offers; and the plan list marks exactly one version per plan as current.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit, integration, UI | oracle: assertion | double allowed: no
- **Points to**: design/design-system.md#components @ sha256:51ff979dcc60e4bff0406375f9bdb869d61f3cd2dc3821eec6be3b74d934d225; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#boundaries--interfaces @ sha256:d7c79d966c32a84fff329d6cfe7ee5d5b061a920fbe50ad74c5254997b605784
- **From**: V1 spec v1.54 — ac-45
- **Status**: current

### AC-46: Rolls a plan back to an older version and moves the plan offers
- **Rule**: Given a plan with several versions, when the creator rolls back to an older one, then that version becomes current, every sellable item on the plan moves to it in the same transaction while items on other plans keep their version, the audit row names both it and the version it replaced and records the moved offers, no `plan_version` row is updated or deleted, and a checkout already open or an existing order keeps the price and version it started with.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: The scenario produces a different result, or a state the Rule forbids is accepted.
- **Verify**: integration, UI | oracle: assertion | double allowed: no
- **Points to**: design/design-system.md#components @ sha256:51ff979dcc60e4bff0406375f9bdb869d61f3cd2dc3821eec6be3b74d934d225; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#boundaries--interfaces @ sha256:d7c79d966c32a84fff329d6cfe7ee5d5b061a920fbe50ad74c5254997b605784
- **From**: V1 spec v1.54 — ac-46
- **Status**: current

### AC-47: Shows each plan once with its current version and its history behind it
- **Rule**: Given a creator with plans, when the Plans page renders, then each plan appears once, showing its current version with price, quota and the number of items using that version; that plan's other versions sit behind its own history, which marks which one is current and how many items use each; opening a plan shows its detail with every version, each version's operations and the items that use it, and one back control returns to the list; the editor takes currency, quota unit and validity from the project's offer options and explains an operation cost in one sentence; and a version of another plan is never a peer row of this plan.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: UI | oracle: assertion | double allowed: n/a
- **Points to**: design/design-system.md#components @ sha256:51ff979dcc60e4bff0406375f9bdb869d61f3cd2dc3821eec6be3b74d934d225; system-design#storage-contract @ sha256:3167a23f542cb913229a8c9748804063fdec713df738eb4a8e6fce92ce654190; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7
- **From**: V1 spec v1.54 — ac-47
- **Status**: current

### AC-48: Refuses a rollback to the current, an unknown or another creator's version
- **Rule**: Given the rollback control, when the target is the current version, a version that does not exist, or a version of another creator, then the request is refused with a named reason and no audit row is written; the page shows the refusal as one message and leaves the current version unchanged.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit, integration | oracle: assertion | double allowed: no
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-48
- **Status**: current

### AC-49: Issues the claim at once and joins the buyer run
- **Rule**: Given one buyer run carrying a run id, when the run completes, then each money-path step logs exactly one structured line with a stable event name and the run id, in the order the steps happened; a duplicate paid notice returns the same answer and adds no second `claim.issued` line; a deliberately refused step — a second redemption of the same claim — logs its own event with outcome `refused` and a cause, so a successful run contains no `run.failed` line at all; and filtering the combined log by the run id yields the whole story with no other run's lines.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: architecture#cross-cutting-concerns @ sha256:0f9a224fb74442ab6b39305e4f4813b9f2edeaad775ae2cf5feeb61b67ee5498; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-49
- **Status**: current

### AC-50: Keeps secrets and buyer email out of the run log
- **Rule**: Given a completed run, when every log line and every journal line for it is read, then none carries a claim code, an access secret, an API token, a payment secret or key, an OIDC secret or a buyer email; the run journal is still enough to tell what happened from the ids and the outcomes alone.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: architecture#cross-cutting-concerns @ sha256:0f9a224fb74442ab6b39305e4f4813b9f2edeaad775ae2cf5feeb61b67ee5498; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#boundaries--interfaces @ sha256:d7c79d966c32a84fff329d6cfe7ee5d5b061a920fbe50ad74c5254997b605784
- **From**: V1 spec v1.54 — ac-50
- **Status**: current

### AC-51: Drives the whole money path against the fake creator and reports every step
- **Rule**: Given the fake creator and a running stack, when the fake buyer runs one scenario, then it drives publish, buyer read, checkout, the creator's paid notice, claim redemption and usage hold, settle and release against the real APIs, prints one line per step with its outcome, writes one journal file for the run, and exits non-zero if any step fails; it refuses to run with `NODE_ENV=production`, and no production entrypoint imports it.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: architecture#cross-cutting-concerns @ sha256:0f9a224fb74442ab6b39305e4f4813b9f2edeaad775ae2cf5feeb61b67ee5498; system-design#storage-contract @ sha256:3167a23f542cb913229a8c9748804063fdec713df738eb4a8e6fce92ce654190; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7
- **From**: V1 spec v1.54 — ac-51
- **Status**: current

### AC-52: Sends the run id to the creator service and logs it with the answer
- **Rule**: Given a run id on an inbound buyer request, when the Creator API asks the creator service for availability or a reservation, then the outbound request carries the run id and the creator's log line for it carries the run id too, so one id joins both processes.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: The scenario produces a different result, or a state the Rule forbids is accepted.
- **Verify**: unit | oracle: assertion | double allowed: n/a
- **Points to**: architecture#cross-cutting-concerns @ sha256:0f9a224fb74442ab6b39305e4f4813b9f2edeaad775ae2cf5feeb61b67ee5498; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#boundaries--interfaces @ sha256:d7c79d966c32a84fff329d6cfe7ee5d5b061a920fbe50ad74c5254997b605784
- **From**: V1 spec v1.54 — ac-52
- **Status**: current

### AC-53: Reports a failing step with its cause and leaves the stack up
- **Rule**: Given a run that fails at a step, when it ends, then it prints the failing step with its cause and a non-zero exit, writes the same into its journal, and the stack stays up; a run is repeatable: a second run against the same creator reports its own run id and leaves the first journal intact.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: architecture#cross-cutting-concerns @ sha256:0f9a224fb74442ab6b39305e4f4813b9f2edeaad775ae2cf5feeb61b67ee5498; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-53
- **Status**: current

### AC-54: Starts the same services from one compose file for every environment
- **Rule**: Given a deployment target, when it runs the platform, then within it local and cloud run the same descriptor with the same command and differ only in the environment file they are given — host name, port, database URL, mode and secrets — and across targets every target runs the same images, the same role commands, the same health probes and the same environment inventory. A target may differ in how a role is scheduled and how traffic reaches the platform — a platform that terminates TLS itself needs no proxy, a platform with cron invokes the task rather than looping it — and in nothing else: no target adds a process the contract does not name, and none changes what a role does. The compose target's file contains no creator-side service, and the edge is its only published port.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit | oracle: assertion | double allowed: n/a
- **Points to**: architecture#cross-cutting-concerns @ sha256:0f9a224fb74442ab6b39305e4f4813b9f2edeaad775ae2cf5feeb61b67ee5498; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7
- **From**: V1 spec v1.54 — ac-54
- **Status**: current

### AC-55: Keeps the creator-side service out of the platform compose file
- **Rule**: Given the creator-side service, when it is deployed, then it is a separate deployable with its own compose file, project name, image and port, outside the platform compose file and images, while sharing the repository and its test gate; it is reachable by the platform only over the network through the endpoint allowlist, and it can be started, marked unavailable, made slow or made to serve bad metadata on its own, while its log is read on its own.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: The scenario produces a different result, or a state the Rule forbids is accepted.
- **Verify**: unit | oracle: assertion | double allowed: n/a
- **Points to**: architecture#cross-cutting-concerns @ sha256:0f9a224fb74442ab6b39305e4f4813b9f2edeaad775ae2cf5feeb61b67ee5498; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-55
- **Status**: current

### AC-56: Refuses a line that is missing a required field or invents an event
- **Rule**: Given any service that writes a log line, when the line is written, then it is one JSON object on one line carrying `ts`, `level`, `service` and `event` from one shared catalogue, plus `req_id` inside a request and `run_id` for work that belongs to a buyer's run; the event name is checked against the catalogue so a misspelling cannot invent an event, and a line that carries a secret-shaped field, a claim code, an access secret or an email address is refused rather than written.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit | oracle: assertion | double allowed: n/a
- **Points to**: architecture#cross-cutting-concerns @ sha256:0f9a224fb74442ab6b39305e4f4813b9f2edeaad775ae2cf5feeb61b67ee5498; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-56
- **Status**: current

### AC-57: Keeps one durable row per checkout step under the run id
- **Rule**: Given a money-path step, when it happens, then it writes one `run_event` row carrying the run id, the event name, the ids it touched, the outcome and the instant, so the story of one purchase outlives the process that logged it; the row joins to `audit_log` and to `orders` on the same id, is readable months later, and is purged by a scheduled job only after the stated retention period.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: The scenario produces a different result, or a state the Rule forbids is accepted.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: architecture#cross-cutting-concerns @ sha256:0f9a224fb74442ab6b39305e4f4813b9f2edeaad775ae2cf5feeb61b67ee5498; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#boundaries--interfaces @ sha256:d7c79d966c32a84fff329d6cfe7ee5d5b061a920fbe50ad74c5254997b605784
- **From**: V1 spec v1.54 — ac-57
- **Status**: current

### AC-58: Generates a service secret on create and never returns it again
- **Rule**: Given a signed-in creator whose tenant is linked, when they save a creator endpoint with an HTTPS base URL and no service secret, then the platform generates a service secret and returns it once in the 201 response, the endpoint is stored for that tenant alone with the secret encrypted, the Connections page shows the new host on that row, `GET /v1/connections` returns the host and never the service secret, and one audit row names the change with the creator as actor. A replace keeps the stored service secret, and regenerating replaces it in place and returns the new secret once.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit, integration | oracle: assertion | double allowed: no
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#boundaries--interfaces @ sha256:d7c79d966c32a84fff329d6cfe7ee5d5b061a920fbe50ad74c5254997b605784
- **From**: V1 spec v1.54 — ac-58
- **Status**: current

### AC-59: Refuses a save whose endpoint times out and keeps the old one
- **Rule**: Given a candidate endpoint, when the creator saves it, then the platform sends one `POST /v1/availability` carrying a sentinel `product_ref` and refuses the save unless the candidate answers inside the creator client's deadline, naming the failure; no row is written and any previously active endpoint keeps serving the same items. A 401 or 403 answer refuses the save with `service secret rejected`; any other HTTP status is an answer. No answer is a timeout, a resolution or TLS failure, a destination the endpoint guard refuses, or a body over the size cap.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit | oracle: assertion | double allowed: n/a
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-59
- **Status**: current

### AC-60: Hides another tenant's endpoint from read, save and remove
- **Rule**: Given two linked creator tenants, when creator A names creator B's endpoint id in a read, save or remove, then the answer is `404` and nothing changes for either tenant.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit | oracle: assertion | double allowed: n/a
- **Points to**: system-design#boundaries--interfaces @ sha256:d7c79d966c32a84fff329d6cfe7ee5d5b061a920fbe50ad74c5254997b605784
- **From**: V1 spec v1.54 — ac-60
- **Status**: current

### AC-62: Refuses to remove an endpoint an item still names
- **Rule**: Given a sellable item that names a creator endpoint, when the creator tries to remove that endpoint, then the removal is refused, the response names the item slugs that hold it, and the endpoint still serves those items.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit | oracle: assertion | double allowed: n/a
- **Points to**: system-design#storage-contract @ sha256:3167a23f542cb913229a8c9748804063fdec713df738eb4a8e6fce92ce654190; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7
- **From**: V1 spec v1.54 — ac-62
- **Status**: current

### AC-63: Scopes endpoints, plans and items to one project and hides another
- **Rule**: Given a creator with two projects, when they create an endpoint, a Plan and an item in project A, then each row names A, project B's reads stay empty, and no project B response carries an A id; a project id owned by another creator answers 404.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#boundaries--interfaces @ sha256:d7c79d966c32a84fff329d6cfe7ee5d5b061a920fbe50ad74c5254997b605784
- **From**: V1 spec v1.54 — ac-63
- **Status**: current

### AC-64: Refuses an item whose endpoint or plan version belongs to another project
- **Rule**: Given an item in project A, when the creator attaches an endpoint or Plan version that belongs to project B, then the write is refused, names the project mismatch, and changes nothing.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-64
- **Status**: current

### AC-65: Backfills existing resources into one default project and leaves an empty creator empty
- **Rule**: Given a creator with existing endpoints, Plans or items before the project migration, when it runs, then exactly one project named "Default" holds every existing resource, no resource is left without a project, and a creator with none gets no project.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7
- **From**: V1 spec v1.54 — ac-65
- **Status**: current

### AC-66: Refuses checkout for an archived project's item and keeps its history readable
- **Rule**: Given an archived project, when a buyer starts checkout for one of its items, then checkout is refused; its orders, claims and entitlements remain readable in the dashboard, and its endpoint rows stay stored.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-66
- **Status**: current

### AC-67: Lists projects and scopes every tab to the chosen one
- **Rule**: Given a creator with two projects, when the Projects view renders, then it lists each project with its name and one state word, offers create and rename, and choosing one scopes Plans, Items, Orders, Claims and Entitlements; Connections shows only that project's endpoints; at 390 and 1280 px the view has no horizontal scroll.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: UI | oracle: assertion | double allowed: n/a
- **Points to**: design/ux.md#interaction-rules @ sha256:68a9783cccb75e13b7ea97bf3c78e58be135c473d332e05313bb30333dacbd86; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#boundaries--interfaces @ sha256:d7c79d966c32a84fff329d6cfe7ee5d5b061a920fbe50ad74c5254997b605784
- **From**: V1 spec v1.54 — ac-67
- **Status**: current

### AC-68: Hides another project's and another creator's rows from a project-scoped read
- **Rule**: Given a creator with projects A and B, when a read for A names a B row id, then the answer is 404 and no B row appears; the same holds for another creator's project id.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit | oracle: assertion | double allowed: n/a
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#boundaries--interfaces @ sha256:d7c79d966c32a84fff329d6cfe7ee5d5b061a920fbe50ad74c5254997b605784
- **From**: V1 spec v1.54 — ac-68
- **Status**: current

### AC-69: Applies an item coupon once and snapshots the discount
- **Rule**: Given an active 20% coupon on an item priced 100 minor units, when the buyer checks out with the code, then the order snapshot records original 100, discount 20 and final 80; one coupon use is reserved; the checkout handoff carries the final price 80; and no claim exists until a verified payment of 80 arrives after reservation consumption.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#boundaries--interfaces @ sha256:d7c79d966c32a84fff329d6cfe7ee5d5b061a920fbe50ad74c5254997b605784
- **From**: V1 spec v1.54 — ac-69
- **Status**: current

### AC-70: Lets exactly one of two concurrent checkouts take the last coupon use
- **Rule**: Given a coupon with one remaining use, when two checkouts apply it concurrently, then exactly one reserves the use and starts checkout; the other is refused with the same generic invalid-coupon response, creates no order, and calls no payment service.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: system-design#storage-contract @ sha256:3167a23f542cb913229a8c9748804063fdec713df738eb4a8e6fce92ce654190; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7
- **From**: V1 spec v1.54 — ac-70
- **Status**: current

### AC-71: Refuses an expired coupon before creating an order
- **Rule**: Given an expired, inactive, wrong-item or exhausted coupon, when the buyer enters its code, then checkout is refused with a generic message, no order or reservation is created, and no payment-service call is made.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-71
- **Status**: current

### AC-72: Records a differing paid amount and currency and still issues one claim
- **Rule**: Given an order whose final price is 80 USD, when the paid notice reports an actual paid amount of 79 and currency EUR, then the order becomes paid with actual paid amount 79 and currency EUR, its snapshot stays 80 USD, and exactly one claim is issued.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: The scenario produces a different result, or a state the Rule forbids is accepted.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7
- **From**: V1 spec v1.54 — ac-72
- **Status**: current

### AC-73: Does not rewrite an order when its coupon changes
- **Rule**: Given an order bought with a coupon, when the creator edits or deactivates that coupon, then the existing order's snapshot and payment verification are unchanged, and a new checkout uses the edited coupon rules.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: The scenario produces a different result, or a state the Rule forbids is accepted.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#boundaries--interfaces @ sha256:d7c79d966c32a84fff329d6cfe7ee5d5b061a920fbe50ad74c5254997b605784
- **From**: V1 spec v1.54 — ac-73
- **Status**: current

### AC-75: Redeems a claim into one entitlement and hides the code afterwards
- **Rule**: Given a paid order with an issued claim, when the payment service is unavailable, when the buyer redeems the claim, then the code burns, exactly one entitlement is created with the purchased budget, and the redemption path makes no payment-service call.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: system-design#storage-contract @ sha256:3167a23f542cb913229a8c9748804063fdec713df738eb4a8e6fce92ce654190; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7
- **From**: V1 spec v1.54 — ac-75
- **Status**: current

### AC-76: Starts checkout and refuses a stale plan version
- **Rule**: Given an item, when checkout starts, then it creates an order; and when the item's Plan version changed before checkout, then checkout is refused with `item changed during checkout`.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-76
- **Status**: current

### AC-77: Derives the item endpoint, connection and product reference from the project
- **Rule**: Given a project with a Creator endpoint, when an offer is created or updated with `service_id` only, then the server derives `endpoint_url` and `creator_connection_id` from the project's latest Creator endpoint, a blank `product_ref` defaults to the slug and a blank update resets it to the slug; without an endpoint, create and update are refused with `Set the Creator endpoint URL first.`
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-77
- **Status**: current

### AC-81: Seeds a project option set from the template and leaves saved plans unchanged
- **Rule**: Given a project, when the creator opens its offer options, then it starts from the platform template and saves currency, quota unit, validity presets and operation names as one suite of structured lists with add and remove controls, inline validation and a clear empty state; the plan editor offers those values; editing or archiving an option never rewrites a stored plan version or order.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: integration, UI | oracle: assertion | double allowed: no
- **Points to**: design/ux.md#interaction-rules @ sha256:68a9783cccb75e13b7ea97bf3c78e58be135c473d332e05313bb30333dacbd86; system-design#storage-contract @ sha256:3167a23f542cb913229a8c9748804063fdec713df738eb4a8e6fce92ce654190; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7
- **From**: V1 spec v1.54 — ac-81
- **Status**: current

### AC-82: Opens a plan detail and uses pick lists in the editor
- **Rule**: Given a creator with a plan, when they open its detail, then every version, its operations and the items that use it are shown; the editor uses pick lists for currency, quota unit and validity and a stepper for quota; saving creates a new version as before.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: The scenario produces a different result, or a state the Rule forbids is accepted.
- **Verify**: UI | oracle: assertion | double allowed: n/a
- **Points to**: design/ux.md#interaction-rules @ sha256:68a9783cccb75e13b7ea97bf3c78e58be135c473d332e05313bb30333dacbd86; system-design#storage-contract @ sha256:3167a23f542cb913229a8c9748804063fdec713df738eb4a8e6fce92ce654190; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7
- **From**: V1 spec v1.54 — ac-82
- **Status**: current

### AC-83: Adds one Back control that returns the offer at its old scroll position
- **Rule**: Given an item, when the creator opens its detail, then the plan reference opens its own detail, the detail lists no read-only provider row, and one back control returns to the previous page at its old scroll; the preview shows the buyer view from a dashboard-only route that writes nothing and is not a public link.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit, UI | oracle: assertion | double allowed: n/a
- **Points to**: design/design-system.md#components @ sha256:51ff979dcc60e4bff0406375f9bdb869d61f3cd2dc3821eec6be3b74d934d225; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#boundaries--interfaces @ sha256:d7c79d966c32a84fff329d6cfe7ee5d5b061a920fbe50ad74c5254997b605784
- **From**: V1 spec v1.54 — ac-83
- **Status**: current

### AC-84: Groups the project tabs and disables them until a project is chosen
- **Rule**: Given a chosen project, when the rail renders, then Projects and Connections are shown as creator-wide, the project tabs are grouped and marked as needing a project, and they are disabled until a project is chosen; at 390 and 1280 px the rail has no horizontal scroll.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: UI | oracle: assertion | double allowed: n/a
- **Points to**: design/design-system.md#components @ sha256:51ff979dcc60e4bff0406375f9bdb869d61f3cd2dc3821eec6be3b74d934d225; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7
- **From**: V1 spec v1.54 — ac-84
- **Status**: current

### AC-85: Marks an order paid from a creator notice with the matching key
- **Rule**: Given a paid notice with a matching order key before `payment_due_at`, when it arrives, then the order becomes paid and `fulfilled` and one claim is issued at once; a wrong key, another order's key, an expired or late order, another tenant, or a public route changes nothing and answers 4xx (`the payment window has closed` for late or expired); a duplicate returns `duplicate` with no second claim.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit, integration | oracle: assertion | double allowed: no
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-85
- **Status**: current

### AC-86: Mints one direct sale and one link with no creator call; a repeated key returns the same ticket
- **Rule**: Given an authenticated creator and a sellable item in their project with a valid current Plan version and creator endpoint, when the creator mints one ticket, then exactly one direct sale order is recorded with the item's project, Plan version, price and currency snapshot, the creator as attestor and time, and source `direct_sale`; the mint makes no creator call and creates no reservation; one ticket link is returned; and a repeated mint with the same idempotency key returns the same ticket and creates no second order.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: system-design#storage-contract @ sha256:3167a23f542cb913229a8c9748804063fdec713df738eb4a8e6fce92ce654190; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7
- **From**: V1 spec v1.54 — ac-86
- **Status**: current

### AC-87: Races direct redeem and code generation to one winner and never creates both
- **Rule**: Given a minted ticket, when two buyers open its link at the same time and one chooses direct redeem while the other generates a code, then exactly one spend succeeds, the other is refused, and the platform holds exactly one claim code or one entitlement for that ticket, never both.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-87
- **Status**: current

### AC-88: Spends a ticket by direct redeem, returns the secret once, and leaves no code
- **Rule**: Given a minted ticket, when the buyer chooses direct redeem, then the ticket is spent, its link dies, no claim code exists, exactly one entitlement is created with the purchased Plan budget, the access secret is returned once, and a second open of the link is refused. The creator's sales list shows the order as sold as a direct sale.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: system-design#storage-contract @ sha256:3167a23f542cb913229a8c9748804063fdec713df738eb4a8e6fce92ce654190; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7
- **From**: V1 spec v1.54 — ac-88
- **Status**: current

### AC-89: Spends a ticket by code generation and creates the entitlement only when the code is redeemed
- **Rule**: Given a minted ticket, when the buyer chooses to generate a claim code, then the ticket is spent, its link dies, exactly one claim code is returned once, no entitlement exists until that code is redeemed, and the existing claim path creates the entitlement. A second open of the link is refused.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-89
- **Status**: current

### AC-90: Redeems a ticket with no creator call and keeps an unspent ticket active after a bad link
- **Rule**: Given a minted ticket, when a buyer opens a bad link and then the real link, then the bad link is refused without spending the ticket, the unspent ticket stays active and retains its token, and the real link redeems with no creator call, no reservation confirmation and no entitlement created before the spend.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-90
- **Status**: current

### AC-91: Maps a direct sale order to a view with its source
- **Rule**: Given a minted ticket for an item in a project, when the creator reads the order or sales list, then the row carries source `direct_sale`, the optional channel label, the same Plan, price, currency, project and entitlement columns as a card sale, and a card sale's row is unchanged. Once spent, the sale shows the entitlement and usage like any other sale.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: The scenario produces a different result, or a state the Rule forbids is accepted.
- **Verify**: unit, integration | oracle: assertion | double allowed: no
- **Points to**: system-design#storage-contract @ sha256:3167a23f542cb913229a8c9748804063fdec713df738eb4a8e6fce92ce654190; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7
- **From**: V1 spec v1.54 — ac-91
- **Status**: current

### AC-92: Mints one direct sale and one link with no creator call; a repeated key returns the same ticket
- **Rule**: Given any ticket link, when it is served, logged, cached or retried, then the ticket token is unguessable and single-use, the response is `no-store`, the token never appears in a log line, and a guessed, spent or expired token is refused without revealing whether a ticket exists.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit, integration | oracle: assertion | double allowed: no
- **Points to**: architecture#cross-cutting-concerns @ sha256:0f9a224fb74442ab6b39305e4f4813b9f2edeaad775ae2cf5feeb61b67ee5498; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-92
- **Status**: current

### AC-93: Refuses another tenant's or project's item and an archived project, and writes nothing
- **Rule**: Given a caller without a creator session or API token, or a caller naming another creator's item or project, when they try to mint a ticket, then the request is refused with no order or ticket, and the refusal reveals no other tenant's data. A mint for an archived project's item is refused; an already-minted ticket still spends after the project is archived.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit, integration | oracle: assertion | double allowed: no
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-93
- **Status**: current

### AC-94: Refuses a mint with no known display metadata, a missing current plan or endpoint, and writes nothing
- **Rule**: Given an authenticated creator minting a ticket, when the item has no known display metadata or lacks its current Plan version or creator endpoint, then the mint is refused, no order or ticket is written, and a retry with the same idempotency key creates nothing; when the creator service is unreachable, the mint and redeem succeed for a valid ticket with zero creator reserve, confirm, availability or probe calls.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: system-design#storage-contract @ sha256:3167a23f542cb913229a8c9748804063fdec713df738eb4a8e6fce92ce654190; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7
- **From**: V1 spec v1.54 — ac-94
- **Status**: current

### AC-95: Refuses the link at exactly 30 days, creates nothing, and allows a fresh mint
- **Rule**: Given a minted ticket, when the buyer opens its link at exactly 30 days after mint or later, then the link is refused as expired without revealing whether a ticket exists and no claim or entitlement is created; before the 30 days the same unspent link is still spendable, and after expiry a fresh mint for the item succeeds.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-95
- **Status**: current

### AC-96: Issues a claim code, returns the same code for a repeated key, and redeems it once
- **Rule**: Given an authenticated creator and a sellable item in their project, when the creator asks for a claim code, then exactly one direct sale order is recorded with the item's project, Plan version, price and currency snapshot, attestor and source `direct_sale`; the issue makes no creator call, and the ticket is marked spent with no link or token in the response; one code is returned and redeems once through the existing claim route to the same capped entitlement, while the second use is refused; a repeated idempotency key returns the same code and creates no second order or spend; an archived item is refused with nothing written; and a claim code is issued with zero creator calls even when the creator service throws.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit, integration | oracle: assertion | double allowed: no
- **Points to**: system-design#storage-contract @ sha256:3167a23f542cb913229a8c9748804063fdec713df738eb4a8e6fce92ce654190; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7
- **From**: V1 spec v1.54 — ac-96
- **Status**: current

### AC-97: Uses the live mode checkout page for every offer and refuses when no path is chosen
- **Rule**: Given a project mode config that names an HTTPS checkout page, when the creator reads or saves it, then every project read returns the per-mode config, the project Settings page shows each mode config and saves one or both payment paths, with a separate Checkout URL field shown when Provider checkout is enabled and no Service URL or editable params inputs, a supplied URL that is not HTTPS or carries credentials is refused with a named reason and writes nothing, and an archived project refuses the write; and when checkout starts for any offer in that project, the buyer is sent to the live config's page with the mode and offer detail; when only Direct sale is enabled on-site checkout is refused, when both paths are enabled both checkout and Direct sale work, enabling Provider checkout without a URL or clearing all paths refuses checkout with `payment_path_missing`, never falling back to the platform purchase page.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit, integration, UI | oracle: assertion | double allowed: no
- **Points to**: design/ux.md#interaction-rules @ sha256:68a9783cccb75e13b7ea97bf3c78e58be135c473d332e05313bb30333dacbd86; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-97
- **Status**: current

### AC-98: Lets two creators create the same item name
- **Rule**: Given two creators in separate tenants, when each creates a sellable item with the same slug, then both items keep that slug and each gets its own distinct 12-character buy link id; within one creator, two items in different projects may share that slug, and a second item with the same slug in the same project is refused with a message that the name is used in this project.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: integration, UI | oracle: assertion | double allowed: no
- **Points to**: design/ux.md#interaction-rules @ sha256:68a9783cccb75e13b7ea97bf3c78e58be135c473d332e05313bb30333dacbd86; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-98
- **Status**: current

### AC-99: Resolves a public item by its link id
- **Rule**: Given a published sellable item, when the public item route is asked for the item's buy link id, then it returns that item's buyer view.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: The scenario produces a different result, or a state the Rule forbids is accepted.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#boundaries--interfaces @ sha256:d7c79d966c32a84fff329d6cfe7ee5d5b061a920fbe50ad74c5254997b605784
- **From**: V1 spec v1.54 — ac-99
- **Status**: current

### AC-100: Never resolves a public item by its slug
- **Rule**: Given a published sellable item, when the public item route is asked for the item's slug instead of its buy link id, then it answers not found and reveals no item.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#boundaries--interfaces @ sha256:d7c79d966c32a84fff329d6cfe7ee5d5b061a920fbe50ad74c5254997b605784
- **From**: V1 spec v1.54 — ac-100
- **Status**: current

### AC-101: Accepts the link id on checkout and coupon quote
- **Rule**: Given a published sellable item, when checkout or a coupon quote names it, then both requests accept `sellable_item_link_id` carrying the item's buy link id; a request that sends the old `sellable_item_slug` field is refused.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit | oracle: assertion | double allowed: n/a
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-101
- **Status**: current

### AC-102: Saves the project marketplace theme, accent and media links with audit
- **Rule**: Given a live project, when the creator saves its marketplace settings through `PUT /v1/projects/:id/marketplace`, then the project stores a `theme` (`slip` default, `exhibit`, `index`, `pillow`, `prompt` or `stamp`), an `accent` from that theme's three options (defaulting to the theme default and resetting on a theme switch), optional `list_layout` (`cards`, `rows` or null; null is the theme default) and `cover_style` (`image`, `art`, `type` or null; null is `image`), and optional HTTPS `mark_url`, `cover_url` and `intro_video_url` links of at most 2000 characters; an accent from another theme, an unknown toggle value, a non-HTTPS URL, an unknown theme or a URL over 2000 characters is refused with no write; the save trims blank links to null and writes one `project_marketplace_saved` audit row; and a live project's public page at `/p/<random-id>` lists its published offers in console order, keeps a paused offer listed as unavailable, treats an unavailable or direct-sale offer as not purchasable, shows the empty state when none are live, and returns one neutral not-available page for a sandbox, archived or missing project.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit, integration | oracle: assertion | double allowed: no
- **Points to**: architecture#cross-cutting-concerns @ sha256:0f9a224fb74442ab6b39305e4f4813b9f2edeaad775ae2cf5feeb61b67ee5498; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-102
- **Status**: current

### AC-103: Renders Slip with its cover, offers, paused row, and no Exhibit media
- **Rule**: Given a live project and its offers, when a buyer opens `/p/<random-id>` or `/buy/<link-id>`, then the buyer server renders HTML and CSS that render and work without JavaScript: each theme (Slip, Exhibit, Index, Pillow, Prompt and Stamp) renders its own composition and accent class, the closed toggles select the project Offer list (`cards` | `rows`) and Cover style (`image` | `art` | `type`) and each offer's Gallery layout (`grid` | `large`), the media display matrix shows only each theme's slots (project mark, cover, Exhibit-only intro video from a direct `.mp4`/`.webm` URL, offer cover, Exhibit-only offer video, and gallery of up to 4 for Slip, Index, Pillow, Prompt and Stamp or 6 for Exhibit in array order; gallery `large` is one column of wider tiles); bundled theme art fills an empty or failed project cover and an empty or failed offer cover by 1-based position cycling 1–4, while a valid creator cover wins; `art` always shows the theme cover art and keeps a saved link, and `type` renders the theme's typographic cover with no image (Exhibit's hero is the type cover with no decorative duplicate); there are no default marks or galleries; other invalid and empty media is omitted with no placeholder, and media that fails to load is hidden or swapped to theme art with no placeholder by the inline JavaScript enhancement; paused offers stay listed as unavailable and show the paused buy state; removed, unknown and non-live project cases show the neutral state pages; titles, names, descriptions and checkout notices are escaped; email is validated on submit only, keeping the value and error accessibility attributes (the server blocks an invalid value when JavaScript is off); and the pages carry focus-visible rings, reduced-motion rules, tap targets, landmarks and `alt=""` media. Inline JavaScript is allowed only as progressive enhancement — hiding media that fails to load, swapping a failed cover to theme art, and clearing the email error while typing — and must not change layout, content or appearance.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit, UI | oracle: assertion | double allowed: n/a
- **Points to**: design/marketplace/design-system.md#states @ sha256:88f0f9581105e594d2b46eee5a2f146f6818e6a701ee33fec6a20e3d8c5cb85d; architecture#cross-cutting-concerns @ sha256:0f9a224fb74442ab6b39305e4f4813b9f2edeaad775ae2cf5feeb61b67ee5498; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-103
- **Status**: current

### AC-104: A gallery over six or a non-https URL is refused
- **Rule**: Given an item update carrying media links, when it has more than six gallery URLs, a URL that is not HTTPS, or a URL over 2000 characters, then the request is refused and no item is written; optional `gallery_layout` is `grid`, `large` or null (default `grid`), and any other value is refused; and given an item, when it is saved or read with cover, video and gallery links and gallery layout, then the store stores them and returns null or empty defaults when absent.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit, integration | oracle: assertion | double allowed: no
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-104
- **Status**: current

### AC-105: Another creator's item cannot be edited
- **Rule**: Given an authenticated creator, when the creator tries to edit another creator's item, then the request answers not found and the item keeps its stored media.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit, integration | oracle: assertion | double allowed: no
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7
- **From**: V1 spec v1.54 — ac-105
- **Status**: current

### AC-106: Moves old offer presentation into offer and project marketplace fields
- **Rule**: Given rows written before migration `0051_marketplace_storefront`, when it runs, then an item's `hero_url` becomes its `cover_url`; an `icon_url` becomes the item's `cover_url` when the hero is empty, otherwise the project's `cover_url` when the project has none; gallery URLs up to five are kept on the item in order; the old presentation columns including `layout` are dropped; each project gets theme `slip`, accent `rust` and a distinct random public id; and the schema refuses an unknown theme, an accent outside the theme's options or a URL over 2000 characters. Migration `0052_marketplace_six_themes` then adds the Pillow, Prompt and Stamp themes and their three accents, the nullable `list_layout` and `cover_style` project columns and the nullable `gallery_layout` item column, keeping existing rows null for the theme defaults and refusing values outside each closed list.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-106
- **Status**: current

### AC-107: Shows the project link, theme cards, accents and media fields
- **Rule**: Given a signed-in creator, when the creator opens Setup → Project → Marketplace, then the page shows the project link `/p/<random-id>` with Copy and Open, six theme radio cards (Slip, Exhibit, Index, Pillow, Prompt and Stamp) with preview, description and shown-slot line, the chosen theme's three accent options, closed Offer list (Cards | Rows; default labelled `Default for <theme>`) and Cover style (Image (Default) | Theme art | Type cover) toggles, project mark, cover and intro video URL fields (intro video marked Exhibit-only and `Not shown in this theme` off Exhibit) with `Use theme mark`, `Use theme art`, `Use a type cover` and `Remove image` buttons, a missing-media checklist that clears lines without blocking saving, Saved or Unsaved changes state, Save and Cancel only when a value changed, HTTPS validation and a save-time link load check that reports `This link did not load. Use a direct HTTPS image link or use theme art.`, and no free colour, font or layout controls; when the creator opens an offer's Edit sheet, then it shows `Page theme: <theme> · Set in Setup → Project → Marketplace`, the cover link with `Use theme art` and `Remove image`, Exhibit-only video link marked when hidden, up to six gallery rows with add and remove controls, the Gallery layout toggle (Grid (Default) | Large), keeps hidden slots and closed options across theme switches, saves all-or-nothing, and Cancel restores the last saved values; and the private buyer-page preview keeps its draft notice and renders the item's current media with its project's theme and accent.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: UI | oracle: assertion | double allowed: n/a
- **Points to**: design/marketplace/design-system.md#states @ sha256:88f0f9581105e594d2b46eee5a2f146f6818e6a701ee33fec6a20e3d8c5cb85d; architecture#cross-cutting-concerns @ sha256:0f9a224fb74442ab6b39305e4f4813b9f2edeaad775ae2cf5feeb61b67ee5498; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#boundaries--interfaces @ sha256:d7c79d966c32a84fff329d6cfe7ee5d5b061a920fbe50ad74c5254997b605784
- **From**: V1 spec v1.54 — ac-107
- **Status**: current

### AC-108: Accepts a service id on an item and refuses a missing one
- **Rule**: Given a sellable item, when the creator creates it or changes its linked `service_id`, then the service must belong to the item's project and resolve to an HTTPS URL without credentials or a fragment; creating an item or offer without `service_id`, clearing it with null, or publishing an item without a linked service is refused with no item change, and a missing or foreign service is refused with no item change. Item reads return `service_id`, the service name and the resolved current `service_url`. Given a paid claim redeemed for an order whose snapshot carries an offer service URL, when the buyer redeems the claim or opens the purchase page with a valid handle, then the purchase page says the order is paid and returns one copyable use link `<service_url>?hb_use=<secret>`, or `<service_url>&hb_use=<secret>` when the service URL already has a query string; a recovered handle for the same order while its entitlement is active returns the same link; editing or removing the service does not change that snapshot; after expiry or revocation the status returns no link, recovery no longer lists the order, and revocation purges both the secret hash and the encrypted copy. A legacy item stored without a `service_id` before this rule keeps its existing buyer page until the creator sets one.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit, integration, UI | oracle: assertion | double allowed: no
- **Points to**: design/marketplace/design-system.md#states @ sha256:88f0f9581105e594d2b46eee5a2f146f6818e6a701ee33fec6a20e3d8c5cb85d; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-108
- **Status**: current

### AC-109: Resolves the entitlement from the access secret alone
- **Rule**: Given a creator's service holds a buyer's use-link secret, when `hold` presents a valid API token and the secret alone, then the entitlement is resolved from the secret hash and quota is held, settled or released atomically; a missing, unknown or ambiguous secret is denied with no quota change. The fake creator's `/use` page reads `hb_use` from the buyer request query on the server, rejects a missing, empty or oversized code without calling the Usage API, keeps the code out of page HTML, later requests and logs, shows remaining quota, settles or releases the hold, denies when quota is exhausted, and refuses an invalid or revoked code with 403 after the secret is purged.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit, integration, UI | oracle: assertion | double allowed: no
- **Points to**: design/marketplace/design-system.md#states @ sha256:88f0f9581105e594d2b46eee5a2f146f6818e6a701ee33fec6a20e3d8c5cb85d; architecture#cross-cutting-concerns @ sha256:0f9a224fb74442ab6b39305e4f4813b9f2edeaad775ae2cf5feeb61b67ee5498; system-design#storage-contract @ sha256:3167a23f542cb913229a8c9748804063fdec713df738eb4a8e6fce92ce654190; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7
- **From**: V1 spec v1.54 — ac-109
- **Status**: current

### AC-110: Refuses every selling write in an archived project and writes nothing
- **Rule**: Given an archived project, when the creator tries to save its offer options, mode config, create, edit or remove a project service, create or edit a Plan, add a version, roll back a Plan, create or edit an item, create an offer or publish an item, then each selling write is refused with `project_archived` and writes nothing; its reads still work; and the console shows Archived on the Projects list, project Setup page, offer list and item detail, disables every selling action with the reason beside it, and keeps the claim-code refusal. The console shows one on-sale line reading Not selling with the derived reason, and plan or live-service problems appear as a paused notice, never as a project status.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit, integration, UI | oracle: assertion | double allowed: no
- **Points to**: design/ux.md#interaction-rules @ sha256:68a9783cccb75e13b7ea97bf3c78e58be135c473d332e05313bb30333dacbd86; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-110
- **Status**: current

### AC-111: Archives and unarchives a project for the API token owner
- **Rule**: Given an archived project, when its creator unarchives it, then the project status returns to `sandbox`, `made_live_at` is cleared, one `project_unarchived` audit row records the change, create, edit and publish work again, and none of its offers sells until the creator goes live again; unarchiving always checks the sandbox project limit (the same limit used by project creation and demotion) and is refused with `sandbox_limit` when full, regardless of the project's earlier status; it needs no active plan or live-service capacity until Go live; unarchiving a project that is not archived is idempotent and appends no audit row; the route has the same authentication, authorisation and 404 rules as archive.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit, integration, UI | oracle: assertion | double allowed: no
- **Points to**: design/design-system.md#components @ sha256:51ff979dcc60e4bff0406375f9bdb869d61f3cd2dc3821eec6be3b74d934d225; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-111
- **Status**: current

### AC-112: Records an external payment code on the sale and returns only the claim code
- **Rule**: Given a direct sale ticket or direct claim code, when the creator supplies an optional `payment_code`, then it is trimmed, persisted on the order and ticket, returned in the ticket mint response and on direct sale order and claim reads, and repeated with the same idempotency key returns the same sale without a second order; an empty, overlong or non-printable payment code is refused with no write; a card order or claim omits `payment_code`; and `payment_code` is separate from `idempotency_key`, so it is never used as the retry key. The console claim-code sheet accepts the payment code, shows the issued code bound to it, and the sale pane shows it on the direct sale.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit, UI | oracle: assertion | double allowed: n/a
- **Points to**: design/design-system.md#components @ sha256:51ff979dcc60e4bff0406375f9bdb869d61f3cd2dc3821eec6be3b74d934d225; system-design#storage-contract @ sha256:3167a23f542cb913229a8c9748804063fdec713df738eb4a8e6fce92ce654190; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7
- **From**: V1 spec v1.54 — ac-112
- **Status**: current

### AC-113: Requires an API token and a valid body to manage integration links
- **Rule**: Given a live, ready item in the creator's selected project, when the creator creates an integration link, then the response returns one id, one callable item-scoped endpoint carrying a random token and its creation time, the database stores only the token's SHA-256 hash, and no list, audit row or log returns the token or link; the public call takes the strict claim-code body without a project or item id, derives the item from the token alone, requires no API token, scopes retries per link, and issues one bound claim code; a repeat returns the same code with no second order or spend; unknown, malformed and revoked tokens answer one generic `404 integration link not found`; the route sends no-store and no-referrer and is limited to 60 requests per minute per IP; revoking a link makes further calls and a second revoke refuse with 404; another creator's, archived or not-ready item is refused with no writes; and the console offer page shows the item's API facts and creates, shows once, lists and revokes links.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit, integration, UI | oracle: assertion | double allowed: no
- **Points to**: design/design-system.md#components @ sha256:51ff979dcc60e4bff0406375f9bdb869d61f3cd2dc3821eec6be3b74d934d225; architecture#cross-cutting-concerns @ sha256:0f9a224fb74442ab6b39305e4f4813b9f2edeaad775ae2cf5feeb61b67ee5498; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-113
- **Status**: current

### AC-114: Lists, creates, updates and removes project services with audit
- **Rule**: Given a live project, when its creator lists, adds, edits or removes a project service, then each service needs a trimmed unique name within the project and a path only on the project's Creator endpoint URL origin; the path starts with `/`, resolves against that origin to the same origin, has no scheme, host, credentials, `#` fragment or whitespace, and may include an optional query string; the platform stores the entered `path` and a shared-normalized `normalized_path` (dot segments collapsed, trailing slashes except root stripped, query kept), resolves `service_url` against the project's current Creator endpoint origin when read or sold (null when no endpoint exists), refuses adding or editing with a clear message to set the Creator endpoint URL first when the project has none, and the API enforces the same path rule server-side; a duplicate normalized path in the project gets 409; creating a live service checks the plan is active and an available live service exists (`service_plan_restricted` or `over_live_slots` with reason and plan fix link), while a sandbox project has no live-capacity check; the service is stored and audited with its creator and project scope, another tenant or project gets 404, and an archived project refuses every service write with `project_archived` and writes nothing; the view returns `path`, `normalized_path`, resolved `service_url` and `linked_offers` (non-archived offers on the service); changing the Creator endpoint URL later changes resolved URLs without rewriting stored rows; removing a service is refused with 409 while any non-archived offer references it, with a message that shows the actual number of offers: `1 offer uses this service. Archive that offer first.` for one offer, and `N offers use this service. Archive those offers first.` with the real count (for example `2 offers use this service. Archive those offers first.`) for more than one; archived offers may keep or lose the link, and unarchiving or publishing an offer requires a linked service.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit, integration | oracle: assertion | double allowed: no
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-114
- **Status**: current

### AC-115: Shows endpoint wording and manages project services on Your service
- **Rule**: Given a project with services, when the creator opens Setup, then the Your service section names the creator service endpoint URL the platform calls, explains how offers use it, manages the service list with each service's path, resolved URL and linked-offer count (for example `3 offers`), and links to the public guide section instead of carrying the long integration guide; the add and edit service form takes a Path with the fixed Creator endpoint origin shown beside it and a preview of the resolved URL, validates the path inline, and refuses add or edit with a clear message when the project has no Creator endpoint URL; a blocked delete shows the linked-offer refusal message; the public guide carries the Creator API base URL, API token auth, endpoint contract and paid-notice integration; the offer wizard and item editor pick a service from the project list and show its resolved URL, and a legacy item with no service can pick one.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: UI | oracle: assertion | double allowed: n/a
- **Points to**: design/ux.md#interaction-rules @ sha256:68a9783cccb75e13b7ea97bf3c78e58be135c473d332e05313bb30333dacbd86; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-115
- **Status**: current

### AC-116: Service plan console shows tier limits and service counts
- **Rule**: Given a creator account on the Free plan, when the creator creates projects, then one sandbox project is allowed and a second creation is refused with `sandbox_limit` and writes nothing; Starter allows 2, Builder 4, Studio 6 plus one per Studio extra block; a new project starts in `sandbox` status; a sandbox project can be set up and tested, its public item view answers unavailable with the `project_sandbox` reason, its checkout and ticket mint are refused, and it is never advertised for sale; the same sandbox limit refuses demotion of a live project to sandbox with `sandbox_limit` (AC-131).
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit, integration, UI | oracle: assertion | double allowed: no
- **Points to**: design/ux.md#interaction-rules @ sha256:68a9783cccb75e13b7ea97bf3c78e58be135c473d332e05313bb30333dacbd86; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-116
- **Status**: current

### AC-117: Starts checkout with the chosen tier and Studio extra blocks
- **Rule**: Given a creator starts the platform Paddle checkout for Studio with two extra blocks, when Paddle sends a correctly signed subscription webhook, then the transaction contains the Studio base price once and the extra-block price twice, and the creator account stores the Paddle subscription id, status, tier `studio`, two extra blocks, period and grace data, gaining a live-service limit of 20 and a sandbox limit of 8, with no project id or per-project paid flag stored; a duplicate or out-of-order webhook changes nothing; a browser return without a verified signed webhook grants no capacity; an unsigned or wrongly signed webhook is refused and writes nothing; a webhook with an unknown or missing base price, base quantity other than 1, or blocks on a non-Studio tier is refused and writes nothing.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit, integration | oracle: assertion | double allowed: no
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-117
- **Status**: current

### AC-118: Refuses promotion when the project has more services than the plan covers
- **Rule**: Given a creator account on Starter (one live service) with a sandbox project holding two services, when the creator promotes the project to live, then promotion is refused with `over_live_slots`, a clear reason and plan fix link, leaves it sandbox and writes nothing; with one service it promotes by checking available live-service capacity and lists its mode as live, and sandbox config values are never copied to the live config; a project with no services promotes using 0 capacity; creating a live service when no live service is available is refused with `over_live_slots`, and when the plan is not active with `service_plan_restricted`; archiving a live project frees its live services and the project then promotes; demoting a live project to sandbox frees its live services and stops its offers selling with `project_sandbox` (AC-131); when two promotions or service creates race for the last available live service, exactly one succeeds and the other is refused; no project carries a per-project paid flag.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit, integration, UI | oracle: assertion | double allowed: no
- **Points to**: design/ux.md#interaction-rules @ sha256:68a9783cccb75e13b7ea97bf3c78e58be135c473d332e05313bb30333dacbd86; system-design#storage-contract @ sha256:3167a23f542cb913229a8c9748804063fdec713df738eb4a8e6fce92ce654190; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7
- **From**: V1 spec v1.54 — ac-118
- **Status**: current

### AC-119: Restricts services after past-due grace and reports them
- **Rule**: Given an active creator account with live services, when a renewal payment fails, then the account is `past_due` for 7 days and live services keep serving; when it is still unpaid after day 7, the account is restricted, capacity falls back to Free (0 live services, 1 sandbox project), live services stop new sales, extra sandbox projects are locked read-only, no new live service is available, existing paid buyers keep access until their entitlement expires, and no project, order, claim, entitlement or usage data is deleted; a later verified signed Paddle payment restores active status, tier capacity and sandbox capacity without an operator override; an unsigned or wrongly signed webhook never changes status.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit, integration | oracle: assertion | double allowed: no
- **Points to**: system-design#storage-contract @ sha256:3167a23f542cb913229a8c9748804063fdec713df738eb4a8e6fce92ce654190; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7
- **From**: V1 spec v1.54 — ac-119
- **Status**: current

### AC-120: Scopes service-plan reads, checkout and plan change to the authenticated creator
- **Rule**: Given a signed-in creator or API token, when it reads its service plan or starts the platform Paddle checkout, then the creator comes from the session or API token and never from a caller-supplied creator id, and another creator's plan or promotion answers 404; the platform stores no card data and writes no Paddle API key, webhook secret or card data to a log; every service-plan read, checkout, signed webhook change, promotion, restriction and restore appends an audit row with actor and time.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit | oracle: assertion | double allowed: n/a
- **Points to**: architecture#cross-cutting-concerns @ sha256:0f9a224fb74442ab6b39305e4f4813b9f2edeaad775ae2cf5feeb61b67ee5498; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-120
- **Status**: current

### AC-121: Keeps launch-grace live services serving and counts them in the notice
- **Rule**: Given projects that exist live at launch, when the service plan launches, then they stay live under a 14-day launch grace period (an owner-tunable platform constant), all live services serve during grace while available live services reflects active capacity, the dashboard shows a launch grace notice and the creator receives an email notice when a notification email is stored; the creator can buy enough live capacity or promote during grace, and after grace each excess live service is restricted newest first with no project paid flag and no data deleted.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit | oracle: assertion | double allowed: n/a
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-121
- **Status**: current

### AC-122: Restricts services after past-due grace and reports them
- **Rule**: Given a creator account with three live services and capacity for three, when a verified signed Paddle webhook lowers the allowed count to one, then the platform shows a dashboard notice and sends an email notice when a notification email is stored, restricts the two newest live services by live order, keeps the oldest live service serving, pauses new sales on offers referencing restricted services, refuses checkout and ticket mint for those offers, and keeps existing buyers' access with no data deleted; when a later verified payment raises capacity to three, the two restricted services are restored in reverse restriction order (most recently restricted first), appends service-level audit rows for restriction and restore, and unsigned or wrongly signed webhooks change nothing.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit, integration | oracle: assertion | double allowed: no
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-122
- **Status**: current

### AC-123: Resolves an item by id without a project inside its own project
- **Rule**: Given a creator with an item in one project and a different project selected, when the dashboard opens the offer link by that item id, then it resolves the item within the creator's tenant, switches the selected project to the item's project and shows the offer from that project; `GET /v1/items/{id}` without `project_id` resolves the item within the creator's tenant and answers 404 for a missing or foreign item; and an old slug link still resolves only inside the selected project.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit, integration, UI | oracle: assertion | double allowed: no
- **Points to**: design/ux.md#interaction-rules @ sha256:68a9783cccb75e13b7ea97bf3c78e58be135c473d332e05313bb30333dacbd86; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#boundaries--interfaces @ sha256:d7c79d966c32a84fff329d6cfe7ee5d5b061a920fbe50ad74c5254997b605784
- **From**: V1 spec v1.54 — ac-123
- **Status**: current

### AC-124: Previews an unredeemed claim by hashed code without redeeming it
- **Rule**: Given an unredeemed claim code, when the buyer opens `/redeem` and enters the code, then `POST /v1/public/claims/preview` hashes the code, reads the item facts from the paid order snapshot rather than live item visibility, and returns the preview without redeeming or writing anything; the page shows the item, seller, price, quota, validity and endpoint host and asks the buyer to confirm before claiming; after confirmation the claim redeems once and the page shows the same receipt and access controls as `/purchase`; an unknown or redeemed code answers one generic `404 not_found`, and a malformed body answers `400` without a lookup; no preview response contains the code, its hash, order, item or creator id, payment reference or secret; the preview route sends no-store and no-referrer and shares the 60-per-minute-per-IP limit; and the buyer host serves `/redeem` without putting the code in the URL.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit, integration, UI | oracle: assertion | double allowed: no
- **Points to**: design/marketplace/design-system.md#states @ sha256:88f0f9581105e594d2b46eee5a2f146f6818e6a701ee33fec6a20e3d8c5cb85d; system-design#storage-contract @ sha256:3167a23f542cb913229a8c9748804063fdec713df738eb4a8e6fce92ce654190; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7
- **From**: V1 spec v1.54 — ac-124
- **Status**: current

### AC-125: Backfills each project from its newest non-null plan checkout URL
- **Rule**: Given existing Plan versions that carry checkout URLs, when migration `0042_project_checkout_url` runs, then each project is backfilled with the URL from its newest non-null Plan version by latest `created_at`, then highest `version`, then `id`; a project with no non-null legacy URL stays null; legacy `plan_version.checkout_url` rows keep their stored values unchanged and the plan-version column is no longer read or written; and the project checkout URL check refuses non-HTTPS and credentialed values.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-125
- **Status**: current

### AC-126: Derives one on-sale reason for every blocking condition
- **Rule**: Given a project in any status, active config `payment_paths` list, plan state, service restriction or offer stage, when the platform derives whether an offer is on sale, then one server-side function used by the console, buyer pages and checkout API checks in order and returns either on sale or exactly one reason code with a plain sentence and fix link: `project_archived`, `project_sandbox`, `payment_path_missing`, `plan_unpaid`, `over_live_slots`, `offer_draft`, `offer_archived`; a restricted live service makes offers that reference it report `over_live_slots` naming live-service capacity with a plan fix link, and an inactive plan reports `plan_unpaid`; a project's on-sale view is within live services when the project is not live or at least one of its live services is unrestricted (zero services counts as within), while each offer row uses its own service; plan and service-limit problems show as paused, never as a project status; and checkout, ticket mint, integration claim-code issue and the public buyer view all use the same derivation.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit, UI | oracle: assertion | double allowed: n/a
- **Points to**: design/design-system.md#components @ sha256:51ff979dcc60e4bff0406375f9bdb869d61f3cd2dc3821eec6be3b74d934d225; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-126
- **Status**: current

### AC-127: Saves sandbox and live configs independently and never copies a payment path between modes
- **Rule**: Given a project, its mode config holds `sandbox` and `live` side by side, each with its own `payment_paths` list (Provider checkout, Direct sale, or both; legacy single `payment_path` values read as a one-item list) plus compatibility `service_url` and mode-specific params; saving one mode never copies or changes the other; Provider checkout requires an HTTPS checkout URL without credentials and checkout URL validation applies only when Provider checkout is enabled, Direct sale needs no URL and is always available alongside Provider checkout; the console edits only payment paths and the Checkout URL, with no Service URL or Params inputs, and the platform sends the active mode and its stored params automatically; an offer has one `stage` (`draft` | `published` | `archived`) promoted with the project and no per-mode copies; and archived projects and offers refuse writes.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit, integration, UI | oracle: assertion | double allowed: no
- **Points to**: design/ux.md#interaction-rules @ sha256:68a9783cccb75e13b7ea97bf3c78e58be135c473d332e05313bb30333dacbd86; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-127
- **Status**: current

### AC-128: Snapshots mode and resolved handoff on the order and keeps it after config change
- **Rule**: Given at least one payment path enabled for the active mode, when the buyer starts checkout, then the handoff carries the mode, offer and plan detail, order id and checkout key to the creator service and the live config checkout URL when Provider checkout is enabled, while Direct sale records its claim code; every request the platform sends to the creator service carries the active mode and its stored params automatically (signed header and body field, not only the URL); the order snapshot stores the mode, resolved handoff URL and result, so a later config change never rewrites an open order; and a paid notice or callback carries the same mode and is refused when it names another mode.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit, integration | oracle: assertion | double allowed: no
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-128
- **Status**: current

### AC-129: Filters the sales list by the project current mode
- **Rule**: Given orders, claims and tickets, when each is created, then it stores the mode at creation; for an active project the server filters the sales list and claim reads by the project's current status, returning only sandbox rows when it is sandbox and only live rows when it is live, while an archived project's reads include all stored modes, and the console further shows only orders whose stored mode matches its view; and a sandbox preview checkout can be recorded before any sandbox sale exists.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: The scenario produces a different result, or a state the Rule forbids is accepted.
- **Verify**: unit, integration | oracle: assertion | double allowed: no
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-129
- **Status**: current

### AC-130: Backfills project stages, live config paths, offer stages and order modes
- **Rule**: Given existing rows before migration `0044_project_stage_and_modes`, when it runs, then each project `state` live becomes stage `published` and archived stays `archived`; `environment` is unchanged; a set `checkout_url` becomes Provider checkout in the live config as a legacy single `payment_path` (read as a one-item `payment_paths` list) and a null one leaves no payment path chosen with Direct sale never auto-picked; each offer gets stage `published` when its `published_at` is set and `draft` otherwise; existing orders, claims and tickets get mode `live`; and stored order source `off_platform` becomes `direct_sale`.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-130
- **Status**: current

### AC-131: Demotes a live project to sandbox, audits it and frees its live services
- **Rule**: Given a live project with services and offers and a creator account, when the creator calls `POST /v1/projects/:id/demote`, then the project status becomes `sandbox`, both mode configs stay untouched, its offers stop selling through the derived on-sale check (`project_sandbox` in public item and item read views, checkout refused with `project_sandbox`), its services stop counting as live services and available live-service capacity rises, and one `project_demoted` audit row records before and after status. Demotion is refused with `sandbox_limit` when no sandbox project slot is free, writes nothing and leaves the project live, using the same sandbox limit as project creation and sandbox unarchive; demoting an archived project answers `project_archived`; demoting an already sandbox project is an idempotent no-op with no audit row; another creator's or unknown project answers 404 and the creator comes from the authenticated credential. Past live orders keep their stored mode and stay stored and valid for buyers and claims redeem; for an active project the sales list filters by the project's current status and shows only orders whose stored mode matches the current console view, so past live sales do not show in Sales while the project is in sandbox or the console view is Sandbox; an archived project's reads include all stored modes.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit, integration | oracle: assertion | double allowed: no
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-131
- **Status**: current

### AC-132: Explains every reason the Project mode Go live switch is blocked
- **Rule**: Given the Setup / Project mode page, then one status badge shows the project's status (Sandbox, Live or Archived), with no separate mode chip or `Project mode` label, separate from the console view; a sandbox project shows a `Go live` switch that promotes directly without a warning dialog and is disabled with the reason beside it and a plan link when the plan is not active or no live service is available; a live project shows a `Switch to sandbox` switch that opens a confirmation dialog with the prominent warning alarm "Warning: live sales stop now" stating that live sales stop now, that the change applies to the project status only and not the console view, and that other projects keep their own statuses, and listing every offer selling now with its name, price, slug or buy link and a count, stating that those offers stop selling immediately, the project's live service slots are freed, and past live sales will not show in Sales while the project is in sandbox. The final `Switch to sandbox` button stays disabled until the acknowledgement checkbox is checked, no demote request is sent before then, and the final button stays disabled while offers load or fail to load; confirming sends the demote request, closes the dialog on success, updates the page to the sandbox status and `Go live`, and leaves the console view unchanged; a `sandbox_limit` refusal keeps the dialog open, shows the reason and a plan fix link, and leaves the project live; an empty selling list shows a clear empty state; an archived project shows no status switch.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: UI | oracle: assertion | double allowed: n/a
- **Points to**: design/design-system.md#components @ sha256:51ff979dcc60e4bff0406375f9bdb869d61f3cd2dc3821eec6be3b74d934d225; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-132
- **Status**: current

### AC-133: Defaults to live when the account has a live project and sandbox otherwise
- **Rule**: Given an account with sandbox projects and live projects and orders of both modes, when the creator uses the console view switch, then the env picker sits directly beside the brand in the console header on every console page with a button showing the current view and a matching swatch, and its menu lists both Sandbox and Live rows with descriptions and marks the current row, the default view is Live when the account has any live project and Sandbox otherwise, and choosing the other row switches the view. Switching view sends no write request and changes no project, config, offer, order or live slot; each project keeps its own status. The Projects list and project sheet show only active projects whose status matches the current view, with archived projects kept folded and dimmed, and explain the scope. Sales shows only orders whose stored mode matches the current view, independently of the project, including hiding past live orders in Sandbox view and stale sandbox orders in Live view. Account-level pages (Account index and its Plan, Notifications and Identity topic pages, Settings, Plans, Connections) stay available and are not filtered by view mode.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit, UI | oracle: assertion | double allowed: n/a
- **Points to**: design/design-system.md#components @ sha256:51ff979dcc60e4bff0406375f9bdb869d61f3cd2dc3821eec6be3b74d934d225; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-133
- **Status**: current

### AC-134: Picks the selected project in view, then the first active project, then an archived one
- **Rule**: Given a selected project and the console view switch, then the selected project is always an active project whose status matches the current view: switching view selects a project in the new view when the previous selection is not there (an active project first, then an archived one), and shows an empty state with a one-click return when the new view has no projects; project-scoped tabs (Sales, Offers, Plans, offer setup and Setup pages) never show a project of the other mode while the console view is the current mode. Project-scoped pages require a project in the current view; account-level pages do not. Switching away from an item-id offer route leaves that route for the new view's project; an item-id offer link to a project in the other mode switches the view to that project's mode and selects it. The view choice persists in local storage.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: UI | oracle: assertion | double allowed: n/a
- **Points to**: design/ux.md#interaction-rules @ sha256:68a9783cccb75e13b7ea97bf3c78e58be135c473d332e05313bb30333dacbd86; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-134
- **Status**: current

### AC-135: Collapses project environment and stage into one status
- **Rule**: Given existing project rows before migration `0048_project_status`, when it runs, then each project gets one `status`: an archived stage becomes `archived`, a live environment with a published stage becomes `live`, and every other combination becomes `sandbox`; `made_live_at` is preserved, including on archived rows; the `environment` and `stage` columns are dropped; the new column defaults to `sandbox`; the live-order index is rebuilt on `(creator_id, made_live_at, id) WHERE status = 'live'`; and a new project starts in `sandbox`.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: The scenario produces a different result, or a state the Rule forbids is accepted.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-135
- **Status**: current

### AC-136: Renames a plan across its versions, trims the name and writes an audit row
- **Rule**: Given a plan with versions, when the creator renames it through `PATCH /v1/plans/:name`, then the trimmed new name applies to every version and the current pointer, offers keep the same version ids and rollback keeps working, one `plan_renamed` audit row is written, and an empty, over-200-character or colliding name is refused with a named reason and no write; when the creator deletes a plan through `DELETE /v1/plans/:name`, then an unreferenced plan's versions and current pointer are removed with one `plan_deleted` audit row, a plan named by an offer is refused `409` listing the offer slugs, a plan referenced by orders, entitlements or other stored rows is refused `409` in plain words, nothing is deleted, and an archived project refuses both writes with `project_archived`.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit, integration, UI | oracle: assertion | double allowed: no
- **Points to**: design/design-system.md#components @ sha256:51ff979dcc60e4bff0406375f9bdb869d61f3cd2dc3821eec6be3b74d934d225; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — ac-136
- **Status**: current

### AC-137: Tests the stored endpoint with its secret, mode context and checkout URLs
- **Rule**: Given a stored creator endpoint, when the creator runs the endpoint test, then the platform writes nothing and returns `200 {checks}` with one plain check per platform call: availability is sent as `POST <endpoint>/v1/availability` with `product_ref: "probe"`, the stored service secret as `Authorization: Bearer` and the active mode context within the 5-second deadline, and each checkout URL where Provider checkout is enabled gets a GET built by the same helper as the buyer handoff with the same query parameter names and shape (`order_id`, `creator_id`, `checkout_key`, `amount_minor`, `currency`, `custom_data[order_id]`, `custom_data[checkout_nonce]`, `custom_data[creator_id]`, `mode`, `offer_id`, `offer_slug`, `offer_name`, `plan_version_id`, `quota`, `quota_unit`, `validity_seconds`, `params` as the JSON of that mode's stored params, and `platform_base_url` when set) and fixed fake probe values, the real creator id and that mode's stored params, within the deadline. Availability passes only for a 2xx JSON body `{available: true}`; `{available: false, reason}` reports unavailable with the seller's reason; no answer reports not answering with a known cause; 401 or 403 reports service secret rejected; other non-2xx reports wrong status with the code; a 2xx invalid body reports invalid response. Checkout passes for 200-399 because the page accepted the handoff and opened checkout for a test order; a 4xx about missing order details or missing, invalid or unknown parameters fails with a diagnosis that the page did not receive or does not read the handoff parameters and to check how it reads query parameters; a 4xx clearly rejecting only the fake test order passes with a message that the page read the handoff and rejected only the fake test order; 401/403 fails as a login wall; a 404 not about the test order fails as no checkout page; 5xx fails as a server error; no answer reports not answering. Every failed check carries a plain diagnosis saying what the answer means and what to do. A readable service message is read from at most 16 KiB, cleaned of HTML, query values, Authorization headers and secret-looking values, and returned as optional `serviceMessage`. The console Setup → Your service Test area shows each check as passed or failed with its diagnosis and service words, labels every passed checkout check `Passed`, and never shows a hard-coded `Answered · 200`. A missing or foreign endpoint answers `404`.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: A case the Rule says is refused, denied, missing, or invalid succeeds or changes state, or a stated outcome does not hold.
- **Verify**: unit, UI | oracle: assertion | double allowed: n/a
- **Points to**: design/ux.md#interaction-rules @ sha256:68a9783cccb75e13b7ea97bf3c78e58be135c473d332e05313bb30333dacbd86; system-design#storage-contract @ sha256:3167a23f542cb913229a8c9748804063fdec713df738eb4a8e6fce92ce654190; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7
- **From**: V1 spec v1.54 — ac-137
- **Status**: current

### AC-138: Updates the slug and accepts an omitted display name
- **Rule**: Given an offer editor, when the creator edits the offer, then Name edits the item slug (lowercase letters, digits and hyphens, unique per project), Display name is optional and a blank or omitted value shows the slug to buyers and in console reads, the Plan picker shows one option per plan using the offer's own version for its current plan and the plan's current version for others, and every quiet-help `?` mark sits on the same line as its field label with a 44 px tap area inside the label row.
- **Pass**: The scenario in Rule occurs and every stated outcome holds.
- **Reject**: The scenario produces a different result, or a state the Rule forbids is accepted.
- **Verify**: unit, UI | oracle: assertion | double allowed: n/a
- **Points to**: design/design-system.md#components @ sha256:51ff979dcc60e4bff0406375f9bdb869d61f3cd2dc3821eec6be3b74d934d225; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#boundaries--interfaces @ sha256:d7c79d966c32a84fff329d6cfe7ee5d5b061a920fbe50ad74c5254997b605784
- **From**: V1 spec v1.54 — ac-138
- **Status**: current

### NFR-1: No secret in logs
- **Rule**: No secret in logs. Access secrets and API tokens stored hashed or encrypted. A use link's access secret is carried in the `hb_use` query parameter so the creator's server can receive it; the platform never logs it or puts it in an outbound server URL, and the creator service must not log, echo, or redirect it. 10× worse = unshippable.
- **Pass**: The stated behavior and limits hold in the tested scope.
- **Reject**: A stated requirement, limit, refusal, or retention rule fails.
- **Verify**: unit, integration | oracle: assertion | double allowed: no
- **Points to**: architecture#cross-cutting-concerns @ sha256:0f9a224fb74442ab6b39305e4f4813b9f2edeaad775ae2cf5feeb61b67ee5498
- **From**: V1 spec v1.54 — NFR Security
- **Status**: current

### NFR-2: One claim creates at most one entitlement
- **Rule**: One claim creates at most one entitlement, under concurrency. 10× worse = support fixes oversell by hand.
- **Pass**: The stated behavior and limits hold in the tested scope.
- **Reject**: A stated requirement, limit, refusal, or retention rule fails.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: system-design#storage-contract @ sha256:3167a23f542cb913229a8c9748804063fdec713df738eb4a8e6fce92ce654190
- **From**: V1 spec v1.54 — NFR Consistency
- **Status**: current

### NFR-3: Creator and project isolation
- **Rule**: Every creator-scoped read and write carries the trusted creator id and the selected project id; a cross-project reference is refused. 10× worse = one service's orders or buyers reach another service's page.
- **Pass**: The stated behavior and limits hold in the tested scope.
- **Reject**: A stated requirement, limit, refusal, or retention rule fails.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: system-design#boundaries--interfaces @ sha256:d7c79d966c32a84fff329d6cfe7ee5d5b061a920fbe50ad74c5254997b605784; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — NFR Isolation
- **Status**: current

### NFR-4: Hold and settle p99 under 300 ms
- **Rule**: `hold` and `settle` p99 under 300 ms. An endpoint save answers within 6 s: one reachability read at the creator client's 5 s deadline, never a retry loop.
- **Pass**: The measured value is within the stated limit.
- **Reject**: A measured value outside the stated limit fails.
- **Verify**: E2E | oracle: metric | double allowed: n/a
- **Points to**: system-design#scale-assumptions @ sha256:c2c4f1f75cfa3f25c577537d2980e4bcd7112bc13ff14773241c438a1842dac2
- **From**: V1 spec v1.54 — NFR Latency
- **Status**: current

### NFR-5: Availability 99.9% per month
- **Rule**: 99.9% per month.
- **Pass**: The measured value is within the stated limit.
- **Reject**: A measured value outside the stated limit fails.
- **Verify**: E2E | oracle: metric | double allowed: n/a
- **Points to**: system-design#scale-assumptions @ sha256:c2c4f1f75cfa3f25c577537d2980e4bcd7112bc13ff14773241c438a1842dac2
- **From**: V1 spec v1.54 — NFR Availability
- **Status**: current

### NFR-6: Webhook handling
- **Rule**: The platform accepts no creator-sale payment webhook; each creator-sale payment webhook goes to the creator, whose service verifies it and converts it into a paid notice. Inbound paid notices tolerate duplicate delivery. The platform accepts its own Paddle service-plan webhook after signature verification; duplicate and out-of-order deliveries are idempotent, and an invalid signature changes nothing. No outbound webhook to a creator-chosen endpoint exists in V1 (N8). The operator alert webhook is retried from stored alert rows with capped backoff; it is not a general event stream.
- **Pass**: The stated behavior and limits hold in the tested scope.
- **Reject**: A stated requirement, limit, refusal, or retention rule fails.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: system-design#boundaries--interfaces @ sha256:d7c79d966c32a84fff329d6cfe7ee5d5b061a920fbe50ad74c5254997b605784; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — NFR Webhooks
- **Status**: current

### NFR-7: Secret storage and handling
- **Rule**: For creator sales the platform saves no payment-service credential: no notification secret, no API key, no read key. For its own service plan the platform Paddle account's API key and webhook secret stay in the platform secret store and never appear in logs, API responses, the dashboard or error messages; the platform stores only subscription id, status, tier, Studio extra blocks, period and grace data. Other secrets are encrypted with a per-creator data key wrapped by KMS; the ciphertext, wrapped key, key version and tenant-bound AAD are stored; rotation is supported; no plaintext secret appears in logs, API responses, the dashboard or error messages. 10× worse = a stored credential the creator did not give.
- **Pass**: The stated behavior and limits hold in the tested scope.
- **Reject**: A stated requirement, limit, refusal, or retention rule fails.
- **Verify**: unit, integration, UI | oracle: assertion | double allowed: no
- **Points to**: architecture#cross-cutting-concerns @ sha256:0f9a224fb74442ab6b39305e4f4813b9f2edeaad775ae2cf5feeb61b67ee5498; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7
- **From**: V1 spec v1.54 — NFR Secrets
- **Status**: current

### NFR-8: Service-plan capacity limits
- **Rule**: A creator's live services never exceed the account's allowed live-service count, and its sandbox projects never exceed the tier and block sandbox limit, under concurrent service creation, project creation, Go live, Switch to sandbox and unarchive. 10× worse = one paid capacity runs extra live services or free sandbox use is unbounded.
- **Pass**: The stated behavior and limits hold in the tested scope.
- **Reject**: A stated requirement, limit, refusal, or retention rule fails.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: system-design#components--ownership @ sha256:037305151066febc6ae60e581b73f1d45f6fc1a967d98aaf6cbe6a8599619bbd; system-design#storage-contract @ sha256:3167a23f542cb913229a8c9748804063fdec713df738eb4a8e6fce92ce654190
- **From**: V1 spec v1.54 — NFR Service-plan capacity
- **Status**: current

### NFR-9: Service-plan payment proof
- **Rule**: A verified signed Paddle webhook is the only proof that grants, changes, renews or restores capacity; activation, plan changes and renewal are idempotent. 10× worse = an unpaid service goes live or a paying creator loses capacity.
- **Pass**: The stated behavior and limits hold in the tested scope.
- **Reject**: A stated requirement, limit, refusal, or retention rule fails.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: system-design#boundaries--interfaces @ sha256:d7c79d966c32a84fff329d6cfe7ee5d5b061a920fbe50ad74c5254997b605784; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — NFR Service-plan payment
- **Status**: current

### NFR-10: Service-plan outage behavior
- **Rule**: A Paddle outage leaves existing live services serving and existing buyers with access; new checkouts, plan changes and Go live wait, and a failed renewal has a 7-day grace period before restriction. A creator can still switch a project to sandbox during an outage. 10× worse = a billing outage cuts live services at once.
- **Pass**: The stated behavior and limits hold in the tested scope.
- **Reject**: A stated requirement, limit, refusal, or retention rule fails.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — NFR Service-plan outage
- **Status**: current

### NFR-11: Service-plan restriction and recovery
- **Rule**: After 7 days unpaid, new sales stop on restricted services, but existing buyers keep access and no data is deleted; verified payment restores the account without an operator override. 10× worse = buyers lose paid access or data because a creator's card failed.
- **Pass**: The stated behavior and limits hold in the tested scope.
- **Reject**: A stated requirement, limit, refusal, or retention rule fails.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — NFR Service-plan restriction and recovery
- **Status**: current

### NFR-12: Coupon maximum uses
- **Rule**: A maximum-use coupon never exceeds its limit under concurrent checkout. One coupon applies per order. 10× worse = sellers honour discounts they did not intend.
- **Pass**: The stated behavior and limits hold in the tested scope.
- **Reject**: A stated requirement, limit, refusal, or retention rule fails.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#storage-contract @ sha256:3167a23f542cb913229a8c9748804063fdec713df738eb4a8e6fce92ce654190
- **From**: V1 spec v1.54 — NFR Coupons
- **Status**: current

### NFR-13: Ticket single spend and secret
- **Rule**: A ticket is spent at most once under concurrency; direct redeem and code generation race to exactly one winner. A ticket link is an unguessable bearer secret, single-use, stored hashed or derived from a persisted nonce, `no-store`, never logged, and dead after one spend. The mint response is the only place the link appears; no read returns it. 10× worse = a second buyer gets in or one sale is counted twice.
- **Pass**: The stated behavior and limits hold in the tested scope.
- **Reject**: A stated requirement, limit, refusal, or retention rule fails.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; system-design#storage-contract @ sha256:3167a23f542cb913229a8c9748804063fdec713df738eb4a8e6fce92ce654190
- **From**: V1 spec v1.54 — NFR Tickets
- **Status**: current

### NFR-14: Direct sale ticket creator calls
- **Rule**: Ticket mint, redeem, claim-code and integration-link calls make no creator call and create no reservation; the offer page `POST /v1/availability` check is the only creator check on the ticket path, and mint and redeem succeed for a valid active item and ticket regardless of creator reachability. 10× worse = a Direct sale ticket fails because the creator's service is unreachable.
- **Pass**: The stated behavior and limits hold in the tested scope.
- **Reject**: A stated requirement, limit, refusal, or retention rule fails.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: system-design#boundaries--interfaces @ sha256:d7c79d966c32a84fff329d6cfe7ee5d5b061a920fbe50ad74c5254997b605784; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7
- **From**: V1 spec v1.54 — NFR Direct sale tickets
- **Status**: current

### NFR-15: Payment proof gate and latency
- **Rule**: A creator-authenticated paid notice with the order's key is checked before business state changes; no payment-service call marks a creator-sale payment paid in V1; a notice at or after `payment_due_at` is refused with `the payment window has closed`. p95 from receipt to stored event is under 2 s at a 100 events/s burst. 10× worse = paid buyers wait without a claim.
- **Pass**: The measured value is within the stated limit.
- **Reject**: A measured value outside the stated limit fails.
- **Verify**: integration, E2E | oracle: metric | double allowed: no
- **Points to**: system-design#boundaries--interfaces @ sha256:d7c79d966c32a84fff329d6cfe7ee5d5b061a920fbe50ad74c5254997b605784; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf; system-design#scale-assumptions @ sha256:c2c4f1f75cfa3f25c577537d2980e4bcd7112bc13ff14773241c438a1842dac2
- **From**: V1 spec v1.54 — NFR Payment proof
- **Status**: current

### NFR-16: Paid notice path and outage
- **Rule**: The creator's service is on the path between payment and claim. When it is down, orders wait, the dashboard lists them and offers resend, and no claim is issued. 10× worse = a paid buyer waits without a path to their claim.
- **Pass**: The stated behavior and limits hold in the tested scope.
- **Reject**: A stated requirement, limit, refusal, or retention rule fails.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7
- **From**: V1 spec v1.54 — NFR Paid notice
- **Status**: current

### NFR-17: Audit log
- **Rule**: Every state change has an immutable log row. 10× worse = disputes become unwinnable.
- **Pass**: The stated behavior and limits hold in the tested scope.
- **Reject**: A stated requirement, limit, refusal, or retention rule fails.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7; architecture#cross-cutting-concerns @ sha256:0f9a224fb74442ab6b39305e4f4813b9f2edeaad775ae2cf5feeb61b67ee5498
- **From**: V1 spec v1.54 — NFR Audit
- **Status**: current

### NFR-18: Retention
- **Rule**: Orders, claims and entitlements kept 7 years. Secrets purged on revocation.
- **Pass**: The stated behavior and limits hold in the tested scope.
- **Reject**: A stated requirement, limit, refusal, or retention rule fails.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: architecture#cross-cutting-concerns @ sha256:0f9a224fb74442ab6b39305e4f4813b9f2edeaad775ae2cf5feeb61b67ee5498; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7
- **From**: V1 spec v1.54 — NFR Retention
- **Status**: current

### NFR-19: Cost per 1k claim codes
- **Rule**: Platform cost per 1k claim codes under $1.
- **Pass**: The measured value is within the stated limit.
- **Reject**: A measured value outside the stated limit fails.
- **Verify**: E2E | oracle: metric | double allowed: n/a
- **Points to**: system-design#scale-assumptions @ sha256:c2c4f1f75cfa3f25c577537d2980e4bcd7112bc13ff14773241c438a1842dac2; architecture#load-bearing-structure @ sha256:641ec8dc7b13b16d99b04eeb2378ad3a725071ac0a0d13c2cd13a1f7903290f7
- **From**: V1 spec v1.54 — NFR Cost
- **Status**: current

### NFR-20: TLS terminates at the edge
- **Rule**: TLS terminates at the edge, never at the origin. Public traffic reaches the Creator API and the Usage API only through a TLS-terminating proxy over a tunnel; the origin listens on a private address. The API learns the client protocol and address only from a proxy it was told to trust, so an untrusted client cannot choose the purchase cookie's `Secure` flag or the client address behind a rate limit.
- **Pass**: The stated behavior and limits hold in the tested scope.
- **Reject**: A stated requirement, limit, refusal, or retention rule fails.
- **Verify**: unit | oracle: assertion | double allowed: n/a
- **Points to**: architecture#cross-cutting-concerns @ sha256:0f9a224fb74442ab6b39305e4f4813b9f2edeaad775ae2cf5feeb61b67ee5498
- **From**: V1 spec v1.54 — NFR `nfr-edge-tls`
- **Status**: current

### NFR-21: Production states its proxy contract
- **Rule**: Production states its proxy contract. `NODE_ENV=production` with `TRUST_PROXY` unset refuses to start and names the variable; `TRUST_PROXY=none` is the explicit no-proxy answer; `TRUST_PROXY=true` is refused in every environment because it would let a client set `request.ip` (claim redemption, purchase recovery, the per-address rate limit) and `request.protocol`.
- **Pass**: The stated behavior and limits hold in the tested scope.
- **Reject**: A stated requirement, limit, refusal, or retention rule fails.
- **Verify**: unit | oracle: assertion | double allowed: n/a
- **Points to**: architecture#cross-cutting-concerns @ sha256:0f9a224fb74442ab6b39305e4f4813b9f2edeaad775ae2cf5feeb61b67ee5498
- **From**: V1 spec v1.54 — NFR `nfr-proxy-contract`
- **Status**: current

### NFR-22: Untrusted forwarded header is visible, not obeyed
- **Rule**: An untrusted forwarded header is visible, not obeyed. With no trusted proxy, a request that carries `X-Forwarded-For` logs once per process, increments `hummingbird_forwarded_for_ignored_total`, and changes no decision: the socket address is the client address.
- **Pass**: The stated behavior and limits hold in the tested scope.
- **Reject**: A stated requirement, limit, refusal, or retention rule fails.
- **Verify**: unit | oracle: assertion | double allowed: n/a
- **Points to**: architecture#cross-cutting-concerns @ sha256:0f9a224fb74442ab6b39305e4f4813b9f2edeaad775ae2cf5feeb61b67ee5498; system-design#boundaries--interfaces @ sha256:d7c79d966c32a84fff329d6cfe7ee5d5b061a920fbe50ad74c5254997b605784
- **From**: V1 spec v1.54 — NFR `nfr-forwarded-header`
- **Status**: current

### NFR-23: One run is one traceable story
- **Rule**: One run is one traceable story. Every step of the money path logs exactly one structured line when it happens, and every one of those lines carries the same run id: `checkout.started`, `checkout.handed_off`, `claim.issued`, `claim.redeemed`, `entitlement.created`, `usage.authorized`, `usage.settled`, `usage.released` (legacy reservation steps remain catalogued). A step that refuses because of the caller's own state — a second redemption of the same claim, a claim that does not exist, a rate limit — logs that step with outcome `refused` and one `cause`, and does not log `run.failed`: a healthy run contains no `run.failed` line, and that line is reserved for a step that makes the run impossible, such as a dependency refusal or an unexpected error. It carries a cause and nothing else. The run id crosses services: the Creator API sends it to the creator service on its outbound request, so the creator's own log line for that request carries it too, and the audit row a step writes records it. A log line carries the ids that locate the thing (order, item, connection, claim, entitlement) and never a secret, a claim code, an access secret, an API token, a service secret or a buyer email; the answer to "what happened to this purchase" is one filter on the run id, not an archaeology of free text.
- **Pass**: The stated behavior and limits hold in the tested scope.
- **Reject**: A stated requirement, limit, refusal, or retention rule fails.
- **Verify**: unit, integration | oracle: assertion | double allowed: no
- **Points to**: architecture#cross-cutting-concerns @ sha256:0f9a224fb74442ab6b39305e4f4813b9f2edeaad775ae2cf5feeb61b67ee5498; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7
- **From**: V1 spec v1.54 — NFR `nfr-run-log`
- **Status**: current

### NFR-24: Stateful responses are not cacheable
- **Rule**: Stateful responses are not cacheable. Every `/v1` and `/auth` response carries `Cache-Control: no-store`: purchase status and claim redemption, purchase recovery, the auth routes, the cookie-bearing purchase responses, and creator-scoped reads. The dashboard's and buyer host's content-hashed assets are immutable and cached, are served by the static dashboard host and the buyer server, and never pass through the API.
- **Pass**: The stated behavior and limits hold in the tested scope.
- **Reject**: A stated requirement, limit, refusal, or retention rule fails.
- **Verify**: unit | oracle: assertion | double allowed: n/a
- **Points to**: architecture#cross-cutting-concerns @ sha256:0f9a224fb74442ab6b39305e4f4813b9f2edeaad775ae2cf5feeb61b67ee5498; system-design#boundaries--interfaces @ sha256:d7c79d966c32a84fff329d6cfe7ee5d5b061a920fbe50ad74c5254997b605784
- **From**: V1 spec v1.54 — NFR `nfr-cache-policy`
- **Status**: current

### NFR-25: Readiness proves the database before traffic moves
- **Rule**: Readiness proves the database before traffic moves. `/readyz` queries PostgreSQL on every call and answers 503 when the query fails; traffic moves only after both APIs answer 200. `/healthz` proves only that the process answers, never that it can serve.
- **Pass**: The stated behavior and limits hold in the tested scope.
- **Reject**: A stated requirement, limit, refusal, or retention rule fails.
- **Verify**: unit | oracle: assertion | double allowed: n/a
- **Points to**: architecture#cross-cutting-concerns @ sha256:0f9a224fb74442ab6b39305e4f4813b9f2edeaad775ae2cf5feeb61b67ee5498; system-design#failure-modes @ sha256:12f8e7b2eaa8eee9b281080560d73138347485ffe9f7837509011768d5a294bf
- **From**: V1 spec v1.54 — NFR `nfr-readyz`
- **Status**: current

### NFR-26: /metrics is never public
- **Rule**: `/metrics` is never public. The edge returns 404 for it, and the API refuses any metrics scrape that carries a forwarded client address, so a misrouted edge rule still does not expose it. Scrapes come from the private network.
- **Pass**: The stated behavior and limits hold in the tested scope.
- **Reject**: A stated requirement, limit, refusal, or retention rule fails.
- **Verify**: unit | oracle: assertion | double allowed: n/a
- **Points to**: architecture#cross-cutting-concerns @ sha256:0f9a224fb74442ab6b39305e4f4813b9f2edeaad775ae2cf5feeb61b67ee5498
- **From**: V1 spec v1.54 — NFR `nfr-metrics-private`
- **Status**: current

### NFR-27: One contract, one adapter per platform
- **Rule**: One contract, one adapter per platform. Within a target, local and cloud run the same descriptor and the same command, and the environment file is the only difference; across targets, the images, role commands, health probes and the environment inventory are identical. Nothing environment-specific lives in a script, and a path that exists only to make a laptop work is not a deploy path. A platform-specific shape is an adapter, never a branch inside a role. 10× worse = a bug that reproduces on one target and not another, or a role that behaves differently after a move.
- **Pass**: The stated behavior and limits hold in the tested scope.
- **Reject**: A stated requirement, limit, refusal, or retention rule fails.
- **Verify**: unit | oracle: assertion | double allowed: n/a
- **Points to**: architecture#load-bearing-structure @ sha256:641ec8dc7b13b16d99b04eeb2378ad3a725071ac0a0d13c2cd13a1f7903290f7; architecture#cross-cutting-concerns @ sha256:0f9a224fb74442ab6b39305e4f4813b9f2edeaad775ae2cf5feeb61b67ee5498
- **From**: V1 spec v1.54 — NFR `nfr-deploy-parity`
- **Status**: current

### NFR-28: A log line outlives the process that wrote it
- **Rule**: A log line outlives the process that wrote it. Operational logs rotate on disk and are kept for 14 days; money-path run events are kept 400 days in `run_event`, alongside the 7-year financial records in `audit_log` and the orders they describe; a scheduled job deletes only what is past its stated period, and a purge never touches a row a financial record references. 10× worse = an incident that cannot be reconstructed after a restart.
- **Pass**: The stated behavior and limits hold in the tested scope.
- **Reject**: A stated requirement, limit, refusal, or retention rule fails.
- **Verify**: integration | oracle: assertion | double allowed: no
- **Points to**: architecture#cross-cutting-concerns @ sha256:0f9a224fb74442ab6b39305e4f4813b9f2edeaad775ae2cf5feeb61b67ee5498; system-design#data-model @ sha256:96fd586b0368be0c59237c328b7b6fe77656053c08e8548dbb279debb3b229f7
- **From**: V1 spec v1.54 — NFR `nfr-log-retention`
- **Status**: current

## KPIs & failure signal

- **Good:** claim success rate above 99%.
- **Good:** zero overspend incidents per month.
- **Good:** `hold` p99 under 300 ms.
- **Good:** at least 30% of claimed entitlements show usage within 14 days.
- **Good:** at least 90% of creator endpoint changes need no operator, measured as audit rows whose actor is the creator.
- **Good:** zero coupon-oversubscription incidents per month.
- **Good:** every paid order records a positive actual paid amount and a three-letter currency reported by the creator service (or attested by the creator for a direct sale), whether or not they match the order snapshot.
- **Good:** zero ticket double-spend incidents per month.
- **Good:** zero live services running beyond the account's allowed live-service count, zero sandbox projects beyond the account limit, and zero sales where checkout or a buyer page disagrees with the derived on-sale state.
- **Off-switch:** fewer than 30% of creators sell a second sellable item within 60 days. Likely cause: creators still meter by hand.
- **Failure signal:** a saved endpoint that fails the next buyer's offer load. It means the reachability probe is not the same promise as serving `POST /v1/availability` (a 401 or 403 is refused on save, but other answers are only reachability), and self-service sold a capability it cannot check. The endpoint Test action reports the availability answer with a plain diagnosis and each enabled checkout URL, sending the buyer handoff parameters with fixed probe values so a page that did not receive or read them fails with a diagnosis while a page that rejects only the fake test order passes, so the creator can see the problem before an offer load.
- **Failure signal:** a paid order with no recorded actual paid amount or currency, no recorded notice actor, a claim issued from a browser redirect or a buyer message, or a paid notice refused or left pending because the charged amount or currency differs from the snapshot. It means the payment-proof record or the paid-notice gate is not working.
- **Failure signal:** one project's row appears in another project's view, or an item names another project's endpoint. It means the project boundary is a label, not a constraint.
- **Failure signal:** a ticket spent twice, a direct redeem and a code both succeeding for one ticket, or a direct sale with no creator attestor. It means the single-spend rule is not atomic.
- **Failure signal:** a live service serves beyond the allowed live-service count, a sandbox project sells to a buyer, a subscription or paid flag binds to a project, an unsigned Paddle webhook changes a plan, or checkout falls back to the platform purchase page when no payment path is enabled. It means the capacity boundary, payment proof or on-sale check is not enforced.

## Assumptions & dependencies

- `assume-a1` Creators can run server-side code and store a secret. If false: V1 drops that creator. No browser SDK.
- `assume-a2` A platform operator can provision a creator tenant keyed by a verified email through a controlled, audited process. If no creator is keyed by the user's provider-verified email, creator dashboard access is denied. Self-service tenant creation and email-key changes are deferred; a creator's own endpoint, display name and notification settings are not tenant management, because the tenant and its verified-email key are still the operator's to create and change.
- `assume-a10` An answer from the candidate proves the host is reachable over the same TLS, with the same token, at the address a buyer's offer load will use, except a 401 or 403, which refuses the save as `service secret rejected`. It does not prove the endpoint serves valid availability: a candidate that answers the probe with another status and then misbehaves passes the save, and the next offer load shows availability `unknown` with the buy form and `Try again` (AC-42). The reachability probe is a smoke test, and the failure signal in §5 is what catches the rest; the endpoint Test action reports the availability answer with its diagnosis and cause, status failures and enabled checkout URLs to the creator.
- `assume-a11` One project is one AI service, and its endpoints, Plans and items are not shared with another project in V1. If false: a creator needs one endpoint across services, and the endpoint row moves back to creator scope, which re-opens the cross-service link this version refuses.
- `assume-a12` A creator checkout page can start payment through the creator's own payment service and report it by calling the paid notice with the order id and checkout key. If false: the creator can still use `direct_sale` and record the sale themselves.
- `assume-a13` The creator checkout page charges the final discounted price recorded on the order. If the creator's payment service applies a different amount or currency, the paid notice is still accepted and its reported amount and currency are recorded as the order's actual paid amount and currency; the snapshot stays unchanged and fulfillment continues.
- `assume-a14` The creator checkout page receives the order id, product reference and final price from the handoff and charges the buyer that amount. A later paid notice with a different charged amount or currency is recorded as the order's actual paid amount and currency; it does not alone refuse the claim.
- `assume-a15` The creator's service calls the paid notice when its payment service confirms the payment. If it does not before the 30-minute window closes, the order expires, the dashboard lists it as expired, and a late notice is refused with `the payment window has closed`. No claim is issued without the notice.
- `assume-a16` The creator truthfully attests that a direct sale payment happened. The platform cannot verify it. If false, the creator bears the loss; the platform records the attestation and issues the ticket, but never claims a payment service processed the payment.
- `assume-a17` The creator can deliver the ticket link to the buyer over the channel they used. If false, the creator must refund the direct sale or mint nothing; the platform has no delivery path for a direct sale ticket.
- `assume-a18` The creator's service does not hold a unit for a Direct sale ticket: ticket mint and spend make no creator call and no reservation. The creator honors the tickets they mint; the platform issues and spends them whether the creator's service is reachable or not. If false, the creator bears ticket fulfillment outside the platform.
- `assume-a19` The platform has its own Paddle account with configured price IDs for the Starter, Builder and Studio tiers and one Studio extra block (USD 5, 10, 20 and 5 per month respectively) and can patch a subscription's items and billing period. If false: the service plan cannot be sold or changed, no live capacity can be bought, and Go live stays refused.
- `assume-a20` Paddle signs each service-plan webhook with the platform webhook secret and sends subscription lifecycle events carrying the subscription id, status, item price IDs and quantities, billing period start and end, and occurred time. If false: no capacity is granted, changed, renewed, restricted or restored from an unverified event; Go live and renewal wait for a verified event.
- `assume-a21` One creator account has at most one platform Paddle subscription holding its tier and Studio extra blocks. If false: the account's capacity is derived from the subscription's mapped tier and block quantity, and the same account-bound rules apply.

## Data requirements

- **Must exist:** platform user, verified-email API token, creator tenant, creator service-plan subscription row with its Paddle subscription id, status, tier, Studio extra blocks, current period start and end, pending change and grace/restriction state, project with its status and per-mode config (`service_url`, `payment_paths`, checkout URL, params), offer options and project services (name, path, normalized path), project ownership on creator endpoint, Plan and sellable item (with linked service), audited user-to-creator mapping, API token, creator notification email, paid notice, versioned Plan, sellable item with saved display metadata, order, order snapshot (including resolved offer service URL), coupon, coupon redemption, optional recovery email and searchable hash, checkout session, purchase handle, recovery challenge and session, legacy fulfillment reservation, claim code, claim attempt, entitlement, access secret hash and encrypted copy, budget ledger entry, hold, usage event, order alert with delivery state, audit log row, ticket with its token hash, state, attestor, amount, channel, mint idempotency key and mode.
- **Must survive a crash or redeploy:** platform users, creator tenants and user mappings, projects and their resource links, creator service-plan subscription id, status, tier, Studio extra blocks, period start and end, pending change, grace deadline and restriction state, project status and per-mode config, creator notification email, paid orders, paid notices, issued codes, entitlements, Plan versions referenced by orders, order snapshots, coupon definitions, coupon reservations and committed uses, reservation state, `resolution_required` state, checkout idempotency state, ticket mint idempotency state, recovery-code state until expiry/use, email and searchable hash until the 30-day deletion deadline, recovery sessions until expiry, stored order alerts until delivered, ledger entries, audit rows, and ticket state and mode. Holds are durable with a TTL; a lost hold is a silent budget leak. Service-plan webhook idempotency and grace deadlines are durable; a lost grace deadline would cut live services early or never restrict.
- **Creator endpoint change:** the row names its project and cannot move to another; it keeps its creation time and gains the instant of the last change; the audit row records who changed it and whether the actor was the creator or an operator. The service secret is generated when a new endpoint row is saved and returned only in that response; replacing the endpoint URL keeps it, regenerating replaces it in place and the old value stops being sent at once, and no read returns it. A candidate that fails its reachability read or rejects the service secret leaves no row.
- **Order snapshot:** the item's project, Plan version, checkout key hash, original price, coupon id, coupon-code snapshot, discount amount, final price, currency, quota, validity, and displayed metadata used at purchase. When a paid notice marks the order, the actual paid amount and currency reported by the creator service, the notice actor and time are stored beside the paid state; the snapshot price and currency never change. Later edits cannot change an existing order. Every order snapshot also records the mode, the resolved offer service URL captured at sale or ticket mint, the resolved handoff URL and params, and the handoff result; the offer service URL is distinct from the project-mode config `serviceUrl` used for creator calls, so editing or deleting a service cannot remove buyer access. A Direct sale order snapshot additionally records its source `direct_sale`, the creator attestor and time, the optional channel label, and records the amount the creator attests was paid (or the item's Plan price when the mint omits it) and the item currency as the actual paid amount and currency.
- **Fulfillment boundary:** no claim or entitlement is created until payment is confirmed by a matched paid notice before `payment_due_at`; the paid notice issues the claim in the same transaction. A Direct sale ticket needs no reservation; spending it creates the claim, entitlement or claim code atomically.
- **Service-plan boundary:** the service plan binds to the creator account, never to a project; no project row stores a paid flag or subscription id. Go live, live service creation and live project unarchive check only the account's active plan and available live-service capacity, and Switch to sandbox frees the project's live services while checking the sandbox project limit; the number of live services never exceeds the allowed count and sandbox projects never exceed the sandbox limit. Free allows 0 live services and 1 sandbox project; Starter 1 and 2; Builder 3 and 4; Studio 10 and 6; each Studio extra block adds 5 live services and 1 sandbox project. Restricted or canceled plans fall back to 0 live services and 1 sandbox project. Only a verified signed Paddle webhook changes subscription status, tier, Studio extra blocks or period data.
- **Edge cases:**
  - A creator account with no service plan is Free: zero live services and a sandbox limit of one. A sandbox project can be set up and tested but never sells: its public item view answers unavailable with `project_sandbox`, and checkout, ticket mint and claim-code calls are refused with the same reason. An archived project answers `project_archived`; a draft or archived offer is never public or on sale; a mode with no payment path enabled never sells; Provider checkout needs an HTTPS checkout URL and Direct sale needs no URL; payment paths are chosen on purpose per mode and never copied. A live project's services need an active plan and allowed live-service capacity; an archived live project frees its services and needs enough available capacity to Go live after it is unarchived. Switch to sandbox makes the project status `sandbox`, keeps both mode configs, frees its live services, stops its offers selling with `project_sandbox`, and checks the sandbox project limit (`sandbox_limit` when full), refusing an archived project with `project_archived`; past live orders and claims stay stored and redeemable while hidden from Sales under the current sandbox status. When a plan is restricted, capacity falls back to Free (0 live services, 1 sandbox project), extra sandbox projects are locked read-only, live services stop new sales, while existing buyers keep access until their entitlement expires and no data is deleted. A duplicate, out-of-order or unsigned Paddle webhook changes nothing; a browser return is never proof. A verified signed payment restores active status, tier capacity and sandbox capacity. No project is deleted, and no capacity is oversold under concurrent service creation, project creation, Go live, Switch to sandbox or unarchive.
  - A sellable item is on sale while its creator endpoint answers available; an explicit unavailable answer shows the offer unavailable with a reason and an unknown answer keeps the buy form with `Try again`, while public checkout still creates an order and makes no creator call. An expired or invalid Plan, legacy reservation, or access secret is rejected, never defaulted. A sellable item's linked service must resolve to an HTTPS URL carrying no credentials and naming no fragment, so the platform can append the `hb_use` query parameter itself (with `?` or `&` as needed); a legacy item stored without a service keeps its existing buyer page until the creator sets one, and an order snapshot keeps the offer service URL captured at sale.
  - A project service stores its `path` and shared-normalized `normalized_path` and resolves its URL against the project's current Creator endpoint origin when read or sold; it is entered as a path validated server-side to start with `/`, stay on that origin, and carry no scheme, host, credentials, `#` fragment or whitespace (an optional query string is allowed), and refused with a message to set the Creator endpoint URL first when the project has none. Changing the Creator endpoint URL later changes resolved URLs without rewriting stored rows; editing a service changes the URL offers resolve to, and a delete is refused while any non-archived offer references the service. A duplicate normalized path within a project, a duplicate name, an invalid name or an invalid path is refused with no write.
  - An entitlement with zero usage stays valid until its expiry.
  - An unprovisioned platform user cannot access creator data or creator-management functions.
  - A project with no resources is accepted and shows empty lists; an empty creator is not given a project. A project with no services promotes using 0 live capacity; a sandbox project over the tier's sandbox limit is refused with `sandbox_limit`, and demoting a live project to sandbox is refused with the same `sandbox_limit` when the sandbox slots are full.
  - An archived project refuses every selling write — offer options, mode config, project services, Plans, Plan versions, plan renames, plan deletes, rollbacks, items, offers and publish — with `project_archived` and writes nothing; its reads stay available and its items cannot be purchased. Its endpoints stay stored, it accepts no new checkout, and its orders, claims and entitlements stay readable. Unarchiving returns a project to `sandbox`, clears `made_live_at`, checks the sandbox project limit, and one audit row records the change; the creator must Go live again before it sells, using the active-plan and live-service capacity checks.
  - An endpoint, Plan or item that names a project has no move path. A duplicate starts under the target project. A resource with no project is rejected, never defaulted; the one exception is the migration backfill, which places existing resources in "Default".
  - Buyer email is optional. Checkout and claim display work without email. The code is shown on screen. Recovery may list only unredeemed orders and paid orders whose entitlement is still active; the purchase page shows the use link only while the entitlement is active and unrevoked.
  - A hold of zero units is rejected. The minimum is 1 unit.
  - A missing, unknown or ambiguous access secret is rejected, never defaulted.
  - An invalid, expired, exhausted or wrong-item coupon is rejected with a generic message; it creates no order and calls no payment service. A coupon that would make the final price zero is rejected.
  - A paid notice whose amount or currency differs from the order's final price is accepted: the reported actual paid amount and currency are recorded on the order, the snapshot stays unchanged, and fulfillment continues. A browser redirect or a buyer message is never payment proof.
  - A paid notice with a wrong key, another order's key, an expired order, another tenant's order or a public route is refused and changes nothing. A notice at or after `payment_due_at`, or on an `expired` order, answers `409 the payment window has closed`; the creator resolves any late payment with their payment service. A duplicate on a paid order returns `duplicate`.
  - A project option change never rewrites a stored plan version or an order. Archiving an option keeps it on the plans and orders that already store it. A project service edit changes the resolved URL for its offers and new sales, but an existing order snapshot keeps the offer service URL captured at sale; changing the project's Creator endpoint URL changes resolved service URLs without rewriting stored service rows or existing order snapshots.
  - An item preview is visible only to its creator, writes nothing, and is never a public link.
  - A claim already issued stays redeemable when the payment service is unavailable. Redemption calls no payment service.
  - An offer create or update without a project Creator endpoint is refused with `Set the Creator endpoint URL first.`; a blank `product_ref` defaults to the slug, and a blank update resets it to the slug.
  - A ticket is spent at most once; a second open is refused. Direct redeem leaves no code, and code generation leaves no entitlement until the code is redeemed.
  - A mint without a valid current Plan version or creator endpoint is refused; an archived project refuses new tickets, but an already-minted ticket stays spendable.
  - A mint makes no creator call and creates no reservation; no ticket is refused because the creator's service is unreachable.
  - A ticket link that is expired, spent, guessed or unknown is refused generically; its token is never logged.
  - A lost unspent ticket link is not recoverable; there is no cancel or reissue path in V1.
  - A ticket needs no checkout handoff or coupon, and it never starts `provider_checkout`.
  - A generated claim code follows the existing claim rules; the ticket link dies when the code is generated.
- **Retention:** financial records 7 years. Project rows are kept while any resource, order or audit row references them; archive, not delete, is the only removal; service-plan restriction never deletes a project or buyer data. Secrets purged on revocation. Optional buyer recovery email and its searchable hash are deleted no later than 30 days after checkout. The creator notification email is deleted when the creator clears it or the creator tenant is removed. The ticket row and its direct sale order are financial records kept 7 years; the ticket token hash is purged when the ticket is spent or expires, and the order and ticket state remain. Retain no additional buyer personal data beyond that window unless financial-record law requires it. Service-plan subscription state and audit rows are kept with the creator tenant; no card data is ever stored.

## Rollback & recovery

- **Hold made, operation fails:** creator calls `release`, or the TTL returns the budget. No manual action.
- **Settle fails:** retry with the same idempotency key. The hold remains, so spend stays bounded.
- **Crash between hold and settle:** the hold expires and returns its budget. The audit log records an orphan hold.
- **Endpoint save fails or the candidate is unreachable:** nothing is written and the previous endpoint keeps serving. Reverted means the row and the item's behaviour are unchanged.
- **A saved endpoint later stops answering:** the public item gets `availability: "unknown"` with `available: false` and no reason, and the buy page keeps the buy form with `Try again`; checkout still accepts orders while the endpoint is down, and the creator replaces the endpoint themselves. No operator action is required and none is inferred.
- **Project archive fails:** nothing changes; the project keeps its status and its items keep selling.
- **Project archived:** every selling write is refused with `project_archived`; its items stop new checkout; existing orders, claims and entitlements stay readable; archiving a live project frees its live services; no row is deleted. There is no delete or move path in V1.
- **Project unarchive fails:** nothing changes; the project stays archived. **Project unarchived:** the project status becomes `sandbox`, `made_live_at` is cleared, one audit row records the change, its `sandbox_limit` check runs and writes nothing when the sandbox slots are full; selling writes work again and published offers sell only after the creator Goes live and the derived on-sale check passes.
- **Service-plan webhook invalid, duplicate or out of order:** an unsigned or wrongly signed webhook is refused and changes nothing; a duplicate or older out-of-order event is an idempotent no-op; a browser return never grants or restores capacity. Reverted means subscription status, tier, blocks, period and project modes are unchanged.
- **Service-plan checkout, change, Go live or Switch to sandbox fails:** a failed checkout grants no capacity; a failed plan change leaves the current tier; a refused Go live writes nothing and leaves the project sandbox; a refused Switch to sandbox writes nothing and leaves the project live with its live services; two Go live or service creates racing for the last live service commit exactly one winner; no project stores a paid flag.
- **Service-plan renewal fails:** the account stays `past_due` for 7 days and live services keep serving. If it is still unpaid after day 7, the account is restricted: capacity falls back to Free (0 live services, 1 sandbox project), live services stop new sales, extra sandbox projects are locked read-only, no new live service is available, and no data is deleted. Existing buyers keep access until their entitlement expires. A verified signed Paddle payment restores `active` status, tier capacity and sandbox capacity without an operator override.
- **Paddle outage:** existing live services keep serving and existing buyers keep access; new service-plan checkouts, plan changes and Go live wait. A billing outage never cuts live services at once.
- **Resource mis-parented:** duplicate it into the right project; live orders keep the project recorded on their snapshot.
- **Project backfill migration fails:** the migration transaction rolls back; no resource is left with a partial project link.
- **Creator availability endpoint unavailable or invalid:** the public item keeps its saved display metadata and shows `availability: "unknown"`, `available: false` and `unavailable_reason: null`; one warning is logged, and the buy page keeps the form with `Try again`. An explicit false answer is `unavailable` with the creator's trimmed reason or `the seller's service is not answering` when empty; that reason is shown to the buyer. Public checkout still starts an order with its 30-minute payment window. Direct sale ticket mint and redeem make no creator call and succeed regardless of creator reachability.
- **Abandoned checkout:** after 30 minutes the order's payment window closes; the 30-second sweep marks it `expired` (`payment_status` stays `pending`) and writes one `payment_window_closed` audit row. No creator call, alert or stock release happens. No payment or claim is inferred.
- **Payment arrives after the payment window closes:** a paid notice at or after `payment_due_at`, or on an `expired` order, answers `409 the payment window has closed` and changes nothing. The buyer can buy again; the creator resolves the payment with their payment service directly. The platform records no resolution and does not initiate refunds in V1 (N5).
- **Legacy reservation confirmation times out after payment:** only orders already in `pending_confirmation` keep this path. Retain payment as paid and fulfillment `pending_confirmation`. Retry with the same confirmation key using capped backoff; issue no claim. If still pending after 15 minutes, record one alert, notify the platform operator on the operator alert webhook, and show the alert in the creator dashboard, then keep retrying without a deadline. A timeout alone never sets `resolution_required` or permits a support override. Only a definitive idempotent creator confirmation permits claim issuance.
- **Lost purchase handle:** for 30 days after checkout, a buyer who supplied an email may request a one-time code. After code verification, they receive a short-lived recovery session, select one eligible order, and receive a fresh 30-day handle for that order's status, unredeemed claim or active entitlement's use link. A buyer who supplied no email must retain the handle or claim code; otherwise, contact creator support. After email deletion at day 30, automated recovery is unavailable; support must independently verify payment in the payment service dashboard before helping recover an unredeemed claim. Once the entitlement is revoked or expired, the flow does not list the order and does not show the use link.
- **Payment confirmed, issue fails:** retry the issue job. Idempotent on the order id. The buyer sees a pending-delivery message.
- **Platform outage:** **fail-closed** for billable calls and new checkout. Cached read decisions may last up to 30 seconds. This is documented to creators.
- **Paid notice refused or late:** a wrong key, another tenant's order, an expired order or a notice at or after `payment_due_at` changes nothing and answers 4xx; a late or expired notice says `the payment window has closed`. A duplicate on a paid order returns `duplicate` and the same claim. Reverted means the notice state and claim are unchanged.
- **Creator's service does not send the notice:** the order stays pending until `payment_due_at`; the dashboard lists it with a resend control only while awaiting payment, then the sweep marks it expired. No claim is issued. The creator resolves any late payment with their payment service.
- **Coupon invalid or exhausted at checkout:** refuse with a generic message, create no order or reservation, and call no payment service. A coupon reservation is released when the checkout session expires, whether it ended at the creator's hosted checkout or a platform checkout.
- **Payment amount or currency differs from the order snapshot:** accept the paid notice, record the reported actual paid amount and currency on the order, leave the snapshot unchanged, and continue fulfillment and claim creation. Never reject the notice, withhold the claim, or adjust the snapshot from a browser redirect or buyer message.
- **Payment service unavailable after a claim was issued:** redemption and usage continue. The payment-service outage blocks only new payment verification; pending orders keep their 30-minute window and expire if unpaid.
- **Project Creator endpoint missing on offer write:** creating or updating an offer with `service_id` only refuses with `Set the Creator endpoint URL first.` and writes no item. The creator adds the project Creator endpoint and retries; no offer, order, claim or payment state is created.
- **Ticket mint fails before commit:** no order or ticket is written; the creator retries with the same idempotency key. The mint makes no creator call, so creator reachability does not refuse it.
- **Ticket spend fails before commit:** nothing is spent; the link stays live and the buyer can retry. The spend writes the ticket state and the entitlement or claim in one transaction.
- **Ticket spend commits but the response is lost:** the link is spent and a retry is refused. The spend creates or extends the order's purchase handle and sets it in the `hb_purchase` cookie list, so a buyer who holds the handle can retrieve the use link while the entitlement is active or the unredeemed claim code through purchase status; the access secret or claim code is returned once in the lost response, and the platform never re-displays the access secret itself.
- **Ticket link lost or expired unspent:** not recoverable. There is no cancel or reissue path; the creator must keep the link.
- **Creator's service unreachable at mint, redeem, claim code or integration link:** each succeeds for a valid active item and ticket and makes no creator reserve, confirm, availability or probe call; only the offer page availability check marks the offer `unknown` and offers `Try again`.
- **Two openers race:** exactly one spend commits; the other is refused. A database constraint is the arbiter, not a read-then-write check.
- **Offer page availability check fails:** the offer page is `unknown` with no reason and keeps the buy form with `Try again`; ticket mint, redeem, claim code and integration link make no creator call and still succeed for a valid active item and ticket.
- **Direct sale after project archive:** an already-minted ticket stays spendable; new mints are refused.
- **Worst failure:** overspend. It breaks the one promise R2 makes. Prevent it with atomic holds; prove it with AC-4.

## Security & compliance

- Access secrets and API tokens stored hashed or encrypted. The access secret is stored as a hash for usage checks and an encrypted copy for purchase-page re-display while active; revocation purges both. Secrets are never logged, never in server URLs, with one deliberate use-link exception: a paid buyer's use link carries the access secret in the `hb_use` query parameter of the creator's service URL, `<service_url>?hb_use=<secret>` or `&hb_use=<secret>` when the service URL already has a query, because the creator's server must receive it to validate the purchase with the Usage API. The platform never logs the code or query and never puts it in an outbound server URL; its request logs record route patterns, not query strings. The creator service reads `hb_use` on the buyer request and must not log it, echo it in HTML, send it to analytics, or copy it into another URL or redirect; the code reaches the Usage API only in the JSON body of `hold` from the server.
- Only the platform operator revokes an entitlement, through an audited operator route that sets the revocation time and purges the secret hash and encrypted copy.
- A creator endpoint's service secret is generated by the platform, not typed: it is returned only once when the endpoint is created or its secret is regenerated, never returned by any read, stored encrypted at rest with `COMMERCE_ENCRYPTION_KEY`, and never logged. It is separate from the creator account API token, which is stored hashed in `creator_key` and sent only by the creator service on calls into Hummingbird. The platform sends the service secret as `Authorization: Bearer` on outbound creator calls, including the reachability probe and availability checks.
- Every creator-sale payment account belongs to the creator. For creator sales the platform saves no payment-service credential: no notification secret, no API key, no read key. It holds no creator-sale payment account of its own and never stores a creator-sale payment write key. For Hummingbird's own service charge, the platform holds its own Paddle account, stores only the creator account's Paddle subscription id, status, tier, Studio extra blocks, period and pending change data, keeps its Paddle API key and webhook secret in the platform secret store, and never logs them or stores card data.
- The service-plan webhook is authenticated by Paddle's signature over the raw request body using the platform webhook secret; an unsigned or wrongly signed webhook is refused and changes nothing. Subscription state changes are idempotent on subscription id and event order, and a browser return is never payment proof. Service-plan reads, checkout, Go live and Switch to sandbox derive the creator from the verified session or API token, never a caller-supplied creator id; another creator's plan or project answers 404. Going live checks the account's active plan and available live-service capacity on the server and stores no per-project paid flag; Switch to sandbox checks the sandbox project limit on the server, frees its live services and keeps configs separate. Every service-plan change, Go live, Switch to sandbox, archive, unarchive, restriction and restore is audited. Every request to a creator service carries the mode and active mode params, and a creator service URL override is HTTPS without credentials.
- A sandbox or not-on-sale project never sells: its public item view answers unavailable, and checkout, ticket mint and claim-code calls are refused with the derived on-sale reason. Restricting a plan never purges existing buyer entitlements or data; existing buyers keep access until their entitlement expires.
- Browser-supplied transaction ids and return parameters are not trusted. A paid notice derives the tenant from the creator session or API token, matches the order key hash and pending state, records the reported amount and currency as the order's actual paid amount and currency, and records its actor and time. A return-URL transaction id and a browser redirect are lookup hints, never proof.
- The platform cannot see the money on a creator-owned account. An authenticated creator can mark their own order paid without money; that is their own risk, and every notice is recorded. A buyer cannot mark an order paid: the notice route needs the creator credential, and the key is bound to one order.
- Coupon codes are rate-limited by IP and code at checkout. They are not payment secrets, but they are never logged with card or transaction data.
- The checkout handoff order id and checkout key are tenant-scoped and validated against the order, item and mode. The checkout key is a secret and never substitutes for a verified paid notice.
- A ticket link is a bearer secret. The mint route derives the tenant from the verified creator session or API token, never a caller-supplied tenant; another creator's item answers 404. The token is high-entropy, single-use, stored hashed or derived from a persisted nonce, `no-store`, never logged, and dead after one spend. The public ticket route is rate-limited and answers the same generic refusal for an unknown, expired or spent token. The page sets `Referrer-Policy: no-referrer` and exchanges the token immediately.
- An item integration link is a bearer capability scoped to one item's claim-code path, not an API token. Its random token is shown once in the create response and stored only as a SHA-256 hash; no list, audit row or log returns the token or link. The public route derives the creator, project and item from the token alone, requires no API token, accepts no caller-supplied tenant, project or item id, is rate-limited to 60 requests per minute per IP, carries `Cache-Control: no-store` and `Referrer-Policy: no-referrer`, never logs the token, and answers the same generic not-found response for an unknown, malformed or revoked token. A revoke takes effect at the next call.
- An external payment code (`payment_code`) is the creator's reference for money received outside the platform, not payment proof and not a secret. It is validated as 1–128 printable ASCII characters, stored with the direct sale order and ticket, and is never used as an idempotency key.
- A direct sale ticket records the creator's attestation with actor and time; the platform never claims a payment service processed the payment and never verifies a direct sale amount. The creator bears the risk, as with a paid notice.
- A project is an ownership and view boundary, not a sign-in boundary. The creator tenant still comes only from the verified session or API token; every project-scoped query carries both ids. A sellable item may name only an endpoint and Plan version in its own project.
- Claim redemption rate-limited per code, per IP and per creator. A code locks after 10 failed attempts.
- Creator dashboard sign-in uses managed OIDC or GitHub OAuth 2.0. Only a provider-verified email that identifies an operator-provisioned creator grants creator access; issuer and subject are recorded as the login identity behind that account. An unverified or missing email is refused, and so is an already-linked identity that presents a different verified email. The browser session and API token are separate credentials.
- Recovery requests return the same public response whether or not an email/order match exists. The recovery code expires after 15 minutes, is single-use, stored hashed, and limited to five attempts. Rate-limit by IP and keyed email hash. Handles and codes never appear in URLs or logs. Three deliberate exceptions carry a secret in a link: the ticket link, whose single-use token is exchanged immediately, never logged, and dead after one spend; an item integration link, whose revocable token is shown once, scoped to one item's claim-code route, never logged and stored hashed; and a paid buyer's use link, whose access secret is the `hb_use` query parameter `<service_url>?hb_use=<secret>` (or `&hb_use=<secret>` when the service URL already has a query) so the creator's server receives and validates it, never logged by the platform, never placed in an outbound server URL, and never logged, echoed, or redirected by the creator service.
- A paid notice authenticated by the creator credential and the order's checkout key marks an order paid.
- Card data never touches the platform. Creator checkout runs on the creator's checkout page, and the platform service-plan charge uses Paddle's hosted checkout. PCI scope stays at SAQ A.
- Buyer email is collected only when the buyer chooses to provide it at checkout. Use it only for purchase recovery. Delete it no later than 30 days after checkout. A buyer may recover an unredeemed claim through creator support after email deletion only after support verifies payment in the payment service dashboard.
- The creator notification email is collected only from the signed-in, operator-linked creator. Store it encrypted at rest. Use it only for creator account notices. Delete it when the creator clears it or the tenant is removed. No order alert uses it. Reads and writes return only a masked address or null, never the stored value.
- PIPL: applies if mainland buyers are served. Parked as a legal item (see §7).
- No other compliance regime is claimed. No SOC 2, no PCI beyond SAQ A.

## Recheck and resolution records

N/A: first lock, no pointer changes.

## 12 · Link contract

- Upstream: none. This is the root doc.
- Referrers: `README.md`, `docs/system-design.md`, `docs/architecture.md`, `design/design-system.md`, and dev tasks in this repo.
- The original draft was retired with the old design docs. `design/design-system.md` is the only design input; git history holds the draft.
