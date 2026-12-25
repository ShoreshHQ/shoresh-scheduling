/**
 * What every place that keeps a season's setup must do when a save would leave two fixed or recurring
 * activities that can't both happen: refuse it, whichever side it comes from, in today's words (Apex
 * `SetTimeGuard`, `SetTimeTriggers`, `SetTimeMessages`). The camp is `SetTimeTestData`'s, and each
 * sentence is asserted by `SetTimeClashesTest`; a case that isn't there says so. Run on a
 * `SetupUnderTest` beside the cases in setup-cases.ts.
 */
import assert from "node:assert/strict";
import {
  LIST_KINDS,
  type OpenedSetup,
  type RowChange,
  type SentRow
} from "../setup.ts";
import {
  add,
  aSeason,
  changeOf,
  gone,
  NO_MARK,
  notAllowed,
  open,
  put,
  refusedEach,
  saved,
  type SetupUnderTest
} from "./setup-cases.ts";

const MAIN = { program: "main" };

const block = (
  id: string,
  name: string,
  startTime: string,
  endTime: string,
  partOfDay: "Morning" | "Afternoon"
): RowChange =>
  add("timeBlocks", {
    ...MAIN,
    id,
    name,
    startTime,
    endTime,
    partOfDay,
    sortOrder: null
  });
const division = (id: string, name: string, sortOrder: number): RowChange =>
  add("divisions", { ...MAIN, id, name, noDivision: false, sortOrder });
const group = (
  id: string,
  name: string,
  its: string,
  sortOrder: number
): SentRow<"groups"> => ({
  id,
  name,
  division: its,
  availability: "AllDay",
  sortOrder
});
const location = (
  id: string,
  name: string,
  groupsThatFit: number
): SentRow<"locations"> => ({
  id,
  name,
  groupsThatFit,
  area: null,
  sortOrder: null
});
/** One time block long, everywhere, from the start of "period-1" unless said. */
const fixed = (
  id: string,
  name: string,
  over: Partial<SentRow<"fixedActivities">> = {}
): SentRow<"fixedActivities"> => ({
  ...MAIN,
  id,
  name,
  timeBlock: "period-1",
  lastTimeBlock: null,
  length: 1,
  earlyBlocks: null,
  earlyDay: null,
  location: null,
  sortOrder: null,
  ...over
});
/** On Mondays. */
const recurring = (
  id: string,
  name: string,
  over: Partial<SentRow<"recurringActivities">> = {}
): SentRow<"recurringActivities"> => ({
  ...MAIN,
  id,
  name,
  days: ["Monday"],
  timeBlock: "period-1",
  lastTimeBlock: null,
  length: 1,
  location: null,
  sortOrder: null,
  ...over
});
const who = (
  recurringActivity: string,
  target: { readonly division: string } | { readonly group: string }
): SentRow<"whoRows"> => ({
  id: `${recurringActivity}-for`,
  recurringActivity,
  electiveSet: null,
  division: null,
  group: null,
  ...target
});
/** Off in every week but one. */
const onlyIn = (
  week: number,
  id: string,
  of: Partial<typeof NO_MARK> | object
): RowChange[] =>
  [1, 2, 3, 4]
    .filter((one) => one !== week)
    .map((one) =>
      add("weekExceptions", {
        ...NO_MARK,
        ...of,
        id: `${id}-off-${String(one)}`,
        week: `week-${String(one)}`
      })
    );

