# The shared rulebook

Test cases every week engine must pass, byte for byte: a camp's setup goes in, the week it builds
comes out. Today's JavaScript engine (`force-app/main/default/lwc/engine`) passes them in CI; the
Rust engine (step 3 of the conversion plan in the wiki) will run the same
files. The cases are plain JSON with no Salesforce field names, so any language can read them.

This folder sits at the top of the repository for now. When the repository is laid out as
`core/` and one folder per platform, it moves to `core/rulebook/` unchanged.

## What is here

| Path                              | What it holds                                                                                         |
| --------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `cases/week/<test file>.json`     | The week cases, one per line, grouped by the engine test that first built each camp                   |
| `cases/cells.json`                | What a cell of the week's grid holds (lifted from `staticresources/CellExamples.json`)                |
| `cases/atCamp.json`               | Whether a group is at camp in a time block, GEN-2.6 (lifted from `staticresources/RuleExamples.json`) |
| `js/adapter.js`                   | Turns a case's neutral camp into what today's engine takes (and back, for making cases)               |
| `js/canonical.js`                 | What is compared, and how it is written out for the byte-for-byte check                               |
| `js/weeks.js`, `__tests__/`       | The runner: Jest, in CI's LWC Jest job                                                                |
| `core/engine/src/bin/rulebook.rs` | The Rust engine's runner (`core/README.md`), in CI's "Core engine on ..." jobs                        |
| `harvest/`                        | How the week cases were made (below); never run by CI                                                 |

## A week case

```json
{ "id": "rules-001",
  "from": ["rules.test.js › the test that built this camp", "…any other test that built the same camp"],
  "protocol": ["GEN-1.2", "WEEK-4.2"],
  "camp": { …what goes in… },
  "week": { …what must come out… } }
```

**`camp`**, what goes in:

- `programId`, `weekId`, `option` (Try another's number), `mode` (`full` or `fillOpen`),
  and when present `firstDay`, `replacedDates`, `shortWeek`, `imported`, `importedName`.
- `days`: the week's grid, as Manual Build has it. Each day is
  `{ dateValue, blocks: [{ id, name, startTime, endTime, … }], groups: [{ id, name }], items: [{ kind, id, name }], rows }`.
  A row is one group's cells, comma-separated: `""` Open, `"3"` item 3 starts here, `"^"` the
  item before it carries on.
- The season's setup, as records in their own words: `groups`, `timeBlocks`, `activities` (with
  `offTimes` and `leaders` inside), `eligibilities`, `locations`, `fixedActivities`,
  `recurringActivities`, `weekExceptions`, `electiveOfferings`, `programs`. A record's field is
  named as the setup screen names it, first letter small: `division`, `timesPerWeekMin`,
  `groupsAtOnce`, `noGroupLimit`, `sortOrder`. A field pointing at another record holds that
  record's `id`, or the record itself when the engine reads its name too (`staffMember`).
- `locks`, `otherPrograms`: already plain (`{ date, groupId, blockId }` and so on).
- `campWords`: the camp's own words for Shoresh's terms, as the camp set them, when not standard.

**`week`**, what must come out: everything the engine answers (`ok`, `days`, `flags`,
`openCells`, `moved`, `stillNeeded`, `stillNeededBy`, `spread`, `spreadBy`, `cells`, `floor`,
`setupNotes`, `setupBlank`, `overlapping`, `leading`, `walks`, or `{ ok: false, error }`), except
`ruleChecks`. That one counts the work the build did, a measure of the engine's own insides, not
something a camp sees. But a port must still count work the same way the engine does: the
work limit's effect is compared, and in 8 cases a cell is left Open because the work ran out
(`openCells`, why `budget`), so a port counting differently would run out elsewhere.

**`protocol`**: the protocol statements the case pins. They come from `docs/engine/protocol.md`,
whose Test column names the test that built the camp, and from any statement ID in the test's own
name. A case citing none still pins its whole week; it came from a test the protocol doesn't name.

## What is compared, byte for byte

Both sides are written as JSON with every object's keys sorted (by character code) and no spaces,
and the two strings must be equal (`js/canonical.js`). Sorting the keys means an engine doesn't
have to produce them in JavaScript's order; everything else, including the order of every list
and every word of every sentence, must match.

## Ids and ties

Every record has a short made-up id (`g1`, `swim`, `b0`, `a0001`), with one exception below. Ids
reach the week in two ways, and a port must match both:

- **Order.** The engine breaks ties by a record's sort order, then by its id compared character
  by character, never by locale (GEN-1.1). Compare ids by UTF-16 code unit (byte order for these
  ASCII ids).
- **Tie-break draws.** Each free cell's tie keys are drawn from a stream seeded by the text
  `programId|weekId|option|date|groupId|blockId` (FNV-1a hash, then mulberry32: `random.js`,
  `weekOptions.js` drawTieKeys). Renaming an id can therefore change the week, so the ids in a
  case are part of its input, never to be renamed.

The adapter passes ids through unchanged and keeps every list in the order the case gives it.

**The exception:** an elective set's id is 15 characters (`a0000000000001E`). Today's engine
tells a set placed on the grid from one only noted by name by the Salesforce record-id shape
(`checks.js` PLACED_ELECTIVE: 15 or 18 letters and digits). That is a Salesforce detail inside the
engine; the Rust port should take "placed" as data instead, and the case keeps the shape until
it does.

Some engine tests write ids the Salesforce way (`a0A000000000050AAA`). Making the cases renames
them (`harvest/make.js` renamedIds), in their own order. 11 of those 15 cases build the same
week with the new ids; the 4 from `swap.test.js` build a different one, because the ids seed the
draws, so their week is the one the renamed camp builds.

## The adapter for today's engine

`js/adapter.js` `engineInput(camp)` gives a field its Salesforce name (`division` becomes
`Division__c`, with the package's prefix when there is one; `offTimes` becomes
`OffTimes__r`; a record held in a field gives both `StaffMember__c` and `StaffMember__r`), and
builds the camp's words from `campWords`. Nothing else changes.

## Making the cases

The cases are a picture of the engine as it stands (the characterization tests of
`working-with-legacy-code`): they were not written by hand.

1. `npm run rulebook:harvest` with `RULEBOOK_HARVEST_OUT=<an empty folder>` runs the engine's own
   tests (all but `performance.test.js`, whose camps are too big to keep) with a stand-in engine
   that writes down the first week each test builds, and every week built as a test file loads.
2. `RULEBOOK_HARVEST_OUT=<that folder> npm run rulebook:make` adds the seeded camps: the desktop
   comparison's 100 shared camps CI builds plus 234 and 343 (the two known to fall short of the
   desktop), and the property test's first 20 random camps plus 775. Camps 166 and 93
   (`repairCamps.js`) come from `ported.test.js`. It turns each into the neutral shape, builds it
   again from that shape alone, and keeps it only if the week is the same; the same camp twice is
   one case citing both tests. Record ids some tests write the Salesforce way (`a0A000000000050AAA`)
   become short ones (`a0001`), numbered in their own order so ties break the same way. Four weeks built while a test steered the engine through a test
   hook are left out (listed in `make.js`). Then it writes `cases/week/`.

Make them again only when the engine's behaviour is meant to change, and say which cases changed
and why in the pull request.
