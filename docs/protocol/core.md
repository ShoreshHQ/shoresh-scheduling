# CORE protocol

What every part of Shoresh means and does, whichever screen or sub-protocol is running. The
layer rule, numbering and tests are in [README.md](README.md). Where Greg's dated word differs
from older text (ADRs, plans, the desktop), Greg's latest word is what is written here (wiki
`projects/shoresh-protocol.md`, sections E and F).

A statement with no test citing its ID yet is a target, not a claim that the software does it
today. `node scripts/protocol-index.js` lists which are which.

## Layer 1: Terms

Each term has one meaning. The words in "Avoid" do not appear on screens.

- **CORE-1.0** Every term MAY carry the camp's own word, which MUST then be used on every screen
  and message, every answer and refusal to an AI included ("There is no Edah called…", "The
  Edot: …"), with the camp's own plural, never the word with "s" added. Anyone with Shoresh
  access MAY change camp words.
- **CORE-1.34** A word the camp left standard MUST follow the camp's word it belongs to: Elective
  set reads as the camp's Elective words ("Chug" / "Chugim"), Groups that fit and Groups at once as
  the camp's Group plural ("Bunks that fit"), until the camp sets that word itself (word walk W1).
- **CORE-1.35** Every camp word MUST have a singular and a plural the camp can see and set
  (Seat / Seats, Station / Stations), and one plural rule MUST guess them everywhere: "ies" after
  a consonant and y, "es" after s, x, z, ch and sh, else "s" (word walk W1). A count MUST use the
  plural ("3 spots"). A word typed in capitals keeps them and takes the same ending as any
  other word, in small letters ("BUNK" gives "BUNKs", "CIT" gives "CITs", "LUNCH" gives "LUNCHes").
  The one difference is a word ending in a capital Y: it takes a plain "s" and never "ies" ("SKY"
  gives "SKYs", not "SKYies"; "Sky" still gives "Skies") (coordinator's call, 2026-12-27).
- **CORE-1.36** An offering (an elective on its set) MUST be said in the camp's Elective words
  on every screen and to an AI ("Added 3 electives", "Added 3 chugim"), never "offering" (word
  walk W2; Hermes test 2026-11-14, where importing an Electives list said "Added 3 offerings").
- **CORE-1.37** A camp word MUST be saved, changed or cleared as the screen shows it. The save
  MUST find each word's record itself, by its term, with the camp's words locked; the screen
  MUST keep no record of its own, and the save's answer gives the words as they are now (review
  2026-11-25 wave 2, lwc-screens-b finding 2: a clear sent without its record left the word on
  the server). _Changed 2026-11-30 (architecture review #4, part 2):_ the screen used to keep each
  word's record and read it back after every save; after a refusal it kept sending a record that
  had been removed elsewhere, so every later save was refused until the director left the
  screen. Now nothing of the screen's own is sent, and a word put back elsewhere is said once
  (CORE-6.27) and the next save goes. Jest campLabels "CORE-1.37"; CampLabelsTest
  aSentRecordIsNeverTheOneSaved.
- **CORE-1.40** Who leads it MUST be saved whole, and only while it is as the person saw it:
  someone else's change since MUST be asked about (theirs and yours, by name), never overwritten;
  someone else having chosen the same is no question (ADR 0031 piece B).

| ID        | Term                   | Definition                                                                                                                                                                                                      | Avoid                          |
| --------- | ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| CORE-1.1  | Camp                   | The organisation using Shoresh. Shoresh plans any day of the week, weekends included (Greg 2026-10-27). Day camps only (decision 0001).                                                                         | organisation, tenant           |
| CORE-1.2  | Season                 | One run of camp with a start and end date; holds weeks. Past seasons are history and can be copied.                                                                                                             | summer, year (as a term)       |
| CORE-1.3  | Program                | A part of camp with its own set of time blocks and its own days. Every camp has at least one.                                                                                                                   | cohort, track                  |
| CORE-1.4  | Week                   | A dated stretch of a program's camp days within a season; the unit built and published. Its first day and its days come from the camp's grid, or from the days programs run (Greg 2026-10-27).                  | rotation                       |
| CORE-1.5  | Day                    | One date inside a week on which the program runs.                                                                                                                                                               | operating day                  |
| CORE-1.6  | Block                  | A named stretch of clock time (start, end) in a program's day; the same set every regular day. Morning or afternoon by its start time.                                                                          | period, slot                   |
| CORE-1.7  | Group                  | Campers who move together all day; the unit a schedule is built for. In exactly one division. At camp all day, morning only, or afternoon only.                                                                 | bunk, cabin                    |
| CORE-1.8  | Division               | A collection of groups inside one program.                                                                                                                                                                      | unit, age division, tier       |
| CORE-1.9  | Location               | A place an activity happens, with a "groups fit" number.                                                                                                                                                        | place, venue, facility         |
| CORE-1.10 | Groups fit             | How many groups a location holds at one time, counting every program by clock time. Blank is 1.                                                                                                                 | capacity (alone)               |
| CORE-1.11 | Groups at once         | How many groups may do one activity at one time. Blank is 1. The smaller of this and groups fit governs.                                                                                                        | capacity (alone)               |
| CORE-1.12 | Activity               | A catalogue item the scheduler places: length, minimum, maximum, priority, indoor or outdoor, groups at once, who can do it. Anything that is not a fixed or recurring activity.                                | session, event                 |
| CORE-1.13 | Fixed activity         | Every group in the program, the same block, every day the program runs. Nothing else is ever in that block (Greg 2026-10-15, 2026-10-16).                                                                       | fixed event, anchor            |
| CORE-1.14 | Recurring activity     | Held at a set, repeating time that leaves its block free on other days or for other groups: many groups but not all (lunch by division), or every group but not every day (Greg 2026-10-27).                    | recurring event                |
| CORE-1.15 | Set time               | The family name for fixed and recurring activities: things whose time is decided before building.                                                                                                               | events only                    |
| CORE-1.16 | Special event          | A one-off program taking over part of a day with its own plan, for the whole camp or chosen divisions or groups. The only thing called an "event".                                                              |                                |
| CORE-1.17 | Special day            | Its own day, with its own schedule, built in that schedule's grid screen as on the desktop; it takes the place of the regular day for its date (Greg 2026-10-27). A special day with no blocks is a closed day. |                                |
| CORE-1.18 | Placement              | One group doing one activity in one block (or run of blocks) on one day.                                                                                                                                        | session, slot                  |
| CORE-1.19 | Minimum                | Fewest placements a group must get of an activity in a week. In a short (holiday) week the camp chooses to keep it or shrink it; the default is keep (Greg 2026-10-27).                                         |                                |
| CORE-1.20 | Maximum                | Most placements a group should get in a week. A preference: the only limit that may be exceeded, and it is shown when it is (Greg 2026-10-17, 2026-10-25).                                                      | cap, limit (for max)           |
| CORE-1.21 | Priority               | High or Low. Blank counts as Low. Never guessed at import.                                                                                                                                                      | Medium, importance             |
| CORE-1.22 | Lock                   | A person's mark that a placement (or an open cell) stays when the week is built again.                                                                                                                          | pin, hold, keep                |
| CORE-1.23 | Hand edit              | A placement a person made. Always allowed; on a generated week every build keeps it, and it stays free to change by hand (Greg 2026-10-26, 2026-12-27).                                                         | override, manual change        |
| CORE-1.24 | Closure                | An activity, location, fixed or recurring activity that does not run in a given week. Screens say it positively: "Runs in", "Open in".                                                                          | outage                         |
| CORE-1.25 | Away                   | A group not at camp in a given week (or part of a day). Its cells do not exist for building.                                                                                                                    | absent, off-site               |
| CORE-1.26 | Imported week          | Last year's week from the camp's file, kept unedited and labelled "Imported from <file>". The least a build must fill (Greg 2026-10-25).                                                                        | baseline                       |
| CORE-1.27 | Version                | A saved copy of a program's week, taken automatically before anything replaces it.                                                                                                                              | snapshot, backup               |
| CORE-1.28 | Published              | The one version of a program's week marked final; each program publishes on its own.                                                                                                                            | live, released                 |
| CORE-1.29 | Conflict               | Two things claiming the same group, location or limit at the same time. Always shown.                                                                                                                           | overlap, clash, double booking |
| CORE-1.30 | Open                   | A cell no activity fills, with its reason.                                                                                                                                                                      | gap, hole, unfillable          |
| CORE-1.31 | Still needed           | Placements a group is short of an activity's minimum this week.                                                                                                                                                 | underserved, shortfall         |
| CORE-1.32 | Spread across the week | How an activity's placements fall across a week's days for a group. Back-to-back days are fine; spread never costs a minimum or a High priority placement (Greg 2026-10-27).                                    | distribution                   |
| CORE-1.33 | Measures               | Minimums met, priorities met, spread across the week (Greg 2026-10-27).                                                                                                                                         | the words listed in CORE-6.4   |
| CORE-1.38 | Staff member           | A person who leads activities, in the Camp Setup list Staff. Named on activities, never scheduled: no shifts, time off or availability (ADR 0031 piece B).                                                      | counselor, instructor          |
| CORE-1.39 | Who leads it           | The staff members named on an activity: none, one or more. They belong to the activity, not to each cell; the generator reads them only so that its last tie-breaks add no line of CORE-6.20 (GEN-8.33).        | assigned staff                 |

Each definition is the test: a screen, import or build that uses the word for anything else
breaks the term.

Contradicted by the code today (2026-10-27; tests in `engine/__tests__/core.test.js`,
behaviour unchanged):

- CORE-1.30, contradicted: an Open cell's reason can read "No activity fits this gap"
  (`engine/words.js`, the camp term "Gap"), an Avoid word.
- CORE-1.33, contradicted: the week's measures (`engine/measure.js`) are placed of
  total, still needed, under and over; there is no "priorities met" count.

## Layer 2: Reading

- **CORE-2.1** Shoresh MUST read the same input in the same order every time: by sort order,
  then id, compared by character code; days by date.
- **CORE-2.2** The same file or setup MUST give the same facts.
- **CORE-2.3** Shoresh MUST NOT guess a value it cannot read; it MUST show the question instead.

## Layer 3: Classification

- **CORE-3.1** Every name in a program MUST be exactly one of: fixed activity, recurring
  activity, activity. They MUST NOT be linked to each other. The same word at a set time for
  some groups and placed freely for others is two items with two names.
- **CORE-3.2** Classification MUST try fixed first, then recurring, then activity.
- **CORE-3.3** A name in every group's same block on every day MUST be fixed; it MUST NOT be
  asked.
- **CORE-3.4** A name at a set time for some groups, or for every group on some days, MUST be
  recurring; on a clear grid it MUST NOT be asked.
- **CORE-3.5** "Who can do it" with nothing ticked MUST mean every group; a division ticked MUST
  cover its groups.
- **CORE-3.6** A blank groups at once and a blank groups fit MUST be 1.
- **CORE-3.7** A fixed activity MAY start earlier on one day of the week (its early day, Greg
  2026-10-29: an early dismissal), by a number of time blocks, still ending where it always does.
  That day it MUST hold those blocks for every group (nothing else placed there, CORE-4.6) and
  only that day; it stays one fixed activity, never made recurring or a special day for it.
- **CORE-3.8** An early day that cannot happen as saved (the program does not run that day, or
  fewer time blocks come before it than it starts earlier by) MUST be shown on its row, never
  ignored quietly; a re-import's question about it MUST name the early day.
- **CORE-3.9** A fixed activity saved by hand over a recurring activity (the same group, day and
  week) MUST be asked about where it is saved, naming both, as the import asks (INGEST-3.11), not
  refused at Save (Greg 2026-11-13). "<recurring>, not at <time block>" MUST keep the recurring
  activity at its other time blocks, with the same days, location, who it covers and weeks, and
  save the fixed activity in the same save; Cancel MUST save nothing. A recurring activity only
  in the fixed activity's time blocks can't go around it: that save is refused, saying what to
  change. The question and pieces for each case are the shared examples
  (`staticresources/FixedOverExamples.json`), which the screen and the AI (API-1.147) both
  pass.

- **CORE-3.10** A fixed or recurring activity whose time block is another program's, or none,
  MUST be shown in Needs a Look, in the list above the rows, never left out quietly: "Its time
  block isn't one of Main's, so a new Week or special day leaves it out." or "It has no time
  block, so a new Week or special day leaves it out." (CORE-6.1). Setup's own save refuses one
  (`pastEnd`), so only data loaded around Shoresh holds one; a new special day names it too
  (SPECIAL-2.10), and a new week lists nothing of its own, since Needs a Look is where a person
  can fix it.

## Layer 4: Limits

These never bend for Shoresh.

- **CORE-4.1** A group MUST NOT be given an activity it is not set up for.
- **CORE-4.2** A group MUST NOT do one activity twice in a day (a multi-block one counts once).
- **CORE-4.3** A location MUST NOT hold more groups than fit, and an activity MUST NOT have more
  groups than its groups at once; other programs count by clock time.
- **CORE-4.4** A group MUST be in only one of two blocks that overlap in time.
- **CORE-4.5** An activity MUST NOT be shortened; a multi-block activity MUST get its full length
  in a row.
- **CORE-4.6** Shoresh MUST NOT place anything in a cell that is locked, set time, special,
  closed, away or not at camp.
- **CORE-4.7** The maximum MAY be exceeded, and only the maximum; every time it is, it MUST be
  shown.
- **CORE-4.8** Limits CORE-4.1 to 4.6 and CORE-4.9 bind Shoresh. A person's hand edit MAY break them and MUST
  then be shown (Greg 2026-10-26).
- **CORE-4.9** An activity MUST NOT be placed in a day and time block its When it runs leaves out
  (ADR 0031 piece A); a multi-block activity needs every block of its length to be one it can
  run in.

## Layer 5: Placement order

- **CORE-5.1** Locks, hand edits, set-time activities, specials and electives MUST be laid down
  first and never moved.
- **CORE-5.2** Minimums MUST come before anything else is added.
- **CORE-5.3** High priority MUST be placed before Low.
- **CORE-5.4** Spread MUST give way to a minimum or a High priority placement.
- **CORE-5.5** Every open cell MUST be filled when the limits allow; a minimum MAY leave a cell
  open only as a last resort, saying the trade (Greg 2026-10-26).
- **CORE-5.6** A full build MUST NOT be emptier than the imported week where limits allow.
- **CORE-5.7** Ties MUST be broken by a fixed key from program, week and option; never by chance
  or the clock.
- **CORE-5.8** The same inputs MUST give the same week, byte for byte.
- **CORE-5.9** In a short week the minimum MUST be kept unless the camp chose to shrink it; what
  is short MUST be shown as still needed (Greg 2026-10-27).

## Layer 6: Explanation and measures

- **CORE-6.1** Every conflict MUST be shown; Shoresh MUST NOT block it or resolve it silently.
- **CORE-6.2** Every open cell MUST carry one reason in camp words.
- **CORE-6.3** Nothing from checks MUST appear on the grid, not even on hover; all of it MUST
  live in the one Why list beside the grid (Greg 2026-10-25).
- **CORE-6.4** Measures MUST be minimums met, priorities met (High, then Low, as counts) and
  spread across the week (a count, reported only). Shoresh MUST NOT call a week "fair" or an
  activity "popular" (Greg 2026-10-27).
- **CORE-6.5** Counters MUST use "N of M placed", "still needed", "under", "over"; never
  "Filled" or "Overlapping".
- **CORE-6.6** Screen text MUST NOT contain record Ids, API field names (`__c`), or explanation
  paragraphs; the only sentence allowed is the one saying why Shoresh can't proceed.
- **CORE-6.7** Problems MUST be computed from what is there, never stored.
- **CORE-6.8** An accepted line MUST come back when it gets worse in the same week (further under
  or over, or more still needed by its day); the same or better MUST stay accepted. One week's
  accepts MUST NOT touch another's (desktop findingKey; Greg 2026-10-30).
- **CORE-6.9** An Accept MUST be kept with the week, so the line stays accepted for anyone who
  opens that week later (still under CORE-6.8); a Generated build MUST clear the week's accepts
  (desktop: Rebuild clears set-aside findings; Greg 2026-10-30).
- **CORE-6.10** A short date MUST read month first, "Jul 3", on every screen, download and message
  (Greg 2026-11-06). Salesforce differs here from the desktop's "3 Jul" by that decision. A date
  Salesforce itself formats MUST follow the person's own Salesforce locale instead.
- **CORE-6.11** Every time Shoresh says (an import, a version saved or published, through a screen
  or an AI) MUST be on the camp's clock, its time zone, as its dates are (MEMO-7.2), so one list
  never mixes two clocks; a camp with no time zone set says it on the person's own. Times already
  written into a saved version's name MUST stay as written. Salesforce's own record pages keep
  each person's setting (Greg 2026-11-07, break-and-rebuild F2). Tests: CampClockTest
  aTimeIsSaidOnTheCampsClockNotThePersons; SchedulePublishTest aCopyIsNamedOnTheCampsClock; connect.test.js versionsInThePanelsWords; campClock.test.js
  "CORE-6.11: a time is said on the camp's clock once its season is read, and on this computer's
  when the camp has none".
- **CORE-6.12** What needs a look MUST be called **Needs a Look** (never Needs attention, Review
  here, Questions for you, Check these first, To check or Names to settle), shown as a row or the
  bronze dot, never a banner. Its count MUST count what is left, so it drops as answers come in
  and shows nothing at 0 (word walk W3).
- **CORE-6.13** A zero that asks for attention MUST NOT be shown ("0 under", "0 changed", "0
  seats free", "Chugim (0)", a report row of 0): the line or number is left out. A zero a person
  typed (a minimum of 0) is a value and stays (design guide §2; word walk W3).
- **CORE-6.14** One mark, one meaning: the bronze dot means needs a look (a menu entry or a row on
  the setup and import screens); Guessed has its own mark, the corner. A mark carries no words
  beside it; its words are on hover or focus and in assistive text (design guide §3; word walk W3).
  Marks are drawn in the mark bronze, which reads at 3:1 or better on every surface (WCAG 1.4.11).
  **The schedule screens (Generated Schedule, Manual Build, a special day's or event's schedule)
  draw no dot but Publish's "Changed since published"** (Greg, 2026-12-26: "see the dot on music in
  this picture - it goes. the only dot I want to see is the one on publish"). A problem is still
  always shown (CORE-6.1): the Build list names each one and takes you to its cell, and where a dot
  carried words they are in the cell's or tile's spoken name, or plain text beside the list. Setup
  changed since the week started has no mark: the menu's foot says it in words. **Elective Seats
  draws no dot but the green button's "Changed since it was final"** (its Publish; Greg,
  2026-12-28, asked whether its brown dots should go too: "Yes, remove them"): not Build's, its
  "placed" and Why rows', a seat cell's or a camper's no-seat corner, a bunk heading's, a notice's,
  nor the pop-out's. Every problem is still shown (CORE-6.1): Build's lists and Why name each one
  and take you to it, and a cell's or camper's spoken name says "over its seats", "below its
  minimum", "no seat" or "needs a look"; nothing takes a dot's place. Tests: Jest manualBuild and
  generatedSchedule "CORE-6.14: no dot but Publish's"; electiveSeats "CORE-6.14: no dot but
  Finalize's"; menu "CORE-6.14"; cloudflare seats-open-as-today "CORE-6.14: no dot but Finalize's".
- **CORE-6.15** A problem Shoresh can't explain in its own words (and Salesforce's limit
  stopping a request) MUST end with a support code, "For support: K7Q-4MX.", six characters that
  can't be read or heard as another; the same code MUST find its detail, who and when in an Error
  Log record in the camp's own org, kept even when the request is undone, with no outside service.
  Shoresh's own refusals MUST NOT carry one; one request MUST have one code; a code the server
  gave MUST NOT be given a second (ADR 0030; Greg 2026-11-21). A code that can't be kept in the camp's
  org MUST NOT be given: the AI connector keeps a code for a problem only it met through Shoresh's
  own door and says it only when kept, otherwise the sentence without one, the detail in its own
  log (API-1.166; Greg 2026-11-29). Salesforce's own code MUST be shown only when it was sent to be
  kept: when it can't be (one person's 50 logs an hour, or the request's event allowance used up),
  the words MUST be said alone and the detail goes to the debug log; a screen's own code, shown at
  once, is said in the console when Salesforce answers that it wasn't kept (security audit
  2026-11-29, findings 1 and 4). Every person a problem happens to MUST get it kept, a connection
  with only its Send or Read permission set too: Shoresh sends the log's event itself, in system
  mode, and no permission set grants it. Everyone using Shoresh MUST be able to read every Error Log in
  full, its technical detail and who too, through the Shoresh Scheduler permission set (read only:
  the object and its fields, Public Read Only sharing so every log is seen, no View All); no other
  permission set grants it, and nobody changes or deletes a log (Greg 2026-11-26: "admins can see
  and should see an error's technical details"; Greg 2026-11-29: everyone using Shoresh). Their AI
  reads one code with `read_support_code` (API-1.167). Tests:
  ErrorCodesTest (everyoneUsingTheAppReadsEveryLogInFull, aPersonKeepsAtMostFiftyAnHour,
  aCodeThatCantBeKeptIsNeverShown, aSchedulersScreenCodeIsKept, theCapHoldsAsLogsAreWritten);
  IncomingSetupTest anUnexpectedProblemOverTheWebIsSaidPlainly; error-log-access.test.js "only Shoresh
  Scheduler grants the Error Log (CORE-6.15)";
  ScreenErrorsTest anythingElseSaysItCouldNotTellWhy; errors.test.js "support codes
  (CORE-6.15)"; connect lastYear.test.js aPlanThatCantBeMadeIsSaidWithTheCodeTheConnectorKept,
  aPlanThatCantBeMadeIsSaidWithNoCodeWhenItCantBeKept.
- **CORE-6.19** A count Shoresh can't make MUST be said, never shown as a smaller number or a
  question left out: a schedule day it can't read, or more days than one request reads, stops
  "Placed in N cells" with why; a failed count of the schedules a bunk or activity is in is said
  ("Shoresh couldn't count…") and its why kept for support (CORE-6.15). A holding record a
  change can't clean up is kept for support with why (review 2026-11-25 wave 2, apex-core
  findings 6 and 10, apex-tests finding 6). Every count read from many schedule days reads them
  through one reader with one budget (ScheduleDayTexts), and one that reads days as grids says a
  day it can't read, a day saved by a newer Shoresh too (review
  2026-11-25 wave 4, apex-core finding 5). Tests: PlacedInWeeksTest aDayThatCantBeReadIsSaid,
  aDaySavedByANewerVersionIsSaid, daysPastTheCapAreSaid; GroupPlacementsTest
  aDayThatCantBeReadSaysTheCountIsNotComplete; LinkedChoicesTest
  aDayThatCantBeReadSaysTheWeekIsNotComplete; SetupTablesTest
  aCountLateInARequestLeavesRoomForWhatFollows; SetupDeleteTest
  aCountThatFailsIsSaidAndKeptForSupport.
