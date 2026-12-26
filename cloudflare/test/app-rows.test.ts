/**
 * What the app's door makes of one small made-up camp, row by row as Salesforce would send it, stated
 * here by hand: a mistake in the translation reaches both engines alike, so no other test sees it.
 * Every field the camp's records hold is in it somewhere, with a value of its own.
 */
import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import type { Camp } from "../app/camps.ts";
import {
  answerWith,
  ask,
  campInThisTab,
  doorOver,
  fileOf,
  tab
} from "./app-doors.ts";

const activity = {
  location: null,
  length: null,
  timesPerWeekMin: null,
  timesPerWeekMax: null,
  noWeeklyMax: false,
  groupsAtOnce: null,
  noGroupLimit: false,
  sameDivisionOnly: false,
  priority: null,
  earlyWeekCount: null,
  earlyWeekByDay: null,
  outdoor: false,
  rainPlan: null
};
const off = {
  activity: null,
  location: null,
  group: null,
  fixedActivity: null,
  recurringActivity: null
};
/** Every list is out of order here, by sort order, by name, or by both. */
const CAMP: Camp = {
  campers: [],
  season: {
    id: "s",
    name: "Summer",
    startDate: "2026-07-06",
    endDate: "2026-08-14",
    numberedDays: true,
    shrinkShortWeek: true
  },
  program: { id: "p", name: "Day Camp", days: ["Monday", "Thursday"] },
  week: {
    id: "w",
    name: "Week 1",
    startDate: "2026-07-06",
    endDate: "2026-07-09"
  },
  campWords: [{ term: "Group", singular: "Bunk", plural: "Bunks" }],
  replacedDates: [],
  otherPrograms: [],
  divisions: [
    { id: "d2", name: "Older", noDivision: false, sortOrder: 2 },
    { id: "d1", name: "Younger", noDivision: false, sortOrder: 1 },
    { id: "d3", name: "None", noDivision: true, sortOrder: null }
  ],
  groups: [
    {
      id: "g2",
      name: "Bears",
      division: "d1",
      availability: "MorningOnly",
      sortOrder: 1
    },
    {
      id: "g1",
      name: "ants",
      division: "d1",
      availability: "AllDay",
      sortOrder: 1
    },
    {
      id: "g3",
      name: "Crows",
      division: "d2",
      availability: "AfternoonOnly",
      sortOrder: 3
    }
  ],
  timeBlocks: [
    {
      id: "b2",
      name: "Late",
      startTime: "13:05",
      endTime: "14:00",
      partOfDay: "Afternoon",
      sortOrder: 1
    },
    {
      id: "b1",
      name: "Early",
      startTime: "09:00",
      endTime: "09:45",
      partOfDay: "Morning",
      sortOrder: 2
    }
  ],
  locations: [
    {
      id: "l2",
      name: "Pool",
      groupsThatFit: null,
      area: null,
      sortOrder: null
    },
    { id: "l1", name: "Field", groupsThatFit: 3, area: "Upper", sortOrder: 5 }
  ],
  activities: [
    {
      ...activity,
      id: "a2",
      name: "Kickball",
      noWeeklyMax: true,
      noGroupLimit: true,
      priority: "Low",
      sortOrder: 11
    },
    {
      id: "a1",
      name: "Swim",
      location: "l2",
      length: 2,
      timesPerWeekMin: 3,
      timesPerWeekMax: 4,
      noWeeklyMax: false,
      groupsAtOnce: 5,
      noGroupLimit: false,
      sameDivisionOnly: true,
      priority: "High",
      earlyWeekCount: 1,
      earlyWeekByDay: "Thursday",
      outdoor: true,
      rainPlan: "a2",
      sortOrder: 6
    }
  ],
  eligibilities: [
    { id: "e1", activity: "a1", division: "d1", group: null },
    { id: "e2", activity: "a1", division: null, group: "g3" }
  ],
  offTimes: [
    { id: "o1", activity: "a1", day: "Thursday", timeBlock: "b1" },
    { id: "o2", activity: "a1", day: "Monday", timeBlock: "b1" }
  ],
  staffMembers: [
    { id: "m2", name: "Sam", sortOrder: 2 },
    { id: "m1", name: "Alex", sortOrder: 1 }
  ],
  leaders: [
    { id: "x2", activity: "a1", staffMember: "m2" },
    { id: "x1", activity: "a1", staffMember: "m1" }
  ],
  fixedActivities: [{ id: "f1", name: "Lunch", location: "l1", sortOrder: 7 }],
  recurringActivities: [
    { id: "r1", name: "Clean-Up", location: "l1", sortOrder: 8 }
  ],
  electiveSets: [{ id: "c1", name: "Choices" }],
  offerings: [
    {
      id: "n1",
      electiveSet: "c1",
      activity: "a1",
      proposed: true,
      seats: 12,
      noSeatLimit: false
    },
    {
      id: "n2",
      electiveSet: "c1",
      activity: "a2",
      proposed: false,
      seats: null,
      noSeatLimit: true
    }
  ],
  weekExceptions: [
    { ...off, id: "z2", group: "g3" },
    { ...off, id: "z1", activity: "a2" },
    { ...off, id: "z3", location: "l1" },
    { ...off, id: "z4", fixedActivity: "f1" },
    { ...off, id: "z5", recurringActivity: "r1" }
  ],
  schedule: {
    option: null,
    notes: null,
    days: [
      {
        date: "2026-07-06",
        blocks: [
          { id: "b1", name: "Early", startTime: "09:00", endTime: "09:45" },
          { id: "b2", name: "Late", startTime: "13:05", endTime: "14:00" }
        ],
        groups: [
          { id: "g1", name: "ants" },
          { id: "g2", name: "Bears" },
          { id: "g3", name: "Crows" }
        ],
        items: [{ kind: "A", id: "a1", name: "Swim" }],
        rows: ["1,", ",", ","],
        locks: ["1,", ",", ","]
      }
    ]
  },
  fixedTimes: [
    {
      id: "f1",
      timeBlock: "b1",
      lastTimeBlock: "b2",
      length: 2,
      earlyDay: "Thursday",
      earlyBlocks: 1
    }
  ],
  recurringTimes: [
    {
      id: "r1",
      timeBlock: "b2",
      lastTimeBlock: null,
      length: 1,
      days: ["Thursday"]
    }
  ],
  electiveTimes: [
    { id: "c1", timeBlock: "b1", lastTimeBlock: "b2", days: ["Monday"] }
  ],
  coverages: [
    {
      id: "v2",
      recurringActivity: "r1",
      electiveSet: null,
      division: null,
      group: "g3"
    },
    {
      id: "v1",
      recurringActivity: "r1",
      electiveSet: null,
      division: "d1",
      group: null
    },
    {
      id: "v3",
      recurringActivity: null,
      electiveSet: "c1",
      division: "d2",
      group: null
    }
  ]
};

