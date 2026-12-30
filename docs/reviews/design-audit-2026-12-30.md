# Design audit, 2026-12-30

_Reviewed in one pass instead of two independent reviews, because this round allowed at most two
helpers and the design judgement had to stay with one reviewer._

Tool: Impeccable **4.13.22** (npm `impeccable`, Apache-2.0, official repository `pbakaus/impeccable`,
tag `skill-v4.13.22`, commit `0e1a11e3f501388468b5d9949534f95a45dbb554`; engine 0.1.57, sha256
`3ce4718b…5cf`, checked). It was installed only in this worktree, ran with no internet beyond this
computer, and made no account. Its design hook and `live` were not used. Measured against: ADR 0015
(the design system), the wiki design guide, and the desktop screens. Code at `2128b33f9`. Pictures
come from CI's screen walks of that commit, with synthetic camps only.

## Verdict

The product looks calm, consistent and trustworthy on a laptop. The week schedule, seat bars,
delete and publish dialogs, and the import column mapping are good work and don't need changing.
The real problems are in three places: **phone widths for setup**, **two moments where the
screen says something misleading** (an import that sounds finished before it is, and a republish
list nobody can read), and **small polish that adds up** (capitals, alignment, long repetitive
lists). None of this needs a redesign. All of it fits inside the decided look.

## Impeccable's scores (its opinion, not ours)

| Check                                          | Score       | Band                                                     |
| ---------------------------------------------- | ----------- | -------------------------------------------------------- |
| Critique: Nielsen's 10 heuristics              | 29 / 40     | Acceptable (held to Acceptable by the P1 problems below) |
| Audit: accessibility                           | 3 / 4       |                                                          |
| Audit: performance                             | 3 / 4       | 2.1 MB script (not measured further)                     |
| Audit: theming (follows its own design system) | 4 / 4       |                                                          |
| Audit: phone and touch                         | 1 / 4       | setup tables, side panel, 24px targets                   |
| Audit: implementation integrity                | 3 / 4       |                                                          |
| **Audit total**                                | **14 / 20** | Good                                                     |

The rule-based scanner (`detect`) found 81 items in the Salesforce screens' source. After checking
each one, **11 are real** (problems 7 and 8 below). 2 came from a test file. The other 68 were
colour warnings: 50 are because the scanner reads markup without its styles, and the rest are tints
of the decided colours. The scanner could not open rendered pages with content: it stops on the
built-in page parts that Lightning screens use (`Disallowed method "getElementById" on ShadowRoot`).
So the rendered screens were judged from pictures instead.

## Already good (keep)

- **Week schedule:** clear tiles, calm colour, the forest highlight only where a choice is.
- **Seat bars and "12 of 12"** on Elective Seats: you can see fullness at a glance.
- **Delete Season:** names the season, counts what goes with it, red button.
- **Publish menu and first publish:** names what is short and still lets the director publish.
- **Import column mapping:** shows the director's own sheet with a worked example row.
- **Error pages:** "Your camp didn't open / Check your connection / Reload" is plain and useful.
- **Copy Season:** "Comes Along / Stays" chips explain themselves without words.
- **High contrast** holds together.

## Problems, worst first

Size: S = under a day, M = a few days. Owner: the area whose code it lives in. No session holds
these today unless named.

### 1. On a phone, setup's side panel squeezes the form to a strip (P1, M)

