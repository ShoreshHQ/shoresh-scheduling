# The core: what is the same everywhere

How the core is written (Greg, 2026-12-21): `convention.md`.

Citations: see `README.md` (`E`/`A`/`S`/`W` = report:line, `P` = plan).

The core is kept once and never copied into a part (P, "The shape"). Below is what the map
places there.

## 1. Protocol

- The numbered rules stay as they are and become the shared rulebook every part must pass (P).
- Week engine rules GEN-1.x to 10.x are core, with these exceptions (E:21-103):
  - **Salesforce only:** GEN-1.12 (a validation rule; the engine does nothing), the
    Update-to-match-setup half of 3.16, the save side of 3.18 (when it runs), the `EngineNotes__c`
    storage in 9.7, and the Apex half of 9.9, 10.11 and 10.12.
  - **Core, but carrying a Salesforce detail to replace:** GEN-1.1 (ties broken on the Salesforce
    record Id) and 1.11 (option 9999, the size of a 4-digit field) (E:23, E:33).
  - **Core rules kept outside the engine** (screens or API): 3.18, 9.7, 9.9, 10.11 and 10.12 (E:62-100).
  - GEN-10.13 and 10.14 are core and in the engine; only their mode choice also sits in
    `c/generatedWeek` (E:101).
  - D.1-D.5 are test promises, not rules: they move into the rulebook (E:103).
- Rules from other protocol files that the engine also carries: WEEK-4.2, LOCK-4.10, LOCK-4.12,
  CORE-6.4, CORE-6.20, ELECT-4.10/5.13/5.15, SPECIAL-1.6, ADR 0031 C3 walks (E:105-113).

## 2. Engine (Rust, runs as WebAssembly)

- Today: 22 JavaScript files, 7,641 lines, in `lwc/engine` (E:6). Pure and synchronous apart
  from its step-by-step generators; no Apex, no `@salesforce` or `lightning` imports (E:253).
- Where it touches Salesforce, and the port must replace it (E:254-258): record shapes through
  `c/schema` field names; shared modules `c/setupRules`, `c/terms`, `c/savedRow`, `c/dayNames`;
  the 15/18-character Id pattern that decides what counts as a placed elective; field-size limits
  (notes 120,000 characters, option 9999).
- What goes in and comes out, as the seed for the rulebook: E:204-249. Fixtures to lift:
  `__tests__/data/camp.js`, `oddCamps.js`, `settledRules.js`, `check.js`, `sharedCamp.js`,
  `randomCamp.js`, `repairCamps.js`, plus `CellExamples.json` and `RuleExamples.json` (E:249).
- Salesforce's screens share this engine as WebAssembly; only Apex keeps its own code (P,
  "Decided at the stopping point"). Apex cannot run WebAssembly (W:16).

## 3. Rules areas (Rust core, step 4)

How cleanly each can be lifted out of Apex today (A:22-71):

| Area | Seam today | Where the rule lives now |
|---|---|---|
| Imports | Untangle (largest) | Plan worked out in JS (`importEngine`, `c/lists`, `c/choicesReader`); Apex re-checks and saves (`ImportPlan`, `ImportPlanCheck`, `ImportListRows`, `ImportSeen*`, `ImportProvenance`, `ImportRemovals`, `ImportUndo*`, `Choices*`, `Incoming*`) (A:24-34) |
| Elective seats | Untangle, good pure pieces | Pure: `ElectiveSeatCounts`, `-Tally`, `-Checks`, `-Difference`, `ElectiveLinkedSeats`, `ElectiveOpenness`, `ElectiveTimes`, `ElectivePlace*`, `ElectiveClearEarlier`, `AssignSeatsChange`, `LinkedChoice*Checks`, `LearnedChoices`. The seat solver is JS only (`electiveEngine`) (A:36-40) |
| Locks | Clean | `LockGate` is already the single gate (LOCK-4.13, 5.6) (A:43) |
| Publishing | Untangle | `Published*`, `EventScheduleChanges`, `SpecialChanges`; mixed in `SchedulePublish.publish`, `PublishedRows` (A:44-48) |
| Versions and undo | Untangle | "Before ..." versions, `ManualVersions`, `WeeksPutBack`, `ScheduleDaySaves`; three separate undo systems (A:50-59) |
| Learned answers | Fairly clean | `LearnedAnswers`, `LearnedChoices`, `LearnedUndo`, `ImportAnswers`, `SetupGuess*`, `SetupDeletions`; patterns are JS (`c/patterns`, `c/learned`) (A:61-66) |
| Camp words | Clean | `CampWordRules`, `CampLabels`, `CampWordsSeen` (A:68-71) |

Also needed in the core (A:76-86): set times (now there, `core/engine/src/set_times/`), the
week-build re-check, update to match setup, apply/copy weeks, specials (about 40 classes), seasons, name lookup, "seen" saves.

**The core gets one shape** before step 3: one way to read and save records, one way to refuse,
one way to say a problem in the camp's words (P, "Simpler as we go").

## 4. The door: the calls the screens make

- About 113 methods on 26 Apex classes, all called imperatively; one `@wire` (`AppVersion`), one
  page-reference wire for deep links; no Lightning Data Service, message channels or platform
  events (S:23). Many screens send events up to `campSetup`, which makes the call, so the door is
  already fairly narrow (S:23).