/** A Manual Build draft, as its family keeps one. */
const BY_HAND = {
  id: "by-hand",
  program: "p",
  week: "w",
  status: "Draft",
  origin: "Manual",
  name: "Manual Build",
  revision: 7,
  option: null,
  notes: null,
  days: [{ ...CAMP.schedule.days[0], locks: [",", ",", ","] }]
};

const NO_DAY = {
  Monday__c: false,
  Tuesday__c: false,
  Wednesday__c: false,
  Thursday__c: false,
  Friday__c: false,
  Saturday__c: false,
  Sunday__c: false
};
const HOUR = 3_600_000;
const MINUTE = 60_000;
const ANTS = {
  Id: "g1",
  Name: "ants",
  Division__c: "d1",
  Availability__c: "AllDay",
  SortOrder__c: 1
};
const BEARS = {
  Id: "g2",
  Name: "Bears",
  Division__c: "d1",
  Availability__c: "MorningOnly",
  SortOrder__c: 1
};
const CROWS = {
  Id: "g3",
  Name: "Crows",
  Division__c: "d2",
  Availability__c: "AfternoonOnly",
  SortOrder__c: 3
};
const TIME_BLOCKS = [
  {
    Id: "b1",
    Name: "Early",
    Program__c: "p",
    StartTime__c: 9 * HOUR,
    EndTime__c: 9 * HOUR + 45 * MINUTE,
    PartOfDay__c: "Morning",
    SortOrder__c: 2
  },
  {
    Id: "b2",
    Name: "Late",
    Program__c: "p",
    StartTime__c: 13 * HOUR + 5 * MINUTE,
    EndTime__c: 14 * HOUR,
    PartOfDay__c: "Afternoon",
    SortOrder__c: 1
  }
];
const LOCATIONS = [
  {
    Id: "l1",
    Name: "Field",
    GroupsThatFit__c: 3,
    Area__c: "Upper",
    SortOrder__c: 5
  },
  { Id: "l2", Name: "Pool" }
];
const ELIGIBILITIES = [
  { Id: "e1", Activity__c: "a1", Division__c: "d1" },
  { Id: "e2", Activity__c: "a1", Group__c: "g3" }
];
const ACTIVITIES = [
  {
    Id: "a1",
    Name: "Swim",
    Location__c: "l2",
    Length__c: 2,
    TimesPerWeekMin__c: 3,
    TimesPerWeekMax__c: 4,
    NoWeeklyMax__c: false,
    GroupsAtOnce__c: 5,
    NoGroupLimit__c: false,
    SameDivisionOnly__c: true,
    Priority__c: "High",
    EarlyWeekCount__c: 1,
    EarlyWeekByDay__c: "Thursday",
    Outdoor__c: true,
    RainPlan__c: "a2",
    SortOrder__c: 6,
    Eligibilities__r: ELIGIBILITIES,
    OffTimes__r: [
      { Id: "o2", Day__c: "Monday", TimeBlock__c: "b1" },
      { Id: "o1", Day__c: "Thursday", TimeBlock__c: "b1" }
    ],
    Leaders__r: [
      {
        Id: "x1",
        StaffMember__c: "m1",
        StaffMember__r: { Id: "m1", Name: "Alex" }
      },
      {
        Id: "x2",
        StaffMember__c: "m2",
        StaffMember__r: { Id: "m2", Name: "Sam" }
      }
    ]
  },
  {
    Id: "a2",
    Name: "Kickball",
    NoWeeklyMax__c: true,
    NoGroupLimit__c: true,
    SameDivisionOnly__c: false,
    Priority__c: "Low",
    Outdoor__c: false,
    SortOrder__c: 11
  }
];
const BLOCKS = [
  {
    id: "b1",
    name: "Early",
    startTime: "09:00",
    endTime: "09:45",
    gone: false
  },
  {
    id: "b2",
    name: "Late",
    startTime: "13:05",
    endTime: "14:00",
    gone: false
  }
];
const GROUPS = [
  { id: "g1", name: "ants", gone: false },
  { id: "g2", name: "Bears", gone: false }
];
const WEEK_EXCEPTIONS = [
  { Id: "z1", Week__c: "w", Activity__c: "a2" },
  { Id: "z2", Week__c: "w", Group__c: "g3" },
  { Id: "z3", Week__c: "w", Location__c: "l1" },
  { Id: "z4", Week__c: "w", FixedActivity__c: "f1" },
  { Id: "z5", Week__c: "w", RecurringActivity__c: "r1" }
];

