<!-- design:locked:4d7fdff 2026-12-11 -->
# Hummingbird design kit (v3.1 rally)

- `design/` is the only design in this repository. It replaces every earlier design.
- Read `design/design-system.md` first. It is the frozen input. The kit pages are evidence; the design system wins when they disagree.
- Do not look for or create `v1`, `v2`, `current` or other versioned design folders, and do not keep copies of a design.
- Earlier design documents were retired and removed; git history holds them. Do not restore one.

Locked with `design-system.md` and `ux.md` on 2026-12-11.
This folder holds the two locked documents and the parts they name, ready to use: tokens, CSS,
an icon set, nine page mocks, three documentation pages and a sheet of components.

## What is here

- `design-system.md` — the frozen direction: charcoal, cream and orange; Anton and Barlow; the grid, route and blueprint textures; the band, panes and stamps.
- `ux.md` — the console UX: three places, the pages, navigation, terms and icons.
- `tokens.css` — every colour, type family, layout value and the motion value. No value outside `design-system.md` belongs here.
- `components.css` — the frame, header, rail, trail, orange band, alert strip, table, live pane, offer head, index and section rows, actions, steps, icons, and the 620 breakpoint.
- `icons.svg` — the sprite. 20 symbols, one per term in the map in `ux.md`.
- `app-icon.svg` — the app mark: a cream hummingbird on an orange period badge, on a charcoal grid tile, with a ring, four ticks and engraved depth. `app-icon-maskable.svg` is the same emblem full bleed for masked icons; PNG exports are `app-icon-16.png`, `app-icon-32.png`, `app-icon-180.png`, `app-icon-192.png`, `app-icon-512.png` and `app-icon-maskable-512.png`.
- `sales.html`, `offers.html`, `offer.html`, `setup.html`, `project.html`, `your-service.html`, `payments.html`, `server-keys.html`, `activity.html` — one file per page, each linking the two stylesheets and inlining the sprite so a `file://` preview works.
- `mock-sales.html` — the proposed login landing: returning and new creator, two states on one page. It uses the kit's tokens and components; it is a mock, not a locked page.
- `mock-offers.html` — the Offers concept: the index, one live offer, and a plan sheet with a version-change confirm over Plans. Same kit; a mock, not a locked page.
- `mock-setup.html` — the Setup concept: the index, self-service Payments, and Project. Same kit; a mock, not a locked page.
- `index.html` — the pack: page links, palette, type.
- `components.html` — every part, drawn at 900 px, with its class names.
- `icons.html` — all 20 terms and the app icon on one sheet.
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
- One live pane per page at most, and it holds the live object a person acts on.
- A trail is one level: place as a link, faint slash, page in ink. It is the way back.
- Read pages never edit setup; setup pages never show live data.
- Only what `docs/spec.md` has. No invented content, states or numbers.
- Orange is for the current place, the primary action and the thing that needs a person. It is never small body text on paper.

## Verification

- Restyled as the rally language on 2026-12-11, from the owner-picked Avixo exploration; the structure in `ux.md` is unchanged.
- Rendered at 1440 and 390 on 2026-12-11, every page. Screenshots are in `docs/evidence/design-kit-rally/`.
- The term map and icon sizes were kept; no icon changed in the restyle.
- The app icon was redrawn on 2026-12-11 as the period badge, exported at 16, 32, 180, 192 and 512 with a maskable 512; the before-and-after sheet is in `docs/evidence/design-kit-rally/`.
