/**
 * What the new screen says is what today's screens say: each rulebook week camp records can hold,
 * and the benchmark's camps, built by the core and shown by both (screens/week, and today's own code
 * through todays.ts), as they are, dressed up, and with setup and locks changed since. Today's side
 * is its own check of the week and its own drawn grid, whole, so a cell, a count, a check or a line
 * of progress that differs in any way fails here. The one thing today's screens are told by a server,
 * what setup changed (setup-changed.test.ts), is given to both.
 */
import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import {
  campDays,
  campForCore,
  generateRequest,
  groupsHere,
  whyOfBuilt,
  whyOfKept,
  type BuiltWeek
} from "../../screens/records/generate.ts";
import type { CampWeek, Day, Notes } from "../../screens/records/records.ts";
import {
  campWordsIn,
  campWordsRequest,
  type CampWords,
  type CampWordsAnswer
} from "../../screens/week/camp-words.ts";
import {
  checksOf,
  type CheckLine,
  type Checks,
  type WhyAnswer
} from "../../screens/week/checks.ts";
import { cellKey, placedIn, type AtCamp } from "../../screens/week/cells.ts";
import { dayNamesOf } from "../../screens/week/days.ts";
import { shownDays, type ShownCell } from "../../screens/week/grid.ts";
import {
  namedApart,
  namedNow,
  twinName,
  twinsIn
} from "../../screens/week/names.ts";
import { progressLines, type Now } from "../../screens/week/progress.ts";
import {
  setupChanged,
  type SetupChanged
} from "../../screens/week/setup-changed.ts";
import { trialCamps } from "../build/trial-camps.ts";
import { withSalesforceIds } from "./sf-ids.ts";
import { benchCamp, campOf } from "../local/made-up.ts";
import { answerTo } from "./engine.ts";
import { weekCases, weekFiles, workCounts } from "./rulebook.ts";
import {
  todays,
  type CounterWeek,
  type Todays,
  type TodaysCell,
  type TodaysDay
} from "./todays.ts";

const work = workCounts();
const camps: [name: string, camp: CampWeek][] = [
  ...weekFiles()
    .flatMap((file) => weekCases(file, work))
    .flatMap(({ id, ask }): [string, CampWeek][] => {
      const { camp } = JSON.parse(ask) as { camp: Record<string, unknown> };
      const made = campOf(camp);
      return "why" in made ? [] : [[id, made.camp]];
    }),
  ...(["small", "medium", "large"] as const).map((size): [string, CampWeek] => [
    size,
    benchCamp(size)
  ]),
  // The open trial's made-up camps, whichever are there: every kind of setup, electives included.
  ...trialCamps().map(({ key, camp }): [string, CampWeek] => [
    `trial ${key}`,
    withSalesforceIds(camp)
  ])
];

/** The first group's first two cells: a trip noted by name only, and a set time setup lost. */
function withOdd(day: Day): Day {
  const [first = "", ...rows] = day.rows;
  const cells = first.split(",");
  if (cells.length < 3 || cells.slice(0, 3).some((cell) => cell !== "")) {
    return day;
  }
  const at = day.items.length;
  const odd = [String(at + 1), String(at + 2), ...cells.slice(2)];
  return {
    ...day,
    items: [
      ...day.items,
      { kind: "T", id: null, name: "Zoo" },
      { kind: "F", id: "deleted", name: "Assembly" }
    ],
    rows: [odd.join(","), ...rows],
    locks: day.rows.map((row, g) =>
      row
        .split(",")
        .map((_, b) =>
          g === 0 && b < 2 ? "1" : (day.locks[g]?.split(",")[b] ?? "")
        )
        .join(",")
    )
  };
}

/** Each camp also with its own words, two groups of one name, numbered days, and odd cells. */
function dressed(camp: CampWeek): CampWeek {
  const twin = (id: string): boolean =>
    camp.groups.slice(0, 2).some((group) => group.id === id);
  return {
    ...camp,
    season: { ...camp.season, numberedDays: true },
    campWords: [
      { term: "Group", singular: "Bunk", plural: "Bunks" },
      { term: "Week", singular: "Session", plural: "Sessions" },
      { term: "FixedActivity", singular: "Daily thing", plural: "Daily things" }
    ],
    groups: camp.groups.map((group) =>
      twin(group.id) ? { ...group, name: "Cubs" } : group
    ),
    schedule: {
      ...camp.schedule,
      days: camp.schedule.days.map(withOdd).map((day) => ({
        ...day,
        groups: day.groups.map((group) =>
          twin(group.id) ? { ...group, name: "Cubs" } : group
        )
      }))
    }
  };
}

