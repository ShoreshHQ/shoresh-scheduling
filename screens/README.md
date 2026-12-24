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
| `generate.ts`   | A week opened from records as the core's `generate` request, and the week it builds as a save              |
| `shape.ts`      | Reads what came from outside into those types, or says which field was wrong                               |
| `test/cases.ts` | What every place must do: saved, refused (locks, set times, another week's grid), changed since, no answer |

**Another place** (a Salesforce adapter) writes its own `CampRecords`, makes a `CampUnderTest` from
its test data, and runs `test/cases.ts` on it, as `cloudflare/test/records.test.ts` does.

Checked with the Cloudflare part (`cloudflare/README.md`, "Check it"): strict types against only what
browsers and servers share, strict lint, and its tests.
