# Import: what Shoresh read, questions left open, and a second import

> **Sub-protocol INGEST** of the [Shoresh protocol](../protocol/README.md). It sits on CORE
> layers 1, 2 and 6 ([core.md](../protocol/core.md)) and is part of reading (layer 2) and saving.
> Rule n here is statement `INGEST-5.n`.

How "Import last year" shows what it read without asking, saves with questions still open, and
updates a season an earlier import filled. Settled product rules (Greg, 2026-10-27; wiki
`projects/shoresh-sf-ingestion-plan.md`, decisions Q2 to Q5): recognise it, do it, show it in one
reviewable list with a one-click change; save what is settled and keep the rest open, guessing
nothing; a second import updates, and never changes what the director made or changed by hand.

Code: `force-app/main/default/lwc/shoreshImportEngine/` (`review.js` `readAsGroups`; `items.js`
`verdictFor`, `kindsThatFit`; `structure.js` `weekDayShapes`; `reading.js` and `people.js` for
the notes the list reads); the screen `force-app/main/default/lwc/shoreshImport/`. Tests:
`shoreshImportEngine/__tests__/review.test.js`, `__tests__/availability.test.js`, `shoreshImport/__tests__/shoreshImport.test.js`.

## The rules

Each rule is clue, meaning, example, test.

1. **A name read as an activity, fixed or recurring, is listed with a one-click change.**
   Clue: a new name (not one the camp has, not asked, not left out) that the classification rules
   (`classification.md`) settled without a question.
   Meaning: it is a line under "Shoresh read these as", in its kind's group ("12 activities", "5
   fixed activities", "9 recurring activities"), with a button for each kind that fits it, the
   one read pressed: fixed only when everyone holds it at one time, recurring only when it has a
   set-time pattern, activity always. A click is an answer (key `kind|<name>`, with the program
   when there are several), so the setup follows at once, the line moves to its new group with
   the cursor on the button pressed, and the save remembers it like any answer.
   Example: Swim for every bunk at 9:50 every day is read as fixed; "Activity" makes it an
   activity.
   Test: "INGEST-5.1: each new name read without asking is listed in its kind's group, counted";
   "INGEST-5.1: one click changes it, the setup follows, and the save remembers it".
   Counter-cases: "a rotation offers only Activity, and a change that does not fit is not taken";
   "a name the camp already has is not listed".

2. **Two spellings read as one name are listed, with Keep apart.**
   Clue: names-and-divisions.md rules 2 and 3 read a slip as the common name.
   Meaning: a line "Lunch2 → Lunch 2" under "names joined", with **Same** (pressed) and **Keep
   apart** (the pair answered "different": both names come in). It is no longer a note.
   Test: "INGEST-5.2: listed as names joined, not in the notes; Keep apart keeps both".

3. **A division of one is listed with its dropdown.**
   Clue: names-and-divisions.md rule 1 makes a group with no division its own division.
   Meaning: a line under "division of one" with the group's division dropdown (its own division
   chosen); choosing another moves it, and the line stays, showing the choice. It is no longer a
   note, nor in the list of each new group's division.
   Test: "INGEST-5.3: listed with its dropdown; changing it moves the group".

