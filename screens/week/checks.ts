/**
 * The week's checks, as the counter and the list under it say them: today's lines
 * (force-app/main/default/lwc/weekChecks/lines.js and weekEditor/measure.js) from the core's answer
 * about the finished week (protocol step 9). Everything that needs a look is said here, never on
 * the grid.
 */
import type { CampWeek } from "../records/records.ts";
import type { CampWords } from "./camp-words.ts";
import type { DayName } from "./days.ts";
import { groupNames } from "./grid.ts";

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
  readonly placed: number;
  readonly total: number;
  /** 0 when there is nothing more to place. */
  readonly stillNeeded: number;
  readonly counts: readonly CheckLine[];
  /** What needs a look, only while something does. */
  readonly sections: readonly CheckSection[];
}

function where(
  week: CampWeek,
  dayName: (date: string) => DayName
): (cell: string) => { place: string; activity: string; order: number } {
  const names = groupNames(week);
  return (cell) => {
    const [date = "", groupId = "", blockId = ""] = cell.split("|");
    const { days } = week.schedule;
    const d = days.findIndex((one) => one.date === date);
    const day = days[d];
    const g = day?.groups.findIndex(({ id }) => id === groupId) ?? -1;
    const b = day?.blocks.findIndex(({ id }) => id === blockId) ?? -1;
    const item = day?.items[Number(day.rows[g]?.split(",")[b]) - 1];
    return {
      place: [
        names.get(groupId) ?? day?.groups[g]?.name ?? "",
        dayName(date).long,
        day?.blocks[b]?.name ?? ""
      ].join(" · "),
      activity: item?.kind === "A" ? item.name : "",
      order: (d * 1000 + g) * 1000 + b
    };
  };
}

/** `week` is the week the answer is about, as it is saved. */
export function checksOf(
  week: CampWeek,
  { activityIds, lowered, measure, wholeFlags, why }: WhyAnswer,
  words: CampWords,
  dayName: (date: string) => DayName
): Checks {
  const at = where(week, dayName);
  const off = (
    { rows }: OffTarget,
    how: "short" | "over"
  ): readonly CheckLine[] =>
    rows.map(({ name, placed, goal, groups }) => ({
      words: name,
      end: `${String(Math.abs(goal - placed))} ${how} · ${String(groups)} ${groups === 1 ? words.oneIn("Group") : words.manyIn("Group")}`
    }));
  const flagged = wholeFlags
    .map(([cell, said]) => ({ ...at(cell), said }))
    .sort((a, b) => a.order - b.order)
    .map(({ place, activity, said }) => ({
      words: `${[place, activity].filter(Boolean).join(" · ")}: ${said}`
    }));
  const look = [
    ...measure.look.map(({ text }) => ({ words: text })),
    ...flagged
  ];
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
      lines: why.open
        .map(([cell, reason]) => ({ ...at(cell), reason }))
        .sort((a, b) => a.order - b.order)
        .map(({ place, reason }) => ({ words: `${place}: ${reason}` }))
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
    { kind: "look", count: look.length, heading: "to look at", lines: look },
    {
      kind: "notes",
      count: null,
      heading: "Notes",
      lines: [...shortWeek, ...why.notes].map((note) => ({ words: note }))
    }
  ];
  const { sessions, days } = measure.spread;
  return {
    placed: measure.placed,
    total: measure.total,
    stillNeeded: measure.stillNeeded,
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
