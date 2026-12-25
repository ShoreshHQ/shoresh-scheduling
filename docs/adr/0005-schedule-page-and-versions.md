# 0005: Schedule page and versions, build choices

Status: accepted (2026-10-16), slice 4a. Design source: wiki `projects/shoresh-scheduling-sf`
("Slice 4 planning" rounds 1 and 2), `projects/shoresh-scheduling-data-model` ("Schedules",
"Protecting history", platform check (d)), glossary (draft schedule, version, published
schedule), decisions 0002 and 0005. Shoresh desktop for look and behaviour:
`src/screens/ScheduleScreen.jsx` (toolbar, view toggle), `src/components/schedule/`
(`ScheduleDayView`, `GroupGridFrame`, `ScheduleActivityView`, `VersionsDropdown`,
`scheduleGrid.css`), `src/screens/schedule/gridGeometry.js`, `gridTracks.js`,
`useSnapshots.js`, and `docs/guide/DIRECTOR_GUIDE.md` (Generated schedule, Manual Build).

## Choices

1. **One Schedules screen** replaces the menu's "Coming" entry. Its toolbar follows the
   desktop's: the week (and the program, only when there is more than one), the **Daily View /
   Group View / Activity View** toggle (shown once a version is open, as the desktop shows it
   once a schedule exists), then, after a divider, **Versions**. The week's newest version
   opens by itself when the page loads and when the week or program changes (Greg,
   2026-10-16); a week with none says so. Manual Build and Generated
   Schedule are not on the page yet; Roots' "Build or generate the schedule" door stays Coming.
   _Since 2026-10-23 (§14): the toolbar is Manual Build's rail; the views are Daily, Group and
   Activity, and Versions names the version on screen._
   _Since 2026-10-24 (wiki decision 61, ADR 0003 choice 10): the page is named **Saved
   versions** in the menu and wherever it is mentioned; its key stays `schedules`. The
   **Schedules** title above it opens the season's weeks instead._
2. **The three views are the desktop's**, read-only:
   - Daily View: day pills, a grid with time blocks down the side (name and a two-line time
     range) and a column per group;
   - Group View: group pills, a column per day;
   - Activity View: a card per activity (the season's catalogue, in order, plus any activity
     in the version that has been deleted since), with its location and "N groups · M times
     this week"; a card opens the week's grid listing the groups doing it in each block, with
     "← All Activities" back.

   _Since 2026-10-23 (§14): the day pills read "Tue" with a flag on a day a special day
   replaces; the bunk in Group View and the activity in Activity View are chosen on the rail,
   "‹ Cedar ›", whose first activity choice, **All Activities**, is the cards._

   _Since 2026-10-22 (ADR 0014 choices 28 and 29): a day a special day replaces shows that
   special day's own schedule in Daily View (its pill "Tuesday Jun 30 · Field Day", its line with
   its notes under the grid) and in Group View (its column on the special day's own time blocks,
   sharing a row with a week's time block at the same times); Activity View counts nothing there.
   A special event placed on a day can be opened from under that day's grid to show its own
   schedule, read-only. A version that is or was published shows them as it carried them when it
   was published (`PublishedPlan__c`); any other, the week's as they are now._

   A cell that runs several blocks spans their rows (desktop `gridGeometry`/`gridTracks`:
   140px block column, equal columns, rows at least 48px). Nothing placed shows **Open**, as
   the desktop's empty cell does. Fixed and recurring activities have the desktop's anchor
   look (a bar down the left); things not set up yet (elective, special day, special event,
   trip) a dashed box marked "not set up yet". **Trip** is a new camp word (`ModelTerm__c`
   value `Trip`) and glossary term (Greg, 2026-10-16), so a camp can use its own name. A legend under Daily and Group View explains
   the looks (the desktop shows one on Manual Build).

3. **Versions** is the desktop's dropdown, shared by Manual Build and Generated Schedule (it
   lists every version of the program's week). Each row: name, how it was made (Imported,
   Manual Build, Generated Schedule, Copied), when it was saved, "on screen now" for the open
   one, **rename** and **Open**. Differences from the desktop, all because 4a is read-only:
   **Open** shows the version instead of **Restore** copying it into a working schedule;
   there is no **delete** and no "Name current version … Save version" footer. Any version can
   be renamed (the desktop renames only unnamed auto-saves); names are 1 to 80 characters. A
   blue strip says which version is on screen and that it is read-only (_since 2026-10-20, ADR
   0013 choice 16: in camp words, "Imported · saved Oct 3, 2:00 PM · view only", without
   "Looking at a Version"_). **Open** in Versions
   switches to another version. _Since 2026-10-23 (§14) the strip is gone: Versions' button
   names the version on screen, and its list still says how each was made, when, and "on
   screen now"._
   On Manual Build (ADR 0008 §25) the same list's action is **Restore**, the desktop's word,
   because there it copies the version into the week being built; it also has **delete** and
   the "Name current version… · Save version" footer there. **Open** stays the Schedules
   page's look-only word (one word per idea, coordinator 2026-10-17).
