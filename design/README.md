<!-- design:locked:da7ba99 2026-12-10 -->
# Hummingbird design kit (v3)

- `design/` is the only design in this repository. It replaces every earlier design.
- Read `design/design-system.md` first. It is the frozen input. The kit pages are evidence; the design system wins when they disagree.
- Do not look for or create `v1`, `v2`, `current` or other versioned design folders, and do not keep copies of a design.
- Earlier design documents were retired and removed; git history holds them. Do not restore one.

Locked with `design-system.md` and `ux.md` on 2026-12-10.
This folder holds the two locked documents and the parts they name, ready to use: tokens, CSS,
an icon set, nine page mocks and a sheet of components.

## What is here

- `design-system.md` — the frozen direction: paper, ink, glass, type, layout, components and states.
- `ux.md` — the console UX: three places, the pages, navigation, terms and icons.
- `tokens.css` — every colour, radius, font weight and the motion value. No value outside `design-system.md` belongs here.
- `components.css` — the frame, header, rail, trail, list, glass pane, index and section rows, text actions, control, steps, icons, and the 620 breakpoint.
- `icons.svg` — the sprite. 20 symbols, one per term in the map in `ux.md`.
- `app-icon.svg` — the app mark: a hummingbird engraved on a warm glass tile, drawn in the kit palette. `app-icon-maskable.svg` is the same mark full bleed for masked icons; PNG exports are `app-icon-16.png`, `app-icon-32.png`, `app-icon-180.png`, `app-icon-192.png`, `app-icon-512.png` and `app-icon-maskable-512.png`.
- `sales.html`, `offers.html`, `offer.html`, `setup.html`, `project.html`, `your-service.html`, `payments.html`, `server-keys.html`, `activity.html` — one file per page, each linking the two stylesheets and inlining the sprite so a `file://` preview works.
- `index.html` — the pack: page links, palette, type.
- `components.html` — every part, drawn at 900 px, with its class names.
- `icons.html` — all 20 terms on one sheet.
- `doc.css` — styles for the three documentation pages only. Not part of the product.

Open `index.html` in a browser to see the pack.

## How to use it

- A page is a `.frame` on a `.hb-page`; inside it, the header (`.f-top`), then `.f-body` with `.f-rail` and `.f-main`.
- Sizes are container units (`cqw`) and scale with the frame. Do not add pixel sizes inside the frame; use the values here.
- Every colour comes from `tokens.css`. Do not write a hex value into a page.
- An icon is `<svg class="ic ic-16"><use href="#i-sales"/></svg>` against the inlined sprite, always beside its word. Never alone, never instead of the word.
- One term, one icon. A term that is not in `ux.md` gets no icon until that map changes.

## Rules that hold across the pack

- Three places: Sales, Offers, Setup. No fourth.
- One glass pane per page at most, and it holds the live object a person acts on.
- A trail is one level: place as a link, faint slash, page in ink. It is the way back.
- Read pages never edit setup; setup pages never show live data.
- Only what `docs/spec.md` has. No invented content, states or numbers.

## Verification

- Reviewed 2026-12-10 in the Orca browser at 940 wide and at 390 wide, every page.
- The owner approved the split, the trail and the icon map on 2026-12-10.
- The shapes were redrawn on 2026-12-11 as old objects; the term map and the sizes are fixed.
- The app icon was drawn on 2026-12-11 as an engraved glass tile, at 16, 32, 180, 192 and 512, with a maskable 512.
