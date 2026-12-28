# Glossary

Citations: see `README.md`. Merged from E:260-295, A:328-376 and S:178-213. Screen words first;
code words in `code`.

## Camp and season
- **Camp / Season / Program / Week / Day:** the organisation; one run of camp with dates (one
  summer); a part of camp with its own days and time blocks (other programs share places); the
  dated days of one program, the unit built and published, with a first day of the week; one date.
- **Time block (period) / Part of day:** a named stretch of clock time, a column of a day; blocks
  can overlap. Morning or Afternoon by its start. Camp word e.g. "Period".
- **Cell / Carries on (`^`):** one group's block; the same activity continuing from the block above.
- **Division / Group (bunk) / No division:** an age band (camp word e.g. "Edah"); campers who move
  together, one row of the grid (`Group`); a hidden holding record for a group with no division
  (DIV-1.1). Same-named bunks show as "Bunk 4 (Juniors)" (DIV-1.4).
- **Availability / Away:** a group that is morning-only or afternoon-only; a group not at camp
  (hatched cells).
- **Numbered days:** saying "Day 3" instead of a weekday.
- **Roots:** the home screen; its parts are hand, cards, melds and table.

## Setup
- **Activity:** something a group does, placed by the scheduler. Its settings: length in blocks
  (multi-block = double period); weekly minimum and maximum (only the maximum may be exceeded);
  groups at once; same division only; priority High or Low; early-week goal ("N by Tuesday",
  `Early day` on a fixed activity is different, below); when it runs (off times); who leads it
  (staff, never scheduled).
- **Location (place) / groups that fit / area / location type:** where an activity happens; how
  many groups it holds at once across programs; area of camp (movement is changes between areas, noted, never a problem);
  a category of place.
- **Who it covers / who can do it (eligibility, "set up for"):** which groups or divisions an
  activity is for.
- **Fixed activity / Recurring activity / set times (`set time`):** every group, same block, every
  day / a set time for some groups or days / the family name for both. Placed by setup, never moved.
- **Early day:** the one day a fixed activity starts earlier (CORE-3.7).
- **Week off / closed (closure, week exception):** an item off that week; an activity or place not
  running this week.
- **Special day (`SpecialDate`) / Special event / Station / Trip / plan:** a whole day replaced by
  its own schedule; an event placed over cells; an event's columns (code says `groups`); a trip is
  set up as a special day; the item's own grid.
- **Rainy day / Rain plan / rain marks:** the indoor switch for a day; an outdoor activity's indoor
  alternative ("Rain plan full": no room indoors).
- **Camp words (`CampLabel`, `t.s`/`t.p`) / model term / following word:** the camp's own word for
  a Shoresh term ("Bunk"); Shoresh's standard word; a standard word that takes its form from a
  camp word.
- **Same location? / merge:** joining places whose names differ only in spacing or capitals.
- **Fill in weeks / weeks follow program days:** weeks made from season dates; weeks re-shaped when
  program days change.
- **Archive / Bring back:** a season made read-only and hidden; restored.

## Building and checking a week
- **Manual Build / Generated Schedule / Draft:** the hand-built and engine-built week screens, and
  each one's working schedule.
- **Generate / Rebuild / Try another / Option N / Fill the open cells / Start over:** the build
  actions. An option is the build's seed number.
- **Lock / Locked empty / Hand edit:** a cell the director keeps, always; an Open cell held open; a
  person's change (on Generated every build keeps it, free to change by hand).
- **Open cell:** an empty cell, which always comes with a reason (why).
- **Bend / dot:** a rule a placement breaks, shown on the Why list.
- **Never-blank:** fill an empty cell by going over a weekly maximum only.
- **Still needed / spread:** short of a weekly minimum / short of an early-week goal.
- **Overlapping:** a cell that breaks a rule it shares with other cells.
- **Trade:** a cell left Open on purpose so another group meets its minimum.
- **Imported week / floor:** a build is never emptier than the imported week.
- **Short week:** fewer days than normal; minimums kept or shrunk, as the camp chose.
- **Checks / counter / Why list / Accept / accepted line:** the week's problem lines; Accept hides a
  line until it gets worse.
