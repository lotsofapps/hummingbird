# Marketplace — design direction

Item: **#427** · Date: 2026-12-24 · Status: **owner-approved 2026-12-24; locked rules in `design-system.md`**
Requester: ann (repo `lotsofapps/hummingbird`, project `IanLuo/hummingbird`)
Owner decisions: all five recommendations accepted 2026-12-24 (see §9); follow-up answer (e5705): no free customization, only small adjustments inside the presets — Accent (§4.2, §6); legacy check (e5713): no console or older-design colour, font or token (§8). Mockups: `home-slip.html`, `buy-slip.html`, `home-exhibit.html`, `buy-exhibit.html`, `home-index.html`, `buy-index.html` · `themes.css` · `edit.html` · `states.html` · `directions.html` · screenshots in `evidence/`.

This is a fresh, buyer-facing design. No existing Hummingbird page, console kit, or older design was used as a visual reference for the buyer pages; the creator side (§6) is console pages and follows the console design system. Product facts (offer fields, credit/validity wording, email note, link ids, existing old offer media fields) come from the current product and spec only.

---

## 1. Frame

What we are designing:

1. **Project page = storefront.** One page per project, reached by a link the creator shares. It shows the project's identity (mark, name, cover) and the project's **offers** in one list/grid: live offers are links; a paused offer stays in place, not a link, marked unavailable.
2. **Offer list.** Every offer of that project, in a fixed order (the console order), each showing name, credits · validity, and price. Whole row/card links to the buy page; a paused offer stays in place as an unavailable row.
3. **Offer buy page.** A richer buyer page than today's: cover/hero, seller, title, description, gallery, price/quota/validity, what you get, email-for-recovery field, coupon disclosure, Buy now, fine print.
4. **Creator edit side.** Pick one theme; paste links for image/video slots; everything else comes from existing offer data.

Hard limits kept throughout:

- Customization is **three fixed themes**, chosen once per project. No custom colours, fonts, CSS, layout builder, or per-page settings.
- **No media hosting.** All images/video are external URLs the creator pastes. No uploads.
- Buyer has **no account**. One code, one buyer. Email is optional and for recovery only.
- Live offers are listed and buyable. A paused offer stays listed, marked unavailable, not a link; its buy page shows a paused notice. Sandbox and archived projects have no public page.

Spec conflict (resolved by owner 2026-12-24: allow the unlisted link-only page and re-open the spec): locked spec rules **N13** ("One global buy link id per sellable item… The buyer never sees a project. A project page would be a second storefront.") and **N6** ("Buyers arrive through creator links only. No discovery surface, no payout ledger.") conflict with a per-project page. Owner decision: allow one **unlisted** project page reached only by its link — still no discovery, no global listing — and re-open the spec to record it.

---

## 2. References

Researched storefronts with the same shape (creator sells a few offers, buyer arrives by link):

| Product | What it does | Borrowed | Avoided |
|---|---|---|---|
| Gumroad (profile, sections, themes) | Creator profile with sections, product grid, theme presets, products can show creator header/other products | Fixed slot vocabulary; theme presets; buy page linking back to the creator's page | Page/section builder, custom HTML, per-element colour pickers |
| Ko-fi Shop | Fixed tile grid, limited theme colour presets + cover/avatar, stated image specs | Stated aspect ratios per slot; small closed theme set | Uploads, custom CSS |
| itch.io (theme editor) | Colour roles, layout choice (sidebar/hidden/auto), stated cover ratio, custom CSS off by default | Role-based tokens (one accent, one surface); cover ratio guidance | Per-role colour pickers, custom CSS |

Conclusion: the customization limit is the feature. Three complete directions, each owning its own layout, palette, type and visible media slots, is small enough to stay curated and big enough for a creator to feel the page is theirs.

---

## 3. Directions

### A — One shop, one theme (recommended)
Project chooses one of **three complete themes**. The theme dresses the project page, the offer list and every offer buy page. Data, wording, order, buy form and states stay identical across themes. Switching theme changes the whole shop consistently.

