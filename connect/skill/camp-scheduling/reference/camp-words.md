# The camp's own words and Shoresh's terms

Read the camp's words with `read_camp_words` at the start and use them everywhere. A camp can rename
any term (CORE-1.0), each with its own singular and plural (CORE-1.35). Change them only when the
person asks (`change_camp_words`).

## Shoresh's terms, one meaning each

| Term                | Means                                                                  | Never say                                      |
| ------------------- | ---------------------------------------------------------------------- | ---------------------------------------------- |
| Season              | One run of camp, with a first and last day; holds weeks                | summer, year (as a term)                       |
| Program             | A part of camp with its own time blocks and days                       | cohort, track                                  |
| Week                | A dated stretch of a program's days; what is built and published       | rotation                                       |
| Block               | A named stretch of clock time in a day                                 | slot (and period, unless it's the camp's word) |
| Group               | Campers who move together all day                                      | bunk, cabin (unless the camp's word)           |
| Division            | A collection of groups in one program                                  | unit, tier                                     |
| Location            | A place an activity happens, with a "groups fit" number                | venue, facility                                |
| Groups fit          | How many groups a location holds at once (blank is 1)                  | capacity (alone)                               |
| Activity            | What gets scheduled: length, minimum, maximum, priority, who can do it | session                                        |
| Fixed activity      | Every group, same block, every day                                     | anchor                                         |
| Recurring activity  | A set, repeating time for some groups (lunch by division)              | recurring event                                |
| Special event       | A one-off that takes over part of a day                                |                                                |
| Special day         | Its own day with its own schedule, in place of the regular day         |                                                |
| Minimum / Maximum   | Fewest / most times a group does an activity in a week                 | cap                                            |
| Priority            | High or Low (blank is Low)                                             | Medium                                         |
| Lock                | A person's mark that a cell stays when the week is built again         | pin, hold                                      |
| Hand edit           | A placement a person made                                              | override                                       |
| Closure / Away      | Something not running that week / a group not at camp                  | outage, absent                                 |
| Version             | A saved copy of a week, kept before anything replaces it               | snapshot, backup                               |
| Published           | The one version of a program's week marked final                       | live, released                                 |
| Conflict            | Two things claiming the same group, location or limit at once          | double booking                                 |
| Open / Still needed | A cell nothing fills (with its reason) / short of a minimum            | gap, shortfall                                 |
| Staff member        | Someone who leads activities; named on them, never scheduled           | counselor (unless camp's word)                 |
| Needs a Look        | What waits on a person                                                 | needs attention                                |

The terms and their "never say" words are CORE-1.1 to CORE-1.39. An elective on its set is said in
the camp's Elective words, never "offering" (CORE-1.36).

## How to say things

- Counters: "29 of 35 placed", "still needed", "under", "over" (CORE-6.5). Leave out zeros.
- Dates month first: "Jul 3" (CORE-6.10).
- No record IDs or field names (CORE-6.6). Name things as the screen does.
- When two camps share a season's name, say it with its camp, like Summer 2026 (Maple Grove), as
  `list_seasons` gives it.
- Shoresh doesn't schedule staff: no shifts or availability (CORE-1.38). Say so rather than pretend.

## Turning a director's words into Shoresh's

- "first period", "after lunch" → a Block (by the camp's name for it).
- "Color war", "Zoo trip" → probably a special day; a trip is set up as a special day (SPECIAL-1.5).
- "chug", "club", "major" → the camp's word for Elective.
- "Seniors" → a Division: its groups, not one group.
- "the lake is closed week 3" → a closure for that week, not cell edits.
- "Seniors don't swim on Fridays" → neither setting says exactly that: "who can do it" without
  Seniors drops their Swim all week; Friday in "when it runs" drops Swim on Friday for every group.
  Say so and ask which they mean; never pick either yourself. Not cell edits.
