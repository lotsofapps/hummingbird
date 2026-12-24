<!-- design:locked:020a1a5 2026-12-24 -->
# Marketplace design system — buyer-facing storefront

- Status: locked 2026-12-24. Owner ianluo approved 2026-12-24 via item 427: direction A "One shop, one theme"; one unlisted link-only project page per project (spec N13/N6 re-open); random public id link; themes Slip (default), Exhibit, Index; native inline `<video>` from a direct mp4/webm URL, Exhibit only, hidden if broken; old offer layout picker and icon/hero/gallery fields replaced by theme + cover/video/gallery link slots. Owner follow-up 2026-12-24 (e5705): no free customization; one small adjustment inside the presets — Accent, three checked colours per theme. Owner decision 2026-12-24 (item 424): JavaScript accepted as progressive enhancement — buyer pages render and work without JavaScript; inline JavaScript only hides failed media and clears the email error while typing, without changing layout, content or appearance.
- Look artifacts: `home-slip.html`, `buy-slip.html`, `home-exhibit.html`, `buy-exhibit.html`, `home-index.html`, `buy-index.html`, `themes.css`, `edit.html` (creator fields sketch; console look applies when built), `states.html`, `evidence/*.png` (1280 and 390). This document wins when a mockup disagrees.
- This document covers the buyer-facing project page, offer list, offer buy page in all three themes, and the creator-side rules that feed them. The creator surfaces are console pages under the dashboard and follow the console design system (`design/design-system.md`); `edit.html` is a fields-and-behaviour sketch only.
- Last reviewed: 2026-12-24 · independent review round run before lock; findings fixed and evidence re-shot. Revised 2026-12-24 after owner questions (e5697): Marketplace settings is a Setup → Project topic (`/setup/project/marketplace`); offer media is in the Offers → <offer> → Edit sheet; both are console pages and share the console design. Revised 2026-12-24 after owner answer e5705: accent options inside each theme; error colour fixed per theme (`--error`). Revised 2026-12-24 after owner check e5713 for legacy design: no colour, font or token from the console kit or any older design remains in the buyer pages or the sketch; Slip and Index now use JetBrains Mono instead of the console mono font; the sketch and concept board are ink/grey only; the states error demo uses `--error`. Revised 2026-12-24 after owner decision item 424: buyer pages are server-rendered HTML + CSS and must render and work without JavaScript (email validation still blocks an invalid value server-side); inline JavaScript is allowed only as progressive enhancement — hiding media that fails to load, and clearing the email error while typing — and must not change layout, content or appearance.

## Scope

- One project page per live project, reached only by its project link (`/p/<random-id>`); unlisted, no discovery, no directory, no search.
- Project page lists every offer of the project in console order: live offers are links; a paused offer stays listed, marked unavailable (sandbox and archived projects: no public page).
- One buy page per offer; live offers show the buy form, a paused offer shows the paused state (same wording in every theme).
- Creator customizes only: one theme for the project; pasted `https://` URLs for image/video slots.
- Non-goals (never): uploads or media hosting; custom colours, fonts, CSS or layout; page builder; per-offer buy layouts; buyer accounts; cart; new checkout flow; global marketplace or search; drag-reorder of offers; public page for sandbox or archived projects.

## Goals

- A buyer arriving from a creator's link sees one calm, trustworthy shop for that project and can compare its offers on one screen.
- Every offer's buy page states what is bought (credits, validity, when it starts), the price, the seller, and the one action (Buy now) without an account.
- A creator with no design skill gets a page that looks deliberate by picking one of three themes and pasting links.
- A buyer never sees an error code, a broken image icon, or a placeholder.

## Accepted references

- Gumroad profile/sections/themes: borrow fixed slot vocabulary, theme presets, buy page linking back to the seller's page; avoid page/section builders, custom HTML, per-element colour pickers.
- Ko-fi Shop: borrow stated image ratios and a small closed theme set; avoid uploads and custom CSS.
- itch.io theme editor: borrow role-based tokens (one accent, surface, ink, muted) and stated cover ratio; avoid per-role colour pickers and custom CSS.

## Content contract (all themes)

- Project page order: top bar → cover/banner → project title (buyer-facing name) → offers head → offers list/grid → footer.
- Buy page order: top bar → cover/hero → seller → offer title (display name if set, else slug name) → description → gallery → buy box (price, meta, included list, email field, disclosures, Buy now, fine print). Exhibit and Index add Video and a two-column layout; see §Layout.
- Top bar always has `Recover purchase` at right; the buy page top bar has back link `← <project name>` at left.
- Offer row/card: title, meta `<quota> credits · valid <N> days<div>`, price formatted as today (`$20.00`), right meta `One payment` (Slip) / `one payment` (Index) / no meta (Exhibit).
- Buy box meta line: `<quota> credits · valid <N> days from claim`.
- Included list, exact order and words: `<quota> credits, counted per call`; `Starts when you claim, not when you pay`; `One code, one buyer, no account`; `<endpoint host> · Docs, limits and error codes`.
- Email field: label `Email · for recovery only`; placeholder `you@example.com`; `type="email"`; `autocomplete="email"`; optional; form has `novalidate` (no browser bubble). Empty email never blocks purchase. A non-empty invalid email is checked and reported only after Buy now; the buy is blocked until the address is fixed or cleared.
- Disclosure 1: `Why add an email?` → `We’ll use this email only to help you recover access to this purchase if you lose the purchase link. It is not a buyer account and we will not use it for marketing.` Closed by default.
- Disclosure 2: `Have a coupon?` → coupon codes are entered at checkout (existing checkout behaviour). Closed by default.
- Primary button label `Buy now`; fine print `No account needed. By buying, you agree to the seller’s terms.`
- Footer: `Sold by <seller>` at left; `Recover purchase` link at right where the theme has a footer.
- Count labels: `N offers`, singular `1 offer`; zero offers shows `0 offers` and the empty line, never a blank block. A paused offer is counted in `N offers`.
- Description: optional in data; when empty the description paragraph and its gap are omitted (no empty box). When present, plain text paragraphs only; no HTML.
- Long content: titles, names, prices, and meta text wrap or truncate as in §Components; no horizontal scrolling at 320–1280+.

