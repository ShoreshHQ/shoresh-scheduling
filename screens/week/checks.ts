/**
 * The week's checks, as the counter and the list under it say them: today's lines
 * (force-app/main/default/lwc/weekChecks/lines.js and weekEditor/measure.js) from the core's answer
 * about the finished week (protocol step 9), and what setup changed since (setup-changed.ts). Everything that needs a look is said here, never on
 * the grid.
 */
import { groupsHere } from "../records/generate.ts";
import type { CampWeek, Item } from "../records/records.ts";
import { marksIn, saysLocked } from "../records/slots.ts";
import type { CampWords } from "./camp-words.ts";
import { awayIn, cellKey, placedIn, type AtCamp } from "./cells.ts";
import type { DayName } from "./days.ts";
import { twinName, twinsIn } from "./names.ts";

interface OffTarget {
  readonly count: number;
  readonly rows: readonly {
    readonly name: string;
    readonly placed: number;
    readonly goal: number;
    readonly groups: number;
  }[];
}

/** The parts of the core's `writeWhy` answer the checks are said from. */
export interface WhyAnswer {
  readonly measure: {
    readonly placed: number;
    readonly total: number;
    readonly stillNeeded: number;
    readonly under: OffTarget;
    readonly over: OffTarget;
    readonly look: readonly { readonly text: string }[];
    readonly priorities: readonly {
      readonly priority: "high" | "low";
      readonly met: number;
      readonly total: number;
    }[];
    readonly spread: { readonly days: number; readonly sessions: number };
  };
  /** The activities, in setup's order. */
  readonly activityIds: readonly string[];
  /** Each activity whose weekly minimum a short week lowered, and what it is this week. */
  readonly lowered: Readonly<Record<string, number>>;
  /** By "date|group|time block", where the placement starts. */
  readonly wholeFlags: readonly (readonly [cell: string, words: string])[];
  readonly why: {
    readonly open: readonly (readonly [cell: string, reason: string])[];
    readonly notes: readonly string[];
  };
}

/** One line: "Art", then at its end the number `2` and "of 3". */
export interface CheckLine {
  readonly words: string;
  readonly number?: number;
  readonly end?: string;
}

export interface CheckSection {
  readonly kind: "open" | "short" | "over" | "look" | "notes";
  /** How many, where the heading says it. */
  readonly count: number | null;
  /** "short", "to look at" */
  readonly heading: string;
  readonly lines: readonly CheckLine[];
}

export interface Checks {
  /** How much is placed; null when setup has nothing left to check the week against. */
  readonly filled: {
    readonly placed: number;
    readonly total: number;
    /** 0 when there is nothing more to place. */
    readonly stillNeeded: number;
  } | null;
  readonly counts: readonly CheckLine[];
  /** What needs a look, only while something does. */
  readonly sections: readonly CheckSection[];
}

/** Whether what a cell holds counts among those to fill: an activity, or electives noted by name. */
function isToFill({ kind, id }: Item): boolean {
  return kind === "A" || (kind === "E" && id === null);
}

/**
 * How much of the week is placed. The core counts every group of the week; today's screens leave out
 * the cells of one that isn't here (cells.ts awayIn), so they are taken off.
 */
function filledIn(
  week: CampWeek,
  { placed, total }: WhyAnswer["measure"]
): NonNullable<Checks["filled"]> {
  const here = groupsHere(week);
  let [filled, toFill] = [placed, total];
  for (const day of week.schedule.days) {
    for (const [g, { id }] of day.groups.entries()) {
      const marks = marksIn(day, g);
      for (const at of here.has(id) ? [] : placedIn(day, g)) {
        if (at.item === null) {
          // One kept empty was never counted.
          toFill -= marks[at.row] === "" ? 1 : 0;
        } else if (isToFill(at.item)) {
          filled -= at.rows;
          toFill -= at.rows;
        }
      }
    }
  }
  return {
    placed: filled,
    total: toFill,
    stillNeeded: Math.max(0, toFill - filled)
  };
}

/**
 * Each Open cell with a reason (generatedSchedule/week.js openCells): the one the core kept, or what
 * the week as it stands shows. One the person cleared says so: every build leaves it empty
 * (LOCK-4.6), so it is no room for an activity either. One locked empty isn't listed.
 */
function openLines(
  week: CampWeek,
  { activityIds, why }: WhyAnswer,
  words: CampWords,
  placeOf: (cell: string) => string,
  atCamp: AtCamp
): CheckLine[] {
  const isAway = awayIn(week, atCamp);
  const kept = new Map(why.open);
  const shortest = Math.min(
    ...week.activities
      .filter(({ id }) => activityIds.includes(id))
      .map(({ length }) => length ?? 1)
  );
  return week.schedule.days.flatMap((day) =>
    day.groups.flatMap((group, g) => {
      const all = placedIn(day, g);
      const taken = all
        .filter(({ item }) => item !== null)
        .flatMap(({ row, rows }) => day.blocks.slice(row, row + rows));
      const marks = marksIn(day, g);
      const empty = all.filter(
        (at) =>
          at.item === null && !isAway(group.id, day.blocks[at.row]?.id ?? "")
      );
      const isOpen = (row: number): boolean =>
        marks[row] === "" && empty.some((one) => one.row === row);
      const room = (row: number): number => {
        let [first, last] = [row, row];
        while (isOpen(first - 1)) {
          first -= 1;
        }
        while (isOpen(last + 1)) {
          last += 1;
        }
        return last - first + 1;
      };
      return empty.flatMap(({ row }) => {
        if (saysLocked(marks[row] ?? "")) {
          return [];
        }
        const cell = cellKey(day, g, row);
        const block = day.blocks[row];
        const isBusy =
          block !== undefined &&
          taken.some(
            (other) =>
              block.startTime < other.endTime && other.startTime < block.endTime
          );
        const reason =
          (marks[row] === "2" ? "Cleared by hand" : kept.get(cell)) ??
          (isBusy
            ? "Already busy then"
            : room(row) < shortest && shortest !== Infinity
              ? `No ${words.oneIn("Activity")} fits here`
              : null);
        return reason === null
          ? []
          : [{ words: `${placeOf(cell)}: ${reason}` }];
      });
    })
  );
}

