# Import: which files, and how big, Shoresh reads

> **Sub-protocol INGEST** of the [Shoresh protocol](../protocol/README.md). It sits on CORE
> layers 1, 2 and 6 ([core.md](../protocol/core.md)) and is the first step of reading (layer 2):
> a file is checked before anything in it is read. Rule n here is statement `INGEST-1.n`.

How big a file every import takes, which kinds of file each takes, what the director sees when a file is bigger or of another kind, and cells pasted in place of a file. Settled:
Shoresh follows the desktop (build log decision 69, 2026-11-04), except the sheet limit (rule 2) and
the column and cell limits (rule 3), which the desktop doesn't have: desktop
`src/utils/exportSanitize.js` `IMPORT_LIMITS`, and its ADR
`docs/adr/2026-08-08-export-formula-injection-sanitizer.md` §3a / F4. The limits are comfortably
above any real camp and far below a file made to exhaust the browser (a "zip bomb", or millions of
rows): a file over one is refused whole, never partly read, and nothing is imported.

| Limit              | At most   |
| ------------------ | --------- |
| File size          | 10 MB     |
| Sheets             | 256       |
| Rows in a sheet    | 20,000    |
| Columns in a sheet | 1,000     |
| Cells in a sheet   | 1,000,000 |

Code: `force-app/main/default/lwc/shoreshImportEngine/shoreshImportEngine.js` (`IMPORT_LIMITS`,
`readImportFile`, `checkFileSize`, `checkSheets`, `checkColumns`, `checkCells`, `csvFile`, `workbookFile`, `refusedFile`);
the AI's way in, `connect/imports.js` `fileOf`. Tests:
`shoreshImportEngine/__tests__/limits.test.js`, `connect/__tests__/limits.test.js`, and each
screen's own test file.

## The rules

Each rule is clue, meaning, example, test.

1. **A file over 10 MB is refused before any of it is read.**
   Clue: the file's size, as the browser gives it, is over 10 MB (10 × 1024 × 1024 bytes); for a
   file an AI sends as CSV text, the bytes that text takes.
   Meaning: the screen says "That file is too large to import (over 10 MB). Nothing was
   imported." Its contents are never read and the spreadsheet reader is never loaded or run.
   Example: a 12 MB export from another system is refused; a 10 MB file is read.
   Test: "INGEST-1.1: a chosen file over 10 MB is refused before any of it is read";
   "INGEST-1.1: workbook bytes over 10 MB never reach the spreadsheet reader".

2. **A file with more than 256 sheets is refused.**
   Clue: the workbook's list of its sheets names more than 256.
   Meaning: "That file has too many sheets (over 256) to import safely. Nothing was imported."
   The sheets are counted from that list alone, before any sheet is opened. This differs from the desktop, whose limit is 32: its ADR §3a calls the
   bounds "tunable", and a real camp shape, a tab per group per week, passes 32 at once (16
   groups × 8 weeks = 128 tabs; the level-2 and level-4 corpus camps have 36 to 128). 256 covers
   it, and the 10 MB limit still bounds the file (coordinator, 2026-11-04).
   Example: a workbook of 257 tabs is refused; 128 (16 groups × 8 weeks) and 256 are read.
   Test: "INGEST-1.2: a workbook of 257 sheets is refused; 256 is read";
   "INGEST-1.2: 257 sheets are refused from the workbook's list of sheets, before any sheet is opened";
   "INGEST-1.2: a camp with a tab per group per week, 16 groups by 8 weeks, is read".

