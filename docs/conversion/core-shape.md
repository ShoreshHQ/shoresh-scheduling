# The core's one shape

Every piece ported into the core (steps 3 to 5 of the conversion plan) reads and saves records one
way, refuses one way, and says a problem in the camp's words one way. This page is that shape. It
is taken from what today's code already does; nothing here changes what a camp sees. Where today's
code does one thing in several ways, the register (`register.md`) already lists it, and the port
keeps one.

The convention for how the Rust is written (typed core, parse once, error order, proof of parity)
is `convention.md`; where this page and it disagree, it wins.

Citations are `file:line` in this repository; `E`/`A`/`S` are the step-1 reports (`README.md`).

## 1. Records: one neutral shape, read and saved through one door

**Today.** Screens and the connector read records in Salesforce's shape (`Id`, `Name`, `__c`,
`__r`) through `c/schema` (`lwc/schema/schema.js:1-13`), and the connector's families expect Apex
reply bodies in that shape (S:55, S:96). The connector already has one small seam, `at`
(`connect/client.js:180-184`): `read(api, fields)`, `send(api, body)`, `answer`. The rulebook
already speaks the neutral shape (`rulebook/README.md`, "A week case" and "Ids and ties").

**The shape.**
- A record is a plain object keyed by Shoresh's terms (`GLOSSARY.md`), named as the setup screen
  names the field, first letter small: `division`, `timesPerWeekMin`, `groupsAtOnce` (as the
  rulebook does). Never a platform's field name, and never a camp word (the camp's "Bunk" is said,
  not stored as a key).
- `id` is an opaque string. The core compares ids by UTF-16 code unit, never by locale (GEN-1.1;
  a change from today's Salesforce-id order, register 65),
  and never reads meaning from an id's shape: today's "placed elective = looks like a Salesforce
  Id" (register 64, `rulebook/README.md` "The exception") becomes a field, `placed: true`.
- A link to another record holds that record's `id`.
- Every record read for a change comes with its `seen`: an opaque token the save sends back so a
  change someone else made since is refused, never overwritten (CORE-6.29, CORE-6.33, LOCK-4.4).
  What a `seen` holds is the part's business (on Salesforce, the changed fields and who they
  covered: `classes/SeenTicket.cls:1-12`, S:57); the core only carries it.
