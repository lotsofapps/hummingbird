# Marketplace — buyer storefront design

- Buyer-facing storefront for one project: a project page, its offer list and offer buy pages, in six fixed themes (Slip default, Exhibit, Index, Pillow, Prompt, Stamp), each with three checked accent choices.
- Three closed toggles for all six themes: Offer list (cards | rows), Cover style (image | art | type), Gallery layout (grid | large). Bundled theme art (36 SVGs in `media/defaults/`) fills empty or failed covers; the typographic cover replaces a cover image when chosen.
- Fresh buyer-facing work, approved by the owner 2026-12-24 (item 427) and extended 2026-12-25 (items 436, 441). Buyer pages do not use the console kit, its tokens or its fonts as a reference. Creator settings are console pages under the dashboard — Setup → Project → Marketplace and the Offers → <offer> → Edit sheet — and use the console design (`design/design-system.md`); `edit.html` is a fields sketch only.
- Locked rulebook: `design-system.md` (first line carries the lock marker; rules win when a mockup disagrees). Direction and owner decisions: `direction.md` (§9 for 2026-12-24, §10 for 2026-12-25).
- Look artifacts: `home-{slip,exhibit,index,pillow,prompt,stamp}.html`, `buy-{slip,exhibit,index,pillow,prompt,stamp}.html`, `themes.css`, `covers.html` (bundled art and typographic covers), `options.html` (alternate Offer list and Gallery layout), `edit.html` (creator side, functional sketch), `states.html`, `directions.html`.
- `media/defaults/` holds the 36 bundled theme SVGs (cover, offer-1..4, mark per theme); `media/samples/` holds 12 mockup-only gallery tiles (not defaults). All are generated abstract SVG art, not product assets.
- Evidence: `evidence/` screenshots at 1280 and 390 for the 12 buyer pages; `covers`, `options`, `edit`, `states`, `directions` at 1280; `contrast.txt` (output of `node check-contrast.mjs` from this folder: six themes, 18 accent options, six error colours, all checks pass).
- Spec note: locked `docs/spec.md` still records the old three-theme contract; its text update is tracked on item 441 and not part of the design PR.

Open `directions.html` for the concept board, or any buyer page directly in a browser.