3. **A file with a sheet of more than 20,000 rows, 1,000 columns or 1,000,000 cells is refused.**
   Clue: a sheet's real size (the range the file says it covers) is more than 20,000 rows, or a
   CSV has more than 20,000 lines; or a workbook sheet has a real cell past its 1,000th column,
   or a row of a CSV or of pasted cells has more than 1,000 cells; or the grid a sheet's real
   cells span (rows by columns), or a CSV's or pasted cells' (lines by widest row), is more than
   1,000,000 cells.
   Meaning: "A sheet in that file has too many rows (over 20,000) to import safely. Nothing was
   imported." Each sheet is read no further than its 20,001st row, and is refused on its real
   size, so a sheet of a million rows, real or only claimed, is never read whole and none of its
   rows is turned into cells. What this does not protect: the file is still unzipped to be read,
   as on the desktop; the 10 MB limit bounds what is unzipped.
   Too wide, it says "A sheet in that file has too many columns (over 1,000) to import safely.
   Nothing was imported." Columns are counted from the sheet's real cells, never from the range
   it claims: LibreOffice saves ordinary sheets claiming columns to AMJ (1,024), and a crafted
   16 KB file can claim every column Excel has (A1:XFD20000). Each sheet becomes cells only as
   far as its furthest real column, so a claimed width never becomes a grid that would freeze
   the browser tab; a sheet whose real cells go past 1,000 columns is refused before any row
   becomes cells. The desktop has no such limit; it is Shoresh's own (security audit
   2026-11-29, finding 5). 1,000 is far wider than any camp grid (a column per group per day is
   under 200). A CSV or pasted cells are refused once read, on their widest row; the 10 MB
   limit bounds that read. Rows are counted the same way for the grid: a sheet claiming more
   rows than its real cells reach is read only to its last real row (the claim alone is still
   held to 20,000 rows). Too big a grid says "A sheet in that file has too many cells (over
   1,000,000) to import safely. Nothing was imported.": a 16 KB file with real cells at A1,
   ALL1 and A20000 is under both other limits but would make a 20,000 by 1,000 grid (PR #619
   review). 1,000,000 cells is still 50 columns by 20,000 rows.
   Example: a sheet of 20,001 rows is refused; 20,000 is read. A sheet of 1,001 columns is
   refused; 1,000 is read; a sheet claiming A1:AMJ3 with 10 real columns in one row is read as that row of 10; a sheet
   of exactly 1,000,000 cells is read; A1, ALL1 and A20000 is refused.
   Test: "INGEST-1.3: a workbook sheet of 20,001 rows is refused; 20,000 is read";
   "INGEST-1.3: a sheet's rows are read no further than 20,001, and a longer sheet is refused by its real size";
   "INGEST-1.3: a sheet claiming a million rows is refused before its rows are turned into cells";
   "INGEST-1.3: a CSV of 20,001 rows is refused; 20,000 is read";
   "INGEST-1.3: a workbook sheet of 1,001 columns is refused; 1,000 is read";
   "INGEST-1.3: a small file claiming every column (A1:XFD20000) never becomes a grid of every column: only its real cells are read";
   "INGEST-1.3: a file with real cells at A1 and XFD20000 is refused before its rows are turned into cells";
   "INGEST-1.3: a file that claims columns to AMJ, as LibreOffice saves one, with 10 real columns is read as its 10";
   "INGEST-1.3: a sheet claiming 20,000 rows with one real row is read as that row, not padded";
   "INGEST-1.3: a 16 KB file with real cells at A1, ALL1 and A20000 is refused for its cells before its rows are turned into cells";
   "INGEST-1.3: a sheet of exactly 1,000,000 cells (50 columns by 20,000 rows) is read";
   "INGEST-1.3: a CSV, or pasted cells, of more than 1,000,000 cells is refused";
   "INGEST-1.3: a CSV, or pasted cells, with a row of 1,001 cells is refused; 1,000 is read".

4. **Every way a file comes in is held to the same limits, in one place.**
   Clue: a file chosen on Import last year, Import a list (every list, the Electives list among
   them), Bring in choices or a special day's or event's Import; or a file an AI or the command
   line sends (`import_list`, `import_worksheet`, `import_last_year`, `import_choices`,
   `import_special_schedule`).
   Meaning: the screens read a chosen file only through `readImportFile`, and the AI's file only
   through `fileOf`, both on the engine's one check. The refusal shows where that screen already
   shows a file it could not read, nothing is saved, and the director can choose another file at
   once. Bring in choices, which says "brought in" for what it saves, ends the refusal "Nothing was
   brought in." The AI gets the same words as its answer.
   Test: "refuses a file over 10 MB before reading it, saves nothing, and reads the next file
   chosen" (Import last year, Import a list); "the Electives list refuses a file over 10 MB
   before reading it"; "refuses a file over 10 MB before reading it, brings nothing in, and reads
   the next file chosen" (Bring in choices); "refuses a file over 10 MB before reading it,
   imports nothing, and reads the next file chosen" (special day or event); "is read through
   fileOf by every action that takes a file"; "is refused in the screens' words, and nothing is
   sent to be saved".