- **Slip** (default): warm paper, serif titles, single column, list-first, bordered buy box.
- **Exhibit**: near-black, heavy uppercase, full-bleed media, optional video, media grid, sticky buy box.
- **Index**: cool white, tight sans, compact catalogue rows, rounded white card, two-column buy page.

### B — One house style, three page formats (not recommended)
Every storefront looks the same; the creator only chooses list vs grid vs single-column. Safest to build, but nothing feels like the creator's own page — which is the main reason to customize at all.

### C — Separate project theme and per-offer layout (not recommended)
Project picks a theme; each offer independently picks a buy layout from three. More freedom, but a buyer can jump from one visual world to another, it multiplies combinations (3×3), doubles settings, and breaks the "small set of best themes" limit.

`directions.html` shows A, B and C side by side.

---

## 4. Themes

### 4.1 Shared content and order (all themes)

**Project page** (top to bottom): top bar (mark + seller name + “Recover purchase” or offer count) → cover/banner → project title (buyer-facing name) → offers section head (“Offers” + “N offers”) → offers list/grid → footer (“Sold by <seller>” left, “Recover purchase” right). No description field on projects today; the page stands on the cover, title and offers.

**Offer buy page**: top bar (back link to project page + “Recover purchase”) → cover/hero → “Sold by <seller>” → offer title → description → gallery → buy box (Price, price, quota · validity meta, “What you get” list, email field, disclosures, Buy now, fine print). Exhibit adds Video and a two-column layout; Index adds a sticky rounded card.

**Text that never changes across themes:**
- Price label: `Price` · meta: `<quota> credits · valid <N> days from claim`
- Included list (existing buyer facts, same order): `<quota> credits, counted per call` / `Starts when you claim, not when you pay` / `One code, one buyer, no account` / `<endpoint host> · Docs, limits and error codes`
- Email: label `Email · for recovery only`, placeholder `you@example.com`, `autocomplete="email"`, optional. Empty never blocks. A non-empty address is checked only when the buyer presses Buy now (`novalidate` form, no browser bubble); if it is invalid, the error shows under the field and the buy is blocked until the address is fixed or cleared.
- Disclosures (closed by default): `Why add an email?` → “We’ll use this email only to help you recover access to this purchase if you lose the purchase link. It is not a buyer account and we will not use it for marketing.” `Have a coupon?` → “Coupon codes are entered at checkout.”
- Button: `Buy now`. Fine print: `No account needed. By buying, you agree to the seller’s terms.`
- Footer: `Sold by <seller>` · `Recover purchase`.

### 4.2 Theme tables