/** Main runs Monday to Thursday; Groups A and B are Juniors, Group C a Senior; the Gym fits 3. */
async function made(
  camp: SetupUnderTest,
  ...rows: RowChange[]
): Promise<OpenedSetup> {
  assert.ok("answer" in (await camp.setup.save(aSeason(camp.words))));
  const now = await open(camp.setup);
  const [main] = now.programs;
  assert.ok(main);
  await saved(
    camp,
    now,
    put("programs", {
      ...main,
      days: ["Monday", "Tuesday", "Wednesday", "Thursday"]
    }),
    block("period-1", "Period 1", "09:00", "09:45", "Morning"),
    block("period-2", "Period 2", "10:00", "10:45", "Morning"),
    block("lunch", "Lunch", "12:00", "12:45", "Afternoon"),
    division("juniors", "Juniors", 1),
    division("seniors", "Seniors", 2),
    add("groups", group("group-a", "Group A", "juniors", 1)),
    add("groups", group("group-b", "Group B", "juniors", 2)),
    add("groups", group("group-c", "Group C", "seniors", 3)),
    add("locations", location("pool", "Pool", 1)),
    add("locations", location("gym", "Gym", 3))
  );
  if (rows.length > 0) {
    await saved(camp, await open(camp.setup), ...rows);
  }
  return open(camp.setup);
}

const FIXED = "fixedActivities";
const RECURRING = "recurringActivities";
const BOTH_FIXED = "Change the time block, length, or weeks of one of them.";
const TRY_AGAIN = "Change one of them first, then try again.";

export const clashCases: Readonly<
  Record<string, (camp: SetupUnderTest) => Promise<void>>