## Tokens

- Every colour, font, radius and spacing value comes from `themes.css` variables for the theme class; no page writes a hex value outside the theme block.
- Slip `.t-slip`: bg `#f7f1e4`; surface `#fffbf1`; ink `#17130d`; ink2 `#3d372c`; muted `#6a6254`; rule `rgba(23,19,13,.2)`; rule-soft `rgba(23,19,13,.1)`; accent `#b53416`; accent-hover `#9b2a0f`; on-accent `#fffbf1`; error `#b53416`; focus `#17130d`; display `"Newsreader", Georgia, serif`; ui `"Inter", system-ui, sans-serif`; mono `"JetBrains Mono", ui-monospace, Menlo, monospace`.
- Exhibit `.t-exhibit`: bg `#0c0d0f`; surface `#16181b`; surface-2 `#1e2125`; ink `#f4efe3`; ink2 `#cfc9bc`; muted `#9c9587`; rule `rgba(244,239,227,.16)`; rule-soft `rgba(244,239,227,.09)`; accent `#ffb454`; accent-hover `#ffc476`; on-accent `#1b1303`; error `#ffb454`; focus `#ffb454`; display `"Archivo Black", "Archivo", Impact, sans-serif`; ui `"Manrope", system-ui, sans-serif`; mono `"JetBrains Mono", ui-monospace, Menlo, monospace`.
- Index `.t-index`: bg `#f1f3f2`; surface `#ffffff`; surface-2 `#f7f9f8`; ink `#0f1413`; ink2 `#343d3a`; muted `#5b6662`; rule `#d7dcd9`; rule-soft `#e8ecea`; accent `#1b4de4`; accent-hover `#1540c4`; on-accent `#ffffff`; error `#1b4de4`; focus `#1b4de4`; display `"Inter Tight", "Inter", system-ui, sans-serif`; ui `"Inter", system-ui, sans-serif`; mono `"JetBrains Mono", ui-monospace, Menlo, monospace`.
- Accent options (closed list; only `--accent`, `--accent-hover`, `--on-accent`, and for Exhibit/Index `--focus`, change; classes `.acc-<name>`):
  - Slip: Rust default `#b53416` / hover `#9b2a0f` / on-accent `#fffbf1`; Pine `#1e5a45` / `#164536` / `#fffbf1`; Navy `#1f3f8f` / `#18326f` / `#fffbf1`; focus stays `#17130d`.
  - Exhibit: Amber default `#ffb454` / `#ffc476` / `#1b1303`; Sky `#7cc8ff` / `#9ad8ff` / `#0c0d0f`; Lime `#b9ef6a` / `#cbf58c` / `#14200a`; focus follows the accent.
  - Index: Cobalt default `#1b4de4` / `#1540c4` / `#ffffff`; Green `#0e6a4c` / `#0a533b` / `#ffffff`; Plum `#7a2e9e` / `#64247f` / `#ffffff`; focus follows the accent.
