# Simplification register

Citations: see `README.md`. One list, merged from the three reports with duplicates joined.
Each item has one owner step (2 rulebook, 3 Rust engine, 4 Rust rules areas, 5 screens,
6 Cloudflare part, 7 skills) and a mark:

- **SAME** (same behaviour): the port may simplify it, proved by the rulebook.
- **CHANGES** (changes what a camp sees): never folded quietly into a port (P, "Simpler as we
  go"). Who decides (Greg, 2026-12-16; P, "Decided at the stopping point"):
  - **Coordinator's call:** small behaviour calls (commas, "away", undo, protocol wording and the
    like) are decided by the coordinator in their step and reported to Greg. Marked
    "CHANGES (coordinator's call)".
  - **Greg's decision:** everything else marked CHANGES. The engine's three searches stay until
    each one's reason is written into the protocol; none is merged or dropped without measurement
    on the same test camps and Greg's decision.

"Possibly" and "not confirmed" are the reports' own words.

## A. The same rule written in more than one place

| # | Item | Owner | Mark | Source |
|---|---|---|---|---|
| 1 | "At camp": Apex `SetTimePlan.atCamp`, `GeneratedCellRules` and `c/setupRules` atCamp | 4 | SAME | E:152, A:209, S:116 |
| 2 | "At camp" written three times inside Apex, and **the copies disagree about "away"** (GeneratedCellRules, SetupMatchRules, ManualWeekStart). Merging picks one answer | 4 | CHANGES (coordinator's call) | A:218 |
| 3 | "Closed by itself or by its place" three times in Apex | 4 | SAME | A:217 |
| 4 | When it runs: Apex `GeneratedClosures`/`GeneratedChecks` vs weekOptions.js runsThrough and checks.js offTime | 3 | SAME | E:153 |
| 5 | Elective sessions: `ElectivePlaces.cls` vs checkInputs.js readElectivePlaces | 4 | SAME | E:154 |
| 6 | Most groups at once / other programs' use: `ElectivePlaceOthers` vs engine.js mostAtOnce/otherPrograms | 4 | SAME | E:155, A:205 |
| 7 | Elective double-booking and route conflicts: `ElectivePlaceClashes`, `ElectiveTimes`, `LinkedChoicePlaces` vs checks.js crowdedByElectives and desktop copies | 4 | SAME | E:156, A:206 |
| 8 | "Not running then" wording: `SetupMatchRules.NOT_RUNNING_THEN` vs words.js | 4 | SAME | E:157 |
| 9 | Placement legality twice in JS (weekOptions.js `check` vs checks.js rules), on purpose as an independent oracle: keep one in Rust, the other only as a test oracle | 3 | SAME | E:158 |
| 10 | Week checks re-run on the server by `GeneratedChecks` (goes away if both sides run one engine) | 4 | SAME | A:213 |
| 11 | Fixed-over question: `AgentFixedOver*` copy `fixedOver.js` and importEngine | 4 | SAME | A:202 |
| 12 | Seat limits and counts: `ElectiveSeatCounts`/`-Tally`/`ElectiveRunSeats` vs `seats.js`; "Over its seats" and "choose how many seats" counted again; seat counting twice in Apex (`ElectiveRunSeats.counts`, `RootsSeats.readCounts`). `ElectiveSeatCounts` (limit, counts) and `ElectiveSeatTally.freeSeats` now also in the Rust core (`seat_rules.rs`, held to `rulebook/cases/seatRules/`); the Apex and JS copies stay until the parts call the core | 4 | SAME | A:203, A:223, S:115 |
| 13 | "Is the seat still offered then?" three times (which offerings a time offers, and the time a camper's bunk takes, now also in the Rust core, `seat_rules.rs`; the refusal itself, `ElectiveSeatChecks.offeredAt`, stays in Apex for now) | 4 | SAME | A:223 |
| 14 | Eligibility: `ElectiveOpenness` copies readEligibility (`ElectiveOpenness` and `ElectiveTimes` now also in the Rust core, `seat_rules.rs`, held to `rulebook/cases/seatRules/`) | 4 | SAME | A:204 |
| 15 | Choice and time parsing: `parseChoices` = `CamperChoices.read`; `timeOf` = `ElectiveTimes.periodOf` (its rule, `takenBy`, now also in the Rust core, `seat_rules.rs`); `linkedOf` re-checked by `ElectiveLinkedSeats` | 4 | SAME | S:115 |
| 16 | Learned answers: `LearnedChoices` copies `c/learned`; `LearnedAnswers.partOf` and `SetupGuessValues.part` copy `patterns.keyPart` (`LearnedChoices.allows`, the pattern marker, `part` and the guess values now also in the Rust core, `learned.rs`, held to `rulebook/cases/learned/`; the copies stay until the parts call the core) | 4 | SAME | A:207, S:116 |
| 17 | Lock gate: `LockGate` = weekEditor `lockedChange` (`LockGate.firstKept` now also in the Rust core, `lock_gate.rs`, held to `rulebook/cases/locks/`; the screen's copy and Apex's stay until the parts call the core); `GeneratedEdits.lock` = `foldRun`; `ScheduleGridLocks.lockedWords` = weekEditor `lockedWords` | 4 | SAME | A:208, S:107 |
| 18 | Set-time clashes: `SetTimeClashes` (+Group, +Location) vs importEngine `setTimeClashes.js` | 4 | SAME | A:209, S:109 |
| 19 | Setup kinds: `SetupKinds.cls`, `SetupKinds.json`, screens' `setupKinds` | 4 | SAME | A:210, S:116 |
| 20 | Name folding: `FoundByName.fold`, `IncomingBatch.fold`, importEngine `foldName`, connector `common.js`; the connector's `namesSaid`/`noneSaid` differ from Apex with nothing tying them | 4 | CHANGES | A:211, S:110 |
| 21 | Camp words: `CampWordRules` plural and article vs screens' `terms` (Apex's rules now also in the Rust core, `camp_words.rs`, held to `rulebook/cases/campWords/`; step 9's `terms.rs` keeps the screens' copy, which differs from Apex only in items 102-104); `DayWords` vs `c/dayNames`; `TimeBlockTriggerHandler.rangeLabel` vs timeBlockLabel.js; `campClock` vs `CampClock` | 4 | SAME | A:212, S:116 |
| 22 | `standardWord` twice; the campLabels copy is missing the Seats→Seat rule. One copy means one answer | 5 | CHANGES | S:138 |
| 23 | Other mirrors: `GeneratedEngineNotes`↔notes.js; `GroupNamesShown`↔shownNames; `WeekCalendar`/`SeasonWeeks`↔`weeksOf`/`firstDayOf`/`weeksToFill`; `SlotIds`/`SlotSaves`↔grid.js and slotEdits; `WeekAccepts`↔weekChecks; `RainMarks`↔rain.js; `ManualBuildViews.options`↔`activityOptions`; `FormerNames`↔`renamedTo`; `AgentSetupNewRow`/`TimeBlockTriggerHandler.partOfDayFor`↔`newRows`; `AgentSameLocations`↔`sameLocation.keptByDefault` | 4 | SAME | A:214, S:108, S:111-112, S:116 |
| 24 | `linkedChoiceName` in importEngine and `SetupDeletionElectives.cls:133`, **no test ties them**: if they drift, a deleted linked choice quietly comes back on re-import | 4 | SAME | A:214, S:113 |
| 25 | Midnight (24:00) refusal in plan.js and `ImportPlan.cls`, **with different wording**. One copy means one wording | 4 | CHANGES | S:114 |
| 26 | Support-code letters three times (screens, `ErrorCodes.cls`, connector); terms version in `termsText` and `TermsGate.VERSION` | 4 | SAME | S:116 |
| 27 | The import's own grid writer repeats the engine's grid encoder | 4 | SAME | S:117 |
| 28 | "Every day readable" checked six times in Apex | 4 | SAME | A:216 |
| 29 | Id-normalising helpers seven or more times in Apex | 4 | SAME | A:220 |
| 30 | Weekday lists: five or more in Apex, six or more in screens, two in the engine | 3 | SAME | A:221, S:130, E:170 |
| 31 | "Seen"/revision checks written several times in Apex | 4 | SAME | A:224 |
| 32 | "Other season" check about five times across trigger classes | 4 | SAME | A:225 |
| 33 | Import save steps repeated (`ImportListSaves.run` vs `ImportSetupSaves.save`); coverage rows built by hand though `ImportWhoKinds.Kind.row` exists | 4 | SAME | A:32, A:226 |
| 34 | Outside keys: `OutsideOwned` copied line for line in `StaffMemberTriggerHandler` | 4 | SAME | A:227 |
| 35 | Small Apex copy-paste pairs (`rainOf`, `AgentSpecialCell.save`≈`AgentUndoSpecial.save`, `blockIn`, "camp of the season" query five times) | 4 | SAME | A:228 |
| 36 | Text fitting into the 131k field done two different ways | 4 | CHANGES | A:229 |
| 37 | "A, B and C" joining: four in Apex, five or more in screens, and **commas differ on screen** ("A, B, and C" vs "A, B and C"). One copy means one comma style | 5 | CHANGES (coordinator's call) | A:230, S:132 |

## B. Near-duplicates inside the engine (step 3, all SAME)

| # | Item | Source |
|---|---|---|
| 38 | Head of a span (`spanHeadKey` vs `headOf`) | E:161 |
| 39 | Cells of a placement, three copies | E:162 |
| 40 | Undo journals, three copies | E:163 |
| 41 | `movable` defined twice with different meanings | E:164 |
| 42 | "Does an activity's length fit here" loop, three copies | E:165 |
| 43 | `fuller`'s rank loop re-implements `lexLess` | E:167 |
| 44 | Early-goal counting, three copies | E:168 |
| 45 | `sortValue` twice; weekday tables twice (see 30) | E:169-170 |
| 46 | The model built twice (generate vs checkGeneratedWeek) | E:171 |
| 47 | Two `others` lookups in checks.js | E:172 |
| 48 | Carry-on handling done two ways | E:173 |
| 49 | `lockKey` re-exported through three files; `PAUSE_EVERY` defined twice | E:174-175 |
| 50 | explainOpen's `if (busy)` and `else` both set the same reason | E:176 |
| 51 | checkInputs.readActivities only wraps setup.readActivities | E:177 |

## C. Comparing builds and searching (step 3)

| # | Item | Mark | Source |
|---|---|---|---|
| 52 | Two "which build is better" comparators (`worse` vs `fuller`); GEN-8.5 is already marked "to change" | CHANGES | E:74, E:166 |
| 53 | Three overlapping searches (repairs, then the exact search, then moves between days). They stay; each one's reason is being written into the protocol now; any merge or drop needs measurement on the same test camps and Greg's decision (P, "Decided at the stopping point") | CHANGES (Greg decides) | E:201 |
| 54 | The lenient-repair double build (8.4/8.5) exists only because of repair 2's leniency | CHANGES | E:202 |
| 55 | Work ceilings sized to a 3-minute browser limit (RUN_WORK, LOOK_LIMIT, repair budgets): must stay for same-in-same-out, but their numbers need recalibrating, and every change can change weeks | CHANGES | E:191 |

## D. Dead or test-only code (SAME; owner is the step that ports the area)

| # | Item | Owner | Source |
|---|---|---|---|
| 56 | Engine: `RELAX_ORDER` export, unused `scheduleWeekSteps` results, `seedFromImport().placed`, `isCarryOn` export, `weekdayOf` re-export, `minimums` in the result (worth a check), orphan doc comments | 3 | E:180-186 |
| 57 | Stale rule ID: checks.js:333 and tests cite "GEN-6.4", which doesn't exist (it's 9.11) | 2 | E:187 |
| 58 | Apex: `AgentWeeks.weekOf`, `AgentSchedules.isLocked`, `BlankWeek.build(Id,Id)`, `ElectiveSetTimes.placeSet`, `ElectiveSetupTriggers.setsSaving(List)`, `ImportUndo.latest(Id)`, one-argument `followProgramDays`, `ActivityLeaders.of`, unused `labels` parameter, possibly `ImportItemUses.reasons` two-argument form, pass-through `CampLabels.whyCannotEdit/save` | 4 | A:233-242 |
| 59 | Screens, possibly dead: `weekEditor.isAwayAt`, `week.activityCells`, `setupRules.rainPlanOptions`, `errors.errorMessage`, `motion.untrack`, `rootsLooks.HW`, `withPending`, six lists.js re-exports, `connect/code.js` (tests not checked) | 5 | S:148-155 |
| 60 | Stale screen comments (menu.js "Coming" entries; stranded doc comments) | 5 | S:157 |

## E. Workarounds the core won't need (SAME unless marked)

| # | Item | Owner | Mark | Source |
|---|---|---|---|---|
| 61 | Generator/yield stepping and the progress bar threaded through the engine; report progress by callback instead | 3 | SAME | E:190 |
| 62 | Notes cut at 120,000 characters (a field size) | 3 | CHANGES | E:192 |
| 63 | Options capped at 9999 (a 4-digit field) | 3 | CHANGES | E:193 |
| 64 | Placed electives recognised by the shape of a Salesforce Id. The Rust core's step 9 (`core/engine/src/checks.rs`) takes it as data instead: an item marked `placed: true` (the rulebook's Rust runner marks exactly the items today's shape test matches, so outputs are the same); the JS engine still reads the shape | 3 | SAME | E:194 |
| 65 | Ties broken on Salesforce record Id (GEN-1.1, sameness). A different tie key can order ties differently | 3 | CHANGES | E:23, E:195 |
| 66 | Field names through `c/schema` in the engine; `"g\|d\|b"` string keys; `groupDayMost` stopping by throwing | 3 | SAME | E:196-198 |
| 67 | Salesforce-limit workarounds in Apex (A:245-257): the core leaves them out; the Salesforce part keeps them | 4 | SAME | A:244 |
| 68 | A "two saves clash" guard is still needed outside Salesforce, without row locks | 6 | SAME | A:250 |
| 69 | Screen workarounds: weekEditor file split, `buildInPieces`, one week per request in applyWeeks, `apexTime`, 15-character Id matching, LWS/Locker fixes | 5 | SAME | S:60-61, S:159 |
| 70 | Connector: sf CLI scraping and process killing, and the global namespace (not safe with two camps in one process), behind the `at` seam | 6 | SAME | S:87-96, S:159 |
| 71 | `scheduleViewsNamed` rebuilds group identity from CSV rows because the Outgoing rows carry no group Id | 6 | SAME | S:159 |

## F. Duplicate doors and screens

| # | Item | Owner | Mark | Source |
|---|---|---|---|---|
| 72 | Manual and Generated pairs over the same code (versions, publish, rain, add activity); restore chosen from three methods; two screens become two modes of one | 5 | SAME | A:261, S:141-142, S:169 |
| 73 | `getWeekSources` on two controllers; `getSavedSchedules` vs `getVersions`; `renameSchedule` reached two ways; add activity reached two ways; `TermsGate.state` read twice per visit | 5 | SAME | A:262, S:143-145 |
| 74 | `AgentCell` = `AgentCopyCells`; identical GETs of `AgentImportList` and `AgentImportWorksheet`; `changeSeat`/`changeSeatIn` | 4 | SAME | A:262-263 |
| 75 | Every outside capability has a REST door and a Flow door: **deliberate** (API-1.3), stays | 4 | SAME | A:263 |
| 76 | A third route into imports (`AgentImport*` calling `ImportController`), passing the terms gate twice | 4 | SAME | A:264 |
| 77 | Program and week pickers twice; picker rail markup three times | 5 | SAME | S:120 |
| 78 | "Save, read again, say whether it was done" (CORE-6.25) three variants | 5 | SAME | S:121 |
| 79 | "Keep theirs / Use yours" re-implemented (about 300 lines) in activityDetails | 5 | SAME | S:122 |
| 80 | Three hand-built modals with the same Escape and focus code; the error banner four times | 5 | SAME | S:123 |
| 81 | specialDetails and activityDetails are the same details panel | 5 | SAME | S:124 |
| 82 | campSetup.html repeats the setup-list block and "Next" about 11 times | 5 | SAME | S:125 |
| 83 | Import screens: copied `askFirst` and floating error; two stamped setup reads; `saveWorkbook` a superset of `saveList`; two save-request builders; repeated loops inside lists/ | 5 | SAME | S:126-127 |
| 84 | Small helpers redefined (`minutesOf`/`clockOf` 8+, `shortDate` 4, `compareText` 3, `RANK_NAMES` 2, key builders 4, `MS_PER_MINUTE` 3+, two 10-minute passing-time constants) | 5 | SAME | S:128-137 |
| 85 | Screen order in `screens.js` and `rootsLooks.js`; the rootsLooks copy leaves out staff and learned. One copy means Roots gains them | 5 | CHANGES | S:139 |
| 86 | Pure rules living in screen folders (offerings, linked choice, seats, downloads, agent-only exports) | 5 | SAME | S:146 |
| 87 | The connector ships a second built copy of the screens' rules (`build-connect.js`) | 5 | SAME | S:98 |

## G. Three undo systems

| # | Item | Owner | Mark | Source |
|---|---|---|---|---|
| 88 | Connector undo (lasts only while the connector runs, API-1.14), import undo (a log in Salesforce fields), learned-answer undo. Joining them would change how long and how far undo reaches | 4 | CHANGES (coordinator's call) | A:56-59 |

## H. Protocol text that has drifted (owner 2; the coordinator's call, reported to Greg; P, "Decided at the stopping point")

| # | Item | Mark | Source |
|---|---|---|---|
| 89 | "Established" vs "Steady" (MEMO-3.2 vs 7.4); the screen says Steady (S:198) | CHANGES (coordinator's call) | A:270 |
| 90 | The GEN header still lists superseded 10.1-10.10 | SAME (coordinator's call) | A:271 |
| 91 | INGEST-2.9 vs 2.30: is a noon Lunch all day or morning only? | CHANGES (coordinator's call) | A:272 |
| 92 | CORE-4.6 vs LOCK-4.13: what may replace a locked cell | CHANGES (coordinator's call) | A:273 |
| 93 | CORE-6.3 vs the bronze dots in LOCK-5.7 | CHANGES (coordinator's call) | A:274 |
| 94 | CORE-1.30, 1.33 and 6.4 marked contradicted by today's code | CHANGES (coordinator's call) | A:275 |
| 95 | CI rules sit outside protocol-index | SAME (coordinator's call) | A:276 |
| 96 | CORE-1.0 says anyone with access may change camp words; the code asks for more | CHANGES (coordinator's call) | A:288 |

## I. Suspected bugs (found by the map; fixing one changes behaviour)

| # | Item | Owner | Mark | Source |
|---|---|---|---|---|
| 97 | Copy season and Change season may accept Feb 30 (plain `Date.valueOf`), while Create season refuses it (checked) | 4 | CHANGES | A:222 |
| 98 | `ImportedWeekGuard.refuseDays:96` checks `allowed > 0`, not `trusted()`, so publish-guard writes aren't trusted for an imported week's days (checked) | 4 | CHANGES | A:268 |
| 99 | `SetupDelete.nameOf` skips `PackageSchema`: possible namespace bug, not checked in a namespaced org | 4 | CHANGES | A:256 |
| 100 | `AgentDeleteSeason.run:46` and `AgentApplyToOtherWeeks.run:146` depend on state left by `preview()`, with no fallback | 4 | SAME | A:267 |
| 101 | Not yet ported to the Rust core: `checks.js` withSpecialDays (a special day's places Finalize would refuse, GEN-9.12) and Manual Build's check model (`byHand`, `setUpAt`); needed before Manual Build runs on the core | 3 | SAME | PR #747 review |
| 102 | Apex and CORE-1.35 differ: the protocol gives one plural rule for every word, but five of Shoresh's own words stay the same in the plural (Availability, Groups at once, Groups that fit, Minimum to run, Times per week: `CampLabels.SAME_IN_PLURAL`, all five among the 42 camp-word terms). The rulebook keeps Apex's (`campWords` words-001) | 4 | SAME (protocol wording, coordinator's call) | PR #765 |
| 103 | Apex's plural and article read text by its own rules, where the screens' `c/terms` differs: only a small final y becomes "ies" ("SKY" gives "SKYies", the screens "SKies"; words-006), a word with a line break in it always takes "a" and always just adds "s" (words-007), and lower case follows the person's locale (in Turkish, "I" is no vowel). The Rust core keeps Apex's, with an English locale | 4 | CHANGES when joined with the screens' copy (coordinator's call) | PR #765 |
| 104 | Saving camp words compares Shoresh's own words capitals aside (Apex `==`), and trims as Apex does (what is at or below a space; a word of other white space only counts as blank). Kept in the Rust core; the screens' copy is not compared | 4 | SAME | PR #765 |
| 105 | A camper whose only choice at a time is ranked 1000 or worse (1500) costs more there than a seat they didn't ask for, so the seat solver can seat them unasked with no reason, which ELECT-6.6 says every such seat carries (`electiveEngine.js` UNRANKED_COST and notRequestedReason; `core/engine/src/seats.rs` the same). Kept as today, pinned by seat case `synthetic-069`. No choices sheet reaches rank 1000 (a 25-choice form tops out at 25) | 4 | CHANGES (Greg decides) | PR #764 review |
| 106 | An answer is cut to 255 UTF-16 units (`ImportAnswers.rowOf` `left(255)`). Where the cut splits a character written as two units (an emoji at the 255th place), Apex keeps half of it and the Rust core can't hold that half, so it keeps a replacement character (`learned.rs` left); and an empty answer given is saved as none by Salesforce, where the core keeps it empty. No case holds either (a saved answer of none is matched: remember-012) | 4 | CHANGES (coordinator's call) | PR #768 |
| 107 | Change on "What Shoresh has learned" for two similar names, one of them the camp's: the screen offers only the answer's own "same" and "different" (`c/learned` kinds.js similar), but Apex accepts "a", "b" and "different" (`LearnedChoices`), so a sent "same" with the other letter is taken (MEMO-4.4: "Shoresh MUST accept no other"). The cases keep Apex's (allows-015) | 4 | CHANGES (coordinator's call) | PR #768 |
| 108 | Not yet ported to the Rust core: `SetupDeletions`' questions, `LearnedUndo`'s "changed since" and the guess records' reads stay with the part (records); of the screens' pattern rules, the words of "What Shoresh has learned" (`c/learned`) are the step's next part (the suggestions on an import's questions and the rest of `c/patterns` now ported: register 114). What a guess's question is about (`SetupGuessValues.guessOf(question)`) is ported with the record's kind given by the part, never read from the Id's shape (as register 64), held to `learned/` guess-001 to 014 (PR for E4's second half) | 4 | SAME | PR #768, E4 second half |
| 109 | A schedule cell names its item by number. Apex reads any script's digits as one (`String.isNumeric`, then `Integer.valueOf`, so "١" may name the first item); the Rust core's `seat_rules.rs` reads only 0-9, so such a cell holds nothing there. No Shoresh writer puts other digits in a cell (`ScheduleGrid` writes 1, 2, ...), so no camp meets it; not pinned by a case, since the Rust core has no table of other scripts' digits | 4 | SAME (coordinator's call) | PR #769 review |
| 110 | Apex finds a bunk named in a schedule's grid by its Salesforce Id, so a 15-character id finds the 18-character bunk; the Rust core (`seat_rules.rs`) matches ids by their exact text. The part hands ids to the core in one form (Salesforce: 18 characters, as Apex writes them), so the answer is the same (rulebook/README.md, "A rules case") | 4 | SAME | PR #769 review |
| 111 | Apex's Elective seats failed with no answer ("Shoresh couldn't tell why") when bunks in No division held a set in the same time block as a division whose order is the same (0 or blank), or a bunk with no division did: `ElectiveTimes.PeriodOrder` compared the missing division's id. Now a time with no division goes after the divisions it ties with (the screens list what has no division or no order last), in Apex and the Rust core alike; seat rules cases seat-rule-011 and 034 pin it, `ElectiveSeatsNoDivisionTest` opens such a camp | 4 | Fixed (Greg, 2026-12-18), #773 | Batch #771 org run |
| 112 | The patterns in a camp's remembered answers (`c/patterns` templatesOf, patternGroups, evaluate, patternsOf, with `c/importEngine` names.js similarity and foldName) now also in the Rust core (`patterns.rs`), held to `rulebook/cases/patterns/` made from today's JS; the screens' copy stays until the screens call the core | 4 | SAME | E4 second half |
| 113 | What the core reads differently from a browser, where no case or part reaches: a saved time is read as ECMAScript's date-time format as V8 reads it (`patterns.rs` date_parse); a date-time with no offset is read as UTC there, where a browser reads it in its own time zone, and other text a browser may also read is no time (the oldest). The part sends Salesforce's time with its "Z". Letters and numbers (`\p{L}`, `\p{N}`) are Unicode 17's (`letters.rs`), and lower case follows the Unicode of the core's Rust, where a browser has its own version of each | 4 | SAME | E4 second half |
| 114 | What a camp's remembered answers suggest on an import's questions (`c/patterns` suggestionsFor, builtInSuggestion with `CAMP_WORDS` and wordKey, autoAnswersFor, withLearning, whose, fromAnswers, with `c/terms` listed and shortDate) now also in the Rust core (`suggestions.rs`), held to `rulebook/cases/patterns/` (suggest, knew, auto, learning, whose, from cases) made from today's JS; a drift test pins `CAMP_WORDS`. Where no case or part reaches: a camp word's accents are folded by a table from Node's NFD (`letters.rs` WORD_FOLDS, checked against every code point); names are put in reading order as `localeCompare` (numeric, base) orders ASCII's letters, digits, spaces and punctuation and accented Latin letters, and past those by code point, where a browser uses its full collation; a moment in time (not a date) is shown as its day in UTC, where a browser takes its own time zone (the part sends a Date, `answeredOn`; so shortDate's branches for a moment in time, a number or `true` are reached by no part, and no case holds them: in JavaScript they depend on the machine's time zone). The screens' copy stays until the screens call the core | 4 | SAME | E4b |
