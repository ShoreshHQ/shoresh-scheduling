# What Shoresh's screens know and do

Plain, strict TypeScript that any place can use: no framework, nothing of Salesforce's or
Cloudflare's, nothing to install. It sits beside `core/`, not inside a place's own folder, because a
browser, Cloudflare's Worker and, later, Salesforce's build all use the same files.

`records/` is the one doorway a screen reads and saves a camp's records through: `CampRecords` for a
week, and `CampSetup` for a season's setup:

| File                  | What it does                                                                                               |
| --------------------- | ---------------------------------------------------------------------------------------------------------- |
| `records.ts`          | `CampRecords`: `read(what)` and `save(change)`, what each takes and gives, and what they promise           |
| `failure.ts`          | Why something wasn't answered or saved: refused, changed since, unexplained, no answer                     |
| `web.ts`              | Camp records behind a web address: what a browser uses to reach the camp's own Worker                      |
| `generate.ts`         | A week opened from records as the core's `generate` request, and the week it builds as a save              |
| `start.ts`            | A week started from blank: its days, blocks and groups, every cell Open; or why not, in Salesforce's words |
| `setup.ts`            | `CampSetup`: a season's whole setup read, a change to it saved, a week started, and what each promises     |
| `setup-plan.ts`       | What a change makes of the setup, or why it is refused: the only caller of `setup/`'s rules in a save      |
| `setup-store.ts`      | Reading and saving setup, once for every place; a place gives it where its rows are kept (`SetupKept`)     |
| `setup-in-memory.ts`  | Setup kept in the browser: in memory, and as text in whatever keeps it                                     |
| `setup-words.ts`      | The camp's words from the core, for the sentences                                                          |
| `new-season.ts`       | A new season with its program and weeks, as one save                                                       |
| `shape.ts`            | Reads what came from outside into those types, or says which field was wrong                               |
| `test/cases.ts`       | What every place must do: saved, refused (locks, set times, another week's grid), changed since, no answer |
| `test/setup-cases.ts` | The same for setup: all or none, twice, changed since, deletes, links, each kind's rules                   |

`setup/` is what setting a camp up knows, with no page and nothing saved: what a new row starts with, why
a row is refused (in today's words), what a week still needs, and the weeks a season's dates make. A
camp's records are read and saved through `records/`; nothing here reads or saves.

| File              | What it does                                                                                         |
| ----------------- | ---------------------------------------------------------------------------------------------------- |
| `setup.ts`        | What a season's setup holds that this version sets up, as plain records                              |
| `weekdays.ts`     | The days a camp runs, and where its week starts (WEEK-1.2)                                           |
| `season.ts`       | A season as typed: what is needed, and what the box, the validation rule and the camp's names refuse |
| `program.ts`      | The days a new program starts on, and a program that runs no day (PROG-1.2, PROG-1.3)                |
| `weeks.ts`        | The weeks a season's dates make, and a week that is refused (WEEK-2.1, WEEK-1.3)                     |
| `groups.ts`       | A group in no division, held alone in a division of its own (DIV-1.1)                                |
| `time-blocks.ts`  | A block's name from its times, its part of day, and its end after its start (CORE-1.6, PROG-1.4)     |
| `activities.ts`   | Why an activity's numbers are refused                                                                |
| `weeks-follow.ts` | The weeks following a program's new days, or why they don't (WEEK-2.7)                               |
| `new-rows.ts`     | What a new activity starts with, and the order a new row takes                                       |
| `needed.ts`       | What a week still needs before it can be built, its sentence, and the menu's marks                   |
| `names.ts`        | A refused row named once, and the names flagged as the same                                          |
| `words.ts`        | The camp's words, as setup's sentences need them                                                     |

Today's JavaScript and Apex say each of these too. `test/cases/*.json` are the cases both the
TypeScript (`cloudflare/test/setup-rules.test.ts`) and the JavaScript
(`force-app/.../setupRules/__tests__/setupCases.test.js`) run. What only Salesforce holds is in
`apex-recorded.json`, each case citing the Apex test or rule it was drawn from; nothing here ran Apex.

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
