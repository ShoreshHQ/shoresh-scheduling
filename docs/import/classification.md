# Import: fixed, recurring, or activity

> **Sub-protocol INGEST** of the [Shoresh protocol](../protocol/README.md). It sits on CORE
> layers 1-3 and 6 ([core.md](../protocol/core.md)) and carries out CORE layer 3. Rule n here
> is statement `INGEST-3.n`.

How "Import last year" decides what each name in a schedule is. The definitions are Greg's
(wiki `decisions/0004-fixed-and-recurring-events-stay-separate.md`, the glossary, and the
ingestion plan's classification protocol, 2026-10-27):

- **Fixed activity:** every group in the program, the same block, every day. Nothing else is
  ever in that block.
- **Recurring activity:** a set, repeating item that leaves its block free on other days or for
  other groups: the same time for many groups but not all (lunch by division), or every group but
  not every day (an all-camp activity twice a week).
- **Activity:** everything else, placed by the scheduler.

They never overlap: one name has one kind in a program. The import tries fixed first, then
the activity clue of rule 2, then recurring (rules 3 and 7). Getting this wrong on an ordinary
camp is a bug, not a question.

Code: `force-app/main/default/lwc/shoreshImportEngine/classify.js` (`classifyName`). Tests:
`__tests__/classify.test.js` unless another file is named.

## What the grid gives

For one name in one timetable, week by week, the import groups its cells into **patterns**: the
same **slot** (start block and length), the same **days**, and the **groups** that have it
exactly there on exactly those days. Three clues come from that: **who** (which groups, and
whether they are whole divisions), **when** (which slot, which days), and **repetition** (on how
many days, and whether it is the same each week).

## The rules

Refined 2026-10-27 after an independent review, and again after a second one that found silent
misreads from clues too weak to decide on their own: a weak clue never decides silently; where
the grid really supports both readings the director is asked. Each rule is clue, meaning,
example, test.

1. **Every group present, same slot, every day → fixed.**
   Clue: in each of the name's slots, every group has it on every one of its own days there, and
   no other activity is ever there. Judged group by group: a day a group is away does not count
   (no cells that day, a trip or special event, an "Off"/"Away" cell); a group that is there but
   never has the name in that slot means it is not fixed. A group that is there with the slot
   empty, or with another activity in it, even once, means it is not decided as fixed: rule 9
   asks (Greg 2026-10-28; this replaces the earlier silent tolerance of empty cells). A cell
   spelled otherwise and still asked as a similar name ("lunch" beside "Lunch") does not break
   it. A week without the name at all (a travel week) only has to leave the slot free. A name
   fixed in two slots is two fixed activities, one per block. Two days of evidence at least
   (rule 4).
   Example: Carpool at 08:40 and at 15:40, Group Time at 09:00 (plant camp); Carpool every day
   with Bunk 3 on the Zoo trip on Wednesday. Not fixed: Carpool for three bunks every day, the
   fourth bunk never (blank or at another activity then).
   Test: "every group, same time block, every day, nowhere else"; "rule 1: fixed at two times a
   day"; "rule 1: a bunk on a trip / with no cells / off on Wednesday does not break a fixed
   Carpool"; "rule 1: a group that never has the name in its slot is not fixed"; "rule 1: a cell
   spelled otherwise does not break a fixed Lunch".

2. **One name, one kind: a group has it at three or more times → activity everywhere.**
   Clue: in one week some group has the name in three or more different slots. That is placed
   like a scheduled activity, so the name is an activity in the whole program, even where another
   group or division happened to have it in a steady slot. Checked before anything is asked.
   Example: Bunk 2 has Sports in Period 2 Monday, Wednesday and Friday while the other bunks have
   it at varying periods; Juniors do Art together on Monday while Seniors rotate it.
   Test: "rule 2: one bunk's steady Sports …"; "rule 2: Juniors together for Art once …"; "rule 5:
   a division together, but at three or more different times a week".

3. **Held, and the grid shows it repeats → recurring.**
   Clue: every placement is held (whole divisions of the program, most groups at once, one group
   in its one slot on most days, or a group in its own slot, rule 12), the same in every week
   that has it, and the grid shows repetition: the same groups in the same slot on two days or
   more; every group together (or most of them: an all-camp moment, even once a week); or the same
   slots in two weeks or more. A
   stagger repeats when each division has its slot on two days or more (Swim for one division in
   Period 2 and the next in Period 3, every day). One record per pattern.
   Example: Lunch 1 to 3, Menucha, Ruach, Shabbat, All Camp Activity, CIT's blocks (plant camp).
   Test: "staggered by division"; "everyone on one day"; "rule 2: everyone but one group"; "rule
   3: one group at the same time on most days"; "rule 3: the same slot in two weeks is enough
   repetition".

4. **Small grids need two days of evidence.**
   Clue: fixed, and recurring by repetition, need the name on two days or more. In a one-day file
   only every group together may be read as recurring without asking; nothing is read as fixed.
   The two days may come from the same groups' other timetable (a Friday read as a program of its
   own, fixed at that time in the main one). "Most groups" means at least three groups and two
   thirds, so with three groups two bunks of different divisions together once is an activity.
   Test: "rule 4: a one-day file reads nothing as fixed"; "rule 4: with three groups …"; "rule 4:
   Lunch for everyone on a Friday of its own is fixed when fixed at that time Monday to
   Thursday".

