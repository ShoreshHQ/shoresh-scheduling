/**
 * A week no one has built or changed, as setup lays it down now: the core puts the fixed and
 * recurring activities and the elective sets where they meet (`startWeek`), as Salesforce's own
 * blank week does. A made-up camp may come with cells already placed and locked; those stay
 * wherever setup still has room for them.
 */
import type { Answer } from "../../../screens/records/failure.ts";
import type { WhichWeek } from "../../../screens/records/in-browser.ts";
import type { Day, Item } from "../../../screens/records/records.ts";
import type { SeasonSetup } from "../../../screens/records/setup.ts";
import type { KeptWeek } from "../../../screens/records/setup-in-memory.ts";
import { startWeek } from "../../../screens/records/start.ts";
import { groupsAway } from "../../../screens/setup/week-exceptions.ts";
import {
  campFirstDay,
  weekdayIndex,
  weekdayOf
} from "../../../screens/setup/weekdays.ts";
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
      electiveSets: [],
      specialDays: []
    },
    program,
    week,
    setupWordsOf(setup.campWords)
  );
  return "failure" in empty && empty.failure.kind === "refused"
    ? empty.failure.problem.says
    : null;
}

const requestFor = (setup: SeasonSetup, { program, week }: WhichWeek): string =>
  JSON.stringify({
    call: "startWeek",
    program,
    week,
    setup: {
      ...setup,
      fixedActivities: setup.fixedActivities.map((one) => ({
        ...one,
        // None, said as a number; the core reads only 1 or more.
        earlyBlocks: one.earlyBlocks === 0 ? null : one.earlyBlocks
      })),
      coverages: setup.whoRows,
      // Special days are another family's, which has none here yet.
      specialDates: []
    }
  });

/** One locked placement: the time blocks it is in, and what it is (null: locked Open). */
interface Locked {
  readonly blocks: readonly string[];
  readonly item: Item | null;
}

function lockedIn(day: Day, g: number): Locked[] {
  const cells = (day.rows[g] ?? "").split(",");
  const locks = (day.locks[g] ?? "").split(",");
  return cells.flatMap((cell, from) => {
    if (cell === "^") {
      return [];
    }
    let to = from + 1;
    while (cells[to] === "^") {
      to += 1;
    }
    return locks.slice(from, to).includes("1")
      ? [
          {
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

/** The day with what was locked in the same day before put back where nothing else is now. */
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
  const locks: string[] = [];
  for (const [g, group] of day.groups.entries()) {
    const cells = (day.rows[g] ?? "").split(",");
    const locked = day.blocks.map(() => "");
    const was = before?.groups.findIndex(({ id }) => id === group.id) ?? -1;
    for (const { blocks, item } of before === undefined || was === -1
      ? []
      : lockedIn(before, was)) {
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
        locked[b] = "1";
      }
    }
    rows.push(cells.join(","));
    locks.push(locked.join(","));
  }
  return { day: { ...day, items, rows, locks }, left };
}

/** "Monday", or "Day 1" in a season that numbers its days (Apex DayWords.say). */
export const dayWords = (
  { season, programs }: Pick<SeasonSetup, "season" | "programs">,
  date: string
): string =>
  season.numberedDays
    ? `Day ${String(((weekdayIndex(date) - (campFirstDay(programs, season.startDate) - 1) + 7) % 7) + 1)}`
    : weekdayOf(date);

interface CoreWeek {
  readonly days: readonly Omit<Day, "locks">[];
  /** Each set time whose cells were taken already. */
  readonly notPlaced: readonly {
    readonly id: string;
    readonly group: string;
    readonly date: string;
  }[];
}

async function askedOf(
  setup: SeasonSetup,
  which: WhichWeek,
  askCore: AskCore
): Promise<CoreWeek> {
  let reply: Answer<CoreWeek>;
  try {
    reply = JSON.parse(await askCore(requestFor(setup, which))) as typeof reply;
  } catch {
    throw thrown({ kind: "noAnswer" });
  }
  if ("failure" in reply) {
    throw thrown(reply.failure);
  }
  return reply.answer;
}

/** The fixed and recurring activities where a blank week puts them; nothing for one that can't be started. */
export const laidDown = async (
  setup: SeasonSetup,
  which: WhichWeek,
  askCore: AskCore
): Promise<CoreWeek["days"]> =>
  whyNot(setup, which) === null
    ? (await askedOf(setup, which, askCore)).days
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
  const { days, notPlaced } = await askedOf(setup, which, askCore);
  const had = before.find(
    ({ season, program, week }) =>
      season === which.season &&
      program === which.program &&
      week === which.week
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
        (line) => `${line} · ${dayWords(setup, day.date)}`
      )
    };
  });
  return {
    days: made.map(({ day }) => day),
    notPlaced: made.flatMap(({ left }) => left)
  };
}
