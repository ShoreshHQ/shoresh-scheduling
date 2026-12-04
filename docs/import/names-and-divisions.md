# Import: divisions of one, and names spelled two ways

> **Sub-protocol INGEST** of the [Shoresh protocol](../protocol/README.md). It sits on CORE
> layers 1-3 and 6 ([core.md](../protocol/core.md)) and is part of reading (layer 2). Rule n
> here is statement `INGEST-2.n`.

How "Import last year" reads a group the file gives no division, and two spellings of one name,
without asking. Settled by Greg on 2026-10-27 from his own camp (`scripts/import-corpus/
fixtures/plant-camp.xlsx`): divisions come from each sheet's heading, CIT is its own division,
"Lunch2" is Lunch 2 and "Swim Returning" is Swim Return. Everything these rules read is shown
in the import's notes, never done silently; anything they do not cover is still asked
(ADR 0006 §8).

Code: `force-app/main/default/lwc/shoreshImportEngine/` (`structure.js` `ownDivisions`,
`names.js` `readWithoutAsking`, applied in `reading.js`, notes in `plan.js` `importNotes`).
Tests: `__tests__/names.test.js`; Greg's camp in `__tests__/corpus.test.js`.

## The rules

Each rule is clue, meaning, example, test.

1. **A division of one** (Greg, 2026-10-27).
   Clue: the file gives divisions to the other groups of a timetable (a heading's first word,
   "Pirchim 1"; a division row; "Juniors - Bunk 1"), and one group's heading or name carries no
   division, and the files give that name no division anywhere else.
   Meaning: that group is its own division, named after it. Said in the notes ("CIT has no
   division in the file while the other groups do, so it is its own division, CIT"), not asked.
   Example: CIT beside Pirchim 1 ... Tamarim 2 is division CIT.
   Test: "a group with no division beside divided groups is its own division". Counter-case: a
   file with no divisions anywhere keeps its groups undivided, no one-group divisions ("a file
   with no divisions anywhere keeps its groups undivided"). A name given a division elsewhere in
   the files (Bunk 1 in Juniors, in another program) is still asked which division
   (`identity.test.js`, "another program's divisions do not hide this program's"). A column
   for everyone or for no group (All Camp, Whole Camp, Everyone, All, Staff, Counselors, Notes,
   Total; any capitals) is never a division of one: its division is asked ("an All Camp,
   Everyone or Staff column is never a division of one"). The note is shown only when no answer
   replaced the rule: a remembered `division|CIT` answer wins, and then no note ("a remembered
   division answer replaces rule 1").

2. **The same name, spelled with other spacing, capitals or punctuation** (Greg, 2026-10-27).
   Clue: two of the file's names have the same letters and the same numbers once spacing,
   capitals and punctuation ("&" read as "and") are set aside, and one is used more often.
   Meaning: one name, read as the more common form, shown in the notes, not asked. Used equally
   often, it is asked (nothing tells which spelling the camp uses).
   Example: "Lunch2" once among "Lunch 2" is Lunch 2; "Arts&Crafts" / "Arts & Crafts".
   Test: "Lunch2 once among Lunch 2 is read as Lunch 2". Counter-case: different numbers never
   merge, "Lunch 2" / "Lunch 3", "Bunk 1 2" / "Bunk 12" ("different numbers never merge").
   Apex folds names the same way (RuleExamplesTest).

3. **The same name with another ending, in the same place** (Greg, 2026-10-27).
   Clue: an activity name used rarely (at most 2 cells, and at most a fifth as often as the
   other) has the same words as a common name except that its last word adds -s, -es, -ing or
   -ed (a doubled last letter allowed); and every cell of it sits where the common name does:
   in the same block on the same day for another group, or in the same block on another day for
   the same group.
   Meaning: a slip, read as the common name, shown in the notes, not asked.
   Example: "Swim Returning" once (Arazim 2, Wednesday's last block, where the other groups have
   Swim Return) is Swim Return.
   Test: "Swim Returning once where every other group has Swim Return is read as Swim Return".
   Counter-cases, still asked: "Swim" and "Swimming" both common; the rare form at an unrelated
   time; never across different words ("Free Swimming" / "Swim Return").

4. **A division spelled like another is asked** (review of PR 166).
   Clue: a division only one group has, one letter, ending or spelling away from another
   division in the file or the camp ("Junoirs - Bunk 4" beside Juniors bunks).
   Meaning: asked as a similar-name question about the division, never a silent division of
   one. Answered the same, the group goes into the other division.
   Test: "Junoirs beside Juniors is asked as a similar division name", "answered the same, Bunk
   4 is in Juniors".

5. **A question both of whose names are read as one is not asked** (review of PR 166).
   Clue: rules 2 or 3 read both names of a similar pair as the same name ("lunch 2" and
   "Lunch-2", both Lunch 2; "swim" and "Swims", both Swim).
   Meaning: the pair answers itself; nothing is asked.
   Test: "lunch 2 and Lunch-2, both read as Lunch 2", "swim and Swims, both read as Swim".

6. **Which way round a page is, without numbers in the names** (2026-10-28).
   Clue: a page whose days are not across and that the camp's group names, lists of names in
   cells, or a name repeated across a block do not already settle. A group is in one place at a
   time, so: a block naming one thing twice (everyone at Lunch) means the cells are activities,
   groups across (all-camp). Every block naming the same set of names, each exactly once (at
   least four fifths of the blocks with names), and not simply one per column, means the cells
   are groups, activities across (by-activity): the blank cells are activities nobody had then.
   Meaning: the layout is read that way and shown, as every layout is. A page that reads both
   ways (each block one name per column, the same names every block) is not guessed: it is
   marked unsure and the director picks its layout, one question for the file.
   Example: Archery, Canoeing, Drama, Gaga, Lunch across, Otters, Wolves and Little Herons once
   in each block, the three listed together under Lunch: by-activity (corpus L1-055, L1-286).
   Test: `reading.test.js` "rule 6: …" (the by-activity page; counter-case, animal groups across
   with everyone at Lunch is all-camp; a page that reads both ways is left unsure). Code:
   `layouts.js` `blocksCallTheRoll`.

7. **A note line written above every page names none of them** (level-3 corpus, 2026-10-28).
   Clue: a line alone in its row above a grid (a title line) that is written the same above
   every schedule of the files, when there are two schedules or more ("Updated June 2 - subject
   to change", "DRAFT v3", "Questions? Ask the head counselor"; a footnote of the page before,
   "Rain plan: ...", when it repeats above each). A page split by a week column is one schedule.
   Meaning: it is a note, not the page's name: the page is named by its last other title line.
   A page whose only title lines are notes is named by its sheet when its file has several
   sheets, each named, none "Sheet1" and none only a day or week (a sheet per group); otherwise
   its lines are kept as before, so one group's own title repeated in a file per week ("Otters")
   stays its name. A date in a dropped note ("June 2") is not read as the page's week.
   Every line read as no page's name or schedule (a dropped note, a title line the page is not
   named by, a title line with no grid under it, a footnote starting "\*") is listed once in the
   import's notes ("Good to know"): "“DRAFT v3” was left out." (Greg, 2026-11-04, build log
   decision 69; the desktop drops them quietly). A special day's or event's import says them in
   its own lines: "Left out: “DRAFT v3”, “\* Bring water”." A sheet with no schedule is said as
   before, its lines not listed.
   Example: a sheet per group, each starting "Questions? Ask the head counselor": the groups are
   named by their sheets; days stacked on one sheet, "DRAFT v3" under each day's title: each
   page keeps its day.
   Test: `reading.test.js` "INGEST-2.7: …" (a page per group with a note; days stacked with a
   note and footnotes; a sheet per group whose only line is the note; a note over every page is
   listed in the notes once; notes and footnotes of stacked days listed once each; the title
   line a page is not named by is listed). Counter-cases ("INGEST-2.7: counter-case: …"): one
   group's only title, the same in a file per week, or on sheets named for weeks, is still its
   name; a single page's two title lines keep the last, as before (known limit below); a title
   that names its page is not listed; a sheet with no schedule is said once, its lines not
   listed; `shoreshSpecialSchedule.test.js` "INGEST-2.7: a line read as no schedule's is said as
   left out". Code: `sheets.js` `notesAboveEveryPage`, `readSheet` (`skipped`); `plan.js`
   `importNotes`; `shoreshSpecialSchedule` `importSaid`.

8. **A page whose layout is unsure takes its file's sure layout** (level-3 corpus, 2026-10-28).
   Clue: a page rule 6 leaves unsure (its blocks do not call the full roll: a group gone home
   after Lunch, a blank cell), in a file whose other pages are sure of their layout, all the
   same one (and days across or not alike).
   Meaning: the page is read in that layout, as the rest of its file, and is not asked. A file
   with no sure page, or sure pages that differ, is asked as before (rule 6).
   Example: a by-activity CSV, days stacked, where Monday has a blank cell for one group: Monday
   is by-activity like Tuesday to Friday.
   Test: `reading.test.js` "INGEST-2.8: …" (counter-case: alone in its file it is still
   unsure). Code: `reading.js` `sameLayoutPerFile`.

9. **A group here only for the morning comes in Morning only** (Greg, 2026-10-28: "they are a
   morning only group").
   Clue: a new group (not one the camp has, not left out) whose cells are all in the morning, on
   two days or more, in a timetable where other groups have cells read in both the morning and
   the afternoon: every afternoon cell blank on every day it is in the files. The morning and afternoon are the time blocks' part of
   the day, as the engine reads it (`shoreshEngine/setup.js` `atCamp`): the camp's own for a
   block it has, else the import's (a block starting before noon is in the morning, `plan.js`).
   The mirror: all its cells in the afternoon.
   Meaning: the group comes in Morning only (Afternoon only), the same choice as on the Groups
   screen, and is listed under "Shoresh read these as" with All day (review.md rule 9); nothing
   is asked. Its blank half of the day is not a gap: it is away then, so an item every group
   there has in one afternoon slot is still read as fixed (classification rule 1).
   Example: the Minnows go home after a morning Lunch; their cells from noon on are blank every
   day: the Minnows' bunks come in Morning only.
   Test: `availability.test.js` "INGEST-2.9: …" (Morning only; Afternoon only; the blanks are
   not gaps). Counter-cases ("INGEST-2.9 counter-case: …"): blank on some afternoons only, or in
   the files one day only, changes nothing; an afternoon no group has anything read in (letter
   codes with a key, level-5 corpus) shows no one away; a group at a Lunch at noon or later and blank after
   it stays all day, since Morning only would drop its Lunch (known limit below). Apex
   `ImportSetupSavesTest` `ingest29AGroupHereForTheMorningComesInMorningOnly`. Code:
   `availability.js`.

10. **A day's times run forward** (level-4 corpus, 2026-10-28).
    Clue: a time block written without AM or PM ("7:00 - 8:00") whose morning reading would be
    earlier than a block written above it on the same page.
    Meaning: it is the afternoon or evening, read on in order, and not asked: Dinner "6:00 - 6:45"
    under a 2:45 block is 6 in the evening, and the Evening Program "7:00 - 8:00" and Cabin Time
    "8:15 - 9:00" under it are 7 and 8:15 in the evening, never the morning before the camp's day
    starts. A time with nothing later above it is read by the camp-day rule (1 to 6 the afternoon,
    7 to 11 the morning), and a 5 or 6 o'clock one is still asked, morning or evening (ADR 0006);
    a 5 or 6 o'clock one still asked moves the day on only as its morning reading, so nothing
    under it is read on from a guess. A time earlier than a block above it whichever way it is
    read (written out of order) is asked.
    Example: an overnight camp's day written 9:00 to 3:35, then Dinner, Evening Program and Cabin
    Time without AM or PM (level 4, e.g. L4-009).
    Test: `reading.test.js` "INGEST-2.10: …" (an evening runs on from the afternoon; a 6 o'clock
    block under the morning is the evening). Counter-cases ("INGEST-2.10 counter-case: …"): a time
    written out of order either way round is still asked; a time with nothing later above it keeps
    the camp-day rule; `reading.test.js` "a 5 or 6 o'clock block without AM or PM is asked about"
    (written first, it is asked). Code: `structure.js` `readForward`.

11. **A grid on its side is stood up** (level-5 corpus, 2026-10-28).
    Clue: a heading row whose first one or two cells name its rows ("Group", or "Division,
    Group") and whose other cells are all time blocks with clock times, two or more ("Period 1
    (8:30 - 9:15)"), with rows under it that do not start with a time.
    Meaning: a row per group and a column per time block: read stood upright, the blocks as rows
    and the groups as columns, a division column as the division row over them. A cell merged
    across two blocks runs over both. Title lines stay where they are.
    Example: "Division, Group, Period 1 (8:30 - 9:15), …" then "Juniors, Bunk 1, Nature, …"
    (L5-001).
    Test: `weird.test.js` "INGEST-2.11: …" (stood upright; a merged cell). Counter-case: an
    upright grid with a time column is read as before. A special day's schedule from a file
    turns sheets itself and reads them as written (`c/shoreshSpecialSchedule` `fromFile.js`).
    Code: `sheets.js` `standUpright`.

12. **The time written in every cell** (level-5 corpus, 2026-10-28).
    Clue: two rows or more whose cells after the first all start with the same time range ("9-9:45
    Art", "9-9:45 Swim").
    Meaning: that time is the row's time block, and each cell is the rest ("Art"); the first
    column keeps its name ("Period 1 (9-9:45)"). The Monday column is a day like the others,
    never a second label column. A bare hour ending a range whose start is a time ("10:20-11")
    is its end, 11:00.
    Example: a page per group with no time column (L5-002).
    Test: `weird.test.js` "INGEST-2.12: …". Counter-case: one cell with a time in it is a cell.
    Code: `sheets.js` `timesOutOfCells`, `text.js` `timeTokens`.

13. **Letter codes read through their key** (level-5 corpus, 2026-10-28).
    Clue: two lines or more one under another, each alone in its row, "A = Archery" (or "A:
    Archery", "A - Archery"; a code of one to three letters or digits), most of whose codes the
    grid's cells are written as.
    Meaning: each cell of a time-block row that is exactly a code is its name (a heading row,
    "Time, 1, 2", is never rewritten); the key's lines, and a "Key:" or "Legend" line over
    them, are not part of any schedule.
    Example: cells "A", "B", … with "Key: A = Art, B = Ropes Course, …" under the grid (L5-003).
    Test: `weird.test.js` "INGEST-2.13: …". Counter-case: one line alone that looks like a key
    line ("Bet - Bunk 3", a page's title) is a title. Code: `sheets.js` `readKey`.

14. **Names apart by a word of one letter are lettered** (level-5 corpus, 2026-10-28).
    Clue: two names the same but for one word, a single letter in each, in any script ("Bunk A"
    / "Bunk B", "ניצנים א" / "ניצנים ב").
    Meaning: lettered as "Bunk 1" / "Bunk 2" are numbered: two names, never asked as a slip.
    Lettered with a letter outside A to Z, such a name's first words are its division, as
    "Yeladim 3"'s are ("Schedule A" stays one name, as before).
    Test: `weird.test.js` "INGEST-2.14: …". Counter-case: a Latin typo one letter apart
    ("Archery" / "Archrey", "Music" / "Musik") is still raised. Code: `names.js`
    `letteredApart`, `text.js` `divisionInTitle`.

15. **Two names one letter apart, both in wide use, are two names** (level-5 corpus, 2026-10-28).
    Clue: a pair one letter apart (rule 4's kind of slip, "letter") where each name is in at least
    three cells, the rarer at least half as often as the other, and one file uses both.
    Meaning: a slip is the odd cell, not half the schedule: two names, not asked ("כדורגל" /
    "כדורסל", soccer and basketball, each all week).
    Test: `weird.test.js` "INGEST-2.15: …". Counter-case: a rare spelling beside a common one
    ("Musik" twice, "Music" twenty times) is asked; each spelling only in files of its own (one
    counsellor's "Archary" all week) is asked; a name the camp already has is asked as before. Code: `names.js` `bothInUse`.

16. **A title in any script names its page** (level-5 corpus, 2026-10-28).
    Clue: a sheet, title or file name written in letters other than A to Z (Hebrew).
    Meaning: it is a name like any other: a sheet per group named "ניצנים - ניצנים א" names that
    group and its division, and a shared start of file names is cut back to a whole word in any
    script.
    Test: `weird.test.js` "INGEST-2.16: …". Code: `layouts.js` `isOnlyDayOrWeek`, `sheets.js`
    `sheetsNameTheirPages`, `distinctName`.

17. **A camp of one group** (level-5 corpus, 2026-10-28).
    Clue: (a) a workbook of one sheet, the sheet with a name of its own ("Otters", not "Sheet1",
    a day or a week); (b) a page of one column, days not across; (c) a by-activity page where one
    name sits once in every block, under a different activity block to block.
    Meaning: (a) the sheet names the page's group, not the file (a file's name is most often the
    camp's); (b) the page is that group's day (all-camp), sure; (c) the name is the group
    (by-activity).
    Test: `weird.test.js` "INGEST-2.17: …". Counter-cases: a comma-separated file is still named
    by its file; the same name in one column all day is an activity. Code: `layouts.js`
    `pageName`, `detectLayout`, `blocksCallTheRoll`; `sheets.js` `filesToPages` (`ownSheet`).

18. **Two activities in one cell** (Greg, 2026-10-28, level-5 decision 4).
    Clue: a cell naming two things with a slash or comma ("Swim/Art"), each of which the files
    also name on its own.
    Meaning: asked "Half the period each, or does the group split?" (the camp's word for group).
    "Half the period each" brings the cell in as one activity, named as written (a period is not
    split in two); "The group splits" makes it a choice of the two, as "A choice of" does; or
    leave it out. Two names the files never use alone keep the question "one activity or a
    choice of". Answered either way, a room written for the cell (rule 27, or after "@") is split
    the same way (import battle test, 2026-11-28), but only when every part is a place in its own
    right: written on its own as a room (a second line, or after "@") somewhere in the files, or a
    location the camp already has. "Art/Soccer" over "Room 12/Field B" lists Room 12 for Art and
    Field B for Soccer under Locations (rule 33), and the cell's own activity is at neither.
    Otherwise the room line is one room, as written, offered for the director to tick or not:
    "Art/Soccer" over "Arts/Crafts Room" lists "Arts/Crafts Room", never "Arts" and "Crafts Room".
    Rooms that don't line up one to one are each listed for the cell ("Room 12/Field B/Gym" under
    "Art/Soccer"), never as one joined place. One room under both ("Gym") is the cell's place, as
    before: half each, the activity named as written is at it; the group splits, each of the two
    is. A room an activity gets this way counts as any other cell's room (rule 33: Art at Gym in
    its own cells and at Room 12 here is asked where it usually is). Only a cell asked and
    answered as two activities is split this way; "One activity" on the "one activity or a choice
    of" question keeps its room line whole, as before. It was one place made of both rooms,
    "Room 12/Field B", offered for every such cell.
    Test: `weird.test.js` "INGEST-2.18: …"; `reading.test.js` "INGEST-2.18: …" (unanswered, only
    the real places; half each and the group splits, each room for its activity; a room line
    whose parts are not each a place stays whole; a part the camp has is a place; one activity on
    the general question stays whole; rooms that don't line up, each for the cell; one room under
    both, the cell's place, and when the group splits each activity's) and "INGEST-2.33: a split
    cell's room counts …". Code: `electives.js` `readElectives`, `placesAlone`, `splitPlaces`;
    `proposal.js` `placesFor`;
    `questions.js` `twoActivitiesCard`.

19. **An activity shown only by colour is asked** (level-5 corpus, 2026-10-28).
    Clue: a line alone in its row naming a colour ("Blue = Swim"; "Blue: Swim" or "Blue -
    Swim" under a "Key" or "Legend" line), below a time block of a grid that has blank cells,
    the colour no cell is written as, and the name no cell holds.
    Meaning: the activity was shown by its cells' colour, lost on export, so its cells are
    blank. Never read as free time without a word: asked "Where was Swim? The file showed it
    only in blue." "Add Swim with no times yet" brings it in as an activity with no times (0 to
    1 a week, everyone, to set on the setup screens); "Leave it out", or no answer, adds nothing.
    The card says how to bring its times in: type the name into those cells and upload again.
    Test: `weird.test.js` "INGEST-2.19: …". Counter-cases: a colour the cells are written as
    ("Blue" a team) is not a colour key; a title above the grid ("Blue - Juniors") is a title;
    a grid with no blank cell has no colour key. Code: `sheets.js` `readColourKey`, `proposal.js`
    `colourOnly`.

20. **Emoji in a name** (Greg, 2026-10-28, level-5 decision 1).
    Clue: a cell or heading with emoji in it ("🏊 Swim").
    Meaning: read without them ("Swim"); the import's notes keep them ("🏊 Swim is read as
    Swim."). A cell that is only emoji keeps them. ©, ® and ™ are part of a name ("Lego™
    Club") unless drawn as emoji.
    Test: `weird.test.js` "INGEST-2.20: …". Code: `text.js` `withoutEmoji`, `reading.js`
    `emojiNotes`, `plan.js` `importNotes`.

21. **An activity and its place in brackets** (Greg, 2026-10-28, level-5 decision 2).
    Clue: "Art (Barn)".
    Meaning: Art at the Barn, the Barn offered as a place on the screen, when the files have
    more than one activity at the Barn, or the camp already has a place of that name; otherwise
    one activity named "Art (Barn)". "Art @ Barn" always names a place.
    Test: `weird.test.js` "INGEST-2.21: …" (two activities at a place; one; a place the camp
    has). Code: `reading.js` `placesInBrackets`.

22. **A name the camp has renamed since** (Greg, 2026-11-17, after the AI test's item 65).
    Clue: a file, or a list (Activities, Divisions, Groups), names an activity, division or group
    by a name it had before a person renamed it in Shoresh ("Gym games", renamed "Gaga"), and the
    camp has nothing called that now.
    Meaning: asked as a similar name is, against the camp's name now: "Are “Gym games” and
    “Gaga” the same activity?", with the line "“Gaga” was called “Gym games” before it was
    renamed." "Same" reads it as Gaga; "Different" adds Gym games; or leave it out. Never added
    again unasked. A rename keeps the old name (the record's Former Names, newest first, ten at
    most); capitals or spacing alone are no new name, a name given back is no longer a former
    one, and a copied season keeps them: Undo of that copy, and the import screens in the new
    season, read the copy's record as any other (an import's record names every field it wrote,
    former names too). A group's or division's old name is asked about in
    Import last year only when it can mean one (one name now had it, and none has it now), since
    that import pairs bare names. An outside system sending an old name gets the same answer
    under its own rule (API-4.9).
    Test: `weird.test.js` "INGEST-2.22: …"; `lists.test.js` "asks about a name the camp has
    renamed since"; `FormerNamesTest`; `ImportUndoAsItWasTest`
    `ingest510ACopyAfterARenameIsReadAndUndoneWhole`; the shared examples
    (`ShoreshRuleExamples.json` `renamedFrom`: `RuleExamplesTest`
    `aRenameIsFoundAsTheImportScreensFindIt` and `renamedExamples.test.js`). Counter-cases: a name no one renamed is
    added as before; a name the camp still has, capitals, spacing and punctuation aside as imports match names (a second "Gym Games" set up), is that one, not asked; "Bunk 1"
    renamed in two divisions, or kept in another, is read as before. Code:
    `names.js` `formerNamesOf`, `similarPairs`; `FormerNames.cls` (`renamedFrom`, the Apex answer).

23. **A note line under a grid that mentions a time** (import battle test, 2026-11-27).
    Clue: a line alone in its row, in the time column, that has a time in it but does not start
    with one, and reads as a note: it starts with a bullet, a dash or the word Note, holds a
    sentence (";", or a full stop after a word and before a capital; "p.m." is no sentence), or is
    more than five words once its times are taken out ("• Early pickup group: leaves at 12:30 PM",
    "Note: the printed sheet said 11:00 PM"); often under a heading such as "Notes".
    Meaning: a note, listed in the import's notes like any other left-out line (rule 7); it is no
    time block, and neither it nor the heading above it starts a page, so it makes no group,
    division or program. A row whose label starts with its time ("11:00-11:45", "(9:00-9:45)",
    "Period 3", after an invisible direction mark) is a block as before, and so is a blank row
    whose block is named first ("Lunch 12:00-12:30", "Lunch 12:00 p.m. Dining Hall", or "Lunch"
    beside "12:00-12:30" where the times have a column of their own). The desktop never reads a
    line that does not start with a clock time as a block (`src/ingest/extractEntities.js` time-block rule); it reads one label
    column only, so the name-first block is Shoresh's own, kept as before.
    Test: `reading.test.js` "INGEST-2.23: …" (a note naming a time adds no block and no page; a
    note heading under a page per group makes no group, division or program). Counter-cases: a row
    that starts with its time stays a block, cells or not; a blank row named first stays a block,
    in one or two label columns, a long name or "p.m." in it; a blank row whose time follows an invisible mark stays a block.
    Code: `text.js` `labelStartsWithBlock`, `readsAsNote`; `sheets.js` `SectionReader.readRow`.

24. **Sheets named for their groups under one shared heading** (import battle test,
    2026-11-27).
    Clue: files of several sheets that name their pages (rule 7), each with a title line that is
    one and the same heading then the sheet's name ("Camp Pine — 2025 — Otters" on sheet
    "Otters", "Camp Pine — 2025 — Wolves" on sheet "Wolves"), the heading the same in every such
    file, of parts of its own or with a year, and not a file's own name.
    Meaning: each page is named by its sheet ("Otters"), and the heading is the camp's, not a
    division; it is listed once in the import's notes as left out, and nothing is asked about
    it. The title was read as division "Camp Pine" and group "2025 — Otters", and "2025 — PA"
    and "2025 — PB" were asked as the same group. The desktop names such pages by their sheets
    and never reads the line (`src/ingest/sheetGrid.js`). Kept as before: a heading that differs
    from sheet to sheet or from file to file ("Juniors - Bunk 1" in one file, "Seniors - Bunk 3"
    in the next: each page's division), one name alone, which may be a division ("Juniors - Bunk
    1" in Juniors.xlsx, or alone in its file), and a heading that names a week, a day or a date
    ("Camp Pine — Week 3 — Otters" keeps its week).
    Test: `reading.test.js` "INGEST-2.24: …" (each group named by its sheet, the heading no
    division and no group asked as similar; the heading listed once as left out). Counter-cases: a
    heading naming a week keeps its week; a file per division keeps its divisions, alone or with others; a heading that
    differs from sheet to sheet is still a division. Code: `sheets.js` `sheetNamesOverHeading`,
    `filesToPages`.

25. **A cell timed line by line** (import battle test, 2026-11-27).
    Clue: a cell that carries its own times, often over two blocks and one line per part
    ("9:30-9:40 Change / 9:40-10:10 Swim Lessons / 10:10-10:40 Open Swim /
    10:40-10:55 Change").
    Meaning: its name is the parts without their times and without a "Change" that stands alone
    between them (the passing time): "Swim Lessons - Open Swim"; "11:40-12:00 Change
    / 12:00-12:30 Open Swim / 12:30-12:55 Change" is "Open Swim". It was "Change -
    Swim Lessons - Open Swim Change", a six-line name on the schedule. The desktop
    reads it so (`src/ingest/extractEntities.js` `stripTimes`), though it drops "Change" anywhere
    in a timed cell; here a "Change" joined to a word keeps it: "Change/Gear Up 10:00", "Change of
    Pace 2:00", and "Change Over 9:00", which is passing time and no name.
    Test: `reading.test.js` "INGEST-2.25: …". Counter-case: Change joined to a word, with a time or
    not, is part of the name. Code: `text.js` `withoutCellTimes`, `cellName`.

26. **A list needs two names of two letters or more** (import battle test, 2026-11-27).
    Clue: a cell with "/", "," or ";" whose parts are not names: a group's number ("Baking
    with 4/5C"), a code ("B/D"), week numbers ("Water Slide Weeks 2, 4, 6-8").
    Meaning: one name, as written, with no question (a name ending in its weeks is the
    activity and the weeks it runs in, rule 34). A list (asked "one activity or a choice?")
    needs two parts of two letters or more, counted over every mark ("Soccer/Basketball 1, 2" is
    asked). A choice read without asking needs three different parts or more on one mark, each a
    name of two letters or more with no other mark in it, no "&" or "and", four words at most, no
    more digits than letters and no day's name, in a cell with no ":"; a list naming one of the
    camp's own groups or divisions ("Otters, Wolves, Herons") is asked, never a choice. "Water
    Slide Weeks 2, 4, 6-8" was read as electives "4", "6-8" and "Water Slide Weeks 2"; "4/5C"
    as a choice of "Baking with 4" or "5C". The desktop splits and asks so
    (`src/ingest/splitListCell.js` `strictSplit`, `looksListLike`; `buildPlan.js` for groups).
    Test: `electives.test.js` "INGEST-2.26: …". Counter-cases: a list of days or with a colon is
    asked, never read as a choice; a nested mark or a repeat is asked; a list of the camp's own
    groups is asked. Code: `electives.js` `listShape`, `readingOf`; `proposal.js` (who).

27. **A room written on a cell's second line is its place** (import battle test, 2026-11-27;
    coordinator's call 2026-11-27, Greg can change).
    Clue: a file whose cells are written as two lines, an activity over a room ("Art" over "101"):
    ten such cells or more, a fifth of its filled cells or more, and one second line under two
    different activities or more. A second line the file also writes as another activity ("Art"
    over "Drama") is no room ("Gym" over "Gym" is, and does not make Gym another activity: "Drama"
    over "Gym", or a slip "Gyms" over "Gym", is a room, the slip's spelling asked as any other;
    it was glued into one name, "Gyms Gym"), and only the grid's cells are read so: a
    heading on two lines stays the group's name. Most of the activities have one room each, or
    the second lines are no rooms ("Art / Rest", "Drama / Rest", "Art / Snack").
    Meaning: the first line is the activity and the second a place it may be at, asked on the
    review under rule 33 (it came in ticked, a place without asking, until Greg's decision of
    2026-11-27 superseded that). It was "Art 101", one activity per room and activity, and
    no places. The desktop reads a room printed under its activity so in a PDF
    (`src/ingest/textGrid.js`) and proposes places for the director to confirm
    (`src/ingest/locationsFromActivities.js`).
    Test: `reading.test.js` "INGEST-2.27: …"; `kinds.test.js` (a place left out reads "Left out"
    under remembered answers). Counter-cases: a few two-line cells, rooms that each hold one
    activity, or under a fifth of the cells keep both lines in the name, with no place; two
    activities in a cell are no activity and room; a second line under every activity is no room; a
    heading on two lines stays the group's name. Two activities over two rooms ("Art/Soccer" over
    "Room 12/Field B") are read as one cell and its room line, split with the cell when each part
    is a place in its own right, else one room as written (rule 18).
    Code: `sheets.js` `writesRooms`, `sectionToPage`.

28. **A cell over blocks written a line for each gives each block its line** (import battle test,
    2026-11-27; coordinator's call 2026-11-27, Greg can change).
    Clue: a cell merged over two blocks or more, written on as many lines, none with a time, each
    line (or each part of one, split at "/", "," or ";") written alone in another cell of the file
    ("Art / Swim" over "Music" across two blocks, with Art, Swim and Music elsewhere).
    Meaning: the first block has the first line and the second the second, each its own activity
    for one block. A name wrapped over two lines ("Outdoor" over "Adventure"), or the same words
    written on one line anywhere in the file, stays one name over the blocks, as before. With more or fewer
    lines than blocks it stays one name over them all, and when its lines are activities the
    review's notes say so once ("… is
    over 2 time blocks without a line for each, so it is one activity over both"). In a file that
    writes rooms (rule 27) a two-line cell is an activity and its room, not two activities. It was
    one activity, the lines joined, over both blocks. The desktop reads a merged cell as one entry
    over its blocks (`src/ingest/sheetGrid.js`, `docs/adr/2026-08-24-merged-cell-multiblock-ingest.md`);
    a file that says block 1 is the first line means two activities.
    Test: `reading.test.js` "INGEST-2.28: …". Counter-cases: a name wrapped over two lines, the same
    words on one line elsewhere, and a two-line cell in one block keep one name. Code: `sheets.js`
    `cellLines`, `linePerBlock`; `plan.js` `importNotes`.

29. **Times written in cells are said on the review** (import battle test, 2026-11-27;
    coordinator's call 2026-11-27, Greg can change).
    Clue: a cell read as an activity (or a group, in a file by activity) with a time of its own
    that the blocks it is over don't hold ("Puppet Show 2:15-2:45" in the 2:00-2:40 row; a name
    repeated into the next block is over both), or with more than two times (a period with its own
    parts, rule 25).
    Meaning: the activity is read in its row's block, as before, and the review's notes say the
    times were not kept, naming the first three such cells in the order the files are read and how
    many more: "Times written in cells are not kept; each is in its row's time block: “Story Time
    2:15-2:45”, … and 1 more." A cell with more than two times is named by what it is read as,
    with the times it writes, each once ("Swim (9:40, 9:50, 10:10)"; it was "Swim" alone, which
    showed no times). A time inside its row's block ("Lunch 12:00-12:45" in the 12:00-12:45 row), a cell
    in a column that is read as no group's, and a cell that is only a time say nothing. It was
    dropped without a word. The desktop drops the times too (`src/ingest/extractEntities.js`
    `stripTimes`) and says nothing.
    Test: `reading.test.js` "INGEST-2.29: …". Counter-cases: times inside the row's block, in a
    column not read, or none, have no note. Code: `layouts.js` `ownTimes`; `reading.js`
    (`timedCells`); `plan.js` `importNotes`.

30. **A group empty every afternoon is here mornings, whenever it leaves** (import battle test,
    2026-11-27; coordinator's call 2026-11-27, Greg can change).
    Clue: a new group that, on each of its days (two or more), is blank in the afternoon blocks the
    other groups have from one block on to the end of the day, those being half of that day's
    afternoon blocks or more, though it leaves at another time on another day (after a 12:00 Lunch
    on Monday, before it on Friday).
    Meaning: it comes in Morning only, listed under "Shoresh read these as" with All day, as rule 9
    does (review.md INGEST-5.9). A new afternoon block it still has cells in (its Lunch at noon) is
    read as a morning block, so Morning only keeps it, and the review's notes say so ("Lunch
    (12:00–12:45) is read as morning: Bunk 1, Bunk 2 are here for it and then go home"). Where such a block
    is the camp's own, a group read as here mornings is not here for it (gone home at noon, rule
    9), or a group read as here afternoons has it, the group stays all day: the block would
    otherwise be scheduled for a group gone home, or taken from one that is there. It was all
    day, scheduled until the end of the afternoon. The desktop has no such rule.
    Test: `availability.test.js` "INGEST-2.30: …". Counter-cases: leaving for the last block only,
    or an afternoon there on one day, stays all day; a morning group gone home by noon keeps the
    noon block an afternoon one; answered All day, the block is an afternoon one again. Code: `availability.js` `emptyEveryAfternoon`, `lateMorning`, `readAvailability`;
    `plan.js` `blockRecords`, `importNotes`. The level-3 corpus truth follows it
    (`scripts/import-corpus/level3.js`).

31. **Three spellings or more are one question** (import battle test, 2026-11-27; coordinator's
    call 2026-11-27, Greg can change).
    Clue: three names or more of one kind joined by similar pairs that are asked, none of them
    answered on its own (or remembered) and none of the names paired with a name the camp has:
    "Music" most days, "Musik" once, "Muzic" once. With such a pair or answer, the pairs keep
    their own questions, so the camp's name still wins and "keep them all" is never offered for
    names already the same.
    Meaning: one card, "Are these the same activity?", that lists every spelling with how often
    the file has it and offers "Same: call them all …" for each, "Different: keep them all", or
    leave them out. The name chosen is the one kept for all of them; the answer is remembered
    under the card's key (`spellings|activity|Music|Musik|Muzic`) and reads in camp words under
    remembered answers, to forget only (it is a name). It was one question per pair: five for four
    spellings, whose answers could disagree. Two spellings are still one pair's question. The
    answer is remembered for those very spellings: a later file with a spelling more or fewer asks
    again. The
    desktop proposes one merge per pair (`src/ingest/nearDuplicateNames.js`
    `findNameVariantCandidates`).
    Test: `names.test.js` "INGEST-2.31: …"; `kinds.test.js` (in camp words). Counter-cases: kept
    apart, all three stay and none is renamed, also with a capitals slip (rule 2) read as one of
    them; two spellings are still one pair; a spelling paired with a name the
    camp has, or a pair answered alone, keeps the pairs' questions. Code: `names.js` `spellingGroups`,
    `spellingAnswers`, `mergesFrom`; `reading.js`; `questions.js` `pairCards`, `spellingCard`;
    `plan.js` `answersToKeep`; `shoreshLearned/kinds.js` `spellings`.

32. **A division gone after Lunch still calls a roll** (Greg, 2026-11-27: "Especially if we know
    there is a mistake, why not fix it?").
    Clue: a page rule 6 would leave unsure because some blocks do not name every group, where
    those blocks name the same shorter set of groups, each once, in two blocks or more (a
    half-day division gone home after Lunch), and a block that names every group lists them all
    in one cell (everyone under Lunch), each also written alone somewhere on the page ("Arts &
    Crafts" is one name, and "Archery / Canoeing" a period split in two, not a list).
    Meaning: those blocks call a roll too, so the page is by-activity when four fifths of its
    blocks call the full roll or a repeated shorter one, and the full ones are not simply one
    per column (that page reads both ways and is asked, as before, even with a division gone
    after Lunch). A page whose full blocks have one name in each cell (groups across, one of them
    off each block) is asked, as before. A shorter set written in one block only (a blank cell),
    or with a name twice, still counts against it.
    Example: Archery, Canoeing, Drama, Gaga, Lunch across; Otters, Herons, Wolves and Foxes in
    every morning block, only Wolves and Foxes in the three after Lunch: by-activity, its
    half-day groups Morning only (rule 30). It was asked, and read all-camp unanswered (level-3
    corpus L3-030 and two more; now 320 of 320 perfect).
    Test: `reading.test.js` "INGEST-2.32: …" (counter-cases: a rotation one per column with a
    division gone after Lunch is still asked; groups across with one off each block, one name a
    cell, is asked; an activity named with "&", or a period split in two, is no list; a shorter set in one block only is not
    a roll).
    Code: `layouts.js` `blocksCallTheRoll`.

33. **Cell text that may be a place is asked, never assumed** (Greg, 2026-11-27: "most schedules
    will not come with a location that is the same name. We can ask. But we should not assume.
    This is why there is a location import that is separate." Supersedes rule 27's place that came
    in ticked.)
    Clue: cells that name a place the camp does not have, as a room on the second line (rule 27)
    or after "@" ("Archery @ Field").
    Meaning: the review lists each such place under Locations, unticked, with the activities it is
    written for, each once (a Lunch in three programs reads "Lunch"; it was "Lunch, Lunch,
    Lunch"): one question, "are these places?". Only a place ticked comes in, and only then is
    an activity linked to it. An activity, set time or Lunch written at two places or more, one or
    more of which come in, is asked "Where is “Archery” usually?" (in each program, for a set
    time in two), one of them or "No usual location", which it is until the director picks one;
    a pick whose place is later left out is none again. A room written under a split cell counts
    for each of its activities the same way (rule 18). Unticked or unanswered, the activity has
    no place, and its name never takes the room text; the review says a place only when it comes
    in. A place the camp already has, by name, is the place of an item written only there, as
    before.
    With no places, the Roots card for activities with no place opens Locations, whose import
    brings them in.
    Example: "Art" over "101" in every cell, "Drama" over "Gym", and once over "Studio": Art and
    Drama come in with no place, 101, Gym and Studio listed unticked; Gym and Studio ticked, Drama
    is asked its usual one, none until picked.
    Test: `reading.test.js` "INGEST-2.33: …" (rooms unticked; ticked, each activity at its room; a
    room not ticked stays out; two rooms ticked asks the usual one, none until picked, the pick its
    place; one room ticked is asked too; a pick unticked is none again; no room ticked asks
    nothing; "@" places the same; a set time in two programs is asked in each; a place lists each
    activity once; a split cell's room counts toward the usual place; the review names a room
    only once it comes in); `kinds.test.js` (the usual place in camp words). Code: `items.js` `placesOf`; `proposal.js` `placesFor`; `questions.js`
    `usualPlaceCard`; `shoreshLearned/kinds.js` `usualPlace`.

34. **An activity named with its weeks runs in those weeks** (Greg, 2026-11-27: "Set the
    weeks."; refines rule 26, which kept "Weeks 1, 3, 5-7" as part of the name).
    Clue: a cell whose name ends with the weeks it is for, before any place or times: "Water
    Slide Weeks 2, 4, 6-8", "Water Slide (Week 3)", "Water Slide Week 1 (Pond)", "Hike Week 1-2,
    Week 4". Ranges and lists are read as written ("6-8" is 6, 7 and 8). A name with a week in
    it ("Week 1 Kickoff", "Spirit Week") is a name.
    Meaning: the activity is the name without its weeks, one activity, and a new one runs only in
    those weeks of the season, as the weeks unticked on the Activities screen (a week off, the
    same record): "Water Slide runs in Weeks 2, 4, 6, 7 and 8." on the review. Week 2 is the
    season's week named a word and 2 ("Week 2"), as a file's own "Week 2" sheet is matched; by
    its place in the season when no week is named so ("Week of 6/21", "Session 1 Week 2"). A week number the season doesn't have
    is said ("the files name Week 9, which the season doesn't have"), never guessed; when it
    names none the season has, or every week, it runs every week. When the same activity is also
    written without weeks, those cells win: it runs every week, and the review says so ("runs
    every week: the files have it in other weeks too"). A set time named with weeks runs every
    week ("is at a set time, so it runs every week"). An activity the camp already has, or an
    elective's choice, keeps its own weeks, said ("its weeks stay as they are"); a name left out
    says nothing. In a season
    with no weeks yet, the weeks the import adds from the season's dates are added for it too.
    Undo takes its weeks off away with it.
    Test: `__tests__/weeksWritten.test.js` "INGEST-2.34: …" (the weeks read off a name, before a
    place or times, the word written again; one activity running in them, off in the others; a
    week matched by its name; a season with no weeks yet; a week the season doesn't have; a set
    time; an activity the camp has; weeks named by dates or sessions); `ImportWeeksOffTest.cls`
    (the weeks off come in, and Undo takes them away). Counter-cases: a name with a week in it;
    written without weeks elsewhere, every week named, or none the season has: every week. Code:
    `text.js` `weeksNote`, `cellName`; `weeksWritten.js`; `proposal.js`; `plan.js` (`offWeeks`,
    `importNotes`); `ImportItemWrites.cls` `saveWeeksOff`.

35. **A time Excel keeps as a fraction of a day is a time, in both readers** (architecture
    review, 2026-11-30).
    Clue: a cell that is only a decimal under 1, as a General-format cell or a CSV saved from Excel
    shows a time: "0.375" (9:00), "0.4375" (10:30), "0.5" (noon), "0.3854166666666667" (9:15).
    Meaning: it is that time, read the same by Import last year's schedule reader and by Bring in
    choices (one module, `cellMeaning.js`, both readers use). Six decimals or more is Excel's
    rounding of a time, read to the nearest minute, as before; fewer is a time only when it falls
    exactly on a five-minute mark, so "0.1" (2:24) and "0.3" stay the numbers they are. Only 9:15-style
    long fractions were read before: a time column of round times stayed numbers, and the sheet
    was read with no times or not at all.
    Test: `__tests__/cellMeaning.test.js` "INGEST-2.35: …" (each fraction; the schedule reader's
    time blocks; the choices reader's periods). Counter-cases: "0.1", "0.3", "0.05", "0.0", "1.5",
    "12" and a name are not times. Code: `cellMeaning.js` `cellText`; `sheets.js`;
    `shoreshChoicesReader/cells.js` `cellAt`.

36. **A time block named by its number is a time block, in both readers** (architecture review,
    2026-11-30).
    Clue: a row label that starts by naming a block with its number: "Period 2", "Per 2",
    "Per. 2", "P2", "Period #2", "Block 3a", "Session 4", "Activity 1", "Perek 1", "Chug 2", or
    the number first, "1st Period", "2nd Block".
    Meaning: a time block, read the same by both readers (`cellMeaning.js` `numberedBlock`), in a
    row label or a choices sheet's column heading ("Monday 1st Period" is Monday, Period 1). On a
    schedule with no times written it is a block with no times, left out with what is in it and
    said, as "Period 1" always was; a choices planner reads its row as
    that period ("P1" and "1st Period" are Period 1). Before, the schedule reader knew only
    "Period 2", "Block 2" and four other words with the number after them, and the choices reader
    only "Period", "Per", "Block" and "P", so a schedule written "P1, P2, P3" was not read at all.
    Test: `__tests__/cellMeaning.test.js` "INGEST-2.36: …" (each label; the schedule reader's rows;
    the choices reader's periods; the choices reader's headings, "Monday 1st Period"). Counter-cases:
    "P.E.", "Pool", "Periodic table", "Bunk 2" and "2nd" name no block; "1st Session" or "P2"
    alone in its row, with no time, is a title line naming the grid under it, as before
    (`reading.test.js` "INGEST-2.36 counter-case: …"). Code: `cellMeaning.js` `numberedBlock`; `text.js` `looksLikeBlockLabel`,
    `labelStartsWithBlock`; `shoreshChoicesReader/planner.js`, `headings.js` `periodLabel`.

37. **A row of one name across every group, with no time, is a time block** (architecture review,
    2026-11-30).
    Clue: inside a grid, after its first time block, a row whose label has no time and whose every
    filled cell, two or more, is that label ("Lunch | Lunch | Lunch | Lunch"), with a time block
    after it.
    Meaning: a time block with no times, left out with what is in it and said ("Lunch has no times
    in the file, so it is left out with what is in it."), never the next grid's heading row: the
    groups under it stay the groups above it. Before, it was read as a heading, so the afternoon
    was filed under a group called "Lunch", without a question. A row naming different things is
    still the next grid's heading, as before; a "Lunch" written once across a merged row is a title
    line, as before; and a division written across every column with a heading after it
    ("Seniors | Seniors | Seniors", then "Time | Oak | Pine") is a banner over the next grid, as
    before.
    Test: `__tests__/reading.test.js` "INGEST-2.37: …". Counter-cases: "a row naming different
    things is the next grid's heading, as before"; "a division written across every column above
    the next grid is no time block". Code: `sheets.js` `SectionReader.isUntimedBlock`.

38. **One choice written two ways in two lists is one activity** (architecture review,
    2026-11-30).
    Clue: two elective lists the director reads as choices name one choice in two spellings that
    read as one name (rule 2's fold): "Arts & Crafts" in one, "Arts and Crafts" in the other.
    Meaning: one activity, named as the files first write it, and each list's offering points at
    it. Before, the second offering pointed at an activity that was never made, and the save
    refused the whole import.
    Test: `__tests__/electives.test.js` "INGEST-2.38: …". Code: `electives.js` `electiveRecords`.

39. **A day heading, and a choice written with a slash, read alike in both readers**
    (architecture review, 2026-11-30, and its review).
    Clue: a heading cell that names a day and little else ("Monday", "TUESDAY 6/30", "Wed - Rain
    plan", "Day 3"); a choices cell with a slash and no spaces around it ("Archery/Swim").
    Meaning: a day heading is up to three words after the day's name, or two after its number, in
    thirty characters at most, the same on a schedule (the row that starts the next grid) and on a
    choices planner (its days row); the planner read one word only before. A choices cell
    "Archery/Swim" is two choices only when every part is one of the camp's activities; else it is
    one name ("Arts/Crafts"), as before. A schedule cell still splits on "/" as rule 26 says.
    Test: `__tests__/cellMeaning.test.js` "INGEST-2.39: …". Counter-cases: "Monday Night Live
    Show" heads no day; "Arts/Crafts" and "Archery/Crafts" stay one name. Code: `text.js`
    `dayHeadingOf`; `sheets.js` `dayHeading`; `shoreshChoicesReader/planner.js`,
    `cells.js` `choicesInCell`.

40. **Leave it out on two names adds neither** (ADR 0006 §8 and §11; mutation testing,
    2026-12-04).
    Clue: a question about two names that may be one ("Robins" all week, "Robinns" once), answered
    "Leave it out for now".
    Meaning: neither name is added this time, and nothing under either: an activity's cells, a
    group (no group record is made, and none of its cells is read), or a division (none of its
    groups is made). The card says so ("Neither is added this time."). Beside a name the camp
    already has, only the file's spelling is left out ("“Robinns” is not added this time.") and
    the camp's name stays as it is. Answered the same, the names are one, made once under the
    name kept.
    Test: `names.test.js` "INGEST-2.40: …" (a group's two names; a division's two names;
    counter-case: answered the same, the group is made once); `classify.test.js` "merges only as
    answered, and leave-out leaves both out" (an activity's). Code: `reading.js`
    `leftOutByPairs`, `applyNames`; `questions.js` `pairCards`.

## With the classification rules

- A division of one is a whole division for classification rule 7: an item only CIT has in one
  repeating slot is a set time, like any division's. An item CIT has at different times stays an
  activity ("an activity only CIT does, at different times, stays an activity").
- Rule 1 runs before classification rule 8: a division read as one group (Juniors, its bunks
  always together) is that group, with no division of its own, and is not re-divided ("a
  division read as one group (rule 8) is not split or re-divided by rule 1").

## Known limits

- Rule 12 needs the time to be the same across a row; a page whose cells in one row give
  different times is read as before. Rule 13 reads a key on the sheet it is on, not one on a
  sheet of its own. Rule 21 reads a place one activity has ("Swim (Pool)", "Lunch (Dining
  hall)") as part of the name: write "Swim @ Pool" to name the place.

- Rule 3 reads a plain plural too: "Arts" twice where "Art" is used ten times in the same blocks
  is read as Art. It is shown in the notes; a camp that means two activities answers nothing
  today and must rename one on the activities screen.

- Rule 7 needs two schedules or more: a single page with a note line under its title is still
  named by the note (the last title line); its own title is listed as left out.

- Rule 9 needs every cell a group has to be on its side of noon; rule 30 reads a division that
  eats a Lunch at 12:15 and then goes home, when the afternoon after it is half the afternoon or
  more. Rules 9 and 30 read only new groups: a group the camp has keeps its own choice. Under
  rule 30 the block it is still here for is a morning block for every group, so a half-day group
  that leaves before it on one day is scheduled in it that day.

## What stays the same

- A pair involving a name the camp already has is still asked, as before.
- A name rules 2 or 3 would read as two different names is asked.
- A remembered answer about a pair wins over rules 2 and 3 ("a remembered answer about the pair
  still wins").
- Everything after reading uses the read name: remembered answers (a group's division,
  `division|CIT`) and deleted items (`deleted|Activity||Swim Return`, which also folds spelling)
  are keyed by it.
