# Sea trial — colour notes

Trial page: [`design/sales-sea.html`](../../../design/sales-sea.html), linked from the kit index under **Trials**.
Date: 2026-12-12. The kit (`sales.html`, `tokens.css`, `components.css`, `design-system.md`) is unchanged;
the palette is scoped to `.sea` inside the trial page.

The Sales structure, bands, panes and copy are identical. Only colour, the page-field gradient and the
band art colour differ. The sea page and the current Sales page are both 3022 px at 1280 and 3292 px at
390, so the layout did not move.

## Palette

| Sea token | Value | Replaces |
| --- | --- | --- |
| ground | `#030c15` | `--hb-ground` (charcoal ground) |
| pane / rail navy | `#041522` | `--hb-char` |
| raised navy | `#0a2739` | `--hb-char-2` |
| frame teal | `#0a2838` | `--hb-cream` (the frame surface) |
| open row / sheet teal | `#12465a` | `--hb-paper` |
| quiet fill teal | `#155066` | `--hb-cream-2` |
| cream type | `#eee7d7` | `--hb-ink` |
| secondary cream | `#c9d8d6` | `--hb-ink-2` |
| muted cream | `rgba(238,231,215,.68)` | `--hb-muted` |
| coral | `#d9543a` | `--hb-orange` |
| coral light | `#ff8f63` | `--hb-orange-2` |

The page field is one vertical gradient: `#030c15 0% → #072434 50% → #0d4a5c 100%`. The frame is a
dark translucent sheet (`rgba(10,34,48,.82)`) with the kit's grain at a stronger slope, so the gradient
shows through each frame. The coral area is the open sale's pane; every other coral use is a fill or a
mark, not a field.

## Contrast (WCAG 2.1, computed)

| Pair | Ratio |
| --- | --- |
| cream on frame, top / bottom | 13.83 / 12.28 |
| muted cream on frame, top / bottom | 7.01 / 6.40 |
| cream on band `#0d4155` | 8.95 |
| navy `#050f18` on coral | 4.85 |
| pane secondary `#071520` on coral | 4.64 |
| coral light on band | 4.92 |
| coral light on rail navy | 8.24 |
| cream on sheet teal | 8.32 |
| secondary cream on sheet teal | 6.97 |

## Hard spots and fixes

- **Coral as small text on teal fails.** `#d9543a` on the frame is 3.8:1. Coral is therefore a fill, a
  rule or a mark only; text on coral is navy.
- **`--hb-on-char-3` is used as text** by `.cap span` and the needs strip, although the kit calls it
  decoration. The trial raises it from .42 to .62 alpha so those lines pass.
- **`--hb-cream` becomes a surface token**, and the kit also uses it for the operator initials
  (`.f-who`). A scoped rule puts the initials back on cream ink.
- **Band art is redrawn**, not filtered: the Sales motif's ink lines become cream, and the start-clock
  mark becomes cream with a coral hand. The checkered flag and the family registration marks are not on
  the Sales page; the Sales mark still reads at 1280 and 390, so no alternative was needed.
- `--hb-orange` still drives the active rail block, the open row bar, the failed stamp and the pane.
  On those fills the label is navy, matching the kit's ink-on-orange rule.

## Evidence

- `1280-compare.png` — current Sales and the sea trial side by side, 1280 wide.
- `390-compare.png` — the same pair at 390.
- `1280-sales.png`, `1280-sales-sea.png`, `390-sales.png`, `390-sales-sea.png` — full-page singles.
- Captured with headless Chromium (Chrome for Testing 1217) at 1280×900 and 390×844, full page.