5. **The weeks agree, or it is asked.**
   Clue: weeks that have the name must show it in the same places (group, day, slot). A week
   without it (a special or travel week) is not a change, nor is a group away on a day (a trip,
   off, no cells), the same excuse as rule 1. Another activity in its place is a change.
   Example: Juniors' Flag every day; in week 2 Bunk 2 is on the Zoo trip Wednesday: recurring.
   Test: "weeks in the files must agree"; "rule 5: a week without the name is not a change of
   time" (empty, and other activities there); "rule 5: a bunk on a trip one day in week 2 is not
   a change of time"; "rule 5: the slot taken by another activity in week 2 is still asked".

6. **Anything else → activity.**
   Clue: some placement is held by nothing above (a group alone at a time it does not repeat), or
   the groups together are not a real division. A division is every group of it in the program
   that week, not only the groups that have the name: two bunks of different divisions together
   are never a division, in a one-week or a several-week file. A bunk whose cell there is the name
   spelled otherwise, still asked ("Swim Returning"), counts as having it until answered.
   Example: Sports, Water Play, Art, Clay (plant camp); every level-1 and level-2 rotation.
   Test: "a rotation is activities"; "two groups of different divisions together once"; "rule 6:
   two bunks of different divisions together in both weeks are an activity"; "rule 6: a division
   is every group of it in the program, a cell spelled otherwise counting until answered"; "similar
   names: Swim and Swimming …".

7. **One or more whole divisions together at once → recurring, even once (Greg 2026-10-27).**
   Greg: "multiple groups go at once. It's a recurring activity. If I had more than one week it
   would show the same groups going every week at the same time." Clue: every placement is held,
   the weeks agree, and some placement is every group of one or more divisions of the program
   together, even once in a one-week file. This replaces the earlier "genuine split" question.
   Rule 2 comes first (a name some group has at three or more times is an activity everywhere);
   bunks of different divisions together that are not whole divisions are rule 6 (activity).
   Example: Lunch 4 and 5, Swim and Swim Return (plant camp: Garinim and Pirchim at Swim on
   Monday, Arazim, Garinim and Pirchim on Wednesday); Library time, all of Juniors once on
   Wednesday (`walkthrough.test.js`); Aleph and Bet at Color War Practice once.
   Test: "rule 7: one division once in a one-week file is recurring"; "rule 7: a division
   together at different times on two days, nobody else, is recurring"; "rule 7: one division's
   single Lunch 4 …"; "rule 7: Juniors' Library Wednesday and Campfire Thursday …"; "rule 2
   before rule 7 …"; "rule 7: whole divisions together are a set time, even once" (three grids,
   and two bunks of different divisions: activity).