4. **One week's day with its own times is listed, with A second program.**
   Clue: weeks.md rule 3 reads one week's day as a special day.
   Meaning: a line "Week 2's Friday" under "day of its own", with **Special day** (pressed) and
   **A second program** (key `ownDays|<week>`, as weeks.md rule 8's question): the day's groups
   are then a program of their own. It is no longer a note.
   Test: "INGEST-5.4: listed as a day of its own; A second program keeps it one".

5. **Add can keep questions for later; nothing they decide is guessed.**
   Clue: Add pressed while questions are open (ADR 0006 §11 as changed by Greg, 2026-10-27).
   Meaning: every open question that has "Leave it out for now" is saved as left out, so
   whatever it decides stays out of the setup and the version (its placements are listed as not
   placed), and a question that opens another is followed; what is settled is saved. Add says
   it: "Add 58, 3 for later". The open questions are kept with the import (`Import__c.Open__c`:
   key and title each) and the files as read (a file kept with the import, so they can be
   answered later); they are not remembered as answers. The page after Add lists them under "3
   import questions left", and Roots shows "3 import questions left" beside the last import
   while that import is the season's last and not undone. A question without "Leave it out for
   now" (one group split in two, `splitCard`) still has to be answered before Add. Questions
   that do not fit with the import are counted, and the page after Add says "12 more questions
   will be asked next time you import these files"; Roots counts only the ones kept.
   The review says what Add saves: its notes (a week added from the season's dates) and its
   "Kept as a version" lines come from the setup as Add would save it, the questions that can
   wait left out, so it never promises a week or version the save won't add. When that setup
   can't be worked out, Add stays off and the review says so where its counts would be ("This
   file can't be added yet." with one support code), for as long as Add is off for it: never a
   greyed Add with no reason. An AI importing the files hears the same sentence without the
   support code, which only the screen can keep (API-1.84).
   **The kept file** (review of #177): only the files the director chose, as read, linked to the
   import's record only (no other sharing), so it is visible to users who can see the season
   (an import is a detail of its season). It is kept only while its questions are open: it is
   deleted when a newer import of the season is saved (which also answers them, rule 6) and when
   the import is undone.
   Test: "INGEST-5.5: Add saves what is settled; the open question is kept with the files, and
   nothing it decides is guessed"; "INGEST-5.5: an open division choice can wait for later, and
   its bunk is not guessed"; "INGEST-5.5: while a question waits, the review never promises a
   week or version the save won't add"; planFails.test.js "INGEST-5.5: Add is off with the reason
   and a support code, never greyed with none"; connect lastYear.test.js
   "aPlanThatCantBeMadeIsSaidWithTheCodeTheConnectorKept"; Roots "INGEST-5.5: the last import's questions kept for later wait
   on Roots"; Apex `ImportReviewTest` `ingest55OpenQuestionsAreKeptWithTheFilesAndShownOnRoots`.
   Counter-case: "an import with no questions left shows none".

6. **Answering later applies it.**
   Clue: "N import questions left" pressed on Roots.
   Meaning: Import last year opens on the same files as read, with every answer the camp gave
   (remembered answers, ADR 0006 §19), so only the open questions are asked; Add saves what
   their answers bring in, as a second import of the same files (rule 7), and keeps any still
   open the same way. The files are given only for the season's last import while it has
   questions open and is not undone (`ImportLog.openFiles`); a newer import or an Undo ends
   them.
   Test: "INGEST-5.6: answering later opens the same files, asks only what is left, and Add
   applies it"; Apex `ingest56TheFilesAreOnlyForTheLastImportWithQuestionsOpen`.

7. **A second import updates what an earlier import brought in; what was made or changed by hand
   is never changed unasked.**
   Clue: the file disagrees with an activity's length, or a fixed or recurring activity's time
   block, length or days (ADR 0006 §9), for one the camp has.
   Meaning: an item an earlier import (not undone) created and no one has changed since
   (`ImportProvenance`: its fields still hold what the last import to write them wrote,
   compared by value from the imports' own logs, read whatever else they logged (a who list one
   replaced, cells one took out); it has not been saved since that import, so a
   value changed by hand and set back by hand still counts as changed; and none of its attached
   records, who can do it, who it covers, weeks off, was added, changed or deleted by hand;
   only the season's newest 200 imports are read) is updated from the file
   without a question, and listed under "updated from the file" with **Update** (pressed) and
   **Keep as it is**. Anything else, made by hand or changed by hand since (on any screen, the
   record page, a list import), is asked as before. Read when the files are read
   (`ImportController.getImported`); if it cannot be read, everything is asked. The save checks
   again: an update made without asking to an item changed since the files were read is left
   out, and the page after Add says "Swim was changed since you opened the files; it was left as
   it is."
   Example: Lunch an import added at Period 4, untouched, and the new file has it at Lunch: it
   moves to Lunch, listed, one click to keep it at Period 4.
   The same files imported again keep last year's week as a version once: a version with the
   same program, week, name and every cell as one an earlier import kept is not kept twice; any
   difference in a cell keeps a new one (break-and-rebuild N1). Apex `ImportSameVersionTest`
   `theSameFilesAgainKeepTheirVersionOnceAndADifferenceKeepsANewOne`.
   Test: "INGEST-5.7: untouched since the earlier import: updated without asking, and listed
   with Keep as it is"; "INGEST-5.7: Keep as it is leaves it as it is"; Apex `ImportReviewTest`
   `ingest57WhatAnImportBroughtInIsItsUntilChangedByHand`,
   `ingest57ASecondImportsUpdateKeepsItTheImports`, `ingest57AnUndoneImportBroughtInNothing`;
   `ImportLogEntriesTest` `ingest57EveryKindOfEntryLeavesWhatImportsBroughtInReadable`.
   Counter-case: "made or changed by hand: asked, never changed unasked".
   Not covered: time blocks, programs' days, groups' divisions and places are still asked
   whoever made them.

8. **What an earlier import brought in that the new file lacks is listed, Keep or Remove.**
   Clue: an activity, or a fixed or recurring activity of a program the files cover, that rule
   7 counts as the import's, and whose name (spaces and capitals aside) is nowhere in the files
   (not a cell, not a name read, not an elective's choice). Something still using it keeps it:
   another activity's rain plan or copy, an elective's choices, weeks it is off, a cell in any
   of the season's schedules (drafts, versions, published; `ImportItemUses`), or a special day's
   or event's plan or a published copy of one ("Boating is in Field Day's plan"; `PlanUses`;
   Apex `ImportPlanUsesTest`). Such an item is
   listed as kept with why ("Arts & Crafts is Swim's rain plan, so it stays") and no Remove.
   One use does not keep it (coordinator's decision on Greg's Q3 example, 2026-10-27: a
   corrected file lacks "Arhcery", which the first import placed): cells only in earlier
   imports' own imported weeks (not published) of a program and week this import brings in again,
   since the newest imported week is the one that counts (engine protocol 8.9). Remove is then
   offered and says so ("Arhcery · also taken out of Imported from maple.xlsx"); removing it
   takes its cells out of those weeks (`ImportSupersededCells`), and Undo puts the item and those
   days back exactly (a day changed since, even only in capitals, is kept and named; one deleted
   since is named as deleted). Any other imported week, a draft,
   or a published schedule keeps it ("Arhcery is on Imported from maple.xlsx"). The save
   checks the same. A season with more schedule days than are read (5,000) keeps every item not
   already found in use ("Arhcery may be on one of the season's many schedules"), never offered
   for removal unchecked (Apex `ingest58AnItemPastTheDaysReadIsInUseAndNeverRemoved`).
   Meaning: listed under "Not in these files" with **Keep** (pressed, the default) and
   **Remove**; nothing is removed unasked. Removed ones go in the same all-or-none save, in user
   mode, after the server checks each is still the import's and nothing uses it
   (`ImportRemovals`; anything else refuses the whole import with the plain reason, so nothing
   pointing at a removed item is ever cleared); the page after Add counts them under "Removed, as you chose", and
   Undo of that import brings them back with what went with them (`ImportUndoRemovals`, from the
   Recycle Bin; one no longer there is named as deleted since). Something made or changed by
   hand is never listed.
   When what earlier imports brought in can't be read, the review still opens and says so
   ("What earlier imports brought in couldn't be read." with a support code), since nothing can
   then be listed here.
   Test: "INGEST-5.8: listed with Keep, the default; Remove sends it to be removed"; "a week
   this import brings in again supersedes it"; counter-case "an imported week this import does
   not bring in keeps it, with why"; Apex
   `ingest58CellsOnlyInASupersededImportedWeekGoWithTheItemAndUndoPutsThemBack`,
   `ingest58UndoKeepsADayChangedOnlyInCapitals`, `ingest58UndoNamesADayDeletedSince`,
   `ingest58AnImportedWeekNotBroughtInAgainKeepsTheItem`; screen
   "INGEST-5.8: what an earlier import brought in and these files lack"; "INGEST-5.8: says when
   what earlier imports brought in couldn't be read, and still opens the review"; Apex `ImportReviewTest`
   `ingest58RemovesWhatAnImportBroughtInAndUndoBringsItBack`,
   `ingest58NeverRemovesWhatWasMadeOrChangedByHand`.
   Counter-cases: "made or changed by hand is never listed"; "a program the files do not cover
   is not listed". Not listed: groups, divisions, time blocks, places and programs (removing
   them takes their schedules with them).

9. **A group here for part of the day is listed, with All day.**
   Clue: names-and-divisions.md rule 9 reads a new group as Morning only (or Afternoon only).
   Meaning: a line with the group's name under "groups here part of the day" (in the camp's word
   for groups: "2 bunks here part of the day"), with **Morning only** (pressed) and **All day**.
   A click is an answer (key `availability|<group>`): the group comes in all day and its blank
   half of the day is read as before; the save remembers it like any answer.
   Test: "INGEST-5.9: listed as here part of the day, with Morning only pressed and All day";
   "INGEST-5.9: All day makes it all day, and the save remembers it".

10. **Undo last import restores the camp as it was.**
    Clue: the director (Roots' Undo last import, Settings' Undo of an outside system's batch) or
    their AI (`undo_import`) undoes the season's last import. Copy season counts as an import of
    the new season (Greg, 2026-11-02: "Undo last import should truly mean it"), from the Copy
    season page and from the AI's `copy_season` alike.
    Meaning: every record the import made is removed, every record it changed is put back, every
    record it removed comes back, and what triggers worked out as it saved (keys, a time block's
    name that follows its times, a fixed or recurring activity's last block) is worked out again
    from what is put back. One import log (`ImportLogEntries`) records all of it as the import saves,
    and `ImportUndoLog` reverses it. Undoing a copy takes the new season away with everything in it, and the
    screen goes back to the camp. Anything changed since, or in use by something the import did
    not make, is kept and named, never removed silently (every later import still standing is
    read for what it changed; more than Undo can read in one go is said, and nothing is undone):
    that includes every group, time block,
    activity and place named by a schedule built, locked, placed by hand or published since. The
    import's own kept version is the import's, and goes with it. A copied season that keeps
    anything stays, with what it keeps. A holding record of a group with no division (DIV-1.1) comes back
    as a new holding record of the same name, which the director never sees. Too big a camp for
    Salesforce to undo (or import) in one go changes nothing and says so plainly, and so does an
    import, a batch or a copy whose record would be too big for Undo to keep, even across the
    three fields it has for each half of it (a list, a workbook, Import last year's file or
    files, Copy season: each says so in its own words, with what to do instead). A large camp's
    whole setup, copied, fits and is undone whole. What an
    import writes is described once per kind of record (`ImportKind`): Undo reads only that,
    and an import or copy writing a field the description doesn't list is refused before
    anything is saved, so Undo can always read back what an import kept. Undo puts back
    one kind of record a call, since Salesforce refuses one save of more than ten kinds, or whose
    rows switch kind more than ten times counted 200 at a time (#465): an import that changed a
    dozen kinds, or a large camp's who lists of both kinds, undoes whole. Import a list's
    own Undo asks first, naming what goes in the camp's words ("Undo specials.csv? Remove 1
    special day and 1 special event"), never a bare count.
    Example: copy "Summer 2026" to "Summer 2027", then Undo last import in "Summer 2027": the
    camp holds exactly what it held before the copy. Edit a copied activity first, and Undo keeps
    it, and "Summer 2027" with it, and says so.
    Test: Apex `ImportUndoBuiltWeeksTest` `undoKeepsWhatAWeekBuiltSinceUses`;
    `ImportUndoLaterTest` `everyLaterImportIsRead`, `moreLaterImportsThanCanBeReadAreSaid`; `ImportUndoAsItWasTest`
    `ingest510UndoingCopySeasonTakesTheWholeCopyAway`,
    `ingest510ACopyChangedSinceKeepsTheChangeAndItsSeason`,
    `ingest510WhatTriggersWorkedOutGoesBackToo`; `AgentCopyAndMatchTest`
    `ingest510TheAisCopyIsUndoneByTheAisUndo`; `ImportUndoKindsTest`
    `ingest510AnImportThatChangedElevenKindsIsAllPutBack`; `ImportUndoAsItWasTest`
    `ingest510ACopyAfterARenameIsReadAndUndoneWhole`; `ImportFieldsTest`
    `ingest510AFieldUndoCouldNotReadIsRefusedAsItIsWritten`,
    `ingest510ACopyTooBigToUndoCopiesNothingAndSaysSo`,
    `ingest510FilesTooBigToUndoSaveNothingAndSaySo`; `LargeCampCopyTest`
    `ingest510ALargeCampsCopyNeedsMoreThanOneFieldUnderHalfTheLimits`,
    `ingest510UndoOfALargeCampsCopyTakesItAllAwayUnderHalfTheLimits`; `ImportUndoWhoTest`
    `ingest510ALargeCampsWhoListsOfBothKindsAreAllUndone`; screen "INGEST-5.10: saves the list once every
    difference is answered, then its Undo names what it removes and puts back"; screen "a camp too big for one request says so,
    and that trying again won't help" (`shoreshErrors`).

11. **Days said by number are listed as what each became.**
    Clue: the files say their days by number ("Day 1" to "Day 6", WEEK-2.6), read as the camp's
    days of the week counted from its first day as it will be once saved (ADR 0025 choice 6):
    Day 1 to Day 7 into a season with no programs starts on the season's first date, as the
    program it makes, running every day, then has it.
    Meaning: a group "6 days by number" with a line per number, in the season's own way of saying
    days: "Day 3" in a season that numbers its days; "Day 3 → Wednesday" in a season that names
    them, so the weekday each number landed on shows (a screen reader hears "Day 3 is Wednesday",
    not the arrow). Into a season with no weeks and no programs,
    the save makes the season number its days, and the group's first line says so the way Camp
    Setup words the choice: "Mon Tue Wed → Day 1 Day 2 Day 3". A season with weeks or programs
    keeps its own way. Nothing is asked: there is no other way to read it. A number the week does
    not have (Day 6 in a Monday-to-Friday week) is listed with what could not be placed (WEEK-2.4).
    Test: "into a season with no weeks and no programs: the season becomes numbered at save, and
    the review shows it"; "into a named season with weeks: it stays named, and each number shows
    the weekday it lands on"; "into a numbered season the review just says Day 3, and what cannot
    be placed says Day 6"; Apex `ImportFillWeeksTest`
    `aFileSayingDay3MakesASeasonWithNothingInItNumberedAndUndoPutsItBack`; the screen's "days by
    number: each line shows the weekday its number became, and a screen reader hears it said, not
    an arrow". Code: `reading.js`
    `dayNumbers`; `proposal.js` `dayNumbersFor`; `review.js` `dayNumberLines`;
    `ImportSetupSaves` `numberDays`.

12. **The same files read the same in every browser language.**
    Clue: a camp's names mix languages (Hebrew and English chugim), and its staff import from
    browsers set to different languages.
    Meaning: every order the import engine puts text in (a list cell's set name, which spelling of
    a name is kept on a tie, which file is read first, groups listed only inside cells, week
    labels, the lists the review shows) is by character code, names with capitals aside first and
    numbers by value ("Bunk 2" before "Bunk 10"), never by the browser's language, as the week
    engine orders its records (engine rule 1.1). The same files give the same proposal, plan and
    names on every computer, so a second import finds what the first one made.
    Example: "Zumba, שירה, Ärt, Arts" in a cell is "Electives (Arts, Zumba, Ärt, שירה)" from an
    English, Hebrew or Swedish browser; next year, from a Hebrew browser, that set is found, not
    made again.
    Test: "INGEST-5.12: in any browser language: a list mixing Hebrew and English makes the same
    plan, and finds the camp's set again" (`shoreshImportEngine/__tests__/electives.test.js`).
    Code: `shoreshImportEngine/order.js` (`compareNames`, `compareNumbered`), `compareText` in
    `c/shoreshTerms`.

13. **Divisions counted are the ones the director sees** (import battle test, 2026-11-27).
    Clue: groups in no division; each is held by a record that is no division (DIV-1.1), which the
    Divisions screen never shows.
    Meaning: those records are counted neither under "Comes in" nor under "Added": "4 Divisions"
    added in a camp with none to see read as a mistake. The desktop shows every division it adds
    (each group alone its own visible division); here they are hidden, so they are not counted.
    Test: `shoreshImport.test.js` "INGEST-5.13: …". Code: `summary.js` `comingIn`,
    `withoutHolders`; `shoreshImport.js` `addedTiles`.

14. **An answer survives a program left out** (import battle test, 2026-11-27).
    Clue: "Is Lunch at a set time, or an activity?" answered while the files make two programs
    (its key names the program, "kind|Lunch|Main"); then one program is left out, and the key
    is "kind|Lunch".
    Meaning: the answer stays, shown chosen on the card, as the desktop keeps every other answer
    when one changes (`ImportScreen.jsx`). Two programs' own answers for one name are not guessed
    between: the card is asked again.
    Test: `classify.test.js` "INGEST-5.14: …". Code: `items.js` `kindAnswer`; `questions.js`
    `kindCard` (`preselected`).

15. **Last year's schedule opens on Saved versions** (import battle test, 2026-11-27).
    Clue: after Add, the kept version's line under Last year's schedule.
    Meaning: "Saved versions →" opens that screen; it was the words "View it on Saved versions",
    which read as a link and did nothing.
    Test: `shoreshImport.test.js` (the version kept, "INGEST-5.15: a link that opens Saved
    versions"). Code: `shoreshImport` `handleToVersions`; `shoreshCampSetup.html` (navigate).

16. **A name added more than once says when and for whom** (import battle test, 2026-11-27).
    Clue: a tile opened into its names, one name several times ("Free Swim" for three groups at
    three times).
    Meaning: each such name says its time block and its groups: "Free Swim · 1:15 – 1:55 PM ·
    Otters" (two groups named, then "and 3 more"). A name added once stays as it is.
    Test: `shoreshImport.test.js` "INGEST-5.16: …". Code: `summary.js` `namesOf`.
