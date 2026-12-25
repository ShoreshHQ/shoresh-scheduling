/**
 * Starting a week from blank: a program's week, as the days it runs with its time blocks and the
 * groups at camp, every cell Open. What Salesforce's `BlankWeek` makes when a week has no schedule
 * yet, and what the core's `generate` needs to be handed (docs/conversion/cloudflare.md, "What
 * Generate reads"): its days, each with its blocks, groups and rows.
 *
 * Left out, and refused rather than left out unsaid: what `BlankWeek` would place in this program's
 * week. It places the program's fixed and recurring activities that have a time block and are not
 * off that week (`SetTimePlan`, `BlankWeek.runningIn`), and reads the program's elective sets'
 * times (`ElectiveSetTimes`); that rule is to move into the core, as its own piece. Another
 * program's, one off this week, and one ticked only for days the week doesn't run on, change nothing
 * here and do not stop a start. `BlankWeek` does
 * not place special days at all; one on this week is refused here all the same, because a week with
 * one is not a plain week, until its own piece decides how it starts.
 *
 * Every refusal is `BlankWeek`'s or `ProgramReads`'s, in its words, in the order Start a blank week
 * gives them: activities before the week's time blocks (`ManualDrafts.startWith`), as the core does.
 */
import { refused, type Answer } from "./failure.ts";
import { MOST_DAYS, type Day } from "./records.ts";
import type { Setup } from "../setup/setup.ts";
import { addDays, weekdayOf, type Weekday } from "../setup/weekdays.ts";
import type { SetupTerm, SetupWords } from "../setup/words.ts";

/** What a week is started from: the season's setup, and what the week may not place yet. */
export interface StartFrom extends Setup {
  /** Groups off in a week: exactly the week's `weekExceptions` that name a group. */
  readonly groupsAway: readonly {
    readonly week: string;
    readonly group: string;
  }[];
  /** What this version cannot place: any that would be in this program's week stops the start. */
  readonly fixedActivities: readonly SetTimed[];
  readonly recurringActivities: readonly SetTimed[];
  readonly electiveSets: readonly ElectiveSetAt[];
  readonly specialDays: readonly { readonly week: string }[];
}

/**
 * A fixed or recurring activity: placed only with a time block, in the weeks it is not off, and on
 * the days it is ticked for (a recurring activity's own days; null for a fixed one, which runs on
 * the program's days).
 */
export interface SetTimed {
  readonly program: string;
  readonly timeBlock: string | null;
  readonly weeksOff: readonly string[];
  readonly days: readonly Weekday[] | null;
}

/** An elective set meets at a time block, on its ticked days; its program is its time block's. */
export interface ElectiveSetAt {
  readonly timeBlock: string | null;
  readonly days: readonly Weekday[];
}

export interface StartedWeek {
  readonly days: readonly Day[];
}

/** Shown when this program's week holds what a started week would have to place, in the camp's words. */
export function cannotPlaceYet(
  kinds: readonly (readonly [string, string])[],
  program: string,
  words: SetupWords
): string {
  const names = kinds.map(([capital, plain], i) => (i === 0 ? capital : plain));
  const list =
    names.length > 1
      ? `${names.slice(0, -1).join(", ")} and ${names.at(-1) ?? ""}`
      : (names[0] ?? "");
  return `${list} would have to be placed in ${program}'s ${words.sIn("Week")}, which a new ${words.sIn("Week")} can't do yet.`;
}

type Order = number | null;

/** SOQL's ascending order: no value first, or last with NULLS LAST. */
function byOrder(a: Order, b: Order, nullsLast: boolean): number {
  if (a === b) {
    return 0;
  }
  if (a === null) {
    return nullsLast ? 1 : -1;
  }
  if (b === null) {
    return nullsLast ? -1 : 1;
  }
  return a - b;
}

/**
 * A name in SOQL's order (`ProgramReads.groupsOf`: `ORDER BY ... Name, Id`): without regard to
 * capitals, and two names that differ only by them are equal, so the next key (the id) decides, as
 * the core does (register 171, 172). Ids are compared exactly (`byText`).
 */
function byName(a: string, b: string): number {
  const [x, y] = [a.toLowerCase(), b.toLowerCase()];
  return x < y ? -1 : x > y ? 1 : 0;
}

/** Text in order without regard to capitals, then exactly. */
function byText(a: string, b: string): number {
  const [x, y] = [a.toLowerCase(), b.toLowerCase()];
  return x < y ? -1 : x > y ? 1 : a < b ? -1 : a > b ? 1 : 0;
}

/** A program's time blocks in the order a day shows them: start, then order, then id. */
export function blocksOf<T extends Setup["timeBlocks"][number]>(
  timeBlocks: readonly T[],
  program: string
): readonly T[] {
  return timeBlocks
    .filter((block) => block.program === program)
    .toSorted(
      (a, b) =>
        byText(a.startTime, b.startTime) ||
        byOrder(a.sortOrder, b.sortOrder, false) ||
        byText(a.id, b.id)
    );
}

