# What Shoresh's screens know and do

Plain, strict TypeScript that any place can use: no framework, nothing of Salesforce's or
Cloudflare's, nothing to install. It sits beside `core/`, not inside a place's own folder, because a
browser, Cloudflare's Worker and, later, Salesforce's build all use the same files.

`records/` is the one doorway a screen reads and saves a camp's records through:

| File                    | What it does                                                                                                                                         |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `records.ts`            | `CampRecords`: `read(what)` and `save(change)`, what each takes and gives, and what they promise                                                     |
| `failure.ts`            | Why something wasn't answered or saved: refused, changed since, unexplained, no answer                                                               |
| `web.ts`                | Camp records behind a web address: what a browser uses to reach the camp's own Worker                                                                |
| `slots.ts`              | What one cell holds, as a change by hand names it: an activity, a set time, one carrying on, Open                                                    |
| `edited.ts`             | What a change by hand or a lock makes of a week, and why it can't be made. The one copy: every place that keeps records and the screen itself use it |
| `generate.ts`           | A week opened from records as the core's `generate` request, and the week it builds as a save                                                        |
| `shape.ts`              | Reads what came from outside into those types, or says which field was wrong                                                                         |
| `test/cases.ts`         | What every place must do: saved, refused (locks, set times, another week's grid), changed since, no answer                                           |
| `test/by-hand-cases.ts` | The same for changes by hand, Lock and Unlock                                                                                                        |

`week/` is the open week: what a person sees and can do with one week, with no page in it:

| File               | What it does                                                                                                                   |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| `open-week.ts`     | `openWeek(...)`: its state, what can be done now, and doing it: open, Generate, cancel, save again, change by hand. Start here |
| `grid.ts`          | A day as the grid shows it: groups, time blocks, and each cell                                                                 |
| `week.ts`          | A week that is open, with what its words need                                                                                  |
| `offers.ts`        | What a cell offers: what can go in it, by what was typed, and its locks                                                        |
| `by-hand.ts`       | Each change by hand, worked out: placed, moved, swapped, taken out, longer or shorter, and its words                           |
| `runs.ts`          | The cells such a change touches, before and after                                                                              |
| `save-queue.ts`    | Every change by hand on its way to be saved, in order; what is said when one can't be                                          |
| `conflict.ts`      | "Keep theirs or use yours", when someone else changed the same cells                                                           |
| `history.ts`       | Undo and Redo                                                                                                                  |
| `news.ts`          | What a change did to the checks, in a line                                                                                     |
| `checks.ts`        | "269 of 269 placed" and the lines under it                                                                                     |
| `setup-changed.ts` | What setup changed since the week was built, and why                                                                           |
| `cells.ts`         | What a week's cells hold, and which groups are away: what the three above share                                                |
| `names.ts`         | Groups, time blocks and placements by their names in setup now                                                                 |
| `progress.ts`      | What the core says while it builds, in words                                                                                   |
| `failures.ts`      | Why it wasn't opened or saved, in words                                                                                        |
| `camp-words.ts`    | The camp's own words (Bunk for Group)                                                                                          |
| `days.ts`          | Days' names, or Day 1, Day 2                                                                                                   |

A place gives it two things: its `CampRecords`, and the core at work (`CoreAtWork`). The page that
draws it on Cloudflare is `cloudflare/page/`.

**Another place** (a Salesforce adapter) writes its own `CampRecords`, makes a `CampUnderTest` from
its test data, and runs `test/cases.ts` and `test/by-hand-cases.ts` on it, as
`cloudflare/test/records.test.ts` and `by-hand-records.test.ts` do.

Checked with the Cloudflare part (`cloudflare/README.md`, "Check it"): strict types against only what
browsers and servers share, strict lint, and its tests.