/** One line for each placement with something said about it, in the week's order. */
function placementLines(
  week: CampWeek,
  said: readonly (readonly [cell: string, words: string])[],
  placeOf: (cell: string) => string
): CheckLine[] {
  const about = new Map<string, Set<string>>();
  for (const [cell, words] of said) {
    about.set(cell, (about.get(cell) ?? new Set()).add(words));
  }
  const names = new Map(week.activities.map(({ id, name }) => [id, name]));
  return week.schedule.days.flatMap((day) =>
    day.groups.flatMap((_, g) =>
      placedIn(day, g).flatMap(({ row, item }) => {
        const cell = cellKey(day, g, row);
        const reasons = about.get(cell);
        const name = item?.kind === "A" ? names.get(item.id ?? "") : undefined;
        const place = [placeOf(cell), name].filter(Boolean).join(" · ");
        return reasons === undefined
          ? []
          : [{ words: `${place}: ${[...reasons].join(" · ")}` }];
      })
    )
  );
}

/** `answer`: the core's about this week, as it is saved; null when setup stops it. */
export function checksOf(
  week: CampWeek,
  answer: WhyAnswer | null,
  setupReasons: ReadonlyMap<string, string>,
  words: CampWords,
  dayName: (date: string) => DayName,
  atCamp: AtCamp
): Checks {
  const twins = twinsIn(week);
  const places = new Map(
    week.schedule.days.flatMap((day) =>
      day.groups.flatMap(({ id, name }, g) => {
        const twin = twins.get(id);
        return day.blocks.map((block, row) => [
          cellKey(day, g, row),
          [
            twin === undefined ? name : twinName(twin),
            dayName(day.date).long,
            block.name
          ].join(" · ")
        ]);
      })
    )
  );
  const placeOf = (cell: string): string => places.get(cell) ?? "";
  const look = (
    more: readonly CheckLine[],
    flags: WhyAnswer["wholeFlags"]
  ): CheckSection => {
    const lines = [
      ...more,
      ...placementLines(week, [...flags, ...setupReasons], placeOf)
    ];
    return { kind: "look", count: lines.length, heading: "to look at", lines };
  };
  if (answer === null) {
    return {
      filled: null,
      counts: [],
      sections: [look([], [])].filter(({ lines }) => lines.length > 0)
    };
  }
  const { activityIds, lowered, measure, wholeFlags, why } = answer;
  const off = (
    { rows }: OffTarget,
    how: "short" | "over"
  ): readonly CheckLine[] =>
    rows.map(({ name, placed, goal, groups }) => ({
      words: name,
      end: `${String(Math.abs(goal - placed))} ${how} · ${String(groups)} ${groups === 1 ? words.oneIn("Group") : words.manyIn("Group")}`
    }));
  const thisWeek = words.oneIn("Week");
  const shortWeek = activityIds.flatMap((id) => {
    const set = week.activities.find((one) => one.id === id);
    const now = lowered[id];
    return set === undefined || now === undefined
      ? []
      : [
          `Short ${thisWeek}: ${set.name} needs ${String(now)} this ${thisWeek}, not ${String(set.timesPerWeekMin ?? 0)}`
        ];
  });
  const sections: CheckSection[] = [
    {
      kind: "open",
      count: null,
      heading: "Open",
      lines: openLines(week, answer, words, placeOf, atCamp)
    },
    {
      kind: "short",
      count: measure.under.count,
      heading: "short",
      lines: off(measure.under, "short")
    },
    {
      kind: "over",
      count: measure.over.count,
      heading: "over",
      lines: off(measure.over, "over")
    },
    look(
      measure.look.map(({ text }) => ({ words: text })),
      wholeFlags
    ),
    {
      kind: "notes",
      count: null,
      heading: "Notes",
      lines: [...shortWeek, ...why.notes].map((note) => ({ words: note }))
    }
  ];
  const { sessions, days } = measure.spread;
  return {
    filled: filledIn(week, measure),
    counts: [
      ...measure.priorities.map(({ priority, met, total }) =>
        priority === "high"
          ? {
              words: "High priority minimums met",
              number: met,
              end: `of ${String(total)}`
            }
          : met === total
            ? {
                words: `Every ${words.oneIn("Activity")}'s minimum met`,
                number: met
              }
            : { words: "Minimums met", number: met, end: `of ${String(total)}` }
      ),
      ...(sessions > 0
        ? [
            {
              words: "Spread across the week",
              number: days,
              end: `of ${String(sessions)} on different days`
            }
          ]
        : [])
    ],
    sections: sections.filter(({ lines }) => lines.length > 0)
  };
}
