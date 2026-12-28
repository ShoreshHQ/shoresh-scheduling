/**
 * Makes the rulebook's set-time cases (rulebook/cases/setTimes/cases.json; rulebook/README.md, "A
 * rules case"). Run by `npm run rulebook:setTimes`; __tests__/setTimes.test.js fails when the file
 * differs from what this makes.
 *
 * Every reply is written here by hand or by an Apex test, never taken from the Rust core:
 * - `clash-*`: the shared examples (staticresources/RuleExamples.json, setTimeClashes) with their
 *   own answers, which today's Apex (SetTimeClashExamplesTest) and today's screens
 *   (importEngine ruleExamples.test.js) both pass.
 * - the rest: the camp an Apex test sets up and what that test asserts, or, where `from` starts
 *   with "Read from", what the Apex says when read. `from` names which.
 */
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "../..");
const FILE = path.join(root, "rulebook/cases/setTimes/cases.json");
const EXAMPLES = path.join(
  root,
  "force-app/main/default/staticresources/RuleExamples.json"
);

const MONDAY_TO_THURSDAY = ["Monday", "Tuesday", "Wednesday", "Thursday"];
const EVERY_DAY = [...MONDAY_TO_THURSDAY, "Friday", "Saturday", "Sunday"];

// ---------- records (docs/conversion/core-shape.md, section 4) ----------

const row = (id, name, more) => ({ id, name, sortOrder: null, ...more });
const block = (id, name, startTime, endTime, partOfDay, more) =>
  row(id, name, { program: "main", startTime, endTime, partOfDay, ...more });
const group = (id, name, division, availability = "AllDay") =>
  row(id, name, { division, availability });
const setTime = (id, name, timeBlock, more) =>
  row(id, name, {
    program: "main",
    timeBlock,
    length: 1,
    location: null,
    ...more
  });
const fixed = (id, name, timeBlock, more) =>
  setTime(id, name, timeBlock, { earlyDay: null, earlyBlocks: null, ...more });
const recurring = (id, name, timeBlock, more) =>
  setTime(id, name, timeBlock, { days: ["Monday"], ...more });
const electives = (id, name, timeBlock, more) => ({
  id,
  name,
  timeBlock,
  lastTimeBlock: null,
  days: ["Monday"],
  ...more
});
const who = (owner, target) => ({
  recurringActivity: null,
  electiveSet: null,
  division: null,
  group: null,
  ...owner,
  ...target
});
const off = (week, what) => ({
  week,
  activity: null,
  location: null,
  group: null,
  fixedActivity: null,
  recurringActivity: null,
  ...what
});

/** The Apex tests' camp (SetTimeTestData.camp), two weeks of it. */
function camp(more) {
  return {
    programs: [row("main", "Main", { days: MONDAY_TO_THURSDAY })],
    weeks: [
      row("w1", "Week 1", { startDate: "2026-07-06", endDate: "2026-07-10" }),
      row("w2", "Week 2", { startDate: "2026-07-13", endDate: "2026-07-17" })
    ],
    divisions: [
      row("juniors", "Juniors", { program: "main" }),
      row("seniors", "Seniors", { program: "main" })
    ],
    groups: [
      group("ga", "Group A", "juniors"),
      group("gb", "Group B", "juniors"),
      group("gc", "Group C", "seniors")
    ],
    timeBlocks: [
      block("p1", "Period 1", "09:00", "09:45", "Morning"),
      block("p2", "Period 2", "10:00", "10:45", "Morning"),
      block("lunch", "Lunch", "12:00", "12:45", "Afternoon")
    ],
    locations: [],
    activities: [{ id: "swim", name: "Swim" }],
    fixedActivities: [],
    recurringActivities: [],
    electiveSets: [],
    coverages: [],
    weekExceptions: [],
    specialDates: [],
    ...more
  };
}

/** The camp's groups with one's part of the day changed. */
const groupsHere = (availability) =>
  camp().groups.map((g) => ({
    ...g,
    availability: availability[g.id] || "AllDay"
  }));

// ---------- replies ----------

const F = (id, name) => ({ kind: "F", id, name });
const R = (id, name) => ({ kind: "R", id, name });
const E = (id, name) => ({ kind: "E", id, name });
const OPEN = [",,", ",,", ",,"];

