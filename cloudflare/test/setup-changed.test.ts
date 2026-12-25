/**
 * What setup changed since a week was built, and why (screens/week/setup-changed.ts): each reason
 * "Update to match setup" gives today (force-app/main/default/classes/SetupMatch*.cls), in its words
 * and its order.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CampWeek, Item } from "../../screens/records/records.ts";
import {
  campWordsIn,
  campWordsRequest,
  type CampWordsAnswer
} from "../../screens/week/camp-words.ts";
import type { AtCamp } from "../../screens/week/cells.ts";
import { namedNow } from "../../screens/week/names.ts";
import { setupChanged } from "../../screens/week/setup-changed.ts";
import { benchCamp } from "../local/made-up.ts";
import { answerTo } from "./engine.ts";

const atCamp: AtCamp = (availability, partOfDay) =>
  answerTo(
    JSON.stringify({ call: "atCamp", availability, partOfDay })
  ) as boolean;

const ITEMS: Item[] = [
  { kind: "A", id: "a1", name: "Archery" },
  { kind: "F", id: "lunch", name: "Lunch" },
  { kind: "A", id: "a0", name: "Boats" },
  { kind: "E", id: "chugim", name: "Chugim" },
  { kind: "R", id: "swim", name: "Swim" },
  { kind: "S", id: "color war", name: "Color War" },
  { kind: "E", id: null, name: "Noted by name" }
];

/** Two time blocks of Archery, Lunch, an Open cell and Boats for one group; a cell each for others. */
const BUILT: CampWeek = ((): CampWeek => {
  const camp = benchCamp("small");
  const [first, ...rest] = camp.schedule.days;
  assert.ok(first);
  const at = { location: null, sortOrder: null };
  return {
    ...camp,
    activities: camp.activities.map((one) =>
      one.id === "a1"
        ? { ...one, name: "Archery" }
        : one.id === "a0"
          ? { ...one, name: "Boats" }
          : one
    ),
    fixedActivities: [{ id: "lunch", name: "Lunch", ...at }],
    recurringActivities: [{ id: "swim", name: "Swim", ...at }],
    electiveSets: [{ id: "chugim", name: "Chugim" }],
    schedule: {
      option: 1,
      notes: null,
      days: [
        {
          ...first,
          items: ITEMS,
          rows: ["1,^,2,,3", "4,,,,", "5,,,,", "6,7,,,"]
        },
        ...rest
      ]
    }
  };
})();
const MONDAY = "2026-07-06";
const ARCHERY = `${MONDAY}|g00|b0`;
const LUNCH = `${MONDAY}|g00|b2`;
const BOATS = `${MONDAY}|g00|b4`;
const CHUGIM = `${MONDAY}|g01|b0`;
const SWIM = `${MONDAY}|g02|b0`;
const EVENT = `${MONDAY}|g03|b0`;
const NOTED = `${MONDAY}|g03|b1`;

const OFF = {
  activity: null,
  location: null,
  group: null,
  fixedActivity: null,
  recurringActivity: null
};
const offThisWeek = (
  ...offs: Partial<typeof OFF | Record<string, string>>[]
) => ({
  weekExceptions: offs.map((off, i) => ({ ...OFF, id: String(i), ...off }))
});
const without = <T extends { readonly id: string }>(
  all: readonly T[],
  id: string
): T[] => all.filter((one) => one.id !== id);
const changing = <T extends { readonly id: string }>(
  all: readonly T[],
  id: string,
  change: Partial<T>
): T[] => all.map((one) => (one.id === id ? { ...one, ...change } : one));

function changed(change: Partial<CampWeek>): ReturnType<typeof setupChanged> {
  const week = namedNow({ ...BUILT, ...change });
  const words = campWordsIn(
    answerTo(campWordsRequest(week)) as CampWordsAnswer
  );
  return setupChanged(week, words, atCamp);
}