4. **A version shows what was saved, not today's setup.** Each day stores the names of its
   time blocks, groups, and items as they were (as the data model has published rows copy
   names). Anything it points at that has been deleted since still shows under its saved name,
   marked "deleted since" (data model, Protecting history: lost references are shown, not
   hidden). _Changed 2026-10-20 (ADR 0010 §13): the mark reads "(removed)", as the desktop's._ Fixed and recurring activities are stored in the grid like anything else, so an
   imported or saved version keeps them even if the setup changes later; they are not worked
   out live from today's setup.
5. **Storage**, as the data model has it, with only what 4a needs:
   - `Schedule__c`, detail of `Program__c`: Name (text, the version's name), `Week__c`
     (required, restrict-delete), `Status__c` (Draft, Published, Version), `Origin__c`
     (Manual, Generated, Copied, Imported), `VersionReason__c` (Imported, Saved by hand; more
     values come with the screens that save versions), `SourceSchedule__c` (lookup to a
     schedule, cleared if that one is deleted). Status and origin are required by validation
     rules. A trigger refuses a week from another season.
   - `ScheduleDay__c`, detail of `Schedule__c`: `Date__c`, `Part__c` (from 1),
     `Grid__c` (long text, 131,072), `GridFormatVersion__c`, `Revision__c`. Auto-numbered
     (`SD-000000`), not reportable or searchable (the grid is not meant for reports).
   - `PublishedAt__c`, `PublishedBy__c`, `PublishKey__c` came with Publish (ADR 0008 part 5).
   - `PublishedPlan__c`, detail of `Schedule__c`, came with special days on Publish (ADR 0014
     choice 26): the special days' and events' own schedules a published schedule carries.
   - Not built yet: the engine fields,
     `Assignments__c`, `ScheduleEntry__c`, `Assignment__c`. _`RainyDay__c` came with the rainy
     day (ADR 0019 choice 9): a day's "Rain plan full" cells._
6. **The compact grid format, version 1** (`ScheduleGrid`, checked by `ScheduleGridRules` and `ScheduleGridFrameRules`).
   JSON with four lists, written in a fixed order so the same day always gives the same text:

   ```json
   {"b":[["<time block id>","Period 1","09:00","09:45"], ...],
    "g":[["<group id>","Bunk 1"], ...],
    "i":[["A","<activity id>","Swim"],["F","<fixed activity id>","Lunch"],["T","","Zoo trip"], ...],
    "r":["1,^,2", ",3,2", ...]}
   ```

   - `b`: the day's time blocks, in order: id, name, start and end ("HH:mm").
   - `g`: groups, in order: id, name.
   - `i`: what is placed: kind, id, name. Kinds: `A` activity, `F` fixed activity, `R`
     recurring activity (each needs an id); `E` elective, `D` special day, `S` special event,
     `T` trip (not set up in Shoresh yet: no id, the name as it appeared in the file). _Since
     2026-10-22 (ADR 0014 choice 19): an `S` placed on the grid, or an `S` or `D` set up from a
     file's cell, has its record's id; one without an id is still "not set up yet"._
   - `r`: one row per group (in `g`'s order), one cell per time block (in `b`'s order),
     separated by commas. A cell is empty (nothing placed), a number (an item in `i`, from 1),
     or `^` (the item above carries on into this block: how a two-block activity is stored).
   - Refused, on save and on read: rows not matching groups, cells not matching blocks, a
     number not in `i` (digits 0 to 9 only), `^` in the first block or under an empty cell, an
     unknown kind, a set-up kind without an id, an item, time block, or group without a name,
     a time block or group without an id, a time not written "HH:mm". A day that cannot be read shows "This
     day could not be read: …" in its place, never half a grid.
   - Why this shape: the import (4b) writes it directly (its items are what the file names,
     sorted fixed, then recurring, then activities, with the rest noted as not set up yet); a
     later Manual Build edits cells by changing one token; new needs (locks, locations per
     cell, gap reasons) come as a format version 2, which `GridFormatVersion__c` lets old and
     new days live side by side. A day saved by a newer format shows "saved by a newer version
     of Shoresh" rather than guessing. Version 2 (ADR 0010 §32) adds the
     locks.

7. **Size, tested** (data model requirement before release): a day of 100 groups × 14 time
   blocks, every cell filled with three-digit item numbers, 150 items with long names, is
   **16,760 characters** (13% of one record), written and read back unchanged in about 0.1 s
   of server time (test org, 2026-10-16; also `ScheduleGridTest`). The sample week (6 groups,
   7 blocks) is about 900 characters a day.
8. **Parts**: a day over 100,000 characters is split into parts of whole groups, in group
   order, each repeating `b` and `i` (`ScheduleGridParts`); parts are joined in part order and
   must have the same time blocks and items. One group too long for a part is refused.
9. **Revisions** (`ScheduleDaySaves.write`): a save locks its schedule until it ends, so two
   saves of one schedule (even of a day with no records yet) run one after the other. It names
   the revision each day was opened at (none for a new day), and may name each day once. If any day was saved since, or a "new" day already exists, the whole save is
   refused ("Someone else changed this schedule since you opened it…") and nothing is
   written. Every part of a day has the same revision, which goes up by one per save. A save
   across several days and parts writes all or none, in user mode, and returns each saved
   day's new revision. The week's ticket (every day's revision as one text), what a missing
   ticket means for each kind of change (save, publish, preview, a lock or the AI's change), and
   the ticket a write leaves are `WeekTickets`. Nothing on
   screen saves grids in 4a; the import and Manual Build will.
10. **Deletes** (data model, Protecting history; desktop `DeleteWeekDialog`):
    - deleting a **week** on the Shoresh screens deletes its drafts and versions with it; the
      confirmation says how many ("That includes 2 saved versions."). Salesforce's own
      Delete button is refused by the restrict-delete lookup, as elsewhere; since 2026-11-30
      (CLOSE-1.2) the refusal says why and where in plain words ("…it has schedules saved for
      it. Delete it on Camp Setup, which deletes them with it.");
    - deleting a **program** takes its schedules with it (master-detail); its confirmation
      says so the same way;
    - deleting a **season** clears its schedules first in its before-delete trigger (they
      point at its weeks through a restrict-delete lookup, platform check (a));
    - a week, program, or season with a **published** schedule is refused with the existing
      "kept as history" message. `PublishedHistory` now looks for schedules with Status
      Published (replacing slice 1's stand-in), and since Publish (ADR 0008 part 5) also at
      `PublishedAt__c`, so a schedule published once and replaced since still counts.
    - Copy season does not copy schedules (they belong to dated weeks).
11. **A sample version for trying it** (`scripts/make-sample-version.sh`, anonymous Apex in
    `scripts/apex/sample-version.apex`, not part of the app): sets up an invented camp ("Sample
    Camp (made up)": one week, six bunks, seven blocks, five activities, a fixed and two
    recurring activities) and saves a version "Imported from sample-week.xlsx (made up)"
    through `ScheduleDaySaves.write`, placing fixed and recurring activities where slice 3b's
    `SetTimePlan` says they fall, plus an elective, a trip, a special day, and a special event
    as "not set up yet", and activities in the rest. Synthetic data only.
12. **Screens read in user mode**: `SchedulesController` (versions, open, rename), with the
    Shoresh Scheduler permission set granting the new objects, fields, and class.

13. **Export to Excel and Print** (2026-10-21, parity items 9 and 10 in wiki
    `projects/shoresh-sf-parity-gaps.md`). Desktop: `src/utils/exportSchedule.js`,
    `ExportChooserModal.jsx`, `ScheduleScreen.jsx` ("Versions and export"), Director Guide §10,
    ADR 2026-08-08-export-formula-injection-sanitizer.
    - **Where.** On the Schedules page, in the toolbar's end group with Versions ("Versions and
      export", as the desktop groups them), after one rail line: **Export to Excel** and
      **Print** as rail items (ADR 0015's `.shoresh-item`, with a glyph each), shown once a
      version is open and held while a version with no days is open. _Since 2026-10-23 (§14):
      **Excel** (named "Export to Excel") and **Print**, the page's one filled button._ _Since
      2026-11-21 (choice 15): on Manual Build and Generated Schedule too, each a menu._
    - **Which schedule.** The version on screen. The desktop asks "Export which?" every time
      because its button sits on a screen that can hold two schedules, and remembering would be
      the app picking a winner. Here the director has already picked by opening one, and the
      name on Versions' button (until 2026-10-23 the strip above the grid) says which, so there
      is nothing to ask and nothing is remembered.
    - **The Excel file** (`c/shoreshScheduleExport` `scheduleSheets`, saved by
      `c/shoreshDownload` with SheetJS): one sheet per day as the desktop's (the time block, then
      a column per group; a cell that runs several blocks is written in each, as the desktop
      writes a slot per block; nothing placed is an empty cell), then **All Groups** in camp words ("All Bunks"; the
      desktop's All Groups: group, day, time block, and what is there, with anything not an
      activity named by kind, "[Fixed activity] Lunch") and **All Activities** (where each
      activity runs: activity, day, time block, the groups there), so the file holds what Daily,
      Group and Activity View show. Headings and sheet names are in camp words; a block reads
      "Period 1 (9:00 AM – 9:45 AM)", or just its times when they are its name; "(removed)"
      marks what was deleted since. A day that can't be read is a sheet saying "Can't be shown"
      and is left out of the flat sheets. Every text cell goes through the formula guard.
      Column widths are the desktop's (`shoreshDownload` now takes them per sheet). The file is
      named "Week 1 - <version>.xlsx".
    - **Print** (`c/shoreshSchedulePrint`, static resource `ShoreshPrint`) followed the view on
      screen (until choice 15's menu): Daily View prints a page per day, Group View a page per group, Activity View a page
      per activity that runs this week (none for one that doesn't). Each page is a plain
      black-on-white table, landscape, titled ("Monday, Jun 29", "Bunk 1"), with the week and the
      version's name, time blocks down the side and a long activity one cell over its blocks;
      Open cells are blank. The browser's own print opens (`window.print()`); its dialog chooses
      pages and printer. The printout is put on the page only while printing and taken away
      after (`afterprint`). Salesforce's header and the menu stay off the paper through
      `ShoreshPrint`, loaded once the first time Print is pressed (as ShoreshTable is): every
      rule is for paper only and only for a page with a printout on it (`body:has(.shoresh-print)`),
      so printing any other Salesforce page is unchanged. Without the style (refused or not
      loaded) it still prints, with the page around it.
    - **While under way** (the file being made, the printout on the page) the button is held
      with `aria-disabled`, not `disabled`, and a press does nothing: the director just pressed
      it, and a focused button that turns disabled drops the cursor to the top of the page (WCAG
      2.4.3), as ADR 0008's counters. The cursor is still on it when the print dialog closes.
    - _Since 2026-10-22 (ADR 0014 choice 29): a replaced day's sheet and printed page are the
      special day's own schedule with its name and notes; it is left out of All Activities; each
      special event with a schedule of its own gets a sheet, and in Daily View a page, after the
      days._
    - Checked by `shoreshScheduleExport.test.js` (the sheets, the formula guard, the same file
      every time, the pages per view), `shoreshSchedulePrint.test.js` (the table, the page style
      reaching only a page with a printout), `shoreshSchedules.test.js` ("Export to Excel and
      Print") and `shoreshDownload.test.js` (column widths). Not yet checked in a real browser in
      the test org (the paper's look in Lightning).

14. **The Schedules page in the design system** (2026-10-23; Greg's decision 56 in wiki
    `projects/shoresh-scheduling-sf.md`, approved mock-ups `design-research/screens-r1`
    `schedules.html` and `schedules-*.png`; ADR 0015). A visual and structural change only:
    every view, Versions, Excel and Print, the special days and events behave as before.
    - _Since 2026-12-25 the bar is every schedule's (ADR 0008 part 13): the week, the bunk and the
      activity are drop-downs without arrows, and Versions sits where Build does on the others._
    - **Laid out as Manual Build** (ADR 0008 part 7): one rail, one hairline, then the grid's
      zone, as the frame's own zones (the page's name is read out, not shown: the menu shows
      it). Nothing can be dragged here, so there is no drawer.
    - **The rail.** Left: the program (only with several) and the week with its arrows
      (`c-shoresh-rail-picker`), then **Daily**, **Group** and **Activity**, the chosen one
      raised and pressed. Centre, over the grid's cells: in Daily View the days ("Mon"; a day
      a special day replaces carries the event flag, "Fri ⚑", and is named in full for screen
      readers and under the pointer, "Friday, Jul 3, Visiting Day"); in Group View the bunk,
      "‹ Cedar ›"; in Activity View the activity, "‹ Swim ›", whose first choice, **All
      Activities**, shows the cards as before. Right: **Versions**, its button naming the
      version on screen ("Published Oct 18, 2:40 PM", read "…, Versions"), a rail line,
      **Excel** and **Print**, the main button (the filled item Publish uses).
    - **Moved, not lost.** The strip above the grid ("Imported · saved … · view only") is gone:
      the name is on Versions, and how it was made and when are in its list. "← All Activities"
      is now the rail's All Activities: opening a card puts the cursor on that choice, which
      names the activity (the card it came from is gone), and its arrows step to the next
      activity. The location is on the card, not over the grid. A special event's own schedule
      keeps "← Monday" over its grid, with focus there and back as before.
    - **Rainy day.** The switch stays on Manual Build and Generated Schedule (ADR 0019); this
      page has no Rainy day button. A cell a switch moved to its rain plan carries a quiet
      raindrop before its name (decision 56, mock-up `schedules-rain-a.png`), in Daily, Group
      and Activity View (there before the bunk's name), said after the name ("Swim, rain plan")
      and shown under the pointer ("Swim: rain plan"); its day's pill carries one too ("Thu"
      and the drop, named "Thursday, Jul 2, rainy day"), as the mock-up's. A "Rain plan full"
      mark draws nothing here (it is Manual Build's corner). **Built in this PR** (Greg,
      2026-10-23: #124 held until the raindrop is built into it; issue #129): a switch now
      keeps its switched cells beside the full ones in `RainyDay__c`, each only while its cell
      holds that activity, and Publish, Save version and Restore carry them (ADR 0019 choice 9, the desktop's way; a day whose marks alone changed is published again, "Monday: rain marks changed"); a week started from another starts dry (Greg, 2026-10-23: the director makes a day rainy when it rains). **Print** shows the raindrop too, as the
      desktop prints what its screen shows; **Excel** doesn't, as the desktop's workbook carries
      no marks (`src/utils/exportWorkbook.js`). Manual Build and Generated Schedule draw no
      raindrop (the grids draw it only for a view marked `withRaindrops`).
    - Checked by `shoreshSchedules.test.js` ("is laid out as Manual Build"; the views, the
      bunk and activity choices, Excel and Print), `rain.test.js` (the raindrop: the rainy
      day's pill, Daily, Group and Activity View, said and under the pointer, none for a full
      mark, on paper, not in Excel, not on Manual Build's grids, axe), `specials.test.js` (the
      flagged day),
      `shoreshVersions.test.js` (the button naming the version), `shoreshCampSetup.test.js`
      (the page flush in the frame, its heading read out) and in the test org by
      `scripts/a11y-browser-check.mjs` (the rail's end in Tab order with Print filled, Group
      View's bunk on the rail, a card's grid with focus on the rail's choice, axe on each view;
      all passed on 2026-10-23, `docs/a11y-browser-check-2026-10-23-schedules-rail.md`;
      screenshots in `docs/design/screens/schedules-*.png`).

15. **Print and Excel by what the director asks for** (2026-11-21, Greg: "build in the print
    option", "we should be able to print the whole day. by bunk. by activity. etc. go beyond the
    desktop"; PUB-6.6 to PUB-6.11). The desktop has Export to Excel only; this goes beyond it.
    - _Since 2026-12-25, on the build screens, both are in the Publish menu (ADR 0008 part 13)._
    - **Where.** The Saved versions page, Generated Schedule and Manual Build, the same piece on
      each (`c/shoreshScheduleOut`): **Excel** and **Print** on the rail, each a menu
      (`c/shoreshPrintMenu`, ADR 0015's rail menu). On the build screens they sit before Versions
      and Publish (the week editor draws them, named for the screen: "Week 1 · Manual Build");
      on Saved versions where Excel and Print were, Print still the filled button. Not on a
      special day's or event's own schedule page, which has its own Download.
    - **The menu.** **Whole week**, then **Day**, the camp's Bunk, Activity, Location and
      Division words, each opening its choices under it ("Every Bunk" first where there are
      several). The choices are the week's own: days that can be read, activities placed,
      locations something runs at, divisions with a group in the week. A kind with none is left
      out. Print no longer follows the view on screen (choice 13): the menu says what prints, so
      nothing depends on which view was open. The view on screen and the menu are separate.
    - **What prints** (`c/shoreshScheduleExport` `pick.js`): the week, a page per day then each
      special event's own schedule; a day for the whole camp; a group's week; an activity's
      week (the groups at it); a location's week (what runs there and which groups, "Swim
      (Cedar, Oak)", from the activity's, fixed or recurring activity's or special event's
      location); a division, a page per day with only its groups.
    - **Readable at 40 bunks** (PUB-6.7). A day prints at most 10 groups a page. Wider, its
      divisions go a page each, divisions side by side sharing a page while they fit, one wider
      than a page split evenly; groups in no division form their own run. Each page's title
      names its groups: "Monday, Jun 29 · Juniors, Inters", "· Seniors (1 of 2)", "· Bunk 1 –
      Bunk 10". Ten keeps a landscape page's columns about 2 cm wide at 10 pt, wide enough for
      an activity's name on two lines.
    - **The same look** (PUB-6.9): every page is `c-shoresh-schedule-print` as before.
    - **Excel** (PUB-6.10): the whole week is the desktop's file as before (`scheduleSheets`).
      Any other choice is a sheet per thing chosen (a division's, a sheet per day; a day's holds
      the whole camp, as a sheet has no pages), time blocks down and the columns as printed,
      named "Week 1 - <version> - Cedar.xlsx", elective offerings listed, formula guard.
    - **The published schedule** (PUB-6.11). Saved versions listed only rows with Status Version,
      so the week's published schedule could be opened only once replaced. Its list
      (`SchedulesController.getSavedSchedules`) now holds the published schedule too, newest
      first, marked Published as replaced ones are. The build screens' Versions keep to
      `getVersions`: a published schedule is not restored or deleted from there (PUB-4.3).
    - **An AI makes the same files** (API-1.86): `download_schedule` takes `what` and `which`
      as the menu names them; the older `view` still works.
    - Checked by `pick.test.js`, `shoreshPrintMenu.test.js`, `shoreshWeekEditor` `out.test.js`,
      `shoreshSchedules.test.js`, `SchedulesTest`, connector `files.test.js`; in the test
      org's print preview (see the PR).

## Choices that are hard to undo after release

- Object and field names: `Schedule__c` (`Program__c`, `Week__c`, `Status__c`, `Origin__c`,
  `VersionReason__c`, `SourceSchedule__c`) and `ScheduleDay__c` (`Schedule__c`, `Date__c`,
  `Part__c`, `Grid__c`, `GridFormatVersion__c`, `Revision__c`).
- `Schedule__c` is a detail of the program (uses the last master-detail level: Season →
  Program → Schedule → Schedule day); `ScheduleDay__c` a detail of the schedule.
- `Schedule__c.Week__c` is required and restrict-delete. `SourceSchedule__c` clears on delete
  (Salesforce allows no restrict on a self-lookup).
- `Schedule__c` Name is text (the version's name); `ScheduleDay__c` is auto-numbered.
- A day is keyed by `Date__c` (not a weekday), as the data model has it for rainy and special
  days. If a week's dates are moved after a version is saved, its days keep their old dates.
- Picklist values: Status (Draft, Published, Version), Origin (Manual, Generated, Copied,
  Imported), VersionReason (Imported, SavedByHand). Values can be added later; removing or
  renaming them is the hard part.
- Camp word `Trip` (a new `CampLabel__c.ModelTerm__c` value).
- Grid format version 1 as above: once versions exist in camps' orgs, Shoresh must read it
  forever.

## Settled with Greg (2026-10-16)

- Words kept: **Open** (an empty cell, the desktop's word), **not set up yet**, **deleted
  since**, **Trip** (added to the glossary and the camp words).
- The newest version opens by itself; the first draft waited for an **Open** button.