/** The days a week starts with: [date, items, rows] each, with the setup's blocks and groups. */
function days(setup, laid, away = []) {
  return laid.map(([date, items, rows]) => ({
    date,
    blocks: setup.timeBlocks.map(({ id, name, startTime, endTime }) => ({
      id,
      name,
      startTime,
      endTime
    })),
    groups: setup.groups
      .filter(({ id }) => !away.includes(id))
      .map(({ id, name }) => ({ id, name })),
    items,
    rows
  }));
}

const FIRST = ["2026-07-06", "2026-07-07", "2026-07-08", "2026-07-09"];
const SECOND = ["2026-07-13", "2026-07-14", "2026-07-15", "2026-07-16"];
/** The same on every date; `monday` instead on the first. */
const each = (dates, items, rows, monday = [items, rows]) =>
  dates.map((date, i) => [date, ...(i === 0 ? monday : [items, rows])]);

const startWeek = (setup, week = "w1") => ({
  call: "startWeek",
  setup,
  program: "main",
  week
});
const started = (setup, laid, more = {}, away = []) => ({
  answer: {
    days: days(setup, laid, away),
    notPlaced: [],
    replaced: [],
    ...more
  }
});
const refusal = (says) => ({
  failure: { kind: "refused", problem: { says } }
});

// ---------- a new week ----------