const atCamp: AtCamp = (availability, partOfDay) =>
  answerTo(
    JSON.stringify({ call: "atCamp", availability, partOfDay })
  ) as boolean;

/** Setup and the locks as they may be by the time a built week is opened again. */
function changedSince(week: CampWeek): CampWeek {
  const [away, deleted, mornings, renamed] = week.groups;
  const [gone, closed, sometimes, called] = week.activities;
  const [place] = week.locations;
  const [first, second] = week.timeBlocks;
  const off = {
    activity: null,
    location: null,
    group: null,
    fixedActivity: null,
    recurringActivity: null
  };
  return {
    ...week,
    groups: week.groups
      .filter((group) => group !== deleted)
      .map((group) =>
        group === mornings
          ? { ...group, availability: "MorningOnly" }
          : group === renamed
            ? { ...group, name: "Renamed" }
            : group
      ),
    activities: week.activities
      .filter((one) => one !== gone)
      .map((one) => (one === called ? { ...one, name: "Its new name" } : one)),
    timeBlocks: week.timeBlocks
      .filter((block) => block !== first)
      .map((block) => ({ ...block, name: `New ${block.name}` })),
    // The first is gone, but for camps where that would leave none to see.
    electiveSets: week.electiveSets.slice(week.groups.length % 2),
    offTimes:
      sometimes === undefined || second === undefined
        ? week.offTimes
        : [
            ...week.offTimes,
            {
              id: "monday off",
              activity: sometimes.id,
              day: "Monday",
              timeBlock: second.id
            }
          ],
    weekExceptions: [
      ...week.weekExceptions,
      ...(away === undefined ? [] : [{ ...off, id: "1", group: away.id }]),
      ...(closed === undefined
        ? []
        : [{ ...off, id: "2", activity: closed.id }]),
      ...(place === undefined ? [] : [{ ...off, id: "3", location: place.id }])
    ],
    schedule: {
      ...week.schedule,
      days: week.schedule.days.map((day) => ({
        ...day,
        // Every other group's every other cell: what is placed, Open, and where a group is away.
        locks: day.groups.map((_, g) =>
          day.blocks
            .map((_block, b) => (g % 2 === 0 && b % 2 === 1 ? "1" : ""))
            .join(",")
        )
      }))
    }
  };
}

/** A week as it is opened, and everything the screen is made from. */
interface Built {
  /** By setup's names now. */
  readonly week: CampWeek;
  /** Null when setup stops the core. */
  readonly why: WhyAnswer | null;
  readonly words: CampWords;
  readonly setup: SetupChanged;
}

function opened(kept: CampWeek): Built {
  const week = namedNow(kept);
  const words = campWordsIn(
    answerTo(campWordsRequest(week)) as CampWordsAnswer
  );
  return {
    week,
    why: answerTo(whyOfKept(namedApart(week))) as WhyAnswer | null,
    words,
    setup: setupChanged(week, words, atCamp)
  };
}

const checksIn = ({ week, why, words, setup }: Built): Checks =>
  checksOf(week, why, setup.reasons, words, dayNamesOf(week), atCamp);

/** The week as the core builds it and it is kept; null when it can't be built. */
function build(camp: CampWeek): CampWeek | null {
  const built = answerTo(generateRequest(camp, 1)) as BuiltWeek & {
    readonly ok: boolean;
  };
  if (!built.ok) {
    return null;
  }
  const days = camp.schedule.days.map((day, d) => ({
    ...day,
    items: (built.days[d]?.items ?? []).map(({ kind, id, name }) => ({
      kind,
      id: id ?? null,
      name
    })),
    rows: [...(built.days[d]?.rows ?? [])]
  }));
  const why = answerTo(
    whyOfBuilt(namedApart(namedNow(camp)), 1, built)
  ) as WhyAnswer & { readonly notes: Notes | null };
  const week = {
    ...camp,
    schedule: { option: 1, notes: why.notes, days }
  };
  const again = opened(week);
  // Said the same the moment it is built and once it is opened again.
  assert.deepEqual(checksIn(again), checksIn({ ...again, why }));
  return week;
}