> = {
  "clash: two fixed activities in one time block": async (camp) => {
    await made(camp, add(FIXED, fixed("flagpole", "Flagpole")));
    await refusedEach(camp, [
      [
        "added",
        [add(FIXED, fixed("carpool", "Carpool"))],
        notAllowed(
          FIXED,
          "flagpole",
          '"Carpool" and "Flagpole" would both have Group A in Period 1 on Monday in Week 1. ' +
            BOTH_FIXED
        )
      ]
    ]);
    // In another time block it is saved, and then can't be moved.
    const carpool = fixed("carpool", "Carpool", { timeBlock: "period-2" });
    await saved(camp, await open(camp.setup), add(FIXED, carpool));
    await refusedEach(camp, [
      [
        "moved",
        [put(FIXED, { ...carpool, timeBlock: "period-1" })],
        notAllowed(
          FIXED,
          "flagpole",
          '"Carpool" and "Flagpole" would both have Group A in Period 1 on Monday in Week 1. ' +
            BOTH_FIXED
        )
      ]
    ]);
  },

  "clash: two new ones in one save, each of them alone all right": async (
    camp
  ) => {
    // Not in SetTimeClashesTest: a save that writes several records is checked once, at its end
    // (SetTimeGuard).
    await made(camp);
    await refusedEach(camp, [
      [
        "both",
        [
          add(FIXED, fixed("carpool", "Carpool")),
          add(FIXED, fixed("flag", "Flag"))
        ],
        notAllowed(
          FIXED,
          "flag",
          '"Carpool" and "Flag" would both have Group A in Period 1 on Monday in Week 1. ' +
            BOTH_FIXED
        )
      ]
    ]);
  },

  "clash: a fixed and a recurring activity, each named with its own fields":
    async (camp) => {
      await made(camp, add(FIXED, fixed("flagpole", "Flagpole")));
      await refusedEach(camp, [
        [
          "for Group C",
          [
            add(RECURRING, recurring("swim", "Swim")),
            add("whoRows", who("swim", { group: "group-c" }))
          ],
          notAllowed(
            RECURRING,
            "swim",
            '"Flagpole" and "Swim" would both have Group C in Period 1 on Monday in Week 1. ' +
              'Change the time block, length, or weeks of "Flagpole", or the days, who it ' +
              'covers, or weeks of "Swim" (a recurring activity).'
          )
        ]
      ]);
    },

  "clash: past the last time block, from the activity or from the time block":
    async (camp) => {
      await made(camp);
      const rest = (length: number): SentRow<"fixedActivities"> =>
        fixed("rest", "Rest", { timeBlock: "period-2", length });
      await refusedEach(camp, [
        [
          "three from the second of three",
          [add(FIXED, rest(3))],
          notAllowed(
            FIXED,
            "rest",
            '"Rest" takes 3 time blocks, which would run past the last time block of Main. ' +
              "Shorten it, or choose an earlier time block."
          )
        ]
      ]);
      await saved(camp, await open(camp.setup), add(FIXED, rest(2)));
      const lunch = (await open(camp.setup)).timeBlocks.find(
        ({ id }) => id === "lunch"
      );
      assert.ok(lunch);
      const takes = notAllowed(
        FIXED,
        "rest",
        '"Rest" takes 2 time blocks, which would run past the last time block of Main. ' +
          'Change "Rest" first, then try again.'
      );
      await refusedEach(camp, [
        ["Lunch deleted", [gone("timeBlocks", "lunch")], takes],
        [
          "Lunch moved before Period 2",
          [
            put("timeBlocks", {
              ...lunch,
              startTime: "08:00",
              endTime: "08:45"
            })
          ],
          takes
        ]
      ]);
      // One nothing spans can go.
      await saved(camp, await open(camp.setup), gone("timeBlocks", "period-1"));
    },

  "clash: a day the program doesn't run, from the activity or the program":
    async (camp) => {
      await made(camp);
      const swim = (
        ...days: SentRow<"recurringActivities">["days"]
      ): SentRow<"recurringActivities"> => recurring("swim", "Swim", { days });
      await refusedEach(camp, [
        [
          "ticked for Friday",
          [add(RECURRING, swim("Monday", "Friday"))],
          notAllowed(
            RECURRING,
            "swim",
            '"Swim" is ticked for Friday, but Main does not run on Fridays. Untick Friday.'
          )
        ]
      ]);
      await saved(
        camp,
        await open(camp.setup),
        add(RECURRING, swim("Monday", "Thursday"))
      );
      const [main] = (await open(camp.setup)).programs;
      assert.ok(main);
      await refusedEach(camp, [
        [
          "the program stops running on Thursday",
          [
            put("programs", {
              ...main,
              days: ["Monday", "Tuesday", "Wednesday"]
            })
          ],
          notAllowed(
            RECURRING,
            "swim",
            '"Swim" is ticked for Thursday, but Main does not run on Thursdays. ' +
              'Change "Swim" first, then try again.'
          )
        ]
      ]);
    },

  "clash: more groups than a location fits, from the activity or the location":
    async (camp) => {
      await made(camp);
      const at = (its: string): SentRow<"fixedActivities"> =>
        fixed("flagpole", "Flagpole", { location: its });
      await refusedEach(camp, [
        [
          "at the Pool",
          [add(FIXED, at("pool"))],
          notAllowed(
            FIXED,
            "flagpole",
            '"Pool" fits 1 group at once, but "Flagpole" would have 3 there in Period 1 on ' +
              'Monday in Week 1. Choose another location, or raise how many groups fit at "Pool".'
          )
        ],
        [
          "at a new location",
          [
            add("locations", location("dock", "Dock", 2)),
            add(FIXED, at("dock"))
          ],
          notAllowed(
            FIXED,
            "flagpole",
            '"Dock" fits 2 groups at once, but "Flagpole" would have 3 there in Period 1 on ' +
              'Monday in Week 1. Choose another location, or raise how many groups fit at "Dock".'
          )
        ]
      ]);
      await saved(camp, await open(camp.setup), add(FIXED, at("gym")));
      await refusedEach(camp, [
        [
          "the Gym made smaller",
          [put("locations", location("gym", "Gym", 2))],
          notAllowed(
            FIXED,
            "flagpole",
            '"Gym" fits 2 groups at once, but "Flagpole" would have 3 there in Period 1 on ' +
              "Monday in Week 1. Keep it at 3 or more, or move it to another location first."
          )
        ],
        [
          // Not in SetTimeClashesTest: SetTimeGuard.changed, several sides in one save.
          "the Gym made smaller, and a time block added",
          [
            put("locations", location("gym", "Gym", 2)),
            block("snack", "Snack", "14:00", "14:15", "Afternoon")
          ],
          notAllowed(
            FIXED,
            "flagpole",
            '"Gym" fits 2 groups at once, but "Flagpole" would have 3 there in Period 1 on ' +
              'Monday in Week 1. Change "Flagpole" first, then try again.'
          )
        ]
      ]);
      // Bigger is never a clash.
      await saved(
        camp,
        await open(camp.setup),
        put("locations", location("gym", "Gym", 9))
      );
    },

  "clash: another program's groups at the same time count at a location":
    async (camp) => {
      await made(
        camp,
        add(FIXED, fixed("flagpole", "Flagpole", { location: "gym" }))
      );
      const teens = { program: "teens" };
      await saved(
        camp,
        await open(camp.setup),
        add("programs", {
          id: "teens",
          name: "Teens",
          days: ["Monday"],
          sortOrder: 2
        }),
        add("timeBlocks", {
          ...teens,
          id: "early",
          name: "Early",
          startTime: "09:30",
          endTime: "10:15",
          partOfDay: "Morning",
          sortOrder: null
        }),
        add("divisions", {
          ...teens,
          id: "teens-division",
          name: "Teens",
          noDivision: false,
          sortOrder: null
        }),
        add("groups", group("teens-1", "Teens 1", "teens-division", 1))
      );
      const stretch = fixed("stretch", "Stretch", {
        ...teens,
        timeBlock: "early",
        location: "gym"
      });
      const four =
        '"Gym" fits 3 groups at once, but "Flagpole" and "Stretch" would have 4 there in ' +
        "Early on Monday in Week 1. ";
      await refusedEach(camp, [
        [
          "added",
          [add(FIXED, stretch)],
          notAllowed(
            FIXED,
            "stretch",
            `${four}Choose another location, or raise how many groups fit at "Gym".`
          )
        ]
      ]);
      // Not in SetTimeClashesTest: SetTimeMessages.fix with two there.
      await saved(
        camp,
        await open(camp.setup),
        put("locations", location("gym", "Gym", 4)),
        add(FIXED, stretch)
      );
      await refusedEach(camp, [
        [
          "the Gym made smaller",
          [put("locations", location("gym", "Gym", 3))],
          notAllowed(
            FIXED,
            "stretch",
            `${four}Keep it at 4 or more, or move one of them to another location first.`
          )
        ]
      ]);
    },

  "clash: who a recurring activity is for, made everyone": async (camp) => {
    const swim = recurring("swim", "Swim");
    await made(
      camp,
      add(RECURRING, swim),
      add(RECURRING, recurring("gym", "Gym")),
      add("whoRows", who("swim", { division: "juniors" })),
      add("whoRows", who("gym", { division: "seniors" }))
    );
    const both = notAllowed(
      RECURRING,
      "swim",
      '"Gym" and "Swim" would both have Group A in Period 1 on Monday in Week 1. ' +
        "Change the time block, length, days, who it covers, or weeks of one of them."
    );
    await refusedEach(camp, [
      ["its last one taken away", [gone("whoRows", "gym-for")], both],
      [
        "changed to the other's",
        [put("whoRows", who("gym", { division: "juniors" }))],
        both
      ],
      [
        "one more",
        [
          add("whoRows", {
            ...who("gym", { group: "group-a" }),
            id: "gym-for-a"
          })
        ],
        both
      ]
    ]);
    // The recurring activity itself goes, and who it was for with it: nothing left to clash.
    await saved(camp, await open(camp.setup), gone(RECURRING, "gym"));
  },

  "clash: a week ticked back on for a fixed activity, a group or a location":
    async (camp) => {
      const off = (id: string, week: number, of: object): RowChange =>
        add("weekExceptions", {
          ...NO_MARK,
          ...of,
          id,
          week: `week-${String(week)}`
        });
      await made(
        camp,
        // Flag runs only in Week 1 and Carpool in every other.
        add(FIXED, fixed("flag", "Flag", { timeBlock: "period-2" })),
        add(FIXED, fixed("carpool", "Carpool", { timeBlock: "period-2" })),
        ...onlyIn(1, "flag", { fixedActivity: "flag" }),
        off("carpool-off-1", 1, { fixedActivity: "carpool" }),
        // Group C is away in Week 1, when both would have it; and only then does Lunch C run.
        add(FIXED, fixed("break", "Break", { timeBlock: "lunch" })),
        add(RECURRING, recurring("lunch-c", "Lunch C", { timeBlock: "lunch" })),
        add("whoRows", who("lunch-c", { group: "group-c" })),
        ...onlyIn(1, "lunch-c", { recurringActivity: "lunch-c" }),
        off("c-away", 1, { group: "group-c" }),
        // Rest is at the Pool, which fits one, in Week 2 only, when the Pool is closed.
        add(FIXED, fixed("rest", "Rest", { location: "pool" })),
        ...onlyIn(2, "rest", { fixedActivity: "rest" }),
        off("pool-closed", 2, { location: "pool" })
      );
      await refusedEach(camp, [
        [
          "Flag in Week 2",
          [gone("weekExceptions", "flag-off-2")],
          notAllowed(
            FIXED,
            "flag",
            '"Carpool" and "Flag" would both have Group A in Period 2 on Monday in Week 2. ' +
              BOTH_FIXED
          )
        ],
        [
          // Not in SetTimeClashesTest: SetTimeTriggers.weekExceptionsMoved.
          "Flag's mark in Week 2 made Group B's",
          [
            put("weekExceptions", {
              ...NO_MARK,
              id: "flag-off-2",
              week: "week-2",
              group: "group-b"
            })
          ],
          notAllowed(
            FIXED,
            "flag",
            '"Carpool" and "Flag" would both have Group A in Period 2 on Monday in Week 2. ' +
              BOTH_FIXED
          )
        ],
        [
          "Group C's mark in Week 1 made Group B's",
          [
            put("weekExceptions", {
              ...NO_MARK,
              id: "c-away",
              week: "week-1",
              group: "group-b"
            })
          ],
          notAllowed(
            RECURRING,
            "lunch-c",
            '"Break" and "Lunch C" would both have Group C in Lunch on Monday in Week 1. ' +
              'Change the time block, length, or weeks of "Break", or the days, who it covers, or ' +
              'weeks of "Lunch C" (a recurring activity).'
          )
        ],
        [
          "the Pool's mark in Week 2 made the Gym's",
          [
            put("weekExceptions", {
              ...NO_MARK,
              id: "pool-closed",
              week: "week-2",
              location: "gym"
            })
          ],
          notAllowed(
            FIXED,
            "rest",
            '"Pool" fits 1 group at once, but "Rest" would have 3 there in Period 1 on Monday ' +
              'in Week 2. Choose another location, or raise how many groups fit at "Pool".'
          )
        ],
        [
          "Lunch C in Week 2",
          [gone("weekExceptions", "lunch-c-off-2")],
          notAllowed(
            RECURRING,
            "lunch-c",
            '"Break" and "Lunch C" would both have Group C in Lunch on Monday in Week 2. ' +
              'Change the time block, length, or weeks of "Break", or the days, who it covers, or ' +
              'weeks of "Lunch C" (a recurring activity).'
          )
        ],
        [
          "Group C back in Week 1",
          [gone("weekExceptions", "c-away")],
          notAllowed(
            RECURRING,
            "lunch-c",
            '"Break" and "Lunch C" would both have Group C in Lunch on Monday in Week 1. ' +
              TRY_AGAIN
          )
        ],
        [
          "the Pool open in Week 2",
          [gone("weekExceptions", "pool-closed")],
          notAllowed(
            FIXED,
            "rest",
            '"Pool" fits 1 group at once, but "Rest" would have 3 there in Period 1 on Monday ' +
              'in Week 2. Change "Rest" first, then try again.'
          )
        ]
      ]);
    },

  "clash: a group at camp all day, a new group, a group in another division, a new week":
    async (camp) => {
      const c = {
        ...group("group-c", "Group C", "seniors", 3),
        availability: "MorningOnly"
      } as const;
      await made(
        camp,
        put("groups", c),
        add(FIXED, fixed("break", "Lunch break", { timeBlock: "lunch" })),
        add(RECURRING, recurring("swim-c", "Swim C", { timeBlock: "lunch" })),
        add("whoRows", who("swim-c", { division: "seniors" }))
      );
      const have = (name: string): object =>
        notAllowed(
          RECURRING,
          "swim-c",
          `"Lunch break" and "Swim C" would both have ${name} in Lunch on Monday in Week 1. ` +
            TRY_AGAIN
        );
      await refusedEach(camp, [
        [
          "Group C all day",
          [put("groups", { ...c, availability: "AllDay" })],
          have("Group C")
        ],
        [
          "a new Senior group",
          [add("groups", group("group-d", "Group D", "seniors", 4))],
          have("Group D")
        ],
        [
          "Group B made a Senior one",
          [put("groups", group("group-b", "Group B", "seniors", 2))],
          have("Group B")
        ]
      ]);
      // A new week, in which everything runs unless it is ticked off.
      const now = await open(camp.setup);
      const weeks = now.weeks.map(({ id }) => id);
      await saved(
        camp,
        now,
        put("groups", { ...c, availability: "AllDay" }),
        ...weeks.map((week) =>
          add("weekExceptions", {
            ...NO_MARK,
            id: `swim-c-off-${week}`,
            week,
            recurringActivity: "swim-c"
          })
        )
      );
      const { season } = await open(camp.setup);
      await refusedEach(camp, [
        [
          "a fifth week",
          [
            put("seasons", { ...season, endDate: "2026-07-31" }),
            add("weeks", {
              id: "week-5",
              name: "Week 5",
              startDate: "2026-07-27",
              endDate: "2026-07-30",
              sortOrder: 5
            })
          ],
          notAllowed(
            RECURRING,
            "swim-c",
            '"Lunch break" and "Swim C" would both have Group C in Lunch on Monday in Week 5. ' +
              TRY_AGAIN
          )
        ]
      ]);
    },

  "clash: an early day holds the time blocks before it that day only (CORE-3.7)":
    async (camp) => {
      await made(
        camp,
        add(
          FIXED,
          fixed("dismissal", "Dismissal", {
            timeBlock: "lunch",
            earlyDay: "Tuesday",
            earlyBlocks: 1
          })
        ),
        add(RECURRING, recurring("swim", "Swim", { timeBlock: "period-2" }))
      );
      await refusedEach(camp, [
        [
          "Art on Tuesday",
          [
            add(
              RECURRING,
              recurring("art", "Art", {
                timeBlock: "period-2",
                days: ["Tuesday"]
              })
            )
          ],
          notAllowed(
            RECURRING,
            "art",
            '"Dismissal" and "Art" would both have Group A in Period 2 on Tuesday in Week 1. ' +
              'Change the time block, length, or weeks of "Dismissal", or the days, who it ' +
              'covers, or weeks of "Art" (a recurring activity).'
          )
        ]
      ]);
    },

  "clash: other days, weeks and groups don't clash, and neither does an elective set":
    async (camp) => {
      const setup = await made(
        camp,
        add(RECURRING, recurring("swim", "Swim")),
        add(RECURRING, recurring("art", "Art", { days: ["Tuesday"] })),
        add(RECURRING, recurring("drama", "Drama")),
        add("whoRows", who("swim", { division: "juniors" })),
        add("whoRows", who("drama", { group: "group-c" })),
        add(FIXED, fixed("flag", "Flag", { timeBlock: "period-2" })),
        add(FIXED, fixed("carpool", "Carpool", { timeBlock: "period-2" })),
        ...onlyIn(1, "flag", { fixedActivity: "flag" }),
        ...onlyIn(2, "carpool", { fixedActivity: "carpool" }),
        // Placed around them, not refused (ELECT-7.6): SetTimePlan holds no elective set.
        add("electiveSets", {
          id: "chugim",
          name: "Chugim",
          timeBlock: "period-1",
          lastTimeBlock: null,
          days: ["Monday"]
        })
      );
      assert.equal(setup.recurringActivities.length, 3);
      assert.equal(setup.fixedActivities.length, 2);
      assert.equal(setup.electiveSets.length, 1);
    },

  "clash: a row's own rules are said first, and a clash in the camp's own words":
    async (camp) => {
      await made(
        camp,
        add(FIXED, fixed("flagpole", "Flagpole")),
        add("campWords", {
          term: "RecurringActivity",
          singular: "Iruah",
          plural: "Iruim"
        }),
        add("campWords", {
          term: "TimeBlock",
          singular: "Period",
          plural: "Periods"
        }),
        add("campWords", {
          term: "Week",
          singular: "Shavua",
          plural: "Shavuot"
        })
      );
      await refusedEach(camp, [
        [
          "no name as well",
          [add(FIXED, fixed("carpool", ""))],
          notAllowed(
            FIXED,
            "carpool",
            "Something required is blank. Fill it in and save again.",
            "name"
          )
        ],
        [
          "the clash alone",
          [add(RECURRING, recurring("swim", "Swim"))],
          // SetTimeMessages, in the camp's words (word walk W1: "an Iruah").
          notAllowed(
            RECURRING,
            "swim",
            '"Flagpole" and "Swim" would both have Group A in Period 1 on Monday in Week 1. ' +
              'Change the Period, length, or Shavuot of "Flagpole", or the days, who it covers, ' +
              'or Shavuot of "Swim" (an Iruah).'
          )
        ]
      ]);
    },

  "clash: a camp that already holds one can still save what doesn't make one":
    async (camp) => {
      await made(
        camp,
        add(FIXED, fixed("flagpole", "Flagpole")),
        add(FIXED, fixed("carpool", "Carpool", { timeBlock: "period-2" })),
        add(FIXED, fixed("rest", "Rest", { timeBlock: "lunch" })),
        add("electiveSets", {
          id: "chugim",
          name: "Chugim",
          timeBlock: null,
          lastTimeBlock: null,
          days: []
        }),
        add("weekExceptions", {
          ...NO_MARK,
          id: "a-away",
          week: "week-4",
          group: "group-a"
        })
      );
      await camp.moveUnchecked("carpool", "period-1");
      const setup = await camp.again();
      const now = await open(setup);
      const [main] = now.programs;
      const [week] = now.weeks;
      assert.ok(main && week);
      const each: Record<string, RowChange> = {
        "a week renamed": put("weeks", { ...week, name: "First Week" }),
        "a group renamed": put(
          "groups",
          group("group-a", "Owls", "juniors", 1)
        ),
        "a program renamed": put("programs", { ...main, name: "Day Camp" }),
        "a location that fits more": put(
          "locations",
          location("gym", "Gym", 9)
        ),
        "who an elective set is for": add("whoRows", {
          id: "chugim-for",
          recurringActivity: null,
          electiveSet: "chugim",
          division: null,
          group: "group-a"
        }),
        "a fixed activity deleted": gone(FIXED, "rest"),
        "a week deleted, a group's mark with it": gone("weeks", "week-4")
      };
      for (const [what, row] of Object.entries(each)) {
        const reply = await setup.save(changeOf(await open(setup), row));
        assert.ok("answer" in reply, `${what}: ${JSON.stringify(reply)}`);
      }
      // It is there all along, and is said when something that could make one is saved.
      await refusedEach(camp, [
        [
          "one of the two renamed",
          [put(FIXED, fixed("flagpole", "Flag"))],
          notAllowed(
            FIXED,
            "flagpole",
            '"Carpool" and "Flag" would both have Owls in Period 1 on Monday in First Week. ' +
              BOTH_FIXED
          )
        ]
      ]);
    },

  "clash: refused, and the same rows sent again without it are saved": async (
    camp
  ) => {
    const before = await made(camp, add(FIXED, fixed("flagpole", "Flagpole")));
    const clashing = changeOf(before, add(FIXED, fixed("carpool", "Carpool")));
    assert.ok("failure" in (await camp.setup.save(clashing)));
    assert.ok("failure" in (await camp.setup.save(clashing)), "never saved");
    await saved(
      camp,
      before,
      add(FIXED, fixed("carpool", "Carpool", { timeBlock: "lunch" }))
    );
    const after = await open(await camp.again());
    assert.equal(after.fixedActivities.length, 2);
    for (const kind of LIST_KINDS.filter((one) => one !== FIXED)) {
      assert.deepEqual(after[kind], before[kind], kind);
    }
  }
};