| | **Slip** (default) | **Exhibit** | **Index** |
|---|---|---|---|
| Mood | Warm paper, quiet, typographic | Near-black, media-led, loud | Cool white, compact catalogue |
| Display / UI / mono | Newsreader / Inter / JetBrains Mono | Archivo Black / Manrope / JetBrains Mono | Inter Tight / Inter / JetBrains Mono |
| Page width / side padding | 684px / 24px (18px ≤560) | 1200px / 32px (20px ≤760) | 960px / 24px (18px ≤720) |
| Palette | bg `#f7f1e4`, surface `#fffbf1`, ink `#17130d`, ink2 `#3d372c`, muted `#6a6254`, accent `#b53416`, accent-hover `#9b2a0f`, on-accent `#fffbf1` | bg `#0c0d0f`, surface `#16181b`, surface-2 `#1e2125`, ink `#f4efe3`, ink2 `#cfc9bc`, muted `#9c9587`, accent `#ffb454`, accent-hover `#ffc476`, on-accent `#1b1303` | bg `#f1f3f2`, surface `#ffffff`, surface-2 `#f7f9f8`, ink `#0f1413`, ink2 `#343d3a`, muted `#5b6662`, accent `#1b4de4`, accent-hover `#1540c4`, on-accent `#ffffff` |
| Accent options (small adjustment) | Rust default `#b53416` · Pine `#1e5a45` · Navy `#1f3f8f`; focus stays ink | Amber default `#ffb454` · Sky `#7cc8ff` · Lime `#b9ef6a`; focus follows accent | Cobalt default `#1b4de4` · Green `#0e6a4c` · Plum `#7a2e9e`; focus follows accent |
| Corners / borders | 0 radius; 1px ink rules; dashed inner rules | 0–2px radius; 1px low-alpha rules; 3px accent top on buy box | 12px cards, 8px buttons/inputs; 1px rules |
| Top bar | 18px padding, 28px square mark with 1px ink border, mono uppercase brand | 18px padding, 32px–28px mark, uppercase brand; no bottom rule on home (hero starts under it) | 16px padding, 32px rounded-7 mark, bold 16–18px brand |
| Hero / cover | 16:9 image, 1px ink border, radius 0 | Full-bleed cover, **at least 600px** tall desktop / **480px** mobile, dark bottom gradient `rgba(12,13,15,.12)→.30→.94`; kicker + uppercase title over it, bottom-left | 3:1 banner (2.4:1 ≤720), radius 10px, 1px rule; title below |
| Title | Serif 500, `clamp(40px,6.4vw,64px)`, line 1.02 | Archivo Black 400 uppercase, `clamp(48px,8vw,96px)`, line .94 | Inter Tight 800, `clamp(30px,4.6vw,42px)`, line 1.05 |
| Offer list | Hairline rows in one column: grid 1fr/auto, padding 20px 0, border-bottom rule-soft; name serif 27px (23 mobile), sub 14px muted, price serif 25px (21 mobile) nowrap, meta mono 11px uppercase `One payment` | 2-column grid (1 col ≤760), gap 20px; card = 3:2 cover on top + body (name uppercase Archivo 22px, meta mono 11.5px, price 800 21px nowrap); card wraps in 1px rule | One white rounded card; rows grid 56px/1fr/auto, gap 16px, padding 14px 16px, 1px separators; 56px square thumb (48px mobile, radius 8); name 600 16px, line 13.5px muted, price 700 16px, meta mono 11px `one payment` |
| Buy page | Single column, max 684px. Back link top bar; 16:9 offer cover; seller line; title serif `clamp(34px,5.2vw,52px)`; description 16.5px; 4-square gallery; bordered `.slipbox` on surface with price 46px serif, dashed meta divider, dash-bullet included list, form, vermilion 52px button; fine print | Back bar with mark; full-bleed hero at least **520px** desktop / **440px** mobile with gradient and uppercase title; 2-col grid `minmax(0,1.45fr) minmax(300px,.75fr)`, gap 40px, area sticky buy box at top 24px (amber 3px top rule, price 46px, button 52px); intro = description + What you get; more = Video 16:9 + gallery 2-col 4:3 (up to 6) | Back bar; 1.35fr/.85fr grid, gap 32px; intro = 4:3 cover (radius 12), seller, title `clamp(30,4.6vw,44)`, description, What you get, 2-col 4:3 gallery (max 4); sticky rounded buy card on right at top 24px (price 36px, cobalt 52px button) |
| Sticky buy box | No (flow below content) | Yes ≥760px, top 24px, scrolls inside if taller than the viewport (`max-height: calc(100vh − 48px)`); static below intro on mobile | Yes ≥720px, same top and max-height rule; static below intro on mobile |
| Mobile order | Single column throughout | intro → buy → more | intro → buy → more |
| Focus ring | 2px ink outline, offset 3px (always ink) | 2px accent outline (default amber; follows chosen accent) | 2px accent outline (default cobalt; follows chosen accent) |
| Hover | Text link underline accent (rows), accent-hover button, accent links | Card image scale 1.03, h3 underline accent, accent-hover button | Row background surface-2 + name accent, accent-hover button |

**Media slots per theme** (also shown in edit side):

