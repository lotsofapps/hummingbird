# Dashboard

## Console loading and motion

These rules sit outside `design/design-system.md`; that locked document is unchanged.

- Disabled actions are muted. A working action keeps its label and adds a small spinning mark
  with `aria-busy`; status stays a word.
- Page loads use layout-shaped skeleton rows in `--hb-rule-soft` with a gentle pulse and a visible
  `Reading …` status word; a refresh keeps the existing data and shows `Updating…`. No new colour.
- Reduced motion: travel becomes a 120 ms crossfade; skeleton, status marks and busy spinners
  rest; layout does not move. The sign-in handoff still has no spinner.