function weekCases() {
  const cases = [];
  const add = (id, name, protocol, from, ask, reply) =>
    cases.push({ id, name, protocol, from, ask, reply });

  const flagpole = fixed("flagpole", "Flagpole", "p1");
  const rest = recurring("rest", "Rest", "lunch");
  {
    const setup = camp({
      fixedActivities: [flagpole],
      recurringActivities: [rest],
      coverages: [who({ recurringActivity: "rest" }, { division: "seniors" })]
    });
    const f = F("flagpole", "Flagpole");
    add(
      "week-001",
      "A fixed activity every day for every group; a recurring one on its day for its division; the rest Open",
      ["CORE-3.5", "WEEK-1.1"],
      "ManualBuildTest.aBlankWeekPlacesFixedAndRecurringAndLeavesTheRestOpen",
      startWeek(setup),
      started(
        setup,
        each(
          FIRST,
          [f],
          ["1,,", "1,,", "1,,"],
          [
            [f, R("rest", "Rest")],
            ["1,,", "1,,", "1,,2"]
          ]
        )
      )
    );
  }
  {
    const setup = camp({
      fixedActivities: [flagpole],
      recurringActivities: [recurring("rest", "Rest", "p1")]
    });
    add(
      "week-002",
      "Two set times in one cell: the fixed activity keeps it and each group left out is named",
      ["CORE-6.1", "CORE-3.5"],
      "BlankDayTest.aSetTimeWhoseSlotIsTakenIsNamedNotSkippedQuietly",
      startWeek(setup),
      started(
        setup,
        each(FIRST, [F("flagpole", "Flagpole")], ["1,,", "1,,", "1,,"]),
        {
          notPlaced: ["ga", "gb", "gc"].map((id) => ({
            kind: "R",
            id: "rest",
            group: id,
            date: "2026-07-06"
          }))
        }
      )
    );
  }
  {
    const setup = camp({
      fixedActivities: [fixed("cookout", "Cookout", "p2", { length: 2 })],
      groups: groupsHere({ ga: "MorningOnly", gb: "AfternoonOnly" })
    });
    add(
      "week-003",
      "A set time across midday: a morning-only and an afternoon-only group take the part they are there for",
      ["GEN-2.6"],
      "BlankDayTest.aGroupNotAtCampForPartOfASetTimeGetsOnlyThePartItIsThereFor, anAfternoonOnlyGroupGetsThePartOfASetTimeItIsThereFor",
      startWeek(setup),
      started(
        setup,
        each(FIRST, [F("cookout", "Cookout")], [",1,", ",,1", ",1,^"])
      )
    );
  }
  {
    const setup = camp({
      fixedActivities: [
        fixed("dismissal", "Dismissal", "lunch", {
          earlyDay: "Thursday",
          earlyBlocks: 1
        })
      ]
    });
    const d = F("dismissal", "Dismissal");
    const usual = [",,1", ",,1", ",,1"];
    add(
      "week-004",
      "A fixed activity's early day: from a block earlier, still ending where it does, that day only",
      ["CORE-3.7"],
      "BlankDayTest.aFixedActivityStartsEarlierOnItsEarlyDayOnly",
      startWeek(setup),
      started(setup, [
        ...FIRST.slice(0, 3).map((date) => [date, [d], usual]),
        [FIRST[3], [d], [",1,^", ",1,^", ",1,^"]]
      ])
    );
  }
  {
    const setup = camp({
      fixedActivities: [
        fixed("campfire", "Campfire", "lunch", { length: 3 }),
        fixed("lineup", "Lineup", "p1", {
          earlyDay: "Monday",
          earlyBlocks: 2
        })
      ]
    });
    add(
      "week-005",
      "Set times past the last block and earlier than the first are cut at the ends of the day",
      ["CORE-3.7"],
      "Read from SetTimePlan.Item.span",
      startWeek(setup),
      started(
        setup,
        each(
          FIRST,
          [F("campfire", "Campfire"), F("lineup", "Lineup")],
          ["2,,1", "2,,1", "2,,1"]
        )
      )
    );
  }
  {
    const setup = camp({
      fixedActivities: [flagpole],
      recurringActivities: [recurring("rest", "Rest", "p2")],
      weekExceptions: [
        off("w2", { fixedActivity: "flagpole" }),
        off("w2", { recurringActivity: "rest" })
      ]
    });
    add(
      "week-006",
      "A fixed and a recurring activity off for a week are not laid down that week",
      ["CLOSE-4.3"],
      "ClosuresWeekTest.aFixedActivityOffForAWeekIsNotLaidDownThatWeek, aRecurringActivityOffForAWeekIsNotLaidDownThatWeek",
      startWeek(setup, "w2"),
      started(setup, each(SECOND, [], OPEN))
    );
    add(
      "week-007",
      "They are laid down in every other week",
      ["CLOSE-4.3"],
      "ClosuresWeekTest.aFixedActivityOffForAWeekIsNotLaidDownThatWeek, aRecurringActivityOffForAWeekIsNotLaidDownThatWeek",
      startWeek(setup),
      started(
        setup,
        each(
          FIRST,
          [F("flagpole", "Flagpole")],
          ["1,,", "1,,", "1,,"],
          [
            [F("flagpole", "Flagpole"), R("rest", "Rest")],
            ["1,2,", "1,2,", "1,2,"]
          ]
        )
      )
    );
  }
  {
    const setup = camp({
      fixedActivities: [flagpole],
      weekExceptions: [off("w2", { group: "ga" })]
    });
    add(
      "week-008",
      "A group away that week has no row",
      ["CLOSE-4.1"],
      "ClosuresWeekTest.aGroupAwayHasNoRowInANewWeek, ManualBuildTest.aGroupAwayThatWeekIsLeftOut",
      startWeek(setup, "w2"),
      started(
        setup,
        each(SECOND, [F("flagpole", "Flagpole")], ["1,,", "1,,"]),
        {},
        ["ga"]
      )
    );
  }
  {
    const setup = camp({
      locations: [row("pool", "Pool", { groupsThatFit: 1 })],
      fixedActivities: [fixed("dip", "Dip", "p1", { location: "pool" })],
      weekExceptions: [off("w1", { location: "pool" })]
    });
    add(
      "week-009",
      "A closed location takes no set time off the week: the week's checks say it",
      ["CLOSE-4.4"],
      "Read from BlankWeek.runningIn",
      startWeek(setup),
      started(setup, each(FIRST, [F("dip", "Dip")], ["1,,", "1,,", "1,,"]))
    );
  }
  for (const [id, daysOn, startDate, endDate, day, dates, name, test] of [
    [
      "week-010",
      ["Sunday", ...MONDAY_TO_THURSDAY],
      "2026-07-05",
      "2026-07-09",
      "Sunday",
      ["2026-07-05", ...FIRST],
      "A Sunday to Thursday program's week starts on Sunday, with Sunday's recurring activity",
      "aSundayToThursdayProgramsBlankWeekStartsOnSunday"
    ],
    [
      "week-011",
      EVERY_DAY,
      "2026-07-04",
      "2026-07-10",
      "Saturday",
      ["2026-07-04", "2026-07-05", ...FIRST, "2026-07-10"],
      "A program that runs every day has seven days, with Saturday's recurring activity",
      "aProgramThatRunsEveryDayHasSevenDaysAndItsSaturdayItems"
    ]
  ]) {
    const setup = camp({
      programs: [row("main", "Main", { days: daysOn })],
      weeks: [row("w1", "Week 1", { startDate, endDate })],
      fixedActivities: [flagpole],
      recurringActivities: [recurring("rest", "Rest", "lunch", { days: [day] })]
    });
    const f = F("flagpole", "Flagpole");
    add(
      id,
      name,
      ["WEEK-1.1"],
      `WeekendDaysTest.${test}`,
      startWeek(setup),
      started(
        setup,
        each(
          dates,
          [f],
          ["1,,", "1,,", "1,,"],
          [
            [f, R("rest", "Rest")],
            ["1,,2", "1,,2", "1,,2"]
          ]
        )
      )
    );
  }

  const chugim = E("chugim", "Chugim");
  const electiveCase = (id, name, protocol, from, more, monday, notPlaced) => {
    const setup = camp(more);
    add(
      id,
      name,
      protocol,
      from,
      startWeek(setup),
      started(setup, each(FIRST, [], OPEN, monday), notPlaced && { notPlaced })
    );
  };
  electiveCase(
    "week-012",
    "An elective set at its time, on its day, for every group",
    ["ELECT-7.1", "ELECT-7.4"],
    "ElectiveSetWhoTest.aSetWithNoWhoAndNoLastBlockGivesTheWeekItAlwaysGot, ElectivesOnGridTest.aSetWithATimeStartsAFreshWeekThereForEveryGroup",
    { electiveSets: [electives("chugim", "Chugim", "p2")] },
    [[chugim], [",1,", ",1,", ",1,"]]
  );
  electiveCase(
    "week-013",
    "A set for a division, and one for a group, each only for them, the earlier block first",
    ["ELECT-7.4"],
    "ElectiveSetWhoTest.aSetForADivisionOrAGroupStartsAFreshWeekOnlyForThem",
    {
      electiveSets: [
        electives("chugim", "Chugim", "p2"),
        electives("bechirot", "Bechirot", "p1")
      ],
      coverages: [
        who({ electiveSet: "chugim" }, { division: "juniors" }),
        who({ electiveSet: "bechirot" }, { group: "gc" })
      ]
    },
    [
      [E("bechirot", "Bechirot"), chugim],
      [",2,", ",2,", "1,,"]
    ]
  );
  electiveCase(
    "week-014",
    "A double period is one placement to its last block",
    ["ELECT-7.5"],
    "ElectiveSetWhoTest.aDoublePeriodIsOneSetCellOverEveryBlockToItsLast",
    {
      electiveSets: [
        electives("chugim", "Chugim", "p1", { lastTimeBlock: "p2" })
      ]
    },
    [[chugim], ["1,^,", "1,^,", "1,^,"]]
  );
  electiveCase(
    "week-015",
    "A group with one of the set's blocks taken keeps what it has, and is named",
    ["ELECT-7.1", "ELECT-7.5"],
    "ElectiveSetWhoTest.aTakenSlotKeepsWhatItHasAndTheSetIsNamedAsNotPlaced",
    {
      recurringActivities: [recurring("rest", "Rest", "p2")],
      electiveSets: [
        electives("chugim", "Chugim", "p1", { lastTimeBlock: "p2" })
      ],
      coverages: [who({ recurringActivity: "rest" }, { group: "ga" })]
    },
    [
      [R("rest", "Rest"), chugim],
      [",1,", "2,^,", "2,^,"]
    ],
    [{ kind: "E", id: "chugim", group: "ga", date: "2026-07-06" }]
  );
  electiveCase(
    "week-016",
    "Part-day groups take the part of a double period they are there for",
    ["ELECT-7.5", "GEN-2.6"],
    "ElectiveSetWhoTest.aPartDayGroupTakesThePartOfADoublePeriodItIsHereFor",
    {
      groups: groupsHere({ gb: "MorningOnly", gc: "AfternoonOnly" }),
      electiveSets: [
        electives("chugim", "Chugim", "p2", { lastTimeBlock: "lunch" })
      ]
    },
    [[chugim], [",1,^", ",1,", ",,1"]]
  );
  electiveCase(
    "week-017",
    "Two sets at one time: the first by name takes it, the other is named",
    ["ELECT-7.1", "CORE-6.1"],
    "Read from ElectiveSetTimes.blocksOf (ORDER BY Name, Id) and ElectiveSetPlacing",
    {
      electiveSets: [
        electives("a", "Zumba choices", "p2"),
        electives("z", "arts choices", "p2")
      ],
      coverages: [who({ electiveSet: "z" }, { group: "gb" })]
    },
    [
      [E("z", "arts choices"), E("a", "Zumba choices")],
      [",2,", ",1,", ",2,"]
    ],
    [{ kind: "E", id: "a", group: "gb", date: "2026-07-06" }]
  );
  electiveCase(
    "week-018",
    "A last block that is not later leaves the set in its own block; a set with no time is placed by hand",
    ["ELECT-7.1", "ELECT-7.5"],
    "Read from ElectiveSetPlacing.spanOf",
    {
      electiveSets: [
        electives("chugim", "Chugim", "p2", { lastTimeBlock: "p1" }),
        electives("none", "By hand", null)
      ]
    },
    [[chugim], [",1,", ",1,", ",1,"]]
  );
  {
    const setup = camp({
      recurringActivities: [recurring("rest", "Rest", "p1")],
      specialDates: [{ week: "w1", day: "Monday", specialDay: "fieldDay" }]
    });
    add(
      "week-019",
      "A special day over a recurring activity: the regular day is laid down under it and the date named",
      ["SPECIAL-1.1", "GEN-2.8"],
      "WeekSpecialsTest.aWeekIsSentTheDaysASpecialDayReplaces",
      startWeek(setup),
      started(
        setup,
        each(FIRST, [], OPEN, [[R("rest", "Rest")], ["1,,", "1,,", "1,,"]]),
        { replaced: [{ date: "2026-07-06", specialDay: "fieldDay" }] }
      )
    );
  }

  const refused = (id, name, from, setup, says, week = "w1") =>
    add(id, name, ["CORE-6.1"], from, startWeek(setup, week), refusal(says));
  refused(
    "week-020",
    "A week of another season",
    "ManualBuildTest.aWeekFromAnotherSeasonOrAProgramWithoutTimeBlocksIsRefused",
    camp(),
    "weekNotInSeason",
    "w9"
  );
  refused(
    "week-021",
    "A program with no time blocks",
    "ManualBuildTest.aWeekFromAnotherSeasonOrAProgramWithoutTimeBlocksIsRefused",
    camp({ timeBlocks: [] }),
    "noTimeBlocks"
  );
  refused(
    "week-022",
    "A season with no activities",
    "ManualBuildTest.aSeasonWithNoActivitiesIsRefused",
    camp({ activities: [] }),
    "noActivities"
  );
  refused(
    "week-023",
    "Every group away that week",
    "Read from BlankWeek.checkedGroups",
    camp({
      weekExceptions: ["ga", "gb", "gc"].map((id) => off("w1", { group: id }))
    }),
    "noGroupsAtCamp"
  );
  refused(
    "week-024",
    "A program that runs on no day of the week",
    "Read from BlankWeek.runDays",
    camp({ programs: [row("main", "Main", { days: ["Saturday"] })] }),
    "noDaysInWeek"
  );
  refused(
    "week-025",
    "A new camp with neither activities nor time blocks hears about activities first",
    "Read from ManualDrafts.startWith (checkActivities, then the week)",
    camp({ activities: [], timeBlocks: [] }),
    "noActivities"
  );
  {
    // ProgramReads.groupsOf: ORDER BY division order, division name, group order, group name, id.
    // SOQL compares names without regard to capitals, and the id is not a key until the group's
    // own name, so two divisions that tie on order and name do not keep their groups together.
    const division = (id, name) => row(id, name, { program: "main" });
    const same = (setup, order) => {
      const laid = started(setup, each(FIRST, [], [",,", ",,"]));
      const byId = new Map(setup.groups.map((g) => [g.id, g]));
      for (const day of laid.answer.days) {
        day.groups = order.map((id) => ({ id, name: byId.get(id).name }));
      }
      return laid;
    };
    const tied = camp({
      divisions: [division("d1", "Div A"), division("d2", "div a")],
      groups: [
        row("g1", "One", {
          division: "d1",
          availability: "AllDay",
          sortOrder: 2
        }),
        row("g2", "Two", {
          division: "d2",
          availability: "AllDay",
          sortOrder: 1
        })
      ]
    });
    add(
      "week-026",
      "Two divisions whose names differ only by capitals and have no order tie: their groups mix by the groups' own order",
      ["GEN-1.1"],
      "Read from ProgramReads.groupsOf",
      startWeek(tied),
      same(tied, ["g2", "g1"])
    );
    const capitals = camp({
      groups: [
        group("g2", "Bunk A", "juniors"),
        group("g1", "bunk a", "juniors")
      ]
    });
    add(
      "week-027",
      "Two groups whose names differ only by capitals tie: the id decides, whichever way they are given",
      ["GEN-1.1"],
      "Read from ProgramReads.groupsOf",
      startWeek(capitals),
      same(capitals, ["g1", "g2"])
    );
  }
  return cases;
}