5. **Each way in takes the desktop's file types for it.**
   Clue: the file's name ends in one of the door's types (any case); the file picker offers the
   same list.
   Meaning: Import last year takes .xlsx, .xlsm, .xls, .csv and .tsv (desktop `ImportScreen.jsx`);
   Bring in choices takes .xlsx, .xlsm, .xls, .csv, .tsv and .txt (desktop `AssignmentPanel.jsx`:
   camps export CSV and TSV); Import a list, the Electives list and a special day's or event's
   Import take .xlsx, .xlsm, .xls and .csv. A .tsv or .txt is read as text, tab-separated when its
   header line has at least as many tabs as unquoted commas (desktop `exportSanitize.js`
   `tabSeparated`), so a cell that says "Swim, Archery, Ceramics" stays one cell. Any other file is
   refused with the types the door reads, and nothing is imported. The desktop's .txt on
   Import last year, offerings and a special event is text copied from a PDF, read by its own
   reader (`src/ingest/textGrid.js`); that way in is dropped for good (Greg, 2026-12-02): a
   schedule PDF comes in through the AI instead, which gives Import last year the PDF itself
   (rule 11).
   Example: a choices sheet saved from a form tool as `chugim.tsv` reads as the same sheet saved as
   `.csv`; `camp.txt` on Import last year is refused.
   Test: "INGEST-1.5: each door takes the desktop's file types";
   "INGEST-1.5: a .tsv whose cells hold commas is read on its tabs, as the desktop reads it";
   "INGEST-1.5: a .txt is read as the same text, tab- or comma-separated, as the desktop reads it";
   "takes a .tsv and a .txt, as the desktop's choice sheets do, and reads them as the .csv";
   "takes a .tsv as the desktop does, and never a .txt copied from a PDF: a PDF comes in through
   the AI".

6. **Import a list also takes cells pasted from a spreadsheet, read as a file is.**
   Clue: while Import a list waits for a file, the director presses ⌘V or Ctrl+V anywhere in it,
   or chooses Paste cells, and the clipboard holds text (Excel, Numbers and Google Sheets copy
   cells as tab-separated text).
   Meaning: the text is read as a file of one sheet named "Pasted cells", split on tabs only, so a
   single column of names with commas in them stays one column. It is held to the limits of rules
   1 to 3 and goes to the same review a file does, laid into the screen's own table. Nothing in it
   but blanks is refused: "There was nothing in what was pasted. Nothing was imported." A paste
   while a list is already in review changes nothing. When the browser won't let Paste cells read
   the clipboard, the screen says "Shoresh couldn't read what was copied. Paste with ⌘V or
   Ctrl+V." The desktop has no paste; Greg chose it (build log decision 69, 2026-11-04). Import
   last year and Bring in choices take files only.
   Example: three rows of activity names and lengths copied from a sheet and pasted on
   Activities' Import a list show as two new activities to add, as the same rows saved as a .csv
   would.
   Test: "INGEST-1.6: cells pasted with ⌘V are laid into the same review a file is";
   "INGEST-1.6: Paste cells reads what was copied, as ⌘V does";
   "INGEST-1.6: a pasted column of names with commas in them stays one column";
   "INGEST-1.6: nothing but blanks is refused, nothing saved, and the next paste is read";
   "INGEST-1.6: pasted cells keep a file's limits: over 20,000 rows is refused";
   "INGEST-1.6: a paste while a list is in review changes nothing";
   "INGEST-1.6: when the browser won't hand over the clipboard, ⌘V or Ctrl+V is named".

7. **A name longer than Salesforce keeps is a row that can't be read.**
   Clue: a list's name cell (any list's own Name: activities, locations, programs, groups, time
   blocks, special events, offerings), or a name in another list's column that may add it (an
   activity's Location or Rain plan), holds more than 80 characters.
   Meaning: the row is listed as one that can't be read, with why ("Activity: "AAAA…" is longer
   than 80 characters"), and is never counted as ready to save, so the save can't then refuse it
   ("Something typed is too long"). The rest of the file is read as before.
   Test: "INGEST-1.7: a name longer than Salesforce keeps can't be read, with why; it is never
   Ready to save".