- **Needs a look:** a problem shown, never fixed silently (bronze dot).
- **Update to match setup / setup dots:** bringing a week in line with setup changes; the marked cells.
- **Apply to other weeks / Copy from another week / Start from another week:** the week-copy actions.
- **Not set up yet / (removed):** named in a file but not created; deleted since it was placed.

## Versions and publishing
- **Version:** a saved copy of a week: saved by hand, automatic ("Before ..."), or imported.
- **Publish / Published / history / Changed since:** what families and other systems see; earlier
  published copies, kept and never deleted; edits made after publishing.

## Electives
- **Elective set (camp word e.g. "Chugim") / Offering / Proposed:** a set of electives at the same
  time; one elective in it with seats and a minimum (shown as "Elective"); an offering not yet
  confirmed. One elective at a place counts as one group per division.
- **Linked choice:** one offering across several weekday+block periods; applies to All, Only these,
  or All except.
- **Seats / Run (`Committed` / `Final`) / revision / fingerprint:** places in an elective; one
  version of the seats for a set and week, shown as "Draft" then "Final" (the word "run" is never
  shown); its save counter; where the set sat when seats were assigned.
- **Seat (`Assignment`) / locked / by hand / dropped:** a camper in an offering at a time; dropped =
  the offering ran below its minimum.
- **Assign / Finalize / Change seats (`startNewVersion`) / Clear:** the seats workflow; Clear is the
  end-of-season wipe.
- **Choices (`Preference`) / parent comments:** a camper's picks; notes kept with the camper.

## Imports and learned answers
- **Import last year / Import a list / Worksheet (`workbook`) / Copy season:** the ways records come
  in; all can be undone as imports. A worksheet is the whole camp as one workbook.
- **Plan / entry / key / stamp / seen (`was`):** the screen-built change list; one record in it; the
  screen's id for a new record; the setup as the review read it; the "as read" token that refuses a
  stale save.
- **Provenance / untouched / removals / superseded week:** records no one has changed since import;
  items a new file lacks; an older imported copy of a week.
- **Undo last import:** puts the camp back; each source has its own last import.
- **Read as / Leave it out for now / Bring back:** an import's decisions made without asking; a
  question kept for later; re-adding something deleted before (decision 45).
- **Learned (remembered) answer: Still asks / Suggested / Steady** (`ask` / `suggest` /
  `established`): import answers Shoresh reuses, and how strongly; auto-applied when Steady.
- **Guessed (`Proposed`) / Looks right:** values an import inferred, marked until a person confirms.
- **Deleted memory:** deleted items that later imports leave out.

## People, AI and outside systems
- **Ask first / confirm / ticket:** the person's own yes, asked by Shoresh itself and bound to the
  exact request.
- **Support code:** "For support: K7Q-4MX.", pointing to one Error Log entry.
- **Refusal:** Shoresh saying no in its own words.
- **Failure / Problem** (core code words, `core-shape.md`): anything the core answers instead of a
  result, one of Refused (a refusal), ChangedSince (someone else's change since it was read) or
  Unexplained (with a support code); a Problem is what went wrong as data, before it is said in the
  camp's words.
- **Terms gate:** Terms of Use and AI Use Policy, accepted once per org by an admin.
- **Outside system / source system / batch / capability / key:** CampMinder and similar; up to 200
  records sent at once; one door's logic; an integration login.
- **Outside ID / former names:** the other system's key; old names kept so imports still match.
- **Families / `at`:** the connector's groups of shared screen modules; its read and send calls,
  made as the person.

## Where the code word and the screen word differ (S:207-213, S:194-198, A:363)
| Code | Screen |
|---|---|
| screen key `schedules` | Saved versions |
| screen key `scheduleWeeks` | Schedules |
| screen key `learned` | Settings |
| screen key `import` | Import last year |
| Bring in choices | Import choices |
| Offering | Elective |
| tab `Camp_Setup` | Shoresh Scheduling |
| place | Location |
| Open schedule | View schedule |
| `Proposed` | Guessed |
| run `Committed` / `Final` | Draft / Final |
| `startNewVersion` | Change seats |
| `established` (also "Established" in MEMO-3.2) | Steady |
| `Group` | the camp's word, e.g. Bunk |
| `SpecialDate` | Special day |
| event `groups` | Stations |
| `Preference` | Choices |
| `Assignment` | Seat |
