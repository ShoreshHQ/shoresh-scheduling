/**
 * What the new screen says is what today's screens say: each rulebook week camp records can hold,
 * and the benchmark's camps, built by the core and shown by both (screens/week, and today's own code
 * through todays.ts). A cell, a check or a line of progress worded otherwise fails here.
 */
import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import {
  campDays,
  generateRequest,
  whyOfBuilt,
  type BuiltWeek
} from "../../screens/records/generate.ts";
import type { CampWeek, Day } from "../../screens/records/records.ts";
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
import { dayNamesOf } from "../../screens/week/days.ts";
import {
  groupNames,
  shownDays,
  type AtCamp,
  type ShownCell
} from "../../screens/week/grid.ts";
import { progressLines, type Now } from "../../screens/week/progress.ts";
import { benchCamp, campOf } from "../local/made-up.ts";
import { answerTo } from "./engine.ts";
import { weekCases, weekFiles, workCounts } from "./rulebook.ts";
import { todays, type Todays, type TodaysDay } from "./todays.ts";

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

interface Built {
  readonly week: CampWeek;
  readonly why: WhyAnswer & { readonly activityIds: readonly string[] };
  readonly words: CampWords;
}

/** The week as the core builds it and the answer about it; null when it can't be built. */
function build(camp: CampWeek): Built | null {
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
  return {
    week: { ...camp, schedule: { option: 1, notes: null, days } },
    why: answerTo(whyOfBuilt(camp, 1, built)) as Built["why"],
    words: campWordsIn(answerTo(campWordsRequest(camp)) as CampWordsAnswer)
  };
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

const KIND: Readonly<Record<string, readonly ShownCell["kind"][]>> = {
  "cell cell_open": ["open", "away", "lockedEmpty"],
  "cell cell_event": ["event", "elective"],
  "cell cell_not-set-up": ["notSetUp"],
  "cell cell_set-time": ["setTime"],
  "cell cell_activity": ["activity"]
};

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
  return {
    placed: `${String(checks.placed)} of ${String(checks.total)} placed`,
    needs_a_look: checks.sections.length > 0,
    still_needed: checks.stillNeeded,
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
function dressToday(week: CampWeek): {
  terms: ReturnType<Todays["buildTerms"]>;
  days: readonly TodaysDay[];
} {
  const { first } = campDays(week.program.days, week.season.startDate);
  today.setDayNaming({ numbered: week.season.numberedDays, firstDay: first });
  const divisionOf = new Map(
    week.groups.flatMap(({ id, division }) => {
      const its = week.divisions.find((one) => one.id === division);
      return its === undefined || its.noDivision ? [] : [[id, its.name]];
    })
  );
  return {
    terms: today.buildTerms(
      week.campWords.map((word) => ({ ...word, isCustom: true }))
    ),
    days: today.withDivisionsOf({ days: daysForToday(week) }, divisionOf).days
  };
}

function compareGrids({ week, words }: Built): void {
  const { terms, days } = dressToday(week);
  const shown = shownDays(week, words, dayNamesOf(week), atCamp);
  assert.equal(shown.length, days.length);
  shown.forEach((day, d) => {
    const theirs = today.dailyGrid({ days }, d, terms);
    const { label, short, sub } = today.dayLabel(day.date);
    assert.deepEqual(day.name, { long: label, short, date: sub });
    assert.deepEqual(
      day.columns,
      theirs.columns.map(({ label: name, note, name: own, division }) => ({
        label: name,
        twin:
          own === undefined || division === undefined
            ? null
            : { name: own, division },
        removed: note !== null
      }))
    );
    assert.deepEqual(
      day.rows.map(({ time, said, removed }) => ({ time, said, removed })),
      theirs.rows.map(({ time, said, gone }) => ({
        time,
        said: gone ? `${said} (removed)` : said,
        removed: gone
      }))
    );
    // Cells drawn as one are several of today's, each of which it must cover and agree with.
    const covered = new Set<object>();
    for (const cell of theirs.cells) {
      const mine = day.cells.filter(
        (one) =>
          one.row === cell.row &&
          one.column <= cell.column &&
          cell.column < one.column + one.columns
      );
      const [one] = mine;
      assert.equal(mine.length, 1);
      assert.ok(one);
      covered.add(one);
      assert.equal(one.rows, cell.length);
      assert.ok(KIND[cell.className]?.includes(one.kind), cell.className);
      if (one.kind !== "away" && one.kind !== "lockedEmpty") {
        assert.deepEqual(
          [one.text, one.title, one.note],
          [cell.text, cell.title, cell.note]
        );
      }
      assert.equal(one.activity, cell.activityKey?.slice("A:".length) ?? null);
    }
    assert.equal(covered.size, day.cells.length);
  });
}

function compareChecks({ week, why, words }: Built): void {
  const { terms, days } = dressToday(week);
  const partOf = new Map(week.timeBlocks.map((one) => [one.id, one.partOfDay]));
  const whenOf = new Map(week.groups.map((one) => [one.id, one.availability]));
  // As Salesforce gives them to today's screens: in setup's order.
  const running = week.activities
    .filter(({ id }) => why.activityIds.includes(id))
    .sort(
      (a, b) =>
        (a.sortOrder ?? Infinity) - (b.sortOrder ?? Infinity) ||
        (a.id < b.id ? -1 : 1)
    );
  const locked = new Set(
    week.schedule.days.flatMap((day) =>
      day.locks.flatMap((row, g) =>
        row
          .split(",")
          .flatMap((lock, b) =>
            lock === "1"
              ? [
                  `${day.date}|${day.groups[g]?.id ?? ""}|${day.blocks[b]?.id ?? ""}`
                ]
              : []
          )
      )
    )
  );
  const { look, open, notes } = today.weekMeasure({
    checked: {
      ...why,
      wholeFlags: new Map(why.wholeFlags),
      placements: days.flatMap((day) =>
        day.groups.flatMap((group, g) =>
          (day.rows[g] ?? "").split(",").flatMap((cell, b) => {
            const item = day.items[Number(cell) - 1];
            return item?.kind === "A"
              ? [
                  {
                    kind: "A",
                    key: `${day.dateValue}|${group.id}|${day.blocks[b]?.id ?? ""}`,
                    id: item.id
                  }
                ]
              : [];
          })
        )
      ),
      openCells: today.openCells(
        days,
        (group, block) => {
          const [when, part] = [whenOf.get(group), partOf.get(block)];
          return (
            when !== undefined && part !== undefined && !atCamp(when, part)
          );
        },
        terms,
        null,
        (...cell) => locked.has(cell.join("|")),
        new Map(why.why.open)
      ),
      notes: [
        ...today.shortWeekLines(
          running.map(({ id, name, timesPerWeekMin }) => ({
            name,
            fullMin: timesPerWeekMin ?? 0,
            min: why.lowered[id] ?? timesPerWeekMin ?? 0
          })),
          terms
        ),
        ...why.why.notes
      ]
    },
    draft: { activities: week.activities },
    weekDays: days
  });
  const theirs = today.counterWords(
    {
      ...why.measure,
      look: [
        ...why.measure.look,
        ...look.filter(({ kind }) => kind === "placement")
      ],
      open,
      notes
    },
    [],
    { one: words.oneIn("Group"), many: words.manyIn("Group") },
    words.oneIn("Activity")
  );
  const lines = (
    from: readonly { readonly line: string }[] | undefined
  ): string[] | undefined => from?.map(({ line }) => line);
  assert.deepEqual(
    asCounterWords(checksOf(week, why, words, dayNamesOf(week))),
    {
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
    }
  );
}

for (const [how, dress, more] of [
  ["as they are", (camp: CampWeek): CampWeek => camp, []],
  [
    "with camp words, two groups of one name, numbered days and odd cells",
    dressed,
    ["notSetUp", "removed"]
  ]
] as const) {
  describe(`every week camp records can hold, ${how}`, () => {
    const built: [string, Built][] = [];
    before(() => {
      for (const [name, camp] of camps) {
        const one = build(dress(camp));
        if (one !== null) {
          built.push([name, one]);
        }
      }
      assert.ok(built.length > 300, String(built.length));
    });
    for (const [what, compare] of [
      ["the grid", compareGrids],
      ["the checks", compareChecks]
    ] as const) {
      it(`${what} says what today's says`, () => {
        for (const [name, one] of built) {
          assert.doesNotThrow(() => {
            compare(one);
          }, name);
        }
      });
    }
    it("covers each thing a grid and its checks can say", () => {
      const kinds = new Set<string>();
      for (const [, { week, why, words }] of built) {
        const dayName = dayNamesOf(week);
        shownDays(week, words, dayName, atCamp).forEach(({ cells }) => {
          cells.forEach(({ kind, removed }) =>
            kinds.add(removed ? "removed" : kind)
          );
        });
        checksOf(week, why, words, dayName).sections.forEach(({ kind }) =>
          kinds.add(kind)
        );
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

describe("what a build is doing", () => {
  it("is said as today's, for everything the core says and names setup lost", () => {
    const source = dressed(benchCamp("medium"));
    for (const camp of [benchCamp("medium"), source]) {
      const { terms } = dressToday(camp);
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
      [...groupNames(camp).values()],
      camp.groups.slice(0, 2).map(({ division }) => {
        const its = camp.divisions.find(({ id }) => id === division);
        return `Cubs (${its?.name ?? ""})`;
      })
    );
  });
});