describe("what setup changed since the week was built", () => {
  const cases: [
    what: string,
    change: Partial<CampWeek>,
    reasons: Readonly<Record<string, string>>
  ][] = [
    ["nothing", {}, {}],
    [
      "an activity deleted",
      { activities: without(BUILT.activities, "a1") },
      { [ARCHERY]: "Deleted from setup" }
    ],
    [
      "an activity closed this week",
      offThisWeek({ activity: "a1" }),
      { [ARCHERY]: "Not running this week" }
    ],
    [
      "a place closed this week",
      offThisWeek({ location: "loc0" }),
      { [ARCHERY]: "loc0 is closed this week" }
    ],
    [
      "both: the activity's own says more",
      offThisWeek({ location: "loc0" }, { activity: "a1" }),
      { [ARCHERY]: "Not running this week" }
    ],
    [
      "an off time on another of its time blocks",
      {
        offTimes: [{ id: "o", activity: "a1", day: "Monday", timeBlock: "b1" }]
      },
      { [ARCHERY]: "Not running then" }
    ],
    [
      "off times of another day, time block or activity",
      {
        offTimes: [
          { id: "o1", activity: "a1", day: "Tuesday", timeBlock: "b0" },
          { id: "o2", activity: "a1", day: "Monday", timeBlock: "b3" },
          { id: "o3", activity: "a2", day: "Monday", timeBlock: "b0" }
        ]
      },
      {}
    ],
    [
      "a group away",
      offThisWeek({ group: "g00" }),
      {
        [ARCHERY]: "Not at camp this week",
        [LUNCH]: "Not at camp this week",
        [BOATS]: "Not at camp this week"
      }
    ],
    [
      "groups deleted",
      { groups: BUILT.groups.slice(0, 1) },
      {
        [CHUGIM]: "No longer in Main",
        [SWIM]: "No longer in Main",
        [EVENT]: "No longer in Main",
        [NOTED]: "No longer in Main"
      }
    ],
    [
      "a group at camp for afternoons only",
      {
        groups: changing(BUILT.groups, "g02", {
          availability: "AfternoonOnly"
        })
      },
      { [SWIM]: "Not at camp then" }
    ],
    [
      "a time block deleted",
      { timeBlocks: without(BUILT.timeBlocks, "b2") },
      { [LUNCH]: "Period 3 is no longer set up" }
    ],
    [
      "a new time block between two that one placement covers",
      {
        timeBlocks: [
          ...BUILT.timeBlocks,
          {
            id: "between",
            name: "Snack",
            startTime: "08:45",
            endTime: "09:00",
            partOfDay: "Morning",
            sortOrder: 9
          }
        ]
      },
      { [ARCHERY]: "Its time blocks changed" }
    ],
    [
      "a day the program no longer runs",
      { program: { ...BUILT.program, days: ["Tuesday"] } },
      Object.fromEntries(
        [ARCHERY, LUNCH, BOATS, CHUGIM, SWIM, EVENT, NOTED].map((cell) => [
          cell,
          "Not a day of Main now"
        ])
      )
    ],
    [
      "a day no longer in the week",
      { week: { ...BUILT.week, startDate: "2026-07-07" } },
      Object.fromEntries(
        [ARCHERY, LUNCH, BOATS, CHUGIM, SWIM, EVENT, NOTED].map((cell) => [
          cell,
          "Not a day of Main now"
        ])
      )
    ],
    [
      "fixed and recurring activities deleted",
      { fixedActivities: [], recurringActivities: [] },
      {
        [LUNCH]: "Lunch is no longer set up here",
        [SWIM]: "Swim is no longer set up here"
      }
    ],
    [
      "fixed and recurring activities off this week",
      offThisWeek({ fixedActivity: "lunch" }, { recurringActivity: "swim" }),
      {
        [LUNCH]: "Lunch is no longer set up here",
        [SWIM]: "Swim is no longer set up here"
      }
    ],
    [
      "an elective set deleted; electives noted by name have none to lose",
      { electiveSets: [] },
      { [CHUGIM]: "Deleted from setup" }
    ],
    [
      "the camp's own words",
      {
        ...offThisWeek({ activity: "a1" }),
        campWords: [{ term: "Week", singular: "Session", plural: "Sessions" }]
      },
      { [ARCHERY]: "Not running this Session" }
    ]
  ];
  for (const [what, change, reasons] of cases) {
    it(what, () => {
      const found = changed(change);
      assert.equal(found.problem, null);
      assert.deepEqual(Object.fromEntries(found.reasons), reasons);
    });
  }

  const problems: [what: string, change: Partial<CampWeek>, said: string][] = [
    ["no time blocks", { timeBlocks: [] }, "Add time blocks to Main first."],
    [
      "no group at camp",
      offThisWeek(...BUILT.groups.map(({ id }) => ({ group: id }))),
      "No groups of Main are at camp in Week 1."
    ],
    [
      "no day of the week",
      { program: { ...BUILT.program, days: ["Sunday"] } },
      "Main does not run on any day of Week 1."
    ]
  ];
  for (const [what, change, problem] of problems) {
    it(`can't be compared with: ${what}`, () => {
      assert.deepEqual(changed(change), { reasons: new Map(), problem });
    });
  }
});