![Archery's details on a phone](design-audit-2026-12-30/setup-activity-details-390.jpg)

**Screen:** Activities and Electives, details panel at phone width. **What goes wrong:** the panel
takes about 175px. The row it belongs to is cut off behind it, and labels wrap word by word.
A director editing on the field can't see which activity they are changing. **Fix:** at phone
width, open details as a full-width page with a back arrow, the same way the phone menus already
work. **Shared cause with 2.**

### 2. On a phone, setup tables cut off sideways (P1, M)

![Activities table on a phone](design-audit-2026-12-30/setup-activities-390.jpg)

**Screens:** Activities, Electives, Programs. **What goes wrong:** columns run off the right edge
with no sign there is more, buttons like "Add Activity" are cut, and stray dividers show. Programs
loses Sat and Sun. **Fix:** at phone width, show each row as a stacked card (name, then its key
facts). Do this in one shared table part (`editableTable`) so every setup screen gets it.

### 3. Choices import says "Imported" before anything is imported (P1, S)

![Step 3 of Import Choices](design-audit-2026-12-30/choices-medium-3-what-comes-in.jpg)

**Screen:** Import Choices, step 3 of 3, before Import is pressed. **What goes wrong:** it reads
"Imported into "Chugim · Week 1" again" and "Added: Photo Club". A director can close it believing
it is saved. **Fix:** future tense until Import is pressed ("Goes into…", "Adds Photo Club"). The
same check belongs on every import's last step. **Shared cause:** wording that says done before it is.

### 4. Publishing again lists 113 changes one by one (P1, S)

![Publish Week 1 again](design-audit-2026-12-30/medium-4-publish-preview.jpg)

**Screen:** Publish, second time. **What goes wrong:** no person can check 113 lines in a pop-up,
so the list gets skipped and serves nobody. **Fix:** summarise by day and bunk ("Day 1: 25 changes
in 10 bunks"). Show the first few lines plus "…and 98 more", which first publish already does.

### 5. A week that fails to open shows only small red words (P2, S)

![Week couldn't be opened](design-audit-2026-12-30/16-not-explained.jpg)

**Screen:** week schedule, load failure. **What goes wrong:** "Week 1 couldn't be opened. Try
again." sits in the bar over an empty page, with no button. **Fix:** use the same empty-page layout
as "Your camp didn't open", with a Try Again button. (The missing support code is deliberate in
the preview.)

### 6. Phone bars crowd the edges, and touch targets are small (P2, S)

![Week on a phone](design-audit-2026-12-30/bunks-in-view-generated-390.jpg)

**Screens:** week, special days and their bars at phone width. **What goes wrong:** Publish is about
24px tall (the accessibility minimum is 24, and 44 is comfortable on a phone). "Download" and
"Saved" nearly touch the frame, and menu rows are about 24px tall. **Fix:** at phone width, give
controls at least 40px of height and keep a margin from the edges. This is one shared style change.

### 7. Capitals break the decided rule in several places (P2, S)

The design guide says headings, buttons and labels Capitalize Each Word. Some don't: activity
details ("Bunks together", "Same division", "Early in the week", "How many", "Who can do it",
"Who leads it"), special days ("New time block"), Copy Season ("Copy season", "New season",
"First day"), and the choices import buttons ("That's right", "Different campers"). **Fix:** one
sweep, plus a check that catches it next time.

### 8. Small misalignments and leftover styles (P3, S)

Table headers sit 5–8px off from their values (Activities: Sessions, Activity, Location). The file
name sits about 4px above the title on Import Last Year. Tile names are cut ("Color Wa…") when a
second line is free. The scanner found side-stripe borders (`editableTable.css` lines 180/184/198/
202, `listImport.css` 394/398) and corner sizes off the decided 12/8 (`electiveSeats.css` 229,
`importScreen.css` 341, `listImport.css` 250, `scheduleGrid.css` 525/649).

### 9. Long, repetitive lists (P3, M)

![What Shoresh Has Learned](design-audit-2026-12-30/41-learned-rows.jpg)

**Screens:** Settings › What Shoresh Has Learned shows "Nothing learned yet" above a dozen rules.
Build's Why list shows 10 lines, six of them the same Nature Walk problem. **What goes wrong:** the
one thing that matters is buried, and the screen explains machinery. **Fix:** group repeats into one
line with a count, and keep built-in rules folded away. This is the guide's own principle that a
screen needing words to explain itself needs a better design.

### 10. Smaller items (P3, S each)

- The left menu is cut off at 1440×900 (Settings is half hidden; see the bottom of the picture in
  problem 3).
- Special days has four near-identical controls: "+ Time Block", "+ Station", "Time Blocks ▾",
  "Stations ▾".
- Import Last Year's answer choices look like plain words, not buttons.
- "The list could not be downloaded Try again." is missing a full stop.
- The season edit form opens inside the narrow left menu, so its labels wrap to three lines.

## Checked and not a problem (decided)

- The dot only marks "changed since" on Publish and Finalize (design guide).
- Nothing on the grid marks hand edits (decided).
- The empty-state tent and dot field (ADR 0015).
- Sage-greige colours and the forest highlight (ADR 0015).
- A saved version looks like the live week, but the drop-down names it clearly. That was a minor
  worry, not a problem.

## Follow-up for the docs

The wiki design guide still lists the earlier navy palette as frozen, but ADR 0015 replaced it
with sage-greige and forest. The guide should be updated to match (this audit doesn't edit the wiki).

## Not seen

- **Salesforce screens inside Salesforce:** not opened (the test org was off-limits). Judged from
  the same components in the browser app.
- **Rendered page scans by Impeccable:** blocked by the page structure (see above). Pictures were
  used instead.
- **The printed page itself**, and **real phones** (only phone-width pictures).
- **Screen readers and keyboard-only use:** not tested by hand.
- **Speed on a slow connection:** not measured.
- **The live preview site:** not used. Everything came from a local build and CI pictures of the same
  commit.
