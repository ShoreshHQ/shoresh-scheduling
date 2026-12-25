# What Shoresh's screens know and do

Plain, strict TypeScript that any place can use: no framework, nothing of Salesforce's or
Cloudflare's, nothing to install. It sits beside `core/`, not inside a place's own folder, because a
browser, Cloudflare's Worker and, later, Salesforce's build all use the same files.

`records/` is the one doorway a screen reads and saves a camp's records through:

| File            | What it does                                                                                               |
| --------------- | ---------------------------------------------------------------------------------------------------------- |
| `records.ts`    | `CampRecords`: `read(what)` and `save(change)`, what each takes and gives, and what they promise           |
| `failure.ts`    | Why something wasn't answered or saved: refused, changed since, unexplained, no answer                     |
| `web.ts`        | Camp records behind a web address: what a browser uses to reach the camp's own Worker                      |
| `not-sent.ts`   | What a request that wasn't answered says, in the person's words (shared by `web.ts` and the page)          |
| `in-browser.ts` | Camp records kept in the visitor's own browser tab (the open trial): same answers, no locks or set times   |
| `generate.ts`   | A week opened from records as the core's `generate` request, and the week it builds as a save              |
| `shape.ts`      | Reads what came from outside into those types, or says which field was wrong                               |
| `test/cases.ts` | What every place must do: saved, refused (locks, set times, another week's grid), changed since, no answer |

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
its test data, and runs `test/cases.ts` on it, as `cloudflare/test/records.test.ts` does.

Checked with the Cloudflare part (`cloudflare/README.md`, "Check it"): strict types against only what
browsers and servers share, strict lint, and its tests.
