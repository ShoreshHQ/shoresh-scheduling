# Screens: the shape they move to

From the first architecture check (2026-12-24, `skills/architecture-check`, read at c26bfc53).
The coordinator's technical decision under Greg's direction to rebuild where it is really better.
What a camp sees and can do stays the same.

**The trouble.** The rules beneath the screens are in good shape. What sits between the rules and
the page has no owner: the open week, the open season and an import under way are spread over the
screens themselves. "May I do this now?" is a hand-kept list of flags in many places, and the lists
differ. Salesforce's record names and errors reach into the rules, and "someone changed this" is
recognised by its English sentence. Moving the screens file by file would carry all of that along.

**The shape.** A few deep modules in strict TypeScript, with no framework and no platform. Each
place a camp can keep its records brings its own adapter; each drawing layer only asks and draws.

| Module         | Doorway                                                                  | What it hides                                                                                                                                        |
| -------------- | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Camp records   | `read(what)`, `save(change)`: an answer or a `Failure` (`core-shape.md`) | Where records live, field names, error shapes                                                                                                        |
| Open season    | `openSeason(id)`: `state`, `change(edit)`, `onChange`                    | Row order, what was seen, refreshing, late answers                                                                                                   |
| Open week      | `openWeek(program, week, mode)`: `state`, `do(action)`, `onChange`       | Generate, edits, locks, undo, the save queue, conflicts, checks, versions, publishing. Manual and Generated are two modes of one thing (register 72) |
| Import         | `startImport(kind, files)`: `review`, `answer(...)`, `save()`            | Reading files, questions, the plan (register 83)                                                                                                     |
| Elective seats | `openRun(...)`: `state`, `do(action)`                                    | Runs, seats, long saves, late answers                                                                                                                |
| Camp words     | `say(thing, words)`                                                      | Camp terms, days, lists, failure sentences (register 84)                                                                                             |

The Rust core sits beneath them and stays the one home of the engine's rules. Focus, dragging,
animation and the Roots pictures stay in each drawing layer. Kept as they are, but typed: the build
input, the hand-edit, lock and slot rules, history, the last-year import's flow, and seating.

**Rejected:** each screen's logic as its own TypeScript file, one for one. Quicker to start, but it
keeps two week screens, the flag lists and the page-sized doorways, and both drawing layers would
have to learn them.

**How sameness is proven.** Recorded actions and server answers are replayed through old and new,
comparing the requests sent, the state and the sentences. One set of cases runs against every
records adapter: saved, refused, changed since, no answer.

**To reopen when open season is built:** ADR 0011, choice 4 (the whole season is read again before
the next row goes). Its promise stays: rows in order, never older data. The whole read is what makes
one edit cost up to 8 calls.

## Slices

1. **On Cloudflare, one made-up camp and one week:** open it, Generate in the browser (in a
   background worker, so the page stays responsive), save it all or none, reload, and see the same week. A second
   tab's older save is refused. Needs camp records and sign-in.
2. **Hand edits:** move, lock and undo. The save queue is the hardest part, so it comes early.
   What happens beneath the drawing is built (`screens/README.md`, "`week/`"); the page doesn't draw it yet.
3. Then open season, versions and publishing, imports, elective seats, one at a time.
