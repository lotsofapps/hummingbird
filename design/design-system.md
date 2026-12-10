<!-- design:locked:da7ba99 2026-12-10 -->
# Hummingbird design system (v3)

Status: locked 2026-12-10. This file replaces the earlier design-system-v2 direction, which is retired; git history holds it.
Locked pages built in this system: the buyer access page and `ux.md` (the console). The console parts are implemented as a kit in this folder; `README.md` lists what is there.
Guide this follows: https://hummingbird-design-guide-k77l.pages.grok.bot/

## What this document covers

- The style: paper, ink, glass, type, spacing, motion. These are decided and can be used by any page.
- The buyer access page, which is designed and locked.
- The console parts the UX doc names: the rail, the index and section rows, text actions, the trail and the icons.
- N/A: Handovers, Account. They are not redesigned in v3; their content and layout stay with v2 until each gets its own page design. Do not invent them here.

## Principles

- One whole style per page. No mixing paper and cartoon, no plucking pieces from different designs.
- Everything that decorates must mean something about what the page shows.
- Contrast comes from weight and line, not from extra colour. One warm family.
- Only what the spec has. No invented content, no invented states.
- Be bolder: a page should be judged by looking at it, not by small nudges.
- Motion is functional and restrained: focus and feedback only.

## Colour

- Paper `#fbf8f1` — the page ground. Very light warm, fixed; no dark theme in v3.
- Ink `#120d07` — the big number and the page's strongest text.
- Ink 2 `#3a3226` — the unit word under the number.
- Ink 3 `#4a4132` — secondary sentences.
- Ink strong `#241e15` — the emphasised word inside a sentence.
- Label `#5f5443` — the product word and quiet labels on paper.
- Sheet `#eee7d7` — the quiet sheet that sits behind a glass pane.
- Pane `rgba(62,56,44,.74)` → `rgba(26,23,18,.93)` on a 158° gradient, plus a white 10% sheen fading by 42%.
- Pane ink `#fdfaf1`; pane label `rgba(244,239,227,.72)`; pane note `rgba(244,239,227,.68)`.
- Control fill `#f7f2e5`, control ink `#1b1610`.

## Glass

- Glass is one pane that sits in front of the page, never a full-page treatment.
- What makes it read as glass: a bright top edge (`rgba(255,255,255,.32)`, `.55` on hover or focus), an inner top highlight, one soft shadow, and an optional quiet sheet behind it.
- No line inside the pane. Separate with space.
- No pattern, no flutes, no dots, no second pane, no tilt. Those were tried and rejected.
- The pane carries the thing the user came for. On the buyer page that is the access key.

## Type

- One family: Source Serif 4, weights 300, 400, 500, 600, plus italic.
- Sizes are container-relative (`cqw`) so a page scales as one piece. The same page reads at 960 and at 390 from the same rules.
- Reference sizes (buyer page): numeral 23 cqw at 960 and 42 cqw at 390; key 3.3 cqw and 5.6 cqw; body sentences 1.56 cqw and 3.3 cqw; labels 1.22 cqw and 3.1 cqw.
- The big number is weight 300 with tight tracking; sentences carry one emphasised word at 600; the unit word is italic.
- Sentence case for labels. No all-caps eyebrow, no letterspaced small caps.

## Layout

- Page padding: `7.6 cqw 7.4 cqw` at 960; `14 cqw 8.5 cqw 8 cqw` at 390.
- The buyer page reads on a diagonal: the number top left, the key pane bottom right, right-aligned to the margin.
- The pane is 56% of the content width at 960 and full width at 390.
- Console: one paper frame, at most 940 wide, padding `3.6 cqw 4.2 cqw 4.2 cqw`. A 16.5% rail and the content column, separated from the header by a hairline rule. At 620 and below, one column, the rail becomes a bottom bar.
- N/A: a split with a divider, a centred stack, a bottom quota, a framed page. Those layouts were tried and rejected.

## Components

- Brand word — once per page, top left, label colour.
- Big numeral — one per page, weight 300.
- Unit word — italic, directly under the numeral.
- Sentence — one fact per line, one word at 600 where the number matters.
- Glass pane — label row, content, control, note. Padding `2.7 cqw 3 cqw 2.8 cqw`; radius 2 cqw (4.4 cqw at 390).
- Primary control — filled pill, `#f7f2e5` on `#1b1610`, 600 weight; hover slightly brighter; focus ring 2 px with 3 px offset.
- Rail — three words, each with one icon beside it, beside the word and never instead of it. Desktop: left column, current page marked by a 2 px ink bar on the left. At 620 and below: bottom bar, icon stacked above the word, current page marked by a 2 px ink line on top.
- Index row — a name and one line of state in plain words, hairline separators, the whole row is the link. No chevrons, no arrows, no hover fill, no table header.
- Section row — a 19% label column and its value, hairline separators. This is what every small Setup page is made of.
- Text action — an underlined word at 600 weight with its icon, used outside the pane (`Replace`, `Remove`, `New item`, `Show`). Inside the pane, the primary control is the only filled control.
- Trail — `Place / Page` above the title. Place is a label-ink link, the slash is faint (`rgba(18,13,7,.32)`), the page is full ink. One level only; it never lists siblings.
- Icon — 24 grid, 1.5 stroke, round caps, no fill, `currentColor`. Sizes: 16 in the rail, 14 in a row or with an action, 12 inline. Idle at 70% ink, the current place at full ink. One term, one icon; the map is in `ux.md`.
- N/A: tabs, forms, modal sheets, charts. Not designed in v3.

## States

- Rest, hover or focus, and done. On the buyer page: the pane's top edge brightens on hover or focus; Copy shows `Copied` for 2 s, then returns.
- N/A: loading, error, empty. The buyer page has none in the spec.

## Accessibility

- Contrast at the paper: brand 7.0:1, unit 14.6:1, sentence 9.5:1, numeral 18:1.
- Key on the pane: about 14:1; pane label and note: about 5:1.
- Touch targets: 48 px minimum at 390.
- N/A: reduced motion — the only motion is a 200 ms colour change and a 2 s label swap.

## Verification

- A page is done when it is reviewed in screenshots at its named sizes, its contrast is measured, and the owner has approved it.
- The buyer access page met this on 2026-12-10 at 960 × 640 and 390 × 780.
- The console screens met this on 2026-12-10 at 940 and 390: Sales, Offers, Offer, Setup, Your service, Payments. The owner approved the split, the trail and the icon map.

## Open

- Locked by the owner on 2026-12-10 (`<!-- design:locked:da7ba99 2026-12-10 -->`).
- Handovers and Account stay with the archived v2 until each gets its own page design in v3.
- The icons may be redrawn before implementation; the term map and the sizes above are fixed.
- Change this file only by re-running the design task and overwriting the lock marker.