/** The week as Salesforce sends one to today's screens: what setup no longer has is marked. */
function daysForToday(week: CampWeek): TodaysDay[] {
  const has = (records: readonly { readonly id: string }[], id: string) =>
    records.some((one) => one.id === id);
  const setUp: Partial<Record<string, readonly { readonly id: string }[]>> = {
    A: week.activities,
    F: week.fixedActivities,
    R: week.recurringActivities,
    E: week.electiveSets
  };
  return week.schedule.days.map((day) => ({
    dateValue: day.date,
    blocks: day.blocks.map((block) => ({
      ...block,
      gone: !has(week.timeBlocks, block.id)
    })),
    groups: day.groups.map((group) => ({
      ...group,
      gone: !has(week.groups, group.id)
    })),
    items: day.items.map((item) => ({
      ...item,
      gone:
        item.id !== null &&
        !has(setUp[item.kind] ?? [item as { id: string }], item.id)
    })),
    rows: day.rows
  }));
}

/** What kind of cell today's grid has drawn. */
function kindOf(cell: TodaysCell): ShownCell["kind"] {
  const looks = cell.className.split(" ");
  const kinds: [boolean | undefined, ShownCell["kind"]][] = [
    [cell.away, "away"],
    [looks.includes("cell_locked-empty"), "lockedEmpty"],
    [looks.includes("cell_open"), "open"],
    [cell.event, "event"],
    [cell.elective, "elective"],
    [looks.includes("cell_not-set-up"), "notSetUp"],
    [looks.includes("cell_set-time"), "setTime"],
    [looks.includes("cell_activity"), "activity"]
  ];
  const [, kind] = kinds.find(([is]) => is === true) ?? [];
  assert.ok(kind, cell.className);
  return kind;
}

const lineWords = ({ words, number, end }: CheckLine): string =>
  [words, number, end].filter((part) => part !== undefined).join(" ");

/** The counter's list as counterWords gives it, so the two can be compared whole. */
function asCounterWords(checks: Checks): object {
  const section = (kind: string): Checks["sections"][number] | undefined =>
    checks.sections.find((one) => one.kind === kind);
  const lines = (kind: string, join = ""): string[] | undefined =>
    section(kind)?.lines.map(({ words, end }) =>
      end === undefined ? words : `${words}${join}${end}`
    );
  assert.ok(checks.filled);
  const { placed, stillNeeded, total } = checks.filled;
  return {
    placed: `${String(placed)} of ${String(total)} placed`,
    needs_a_look: checks.sections.length > 0,
    still_needed: stillNeeded,
    counts: checks.counts.map(lineWords),
    open: lines("open"),
    short: section("short")?.count,
    under: lines("short", ": "),
    long: section("over")?.count,
    over: lines("over", ": "),
    look: lines("look"),
    notes: lines("notes")
  };
}

let today: Todays;
before(async () => {
  today = await todays();
});

/** Says days, and names things, as today's screens do for this camp. */
function dressToday(week: CampWeek): ReturnType<Todays["buildTerms"]> {
  const { first } = campDays(week.program.days, week.season.startDate);
  today.setDayNaming({ numbered: week.season.numberedDays, firstDay: first });
  return today.buildTerms(
    week.campWords.map((word) => ({ ...word, isCustom: true }))
  );
}