describe("one camp, as today's screens are sent it", () => {
  before(() => {
    answerWith(doorOver(campInThisTab(fileOf(CAMP), tab())));
  });

  it("is its setup, whole and in Salesforce's order", async () => {
    const { labels, ...setup } = (await ask(
      "SeasonSetupController.getSeasonSetupInCamp"
    )) as { labels: { term: string; isCustom: boolean }[] };
    assert.deepEqual(setup, {
      season: {
        Id: "s",
        Name: "Summer",
        Camp__c: "camp",
        Camp__r: { Id: "camp" },
        StartDate__c: "2026-07-06",
        EndDate__c: "2026-08-14",
        NumberedDays__c: true,
        ShrinkShortWeek__c: true,
        Status__c: "Planning",
        Archived__c: false
      },
      weeks: [
        {
          Id: "w",
          Name: "Week 1",
          StartDate__c: "2026-07-06",
          EndDate__c: "2026-07-09"
        }
      ],
      weekExceptions: WEEK_EXCEPTIONS,
      programs: [
        {
          program: {
            Id: "p",
            Name: "Day Camp",
            ...NO_DAY,
            Monday__c: true,
            Thursday__c: true
          },
          timeBlocks: TIME_BLOCKS,
          divisions: [
            {
              division: {
                Id: "d1",
                Name: "Younger",
                Program__c: "p",
                NoDivision__c: false,
                SortOrder__c: 1
              },
              groups: [ANTS, BEARS]
            },
            {
              division: {
                Id: "d2",
                Name: "Older",
                Program__c: "p",
                NoDivision__c: false,
                SortOrder__c: 2
              },
              groups: [CROWS]
            },
            {
              division: {
                Id: "d3",
                Name: "None",
                Program__c: "p",
                NoDivision__c: true
              },
              groups: []
            }
          ],
          fixedActivities: [
            {
              Id: "f1",
              Name: "Lunch",
              Program__c: "p",
              TimeBlock__c: "b1",
              LastTimeBlock__c: "b2",
              Length__c: 2,
              EarlyDay__c: "Thursday",
              EarlyBlocks__c: 1,
              Location__c: "l1",
              SortOrder__c: 7
            }
          ],
          recurringActivities: [
            {
              Id: "r1",
              Name: "Clean-Up",
              Program__c: "p",
              TimeBlock__c: "b2",
              Length__c: 1,
              ...NO_DAY,
              Thursday__c: true,
              Location__c: "l1",
              SortOrder__c: 8,
              Coverages__r: [
                { Id: "v1", Division__c: "d1" },
                { Id: "v2", Group__c: "g3" }
              ]
            }
          ]
        }
      ],
      locationTypes: [],
      locations: LOCATIONS,
      staff: [
        { Id: "m1", Name: "Alex", SortOrder__c: 1 },
        { Id: "m2", Name: "Sam", SortOrder__c: 2 }
      ],
      activities: ACTIVITIES,
      schedules: [],
      lastImport: null,
      lastFromOutside: [],
      failedSends: [],
      guesses: [],
      special: { specialDays: [], specialEvents: [], briefs: [] },
      electives: {
        sets: [
          {
            Id: "c1",
            Name: "Choices",
            TimeBlock__c: "b1",
            LastTimeBlock__c: "b2",
            ...NO_DAY,
            Monday__c: true,
            Coverages__r: [{ Id: "v3", Division__c: "d2" }]
          }
        ],
        // By the activity's name: Kickball, then Swim.
        offerings: [
          {
            Id: "n2",
            ElectiveSet__c: "c1",
            Activity__c: "a2",
            NoSeatLimit__c: true,
            Proposed__c: false
          },
          {
            Id: "n1",
            ElectiveSet__c: "c1",
            Activity__c: "a1",
            Seats__c: 12,
            NoSeatLimit__c: false,
            Proposed__c: true
          }
        ],
        linkedChoices: []
      }
    });
    assert.deepEqual(labels, await ask("SeasonSetupController.getLabels"));
  });

  it("is its week, with its locks, on each of its days, and without a group that is away", async () => {
    const { revision, ...week } = (await ask(
      "GeneratedScheduleController.getInputs",
      { programId: "p", weekId: "w" }
    )) as { revision: string };
    assert.notEqual(revision, "");
    assert.deepEqual(week, {
      programId: "p",
      weekId: "w",
      scheduleId: null,
      option: null,
      days: [
        {
          dateValue: "2026-07-06",
          blocks: BLOCKS,
          groups: GROUPS,
          items: [{ kind: "A", id: "a1", name: "Swim", gone: false }],
          rows: ["1,", ","],
          locks: ["1,", ","],
          rain: []
        },
        {
          dateValue: "2026-07-09",
          blocks: BLOCKS,
          groups: GROUPS,
          items: [],
          rows: [",", ","],
          locks: [",", ","],
          rain: []
        }
      ],
      notPlaced: [],
      groups: [ANTS, BEARS],
      timeBlocks: TIME_BLOCKS,
      activities: ACTIVITIES,
      eligibilities: ELIGIBILITIES,
      locations: LOCATIONS,
      fixedActivities: [
        { Id: "f1", Name: "Lunch", Location__c: "l1", SortOrder__c: 7 }
      ],
      recurringActivities: [
        { Id: "r1", Name: "Clean-Up", Location__c: "l1", SortOrder__c: 8 }
      ],
      weekExceptions: WEEK_EXCEPTIONS,
      otherPrograms: [],
      published: null,
      specials: { days: [] },
      engine: { imported: null, notes: null }
    });
  });

  it("is Manual Build's week, with what each group and activity can do", async () => {
    const own = campInThisTab(fileOf(CAMP), tab());
    own.keep([
      {
        kind: "schedules",
        id: "by-hand",
        row: BY_HAND
      }
    ]);
    answerWith(doorOver(own));
    const { schedule, ...draft } = (await ask(
      "ManualBuildController.getDraft",
      { programId: "p", weekId: "w" }
    )) as { schedule: { days: { rows: string[]; locks: string[] }[] } };
    answerWith(doorOver(campInThisTab(fileOf(CAMP), tab())));
    const { days, ...about } = schedule;
    assert.deepEqual(about, {
      schedule: {
        id: "by-hand",
        name: "Manual Build",
        origin: "Manual",
        reason: null,
        savedAt: null,
        publishedAt: null,
        namedByPublish: false
      },
      status: "Draft",
      revisions: "7",
      specials: null
    });
    assert.deepEqual(days[0]?.rows, ["1,", ",", ","]);
    assert.deepEqual(days[0].locks, []);
    assert.deepEqual(draft, {
      activities: [
        {
          id: "a1",
          name: "Swim",
          length: 2,
          minPerWeek: 3,
          maxPerWeek: 4,
          notFor: [],
          created: false
        },
        {
          id: "a2",
          name: "Kickball",
          length: 1,
          minPerWeek: 0,
          maxPerWeek: null,
          notFor: [],
          created: false
        }
      ],
      away: [
        { groupId: "g2", blockIds: ["b2"] },
        { groupId: "g3", blockIds: ["b1"] }
      ],
      activityRecords: ACTIVITIES,
      locationRecords: LOCATIONS,
      groupRecords: [ANTS, BEARS, CROWS],
      fixedActivityRecords: [
        {
          Id: "f1",
          Name: "Lunch",
          Program__c: "p",
          TimeBlock__c: "b1",
          LastTimeBlock__c: "b2",
          Length__c: 2,
          EarlyDay__c: "Thursday",
          EarlyBlocks__c: 1,
          Location__c: "l1",
          SortOrder__c: 7
        }
      ],
      recurringActivityRecords: [
        {
          Id: "r1",
          Name: "Clean-Up",
          Program__c: "p",
          TimeBlock__c: "b2",
          Length__c: 1,
          ...NO_DAY,
          Thursday__c: true,
          Location__c: "l1",
          SortOrder__c: 8,
          Coverages__r: [
            { Id: "v1", Division__c: "d1" },
            { Id: "v2", Group__c: "g3" }
          ]
        }
      ],
      otherPrograms: [],
      closed: ["a2", "l1"],
      notPlaced: [],
      leftOut: [],
      startedBySomeoneElse: false,
      changedSince: false,
      published: null,
      specials: { days: [] },
      // Lunch and Clean-Up are both off this week.
      setUpCells: []
    });
  });

  it("says where setup puts what meets in Manual Build's week", async () => {
    const cellsWith = async (more: Partial<Camp>): Promise<unknown> => {
      const own = campInThisTab(fileOf({ ...CAMP, ...more }), tab());
      own.keep([{ kind: "schedules", id: "by-hand", row: BY_HAND }]);
      answerWith(doorOver(own));
      const { setUpCells } = (await ask("ManualBuildController.getDraft", {
        programId: "p",
        weekId: "w"
      })) as { setUpCells: unknown };
      answerWith(doorOver(campInThisTab(fileOf(CAMP), tab())));
      return setUpCells;
    };
    const on = (...kinds: ("fixedActivity" | "recurringActivity")[]) =>
      CAMP.weekExceptions.filter(
        (one) =>
          one.location === null &&
          one.group === null &&
          kinds.every((kind) => one[kind] === null)
      );
    const lunch = { id: "f1", earlyDay: null, earlyBlocks: null };
    // Lunch in the first time block, for those here in the morning; Clean-Up after it on Thursday.
    assert.deepEqual(
      await cellsWith({
        weekExceptions: on("fixedActivity", "recurringActivity"),
        fixedTimes: [
          { ...lunch, timeBlock: "b1", lastTimeBlock: null, length: 1 }
        ]
      }),
      [
        { key: "2026-07-06|g1|b1", slot: "F:f1", name: "Lunch" },
        { key: "2026-07-06|g2|b1", slot: "F:f1", name: "Lunch" },
        { key: "2026-07-09|g1|b1", slot: "F:f1", name: "Lunch" },
        { key: "2026-07-09|g1|b2", slot: "R:r1", name: "Clean-Up" },
        { key: "2026-07-09|g2|b1", slot: "F:f1", name: "Lunch" },
        { key: "2026-07-09|g3|b2", slot: "R:r1", name: "Clean-Up" }
      ]
    );
    // It carries on into the second.
    const long = (await cellsWith({
      weekExceptions: on("fixedActivity"),
      fixedTimes: [
        { ...lunch, timeBlock: "b1", lastTimeBlock: null, length: 2 }
      ]
    })) as object[];
    assert.deepEqual(long.slice(0, 2), [
      { key: "2026-07-06|g1|b1", slot: "F:f1", name: "Lunch" },
      { key: "2026-07-06|g1|b2", slot: "^F:f1", name: "Lunch" }
    ]);
  });

  it("is its own words, and Shoresh's for the rest", async () => {
    const labels = (await ask("SeasonSetupController.getLabels")) as {
      term: string;
      singular: string;
      plural: string;
      isCustom: boolean;
    }[];
    // CampLabel__c.ModelTerm__c's own list.
    assert.equal(labels.length, 42);
    const said = (term: string) => {
      const found = labels.find((one) => one.term === term);
      return [found?.singular, found?.plural, found?.isCustom];
    };
    assert.deepEqual(said("Group"), ["Bunk", "Bunks", true]);
    assert.deepEqual(said("GroupsThatFit"), [
      "Bunks that fit",
      "Bunks that fit",
      false
    ]);
    assert.deepEqual(said("Activity"), ["Activity", "Activities", false]);
  });
});
