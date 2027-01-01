---
name: style-drift
description: Restyle a Shoresh screen onto the design tokens and keep the style check passing. Use when npm run lint fails with "Style check failed", when a stylesheet or template has a raw size, colour, gap, corner or shadow, or when a file is to come off the still-to-restyle list.
---

# Keep a screen on the tokens

The check is `scripts/style-drift.js` (run by `npm run lint`; alone: `npm run check:style`). Its lists
are in `scripts/style-drift-lists.json`. The look to match is Generated Schedule
(`scheduleBar`, `scheduleGrid`, `generatedSchedule`, `schedules`) and `lwc/tokens/tokens.css`.

1. Run `node scripts/style-drift.js`. Each failure names the file, line, kind and value.
2. The failure names the tokens for each kind. Choose by what the same job is called in Generated
   Schedule, not by the nearest number.
3. If no token fits, stop and tell Greg before adding one.
4. A print sheet's black and points may be an "exception" in the lists: one entry per value, with its
   reason, and its `Limit loosened:` line.
5. Run `npx sfdx-lwc-jest -- --maxWorkers=2` on the screen's own tests, then look at the screen at
   1440 and 768 wide, beside Generated Schedule. Desktop only, no phones (Greg, 2026-11-10, 2026-12-30); 768 is the narrowest.

What the check does not see: widths, heights, minimum and maximum sizes, line heights, border widths,
`z-index`, animation times, a transform's nudge, and layout (overlap, cut words, a message that
moves the grid, a Salesforce button where we have our own). A green run does not mean the screen
looks right: step 5 is not optional.