// ---------- a new special day ----------

function specialDayCases() {
  const cases = [];
  const named = (kind, id) => ({ kind, id });
  const add = (id, name, from, setup, plan, protocol = "SPECIAL-2.1") =>
    cases.push({
      id,
      name,
      protocol: [protocol],
      from,
      ask: { call: "startSpecialDay", setup },
      reply: {
        answer: plan && {
          program: "main",
          day: {
            blocks: setup.timeBlocks
              .filter(({ program }) => program === "main")
              .map(({ name: blockName, startTime, endTime }, i) => ({
                id: `b${i + 1}`,
                name: blockName,
                startTime,
                endTime
              })),
            groups: setup.groups.map((g) => ({ id: g.id, name: g.name })),
            items: plan.items,
            rows: plan.rows
          },
          broughtIn: [],
          notEveryDay: [],
          notEveryWeek: [],
          otherTimes: [],
          slotTaken: [],
          ...plan.said
        }
      }
    });
  const teens = row("teens", "Teens", { days: MONDAY_TO_THURSDAY });
  add(
    "special-001",
    "What happens every day of every week comes in; the rest is named with why",
    "SpecialDaySeedTest.aNewSpecialDayStartsFromTheRegularDay",
    camp({
      programs: [...camp().programs, teens],
      timeBlocks: [
        ...camp().timeBlocks,
        block("late", "Late", "14:00", "14:45", "Afternoon", {
          program: "teens"
        })
      ],
      fixedActivities: [
        fixed("campfire", "Campfire", "late", { program: "teens" }),
        fixed("lunchBreak", "Lunch break", "lunch"),
        fixed("flag", "Flag", "p1")
      ],
      recurringActivities: [
        recurring("rest", "Rest", "p2", { days: MONDAY_TO_THURSDAY }),
        recurring("dip", "Swim", "p2")
      ],
      coverages: [
        who({ recurringActivity: "rest" }, { division: "seniors" }),
        who({ recurringActivity: "dip" }, { division: "juniors" })
      ],
      weekExceptions: [off("w2", { fixedActivity: "flag" })]
    }),
    {
      items: [F("lunchBreak", "Lunch break"), R("rest", "Rest")],
      rows: [",,1", ",,1", ",2,1"],
      said: {
        broughtIn: [named("F", "lunchBreak"), named("R", "rest")],
        notEveryDay: [named("R", "dip")],
        notEveryWeek: [named("F", "flag")],
        otherTimes: [named("F", "campfire")]
      }
    }
  );
  add(
    "special-002",
    "No program has time blocks: it starts empty",
    "SpecialDaySeedTest.withNoTimeBlocksItStartsEmpty",
    camp({ timeBlocks: [] }),
    null
  );
  add(
    "special-003",
    "A morning-only group's afternoon stays Open; what no group is there for is not brought in",
    "SpecialDaySeedTest.aMorningOnlyGroupKeepsItsAfternoonOpen",
    camp({
      groups: groupsHere({
        ga: "MorningOnly",
        gb: "MorningOnly",
        gc: "MorningOnly"
      }),
      fixedActivities: [
        fixed("opening", "Opening", "p1"),
        fixed("lunchBreak", "Lunch break", "lunch")
      ]
    }),
    {
      items: [F("opening", "Opening")],
      rows: ["1,,", "1,,", "1,,"],
      said: { broughtIn: [named("F", "opening")] }
    }
  );
  add(
    "special-004",
    "Another program's activity comes in where its blocks have the same names and times; a taken slot is named; an early day is not every day",
    "Read from SpecialDayStart.placesOf, placeInGroups",
    camp({
      programs: [...camp().programs, teens],
      divisions: [
        ...camp().divisions,
        row("leaders", "Leaders", { program: "teens" })
      ],
      groups: [...camp().groups, group("gt", "Teens 1", "leaders")],
      timeBlocks: [
        ...camp().timeBlocks,
        block("t0", "Early", "08:00", "08:45", "Morning", { program: "teens" }),
        block("t2", "Period 2", "10:00", "10:45", "Morning", {
          program: "teens"
        }),
        block("t3", "Lunch", "12:00", "12:45", "Afternoon", {
          program: "teens"
        })
      ],
      fixedActivities: [
        fixed("meeting", "Meeting", "t2", { program: "teens", length: 2 }),
        fixed("lineup", "Lineup", "p2", {
          earlyDay: "Monday",
          earlyBlocks: 1
        })
      ],
      recurringActivities: [
        recurring("rest", "Rest", "p1", {
          length: 2,
          days: MONDAY_TO_THURSDAY
        })
      ],
      coverages: [who({ recurringActivity: "rest" }, { group: "gb" })]
    }),
    {
      items: [F("lineup", "Lineup"), F("meeting", "Meeting")],
      rows: [",1,", ",1,", ",1,", ",2,^"],
      said: {
        broughtIn: [named("F", "lineup"), named("F", "meeting")],
        slotTaken: [{ kind: "R", id: "rest", group: "gb" }]
      }
    }
  );
  add(
    "special-005",
    "Two divisions whose names differ only by capitals and have no order: a special day keeps each one's groups together, but the set times still visit the groups in the week's order",
    "Read from SpecialDaySeed.groupsOf, SetTimePlanReader (its groups), SpecialDayStart.placeInGroups",
    camp({
      divisions: [
        row("d1", "Div A", { program: "main" }),
        row("d2", "div a", { program: "main" })
      ],
      groups: [
        { ...group("g1", "One", "d1"), sortOrder: 2 },
        { ...group("g2", "Two", "d2"), sortOrder: 1 }
      ],
      fixedActivities: [fixed("flag", "Flag", "p1")],
      recurringActivities: [
        recurring("rest", "Rest", "p2", { days: MONDAY_TO_THURSDAY }),
        recurring("swim", "Swim", "p1", { days: MONDAY_TO_THURSDAY })
      ],
      coverages: [who({ recurringActivity: "rest" }, { group: "g2" })]
    }),
    {
      items: [F("flag", "Flag"), R("rest", "Rest")],
      rows: ["1,,", "1,2,"],
      said: {
        broughtIn: [named("F", "flag"), named("R", "rest")],
        slotTaken: ["g2", "g1"].map((id) => ({
          kind: "R",
          id: "swim",
          group: id
        }))
      }
    }
  );
  add(
    "special-006",
    "An activity in another program's time block, or in none, is named as left out, never skipped without a word",
    "Read from SpecialDayStart.bringIn (SpecialDaySeedTest.anActivityInAnotherProgramsOrNoTimeBlockIsNamedAsLeftOut)",
    camp({
      programs: [...camp().programs, teens],
      timeBlocks: [
        ...camp().timeBlocks,
        block("late", "Late", "14:00", "14:45", "Afternoon", {
          program: "teens"
        })
      ],
      fixedActivities: [
        fixed("lunchBreak", "Lunch break", "lunch"),
        fixed("lineup", "Lineup", "late"),
        fixed("flag", "Flag", null)
      ],
      // No time block and Mondays only: said once, never also as not every day.
      recurringActivities: [recurring("team", "Team", null)]
    }),
    {
      items: [F("lunchBreak", "Lunch break")],
      rows: [",,1", ",,1", ",,1"],
      said: {
        broughtIn: [named("F", "lunchBreak")],
        otherTimes: [
          named("F", "flag"),
          named("F", "lineup"),
          named("R", "team")
        ]
      }
    },
    "SPECIAL-2.10"
  );
  return cases;
}