| Slot | Ratio / display | Slip | Exhibit | Index |
|---|---|---|---|---|
| Project mark (1 link) | Square 1:1; shown at 28–32px | Project header only (28px) | Project header (28px) + buy page header | Project header only (32px) |
| Project cover (1 link) | Crop varies | 16:9 top of project page | Full-bleed hero, at least 600/480px | 3:1 banner (2.4:1 mobile) |
| Project intro video (1 link) | 16:9, direct file | — | Card under project title, overlapping hero by 34px (22px mobile), poster = cover | — |
| Offer cover (1 link) | Crop varies | 16:9 top of buy page | 3:2 card image on project page; full-bleed hero on buy page | 1:1 thumb in list; 4:3 on buy page |
| Offer video (1 link) | 16:9, direct file | — | “Video” section on buy page, poster = offer cover | — |
| Offer gallery (up to 4 links; Exhibit shows up to 6) | Crop varies | Row of 4 squares on buy page | 2-col 4:3 on buy page, up to 6 | 2-col 4:3 on buy page, up to 4 |

Limits and rules:
- Slot limits: 1 mark, 1 cover, 1 intro video, per offer 1 cover + 1 video + gallery list (keep max 6 stored; themes display 4 or 6).
- A slot the current theme does not show is **kept**, marked “Not shown in this theme” in the edit side, and returns when the theme is switched back.
- URL rules: absolute `https://` only. Empty = not shown. A link that fails to load is **hidden** (see states). No placeholder art, no broken-image icon.
- Video rule (owner approved §9.4; Exhibit only): native inline `<video controls playsinline preload="metadata" poster="<cover>">`, direct `.mp4`/`.webm` file only; no YouTube/Vimeo embeds. Browser controls only: no custom play button, no invented duration caption (captions are `Intro video` on the project page and `Demo` on the buy page). Broken video hides the whole video block and its caption/heading.
- Media does not change text content. Descriptions come from the offer description field.
- Accent — the one small adjustment inside a theme (owner follow-up 2026-12-24): each theme offers three pre-checked accents; only accent tokens change (plus focus on Exhibit and Index). Switching theme resets the accent to the new theme's default. No free colour picker, fonts, radii or layout controls. Error colour (`--error`) stays fixed per theme (the theme's default accent), not the chosen accent.

### 4.3 Contrast (computed with WCAG 2.x relative luminance — all pass)

| Pair | Slip | Exhibit | Index |
|---|---|---|---|
| ink on page bg | 16.43 | 16.95 | 16.68 |
| ink on surface | 17.90 | 15.50 | 18.59 |
| ink2 on bg / surface | 10.47 | 11.79 | 10.05 / 11.20 |
| muted on bg | 5.35 | 6.54 | 5.35 |
| muted on surface / surface-2 | 5.83 | 5.98 / 5.43 | 5.96 / 5.64 |
| on-accent on accent | 5.86 | 10.44 | 6.50 |
| accent on bg / surface | 5.38 | 11.03 / 10.09 | 5.84 / 6.50 |
| placeholder = muted on input bg | 5.35 | 5.43 | 5.64 |
| input border vs input bg | ink 16.43 | muted 5.43 | muted 5.64 |
| accent options: on-accent on accent (hover) | Pine 7.80 (10.48); Navy 9.38 (11.78) | Sky 10.71 (12.63); Lime 12.59 (13.68) | Green 6.59 (9.08); Plum 7.74 (10.00) |
| accent options: accent on surface / surface-2 / bg | Pine 7.80 / — / 7.17; Navy 9.38 / — / 8.61 | Sky 9.79 / 8.90 / 10.71; Lime 13.23 / 12.02 / 14.46 | Green 6.59 / 6.24 / 5.92; Plum 7.74 / 7.32 / 6.95 |
| option focus ring vs surface / bg | — | Sky 9.79 / 10.71; Lime 13.23 / 14.46 | Green 6.59 / 5.92; Plum 7.74 / 6.95 |

All text ≥4.5:1; UI boundaries and focus ≥3:1. Disabled button uses muted text on transparent background with a dashed rule; it is non-interactive and reads as unavailable by its label plus the notice above it.