/** The week as today's Generated Schedule opens it: what its server and setup would say. */
function openedToday(week: CampWeek): CounterWeek & {
  readonly terms: ReturnType<Todays["buildTerms"]>;
  readonly setup: object;
  readonly locks: ReadonlySet<string>;
  readonly days: readonly TodaysDay[];
} {
  const terms = dressToday(week);
  const { season, program } = week;
  const { programs, electiveOfferings, ...input } = today.engineInput({
    ...campForCore(week, 1),
    programs: [
      {
        divisions: week.divisions.map((division) => ({
          division,
          groups: week.groups
            .filter((group) => group.division === division.id)
            .map(({ id }) => ({ id }))
        }))
      }
    ]
  }) as { programs: object[]; electiveOfferings: object[]; locks: object[] };
  const setup = {
    season: {
      StartDate__c: season.startDate,
      ShrinkShortWeek__c: season.shrinkShortWeek
    },
    programs: programs.map((entry) => ({
      ...entry,
      program: Object.fromEntries(
        program.days.map((day) => [`${day}__c`, true])
      )
    })),
    electives: {
      sets: week.electiveSets.map(({ id, name }) => ({ Id: id, Name: name })),
      offerings: electiveOfferings
    }
  };
  const loaded = {
    scheduleId: "the week",
    engineNotes: week.schedule.notes,
    input: { ...input, days: daysForToday(week) }
  };
  const divisionOf = new Map(
    week.groups.flatMap(({ id, division }) => {
      const its = week.divisions.find((one) => one.id === division);
      return its === undefined || its.noDivision ? [] : [[id, its.name]];
    })
  );
  const apart = today.withDivisionsOf(
    { days: loaded.input.days },
    divisionOf
  ).days;
  // The editor checks the days by the names it shows (weekEditor.js checkDays).
  const { checked } = today.counterWeek(
    { ...loaded, input: { ...loaded.input, days: apart } },
    { terms, setup }
  );
  return {
    ...today.counterWeek(loaded, { terms, setup }),
    checked,
    terms,
    setup,
    locks: new Set(
      week.schedule.days.flatMap((day) =>
        day.locks.flatMap((row, g) =>
          row
            .split(",")
            .flatMap((lock, b) => (lock === "1" ? [cellKey(day, g, b)] : []))
        )
      )
    ),
    days: apart
  };
}

function compareGrids({ week, words }: Built): void {
  const theirs = openedToday(week);
  const shown = shownDays(week, words, dayNamesOf(week), atCamp);
  assert.equal(shown.length, theirs.days.length);
  shown.forEach((day, d) => {
    const { columns, bodyRows } = today.drawnDay(theirs, d);
    const { label, short, sub } = today.dayLabel(day.date);
    assert.deepEqual(day.name, { long: label, short, date: sub });
    assert.deepEqual(
      day.columns,
      columns.map(({ label: name, note, name: own, division }) => ({
        label: name,
        twin:
          own === undefined || division === undefined
            ? null
            : { name: own, division },
        removed: note !== null
      }))
    );
    assert.deepEqual(
      day.rows,
      bodyRows.map(({ time, said, gone, slim }) => ({
        time,
        said,
        removed: gone,
        slim
      }))
    );
    assert.deepEqual(
      day.cells,
      bodyRows.flatMap(({ cells }) =>
        cells
          .toSorted((a, b) => a.column - b.column)
          .map((cell): ShownCell => {
            const kind = kindOf(cell);
            return {
              row: cell.row,
              rows: cell.length,
              column: cell.column,
              columns: cell.colSpan ?? 1,
              kind,
              // Today's says nothing in the cell, and this to a screen reader.
              text: kind === "lockedEmpty" ? "Locked empty" : cell.text,
              title: cell.title,
              note: cell.note,
              locked: cell.locked === true,
              removed: cell.gone === true,
              activity: cell.activityKey?.slice("A:".length) ?? null
            };
          })
      )
    );
  });
}