// ---------- the shared clash examples ----------

const SAYS = {
  PAST_END: "pastEnd",
  CLOSED_DAY: "closedDay",
  SAME_GROUP: "sameGroup",
  OVER_LOCATION: "overLocation"
};

/** An example as a setup; names are ids, and an item's place in the example its sort order. */
function exampleSetup(example) {
  const programs = Object.entries({
    Main: example.program,
    ...example.programs
  });
  const weeksOff = [];
  const isPlace = (name) => name in example.locations;
  for (const [name, weeks] of Object.entries(example.off)) {
    for (const week of weeks) {
      weeksOff.push(
        off(week, isPlace(name) ? { location: name } : { group: name })
      );
    }
  }
  const items = { fixed: [], recurring: [] };
  const coverages = [];
  example.items.forEach((item, i) => {
    const of = item.kind === "fixed" ? "fixedActivity" : "recurringActivity";
    for (const week of item.weeksOff || []) {
      weeksOff.push(off(week, { [of]: item.name }));
    }
    for (const name of item.groups || []) {
      coverages.push(who({ recurringActivity: item.name }, { group: name }));
    }
    const make = item.kind === "fixed" ? fixed : recurring;
    items[item.kind].push(
      make(item.name, item.name, item.block, {
        program: item.program || "Main",
        length: item.length,
        location: item.location || null,
        sortOrder: i,
        ...(item.kind === "fixed"
          ? { earlyDay: item.earlyDay || null, earlyBlocks: item.early || null }
          : { days: item.days })
      })
    );
  });
  // The save reads fixed activities first; an example in another order would not be the same ask.
  const kinds = example.items.map(({ kind }) => kind).join();
  if (/recurring,fixed/.test(kinds)) {
    throw new Error(`Fixed activities go first: ${example.about}`);
  }
  return {
    programs: programs.map(([name, { days: on }]) =>
      row(name, name, { days: on })
    ),
    weeks: example.weeks.map((name, i) =>
      row(name, name, {
        startDate: FIRST[0].replace("06", String(6 + 7 * i).padStart(2, "0")),
        endDate: FIRST[0].replace("06", String(12 + 7 * i).padStart(2, "0"))
      })
    ),
    divisions: programs.map(([name]) => row(name, name, { program: name })),
    groups: programs.flatMap(([name, { groups }]) =>
      groups.map(([id, availability], i) => ({
        ...group(id, id, name, availability),
        sortOrder: i
      }))
    ),
    timeBlocks: programs.flatMap(([name, { blocks }]) =>
      blocks.map(([id, start, end, part]) =>
        block(id, id, start, end, part, { program: name })
      )
    ),
    locations: Object.entries(example.locations).map(([name, fits]) =>
      row(name, name, { groupsThatFit: fits })
    ),
    activities: [],
    fixedActivities: items.fixed,
    recurringActivities: items.recurring,
    electiveSets: [],
    coverages,
    weekExceptions: weeksOff,
    specialDates: []
  };
}