- **CORE-6.16** Help in Settings MUST show the installed version, "Version 1.4", beside support's
  address; outside an installed package it MUST show none. The About page MUST stay as it is
  (ADR 0030; Greg 2026-11-21). Tests: AppVersionTest; learned.test.js "CORE-6.16".
- **CORE-6.17** Settings MUST have **Getting Started** after Help and before About, closed until
  opened: the first steps (the admin assigns the Shoresh Scheduler permission set, the sample camp,
  a season, building a week, electives, Publish), each a short name and the exact clicks in the
  screens' and Salesforce's words, drawn as buttons, with no sentences; it MUST offer the made-up
  sample camp, its Electives list and its campers' choices to download, the same bytes as
  `docs/samples`; every button it names MUST be one the screens have, in the camp's words. About MUST
  stay as it is (Greg's exception to "no help", 2026-11-21: the guide and the sample camp together, as the demo, nothing preloaded). Tests: guide.test.js;
  learned.test.js "CORE-6.17".
- **CORE-6.18** What didn't happen MUST be said whole, ahead of why: a camp's names may hold a
  full stop ("Dr. Seuss Day wasn't put on a day.", a version named "Week 1. Rainy plan"), so the
  sentence is never cut at one. A stored value Shoresh has no words for (a version's origin) MUST
  be left out, never shown as stored (review 2026-11-25 wave 2, lwc-screens-b findings 5 and 7).
  Tests: errors.test.js "CORE-6.18"; versions words.test.js "CORE-6.18".
- **CORE-6.20** A staff member who leads two different activities placed in the same time block
  of a day MUST be shown in the Why list, once per day and time block ("Dana leads Archery and
  Swim · Monday · Period 2"), and never fixed: the generator never reads Who leads it. The
  same activity with several groups at once is no conflict (ADR 0031 piece B).
- **CORE-6.21** A group's movement between areas of camp MUST be noted apart from what needs a
  look: never a line in the Why list, never with an Accept, and never counted among the things to
  look at (Greg, 2026-12-25). Each group with a day of two or more changes of area has one row for
  the week, "Wolves: 14 changes of area. Monday: 3, Tuesday: 2, Wednesday: 4, Thursday: 3, Friday: 2.",
  the most first, then the groups' own order (on the bar the group and its number, its days open under
  it one group at a time, and a day goes to that group's schedule on that day; the coordinator's call from Greg's "simple, clear, minimal", 2026-12-25); a day with fewer is neither shown nor in the total.
  A change is counted between one activity's place and the next one's that day. Once a camp gives
  one location an area, a location with none is "the rest of camp" (Greg, 2026-12-25). A fixed or
  recurring activity, or anything else placed that isn't an activity, starts the count again, since
  no schedule can save the change to it (the coordinator's call, 2026-12-25; Greg was told). The build's
  own last tie-break counts differently for now (GEN-4.6; ADR 0031 says why). An Open
  cell, or an activity with no location, is passed over. A camp with no areas MUST get none (ADR
  0031 piece C). "Looks right" kept for such a line before MUST still be read, and does nothing.
  Tests: areas.test.js "CORE-6.21"; weekChecks.test.js "CORE-6.21".
- **CORE-6.22** Shoresh MUST work at a large camp's size inside one Salesforce request, with room
  to spare: a week of 40 groups x 10 time blocks x 5 days, and 600 campers taking 20 elective times
  a week (12,000 seats). Opening a week, its draft and checks, the Generate save, Publish, Apply to
  other weeks, the AI's week view, the AI's read of a run before Assign, its Assign seats and
  Assign again (over a run already holding all 12,000 seats), and its clear_week of a full Manual
  Build week (1,800 runs, confirmed) and that clear's Undo, and Copy season of a large camp fully
  set up (70 activities each open to 35 groups, staff, leaders, electives), that copy's Undo and the
  import screens' read of it (LargeCampCopyTest) MUST each stay under half of
  Salesforce's limits for one request in CPU time and in heap, each proved by a test at that size;
  a save too big for one request is written in parts (ELECT-5.8), and that save MUST be run once in
  a test as Salesforce runs it (Database.executeBatch), not only part by part. Apex gives only the
  heap held at a moment, never the most a request reached, so it is read (HeapPeak) where a large
  request holds the most: an AI change's body just read, its text still held (AgentFields.sent,
  Assign's own typed read, or a hand edit's or its Undo's runs read typed, RunsBody); a hand edit or
  its Undo just saved (AgentCells, AgentUndo); an AI read's answer just made with its season said (AgentRequest); the
  seats sent before they are read, once read, and with the run's seats beside them in Assign's
  preview (AgentAssignElectiveSeats); the run's view and its text for the read before Assign (its
  seats with only what Assign and its count read, ElectiveSeats.openForAssign, read 200 at a time
  as each is made Assign's, and noted once read; the screen's own view
  is unchanged); the
  seats checked, the rows to write worked out, and a one-request save's rows made records to
  write (ElectiveSeatSaves; held as their values,
  HeldRows, never as records: installed, the namespace makes each record's field names longer,
  repo ADR 0009 rule 7); and every run's view built
  (ElectiveSeats.viewOf). The elective tests, and the AI's clear_week and its Undo, assert the most
  of those readings and the heap held after; the other large-week tests read the heap a request still holds when it returns, its peak bounded
  only by the request finishing inside Salesforce's 6 MB. Rows a @TestSetup writes count against
  its tests' first transaction too (measured 2026-11-29), so a full run's last seats are written
  after Test.startTest() and the request is measured from just before it (quality review
  2026-11-29, findings 4, 6 and 9; batch #625). Tests: LargeCampLimitsTest (on LargeCampTestData's
  camp); LargeCampClearTest anAiClearOfALargeWeekIsUnderHalfTheLimits,
  anAiUndoOfALargeClearIsUnderHalfTheLimits (on that camp, through POST /v1/clear_cells and
  /v1/undo_last_change); ElectiveLargeCampTest anAiAssignOfTwelveThousandSeatsIsUnderHalfTheLimits,
  anAiAssignOfTheLargestOneRequestSaveIsUnderHalfTheLimits,
  anAiAssignAgainOfTheLargestOneRequestSaveIsUnderHalfTheLimits,
  finalizeOfTheLargestOneRequestSaveIsUnderHalfTheLimits, clearOfTheLargestOneRequestSaveIsUnderHalfTheLimits
  (each at the most one request saves itself),
  aSaveInPartsRunsAsSalesforceRunsIt; ElectiveAssignAgainLargeTest
  anAiAssignAgainOverAFullRunIsUnderHalfTheLimits, anAiReadOfAFullRunIsUnderHalfTheLimits; AssignSeatsBodyTest (Assign's body read typed, its
  fallback); connect.test.js assignBodyIsTheOneApexReadsTyped;
  AgentAskFirstTest aLargeRequestsConfirmStillBindsEveryRun,
  aLargeRequestIsDoneOnlyWithItsOwnConfirm (a clear_week-sized body of 2,000 runs, each request
  under half the CPU time); RunsBodyTest; HeldRowsTest (rows held as values, made again as given,
  under half the heap of records).
- **CORE-6.23** A part of the Shoresh page that stops working (a script error while a component
  is made, drawn or wired, in its lifecycle hooks, or in a handler a click or key runs) MUST be
  said as any other problem Shoresh can't explain, naming the part where it has a plain name
  ("The menu", "A table", "The schedule grid"; otherwise "Part of this screen"): "A table stopped
  working. Try again. For support: K7Q-4MX.", on its own line at the window's foot, with its
  detail (and the components it was in) kept under the code (CORE-6.15), never Salesforce's own
  error box or a silently blank tab. Only that part goes (LWC empties the component that threw);
  the rest of the page MUST stay usable. The line MUST NOT be put away or covered by a screen's
  floating refusal: those float above it while it is up. The line says one problem, the newest:
  the same problem (the same part, the same error) thrown again while the line says it MUST get
  no new code; a new problem replaces it with its own code. At most 20 codes are given in one
  visit to the tab; past that the line is said with no code, so a part failing over and over
  can't keep writing Error Logs. When the page itself went (a Shoresh bug in the page's own
  code, its handlers included, or in a part made while it drew), what was typed and not saved
  goes with it (accepted in the review of #629, 2026-11-29: only a bug does it, and the code is
  how it gets fixed): the line MUST then offer "Open again" instead of Close, never a blank tab, opening a
  fresh page where the person was, once a visit; after that the line MUST say "Reload the page."
  in place of "Try again." (before any other reason, such as Salesforce's limit) and nothing
  more happens by itself. When the cursor was on what went (the page, or a part a key or click
  was on), it MUST go to the line's button (or its words); anywhere else it stays where it is.
  It MUST go to the screen's heading when the line is closed or the page opened again, never to
  the top of the page (WCAG 2.4.3). The boundary is
  c/app, the component the Shoresh Scheduling tab shows, holding only that line and the page, so the
  line outlives the page; an error in an unawaited promise still needs its own `catch`
  (Salesforce research 2026-11-29, gap 6). Tests: app.test.js, childConstructor.test.js
  (app) "CORE-6.23".
- **CORE-6.24** A sentence cut to fit where it is kept (a stopped elective save's why, 255
  characters) MUST keep its support code whole at its end: the middle is cut, marked "…", never
  the code (quality review 2026-11-29). Tests: ErrorCodesTest aSentenceCutToFitKeepsItsSupportCode.
- **CORE-6.25** A screen's save (any change it sends to Salesforce) that fails MUST say what
  didn't happen ("Seats weren't assigned.", "Nothing was cleared.") only when that is known: it
  was never sent; Shoresh refused it in its own words, or Apex answered with any other exception
  (a DmlException, a NullPointerException: the request threw, so all of it was undone); the
  server has no such Apex method ("No apex action available": nothing ran); or Salesforce's limit
  stopped the whole request. With no answer (a dropped connection, a timeout, "Disconnected or
  Canceled"), a script error in the screen after it sent, a sign-in that ended (Lightning may say
  so before or after Apex ran), or a save the server took to go on in the background whose
  following then failed, it may have been done, so the screen MUST say so in the connector's
  words (API-1.126, API-1.166), never that it wasn't, naming what may have been done (design
  guide: errors name what failed): "Shoresh can't tell whether "Drama" was added.", then where to
  look before trying again (by default "Reload the page to see whether it went through before
  trying again."), then the support code (CORE-6.15). Changes queued behind it were never sent,
  and are said so. A save answered done whose screen then can't be read again MUST say it was
  done ("Done, but the screen couldn't show it yet. Reload the page.", or the screen's own words
  for it), with only the support code, never "Try again." or a why, and what it made is kept on
  screen, so a second click never makes a second one; two saves at once each keep their own
  answer. A save answered done in a shape the page can't read, being older or newer than what it saves
  to, is one of these, and an answer to a read in such a shape is a read that failed
  (`screens/records/web.ts`, whose type for an answered save has no failure). A Try again MUST NOT send a save whose outcome is unknown, unless that save is proved the same done once or twice: it carries what the person saw (CORE-6.26) and sending it again leaves the same records, as the online week's whole-week save does (`screens/records/records.ts`: the same save sent again changes nothing). Everything that adds a record stays under the ban. One rule for every screen
  (`c/errors` saveFailed, saveRefusedBecause, doneButUnshown; INGEST-1.9 is the imports'
  case). (Architecture review 2026-11-30, candidate 3 and part 2 N6 to N11, and the review of
  #641: Elective seats said "Nothing was cleared." while the clear went on; Camp Setup said "Drama
  wasn't added." after it was, and a second click made a second Drama.) Tests:
  errors.test.js "saveFailed (CORE-6.25)", "doneButUnshown and saidWithCode (CORE-6.25)",
  "outcomeKnown (INGEST-1.9)"; "CORE-6.25: …" in electiveSeats (electiveSeats.test.js,
  downloadsAndClear.test.js), campSetup (electives.test.js, campSetup.test.js),
  applyWeeks, specialDetails (putOnDay.test.js, takeOff.test.js), schedules,
  generatedSchedule, buildWeek, manualBuild (manualBuild.test.js,
  versions.test.js), weekEditor (saveQueue.test.js, specialDays.test.js),
  specialSchedule, learned, copySeason, listImport,
  choicesImport, weekChecks, campLabels; cloudflare/test/web.test.ts, open-week.test.ts and by-hand.test.ts "… (CORE-6.25)" (the
  one-week page the open trial builds); the exception: cloudflare/test/web-shelf.test.ts, where a camp's own site sends a save
  that got no answer once more, which the server does once.

### Nothing overwritten unseen (architecture review 2026-11-30, #4)

- **CORE-6.26** Every save of something another person or the AI may have changed MUST carry what
  the person saw, and the shared save itself (not each door to it) MUST compare it, with what it
  changes locked: changed by someone else since, nothing of that save is written and the refusal
  says so in plain words, "Changed by someone else since you opened it:", then what it is now.
  Someone else having made the same change is no refusal. A save that doesn't say what was seen
  of each field it changes MUST be refused ("These screens can't save that."; a field read blank
  is said as blank): the setup screens' create-only save (SeasonSetupController.saveRecords)
  refuses a saved record; a row save of a saved row refuses a changed field its seen doesn't say;
  a camp word, a list or worksheet import, a merge, a linked choice's name or who it applies to,
  and the weeks' Undo after they followed a program's days each refuse one without it. Ticks
  (weeks, periods, divisions) need no seen: a tick says what the person wants, and ticking twice
  is the same as once. The AI's doors hand what they read to the same saves (ADR 0011, reopened
  2026-11-30). Import last year's save compares its stamp too (CORE-6.33). Tests: UnseenOverwritesTest
  core626ASavedRecordIsNeverChangedBlind, core626ARowChangeWithNothingSeenIsRefused,
  core626ARowFieldWithNothingSeenIsRefused, core626ALinkedChoiceChangedSinceIsRefusedNamingItNow,
  core626AWeekMovedSinceStopsTheWeeksUndo; Jest electiveDetails "CORE-6.26".
- **CORE-6.27** The Camp words screen MUST send only the words changed on it, each with the word as
  it showed then ("Bunk / Bunks"), so a word another person or the AI changed meanwhile stays, and
  shows once the save answers. A word changed by someone else since is refused, naming what it is
  now ('"Group" is now "Cabin / Cabins"'); the words not typed show as they are now and the typing
  stays, compared with what was said, so leaving that box again saves it (never another box:
  a refused word goes only when its own box is left again). The standard words typed when someone
  already put the word back are the same change; a word that follows another is said as it reads
  ('"Elective set" is now "Chug / Chugim"'), never as Shoresh's own. The AI's
  change_camp_words is this same save. Bug: an AI's camp word went back to the screen's when the
  director next left any box. Tests: Jest campLabels "CORE-6.27"; UnseenOverwritesTest
  core627AWordChangedSinceIsRefusedNamingItNow, core627AWordNotSentIsNeverSavedOver,
  core627SameWordsAreNoRefusalAndAFollowingWordIsSaidAsItReads.
- **CORE-6.28** A worksheet's Camp words sheet MUST be saved by the camp words' own save, with the
  word as the review read it: one rule for what a word saves. A word that follows another (Elective
  set once Elective is "Chug") typed back to its standard word is kept as the camp's own
  (CORE-1.34), as on the Camp words screen. Bug: the worksheet's own copy of the rule saved
  nothing, so the word kept following. Tests: UnseenOverwritesTest
  core628AFollowingWordTypedBackOnAWorksheetIsKept; Jest workbook "CORE-6.28".
- **CORE-6.29** Import a list and Import worksheet MUST save only while the season's setup is as the
  review read it: as it starts, the review reads the setup with its stamp in one request and is
  worked out from that read, and the save hands the stamp back and compares it with the season
  locked. Changed since, nothing is
  saved ("Nothing was saved. Changed by someone else since you opened the file: the review now
  shows the setup as it is. Look it over and save again."), the season is read again and the review
  shows the setup as it is now. The stamp is read before the setup, so a change between the two
  reads is refused needlessly, never missed. The stamp (how many of each kind, and when the last
  changed) catches what was added or deleted: it covers every kind a list writes, special days and
  events and When it runs boxes included, so a box someone else already put back is refused as
  changed since, never a raw error. Salesforce keeps that time only to the second, so each
  existing record the save changes also carries what the review read of every field and link it
  writes, as the record held it (never the screen's reading of it, such as No limit over a kept
  number), links written after a record new in the same save included, and is compared with the
  record as it is (the values read for Undo): changed by someone
  else since, nothing is saved, whenever it was changed; someone else having made the same change
  is no refusal; a written field its seen doesn't say is refused. Who can do an activity is
  covered by the stamp alone. A setup that can't be read as the review starts is
  said as that, never as the file. The AI's import_list and import_worksheet are this same save. Bug:
  a worksheet saved over a colleague's edit made after it was opened. Tests: UnseenOverwritesTest
  core629AListSavedAfterTheSetupChangedIsRefused, core629ASpecialEventEditedSinceRefusesTheList,
  core629AnOffTimeBoxRemovedSinceRefusesTheList; ImportSeenRowsTest aSeenThatIsNotTheRecordIsRefused, someoneElsesSameChangeIsNoRefusal, aWrittenFieldItsSeenDoesNotSayIsRefused, tickBoxesAndLinksAsTheRecordHoldsThemAreSaved, aTickBoxOrALinkChangedIsRefused, timesAreCompared, aTimeSeenInMillisecondsIsCompared, datesAreCompared, aLinkWrittenLaterIsCompared; Jest lists "CORE-6.29"; LargeCampLimitsTest
  aLargeCampsSetupToReviewIsUnderHalfTheLimits; Jest listImport "CORE-6.29".
- **CORE-6.30** The season box MUST save each field with what it showed before the director changed
  it. Changed by someone else since, nothing is saved and the refusal under the field says what it
  holds now ("the name is now "Summer 2027""); the typing stays and leaving the field again saves
  it. A refusal that answers after another season is shown never changes what that season's box
  compares with. The AI's change_season is this same save. Tests: UnseenOverwritesTest
  core630TheSeasonBoxIsARowSaveWithWhatItShowed; Jest campSetup "CORE-6.30".
- **CORE-6.31** A fix offered on a Needs-a-look item MUST be saved as its row is: in turn with the
  row saves, with what the item showed. Changed by someone else since, nothing is saved, the season
  is read again so the item shows as it is now, and the page says so. Tests: Jest campSetup
  "CORE-6.31".
- **CORE-6.32** "Same location?" MUST merge only the places as the question showed them: each
  place's exact name, type and groups that fit, the one kept among them. Changed by someone else
  since, nothing is merged
  and the question shows them as they are now. The AI's merge_locations is this same save. Tests:
  UnseenOverwritesTest core632AMergeOfAPlaceChangedSinceIsRefused,
  core632AMergeKeepingAPlaceNotShownIsRefused; SetupTablesTest (every merge
  with what it saw).
- **CORE-6.33** Import last year MUST save only while the season's setup, the weeks' schedules and
  special days' plans are as its review read them: as it starts, the review reads the setup with
  Import last year's stamp (the one its AI door reads, API-1.84) before anything else it reads,
  and is worked out from that read; the save hands the stamp back and the save itself compares it
  with the season locked, for the screen and the AI alike. Changed since, or no stamp sent,
  nothing is saved ("Nothing was saved. Changed by someone else since you opened the file: the
  review now shows the setup as it is. Look it over and save again."), the setup, the camp's
  remembered answers and what earlier imports brought in are read again, the review is worked
  out from them with every answer the director gave kept, and the page reads the season again.
  Two saves from the same look give one save and one refusal. When the page reads the season
  again during a review or while the files are read (another season chosen, or the page's own
  reload), the review reads all of it again with a new stamp, so it always shows what Add saves
  over; only the latest read is used, and Add waits while one is under way. Resuming an import's
  questions reads its files after the stamp too. A setup that can't be read is said as that,
  never as the files nor as shown, and Add waits until one can be. The desktop held an import
  whole when what it was reviewed from had changed by commit,
  writing nothing (desktop ADR 2026-08-08-t73-held-import-resolution-recommit, Context 1 and 3).
  Bug: the screen's Import last year saved over a colleague's or the AI's change made after its
  review was opened; only the AI's door compared. Tests: LastYearUnseenTest
  core633TwoImportsFromOneLookSaveOnceAndRefuseTheOther, core633AnImportWithNothingSeenIsRefused,
  core633AVersionSavedSinceTheReviewRefusesTheImport; LargeCampLimitsTest
  aLargeCampsLastYearToReviewIsUnderHalfTheLimits; Jest importScreen "CORE-6.33".
- **CORE-6.34** Until the camp has accepted this Shoresh's version of its Terms of Use and AI Use
  Policy, the Shoresh Scheduling tab MUST show them instead of anything else, the same for a first
  install and a new version (Greg 2026-12-13: an administrator accepts once per camp, in the
  listing and on first install; at 18 or older). A Salesforce admin, someone whose Salesforce lets
  them install and uninstall apps ("Download AppExchange Packages", the person who accepts the
  terms when installing Shoresh), MUST see both texts in full, one line saying who is accepting
  ("I'm 18 or older, and I can accept these terms for Camp Tamarack.") and one button, Accept; once
  accepted, the page opens for them where they are. Everyone else MUST see only "Waiting for your
  Salesforce admin to accept Shoresh's terms.", drawn as the screens' empty state, with nothing to
  click; terms that can't be read are said, never shown as a page. Tests: TermsGateTest
  beforeAcceptanceEveryScreenActionIsRefusedAndNoOneElseMayAccept, anAdminAcceptsOnceForTheWholeCamp;
  Jest termsGate "CORE-6.34".
- **CORE-6.35** The acceptance MUST be kept once for the whole camp (its Salesforce organization):
  the version, who accepted and when, in Shoresh's own protected setting (`TermsAccepted__c`'s
  organization record), written only by TermsGate.accept after it checked that the person may
  accept and that the version is the one they read. Accept from anyone else, or for another
  version, MUST be refused with nothing kept ("Only a Salesforce admin can accept Shoresh's
  terms."); a camp that already accepted this version keeps its first acceptance. Nothing else
  writes it, and no web address reaches it. Tests: TermsGateTest
  anAdminAcceptsOnceForTheWholeCamp, anotherVersionThanTheOneReadIsRefusedAndAcceptedStaysAsFirstAccepted,
  beforeAcceptanceEveryScreenActionIsRefusedAndNoOneElseMayAccept.
- **CORE-6.36** Until then none of Shoresh's own ways in MUST run: every screen action
  (`@AuraEnabled` method) MUST start with TermsGate.require(), which refuses in one sentence for
  everyone ("Shoresh can't be used until a Salesforce admin accepts its terms in the Shoresh
  Scheduling tab."), except reading and accepting the terms and keeping a support code; the web
  addresses and Flow actions are API-1.184 and API-4.13. `npm run check:terms-gate` (CI-10) fails
  on any way in that doesn't ask. The camp's own records stay reachable through Salesforce's own
  tools (reports, record pages, the data API) for whoever Salesforce lets see them; the gate is
  Shoresh's, not the camp's data's. Tests: TermsGateTest
  beforeAcceptanceEveryScreenActionIsRefusedAndNoOneElseMayAccept; Jest terms-gate.test.js
  "CORE-6.36".
- **CORE-6.37** A change to the words of the Terms of Use, the AI Use Policy or Legal's short terms
  (a value that waits on the LLC, such as the publisher's name, and the statement an admin accepts
  with, included) MUST be a new version: the version is the words' date and the first 8
  characters of their sha256 fingerprint, so changed words can't keep an old one; named the same
  in the screens (c/termsText TERMS_VERSION) and the server (TermsGate.VERSION); Legal shows its
  date. A new version MUST be accepted again as CORE-6.34 says before anything runs, an older acceptance
  counting for nothing. Tests: TermsGateTest aNewVersionAsksAgainAndShowsTheOneAcceptedBefore; Jest
  termsText "CORE-6.37"; termsGate "CORE-6.37".
- **CORE-6.38** Settings' Legal MUST show the short terms, then the Terms of Use and the AI Use
  Policy in full, each a closed row that opens in place (no website holds them yet), then which
  version the camp accepted, who and when ("Terms version 2026-12-13. Accepted by Dana Admin on
  December 13, 2026."), then the copyright, licence and open-source parts as before. Tests: Jest
  about "CORE-6.38".
- **CORE-6.39** Nothing that arrives late shows over, or acts on, the camp, season or week picked
  since, and nothing a person did themself is lost or untold. On Saved Versions, Import choices and
  Camp Setup:
  - Each read counts on its own (Week 1, then 2, then 1 is three), and only the latest one's answer
    or failure MUST show. A camp's words and seasons MUST NOT show under another camp's name, and a
    file or count for one season MUST NOT be taken into another.
  - Every pick of a camp or season, and every link, opens what was asked for last. What belonged to
    the season left MUST go at once and stay gone if the next can't be read: its screens, open
    question (answered no, and said in the status line), forms, Undo offers, notes and open details.
    A question still being worked out for it MUST NOT be asked. A link to a season that is gone
    still opens the screen it named, on the camp's own season.
  - While the person's own save runs (creating, copying, deleting, archiving or bringing back a
    season, an import or its Undo, a merge, a rename, a week started, built, locked, published,
    updated or applied to other weeks, a version, a special day put on or taken off, elective seats,
    an Accept or a learned answer) the camp and season pickers MUST be held: they keep the cursor
    and what they show, are described by why they wait, and say it each time they are used. They
    MUST be let go when the save is answered, refused or gets no answer. A read MUST NOT hold them.
    Edits in the week editor and in a special schedule, and the week and program pickers, are
    CORE-6.40's: they wait in the same words.
  - A link can still open another season meanwhile: that one MUST stay open, and how the save went,
    done or refused, MUST be said there. A row or a week turned off that wasn't saved because its
    season was left MUST be said too. So MUST a week still being built when its screen was left: it
    isn't saved.
  - After a save that changes a camp's seasons, their list MUST be read again, whatever was picked
    meanwhile. The screens that list a week's versions MUST read them again after a save whose own
    screen has gone.
  - A change of the person's own that wasn't made MUST stay said until they close it or do that work
    again: that row's field, that list, that file. Work that makes something new is told apart by
    all its save sends, its season included; work that can't be told apart stays until they close
    it. Other work done, or another message, MUST NOT take it away. All of them stand in one box,
    which scrolls and has one Close. What is said of a read goes with its place.

  Tests: Jest "CORE-6.39" (campSetup and its place, and each of the screens above).

- **CORE-6.40** A schedule MUST NOT be left while anything a person made on it is still on its way
  or asked about: an edit saving or queued, an activity being added or taken off, a tool keeping its
  safety copy, "Set it up", "Take off", or "Keep Theirs / Use Yours". Restore, Rebuild, Start Over
  and every other action on the whole week wait for it too. On Manual Build and Generated Schedule
  the week and program pickers wait: they keep the keyboard's focus, a screen reader says why, and
  they let go however it ends, an error too. Reading a week holds nothing. A special schedule asked
  for from outside opens once the one on screen has been answered: every queued edit is still sent
  to the one it was made on, and a question left open keeps theirs. What went wrong meanwhile is
  said naming its schedule (and the cell of a question): each such message stays until it is closed,
  and none replaces another. Work that waited and finds another schedule open does nothing to it and
  says so. Leaving the screen altogether sends what is queued; what then fails is told by the page.
  Tests: Jest "CORE-6.40" (`manualBuild`, `specialSchedule` and `weekEditor` `stayPut.test.js`;
  `generatedSchedule` `handEditing.test.js`; `railPop`, `campSetup`).
- **CORE-6.41** Whatever is dragged (an activity, a camper, a file) and let go on a place that takes
  it MUST be taken, however quickly it is let go; between two places side by side the nearer MUST
  take it, and one that doesn't show there (scrolled away, or under something) MUST NOT. A place that
  takes nothing (Elective Seats' Not Placed and Placed Elsewhere) MUST change nothing. Tests: Jest "CORE-6.41" (`scripts` `drop-answers.test.js`, `nearest`, `electiveTime`); the
  walk `cloudflare/app/test/drops-walk.test.ts`. A week's grid: LOCK-4.14 (Greg, 2026-12-27).
- **CORE-6.42** What a screen says to a screen reader by itself MUST be read every time it happens,
  the same words as the last time included, and MUST NOT be read again because the screen was only
  drawn again. Screens are moving to one part that does this, `c/said`. Tests: Jest "CORE-6.42"
  (`said`).
- **CORE-6.43** A pressed button MUST keep the cursor while its work runs: it is never disabled
  or taken away meanwhile, it says it is busy, and a press on it again does nothing. After the work
  the cursor MUST land on a real place the action names (or the fallback it states), never on
  nothing; a cursor the person moved meanwhile stays where they put it. Screens are moving to one
  part that does this, `c/pressed`, and tests press as a person does with `press()`
  (`jest/press.js`), which fails when the cursor is on nothing during the work or after it. Tests:
  Jest "CORE-6.43" (`pressed`, `learned`).
- **CORE-6.44** Every save ends saved, done but not shown, can't tell or refused, and each screen handles all four. A save done but not shown MUST count as done: never said as not saved, never sent
  again, and the screen read again once. Read, it MUST be a saved one, heard once as a save shown
  at once is (with the save's own answer when the door gave one); a save that needs its own answer
  (one that adds a record) and has none, or whose read failed, stays done but not shown, the Done
  line kept. A save that adds a
  record and gets no answer MUST NOT be offered again until a read shows it isn't there. Enforced by
  `c/saveSender` sendSave (it refuses a screen missing an outcome or a fallback). Tests: Jest
  "CORE-6.44" (`saveSender`, `errors`, `editableTable`; `campSetup` campSetup.test.js and
  electives.test.js; `campLabels`; `generatedSchedule` generatedSchedule.test.js and
  lockScreen.test.js; `specialSchedule`; `manualBuild`).
