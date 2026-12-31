---
name: style-drift
description: Restyle a Shoresh screen onto the design tokens and keep the style check passing. Use when npm run lint fails with "Style check failed", when a stylesheet or template has a raw size, colour, gap, corner or shadow, or when a file is to come off the still-to-restyle list.
---

# Keep a screen on the tokens

The check is `scripts/style-drift.js` (run by `npm run lint`; alone: `npm run check:style`). Its lists
are in `scripts/style-drift-lists.json`. The look to match is Generated Schedule
(`scheduleBar`, `scheduleGrid`, `generatedSchedule`, `schedules`) and `lwc/tokens/tokens.css`.

1. Run `node scripts/style-drift.js`. Each failure names the file, line, kind and value.
2. For each value, find what the same job is called in Generated Schedule, not the nearest number:
   - a gap inside a group: `--scheduler-space-in-group`; between cells or rows:
     `--scheduler-space-cell-gap`; inside a zone: `--scheduler-space-pad`; an item's side padding:
     `--scheduler-space-control-x`; otherwise the steps `--scheduler-s1` to `s6`;
   - words: `--scheduler-font-size` (13px), a title `--scheduler-font-size-title`, a small label
     `--scheduler-font-size-label` (the mono is for times and section labels only);
   - colours: `--scheduler-text-1` and `-2`, `--scheduler-color-highlight` (never the old navy),
     `--scheduler-edge` and `--scheduler-rule` for lines, the surfaces for backgrounds;
   - corners: `--scheduler-radius` (an item), `--scheduler-radius-piece` (a piece);
   - shadows: `--scheduler-raise`, `--scheduler-well-in`, `--scheduler-pop-shadow`,
     `--scheduler-focus-ring`;
   - Salesforce's `--slds-*` hooks may be set to our tokens in `tokens.css`; never read their greys.
3. If no token fits, stop and tell Greg before adding one. Never add a value to the list or an exception
   to make the check pass.
4. When a file reaches zero, take it off "stillToRestyle". When a value is gone, take it off its file's list (`node scripts/style-drift.js --list` shows the list as it stands). A print
   sheet's black and points may be an "exception": one entry per value, with its reason.
5. Run `npx sfdx-lwc-jest -- --maxWorkers=2` on the screen's own tests, then look at the screen at
   1440 and 768 wide, beside Generated Schedule. Desktop only, no phones (Greg, 2026-11-10, 2026-12-30); 768 is the narrowest.

What the check does not see: widths, heights, minimum and maximum sizes, line heights, border widths,
`z-index`, animation times, a transform's nudge, and layout (overlap, cut words, a message that
moves the grid, a Salesforce button where we have our own). A green run does not mean the screen
looks right: step 5 is not optional.