/** An example's answer as the core gives it. */
function exampleReply(example) {
  const { first } = example;
  if (!first) {
    return { answer: null };
  }
  const named = (name) => ({
    kind:
      example.items.find((i) => i.name === name).kind === "fixed" ? "F" : "R",
    id: name
  });
  const { kind, item, other, ...rest } = first;
  return {
    answer: {
      ...rest,
      says: SAYS[kind],
      item: named(item),
      ...(other ? { other: named(other) } : {}),
      // The examples don't list who else is there; both that clash over a place are its only two.
      ...(kind === "OVER_LOCATION"
        ? {
            items: example.items
              .filter((i) => i.location === first.location)
              .map((i) => named(i.name))
          }
        : {})
    }
  };
}

function clashCases() {
  const { setTimeClashes } = JSON.parse(fs.readFileSync(EXAMPLES, "utf8"));
  return setTimeClashes.map((example, i) => ({
    id: `clash-${String(i + 1).padStart(3, "0")}`,
    name: example.about,
    protocol: ["INGEST-3.16"],
    from: `RuleExamples.json setTimeClashes ${i + 1}: SetTimeClashExamplesTest, importEngine ruleExamples.test.js`,
    ask: { call: "setTimeClash", setup: exampleSetup(example) },
    reply: exampleReply(example)
  }));
}

/** The case file's text, a case a line. */
function made() {
  const cases = [...weekCases(), ...specialDayCases(), ...clashCases()];
  const lines = cases.map((c) => JSON.stringify(c)).join(",\n");
  return `{"area":"setTimes",\n"cases":[\n${lines}\n]}\n`;
}

module.exports = { FILE, made };

if (require.main === module) {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, made());
}