- Error colour `--error` is fixed per theme (Slip `#b53416`, Exhibit `#ffb454`, Index `#1b4de4` — the theme's default accent) and never follows the chosen accent option.
- Radius: Slip 0 everywhere (inputs, buttons, boxes, images). Exhibit 0 images/boxes; inputs and buttons 2px. Index cards/boxes/cover/gallery 12px; thumbnails and inputs/buttons 8px; tag 4px.
- Spacing scale: 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 28, 32, 40, 44, 56, 64px (uses shown in §Components).
- Contrast (WCAG 2.x relative luminance, all AA): see §Accessibility.

## Typography

- Slip: display Newsreader 500, tight tracking; body Inter 400 15–16.5px; meta JetBrains Mono 500 uppercase 11–12px tracking .04–.14em.
- Exhibit: display Archivo Black 400 uppercase; body Manrope 400–800 15–17px; meta JetBrains Mono 400 uppercase 11–12px tracking .04–.14em.
- Index: display Inter Tight 700–800, tracking -.015 to -.025em; body Inter 400–700 12–16px; meta JetBrains Mono 400 11–12px; disclosure body 13px; fine print 12px.
- Numbers aligned right (prices) use tabular figures in all three themes (Slip list price, Exhibit card price, Index list and buy-box prices); prices never wrap (`white-space: nowrap`), names and meta never overlap the price.
- Minimum text sizes: 10.5px only for the Index `Unavailable` tag (mono uppercase); all other meta/eyebrows/seller lines ≥11px (mono uppercase); fine print 12–12.5px; seller line 13px in Index; body copy ≥14px (Slip 15–16.5, Exhibit 15–17, Index 14–16); buy form input text 16px (prevents mobile zoom).
- Title sizes: Slip project `clamp(40px, 6.4vw, 64px)` / buy `clamp(34px, 5.2vw, 52px)`, line-height 1.02–1.04; Exhibit project `clamp(48px, 8vw, 104px)` line .94 / buy `clamp(40px, 6.2vw, 80px)` line .95; Index project `clamp(30px, 4.6vw, 42px)` / buy `clamp(30px, 4.6vw, 44px)` line 1.05.

## Layout

- Breakpoints: Slip `max-width: 560px`; Exhibit `max-width: 760px`; Index `max-width: 720px`. No other breakpoints.
- Container: Slip max 684px side padding 24 (18 ≤560); Exhibit max 1200px side padding 32 (20 ≤760); Index max 960px side padding 24 (18 ≤720).
- Exhibit hero heights use px min-heights, not viewport units: project hero min-height 600px desktop / 480px ≤760; buy hero min-height 520px desktop / 440px ≤760. The only `vh`/`dvh` use is the sticky buy box `max-height` (§Components).
- Project page vertical flow: Slip — top bar 18px padding, cover 16:9 margin-top 26px (18 mobile), title margin-top 28px (22 mobile), listhead margin-top 34px, rows 20px vertical padding, footer 22px top padding. Exhibit — top bar, hero, video block overlapping hero by 34px (22 ≤760), offers section top padding 44px. Index — top bar, banner margin-top 24px, head margin 28px top / 14px bottom, list card, footer padding 18px top / 36px bottom.
- Buy page grid: Slip one column throughout. Exhibit two columns `minmax(0,1.45fr) minmax(300px,.75fr)` gap 0 40px, areas `"intro buy" "more buy"`; ≤760 single column areas `"intro" "buy" "more"`, gap 0. Index `minmax(0,1.35fr) minmax(280px,.85fr)` gap 0 32px; ≤720 single column `"intro" "buy" "more"`.
- Sticky buy box: Exhibit and Index `position: sticky; top: 24px; max-height: calc(100vh - 48px); max-height: calc(100dvh - 48px); overflow-y: auto` above their breakpoint (scrolls inside itself when taller than the viewport, so its top and bottom stay reachable); `position: static; max-height: none; overflow: visible` below the breakpoint, placed after the intro block and before more (video/gallery).
- Mobile order: intro → buy → more, in all themes (Slip has no more section below the buy box beyond flow content).
- Footer: present on project pages; Slip buy page ends with the fine print inside the box (no footer); Exhibit buy page ends in the grid (no footer); Index same.
- Horizontal overflow: none at 320, 390, 1280, 2000 (`scrollWidth == clientWidth`). Every long unbreakable string (titles, names, endpoint host, URLs) wraps inside its column: `min-width: 0` on grid/flex children and `overflow-wrap: anywhere` on titles, names, sub, meta, description, included items, back/side links and footer text; no horizontal scroll at 320px.

## Components

### Top bar
- Slip: flex space-between, 18px block padding, 1px solid ink bottom border; left `mark 28×28` (1px ink border, radius 0, object-fit cover) + brand mono 12px 500 uppercase tracking .16em; right offer count mono 11.5px uppercase muted. Buy page bar 16px padding, back link mono 12px 500 uppercase; right `Recover purchase` mono 11.5px muted.
- Exhibit: flex space-between 18px padding; brand mark 28×28 (1px rule border) + mono 12px uppercase tracking .16em; right `Recover purchase` mono 11.5px uppercase muted; buy page bar includes small mark + `← <project name>` and `Recover purchase`.
- Index: flex space-between 16px padding, 1px rule bottom border; mark 32×32 radius 7 + brand Inter Tight 700 18px; right offer count mono 12px muted; buy bar back link 13.5px 600 and `Recover purchase` 12.5px muted underlined.

### Project page hero
- Slip: cover `width:100%; aspect-ratio:16/9; object-fit:cover; border:1px solid ink`; no overlay; title sits below on page background.
- Exhibit: full-bleed `.hero` min-height 600px desktop / 480px ≤760; cover fills as background `object-fit: cover`; gradient overlay bottom (`.12 → .30 at 42% → .94`); content bottom-left in 1200px container padding 88px top / 40px bottom (20px sides mobile); kicker mono 12px accent uppercase (`Sold by Northline · 4 offers` in mock); title uppercase Archivo Black clamp(48,8vw,104); optional intro video block pulled up over hero bottom edge.
- Index: banner `aspect-ratio: 3/1` (2.4/1 ≤720), width 100%, object-fit cover, radius 10, 1px rule border; title below, with `Sold by <seller>` mono label on the right of the head (wraps under on narrow).

### Offer list / grid
- Slip: section head flex space-between `Offers` / `N offers`, mono 11.5px uppercase ink2, border-bottom 1px ink, padding-bottom 10px; rows are `<a>` grid `minmax(0,1fr) auto`, gap 4px 24px, padding 20px 0, border-bottom 1px rule-soft. Name Newsreader 500 27px line 1.12 (23px ≤560); sub 14px muted margin-top 4; price Newsreader 500 25px line 1.1 right (21px ≤560); meta mono 11px uppercase muted right margin-top 3. Hover: name underlined 1.5px accent offset 4px; no row background change. Last row keeps its hairline.
- Exhibit: section head like Slip on dark (`Offers` / `N offers`, border-bottom rule, padding-bottom 12, margin-bottom 20); grid 2 columns gap 20 (`1fr` ≤760). Card `<a>` background surface, 1px rule border, radius 0; image `aspect-ratio: 3/2` object-fit cover, hover scale 1.03 over 400ms; body flex space-between baseline gap 16 padding 16px 18px 18px; h3 Archivo Black 22px uppercase line 1.1 (19px ≤760); meta mono 11.5px muted margin-top 6; price Manrope 800 21px nowrap. Hover: h3 underlined 2px accent offset 4px.
- Index: `.list` white surface, 1px rule border, radius 12, overflow hidden; rows `<a>` grid `56px minmax(0,1fr) auto` gap 16, padding 14px 16px, border-bottom 1px rule-soft, last row no border; thumb 56×56 radius 8 object-fit cover (48px ≤720); name Inter 600 16px; line 13.5px muted margin-top 2; right column right-aligned: price Inter 700 16px tabular, meta mono 11px muted nowrap `one payment`. Hover: row background surface-2, name accent. Row min-height ≥56px (≥48px mobile) → tap target passes.

### Buy box / form
- Slip: `.slipbox` 1px solid ink, background surface, padding 22px 22px 24px (18/16/20 ≤560), radius 0. Price row flex space-between baseline; label mono 11.5px uppercase muted; price Newsreader 500 46px line 1. Meta mono 12px muted, margin-top 8, padding-bottom 16, dashed 1px rule bottom border. Included list rows 15px ink, padding 8px 0, 1px rule-soft separators (none after last), 16×1px ink dash before each. Form: margin-top 12, padding-top 18, 1px rule top border; label mono 11.5px uppercase muted margin-bottom 6; input height 48px, width 100%, 16px Inter, padding 0 12, background bg, border 1px solid ink, radius 0; focus ring 2px ink offset 3. Disclosures 13.5px ink2 underlined; body 13.5px muted. Button 52px tall, full width, margin-top 18, background accent, color on-accent, border 1px accent, radius 0, Inter 600 16px; hover accent-hover. Fine print 12.5px muted margin-top 12.
- Exhibit: buybox background surface, 1px rule border, border-top 3px solid accent, padding 22px 22px 24px, radius 0, sticky top 24. Price Archivo Black 46px line 1.05; meta mono 11.5px muted, padding-bottom 16, 1px rule border-bottom; form margin-top 16; input background surface-2, border 1px solid muted, radius 2; label mono 11.5px uppercase muted; disclosures 13.5px ink2; button 52px background accent color on-accent Manrope 800 16px, radius 2, hover accent-hover; fine print 12.5px muted. No email field when paused.
- Index: buybox background surface, 1px rule border, radius 12, padding 20, sticky top 24. Price Inter Tight 800 36px tabular, margin-top 2; meta 13px muted, padding-bottom 14, border-bottom 1px rule-soft; label Inter 600 12px ink2; input background surface-2, border 1px muted, radius 8; disclosures 13px muted; button 52px accent, on-accent, radius 8, Inter 600 16px, hover accent-hover; fine print 12px muted.
- Inputs: always 16px text; placeholder = `--muted` with `opacity: 1` in every engine; background = `--bg` (Slip) or `--surface-2` (Exhibit, Index); border 1px `--ink` (Slip) or `--muted` (Exhibit, Index). Error state: border and 1px ring in `--error`, `aria-invalid="true"`, message `.errmsg` 12.5px 500 in `--error` under the field.
- Buttons disabled (paused): background transparent, color muted, border 1px dashed rule, `cursor: not-allowed`, label `Not available`; not focusable action (disabled attribute).
- Focus: `:focus-visible { outline: 2px solid var(--focus); outline-offset: 3px; }` on every link, button, input, summary.

### Gallery and video
- Slip gallery: grid 4 columns gap 8, margin-bottom 24; images square `aspect-ratio: 1/1`, object-fit cover, 1px solid ink border, radius 0. ≤560 keeps 4 columns (tiles shrink); fewer than 4 → remaining tiles only in same grid (no placeholders); 0 → no gallery and no gap.
- Exhibit gallery: 2 columns gap 12; images 4:3 object-fit cover, 1px rule border; up to 6 shown; margin-top 6. Video block: 16:9 `.vframe` (aspect-ratio 16/9, background #000, 1px rule border, overflow hidden) holding one native `<video class="vplayer" controls playsinline preload="metadata" poster="<cover URL>">` filling the frame (`object-fit: cover`); browser controls only, no custom play button, no duration text. Caption mono 11.5px uppercase muted margin-top 8: `Intro video` (project page) / `Demo` (buy page). Video renders only from a direct `.mp4`/`.webm` file URL; broken → frame, caption and any heading hidden.
- Index gallery: 2 columns gap 10; images 4:3, radius 8, 1px rule border; up to 4 shown; 0 → hidden.
- Project Intro video only exists on Exhibit project page; offer Video only on Exhibit buy page.

### Footer and links
- Slip footer: flex space-between wrap, 22px top padding, mono 11.5px uppercase muted; `Recover purchase` is underlined link on the right.
- Exhibit footer: 1200px container, 44px top margin, 20px top / 36px bottom padding, 1px rule top border, flex space-between wrap, mono 11.5px uppercase muted.
- Index footer: 960px container, 18px top / 36px bottom padding, flex space-between, 12.5px muted; link underlined; hover ink.
- Back link always goes to the project page URL (never `history.back()`); the project name is the buyer-facing name.

## Media slots and URL rules

- Slots: project mark (1 URL), project cover (1 URL), project intro video (1 URL), per offer: cover (1 URL), video (1 URL), gallery (list of URLs, max 6 stored).
- Display matrix — mark: Slip project header only (28px); Exhibit project header + buy page header (28px); Index project header only (32px). Project cover: Slip 16:9 top of project page; Exhibit full-bleed hero on project page (min-height 600/480px); Index banner (3:1, 2.4:1 ≤720) on project page. Intro video: Exhibit project page only. Offer cover: Slip 16:9 top of buy page; Exhibit 3:2 card on project page + full-bleed hero on buy page (min-height 520/440px); Index 1:1 list thumb + 4:3 buy page cover. Offer video: Exhibit buy page only. Gallery: Slip up to 4 squares; Exhibit up to 6 (4:3, 2 columns); Index up to 4 (4:3, 2 columns).
- URL rules: absolute `https://` only; reject other schemes (`Enter an HTTPS URL.`); length ≤ 2000 chars; whitespace trimmed; empty means slot not shown.
- A slot hidden by the current theme is kept and marked `Not shown in this theme`; switching back restores it with no re-entry.
- Gallery order = array order; first showable images fill the grid in order.
- Loading failure: any image or video that fails to load is removed from layout; no placeholder, no gradient or initial fill, no broken-icon, no alt text rendered in its place; see §States.
- Alt text: every buyer-facing media element (mark, cover, card image, gallery image, video poster) has `alt=""` and is decorative; the visible title, seller name and description carry the meaning. Failing images are removed instead of showing alt.
- Video: native `<video controls playsinline preload="metadata" poster="<cover URL>">`; source is the pasted direct `.mp4`/`.webm` file URL; no third-party iframes/embeds (YouTube, Vimeo) — those links fail URL rules as non-file. Exhibit only; other themes hide the slot (`Not shown in this theme`).
- No platform hosting or copying of media; no upload fields.

## States

- Empty project (live, no live offers): top bar with `0 offers`; cover and title as normal; section head `Offers` / `0 offers`; line `No offers yet. Check back soon.` in the theme's empty style (Slip: 15px muted, 28px top / 8px bottom padding, 1px rule-soft bottom border; Exhibit: 15px muted padding 28px top 12px bottom; Index: white rounded card padding 28px 16px centered 14px muted). Footer stays with `Sold by <seller>` and `Recover purchase`.
- Project not available (sandbox, archived, unknown or wrong link, deleted): one neutral page: top bar with seller name if known (no mark); Slip/Index heading `This page is not available.` (display style 34px/30px); line `The seller may have closed it, or the link is wrong. Check the link you were given.`; footer `Sold by <seller>` if known and `Recover purchase`. No hint which cause; no offer data; no media loaded for sandbox/archived.
- Offer unavailable in the list (offer paused while project live): row stays in console order, rendered as `div` (not a link, not keyboard-focusable); `Unavailable` outlined tag (mono 10.5–11px uppercase accent border) under the meta; price muted; right meta `Paused` (Slip/Index) or tag only (Exhibit card: `Unavailable` badge top-left accent background on-accent text). Count includes it.
- Paused offer buy page (reached from an old or shared link): top bar, cover, seller, title, description, gallery stay; price and meta stay; buy form is replaced by a `.paused` notice: bold label `Not available right now` (ink on Slip, accent on Exhibit and Index) + `This offer is paused by the seller. Check back later or ask <seller>.`; disabled button `Not available`; fine print stays; email field, disclosures, and coupon link hidden. No error code. If the offer pauses or is removed while a live buy page is already open, pressing Buy now is refused by the server and the page reloads into the paused or removed state (no charge, no code).
- Offer removed or unknown buy link: back bar stays; heading `This offer is no longer sold.`; line `It was removed by the seller. Other offers are on the project page.`; link `← See <project name>`. Project page still loads. If the project is not live, show the project-not-available state instead.
- Missing or broken media: slot removed and layout closes (no gap reserved, no placeholder art, no gradient or initial fill). Missing mark → seller name stays in place. Missing project cover on Slip/Index → title follows the top bar with normal top spacing. Missing Exhibit project cover → hero keeps its min-height and surface/gradient background, no image. Missing offer cover on Slip buy → seller/title start the page. Missing offer cover on Exhibit card → image element removed, card body only. Missing Index list thumb → thumbnail cell removed (`a.row.nothumb` grid becomes `minmax(0,1fr) auto`), name starts the row. Broken gallery image → remaining tiles only in the same grid. Broken video → video frame, caption, and section heading hidden (no empty gap).
- Email error (after Buy now with non-empty invalid email): input border and 1px ring `--error`, `aria-invalid="true"`, message `Check that email address.` 12.5px 500 `--error` under the field; focus returns to the input; buy does not submit until fixed or cleared; error clears on input. Not shown while typing; not shown when the field is empty (empty never blocks). `--error` is fixed per theme (Slip `#b53416`, Exhibit `#ffb454`, Index `#1b4de4` — the theme's default accent) and does not follow the chosen accent option. Contrast of `--error`: Slip on surface 5.86, on bg 5.38; Exhibit on surface 10.09, surface-2 9.16, bg 11.03; Index on surface 6.50, surface-2 6.15, bg 5.84.
- Form submit / success / recovery screens: existing checkout and recovery flows unchanged — N/A in this design.

## Behaviour and interaction

- Whole offer row/card is one link to its buy page; hover states per theme (§Components); no nested links inside a row.
- Keyboard order equals visual order. Sticky buy box stays at top: 24px and must not cover the focused element; content scrolls under it; if the box is taller than the viewport it scrolls inside itself (`max-height: calc(100vh - 48px)`); on mobile it is static in flow.
- Back link = project page of that offer; `Recover purchase` = existing recovery entry; docs link = existing endpoint docs link.
- Disclosures use native `<details>/<summary>`, closed by default, text inline, no layout shift outside the disclosure block.
- Email validation on submit only (`novalidate` form, submit handled by the page/server); error cleared on input; a non-empty invalid value blocks until fixed or cleared, an empty value never blocks.
- Paused row and button are not interactive (no href, disabled attribute).
- Hover motion: Exhibit card image scale 1.03 / 400ms; Index row background / 160ms; all other hover states colour/text-decoration only. Under `prefers-reduced-motion: reduce`, transforms and transitions are disabled.
- `:focus-visible` ring 2px, offset 3px on every interactive element; never removed.
- Tap targets: buttons 52px; inputs 48px; offer rows ≥48px; back links, top-bar side links, footer links and disclosure summaries are `inline-flex; align-items: center; min-height: 24px` (Slip, Exhibit, Index); whole offer row/card is the link.
- Buyer pages are server-rendered HTML + CSS and must render and work without JavaScript (email validation still blocks an invalid value server-side). Inline JavaScript is allowed only as progressive enhancement — hiding media that fails to load, and clearing the email error while typing. It must not change layout, content or appearance.

## Accessibility

- WCAG 2.2 AA target. Text contrast ≥4.5:1 (measured):
  - Slip: ink/bg 16.43; ink/surface 17.90; ink2/bg 10.47; muted/bg 5.35; muted/surface 5.83; on-accent/accent 5.86; accent/bg 5.38; accent-hover/bg 6.83; placeholder 5.35; input border (ink) 16.43.
  - Exhibit: ink/bg 16.95; ink/surface 15.50; ink2/bg 11.79; muted/bg 6.54; muted/surface 5.98; muted/surface-2 5.43; on-accent/accent 10.44; accent/bg 11.03; accent/surface 10.09; placeholder 5.43; input border (muted) 5.43.
  - Index: ink/bg 16.68; ink/surface 18.59; ink2/bg 10.05; ink2/surface 11.20; muted/bg 5.35; muted/surface 5.96; muted/surface-2 5.64; on-accent/accent 6.50; accent/bg 5.84; accent/surface 6.50; placeholder 5.64; input border (muted) 5.64.
  - Accent options (each passes): Slip Pine on-accent/accent 7.80, accent/surface 7.80, accent/bg 7.17, hover on-accent 10.48; Navy 9.38 / 9.38 / 8.61, hover 11.78. Exhibit Sky on-accent/accent 10.71, accent/surface 9.79, surface-2 8.90, bg 10.71, hover 12.63; Lime 12.59 / 13.23 / 12.02 / 14.46, hover 13.68. Index Green 6.59 / 6.59 / 6.24 / 5.92, hover 9.08; Plum 7.74 / 7.74 / 7.32 / 6.95, hover 10.00.
- UI boundaries and focus ≥3:1: all input borders use `--ink` (Slip) or `--muted` (Exhibit, Index); focus rings use `--focus` (contrast ≥5.84 on bg); with non-default accents, focus ring contrast is Sky 9.79 surface / 10.71 bg, Lime 13.23 / 14.46, Green 6.59 / 5.92, Plum 7.74 / 6.95 (Slip keeps ink 16.43 / 17.90 on every option).
- Never colour alone: unavailable state has the `Unavailable` tag and `Paused` meta plus muted price; email error has text; paused buy has text notice and button label.
- Images: all buyer media `alt=""` (decorative); failing images removed, never show alt text.
- Video: native `<video controls playsinline preload="metadata">`; browser controls give keyboard access; caption `Intro video` / `Demo` names it; no autoplay, no invented duration.
- Landmarks: one `<main>` per page, header and footer as `<header>`/`<footer>`; each offer list is a list of links (or `<ul>` equivalent) — mockups use anchor rows in order.
- Zoom: text-only zoom to 200% must not clip controls; fixed heights are min-heights or content-driven (Exhibit heroes are min-height) except declared px controls (inputs 48, buttons 52, marks 28–32).
- Reduced motion: transition/transform disabled under `prefers-reduced-motion: reduce`.

## Creator edit side rules

- Entry: the console (dashboard), one project per account. Two surfaces: (1) Setup → Project → Marketplace — a new topic row `Marketplace` on the Setup → Project index (alongside Name, Payment, Offer options, Archive); route `/setup/project/marketplace`; trail `← Back · Setup / Project / Marketplace`; title `Marketplace` in the band; then paper rows in `.sect` (mono label key column `.k`, value column `.v`). (2) Offers → <offer> → Edit — the existing `Offer / Edit` sheet; its media block (Layout picker, Icon URL, Hero URL, Gallery URLs) is replaced by the offer media fields. Buyer themes never style console pages.
- Project settings fields, in order: (1) Project link: read-only URL `https://hmb.sh/p/<random-id>`, Copy, Open; fixed after first publish; only live projects serve it. (2) Theme: three radio cards Slip (default), Exhibit, Index with preview image, one-line description, and a mono line listing the slots that theme shows. (3) Accent: three swatch radios offered by the chosen theme — Slip: Rust (default), Pine, Navy; Exhibit: Amber (default), Sky, Lime; Index: Cobalt (default), Green, Plum; switching theme resets accent to the new theme's default. Save + Cancel appear only when a value changed; status line `Unsaved changes` / `Saved`. (4) Project media: Mark image link, Cover image link, Intro video link (marked `Not shown in this theme` when theme ≠ Exhibit). (5) helper copy with crop ratios per theme and error example.
- Offer media fields, in order: read-only line `Page theme: <theme> · Set in Setup → Project → Marketplace`; Cover image link; Video link (marked Exhibit only); Gallery image links up to 6 rows with Add/Remove buttons (theme shows 4 or 6). Save is all-or-nothing; Cancel restores last saved values; `Unsaved changes` / `Saved` visible.
- Slot values persist across theme switches; hidden slots are kept and never deleted on save. Accent is the exception: it belongs to the theme, so a theme switch resets it to the new theme's default.
- No free customization (owner answer 2026-12-24, e5705): no free colour picker or hex entry, no fonts, radii, spacing or layout controls. The only adjustment is Accent inside the chosen theme; options are a closed list, pre-checked for contrast; no creator-supplied colour is stored or shown.
- Accent changes only `--accent`, `--accent-hover`, `--on-accent`, and for Exhibit and Index `--focus`. Layout, type, words, order, media, states and the error colour never change. Stored per project as `accent` (one of the theme's option ids; default = theme default).
- Accent radio chips are a native `<input type="radio">` inside a `<label>` with phrasing content only (`span`); each input has an `aria-label` (Rust (default), Pine, Navy — and the other themes' names); the chip shows a visible focus ring on `:focus-within`/`:focus-visible` (sketch: 2px ink `#14181b` outline, 2px offset); the selected chip has a selected border and ring (sketch: ink border, ink dot, 1px ink ring). When built, the console focus ring applies: 2px ink at 3px offset on paper, cream on dark decks; the primary action is console orange.
- URL validation: trim; require `https://`; message `Enter an HTTPS URL.`; input gets error border, `aria-invalid`, message linked by `aria-describedby`; error on blur or Save; empty valid. Max 2000 chars.
- Theme change takes effect on buyer pages when saved; no cache action required from creator.
- Helper copy: `We do not host images or video. Paste a link to your own file. A link that fails to load is hidden from buyers.`
- Live offers listed; a paused offer stays listed, marked unavailable, with its buy page closed. Order = Offers list order; no reorder in this feature. Sandbox/archived projects have no buyer page.
- Empty states: settings still show link + theme cards; project with no live offers shows the buyer empty state; an offer with no media shows no media slots filled (allowed).
- Errors: invalid theme/save failure keeps entered values and shows the console's save-error pattern; no partial save.
- Theme radio cards are a native `<input type="radio">` inside a `<label>` with phrasing content only (`span`, `img`); each input has an `aria-label` (Slip, Exhibit, Index); the card shows a visible focus ring on `:focus-within`/`:focus-visible` (sketch `edit.html`: 2px ink `#14181b` outline, 2px offset); the selected card has a selected border, dot and ring (sketch: ink border, ink dot, 1px ink ring). When built, the console focus ring and selection styles apply.
- Console visual style: both creator surfaces follow the console design system (`design/design-system.md`: rail, band, trail, paper rows, console buttons and sheets, 2px ink focus ring at 3px offset, orange primary action, rust error note); no new visual style is designed for them. The three buyer themes dress buyer pages only.
- Sketch styling: `edit.html` is a plain fields-and-behaviour sketch in neutral ink and grey only. It does not borrow buyer theme colours or any other design's palette or fonts. Its error example uses console rust `#8f3206`; its selected and focus marks are ink. Replace the sketch styling with the console components when built.

## Migration and spec record

- Old offer fields retired: `layout` (`classic`/`split`/`poster`), `icon_url`, `hero_url`, `gallery_urls` (max 5). New fields: project `theme`, `accent` (default = theme default), `mark_url`, `cover_url`, `intro_video_url`; offer `cover_url`, `video_url`, `gallery_urls` (max 6).
- Migration (owner approved 2026-12-24): `hero_url` → offer `cover_url`; `icon_url` → offer `cover_url` when hero is empty, else → project `cover_url` if project has none; `gallery_urls` (up to 5) → offer `gallery_urls` as-is (all kept; themes display 4 or 6); `layout` dropped; theme default Slip. Existing buyer pages keep today's behaviour until storefront ships.
- Spec change (owner approved 2026-12-24): locked spec N13/N6 are re-opened to record one unlisted per-project page reached only by its link (`hmb.sh/p/<random-id>`), no discovery surface or listing, no change to buy link ids, checkout, or the rule that the buyer never needs an account. Spec text edit is tracked on the feature item; this design doc records the approved decision.

## Verification evidence

- Headless Chrome, Google Fonts loaded; viewports 1280, 390, 320 CSS px (plus 2000 for long lines). `scrollWidth == clientWidth` at 320, 390, 1280 and 2000 on all six buyer pages (1280 heights: home-slip 1076, buy-slip 1458, home-exhibit 2468, buy-exhibit 2388, home-index 935, buy-index 1416; 390 heights: 861, 1264, 2321, 2201, 681, 1520).
- Long-string stress (unbroken titles, names, meta labels and URLs injected into every text slot) at 320 and 390: `scrollWidth == clientWidth`, zero elements past the viewport, on all six buyer pages.
- Sticky check at 1280×400: Exhibit and Index buy boxes compute `position: sticky; top: 24px; max-height: 352px; overflow-y: auto` (box height 352, content 435/406 scrolls inside); at 390 wide both are `static; max-height: none; overflow: visible`.
- Native video check: home-exhibit and buy-exhibit each have one `<video class="vplayer" controls playsinline preload="metadata" poster="<cover>">`, zero `.vplay` mock buttons; captions `Intro video` and `Demo`.
- Edit sketch focus check: focusing the Exhibit radio gives the card `outline: solid 2px rgb(20, 24, 27); outline-offset: 2px` (ink); labels contain zero block (`div`/`p`) children; inputs have `aria-label` Slip, Exhibit, Index.
- Error state check (Slip): input border and 1px ring `rgb(181,52,22)`, message same colour, 12.5px 500. Input borders and placeholders: Slip ink `rgb(23,19,13)` / muted `rgb(106,98,84)` opacity 1; Exhibit muted `rgb(156,149,135)` on `rgb(30,33,37)`; Index muted `rgb(91,102,98)` on `rgb(247,249,248)`; all three forms have `novalidate`.
- Screenshots reviewed by eye after fixes: `evidence/home-{slip,exhibit,index}-{1280,390}.png`, `evidence/buy-{slip,exhibit,index}-{1280,390}.png`, `evidence/{directions,edit,states}-1280.png` (states 1280×2877, edit 1280×3029 — re-shot with the accent chips, directions 1280×2005) — all re-shot after the legacy cleanup.
- Accent options (headless Chrome `getComputedStyle` on a tokens page): all nine `.t-<theme>.acc-<name>` classes resolve `--accent`, `--accent-hover` and `--on-accent` to the hex values above; the default classes equal the base theme tokens; `--focus` changes only for Exhibit and Index (Slip stays `#17130d`); `--error` stays the theme default under every option. Edit sketch re-checked after adding the accent row: `scrollWidth == clientWidth` at 320 (height 4718), 390 (4350), 1280 (3029), 2000 (3012); accent radios are native inputs in labels with `aria-label` Rust (default), Pine, Navy.
- Accent variant screenshots reviewed by eye: `evidence/buy-slip-acc-pine-1280.png` (1280×1458), `evidence/buy-exhibit-acc-sky-1280.png` (1280×2388), `evidence/buy-index-acc-plum-1280.png` (1280×1416) — buy button, hover tokens, accent rules and focus follow the chosen option; page structure unchanged.
- Legacy check (owner follow-up 2026-12-24): every file compared against the console kit (`design/tokens.css`, `design/design-system.md`) and its fonts. No console colour, texture, font or `--hb-` token appears in the buyer pages, `themes.css` or the sketch. Removed: cobalt `#1f5eff`/`#174ad6` and yellow `#ffcf70` (sketch and concept board now ink/grey only; the sketch error example uses console rust `#8f3206`) and the console mono font IBM Plex Mono (Slip and Index now use JetBrains Mono, as Exhibit did). The states board error colour now uses `var(--error)`. Old offer fields appear only in the migration and decision record. Re-checked after cleanup: no horizontal overflow at 320, 390, 1280, 2000; heights unchanged except directions (1905 → 2005).
- Contrast numbers in §Accessibility computed from the token hex values with the WCAG relative-luminance formula (node script).
- Independent review round before lock: findings list in the item 427 comment history; all findings fixed before this lock (native video mockups, mark slot split, paused state content, edit focus/ratios, missing-media rules, padding/tap targets/long strings/sticky height).
- JavaScript path check (Chromium, buyer visual and storefront unit tests): with JavaScript disabled, a live project page and buy page render and the offer link navigates, an invalid email submitted from the buy form is refused server-side with the saved value and error accessibility attributes, and an empty-email submit reaches the checkout redirect; with JavaScript on, broken mark, cover, card, thumb, gallery and video media is removed with no placeholder, and typing in the email field clears the error and its `aria-invalid` attributes. The inline handlers and form script do not change layout, content or appearance.

## N/A and open notes

- Buyer account, cart, checkout redesign, order history: N/A — unchanged existing flow.
- Loading skeletons/spinners: N/A — server-rendered pages; no client data fetching.
- Dark/light toggle: N/A — each theme has one fixed palette.
- Fonts: loaded from Google Fonts (Newsreader, Inter, Inter Tight, Archivo Black, Archivo, Manrope, JetBrains Mono); system fallbacks listed in §Tokens. No console kit or other Hummingbird design font is used. Self-hosting decision: N/A here.
- Offer reorder: N/A — order follows the Offers list.

Last reviewed: 2026-12-24 · iris
