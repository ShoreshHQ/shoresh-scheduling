# Behaviour not yet written as a protocol rule

Citations: see `README.md`. Merged from the engine report (E:115-147) and the Apex report
(A:139-195). Each is something Shoresh does today that has no protocol rule ID. Step 2 (the
rulebook) pins each as a test case before anything is ported. The screens report lists none
separately, and did not read the screen tests (S:15), so a rule pinned only by a screen test is
missing here.

## Reading setup (engine)
- A blank weekly maximum means "no limit" (GEN-1.7 covers only the checkbox) (E:117).
- Groups at once or groups that fit of 0 or less silently become 1 (E:118).
- Fractions are floored for length, minimum, maximum and both capacities (E:119).
- Any priority other than "High" reads as low (E:120).
- Groups in the grid but not in setup go after setup's groups, sorted by Id (E:121).
- A group the server didn't send is "away" in every block when the week is checked (E:122).
- Other programs: counted as the most groups present at one moment, not the sum; no count means
  1 group, a count of 0 means none; their activity names at a place are sorted (E:123-126).
- A kept activity shows its current setup name after a rename (E:127).

## Building a week (engine)
- The tight-week matching also places low-priority multi-block activities in the high round,
  only when some group has no spare cells, with its own urgency, "critical" and slack ordering
  (E:128).
- The high round fills only with high priority, the low round only with low (E:129).
- Repairs pick high priority, then least had, with no tie key; repair 3 tries same-day vacates
  first; repair 2 moves a peer group when the blocker is groups-at-once (E:130-133).
- Repair budgets grow with camp size: 20,000 + 200 × cells to fill, plus 1,500 and 5,000 floors
  (GEN-8.8 says only "fixed budgets") (E:134).
- Search option order: current activity, fewer bends, priority, least had, tie key (8.14 names
  only the first two) (E:135).
- The search tries a small region first, then the whole day (E:136).
- The floor: an unreadable day is never a frame match; imported days on replaced dates are
  dropped before comparing (E:137-139).
- What counts as "a cell to fill" (only partly in 8.19): not away cells, fixed and recurring
  activities, set-time cells, events, special days, trips, placed electives, or cells locked
  Open (E:140).

## Checks and notes (engine)
- A hand-placed max-0 activity is never dotted; a build's is (E:141).
- Open-cell note rows are cut at a size limit and the cut is counted; the Why list drops rows
  whose group left setup and blank settings filled in since (E:142-144).
- The measure (priorities met, spread, under/over, Accept keys) belongs to CORE-6.4 and decisions
  38/41, not GEN (E:145).
- Movement is noted from 2 changes of area a day (E:146), now CORE-6.21.
- "No activities run this week", "This week has no days to build", "That option can't be built"
  have no rule ID (E:147).

## Week build and versions (Apex)
- Rebuild, Try another and Start over keep "Before ..." versions (A:144).
- A build clears accepted lines; at most 500 accepted lines are kept (A:145).
- Start over clears every lock (A:146).
- Anything not set up yet is never moved by a build (A:147).
- Lock shortcuts lock filled cells only; set-time items are never locked (A:148).
- A version that was ever published can't be deleted (A:149).
- Version names are capped at 80 characters; automatic names are shortened, not refused (A:150).

## Publishing (Apex)
- The preview shows 30 lines, and locks are not compared (A:152).
- The history name looks like "Published Oct 18, 2:40 PM" (A:153).
- Rename is the only edit allowed on a published copy (A:154).
- Update to match setup keeps "Before Update to match setup" once per opening of the list (A:155).

## Apply to other weeks (Apex)
- Special events are never copied; the target's notes are cleared; the version kept is
  "Before applying <week>" (A:156).

## Locks through the AI (Apex)
- "All days, all groups" is refused; a time needs both a day and a group; Manual Build has no
  locks (A:157).

## Elective seats (Apex)
- A hand move locks the seat, marks it by hand, drops its linked choice, and may go over seats
  (Greg 2026-11-07, no ID); unlocking gives it back to Assign (A:159-160).
- Assign can't exceed the seats left after locks (A:161).
- Finalize carries only locked seats into a new version (A:162).
- Clear removes a camper only when no other week uses them; all of Clear's behaviour is ID-less
  (A:163, A:165).
- 0 or blank seats don't close a place (A:164).

## Imports (Apex)
- A time block ending at 24:00 is refused (A:167).
- Number ranges: length 1-99, groups at once 1-999, groups that fit 1-9999 (A:168).
- The same files imported again keep one version (A:169).
- Undo is refused past 300 later imports (A:170).
- Source names ignore capitals for Undo (A:171).
- Incoming `changed_at` more than 5 minutes in the future is refused (A:172).
- A later import's open questions delete earlier imports' kept files (A:173).
- Only the newest 5,000 remembered answers per camp are kept (A:174).
- Choices sheet: a camper with no bunk on the sheet keeps their saved bunk; a known camper keeps
  Shoresh's spelling; new activities start at 0/0 a week with offerings Proposed; parent
  comments are joined, never erased, capped at 32,768 characters (A:175).

## Learned answers (Apex)
- Change replaces the record, with a new author and date (A:176).
- Undo only when the newest event is the person's own (A:176).

## Camp words (Apex)
- Each must be given as "singular / plural" (A:178).
- Shoresh's own term names win when matching (A:179).
- **To write as a rule, behaviour confirmed by Greg (2026-12-16):** typing Shoresh's standard
  word in any capitals (for example "group / groups") counts as clearing the camp word, so
  Shoresh's standard "Group" shows. Keep today's behaviour (CampLabels.cls:243; A:180; P, "Decided at the stopping point").

## Setup defaults and typed values (Apex)
- A new program runs on every day another program runs; the first gets Monday-Friday (A:182).
- New activities: length 1, 1-1 a week, Low priority; new groups: All day; time blocks named and
  given a part of day automatically (A:183-185).
- "12am" is midnight, "13pm" is refused, numbers must be whole and not negative (A:186).

## Seasons (Apex)
- Which season a request with no season uses (A:188).
- Fill in weeks is refused if weeks exist (A:189).
- Copy season shifts dates and warns when weekdays change (A:190).
- Archive is refused for a season never published (ADR 0029 only) (A:191).

## Locations, specials, sends (Apex)
- Merging: which location is kept by default; exact twins are refused (A:192).
- At most one special day per day; a special day can't be deleted while it's on a day; a special
  schedule import is limited to 40 blocks and 150 columns; seeding rules (A:193).
- Sends are kept 90 days, at most 100 per call (A:194).

## Whole test classes with no rule IDs
ManualVersionsTest, PublishedChangesTest, GeneratedScheduleTest, SetupMatchTest (24 of 28),
SpecialDatesTest, SetTimeSetupTest, WeekCalendarTest, TimeBlockTriggerHandlerTest,
SetupDeletionsTest, ImportUndoTest (19 of 21), ImportWorkbookTest, LearnedAnswersTest (most),
DeleteProtectionTest (A:195). They hold behaviour to promote to rules.
