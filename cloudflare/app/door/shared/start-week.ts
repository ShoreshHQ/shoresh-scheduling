/**
 * A week no one has built or changed, as setup lays it down now: the core puts the fixed and
 * recurring activities and the elective sets where they meet (`startWeek`), as Salesforce's own
 * blank week does. A made-up camp may come with cells already placed and locked; those stay
 * wherever setup still has room for them.
 */
import type { Answer } from "../../../../screens/records/failure.ts";
import type { WhichWeek } from "../../../../screens/records/in-browser.ts";
import type { Day, Item } from "../../../../screens/records/records.ts";
import type { SeasonSetup } from "../../../../screens/records/setup.ts";
import type { KeptWeek } from "../../../../screens/records/setup-in-memory.ts";
import {
  bothMarks,
  marksIn,
  type Mark
} from "../../../../screens/records/slots.ts";
import { startWeek } from "../../../../screens/records/start.ts";
import { groupsAway } from "../../../../screens/setup/week-exceptions.ts";
import { sayDay } from "../../../../screens/setup/day-words.ts";
import { CoreNotStarted } from "../../../../screens/week/open-week.ts";
import { refusalFromServer, thrown } from "./errors.ts";
import { setupWordsOf } from "./words.ts";

type AskCore = (request: string) => Promise<string>;

/** Why this week can't be started, in Shoresh's words, or null: the set times are the core's. */
function whyNot(
  setup: SeasonSetup,
  { program, week }: WhichWeek
): string | null {
  const empty = startWeek(
    {
      ...setup,
      groupsAway: groupsAway(setup.weekExceptions),
      fixedActivities: [],
      recurringActivities: [],
      electiveSets: []
    },
    program,
    week,
    setupWordsOf(setup.campWords)
  );
  return "failure" in empty && empty.failure.kind === "refused"
    ? empty.failure.problem.says
    : null;
}

/** A season's setup as the core's set times read it (docs/conversion/core-shape.md, section 4). */
export const setupForCore = (
  setup: Pick<SeasonSetup, "fixedActivities" | "whoRows" | "specialDates">
): object => ({
  ...setup,
  fixedActivities: setup.fixedActivities.map((one) => ({
    ...one,
    // None, said as a number; the core reads only 1 or more.
    earlyBlocks: one.earlyBlocks === 0 ? null : one.earlyBlocks
  })),
  coverages: setup.whoRows,
  // An event replaces no day.
  specialDates: setup.specialDates.filter(
    ({ specialDay }) => specialDay !== null
  )
});

/** The core's answer to one request; no reply, or what it refuses, is thrown. */
export async function askedOf(
  askCore: AskCore,
  request: Readonly<Record<string, unknown>>
): Promise<unknown> {
  let reply: Answer<unknown>;
  try {
    reply = JSON.parse(await askCore(JSON.stringify(request))) as typeof reply;
  } catch (error) {
    // A core that didn't start says why: a sign-in that ended, or an update.
    throw thrown(
      error instanceof CoreNotStarted ? error.failure : { kind: "noAnswer" }
    );
  }
  if ("failure" in reply) {
    throw thrown(reply.failure);
  }
  return reply.answer;
}

/** One locked placement: the time blocks it is in, and what it is (null: locked Open). */
interface Kept {
  readonly mark: Mark;
  readonly blocks: readonly string[];
  readonly item: Item | null;
}

/** The placements and Open cells a person locked or changed by hand, each whole. */
function keptIn(day: Day, g: number): Kept[] {
  const cells = (day.rows[g] ?? "").split(",");
  const marks = marksIn(day, g);
  return cells.flatMap((cell, from) => {
    if (cell === "^") {
      return [];
    }
    let to = from + 1;
    while (cells[to] === "^") {
      to += 1;
    }
    const mark = marks.slice(from, to).reduce(bothMarks, "");
    return mark !== ""
      ? [
          {
            mark,
            blocks: day.blocks.slice(from, to).map(({ id }) => id),
            item: day.items[Number(cell) - 1] ?? null
          }
        ]
      : [];
  });
}

export interface Started {
  readonly days: Day[];
  /** What had no room, a line each as Salesforce says it: "Lunch · Acorns · Monday". */
  readonly notPlaced: readonly string[];
}