- A save is all or none (the connector's imports already are: "All or none").

```json
{ "kind": "activity", "id": "swim", "name": "Swim", "timesPerWeekMin": 3,
  "groupsAtOnce": 2, "location": "lake", "seen": "opaque-token" }
```

The door each part answers, as a sketch (Rust; the TypeScript is the same shape):

```rust
pub trait Records {
    /// The records of one kind in one season, each with its seen.
    fn read(&self, season: &str, kind: Kind, filter: &Filter) -> Result<Vec<Record>, Failure>;
    /// All the changes, or none; each change carries the seen it was read with.
    fn save(&self, season: &str, changes: &[Change]) -> Result<Saved, Failure>;
}
```

The Salesforce part maps these keys to its fields in one place (today's `c/schema` and Apex); the
Cloudflare part keeps them as they are. The core never imports either.

## 2. Failures: one value, three kinds

**Today.** Every failure is one of three kinds, kept however it is reworded
(`classes/FailureKind.cls:43-63`), and a door turns the kind into a status in one place
(`classes/AgentRequest.cls:142-162`, API-1.177):

| Kind | What it means | Status today |
|---|---|---|
| Refused | Shoresh's own no, in its own words ("Bunk 1 isn't at camp then.") | 400 |
| Changed since | Someone else changed it since it was read, or two saves met (`FailureKind.cls:65-70`, `ImportSeen.cls:8`) | 409 |
| Unexplained | Shoresh couldn't tell why: "Shoresh couldn't tell why." plus a support code (`ScreenErrors.cls:13`, CORE-6.15) | 500 |

Outside the core, only whoever sent the request can meet a further case: **no answer** (a dropped connection, a
gateway 502/503/504), said as "Shoresh can't tell whether this was done" and "read first"
(API-1.126; `connect/client.js:418-438`; `lwc/errors/errors.js:275`, `309`).

Who is listening changes the words, not the kind: a screen hears the problem and what to do next
("Reload the page."), an AI hears the problem alone (API-1.105; `classes/AgentRefusal.cls:1-22`).
Today a static flag picks one (`AgentRefusal.forAgent`, `AgentRefusal.cls:10`).

**The shape.** A failure is a returned value, never a thrown exception or a panic, so nothing
crosses the WebAssembly boundary as a crash:

```rust
pub enum Failure {
    Refused { problem: Problem },      // 400 on a web door
    ChangedSince { problem: Problem }, // 409
    Unexplained { code: SupportCode }, // 500; detail kept by the part
}
```

```json
{ "kind": "refused", "problem": { "says": "notAtCamp", "group": "g1", "day": "2026-07-06" } }
```

- The core returns the kind and the problem as data (section 3). The door picks the status, the
  screen picks where it shows, and the words come from one wording step that is told who is
  listening, as a value, instead of reading a global flag. Same words as today on both sides.
- "No answer" is not a core value: the core can't fail to answer itself. Each part's caller
  (screens, connector) says it, as today.
- The status numbers stay where they are (`AgentRequest.cls`); a Cloudflare door uses the same
  ones so the connector hears every place alike (API-1.177).

**A request the door can't read** is refused with a `field` naming what was wrong: a
programmer's mistake, never a camp's (`core/engine/src/door.rs`). The codes so far:

| `says` | When |
|---|---|
| `requestNotJson` | The request isn't JSON |
| `requestHasNoCall` | It has no `call` (field `call`) |
| `unknownCall` | Its `call` is none the door answers (field `call`) |
| `requestMissing` | A field the call needs is missing or of the wrong kind (field: that one) |
| `idNotText` | An id is not text: a number, true or false, a list (field: the id's; GEN-1.13) |
| `idTwice` | Two records of a setup list, or two time blocks or groups of a day, have one id (field: the list; GEN-1.14) |
| `idMissing` | One of those has no id (field: the list; GEN-1.14) |
| `dateTwice` | Two days of a week have one date (field: `days` or `imported`; GEN-1.14) |
| `idHoldsBar` | An id has a "\|" in it (field: the id's; GEN-1.14) |

**Support codes (CORE-6.15).** The code's form is core: six characters from
`ACDEFGHJKMNPQRTUVWXY34679`, as `K7Q-4MX` (`classes/ErrorCodes.cls:12-16`), written once (today
three times, register 26). The rules are core: one code per request, and a code is shown only once
its detail is kept (`ErrorCodes.cls:33-63`); Shoresh's own refusals carry none, and a code the
server gave is never given a second (CORE-6.15, `docs/protocol/core.md:213-214`). Keeping the detail is the part's: in the camp's own
place, never an outside service (on Salesforce, the Error Log record).

## 3. Saying a problem in the camp's own words

**Today.** The engine already returns problems as data with no words (ELECT-6.2: "the engine
returns seats and what was dropped, no words"). The screens turn data into sentences with the
camp's words, `t.s("Group")` / `t.p("Group")` (`lwc/terms/terms.js:38-43`), and names, never ids or
field names (CORE-6.6, MEMO-6.3). Apex says the same things with its own copy (`CampWordRules`,
`CampLabels`; register 21), and some sentences exist twice with different wording (register 25,
midnight).

**The shape.**
- The engine and the rules return a `Problem`: what kind (`says`) and the ids it is about. No
  sentence, no camp word.
- One wording step in the core turns a `Problem` into a sentence, given the camp's words, the
  records' names and who is listening. It is the only place a failure's sentence is made, so a
  screen, the connector and every part say it alike.
- Words that name a place ("Ask a Salesforce admin", `ScreenErrors.cls:21-22`) come from the part,
  passed in as a phrase; the core never spells a platform's name.

```rust
pub fn say(problem: &Problem, words: &CampWords, names: &Names, to: Listener) -> String;
// to: Listener::Screen -> "Bunk 1 isn't at camp then. Choose another day."
//     Listener::Ai     -> "Bunk 1 isn't at camp then."
```

Where two copies say the same thing differently today, keeping one wording changes what a camp
sees. A small wording call like that (register 25, the midnight sentence) goes to the
coordinator, who decides it in its step and reports it to Greg; a larger change (a different week,
a new kind of failure, anything a camp would plan around) goes to Greg first (Greg, 2026-12-16,
the plan's "Decided at the stopping point").

## 4. What setup holds for set times

What `startWeek`, `startSpecialDay`, `setTimeClash` and `otherProgramsUse` read (`core/engine/src/set_times/`), so also
what a camp's records have to hold: when a fixed or recurring activity and an elective set meet, who
they are for, and what a special day replaces. One `setup` holds one season. Every list is there,
even when empty, in any order: the core puts it in setup's order. `?` marks a field that may be
null or left out, with what that means. What a list holds beyond these fields is ignored.

| List | Fields |
|---|---|
| `programs` | `id`, `name`, `days`, `sortOrder?` |
| `weeks` | `id`, `name`, `startDate`, `endDate`, `sortOrder?` |
| `divisions` | `id`, `name`, `program`, `sortOrder?` |
| `groups` | `id`, `name`, `division`, `availability?` (`AllDay` when blank, `MorningOnly`, `AfternoonOnly`), `sortOrder?` |
| `timeBlocks` | `id`, `name`, `program`, `startTime`, `endTime`, `partOfDay` (`Morning`, `Afternoon`), `sortOrder?` |
| `locations` | `id`, `groupsThatFit?` (blank is 1, CORE-3.6) |
| `activities` | `id`: whether there is one is read, and which a closure names. `otherProgramsUse` also reads `name` and `location?` |
| `fixedActivities` | `id`, `name`, `program`, `timeBlock?`, `length?` (time blocks, blank is 1), `location?`, `sortOrder?`, and its early day (CORE-3.7): `earlyDay?` and `earlyBlocks?`, how many blocks earlier. It meets every day its program runs, for every group |
| `recurringActivities` | `id`, `name`, `program`, `timeBlock?`, `length?`, `days`, `location?`, `sortOrder?` |
| `electiveSets` | `id`, `name`, `timeBlock?` (blank: it has no time, and is placed by hand), `lastTimeBlock?` (ELECT-7.5), `days` |
| `coverages` | Who a time is for: one of `recurringActivity` or `electiveSet`, and one of `division` or `group`. No row for it is every group (CORE-3.5, ELECT-7.4). Records also keep who a linked choice is for: the caller leaves those rows out, or the request is refused (`coverages`) |
| `weekExceptions` | Off for a week: `week`, and one of `group`, `location`, `activity`, `fixedActivity` or `recurringActivity` (CLOSE-4.1 to 4.4) |
| `specialDates` | What a special day replaces: `week`, `day`, `specialDay`. It takes the place of the week's first date on that weekday (SPECIAL-1.1). A special event is not one, and is not sent |

- `days` is a list of weekday names (`"Monday"`), `day` and `earlyDay` one of them; a date is
  `"2026-07-06"`, a time `"09:45"`, and every number a whole one.
- Every link must name a record the setup holds, or the request is refused naming the field
  (section 2): a stale row, or a setup sent in part, would otherwise take an activity off the week
  without a word (CORE-6.1). The one link not looked up is a special date's `specialDay`, which is
  only answered back. An id is never an empty text.
- `startWeek` lays down every date from a week's `startDate` to its `endDate`, however far apart. The
  cap on a week's length belongs where a week's dates are saved.
- `startWeek` refuses a season with no activities, as Start a blank week does; the other ways a week
  is laid down don't ask today (register 178).
- A set time whose block is another program's is read, never placed, and is a clash (`pastEnd`), as
  on Salesforce.
- Placement is worked out from these each time and never kept with them. What a week keeps is the
  week itself, as `startWeek` answers it: the day a special day replaces is laid down under it, so
  it is there when the special day is taken off (GEN-2.8).

`otherProgramsUse` answers what the season's other programs do in one week, as a camp's `otherPrograms`
holds it (PROG-4.1 to 4.3; Apex `OtherProgramUse`). Beside `setup`, `program` and `week` it takes
`published`: `[{ program, days }]`, each other program's published week, a day as a record keeps it. The
caller leaves drafts and versions out; a day with none published counts the fixed and recurring
activities setup puts there.

## What a helper checks against this page

- No platform field name, Id shape, or platform word in the core.
- Every failure leaves the core as a `Failure`, never a throw or panic.
- Every sentence a person sees comes from the one wording step, in camp words, with names.
- Every change carries the `seen` it was read with.
