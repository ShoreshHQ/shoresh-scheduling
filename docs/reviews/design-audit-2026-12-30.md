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

The look follows the decided style closely: colours, type, spacing and calm. Where it falls short
is **craft and friendliness on the main working screens**. Each part has been built to work, but
the parts haven't been designed together so a director can see what to do next. The schedule
screen shows this most. Its tray of activities along the bottom is the clearest case, followed by
how problems are found and how setup rows look. All the fixes below fit inside the decided look.
This is a desktop product, so phone widths were not judged. The first pass's phone findings are
withdrawn.

## Desktop critique: the main screens (worst first)

### A. The schedule's bottom tray is unfriendly and unfinished (P1, M)

![Schedule with tray](design-audit-2026-12-30/filter-open-1440.jpg)

- **It looks like more schedule.** The tray's activity tiles are the same size, border and colour as
  the cells above it, and they sit on the same columns. Your eye reads them as a seventh row of the
  grid, not as a box of things you can pick up and drag in. The only thing that sets them apart is
  a thin line.
- **It doesn't say what it is.** There's no title (such as "Activities") and nothing that says
  "drag onto the grid". On the left sits a grey "Filter" box that looks like a label, not a place
  to type.
- **The tiles are mostly empty.** The name sits in the top-left corner and the rest of each tile is
  blank. In the grid, names are centred, so the two halves of one screen are set out differently.
  Long names are cut off ("Ropes Cou…") even though the tile has room to spare.
- **It tells you nothing useful.** A director dragging by hand wants to know which activities still
  need placing today and how many times each is used this week. The tiles show only names, in a
  fixed order. Chugim is the only one that shows a count ("3 electives").
- **It's easy to miss.** The tray only fills the leftover space under the grid. On a full day it
  drops below the bottom of the window, and on Manual Build it starts right after Lunch with blank
  space below (picture). There's no clear edge, background or fixed place for it.

![Manual build tray](design-audit-2026-12-30/bar-drag-medium-manual-before.jpg)

**Fix:** make it a real tray. Give it its own pale panel in a fixed place, with a small heading and
a proper search box. Use smaller tiles that look like chips (like the activity chips on Roots)
rather than cells. Centre the names and don't cut them off. Add a quiet "placed 3 of 5 this week"
on each, and sort what still needs placing first. The desktop's palette is the reference for how
it works. This changes the look only, not what it does.

### B. The week's problems sit in the Build menu: decided

Greg, 2026-12-30: designed to be hidden that way. Withdrawn.

### C. The toolbar is one long row of look-alike words (P2, S)

Week, days, the Daily/Bunk/Activity views, Build, Edit and Publish all sit in one line of grey words
of the same size. The only separators are thin bars. Which day you're on and which view you're in
use the same pale box, so "Day 1" and "Daily" look like the same kind of choice. **Fix:** make the
days a clear tab set, make the views a small segmented control, and keep only Build, Edit and
Publish as buttons.

### D. Setup's "Add" row looks like real data (P2, S)

![Activities setup](design-audit-2026-12-30/setup-activities-1440.jpg)

At the end of each Activities group there's a dashed row that already shows "None · 1 – 1 ·
Everyone · Every Session · Add". It looks like an activity that's already been entered, and the
"Add" at the far right is pale and easy to miss. The times-per-week dots have no number, so
"3 of 5" has to be counted by eye. "No Sessions" on Woodshop is just bold text, though it means
the activity will never be scheduled. **Fix:** make the empty row show only "+ Add Activity" until
it's clicked, put the number beside the dots, and give "No Sessions" a gentle warning look.

### E. The side menu takes a fifth of the screen on every page (P2, M)

The left menu lists all 17 setup and schedule pages, each with a green tick, even while you're
working on the schedule. It takes about 210 px of the width the grid needs, so on a 1440 screen
with ten bunks the tiles get squeezed. When every row has a tick, the ticks stop meaning anything.
**Fix:** let the menu fold away on schedule screens. Show ticks only while setup is unfinished, or
mark only what still needs doing.

### F. Empty screens are mostly blank (P3, S)

![Special event start](design-audit-2026-12-30/special-start-1440.jpg)

A new Special Event shows a small tent, "No time blocks or stations yet", and two small text links
below the dotted area. The rest of the screen is empty. The two actions you need are the smallest
things on the page. **Fix:** put the two buttons inside the empty area, at a proper button size.

### G. Roots' "to do" cards look sketched (P3, S)

![Roots](design-audit-2026-12-30/roots-1440.jpg)

The four cards at the bottom of Roots are tilted, and their headers are cut off ("FIXED…",
"RECURRING…"). Each has a small brown dot (a second dot besides the decided one on
Publish/Finalize). The playful tilt is in the design guide, but the cut-off words and the dot are
not. **Fix:** let the header word fit, and use the decided warning style instead of the dot.

## Greg's answers on the first mock-ups (2026-12-30)

- **Activity tray:** a hard no. Finding A is withdrawn.
- **Toolbar combined into pickers:** a hard no. Three new designs are below.
- **Side menu:** make it collapsible to icons, and have it start collapsed on the schedule screens.
  This replaces finding E's fix.
- **Add row:** fine as it is, as long as it stretches to the same width and height as the rows
  above it. Finding D is narrowed to that.
- The first mock-ups used look-alike colours instead of the real tokens. They're replaced.

## Toolbar: spread what we have (Greg, 2026-12-30: approved)

Greg turned down the three redesigns: "i would rather just spread out what we have now to fill the
space". `mockups/toolbar.html` shows today's toolbar and the same controls, in the same order, with
the free width shared evenly between the groups (week · days · views · Build and Edit · Publish).
It uses a copy of `c/tokens` and the toolbar's own classes only. Impeccable 4.13.22 `detect` found
only Inter, which is decided (ADR 0015).

![Toolbar spread](design-audit-2026-12-30/mockups/toolbar.jpg)

## Side menu folded to icons

`mockups/menu.html` shows the schedule screen as it would open: the menu folded to icons (Roots;
Camp and Activities & Events, which open the full menu at that section; then each schedule screen),
with the approved spread toolbar. Hovering an icon shows its name, and the arrow at the foot opens
the full menu. Setup screens open with the menu full, as today. Same tokens and classes as the
toolbar. Impeccable `detect` found only Inter (decided).

![Folded menu](design-audit-2026-12-30/mockups/menu.jpg)

## Add row

The setup pictures (`setup-activities-1440`) show the Add row already as wide and tall as the rows
above it. By Greg's rule it is fine, so no change is needed.

## Impeccable's scores (its opinion, not ours)

| Check                                          | Score       | Band                                                     |
| ---------------------------------------------- | ----------- | -------------------------------------------------------- |
| Critique: Nielsen's 10 heuristics              | 29 / 40     | Acceptable (held to Acceptable by the P1 problems below) |
| Audit: accessibility                           | 3 / 4       |                                                          |
| Audit: performance                             | 3 / 4       | 2.1 MB script (not measured further)                     |
| Audit: theming (follows its own design system) | 4 / 4       |                                                          |
| Audit: phone and touch                         | 1 / 4       | not relevant: desktop product                            |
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

## First-pass findings (still valid, smaller)

The first pass's phone findings (old 1, 2 and 6) are withdrawn: the product is for desktops.

Size: S = under a day, M = a few days. Owner: the area whose code it lives in. No session holds
these today unless named.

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
