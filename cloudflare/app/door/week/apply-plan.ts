/**
 * What Apply to other weeks makes of one week's days (WeekApplyPlan, WeekApplyClear, WeekApplyKeep):
 * what the other week doesn't have comes off, then its cells go in as a week started from another's do
 * (copy-week.ts). What is locked, away or missing stays, and is said. What a person changed by hand and
 * didn't lock is replaced as anything else is, and is said too. Nothing is saved here.
 */
import type { Day, Run } from "../../../../screens/records/records.ts";
import {
  marksIn,
  OPEN,
  ownerOf,
  saysByHand,
  saysLocked,
  slotsIn
} from "../../../../screens/records/slots.ts";
import {
  byPlace,
  copyInto,
  filling,
  holds,
  nameIn,
  placementsIn,
  runOf,
  type Filling,
  type Placement
} from "./copy-week.ts";
import type { WeekRules } from "./week-rules.ts";

export interface ApplyPlan {
  /** On each day what comes off first, then what goes in. */
  readonly runs: readonly Run[];
  readonly cellsChanging: number;
  readonly keptLocked: string[];
  /** What a person changed by hand that it takes off, or a cell they cleared that it fills. */
  readonly handEditsReplaced: string[];
  readonly leftOut: string[];
}

interface From {
  readonly days: readonly Day[];
  readonly weekName: string;
  /** Groups away in that week. */
  readonly away: ReadonlySet<string>;
}

/** Why a day stays as it is, by its date in either week: "Color War stays" (WeekApplyKeep). */
export type DaysThatStay = ReadonlyMap<string, string>;

/** The first of a placement's time blocks the other day doesn't have, or undefined. */
const blockLacking = (
  { blocks }: Day,
  { first, length }: Placement,
  from: Day
): string | undefined =>
  blocks
    .slice(first, first + length)
    .find(({ id }) => !from.blocks.some((one) => one.id === id))?.name;

/** Cells that end up with something else: taken off and put back is no change. */
function cellsChangedBy(runs: readonly Run[]): number {
  const cells = new Map<string, { was: string; now: string }>();
  for (const { date, group, timeBlocks, before, after } of runs) {
    for (const [i, block] of timeBlocks.entries()) {
      const key = [date, group, block].join("|");
      const was = cells.get(key)?.was ?? before[i] ?? OPEN;
      cells.set(key, { was, now: after[i] ?? OPEN });
    }
  }
  return [...cells.values()].filter(({ was, now }) => was !== now).length;
}

/**
 * `target` and `from` say names as lines should. `groups`: the program's, in order, as lines name them.
 * `marksSame`: on Generated Schedule what is already the same is taken off and put back, so that it is
 * marked changed by hand as all that is copied is, and a Rebuild keeps the whole repeated week (WEEK-6.20).
 */