function compareChecks(built: Built): void {
  const { week, words, setup } = built;
  const { checked, days, ...opening } = openedToday(week);
  const here = groupsHere(week);
  const notHere = week.schedule.days
    .flatMap((day) => day.groups.map(({ id }) => id))
    .filter((id) => !here.has(id));
  // One difference is meant (docs/conversion/register.md): today's counter has a group that isn't
  // here short of every activity that is for everyone, where the engine's own check has it set up
  // for nothing. Here nobody is asked to fill it.
  const draft = {
    ...opening.draft,
    activities: opening.draft.activities.map((one) => ({
      ...one,
      notFor: [...one.notFor, ...notHere]
    }))
  };
  // Today's server names every cell of a placement (SetupMatchDay.dotsOf), not only its first.
  const setupDots = new Map(
    week.schedule.days.flatMap((day) =>
      day.groups.flatMap((_, g) =>
        placedIn(day, g).flatMap(({ row, rows }) => {
          const why = setup.reasons.get(cellKey(day, g, row));
          return why === undefined
            ? []
            : Array.from({ length: rows }, (_cell, i): [string, string] => [
                cellKey(day, g, row + i),
                why
              ]);
        })
      )
    )
  );
  const theirs = today.counterWords(
    today.weekMeasure({ checked, draft, weekDays: days, setupDots }),
    [],
    { one: words.oneIn("Group"), many: words.manyIn("Group") },
    words.oneIn("Activity")
  );
  const lines = (
    from: readonly { readonly line: string }[] | undefined
  ): string[] | undefined => from?.map(({ line }) => line);
  assert.deepEqual(asCounterWords(checksIn(built)), {
    placed: theirs.placed,
    needs_a_look: theirs.needs_a_look,
    still_needed: theirs.still_needed,
    counts: [
      ...theirs.priorities,
      ...(theirs.spread === undefined ? [] : [theirs.spread])
    ],
    open: lines(theirs.open),
    short: theirs.under?.count,
    under: lines(theirs.under?.lines),
    long: theirs.over?.count,
    over: lines(theirs.over?.lines),
    look: lines(theirs.to_look_at),
    notes: lines(theirs.notes)
  });
}

const asItIs = (camp: CampWeek): CampWeek => camp;

/** Every camp's week, built once for each way of dressing the camps. */
const allBuilt = new Map<typeof asItIs, [name: string, week: CampWeek][]>();
function weeksOf(dress: typeof asItIs): [name: string, week: CampWeek][] {
  let all = allBuilt.get(dress);
  if (all === undefined) {
    all = camps.flatMap(([name, camp]) => {
      const week = build(dress(camp));
      return week === null ? [] : [[name, week]];
    });
    allBuilt.set(dress, all);
  }
  return all;
}
for (const [how, dress, since, more] of [
  ["as they are", asItIs, asItIs, []],
  [
    "with camp words, two groups of one name, numbered days and odd cells",
    dressed,
    asItIs,
    ["notSetUp", "removed"]
  ],
  [
    "with setup and its locks changed since it was built",
    asItIs,
    changedSince,
    ["removed"]
  ],
  ["with all of that", dressed, changedSince, ["notSetUp", "removed"]]
] as const) {
  describe(`every week camp records can hold, ${how}`, () => {
    const built: [string, Built][] = [];
    before(() => {
      for (const [name, week] of weeksOf(dress)) {
        built.push([name, opened(since(week))]);
      }
      assert.ok(built.length > 300, String(built.length));
    });
    it("the grid says what today's says", () => {
      for (const [name, one] of built) {
        assert.doesNotThrow(() => {
          compareGrids(one);
        }, name);
      }
    });
    it("the checks say what today's say", () => {
      let compared = 0;
      for (const [name, one] of built) {
        // Today's says null too of a week that setup stops; this says so (open-week.test.ts).
        if (one.why !== null) {
          compared += 1;
          assert.doesNotThrow(() => {
            compareChecks(one);
          }, name);
        }
      }
      assert.ok(compared > 200, String(compared));
    });
    it("covers each thing a grid and its checks can say", () => {
      const kinds = new Set<string>();
      for (const [, one] of built) {
        const { week, words } = one;
        shownDays(week, words, dayNamesOf(week), atCamp).forEach(
          ({ cells }) => {
            cells.forEach(({ kind, removed }) =>
              kinds.add(removed ? "removed" : kind)
            );
          }
        );
        checksIn(one).sections.forEach(({ kind }) => kinds.add(kind));
      }
      if (since === changedSince) {
        // The notes these weeks have are all about setup they no longer have.
        kinds.add("notes");
      }
      const every = [
        "activity",
        "away",
        "elective",
        "event",
        "lockedEmpty",
        "look",
        "notes",
        "open",
        "over",
        "setTime",
        "short",
        ...more
      ];
      assert.deepEqual([...kinds].sort(), every.sort());
    });
  });
}