8. **Download this list reads back through its own Import a list with nothing to change.**
   Clue: "Download this list" on any setup screen (Programs, Units, Bunks, Time blocks,
   Locations, Activities, Fixed activities, Recurring activities, Electives, Special events), the
   file then brought back in on the same screen's Import a list, as it is or edited.
   Meaning: the list has a column for every field its screen shows that a list can read back,
   headed and written in the screen's own words, and the import reads each one: nothing changes,
   nothing is asked and nothing is lost ("Nothing to change"). That includes the weeks each row is
   on, as the screen's Weeks column says them ("Every week", "Off Week 3", "Off Weeks 1, 6–7",
   "No weeks"; a location "Closed Week 2"), each week by its place in the season, and a fixed
   activity's early start ("Starts earlier on", a day as the season says its days, "Day 3" in a
   numbered season; "Time blocks earlier"). An edited file shows exactly what changed, for Keep or
   Change; a week taken off is saved as a week off, a week put back removes it, and Undo this
   import puts both back. A week the season doesn't have can't be read ("Weeks: there's no Week
   5"). Only the heading the list writes is read as the weeks (the camp's word: "Weeks"); a
   "Weeks" column none of whose cells says weeks (an older list's "8") is not read, as before,
   and the list's columns say so once ("Weeks column not read: it doesn't say which weeks"). The
   camp workbook leaves the weeks to its Which weeks sheet. Special events say the same
   in SPECIAL-2.3; when an activity runs, in rule 10.
   Example: Swim's row says "Every week"; the director writes "Off Week 1" and imports the file:
   one difference, Weeks: Every week → Off Week 1, and saving takes Swim off Week 1.
   Test: "INGEST-1.8: activities: every row reads back unchanged, nothing asked or lost" (and
   each list's own, in shoreshLists `listWeeks.test.js`);
   "INGEST-1.8: a week taken off, a week put back, and an early start changed";
   "INGEST-1.8: a blank early day clears it; a new row's weeks come with it";
   "INGEST-1.8: a week the season doesn't have, or words that aren't weeks, can't be read";
   "INGEST-1.8: only the Weeks heading the list writes is its weeks column";
   "INGEST-1.8: a Weeks column that never says which weeks is left unread, said once";
   Apex ImportWorkbookTest aScreenListSavesWeeksOffAndUndoPutsThemBack; ImportListProgramsTest
   addsAWholeNewProgramFromItsListsAndUndoRemovesIt.

9. **A save that fails says only what is known.**
   Clue: Add, Save or Import fails (Import last year, Import a list or the camp workbook, Bring in
   choices).
   Meaning: "Nothing was saved." (Bring in choices: "Nothing was imported.") only when it is
   known: the save was never sent; Shoresh's server answered (its own words, with or without its
   support code, CORE-6.15, or any other exception from Apex: the save threw, so all of it was
   undone); or Salesforce's limit stopped the whole request (`c/shoreshErrors` `outcomeKnown`). With no answer from the server
   (a dropped connection, a timeout) it may have saved after all, so it says Shoresh can't tell
   whether it was done and where to look before doing it again (Roots, the list's own screen,
   Elective seats), with a support code, never "Try again." (desktop `writeErrorMessage.js`:
   "could not confirm this saved"). The screens' one rule for every save, Undo of an import
   included, is CORE-6.25 (`saveFailed`).
   Example: the connection drops while a whole season imports: "Shoresh can't tell whether the
   import was saved. Look at Roots before adding these files again. For support: K7Q-4MX.", never
   an invitation to bring the files in twice.
   Test: "INGEST-1.9: never says nothing was saved when the save's outcome is unknown" (Import
   last year, Import a list), "INGEST-1.9: a workbook whose save's outcome is unknown sends the
   director to Roots", "INGEST-1.9: never says nothing was imported when the import's outcome is
   unknown" (Bring in choices); counter-cases "shows a save the server refused, and stays on the
   page", "says why nothing was saved when the server refuses", "INGEST-1.9: a save Shoresh's
   server answered with its support code saved nothing, and says so" (Import last year, Import a list), "INGEST-1.9: an import Shoresh's server answered with its support code imported nothing, and says so" (Bring in choices), "INGEST-1.9: a save
   Salesforce's limit stopped saved nothing, and says so"; shoreshErrors.test.js "outcomeKnown
   (INGEST-1.9)".

10. **An Activities list keeps when each activity runs.**
    Clue: Download this list on Activities, or the camp workbook's Activities sheet, brought back
    in on Activities' Import a list (or the workbook's), as it is or edited (ADR 0031 A7).
    Meaning: the list has a "When it runs" column, in the activity details panel's own words:
    "Whenever" when no box is unticked, else "Not " and each box it can't run in, "<time block>,
    <day>", joined by "; ", in the panel's order (programs, their time blocks, then the camp's
    week), with " (<program>)" after each box only when the season has more than one program. A
    day is said as the season says it ("Day 3" in a numbered season); its weekday name is read
    too. Read back as it is, nothing changes, nothing is asked and nothing is lost. "Whenever",
    "every time" or a blank cell is no box off. An edited cell shows exactly what changed, for
    Keep or Change, like Weeks (rule 8): a box taken off is saved as a box off, a box put back
    removes it, a new activity's boxes come with it, and the activity counts as changed. A box the
    season doesn't have can't be read ("When it runs: there's no Lunch, Saturday (Main)"), nor
    one said without its program when two programs have it.
    Example: Swim's row says "Whenever"; the director writes "Not Lunch, Monday (Main)" and
    imports the file: one difference, When it runs: Whenever → Not Lunch, Monday (Main), and
    saving keeps Swim out of Lunch on Mondays.
    Test: "INGEST-1.8: activities: every row reads back unchanged, nothing asked or lost" (its
    Board games can't run in three boxes);
    "INGEST-1.10: written as the details panel says it, in the grids' order, and read back
    unchanged";
    "INGEST-1.10: one program's season says no program; a numbered season says Day 1 and reads
    Monday too";
    "INGEST-1.10: a box taken off and boxes put back are what it shows and saves; a new row's
    boxes come with it";
    "INGEST-1.10: Whenever, every time or a blank is none off; a box the season doesn't have can't
    be read" (all in shoreshLists `listWeeks.test.js`); "activities: every field sent is one the
    server writes" (`contract.test.js`); Apex ImportListSavesTest
    savesABoxOfWhenItRunsTakenOffAndOnePutBack.

11. **A schedule PDF given to Import last year through a person's AI is read as the same table
    from Excel would be, and what it doesn't make plain is said, never guessed.**
    Clue: `import_last_year` is sent a file as `{file_name, pdf_path}`: where a PDF is on the
    person's computer, which the connector reads there (API-1.160). Screens don't take a PDF
    (ADR 0032).
    Meaning: the file is held to rules 1 and 2 first (over 10 MB, or more than 256 pages, and it is
    refused unread). A file that isn't a PDF, or that can't be opened, is refused: "Shoresh
    couldn't read <file> as a PDF. Nothing was imported."; a locked one: "<file> is locked with a
    password, so Shoresh can't read it."; one that takes over 2 minutes: "Reading <file> took too
    long (over 2 minutes), so Shoresh stopped." Then each page's table, drawn with lines, becomes a
    sheet named "Page n" in the page's own layout (a page per group, a page per day, by activity),
    so the import finds its layout, its group, its times and its days exactly as for the same table
    from Excel: a box drawn over several cells is one merged cell, lines of text above the table
    come first and lines under it (notes) come after it, each a row of its own, and each box's text
    is what it shows, its lines as lines, Hebrew read right to left. A page turned to landscape is
    read the right way up. The table is the largest set of lines that touch: a frame round the
    page is not part of it. The rows are the boxes down the table's first column (the times).
    Nothing is guessed: a box filled in dark with no words that can be seen is left empty; words
    drawn in a box's own colour, or covered by a box drawn over them, are left out; a box whose top
    or bottom falls inside a time rather than on its edge is placed in the times it covers by more
    than half; two boxes that fall in one place are kept there together; a box that isn't a
    rectangle keeps its words in the cells they sit in; words beside the table are left out. Each
    of these is said with the review, after it, in one line each: "Not plain from the PDF:
    camp.pdf: Page 3, 9:50-10:25, Monday: filled in with no words; left empty". A page that is a
    picture (scanned) or has no table drawn with lines is left out and said; a PDF of nothing else
    is refused ("<file> is a picture of a schedule (scanned), not text; Shoresh can't read it.
    Nothing was imported."). The same PDF always gives the same sheets. Save sends the same files
    again and they are read again, as any file is; the questions an import left for later (API-1.144)
    reopen the sheets it saved, so what the PDF didn't make plain is said with its first review
    only. The reading is the import engine's own (`shoreshImportEngine/pdfSheets.js`), so the
    screen can use it too; the connector runs pdf.js on the file, in a process of its own of at
    most 768 MB, and hands it each page's drawing.
    Example: a made-up camp's PDF, a page per bunk, with Field Trip drawn as one box down Thursday
    and one bunk's first block blacked out: a sheet per page, read By group; Field Trip is one cell
    over its blocks; the blacked-out box is a line under the review, and its cell is empty.
    Test: `connect/__tests__/pdf.test.js`, "INGEST-1.11: every corpus layout, printed, reads back
    as the same table, merged cells and all"; "INGEST-1.11: the same PDF always gives the same
    sheets"; "INGEST-1.11: lines above the table, a title and the group, come first, each a row of
    its own"; "INGEST-1.11: a merged box whose inside is coloured cell by cell is one cell with all
    its text"; "INGEST-1.11: words turned on their side (a Block column) read in their own
    direction"; "INGEST-1.11: a box filled in with no words, and words hidden in a box's own
    colour, are left out and said, never guessed"; "INGEST-1.11: a box that doesn't line up with
    the times beside it goes in the times it mostly covers, and is said"; "INGEST-1.11: a scanned
    page or a page with no table is left out and said; a PDF of nothing else is refused";
    "INGEST-1.11: a missing file, a file that isn't a PDF, and a PDF over 10 MB are refused before
    any of it is read"; "INGEST-1.11: the connector as shipped reads a PDF on a computer with
    nothing else installed"; "INGEST-1.11: a landscape page made by turning a portrait one reads the
    right way up"; "INGEST-1.11: notes under the table come after it; words beside it and a frame
    round the page are not the table, and words beside it are said"; "INGEST-1.11: Hebrew is read
    in its own direction, right to left". Not tested: a PDF locked with a password (the test
    library can't make one).

12. **A plan the screen would never send writes nothing** (architecture review, 2026-11-30).
    Clue: Import last year's Add (or an AI's `import_last_year`) sends a plan with a value no
    setup screen would accept: a length, times a week, groups at once, groups that fit, an early
    day's blocks or a sort order that is not a whole number in its field's range; a new program,
    time block, division, group, location, activity, fixed or recurring activity, elective set,
    version or special day with no name; a key twice in one list; a day that is not a day of the
    week; a time block whose times are not clock times or whose end is not after its start; a
    remembered answer with no question or no answer; or an entry that is not a record's values.
    Meaning: the server reads nothing of it and says "The import could not be read. Start it
    again.", as for a plan that is not JSON at all; nothing is written. A screen bug or a
    hand-made call can't write odd setup, and a blank name or a missing answer is that refusal,
    never a crash. A plan as the screen builds it reads as before. A time block ending at midnight
    ("24:00") can't be saved (a block's end is a time of day: midnight would be 00:00, before it
    starts), so it is said plainly: "“Evening” ends at midnight, and a time block ends by 11:59
    PM. Nothing was imported."; nothing is written. The review says it before Add, in the same
    words: "“23:30-24:00” ends at midnight, and a time block ends by 11:59 PM. Nothing can be
    imported until it ends earlier in the file.", and Add stays off while it does, the
    sentence where the counts would be (shoreshImport `flow.js` `withPlan`, engine `whyAddWaits`), so
    the director is never sent to the server's refusal.
    Example: a plan whose Swim has length 0, or whose Main runs on "Funday".
    Test: Apex `ImportPlanCheckTest` (a plan as sent reads; a block ending at midnight is refused
    plainly and nothing is saved; `reading.test.js` "INGEST-1.12: the review says
    what the save would say, before Add"; shoreshImport `review.test.js` "INGEST-1.12: Add is off,
    saying what the save would refuse, before Add";
    numbers out of range or not whole; a
    new record with no name, a key twice; a day or time no screen would save; a remembered answer
    without an answer, an entry that is no record; a refused plan writes nothing). Code:
    `ImportPlanCheck.cls` `readsAsSent`, called by `ImportPlan.cls`.
