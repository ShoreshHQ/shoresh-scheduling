# What Shoresh's screens know and do

Plain, strict TypeScript that any place can use: no framework, nothing of Salesforce's or
Cloudflare's, nothing to install. It sits beside `core/`, not inside a place's own folder, because a
browser, Cloudflare's Worker and, later, Salesforce's build all use the same files.

`records/` is the one doorway a screen reads and saves a camp's records through: `CampRecords` for a
week, and `CampSetup` for a season's setup:

| File                  | What it does                                                                                                                                  |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `records.ts`          | `CampRecords`: `read(what)` and `save(change)`, what each takes and gives, and what they promise                                              |
| `failure.ts`          | Why something wasn't answered or saved: refused, changed since, unexplained, no answer                                                        |
| `web.ts`              | Camp records behind a web address: what a browser uses to reach the camp's own Worker                                                         |
| `not-sent.ts`         | What a request that wasn't answered says, in the person's words (shared by `web.ts` and the page)                                             |
| `in-browser.ts`       | Camp records kept in the visitor's own browser tab: a week of a file's camp (the open trial), or a whole camp, setup and weeks from one place |
| `generate.ts`         | A week opened from records as the core's `generate` request, and the week it builds as a save                                                 |
| `start.ts`            | A week started from blank: its days, blocks and groups, every cell Open; or why not, in Salesforce's words                                    |
| `setup.ts`            | `CampSetup`: a season's whole setup read, a change to it saved, a week started, and what each promises                                        |
| `setup-plan.ts`       | What a change makes of the setup, or why it is refused: what is filled in, what goes with a delete, the order it is all asked in              |
| `setup-links.ts`      | What each kind of record points at, and what a delete does to it: goes too, stops it, or is left blank                                        |
| `setup-refusals.ts`   | `REFUSALS`: each kind's rules from `setup/`, in today's order; the only caller of them in a save                                              |
| `setup-store.ts`      | Reading and saving setup, once for every place; a place gives it where its rows are kept (`SetupKept`)                                        |
| `setup-in-memory.ts`  | Where a tab keeps a whole camp: in memory, and as text in whatever keeps it                                                                   |
| `setup-words.ts`      | The camp's words from the core, for the sentences, and a word being saved tidied or refused by it                                             |
| `new-season.ts`       | A new season with its program and weeks, as one save                                                                                          |
| `shape.ts`            | Reads what came from outside into those types, or says which field was wrong                                                                  |
| `test/cases.ts`       | What every place must do: saved, refused (locks, set times, another week's grid), changed since, no answer                                    |
| `test/setup-cases.ts` | The same for setup: all or none, twice, changed since, deletes, links, each kind's rules                                                      |

`setup/` is what setting a camp up knows, with no page and nothing saved: what a new row starts with, why
a row is refused (in today's words), what a week still needs, and the weeks a season's dates make. A
camp's records are read and saved through `records/`; nothing here reads or saves.

| File                 | What it does                                                                                                 |
| -------------------- | ------------------------------------------------------------------------------------------------------------ |
| `setup.ts`           | What a season's setup holds that this version sets up, as plain records                                      |
| `weekdays.ts`        | The days a camp runs, and where its week starts (WEEK-1.2)                                                   |
| `season.ts`          | A season as typed: what is needed, and what the box, the validation rule and the camp's names refuse         |
| `program.ts`         | The days a new program starts on, and a program that runs no day (PROG-1.2, PROG-1.3)                        |
| `weeks.ts`           | The weeks a season's dates make, and a week that is refused (WEEK-2.1, WEEK-1.3)                             |
| `groups.ts`          | A group in no division, held alone in a division of its own (DIV-1.1)                                        |
| `time-blocks.ts`     | A block's name from its times, its part of day, and its end after its start (CORE-1.6, PROG-1.4)             |
| `activities.ts`      | Why an activity's numbers are refused                                                                        |
| `weeks-follow.ts`    | The weeks following a program's new days, or why they don't (WEEK-2.7)                                       |
| `new-rows.ts`        | What a new activity starts with, and the order a new row takes                                               |
| `needed.ts`          | What a week still needs before it can be built, its sentence, and the menu's marks                           |
| `names.ts`           | A refused row named once, and the names flagged as the same                                                  |
| `words.ts`           | The camp's words, as setup's sentences need them                                                             |
| `locations.ts`       | A location's groups that fit, its type's season, and a location type's name                                  |
| `activity-links.ts`  | An activity's location and rain plan: its own, outdoor, another season's                                     |
| `who-can-do.ts`      | Who can do an activity: exactly one of a division or a group, and none is everyone                           |
| `off-times.ts`       | When an activity doesn't run: the boxes that count, the boxes a save may send, another season's block        |
| `staff.ts`           | A leader of another season's staff                                                                           |
| `set-times.ts`       | Fixed and recurring activities: their time block's program and location's season, length, time block, days   |
| `electives.ts`       | An elective set's name and time blocks (and a move), an offering's activity, minimum and seats               |
| `who-rows.ts`        | Who a recurring activity or an elective set is for: its season and program, one owner, one target            |
| `week-exceptions.ts` | What is off in a week: exactly one target, none of another season, one mark for a target and a week          |
| `camp-words.ts`      | A camp's one word for a term, its standard word and plural (setup's own; `week/camp-words.ts` is the core's) |
| `links.ts`           | The one sentence for a link across seasons                                                                   |

Today's JavaScript and Apex say each of these too. `test/cases/*.json` are the cases both the
TypeScript (`cloudflare/test/setup-rules.test.ts`) and the JavaScript
(`force-app/.../setupRules/__tests__/setupCases.test.js`) run. What only Salesforce holds is in
`apex-recorded.json` and `more-recorded.json`, each case citing the Apex test or rule it was drawn from; nothing
here ran Apex.

The order of a save, as Salesforce meets it: first the two refusals made before anything is written
(an activity that is its own rain plan, and a season's name another season has: `ScreenSaves`), then
anything archived (`archivedRefusal`), then the record's before-save triggers (its links to another
season or program, its name taken), then the required fields, then the validation rules. A function
that holds more than one of these gives them in that order and says which is first in its own header;
where a kind has them in separate functions (a location's type season, then its groups that fit; an
offering's activity, then its fields) the header says so too. A save that writes several kinds is
checked by the clash rule of fixed and recurring activities once at its end (register 190).

`week/` is the open week: what a person sees and can do with one week, with no page in it:

| File               | What it does                                                                                                   |
| ------------------ | -------------------------------------------------------------------------------------------------------------- |
| `open-week.ts`     | `openWeek(...)`: its state, what can be done now, and doing it: open, Generate, cancel, save again. Start here |
| `grid.ts`          | A day as the grid shows it: groups, time blocks, and each cell                                                 |
| `checks.ts`        | "269 of 269 placed" and the lines under it                                                                     |
| `setup-changed.ts` | What setup changed since the week was built, and why                                                           |
| `cells.ts`         | What a week's cells hold, and which groups are away: what the three above share                                |
| `names.ts`         | Groups, time blocks and placements by their names in setup now                                                 |
| `progress.ts`      | What the core says while it builds, in words                                                                   |
| `failures.ts`      | Why it wasn't opened or saved, in words                                                                        |
| `camp-words.ts`    | The camp's own words (Bunk for Group)                                                                          |
| `days.ts`          | Days' names, or Day 1, Day 2                                                                                   |

A place gives it two things: its `CampRecords`, and the core at work (`CoreAtWork`). The page that
draws it on Cloudflare is `cloudflare/page/`.

**Another place** (a Salesforce adapter) writes its own `CampRecords`, makes a `CampUnderTest` from
its test data, and runs `test/cases.ts` on it, as `cloudflare/test/records.test.ts` does. For setup it
writes a `SetupKept` and runs `test/setup-cases.ts`, as `cloudflare/test/setup-store.test.ts` does.

Checked with the Cloudflare part (`cloudflare/README.md`, "Check it"): strict types against only what
browsers and servers share, strict lint, and its tests.
