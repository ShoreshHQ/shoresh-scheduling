/**
 * One day of "Update to match setup" (SetupMatchDay): the week's day as it is beside the day setup makes
 * now. The cells that differ are changes a person can make one at a time, always whole placements on both
 * sides; when the day's time blocks or groups changed the whole day is one. Cells are compared by record,
 * so a new name alone is no change. A lock, or that it was changed by hand, stays on every cell that
 * keeps what it held, and goes only with the placement it kept, which its line says (LOCK-5.6).
 */
import type { Day } from "../../../../screens/records/records.ts";
import {
  isSetTime,
  marksIn,
  marksKept,
  OPEN,
  saysLocked,
  type Mark
} from "../../../../screens/records/slots.ts";
import { carriedOver, type Carried } from "./match-carry.ts";
import {
  blockOf,
  cellOf,
  cellsOf,
  dayWith,
  groupOf,
  isSameFrame,
  type Cells,
  type Names
} from "./match-cells.ts";
import { dotsOn } from "./match-dots.ts";
import type { MatchRules } from "./match-rules.ts";
import { timesOf } from "../published/published-changes.ts";

interface Line {
  /** "Acorns · Monday · Period 2" */
  readonly place: string;
  readonly before: string;
  readonly after: string;
  readonly reason: string | null;
}
export interface Change {
  /** Exactly what it changes, so a key names one change and nothing else. */
  readonly key: string;
  readonly dateValue: string;
  /** Of a whole day; null for one line. */
  readonly summary: string | null;
  readonly lines: readonly Line[];
  /** It takes away a placement, or a cell locked empty: the week is kept as a version first. */
  readonly takesChoices: boolean;
}
export interface ComparedDay {
  readonly date: string;
  readonly changes: readonly Change[];
  /** By the screen's own key of a cell. */
  readonly dots: readonly { readonly key: string; readonly words: string }[];
  /** The day with these changes made; null: it is no longer a day of the week. */
  readonly madeWith: (keys: ReadonlySet<string>) => Day | null;
}

/** The mark of each of the day's cells that has one. */
const markedCells = (day: Day | null): ReadonlyMap<string, Mark> =>
  new Map(
    day?.groups.flatMap((group, g) =>
      marksIn(day, g).flatMap((mark, b) =>
        mark === ""
          ? []
          : [[cellOf(group.id, day.blocks[b]?.id ?? ""), mark] as const]
      )
    )
  );

/** The day with the week's own marks on the cells that still hold what they held. */
function withLocks(
  day: Day,
  before: Cells,
  marks: ReadonlyMap<string, Mark>
): Day {
  const made = cellsOf(day);
  const locks = day.groups.map((group) =>
    day.blocks.map(({ id }) => {
      const cell = cellOf(group.id, id);
      const isHeld = made.at(cell) === before.at(cell);
      return (isHeld ? marks.get(cell) : undefined) ?? "";
    })
  );
  return { ...day, locks: marksKept(locks) };
}

/** The cells that differ, each with every cell of the placements it is part of on either side, and theirs. */
function clusters(
  before: Cells,
  after: Cells,
  days: readonly (Day | null)[],
  names: Names
): string[][] {
  const groups = new Set(
    days.flatMap((day) => day?.groups.map(({ id }) => id) ?? [])
  );
  const order = [...groups]
    .flatMap((group) =>
      names.blocksByTime.map((block) => cellOf(group, block.id))
    )
    .filter((cell) => before.held.has(cell) || after.held.has(cell));
  const seen = new Set<string>();
  return order.flatMap((start) => {
    if (seen.has(start) || before.at(start) === after.at(start)) {
      return [];
    }
    // A set gives what is added to it while it is gone through.
    const together = new Set([start]);
    for (const cell of together) {
      for (const one of [...before.around(cell), ...after.around(cell)]) {
        together.add(one);
      }
    }
    for (const cell of together) {
      seen.add(cell);
    }
    return [order.filter((cell) => together.has(cell))];
  });
}

const lowerFirst = (text: string): string =>
  text.slice(0, 1).toLowerCase() + text.slice(1);

/** "Monday: Period 3 added, Badgers not at camp this week" */
function summaryOf(
  was: Day | null,
  now: Day | null,
  date: string,
  rules: MatchRules,
  names: Names
): string {
  const day = rules.dayName(date);
  if (was === null) {
    return `${day}: added`;
  }
  if (now === null) {
    return `${day}: not a day of ${rules.programName} now`;
  }
  const missing = <T extends { readonly id: string }>(
    from: readonly T[],
    other: readonly { readonly id: string }[]
  ): T[] => from.filter(({ id }) => !other.some((one) => one.id === id));
  const parts = [
    ...missing(now.blocks, was.blocks).map(({ name }) => `${name} added`),
    ...missing(was.blocks, now.blocks).map(
      ({ name }) => `${name} no longer set up`
    ),
    ...was.blocks.flatMap((block) => {
      const moved = now.blocks.find(({ id }) => id === block.id);
      return moved === undefined ||
        (moved.startTime === block.startTime && moved.endTime === block.endTime)
        ? []
        : [`${block.name} now ${timesOf(moved)}`];
    }),
    ...missing(now.groups, was.groups).map(
      ({ id }) => `${names.group(id)} added`
    ),
    ...missing(was.groups, now.groups).map(
      ({ id }) => `${names.group(id)} ${lowerFirst(rules.whyNoRow(id))}`
    )
  ];
  return `${day}: ${parts.join(", ") || `${rules.words.p("TimeBlock")} changed`}`;
}