/** The day, what was locked or changed by hand in it before put back where nothing else is now. */
function withLocked(
  day: Omit<Day, "locks">,
  before: Day | undefined,
  activities: ReadonlySet<string>
): { readonly day: Day; readonly left: readonly string[] } {
  const items = [...day.items];
  const placeOf = (item: Item): string => {
    const at = items.findIndex(
      ({ kind, id }) => kind === item.kind && id === item.id
    );
    return String(at === -1 ? items.push(item) : at + 1);
  };
  const left: string[] = [];
  const rows: string[] = [];
  const locks: Mark[][] = [];
  for (const [g, group] of day.groups.entries()) {
    const cells = (day.rows[g] ?? "").split(",");
    const locked = day.blocks.map((): Mark => "");
    const was = before?.groups.findIndex(({ id }) => id === group.id) ?? -1;
    for (const { mark, blocks, item } of before === undefined || was === -1
      ? []
      : keptIn(before, was)) {
      if (item?.kind === "A" && !activities.has(item.id ?? "")) {
        // It was deleted, and is in no week any more.
        continue;
      }
      const at = blocks.map((id) =>
        day.blocks.findIndex((block) => block.id === id)
      );
      const isRoom = at.every(
        (b, i) => b !== -1 && b === (at[0] ?? 0) + i && cells[b] === ""
      );
      if (!isRoom) {
        left.push(`${item?.name ?? "Open"} · ${group.name}`);
        continue;
      }
      for (const [i, b] of at.entries()) {
        cells[b] = item === null ? "" : i === 0 ? placeOf(item) : "^";
        locked[b] = mark;
      }
    }
    rows.push(cells.join(","));
    locks.push(locked);
  }
  return {
    day: { ...day, items, rows, locks: locks.map((row) => row.join(",")) },
    left
  };
}

interface CoreWeek {
  readonly days: readonly Omit<Day, "locks">[];
  /** Each set time whose cells were taken already. */
  readonly notPlaced: readonly {
    readonly id: string;
    readonly group: string;
    readonly date: string;
  }[];
}

const laidByCore = async (
  setup: SeasonSetup,
  { program, week }: WhichWeek,
  askCore: AskCore
): Promise<CoreWeek> =>
  (await askedOf(askCore, {
    call: "startWeek",
    program,
    week,
    setup: setupForCore(setup)
  })) as CoreWeek;

/** The fixed and recurring activities where a blank week puts them; nothing for one that can't be started. */
export const laidDown = async (
  setup: SeasonSetup,
  which: WhichWeek,
  askCore: AskCore
): Promise<CoreWeek["days"]> =>
  whyNot(setup, which) === null
    ? (await laidByCore(setup, which, askCore)).days
    : [];

export async function startedWeek(
  setup: SeasonSetup,
  which: WhichWeek,
  before: readonly KeptWeek[],
  askCore: AskCore
): Promise<Started> {
  const why = whyNot(setup, which);
  if (why !== null) {
    throw refusalFromServer(why);
  }
  const { program, week } = which;
  const { days, notPlaced } = await laidByCore(setup, which, askCore);
  const had = before.find(
    (one) =>
      one.season === which.season &&
      one.program === program &&
      one.week === week
  );
  const activities = new Set(setup.activities.map(({ id }) => id));
  const names = new Map(
    [
      ...setup.groups,
      ...setup.fixedActivities,
      ...setup.recurringActivities,
      ...setup.electiveSets
    ].map(({ id, name }) => [id, name])
  );
  const made = days.map((day) => {
    const { day: whole, left } = withLocked(
      day,
      had?.days.find(({ date }) => date === day.date),
      activities
    );
    const taken = notPlaced
      .filter(({ date }) => date === day.date)
      .map(
        ({ id, group }) => `${names.get(id) ?? ""} · ${names.get(group) ?? ""}`
      );
    return {
      day: whole,
      left: [...taken, ...left].map(
        (line) => `${line} · ${sayDay(setup, day.date)}`
      )
    };
  });
  return {
    days: made.map(({ day }) => day),
    notPlaced: made.flatMap(({ left }) => left)
  };
}
