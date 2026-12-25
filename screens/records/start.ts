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
 * program's, and one off this week, change nothing here and do not stop a start. `BlankWeek` does
 * not place special days at all; one on this week is refused here all the same, because a week with
 * one is not a plain week, until its own piece decides how it starts.
 *
 * Every refusal is `BlankWeek`'s or `ProgramReads`'s, in its words, in its order.
 */
import { refused, type Answer } from "./failure.ts";
import type { Day } from "./records.ts";
import type { Setup } from "../setup/setup.ts";
import { addDays, weekdayOf } from "../setup/weekdays.ts";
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
  readonly electiveSets: readonly { readonly program: string }[];
  readonly specialDays: readonly { readonly week: string }[];
}

/** A fixed or recurring activity: placed only with a time block, and not in the weeks it is off. */
export interface SetTimed {
  readonly program: string;
  readonly timeBlock: string | null;
  readonly weeksOff: readonly string[];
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

/** What in this program's week a start cannot place yet: each kind, its capitalised and plain plural. */
function unplaced(
  from: StartFrom,
  program: string,
  week: string,
  words: SetupWords
): (readonly [string, string])[] {
  const placed = (item: SetTimed): boolean =>
    item.program === program &&
    item.timeBlock !== null &&
    !item.weeksOff.includes(week);
  const kinds: [boolean, SetupTerm][] = [
    [from.fixedActivities.some(placed), "FixedActivity"],
    [from.recurringActivities.some(placed), "RecurringActivity"],
    [from.electiveSets.some((set) => set.program === program), "ElectiveSet"],
    [from.specialDays.some((day) => day.week === week), "SpecialDay"]
  ];
  return kinds
    .filter(([present]) => present)
    .map(([, term]) => [words.p(term), words.pIn(term)] as const);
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

/** Text in order without regard to capitals, then exactly. */
function byText(a: string, b: string): number {
  const [x, y] = [a.toLowerCase(), b.toLowerCase()];
  return x < y ? -1 : x > y ? 1 : a < b ? -1 : a > b ? 1 : 0;
}

/** A program's time blocks in the order a day shows them: start, then order, then id. */
function blocksOf(setup: Setup, program: string): Setup["timeBlocks"] {
  return setup.timeBlocks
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
        byText(x?.name ?? "", y?.name ?? "") ||
        byOrder(a.sortOrder, b.sortOrder, true) ||
        byText(a.name, b.name) ||
        byText(a.id, b.id)
      );
    });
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
  const blocks = blocksOf(from, program.id);
  if (blocks.length === 0) {
    return refused(`Add ${words.pIn("TimeBlock")} to ${program.name} first.`);
  }
  if (from.activities.length === 0) {
    return refused(`Add ${words.pIn("Activity")} first.`);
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
  const cannot = unplaced(from, program.id, week.id, words);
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