/** `was`: the week's day, `target`: the blank day setup makes now; null where there is none. */
export function comparedDay(
  date: string,
  was: Day | null,
  target: Day | null,
  rules: MatchRules,
  names: Names
): ComparedDay {
  const before = cellsOf(was);
  const carried: Carried =
    target === null
      ? { held: new Map(), why: new Map() }
      : carriedOver(before, target, rules, names);
  const now = target === null ? null : dayWith(target, carried.held, names);
  const after = cellsOf(now);
  const marks = markedCells(was);
  const why = dotsOn(before, after, carried.why, {
    rules,
    names,
    isDay: now !== null
  });
  const isFrameKept = was !== null && now !== null && isSameFrame(was, now);

  /** "Swim + Art", or "Open" */
  const held = (side: Cells, cells: readonly string[]): string =>
    [
      ...new Set(
        cells
          .map((cell) => side.at(cell))
          .filter((slot) => slot !== OPEN)
          .map((slot) => names.itemName(slot))
      )
    ].join(" + ") || "Open";
  const heldRange = (side: Cells, cells: readonly string[]): string => {
    const filled = cells.filter((cell) => side.at(cell) !== OPEN).map(blockOf);
    return names.range(filled[0] ?? "", filled.at(-1) ?? "");
  };
  const isPlaced = (cell: string): boolean => {
    const slot = before.at(cell);
    return slot !== OPEN && !isSetTime(slot);
  };
  const withLock = (words: string, cells: readonly string[]): string => {
    const has = (isLocked: boolean, isOpen: boolean): boolean =>
      cells.some((cell) => {
        const mark = marks.get(cell);
        return (
          mark !== undefined &&
          saysLocked(mark) === isLocked &&
          (before.at(cell) === OPEN) === isOpen
        );
      });
    // A line's cells can be more than one choice of theirs: each kind it takes is said.
    if (words === "Open") {
      const kinds = [
        ...(has(true, true) ? ["Locked empty"] : []),
        ...(has(false, true) ? ["Cleared by hand"] : [])
      ];
      if (kinds.length > 0) {
        return kinds.join(" + ");
      }
    }
    const kinds = [
      ...(has(true, false) ? ["Locked"] : []),
      ...(has(false, false) ? ["changed by hand"] : [])
    ];
    return kinds.length === 0 ? words : `${words} (${kinds.join(", ")})`;
  };
  const lineOf = (cells: readonly string[]): Line => {
    const [first = ""] = cells;
    const [there, then] = [held(before, cells), held(after, cells)];
    // The same thing, now in other time blocks: each side says which.
    const isSame = there === then;
    const range = (side: Cells): string =>
      isSame ? ` · ${heldRange(side, cells)}` : "";
    return {
      place: [
        names.group(groupOf(first)),
        rules.dayName(date),
        names.range(blockOf(first), blockOf(cells.at(-1) ?? ""))
      ].join(" · "),
      before: withLock(there + range(before), cells),
      after: then + range(after),
      reason: cells.map((cell) => why.get(cell)).find((one) => one) ?? null
    };
  };
  const said = (cells: readonly string[]): string =>
    cells
      .map((cell) => `${cell}=${before.at(cell)}>${after.at(cell)}`)
      .join(",");
  const changeOf = (
    parts: readonly (readonly string[])[],
    summary: string | null
  ): Change => ({
    key: [
      date,
      ...(summary === null ? [] : [summary]),
      ...parts.map(said)
    ].join(";"),
    dateValue: date,
    summary,
    lines: parts.map(lineOf),
    takesChoices: parts.flat().some((cell) => marks.has(cell) || isPlaced(cell))
  });

  const differing = clusters(before, after, [was, now], names);
  const changes = isFrameKept
    ? differing.map((cells) => ({ cells, change: changeOf([cells], null) }))
    : [
        {
          cells: differing.flat(),
          change: changeOf(differing, summaryOf(was, now, date, rules, names))
        }
      ];

  return {
    date,
    changes: changes.map(({ change }) => change),
    dots: before.placements.flat().flatMap((cell) => {
      const words = why.get(cell);
      return words === undefined ? [] : [{ key: `${date}|${cell}`, words }];
    }),
    madeWith: (keys) => {
      if (now === null) {
        return null;
      }
      if (!isFrameKept) {
        return withLocks(now, before, marks);
      }
      const cells = new Map(before.held);
      for (const { change, cells: its } of changes) {
        if (keys.has(change.key)) {
          for (const cell of its) {
            cells.set(cell, after.at(cell));
          }
        }
      }
      return withLocks(dayWith(now, cells, names), before, marks);
    }
  };
}