8. **A division whose bunks always move together is one group (Greg 2026-10-27).**
   Greg: "if all groups in a division are moving at the same time to activities, then there is
   really 1 group in the division. So they really just don't have divisions, they have groups."
   Clue, read before anything above: every bunk of a division has the same cell in every time
   block of the files (blocks where the whole division has nothing do not count). Then the
   division is read as one group, named as the division ("Juniors", clearer than "Bunk 1, Bunk
   2"), with no division of its own, and the import's notes say so ("Bunk 1, Bunk 2 always do
   the same thing at the same time, so Juniors is set up as one group"). A division whose bunks
   differ in even one block stays a division of bunks. Rule 7 then applies only to real
   divisions: a travelling division's activity met once or twice a week is an activity.
   Evidence first, as rule 4 for fixed: the division has cells on two days or more and in three
   time blocks or more; a one-day or one-block file keeps its bunks, with no note.
   Not merged, with a note saying why, when: the camp already has one of the bunks in that
   division (its setup wins; they are matched as usual; a bunk of that name in another division
   does not count); another group in the files has the division's name; or a remembered answer
   about one of the bunks' identity (a deleted group, its division, which group, a group
   spelling) would otherwise stop applying. Other remembered answers (a cell the files disagree
   on) do not count.
   Re-import: a camp group named as the division (rule 8's reading last time) is matched again,
   so the same file gives the same groups. If the bunks now differ, the director is asked "Split
   Juniors into its groups?"; until answered Juniors stays one group, with its first bunk's
   schedule, never split silently.
   Code: `together.js`, applied in `reading.js` before classification.
   Test: "rule 8: …" (one group with its note; one differing block keeps the bunks; the
   travelling camp's activities are activities; bunks the camp already has; a bunk of that name
   in another division; re-importing the same file; re-imported with the bunks differing; a
   one-day and a one-block file; a remembered deleted bunk; a remembered answer not about
   identity).

9. **Looks like it is for everyone, but not on some day → asked what it is (Greg 2026-10-28).**
   Greg: "if shoresh searches and sees 1 activity that looks like it is for everyone but on 1 day
   it wasn't it should ask to clarify what the thing is first". Fixed means it does not move, is
   there every day for all groups, and never changes.
   Clue: in each of the name's slots, every group has it on most of its own days there (more days
   with it than without), and on some day a group that is there has that slot empty or another
   activity in it. Away days are excused as in rule 1 (no cells, a trip or special event,
   "Off"/"Away") and never cause the question. Rule 2 comes first: a group with the name at three
   or more times makes it an activity, not asked. A week without the name that puts another
   activity in the slot is not asked about (rule 1's travel-week check; the other rules decide).
   Then the director is asked (ask C): fixed, recurring, or activity, or leave it out. Until
   answered it is not set up as fixed.
   Example: Carpool every morning for all four bunks, except Bunk 3 on Wednesday, whose cell is
   empty or says Drama. Not asked: Bunk 3 without Carpool on two days of five plus once at Drama
   (fewer days with it than without), so it does not look like it is for everyone.
   Code: `fixedness` in `classify.js`; the card's wording is `kindWhy` in `questions.js`.
   Test: "rule 9: another activity / an empty cell in the slot for one bunk one day: not
   decided, the director is asked"; "rule 9: not everyone on most days … is not asked as fixed";
   "rule 9: rule 2 comes first …".

10. **What Shoresh already knew: a tiebreaker on a question, never a rule (Greg 2026-10-28).**
    Shoresh ships knowing some common camp names and their usual kind (fixed activity, recurring
    activity or activity): the list is `shoreshPatterns/campWords.js`, one reviewable file. It is
    used only where rules 1-9 above already ask (A, B or C below), and only as a Suggestion on
    that card: the usual kind's button is marked and the card says "Suggested from what Shoresh
    already knew". It is never chosen for the director and never applied on its own. The grid
    always wins: a camp word never changes a kind the grid decided, never adds, removes or answers
    a question, and never changes what the import reads. A kind the card does not offer (Carpool
    usually fixed, on a card that has no fixed answer) is not suggested. A camp's own remembered
    answer, and its answers to names of the same pattern ("Carpool 1" for "Carpool 3"), come
    first, even a single one (MEMO-6.5, MEMO-6.10).
    Matching: the whole name, with capitals, accents, spacing and punctuation ignored, "&" read as "and",
    and a trailing number dropped: "CARPOOL", "Carpool 2", "Carpool2" and "car pool" are Carpool;
    "Carpool Duty" is not. Each entry may list other spellings ("Busses" for Buses).
    Names that are often more than one kind are left out: Swim, Clean Up, and the meals and rest
    (Lunch, Snack, Rest Hour), whole-camp at some camps and staggered at others.
    Code: `builtInSuggestion` in `shoreshPatterns.js`. Test: `shoreshPatterns.test.js` "INGEST-3.10:
    …"; `classify.test.js` "INGEST-3.10: camp words never change the reading"; the measure on
    asked cases is `shoreshPatterns/__tests__/campWordsMeasure.test.js`.

11. **A recurring activity in a fixed activity's time block → asked in the review (word walk B,
    2026-11-12).**
    Clue: a new recurring activity (rules 3 and 7) has cells, on a day that is not a special day,
    in a time block a fixed activity of the same program holds that day: one this import adds or
    one the camp has (at the block an update moves it to; on its early day from earlier,
    CORE-3.7). A fixed activity holds its block every day for every group, so the save would
    refuse the two ("would both have Bunk 1 in Lunch on Friday") where nothing can fix it.
    Meaning: one question per name and program in Needs a look (CORE-6.12), naming both: "What is
    “Field day” at Lunch on Friday, where “Lunch” is?" (key `clash|<program>|<name>`). Its answers:
    **A recurring activity, not at Lunch** (its records lose the blocks the fixed activity holds
    on any of its days, split into the runs left), offered when anything is left, and then
    pre-selected, so the import saves cleanly unanswered (desktop ADR
    2026-10-11-import-special-days-and-field-trips: an event never claims a fixed Lunch's block,
    the run splits around it; a special day only when the director says so); **A special day**,
    offered when its cells fill each of its group-days (three quarters of the blocks, as a
    special day's name does): noted as a special day on its days (SPECIAL-1.5, set up later),
    which also leaves those days out of "every day" for the other names; and **Leave it out for
    now**. With nothing left around it and not filling the day, only Leave it out is offered and
    nothing is pre-selected: it is a question left, counted. A file that prints Lunch inside the
    run already splits it, and nothing is asked. Every other clash the save would refuse (a new
    fixed activity over a recurring activity the camp already has among them) is rule 16's.
    Code: `clashes.js` (`settleClashes`); the card is `clashCard` in `questions.js`. Test:
    `__tests__/clashes.test.js` "INGEST-3.11: …"; the screen's "INGEST-3.11: a recurring
    activity over the camp's fixed Lunch is a row in Needs a look, …".

12. **A group's own slot holds when its item moves one day (import battle test, 2026-11-27).**
    Clue: a group has the name in one slot on more than half of its days with it (two days or
    more, most of the week), and elsewhere on the other days ("Lunch" in Period 4 four days, in
    Period 5 on Wednesday when a special activity took Period 4). Rule 3's "one group in its one
    slot" asked for a single slot, so one moved day made every one of the group's placements a
    stray, and a name held by pairs of groups without divisions (Lunch in two sittings) was read
    as an activity without a question.
    Meaning: that slot is the group's own and its placements there are held; the moved day is a
    placement elsewhere, so the name is asked as ask A ("mostly at a set time"), its set times
    listed, and answering "a recurring activity" sets them up group by group (the moved day too,
    rule 14). The desktop keeps an
    item per group when it is at the same block on more than half of that group's days
    (`src/ingest/fixedEvents.js`, per-group pass), so pairs of groups at their own Lunch each come
    out recurring; Shoresh counts the program's days, stricter for a group away on a trip, and
    asks where the desktop decides.
    Example: Otters and Wolves at Lunch in block 2, Herons and Foxes in block 3, every day; Wolves'
    Lunch in block 3 on Wednesday, Foxes' in block 2 on Thursday. One group's swim in its own slot Monday to Thursday and earlier
    on Friday.
    Test: `__tests__/classify.test.js` "INGEST-3.12: …" (Lunch in pairs with one day moved is
    asked, and set up per pair; one group's swim four days of five is kept). Counter-case: a
    group with the name in two slots half the days each has no own slot. Code: `classify.js`
    `ownSlot`, `daysBySlot`, `isHeld`.

13. **A group with no Lunch on a day has Lunch at its usual time that day** (import battle test,
    2026-11-27; coordinator's call 2026-11-27, Greg can change).
    Clue: a Lunch set up as a recurring activity, and groups at camp on a day some group has Lunch
    (something else scheduled that day) with an event written over their Lunch's time
    block and no Lunch read or written that day ("Special Event" over the middle of Tuesday).
    Never a trip: a group on a trip over its Lunch has none added (rule 18, Greg 2026-12-05). A blank
    block is a group gone home, not one away at lunch.
    Meaning: they have Lunch that day at their own Lunch's time block (the one they have on the
    most days): in their division's Lunch there when it runs on exactly those days, else with their
    own Lunch's days widened, and two alike are one (never a second Lunch on a day they have one),
    whatever order the files or sheets are read in (a Monday-to-Friday workbook made a second
    Lunch until 2026-11-30: the days were compared in alphabetical order). Only when each is at camp in that block (not a group here
    the other half of the day) with nothing else there; no record is added, and a later import of the
    same file compares the saved Lunch with the filled one, so it finds nothing changed. The review's notes say so ("Bunk 5 has no Lunch in the file, so it
    has its division's Lunch then, or its own of another day"). A group away all day (a trip all
    day, no cells), with a Lunch read that day, with its Lunch written another way ("Early
    Lunch"), or with no Lunch of its own set up (a Lunch on two days of five) has none added;
    nothing but a name with the word Lunch is filled in. It was no Lunch on those days. The
    desktop has no such rule.
    Test: `__tests__/lunch.test.js` "INGEST-3.13: …" (made with an event over Lunch). Counter-cases: a group away all day, or with
    Lunch at another time, has none added; another Lunch name, or a block taken, has nothing
    added; an activity not named Lunch has nothing added; a Lunch at another time one day is never
    joined to one on more days; a day no group has Lunch (a short Friday, a cookout) has none
    added; the same file imported again finds its Lunch unchanged. Code:
    `items.js` `withLunchFilled`, `setTimeRecords`; `proposal.js` `compareRecurring` (compares the camp's own record before trip days are taken out, so a trip alone is no change to say); `plan.js`
    `importNotes`. Test also: "INGEST-3.13: a Monday-to-Friday workbook joins an event day to its
    division's Lunch, never a second Lunch".

14. **A group's moved day is set up with its set times** (import battle test re-run,
    2026-11-27; coordinator's call 2026-11-27, Greg can change).
    Clue: a file of one week and a name at a set time, where a group has it once on a day its set
    time misses (Lunch in the third period four days and in the fourth on Wednesday), or, for
    Lunch when other groups have a set time for it, a group has it on one day only (away on a
    trip the rest of the week).
    Meaning: that day is one of the group's set times too, at the block it is written in, that
    day only. Answering "a recurring activity" sets it up beside the usual ones, so every group
    has its Lunch every day the file shows it. The card lists it among the set times and no
    longer counts it as "at other times". It was dropped: the group had no Lunch that day and the
    generator put an activity there. Still at other times and not set up: a second time the same
    day (a second Swim on Thursday, ask A's example), a group with Lunch on several days and no
    set time of its own, a once-a-week visit to anything but Lunch (it is not a set time the camp
    chose), and any move in files of several weeks (a move in one week may not be in the others;
    the card says "and at other times in another week" when only a later week has one).
    Example: Otters and Wolves at Lunch in block 2, Herons and Foxes in block 3, every day; on
    Wednesday Wolves in block 3, on Thursday Foxes in block 2: those two Lunches come in at those
    blocks, those days.
    Test: `__tests__/classify.test.js` "INGEST-3.14: …" (the moved days set up, every group at
    Lunch every day; a group with Lunch one day only; a move only in a later week is said on the
    card and not set up). Counter-cases: a second time the same day,
    or beside the group's own Lunch that day; Lunch on two days with no set time, or with no set
    time for anyone; a weekly visit to Swim; a move in one of two weeks; a rotation is still only an activity (`review.test.js`
    "INGEST-5.1 counter-case: a rotation …"); `lunch.test.js` (a moved Lunch stands, none added
    beside it). Code: `classify.js` `movedDays`, `classifyName`; `questions.js` `kindWhy`,
    `kindCard`.

15. **Ask A's set time is the first week that has one** (architecture review, 2026-11-30).
    Clue: a file of several weeks where the name is mostly at a set time (ask A), but the first
    week has it only at other times (Archery once for one bunk in Week 1, every group in Period 3
    every day in Week 2).
    Meaning: the card lists the set time of the first week that has one, and "and at other times
    in another week"; answering "a recurring activity" sets that set time up. Before, the card read
    "At a set time ()" and the answer set up nothing, which could stop the review.
    Test: "INGEST-3.15: the card offers the later week's set time, and Recurring sets it up and
    saves". Code: `classify.js` `classifyName`.

16. **Every clash the save would refuse is asked in the review** (architecture review,
    2026-11-30; its review the same day).
    Clue: the season as the save would leave it (the camp's own fixed and recurring activities,
    with this import's changes to them, beside the import's new ones) has a clash the server's own
    rules (`SetTimeClashes`) refuse, and a new fixed or recurring activity, or the import's change
    to one the camp has, is in it: another fixed or recurring activity with one of its groups in
    the same time block on the same day (two of the import's own set times, from different weeks of
    the files; a set time over one the camp has; a new fixed activity over the camp's recurring
    one); a day its program doesn't run; past the program's last time block; or more groups at a
    place at once than fit there. Rule 11's own clash (a new recurring activity in a fixed
    activity's block) is asked by rule 11, never twice; any other clash of that name is asked here.
    Meaning: one question per name, program and kind of clash in Needs a look (key
    `refused|<program>|<name>|<group, day, end or place>`), naming what it clashes with, when and
    for whom: "What is “Field games” at Period 2 on Monday, where “Archery” is?" / "Main:
    “Archery” has Cedar at Period 2 on Monday.". Its answers: **A recurring activity, not at
    Period 2** (as rule 11: its records lose the blocks the other holds on its days, counted in
    the program's own blocks as the save counts them, a block the camp has and the file doesn't
    show too), offered when it takes a block away and anything is left; **Only on <its days the program runs>**, for a day the program doesn't run;
    **Without <the place>**, for too many groups at a place; and **Leave it out for now** (for the
    import's change to a camp item: it stays as it is). Nothing is pre-selected: which of two set
    times keeps the time is the director's. An answer holds for every clash of its kind the name is
    in, and each is applied before the season is checked again, so a name in two kinds of clash
    gets two questions, and a director who answers every question, each with any of its options,
    has nothing left for the save to refuse; Add with one open leaves its name out (INGEST-5.5).
    A run left after going around another item keyed like another record of its name keeps its
    own groups, and the save is never sent a key twice (INGEST-1.12). Where two of the import's
    own clash, the one later in the save's order is asked: fixed activities before recurring ones,
    the import's new ones after the camp's, by name. The rules are the server's, held equal by
    shared examples (`ShoreshRuleExamples.json` `setTimeClashes`): `setTimeClashes.js` finds every
    clash the server would, in the order it looks.
    Known limits: the review counts every week as one: a clash only in weeks a group is away is
    asked though the save would allow it; and an item the review's Remove takes
    away (INGEST-5.8) is still counted, so its clash may be asked. The import drops the cells of a
    day its program doesn't run, so that clash is not met through an import today; its card is
    there for when it is.
    Test: `__tests__/refusedClashes.test.js` "INGEST-3.16: …" (a new set time over one the camp has,
    around it or left out; two of the import's own; too many groups at a place; going around keyed
    like another run; going around a camp block the file doesn't show; the file's change to a camp
    set time; a name in two kinds of clash; a name rule 11 asks about, and a place too
    full; every answer to every clash question saves each key once and leaves no clash, checked
    too the server's way from the save itself; the cards
    for a closed day and past the last block); counter-cases "a file with nothing the save would
    refuse asks nothing more", "INGEST-3.11's question is never asked twice"; the shared examples,
    `ruleExamples.test.js` "finds the clash the server refuses first: …" and Apex
    `SetTimeClashExamplesTest` `theSaveRefusesTheClashTheImportReviewFindsFirst`.
    Code: `setTimeClashes.js`; `refusedClashes.js` `settleRefused`, `clashesLeft`; `items.js`
    `withDistinctKeys`; `questions.js` `refusedCard`.

17. **A set time covers exactly the blocks the file shows, as the save counts them**
    (architecture review, 2026-11-30; its second review).
    Clue: a fixed or recurring activity over several time blocks in the file, in a program the
    camp has with a block the file doesn't show between them (a short Flag between Periods 1 and
    2).
    Meaning: a set time is saved as its first block and a number of the program's blocks, so a
    record "from Period 1 for 2 blocks" would hold Period 1 and Flag, not Period 2. It is set up on
    exactly the blocks the file shows instead, one record for each run of them, and the review says
    so: "Field games is set up at Period 1 and Period 2 in Main, around Flag, which the file
    doesn't show." An early day's blocks (CORE-3.7) are counted in the program's blocks too. The
    file's time for a fixed or recurring activity the camp already has is compared with the camp's
    the same way, in the program's blocks: the camp's Archery "from Period 1 for 2 blocks" holds
    Period 1 and Flag, so the file's Archery over Periods 1 and 2 is not the same time (it was read
    as the same, and nothing was said). A difference is shown as a change, as before (review.md
    INGEST-5.7); one whose blocks a camp block sits inside can't be one record, so it is not made
    and the review says so ("Archery's time in the file runs over a time block of Main the file
    doesn't show, so it stays as it is."), unless the camp's records of that name already hold
    exactly the file's blocks on its days (a record per run, as importing the same file before set
    it up): then nothing differs and nothing is said. Blocks back to back in the program are as before.
    Test: `__tests__/refusedClashes.test.js` "INGEST-3.17: …" (a new set time over a camp block;
    the file against the camp's own recurring and fixed activities, over a camp block, a change
    shown; the same runs on other days); counter-cases "the camp's Archery in Period 1, the
    file's too: nothing to change or say", "the same file again, the camp's records already a
    record per run, says nothing". Code: `refusedClashes.js` `asTheSaveCounts`, `spansAsSaved`; `proposal.js` `sameSpan`,
    `compareFixed`, `compareRecurring`; `plan.js` `importNotes`.

18. **Nothing set up is widened onto a trip** (Greg 2026-12-05: "do not add lunch on a trip day.
    trips should be a 'special event' day or treated as such. they do not necessarily count the
    same way").
    Clue: the file shows a group on a trip (kind T: trip, outing, excursion, or the camp's word for
    one) in a time block on a day.
    Meaning: no fixed-time item the import sets up is added or widened onto that group's block that
    day. Rule 13 adds no Lunch there. A recurring activity's patterns lose each group's trip days
    in its blocks, the groups left with the same days one record: a pattern read on the exact days
    each group has it already leaves them out, and one read as everyone every day (rule 9 answered
    "recurring", Lunch for every bunk in one block) has them taken out. Rule 9 answered "fixed"
    is everyone every day, the director's own choice (ADR 0004), and is not changed. An elective set
    has one time for every group it is for (ELECT-7.4), so a group on a trip during it on one of its
    days (in the week its time is read from, the first) is left out of who its time is for, and
    the review says so in the camp's word for a trip ("Bunk 2 is on a trip during Chugim in the
    file, so Chugim's time leaves it out."); the director adds it back on the Electives screen if
    it has the set the other days. With no group left the set keeps no time, as ELECT-7.2's other
    shapes, and the review says so ("…, so Chugim has no time; put it in by hand."). The trip itself is still noted and offered "Set it up"
    (SPECIAL-1.2, 1.5), never set up silently, and in the imported week its cells count as a
    special event's (SPECIAL-1.6). An event written over Lunch still has it filled (rule 13).
    Test: `__tests__/tripDays.test.js` "INGEST-3.18: …" (no Lunch added on a trip, the trip still
    noted; a Lunch read as everyone every day and answered recurring leaves out the trip day; a
    division's set time never covers a group on its trip day; an elective set's time
    leaves out a bunk on a trip during it, said on the review; with no bunk left, no time, said).
    Counter-cases: an event over Lunch still has it filled; the camp's everyday Lunch and a file with a trip over it, nothing said or changed; a trip at another time of day leaves
    the set's time for everyone; every bunk on a trip one day puts the set on its other day only.
    Code: `items.js` `tripCells`, `timetableFacts` (`away`, `trips`), `recurringPatterns`;
    `proposal.js` `compareRecurring` (compares the camp's own record before trip days are taken out, so a trip alone is no change to say); `electives.js` `setTime`; `plan.js` `importNotes`.

19. **An activity shared only within one division is "Same division only"** (Greg 2026-12-05:
    "if the location can take 2, or the activity, and the import shows that they don't have to be
    the same age division, then shoresh should reflect that").
    Clue: a new activity the file shows with two or more groups in the same time block, and every
    such time the groups are of one division (DIV-1.1: a group in no division shares one with
    nobody).
    Meaning: the activity comes in with "Same division only" ticked (DIV-4.1), beside its groups at
    once, and the review's line for it says so ("2 groups at once, same division only"); the
    director changes it on the Activities screen like any setting. Shared even once by two
    divisions, or by a group in no division, it stays off; never shared, it stays off; a camp with
    no divisions keeps it off. An activity the camp already has keeps its own setting: the import
    never writes it. A location has no setting of its own for this: "Same division only" on an
    activity already covers its place (DIV-4.1), so nothing is read for places.
    Test: `__tests__/sameDivision.test.js` "INGEST-3.19: …" (shared within one division, on the
    plan and the review); counter-cases (two divisions once, never shared, no divisions, the camp's
    own activity); Apex `ImportSetupSavesTest`
    `aNewCampsSetupIsAddedAllAtOnce (Swim saved Same division only)`. Code: `items.js` `activityRecord`;
    `plan.js` `activityRecords`, `timesAWeek`; `ImportItemWrites.newActivity`.

## Asked, because the grid supports both readings

Only these three (and rules 11 and 16's clashes, asked once the kinds are read). Each card offers set time, activity, or leave it out.

- **A. Mostly at a set time, a few times elsewhere.** A strong set time (most days, or most
  groups) holds at least three quarters of the name's cells, and the rest are at other times
  (no group at three or more times: that is rule 2).
  Example: Swim for everyone in Period 3 every day, and once more for one bunk on Thursday.
  Test: "a name at a set time and also scattered elsewhere"; `version.test.js` "a name left out
  for now".
- **B. A set time that changes from week to week.** Every cell is held, but the slots differ
  between the weeks that have the name (Flag in Period 1 in week 1, Period 2 in week 2). A week
  without the name does not count.
  Test: "weeks in the files must agree before a set time is sure".
- **C. Looks like everyone every day, but not on some day.** Rule 9. The card offers fixed,
  recurring, activity, or leave it out.

## Known limits

- Without divisions in the file, half the groups together once (Library time in the by-group
  CSV samples) is an activity: no clue says set time. Where the file shows divisions, the same
  cells are recurring (rule 7).
- A division's set time at three or more different times a week (Swim Monday, Wednesday and
  Friday at different periods) reads as an activity (rule 2).
- Two spellings of one name ("Lunch2", "Swim Returning", or "lunch" beside "Lunch") are still
  asked as similar names and stay two names until answered: the variant is its own activity.
  Spacing is already tidied when the file is read. The variant does not break the main name's
  fixed slot or division (rules 1 and 6), but its cells are not counted as the main name's: a
  case-only difference is never merged silently.
- Without divisions in the file (a by-activity file of animal-named groups), rule 8 cannot see a
  division moving together: four of six bunks together twice reads as most of the camp
  (recurring), in one camp of the "divisions travel together" corpus.