### 4.4 Responsive and layout rules (measured, not guessed)

- Tested at 1280, 390 and 320 CSS px. No horizontal overflow at any of them (`scrollWidth == clientWidth` at 390 and 320 on every page).
- Breakpoints: Slip 560px, Exhibit 760px, Index 720px.
- Exhibit and Index sticky buy boxes only above their breakpoints; below, the box sits after the intro block, before the gallery/video.
- No viewport-height units on heroes: Exhibit hero heights are minimum heights in px (600/480px project, 520/440px buy) so the layout is stable with mobile browser bars. The only `vh`/`dvh` use is the sticky buy box max-height.
- Tap targets: buttons 52px high, inputs 48px high; back links, footer links and disclosure summaries have a minimum height of 24px (inline-flex, centred); whole offer row/card is the link.
- Typography: body ≥14px; body copy 15–17px; fine print and seller line 12.5–13px; mono meta/eyebrows ≥11px uppercase; the `Unavailable` tag 10.5px mono uppercase; numbers use tabular figures where aligned right.

---

## 5. States (buyer side)

Rendered in `states.html` (drawn in Slip; Exhibit and Index show the same states and words in their own layout).

| State | What the buyer sees | Rules |
|---|---|---|
| Empty project (live, no live offers) | Project page with cover, title; section head `0 offers`; line `No offers yet. Check back soon.` | No disabled rows, no fake offers; footer stays with `Sold by <seller>` and `Recover purchase` |
| Project not available (sandbox, archived, unknown id, deleted) | Top bar with seller name if known; `This page is not available.` + `The seller may have closed it, or the link is wrong. Check the link you were given.` | One page for all causes. No error code, no hint which cause. Sandbox and archived pages never load buyer content or media |
| Unavailable offer in list (offer paused) | Row stays in place, **not** a link; `Unavailable` outlined tag under meta; price muted; right meta `Paused` | Item stays counted in `N offers`; keyboard skips the row |
| Paused offer buy page | Cover, seller, title, description, gallery, price, credits, validity stay; buy form replaced by notice `Not available right now` + `This offer is paused by the seller. Check back later or ask <seller>.`; button disabled, label `Not available`; fine print stays | Email field hidden; no coupon link; old buy links reach this page, not a dead end. If the offer pauses while a buy page is already loaded, Buy now is refused by the server and the page reloads into this state; if removed, into the removed state |
| Offer removed / unknown buy link | Back bar; `This offer is no longer sold.` + `It was removed by the seller. Other offers are on the project page.` + `← See <project name>` | Falls back to project page, not the generic project-not-available page when project is live |
| Missing or broken media | Slot removed; page closes up | Missing mark → seller name stays. Missing cover on project → title starts the block. Broken gallery images → remaining tiles only (`grid` keeps its columns; 3 of 4 → 3 tiles). Broken video → video block and its label hidden. Broken offer cover on buy page → title block on theme background. Broken cover in Exhibit hero → hero keeps its minimum height and gradient background with title |
| Email error | After Buy now with non-empty invalid email: text under input `Check that email address.` in the fixed theme error colour `--error` (the theme's default accent; never the chosen accent option), input gets `--error` border + `aria-invalid="true"`, focus returns to input | Not shown while typing; never shown when email empty; buying blocked only until fixed or cleared; form has `novalidate` |
| Success / recovery | Existing purchase flow (code + link) — out of scope for this direction; buy button uses existing behaviour | — |

Other behaviour rules:
- Back link on the buy page returns to the project page (`← <project name>`), never `history.back()`.
- `Recover purchase` is present in every top bar and footer that has it today.
- All external links to checkout keep the existing global buy link behaviour; one buy link id per item remains.
- Keyboard order = visual order. Sticky elements must not cover the focused element (top offset 24px); a sticky buy box taller than the viewport scrolls inside itself (`max-height: calc(100vh − 48px)`), never hides its own bottom.
- `prefers-reduced-motion: reduce` turns off theme hover motion and transitions.

---

## 6. Creator edit side (functional rules)

Rendered in `edit.html` — a fields-and-behaviour sketch only (plain styling). When built, both surfaces are console pages under the dashboard and follow the console design system (`design/design-system.md`): rail, band, trail, paper rows, console buttons and sheets. The three buyer themes dress buyer pages only; they never style console pages, and no Hummingbird console styling is copied into the buyer mockups. The sketch uses neutral ink and grey only: its selected and focus marks are ink, its error example uses console rust `#8f3206`, and it borrows no palette or font from the buyer themes or any other design. When built, console tokens apply: orange primary action, 2px ink focus ring at 3px offset (cream on dark decks), rust `.note.err`.

Placement: the console has one project per account. Project settings are the **Setup → Project** index (topics Name, Payment, Offer options, Archive; each topic is its own page at `/setup/project/<topic>` with trail `← Back · Setup / Project / <Topic>`). Two surfaces:

1. **Setup → Project → Marketplace** (new topic row on the index; page `/setup/project/marketplace`): Project link (read-only URL + Copy + Open) · Theme (three preview cards as radios; a live note of which slots the chosen theme shows) · Accent (three swatch radios offered by the chosen theme: Slip Rust default / Pine / Navy, Exhibit Amber default / Sky / Lime, Index Cobalt default / Green / Plum; switching theme resets accent to the new theme's default) · Project media rows: Mark image link, Cover image link, Intro video link (marked “Not shown in this theme” when hidden) · inline error example and helper copy · Save/Cancel appear when changed.
2. **Offers → <offer> → Edit sheet → Media** (inside the existing `Offer / Edit` sheet, replacing the Layout picker, Icon URL, Hero URL and Gallery URLs fields): Cover image link, Video link, Gallery image links (list rows, Add, Remove; max 6 stored, theme shows 4 or 6) · read-only context line `Page theme: <name> · Set in Setup → Project → Marketplace`.

Rules:
- Only `https://` URLs. Inline error `Enter an HTTPS URL.` on blur or Save, field marked red, `aria-invalid`, links to the message. Empty is valid (slot hidden).
- Values survive theme switches; unused slots are kept with a quiet tag, never deleted. Accent resets to the new theme's default on a theme switch (it belongs to the theme).
- Small adjustments only (owner 2026-12-24): no free colour picker, hex entry, fonts, radii or layout controls. The only adjustment is Accent from the theme's three checked options; nothing creator-supplied is stored.
- Save is all-or-nothing for the page; Cancel restores last saved values; “Unsaved changes” / “Saved” status line is visible, not a toast-only.
- Saving a theme change updates all buyer pages on next request; no cache-bust action for the creator.
- Helper copy states: “We do not host images or video. Paste a link to your own file. A link that fails to load is hidden from buyers.”
- Offer order on the storefront = order in the Offers list. No drag-reorder in this feature (question for later if requested).
- Live offers appear; a paused offer stays listed, marked unavailable, with its buy page closed. A sandbox or archived project has no public page. The project link is fixed after first publish.
- Old fields: the existing per-offer `classic/split/poster` layout choice, `icon_url`, `hero_url`, `gallery_urls` are superseded by theme + the new slots. Migration recommendation: `hero_url` → offer cover; `icon_url` → offer cover fallback if hero empty (and project mark if project has none); `gallery_urls` (up to 5) → gallery as-is (all kept; themes display their limit, stored max 6); the `layout` value is dropped. No buyer-visible page changes until the storefront launches.

---

## 7. How it fits the product

- **Buy link / checkout**: unchanged. Offer pages keep the same buy form, price, credits and validity facts, endpoint docs link and recover-purchase entry. The storefront adds an entry point above it, not a new checkout.
- **Existing console / offer pages**: data comes from today's project and offer records; the only new stored data is `theme` (project-level enum), project mark/cover/intro-video URLs, and per-offer cover/video/gallery URL lists.
- **Existing per-offer old media fields**: replaced by the new slots (see §6 migration). Until the storefront ships, old offer pages keep working as today.
- **Spec N13 / N6**: see §1 and §9.1. No discovery surface is added: no directory, search listing, or marketplace index page. The project page is unlisted and link-only, and the buy link remains the per-item identifier for checkout.

---

## 8. Verification evidence

- Rendered in headless Chrome (Google Fonts loaded) at 1280, 390 and 320; 2000 checked for long lines. All pages report `scrollWidth == clientWidth` at 320, 390, 1280 and 2000. Long-string stress at 320 and 390 (unbroken titles, names, meta, URLs in every text slot) also reports `scrollWidth == clientWidth` with no element past the viewport.
- Sticky buy box checked at 1280×400: `max-height: 352px`, `overflow-y: auto`, content scrolls inside; static at 390. Edit sketch radios show a 2px ink focus outline on the card; the console ring when built is 2px ink at 3px offset (cream on dark decks). Native video elements have controls and the cover as poster; no custom play button.
- Independent review round run 2026-12-24 before lock; findings fixed (video mockup, mark slot, paused state, edit focus/copy, missing-media rules, padding, tap targets, long strings, sticky height) and all evidence re-shot after the fixes.
- Screenshots: `evidence/{home,buy}-{slip,exhibit,index}-{1280,390}.png`, plus `evidence/{directions,edit,states}-1280.png`; re-shot after the legacy cleanup (directions 1280×2005, edit 1280×3029, states 1280×2877).
- Contrast values in §4.3 computed from the token hex values with the WCAG relative-luminance formula; error and accent option contrast in `design-system.md`.
- Accent options: computed token values checked for all nine options and the defaults (headless Chrome); `--error` stays fixed per theme; edit sketch fits at 320, 390, 1280 and 2000; variant screenshots reviewed: `evidence/buy-slip-acc-pine-1280.png`, `evidence/buy-exhibit-acc-sky-1280.png`, `evidence/buy-index-acc-plum-1280.png`.
- Legacy check (owner follow-up 2026-12-24): every file checked against the console kit tokens (`design/tokens.css`) and its fonts. No console colour, texture, font or `--hb-` token appears in the buyer pages or `themes.css`. The sketch and the concept board use neutral ink/grey only; the earlier cobalt `#1f5eff` and yellow `#ffcf70` are removed, and the console mono font IBM Plex Mono is replaced by JetBrains Mono in all three themes. The old offer fields (`layout` classic/split/poster, `icon_url`, `hero_url`, `gallery_urls`) appear only in the migration and decision record, never in a mockup.
- Files are static HTML/CSS mockups with generated abstract SVG sample art in `media/` (not product assets).

---

## 9. Owner decisions (answered 2026-12-24 — all recommendations accepted)

1. **Spec conflict — per-project page vs locked N13/N6.** Accepted: one **unlisted** storefront page per project, reached only by its link, no discovery, no listing, existing buy link unchanged; re-open the spec to record it.
2. **Project link format.** Accepted: **random public id** (`hmb.sh/p/7Kq2mR`); no squatting, no rename breaks, no name moderation.
3. **Theme set.** Accepted: these three themes — **Slip (default), Exhibit, Index** — no custom colours, fonts or layout.
4. **Video handling.** Accepted: native inline `<video>` from a direct `.mp4`/`.webm` URL, poster = cover, hidden if broken, Exhibit only; no YouTube/Vimeo embeds.
5. **Old per-offer media.** Accepted: replace the existing offer `classic/split/poster` layout choice and `icon_url` / `hero_url` / `gallery_urls` fields with the theme + cover/video/gallery links and migrate values as in §6.
6. **Customization (follow-up, answered 2026-12-24).** Accepted: no free customization; small adjustments inside the presets only — one Accent choice per theme (three pre-checked colours each), §4.2 and §6.

Smaller items recorded for build (not blocking): the `Unavailable` row is shown for paused offers; how other unsellable offer states reuse it is a build detail; the project link id is minted at first publish; gallery stores up to 6 links for every offer, themes display 4 (Slip, Index) or 6 (Exhibit).