export function applyPlan(
  target: readonly Day[],
  from: From,
  rules: WeekRules,
  {
    groups,
    marksSame,
    daysThatStay
  }: {
    readonly groups: readonly { readonly id: string; readonly name: string }[];
    readonly marksSame: boolean;
    readonly daysThatStay: DaysThatStay;
  }
): ApplyPlan {
  const working = target.map(filling);
  const runs: Run[] = [];
  const keptLocked: string[] = [];
  /** Each with, for a cell they cleared, whether something is in it by now. */
  const handEdits: { line: string; isReplaced: () => boolean }[] = [];
  const noDay: string[] = [];
  const stays = new Set<string>();
  const cantGo: string[] = [];

  const away = new Set<string>();
  for (const { id, name } of groups) {
    if (rules.away.has(id)) {
      stays.add(
        `${name}: away this ${rules.words.sIn("Week")}, stays as it is`
      );
      away.add(id);
    } else if (from.away.has(id)) {
      stays.add(`${name}: away in ${from.weekName}, stays as it is`);
      away.add(id);
    }
  }

  /** Whether one taken off would go back exactly; if not it is left as it is. */
  const canGoBack = (
    { day }: Filling,
    g: number,
    { first, length, slot }: Placement
  ): boolean =>
    rules.whyNotItem(slot) === null &&
    day.blocks
      .slice(first, first + length)
      .every(({ id }) => rules.atCamp(day.groups[g]?.id ?? "", id));

  const placementOff = (
    to: Filling,
    g: number,
    placement: Placement,
    other: { readonly day: Day; readonly row: readonly string[] },
    said: string
  ): void => {
    const { day, slots } = to;
    const { first, length, slot } = placement;
    const line = `${nameIn(day, slot)} · ${said}`;
    const clear = (): void => {
      runs.push(runOf(day, g, placement, "clear"));
      slots[g]?.fill(OPEN, first, first + length);
    };
    const marks = marksIn(day, g).slice(first, first + length);
    const placed = `${line} · ${day.blocks[first]?.name ?? ""}`;
    if (marks.some(saysLocked)) {
      keptLocked.push(placed);
      return;
    }
    if (holds(day, placement, other, other.row)) {
      if (marksSame && canGoBack(to, g, placement)) {
        clear();
      }
      return;
    }
    const lacking = blockLacking(day, placement, other.day);
    if (lacking !== undefined) {
      stays.add(`${line}: ${from.weekName} has no ${lacking}, stays as it is`);
    } else if (ownerOf(slot).startsWith("S:")) {
      cantGo.push(`${line}: ${rules.whyNotItem(slot) ?? ""}`);
    } else {
      if (marks.some(saysByHand)) {
        handEdits.push({ line: placed, isReplaced: () => true });
      }
      clear();
    }
  };

  const clearDay = (to: Filling, other: Day, dayName: string): void => {
    const { day, slots } = to;
    for (const [g, group] of day.groups.entries()) {
      if (away.has(group.id)) {
        continue;
      }
      const said = `${group.name} · ${dayName}`;
      const og = other.groups.findIndex(({ id }) => id === group.id);
      if (og === -1) {
        stays.add(`${said}: not in ${from.weekName}, stays as it is`);
        continue;
      }
      const row = slots[g] ?? [];
      const marks = marksIn(day, g);
      for (const [b, { name }] of day.blocks.entries()) {
        const mark = marks[b] ?? "";
        if (row[b] === OPEN && saysLocked(mark)) {
          keptLocked.push(`Locked empty · ${said} · ${name}`);
        } else if (row[b] === OPEN && saysByHand(mark)) {
          handEdits.push({
            line: `Cleared by hand · ${said} · ${name}`,
            isReplaced: () => slots[g]?.[b] !== OPEN
          });
        }
      }
      const otherRow = { day: other, row: slotsIn(other, og) };
      for (const placement of placementsIn(row)) {
        placementOff(to, g, placement, otherRow, said);
      }
    }
  };

  const skipPlaces = new Set<string>();
  const others = byPlace(from.days, ({ date }) => date, rules);
  for (const [place, { it, name }] of byPlace(
    working,
    ({ day }) => day.date,
    rules
  )) {
    const other = others.get(place)?.it;
    const why =
      other && (daysThatStay.get(it.day.date) ?? daysThatStay.get(other.date));
    if (other === undefined) {
      // A short week's days only: the others have nothing to repeat.
      noDay.push(`${name}: stays as it is`);
    } else if (why !== undefined) {
      stays.add(`${name}: ${why}`);
      skipPlaces.add(place);
    } else {
      clearDay(it, other, name);
    }
  }
  const copied = copyInto(working, from.days, rules, {
    skipGroups: away,
    skipPlaces,
    noSuchDay: "that week has no such day"
  });
  const all = [...runs, ...copied.runs];
  return {
    runs: all,
    cellsChanging: cellsChangedBy(all),
    keptLocked,
    handEditsReplaced: handEdits
      .filter(({ isReplaced }) => isReplaced())
      .map(({ line }) => line),
    leftOut: [...noDay, ...stays, ...cantGo, ...copied.leftOut]
  };
}