- The full list by camp area is at S:25-40; the same doors from the Apex side, with the connector
  doors, at A:90-135.
- **The biggest single job:** every screen reads records in Salesforce's shape (`Id`, `Name`,
  `__c`, `__r`). The door needs a neutral record shape first (S:55). It also needs its own error
  contract, because "do we know if it was done" is written against Salesforce's error shape (S:56).
- `seen` stamps are a core idea (CORE-6.29/6.33); the stamp format is Salesforce's (S:57).

### The screens, grouped: 85 components into about 12 pieces (S:161-176)

Each piece has a core half and a drawing half; see the note after the list.

1. Shell and navigation (app, a cut-down campSetup frame, menu, screens, place, railPicker,
   railPop), with the terms gate beside it.
2. UI kit (tokens, motion, dotField, dot, emptyState, one modal `ask`, namePick, savedMark,
   lock, guessMark, clicks, a new error banner).
3. Language (terms, dayNames, campClock, wording and support codes, one helper for dates,
   clocks and lists).
4. Domain model (schema as a neutral field map, setupKinds, newRows, savedRow): the record shape
   the door speaks.
5. Roots (home).
6. Setup (editableTable, one data-driven setup-list screen, program, one details panel for
   activity and special details, sameLocation, setupRules split up, campLabels, copySeason,
   setupMatch).
7. Week building (weekEditor rules separate from drawing, scheduleGrid, Generated and Manual as
   two modes of one screen, generatedWeek, buildWeek, buildScreen, buildPalette, weekChecks,
   applyWeeks, publish, versions).
8. Schedule views and output (workbook.js is core; the loader is per place).
9. Special days.
10. Imports (importEngine split into files-to-grids, reading, questions, save request; lists,
    choicesReader, importScreen, listImport, choicesImport, remembered).
11. Electives (electiveEngine with the pure seats, linked, downloads and offerings rules as one
    core module; electiveSeats, Clear, electiveDetails).
12. Learned answers and settings (learned, patterns, guide).

**Each piece splits in two** (Greg, 2026-12-16; P, "Decided at the stopping point"):
- **What a screen knows and decides** (its rules, words, door calls and record shape) is core,
  written once in plain TypeScript with no framework.
- **The drawing layer** is per place: LWC stays on Salesforce; Cloudflare's is whichever is
  quickest there (maybe React), chosen in step 5 with a small trial.

So in the list above, the rules, language, domain model and door calls of each piece are core;
the templates, the UI kit's drawing and the shell's page frame are drawn again per place. The
reports note that today's LWC templates and base components are the hard part to move (S:50,
S:62).

## 5. Permissions model (seed for `core/permissions`)

Roles × actions, from A:280-319:

| Who | May do |
|---|---|
| Admin | Accept the terms once for the whole camp, for the current version (CORE-6.34-6.37); decide how long an AI stays signed in (API-1.162, 1.169) |
| Scheduler | Everything the screens offer, in every season (API-4.10); reach every outside capability through the AI or command line (API-4.7, 4.8); read support codes (CORE-6.15) |
| Camp-words editor | Change camp words (today the code asks for more than CORE-1.0 says; see `register.md`) |
| Capability key (outside system) | Only its one capability, only on seasons shared with it (API-4.4, 4.10) |
| Outsider | Refused in plain words |

Gates every request passes, which the core models as rules:
1. **Terms** accepted, checked first on every door except reading/accepting the terms and
   keeping a support code; no AI tool can accept them (API-1.184) (A:293-296).
2. **Acting as the person** (how a place enforces this is the place's own) (A:297-299).
3. **Ask first** for the AI on the doors listed under API-1.106: a preview, and a yes bound to
   that exact request; publish, unpublish, restore and accept-line do not ask (A:300-302).
4. **An AI may do what the screen offers, no more** (API-1.148): it can't send `locksAfter`, and
   every change needs its `seen` (A:303-305).
5. **Ownership rules**: learned-answer Undo only by its author; "Add <name>" undo deletes only
   what this person made; Looks right needs edit access; outside-owned names change only inside
   a batch; archived seasons are read-only; published copies may only be renamed (A:306-312).
6. **What a screen may write** (kinds and fields) (A:313).

Not present anywhere today: custom permissions, profile checks, an ADR for terms acceptance
(A:319).

## 6. The AI connector and its seam

- 102 tools: 101 camp actions plus `run_script` (S:66). Groups and which ones ask first:
  S:68-82.
- **Already neutral:** the MCP server, the tool catalogue, code mode, the Yes dialog, Undo held
  in the connector, every family's working, the PDF reader, the camp-words layer (S:94).
- **The seam:** the `at` object every family already uses, `{read(api, fields), send(api, body),
  answer}` (`connect/client.js:180-184`), is the place interface. Behind it go the request, the camp info,
  where-am-I for the Yes dialog, sign-in, and turning a refusal into words (S:96).
- **What the seam does not fix:** the families expect Apex reply bodies with `Id`, `Name` and
  `__c` (S:96), so the connector also needs the neutral record shape.
- The connector ships a second copy of screen rules, built by `scripts/build-connect.js` (S:98).
- Skill wording that names Salesforce, to make neutral: S:100.