it("an elective set deleted since is marked, and one still set up says how many electives it has", () => {
  const camp = benchCamp("small");
  const [day, ...rest] = camp.schedule.days;
  const [activity] = camp.activities;
  assert.ok(day && activity);
  const one = opened({
    ...camp,
    electiveSets: [{ id: "here", name: "Chugim" }],
    // One the camp has, and one only proposed, which isn't counted yet.
    offerings: [false, true].map((proposed) => ({
      id: proposed ? "proposed" : "offered",
      electiveSet: "here",
      activity: activity.id,
      proposed,
      seats: null,
      noSeatLimit: true
    })),
    schedule: {
      option: 1,
      notes: null,
      days: [
        {
          ...day,
          items: [
            { kind: "E", id: "here", name: "Chugim" },
            { kind: "E", id: "deleted", name: "Clubs" }
          ],
          rows: ["1,,,,", "2,,,,", ",,,,", ",,,,"]
        },
        ...rest
      ]
    }
  });
  compareGrids(one);
  const [shown] = shownDays(one.week, one.words, dayNamesOf(one.week), atCamp);
  assert.deepEqual(
    shown?.cells
      .filter(({ kind }) => kind === "elective")
      .map(({ text, removed }) => [text, removed]),
    [
      ["Chugim (1)", false],
      ["Clubs", true]
    ]
  );
});

it("an event of several groups is joined only where it is as long", () => {
  const camp = benchCamp("small");
  const [day, ...rest] = camp.schedule.days;
  assert.ok(day);
  const one = opened({
    ...camp,
    schedule: {
      option: 1,
      notes: null,
      days: [
        {
          ...day,
          items: [{ kind: "S", id: "color war", name: "Color War" }],
          // Two blocks for two groups, one for the next, and two for the last.
          rows: ["1,^,,,", "1,^,,,", "1,,,,", "1,^,,,"]
        },
        ...rest
      ]
    }
  });
  compareGrids(one);
  const [shown] = shownDays(one.week, one.words, dayNamesOf(one.week), atCamp);
  assert.deepEqual(
    shown?.cells
      .filter(({ kind }) => kind === "event")
      .map(({ column, columns, rows }) => [column, columns, rows]),
    [
      [0, 2, 2],
      [2, 1, 1],
      [3, 1, 2]
    ]
  );
});

describe("what a build is doing", () => {
  it("is said as today's, for everything the core says and names setup lost", () => {
    const source = dressed(benchCamp("medium"));
    for (const camp of [benchCamp("medium"), source]) {
      const terms = dressToday(camp);
      const words = campWordsIn(
        answerTo(campWordsRequest(camp)) as CampWordsAnswer
      );
      const say = progressLines(camp, words, dayNamesOf(camp));
      const names = today.namesOf({
        groups: camp.groups.map(({ id, name }) => ({ Id: id, Name: name })),
        activities: camp.activities.map(({ id, name }) => ({
          Id: id,
          Name: name
        })),
        days: camp.schedule.days
      });
      const now: Now = {
        code: "read",
        date: "2026-07-07",
        toDate: "2026-07-09",
        groupId: camp.groups[0]?.id ?? "",
        forGroupId: camp.groups[2]?.id ?? "",
        blockId: "b1",
        activityId: "a1",
        toActivityId: "a2",
        times: 2
      };
      const codes = [...Object.values(today.NOW), "a new one"];
      let said = 0;
      for (const code of codes) {
        for (const change of [
          {},
          { groupId: "gone" },
          { activityId: null },
          { toActivityId: "gone" },
          { blockId: null },
          { date: null },
          { toDate: null },
          { forGroupId: null },
          { times: null },
          { times: 1 },
          { times: 3 }
        ]) {
          const one = { ...now, ...change, code };
          const line = say(one);
          assert.equal(line, today.progressLine(one, names, terms), code);
          said += line === null ? 0 : 1;
        }
      }
      assert.ok(said > codes.length);
    }
  });
});

describe("groups that share a name", () => {
  it("are told apart by their division everywhere", () => {
    const camp = dressed(benchCamp("small"));
    assert.deepEqual(
      [...twinsIn(camp).values()].map(twinName),
      camp.groups.slice(0, 2).map(({ division }) => {
        const its = camp.divisions.find(({ id }) => id === division);
        return `Cubs (${its?.name ?? ""})`;
      })
    );
  });
});