/**
 * A program's groups in order: by division order (none last), division name, then their own order
 * (none last), name and id (`ProgramReads.groupsOf`); a group away this week left out.
 */
function groupsAtCamp(
  from: StartFrom,
  program: string,
  week: string
): Setup["groups"] {
  const divisions = new Map(
    from.divisions
      .filter((division) => division.program === program)
      .map((division) => [division.id, division])
  );
  const away = new Set(
    from.groupsAway
      .filter((mark) => mark.week === week)
      .map(({ group }) => group)
  );
  return from.groups
    .filter(({ id, division }) => divisions.has(division) && !away.has(id))
    .toSorted((a, b) => {
      const [x, y] = [divisions.get(a.division), divisions.get(b.division)];
      return (
        byOrder(x?.sortOrder ?? null, y?.sortOrder ?? null, true) ||
        byName(x?.name ?? "", y?.name ?? "") ||
        byOrder(a.sortOrder, b.sortOrder, true) ||
        byName(a.name, b.name) ||
        byText(a.id, b.id)
      );
    });
}

/**
 * What in this program's week a start cannot place yet: each kind, its capitalised and plain plural.
 * `dates` are the days of the week the program runs. An item counts only when `BlankWeek` would put
 * it somewhere: this program's, at a time block, not off this week, on a day of the week it is
 * ticked for.
 */
function unplaced(
  from: StartFrom,
  program: string,
  week: string,
  dates: readonly string[],
  words: SetupWords
): (readonly [string, string])[] {
  const weekdays = new Set(dates.map(weekdayOf));
  const meets = (days: readonly Weekday[] | null): boolean =>
    days === null || days.some((day) => weekdays.has(day));
  const placed = (item: SetTimed): boolean =>
    item.program === program &&
    item.timeBlock !== null &&
    !item.weeksOff.includes(week) &&
    meets(item.days);
  const ofProgram = (block: string | null): boolean =>
    from.timeBlocks.some((one) => one.id === block && one.program === program);
  const kinds: [boolean, SetupTerm][] = [
    [from.fixedActivities.some(placed), "FixedActivity"],
    [from.recurringActivities.some(placed), "RecurringActivity"],
    [
      from.electiveSets.some(
        (set) => ofProgram(set.timeBlock) && meets(set.days)
      ),
      "ElectiveSet"
    ],
    [from.specialDays.some((day) => day.week === week), "SpecialDay"]
  ];
  return kinds
    .filter(([present]) => present)
    .map(([, term]) => [words.p(term), words.pIn(term)] as const);
}

/** Each date of the week, the first to the last. */
function datesOf(start: string, end: string): string[] {
  const dates: string[] = [];
  for (let date = start; date <= end; date = addDays(date, 1)) {
    dates.push(date);
  }
  return dates;
}

/**
 * The days of a program's week, started blank: one grid for each date of the week the program
 * runs on, holding the program's time blocks and the groups at camp, every cell Open. The same
 * setup always gives the same days.
 */
export function startWeek(
  from: StartFrom,
  programId: string,
  weekId: string,
  words: SetupWords
): Answer<StartedWeek> {
  const program = from.programs.find(({ id }) => id === programId);
  if (program === undefined) {
    return refused(
      "That program was not found, or you do not have access to it."
    );
  }
  const week = from.weeks.find(({ id }) => id === weekId);
  if (week === undefined) {
    return refused(
      `That ${words.sIn("Week")} is not in ${program.name}'s ${words.sIn("Season")}.`
    );
  }
  if (from.activities.length === 0) {
    return refused(`Add ${words.pIn("Activity")} first.`);
  }
  const blocks = blocksOf(from.timeBlocks, program.id);
  if (blocks.length === 0) {
    return refused(`Add ${words.pIn("TimeBlock")} to ${program.name} first.`);
  }
  const groups = groupsAtCamp(from, program.id, week.id);
  if (groups.length === 0) {
    return refused(
      `No ${words.pIn("Group")} of ${program.name} are at camp in ${week.name}.`
    );
  }
  const dates = datesOf(week.startDate, week.endDate).filter((date) =>
    program.days.includes(weekdayOf(date))
  );
  if (dates.length === 0) {
    return refused(`${program.name} does not run on any day of ${week.name}.`);
  }
  if (dates.length > MOST_DAYS) {
    return refused(
      `${week.name} has ${String(dates.length)} days ${program.name} runs on, and a ${words.sIn("Week")} holds at most ${String(MOST_DAYS)}.`
    );
  }
  const cannot = unplaced(from, program.id, week.id, dates, words);
  if (cannot.length > 0) {
    return refused(cannotPlaceYet(cannot, program.name, words));
  }
  const row = blocks.map(() => "").join(",");
  return {
    answer: {
      days: dates.map((date) => ({
        date,
        blocks: blocks.map(({ id, name, startTime, endTime }) => ({
          id,
          name,
          startTime,
          endTime
        })),
        groups: groups.map(({ id, name }) => ({ id, name })),
        items: [],
        rows: groups.map(() => row),
        locks: []
      }))
    }
  };
}
