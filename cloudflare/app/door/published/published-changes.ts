/**
 * What changes when a week is published again, as lines a director reads: PublishedChanges,
 * PublishedRenames, PublishedCells and BlockRange (Apex), again. A cell is matched by its group's and
 * time block's ids; locks are not compared. Names are compared exactly, capitals and all.
 */
import type { Day, Item } from "../../../../screens/records/records.ts";
import { campDays } from "../../../../screens/records/generate.ts";
import type { Week } from "../shared/here.ts";
import { rainOn, type RainDays } from "../shared/rain-marks.ts";
import {
  asDay,
  eventsOn,
  notReplaced,
  type Special
} from "../shared/week-specials.ts";
import { setupWordsOf } from "../shared/words.ts";

type Block = Day["blocks"][number];
type Group = Day["groups"][number];

export interface Changes {
  /** The first of them (MOST_LINES): renames, new times, then each day's cells. */
  readonly lines: readonly string[];
  /** Every change, listed or not: each cell, rename and time block's new times. */
  readonly count: number;
  readonly moreLines: number;
  /** Of `count`, what the lines not listed cover. */
  readonly moreCount: number;
  readonly renames: number;
  readonly retimes: number;
  readonly specialDays: number;
  readonly events: number;
  readonly rainDays: number;
}

interface Line {
  readonly kind:
    "rename" | "retime" | "cells" | "specialDay" | "event" | "rain";
  readonly text: string;
  readonly covers: number;
}

const MOST_LINES = 30;

function clock(time: string): string {
  const [hour = 0, minute = 0] = time.split(":").map(Number);
  return `${String(hour % 12 || 12)}:${String(minute).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`;
}
export const timesOf = (first: Block, last = first): string =>
  `${clock(first.startTime)} – ${clock(last.endTime)}`;

/** "Period 1 – Lunch", or by the times when either end is named by its own. */
export function rangeOf(first: Block, last: Block): string {
  if (first.id === last.id) {
    return first.name;
  }
  return [first, last].some((block) => block.name === timesOf(block))
    ? timesOf(first, last)
    : `${first.name} – ${last.name}`;
}

const firstOfEach = <T extends { readonly id: string }>(
  rows: readonly T[]
): Map<string, T> => {
  const found = new Map<string, T>();
  for (const row of rows) {
    if (!found.has(row.id)) {
      found.set(row.id, row);
    }
  }
  return found;
};

const inDateOrder = (days: readonly Day[]): Day[] =>
  days.toSorted((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

/** What lines call a group: with its division when two on these days share the name (DIV-1.4). */
function groupNames(
  days: readonly Day[],
  { groups, divisions }: Week,
  nameNow: (id: string, saved: string) => string
): (group: Group) => string {
  const names = new Map(
    [...firstOfEach(days.flatMap((day) => day.groups)).values()].map(
      ({ id, name }) => [id, nameNow(id, name)]
    )
  );
  const all = [...names.values()];
  return ({ id, name }) => {
    const setUp = groups.find((one) => one.id === id);
    if (setUp === undefined) {
      return name;
    }
    const shown = names.get(id) ?? name;
    const division = divisions.find((one) => one.id === setUp.division);
    const isShared = all.filter((one) => one === shown).length > 1;
    return isShared && division !== undefined && !division.noDivision
      ? `${shown} (${division.name})`
      : shown;
  };
}

function renameLines<T extends Block | Group>(
  was: ReadonlyMap<string, T>,
  now: ReadonlyMap<string, T>,
  sayWas: (one: T) => string,
  sayNow: (one: T) => string
): Line[] {
  return [...now.values()].flatMap((one) => {
    const before = was.get(one.id);
    return before === undefined || before.name === one.name
      ? []
      : [
          {
            kind: "rename",
            text: `Renamed: ${sayWas(before)} → ${sayNow(one)}`,
            covers: 1
          }
        ];
  });
}

/** A time block's new times, by its first day at others; none when its rename line says them. */
function newTimes(
  id: string,
  was: readonly Day[],
  now: readonly Day[],
  renamedTo: string | null
): Line[] {
  for (const day of now) {
    const block = day.blocks.find((one) => one.id === id);
    const before = was
      .find(({ date }) => date === day.date)
      ?.blocks.find((one) => one.id === id);
    if (
      block === undefined ||
      before === undefined ||
      timesOf(block) === timesOf(before)
    ) {
      continue;
    }
    const times = timesOf(block);
    const name = block.name === times ? "" : `${block.name}, `;
    return renamedTo === times
      ? []
      : [
          {
            kind: "retime",
            text: `New times: ${name}${timesOf(before)} → ${times}`,
            covers: 1
          }
        ];
  }
  return [];
}

/** What a group has at each time block of a day, the ones an activity carries on into too. */
function held(day: Day | undefined, group: string): Map<string, Item> {
  const g = day?.groups.findIndex(({ id }) => id === group) ?? -1;
  const found = new Map<string, Item>();
  if (day === undefined || g === -1) {
    return found;
  }
  let item: Item | undefined;
  (day.rows[g] ?? "").split(",").forEach((cell, b) => {
    item = cell === "^" ? item : day.items[Number(cell) - 1];
    const block = day.blocks[b];
    if (item !== undefined && block !== undefined) {
      found.set(block.id, item);
    }
  });
  return found;
}

const isSame = (one: Item | undefined, other: Item | undefined): boolean =>
  one?.kind === other?.kind &&
  one?.id === other?.id &&
  one?.name === other?.name;

/** One day's changed cells: neighbouring time blocks with the same change on one line. */
function cellLines(
  was: Day | undefined,
  now: Day | undefined,
  dayName: string,
  sayGroup: (group: Group) => string
): Line[] {
  const both = [now, was].filter((day) => day !== undefined);
  const groups = firstOfEach(both.flatMap((day) => day.groups));
  const blocks = firstOfEach(both.flatMap((day) => day.blocks));
  return [...groups.values()].flatMap((group) => {
    const [before, after] = [held(was, group.id), held(now, group.id)];
    const runs: { change: string; blocks: [Block, ...Block[]] }[] = [];
    let running: (typeof runs)[number] | undefined;
    for (const block of blocks.values()) {
      const [from, to] = [before.get(block.id), after.get(block.id)];
      if (isSame(from, to)) {
        running = undefined;
        continue;
      }
      const change = `${from?.name ?? "Open"} → ${to?.name ?? "Open"}`;
      if (running?.change === change) {
        running.blocks.push(block);
      } else {
        running = { change, blocks: [block] };
        runs.push(running);
      }
    }
    return runs.map(({ change, blocks }) => ({
      kind: "cells" as const,
      text: `${sayGroup(group)} · ${dayName} · ${rangeOf(blocks[0], blocks.at(-1) ?? blocks[0])}: ${change}`,
      covers: blocks.length
    }));
  });
}

/** "Monday", or "Day 1" where the season numbers its days. */
function dayNames({ season, program }: Week): (date: string) => string {
  const { first } = campDays(program.days, season.startDate);
  return (date) => {
    const day = new Date(`${date}T12:00:00Z`);
    return season.numberedDays
      ? `Day ${String(((day.getUTCDay() - first + 7) % 7) + 1)}`
      : day.toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
  };
}

const nothingIn = { blocks: [], groups: [] };
/** All that is said of a time block or a group, in one order. */
const allOf = (one: Block | Group): string[] =>
  "startTime" in one
    ? [one.id, one.name, one.startTime, one.endTime]
    : [one.id, one.name];

/** What changes in one special day's or event's own schedule, after what names it. */
function planLines(
  prefix: string,
  before: Special,
  after: Special,
  { campWords }: Week,
  sayGroup: (group: Group) => string
): Line[] {
  const { pIn } = setupWordsOf(campWords);
  const [was, now] = [before.plan ?? nothingIn, after.plan ?? nothingIn];
  const isEvent = after.kind === "S";
  const kind = isEvent ? "event" : "specialDay";
  const note = (term: string): Line => ({
    kind,
    text: `${prefix}: ${pIn(term)} changed`,
    covers: 1
  });
  const isChanged = (one: "blocks" | "groups"): boolean =>
    JSON.stringify(was[one].map(allOf)) !== JSON.stringify(now[one].map(allOf));
  return [
    ...(isChanged("blocks") ? [note("TimeBlock")] : []),
    ...(isChanged("groups") ? [note(isEvent ? "Station" : "Group")] : []),
    ...cellLines(asDay(before), asDay(after), prefix, sayGroup)
  ];
}

/** A day a special day replaces on either side (SpecialChanges.addDay). */
function specialDayLines(
  before: Special | undefined,
  after: Special | undefined,
  dayName: string,
  plan: (prefix: string, before: Special, after: Special) => Line[]
): Line[] {
  const line = (text: string): Line => ({
    kind: "specialDay",
    text,
    covers: 1
  });
  const REGULAR = "the regular day";
  if (before === undefined || before.id !== after?.id) {
    return [
      line(`${dayName}: ${before?.name ?? REGULAR} → ${after?.name ?? REGULAR}`)
    ];
  }
  const prefix = `${dayName} · ${after.name}`;
  return [
    ...(after.name === before.name
      ? []
      : [line(`${dayName}: ${before.name} → ${after.name}`)]),
    ...((before.notes ?? "") === (after.notes ?? "")
      ? []
      : [line(`${prefix}: notes changed`)]),
    ...plan(prefix, before, after)
  ];
}

/** A schedule's days, and the special days and events shown with them. */
export interface Side {
  readonly days: readonly Day[];
  readonly specials: readonly Special[];
  readonly rain: RainDays;
}
const eventsOf = ({ specials }: Side): Special[] =>
  specials.filter(({ kind }) => kind === "S");
/** Events still placed whose own schedule only one side has (EventScheduleChanges). */
function onlyIn(side: Side, other: Side, what: "added" | "removed"): Line[] {
  const placed = eventsOn(notReplaced(other.days, other.specials));
  return eventsOf(side)
    .filter(
      ({ id }) =>
        placed.has(id) && !eventsOf(other).some((one) => one.id === id)
    )
    .map(({ name }) => ({
      kind: "event",
      text: `${name}: schedule ${what}`,
      covers: 1
    }));
}

/** From the published schedule to this one of the week: its special days and events first. */
export function changesFrom(published: Side, draft: Side, week: Week): Changes {
  const [was, now] = [inDateOrder(published.days), inDateOrder(draft.days)];
  const sayWas = groupNames(was, week, (_id, saved) => saved);
  const sayNow = groupNames(
    [...was, ...now],
    week,
    (id, saved) => week.groups.find((one) => one.id === id)?.name ?? saved
  );
  const blocksOf = (days: readonly Day[]) =>
    firstOfEach(days.flatMap(({ blocks }) => blocks));
  const groupsOf = (days: readonly Day[]) =>
    firstOfEach(days.flatMap(({ groups }) => groups));
  const [blocksWas, blocksNow] = [blocksOf(was), blocksOf(now)];
  const nameOf = ({ name }: Block): string => name;
  const sayDay = dayNames(week);
  const dates = [...new Set([...was, ...now].map(({ date }) => date))].sort();
  const on = ({ specials }: Side, date: string): Special | undefined =>
    specials.find((one) => one.date === date);
  // On either side: its own cells are out of sight, so they aren't compared.
  const hidden = new Set(
    [...published.specials, ...draft.specials].flatMap(({ date }) => date ?? [])
  );
  const plan = (prefix: string, before: Special, after: Special): Line[] =>
    planLines(prefix, before, after, week, sayNow);
  const lines = [
    ...[...hidden]
      .sort()
      .flatMap((date) =>
        specialDayLines(
          on(published, date),
          on(draft, date),
          sayDay(date),
          plan
        )
      ),
    ...eventsOf(draft).flatMap((after) => {
      const before = eventsOf(published).find(({ id }) => id === after.id);
      return before === undefined ? [] : plan(after.name, before, after);
    }),
    ...onlyIn(draft, published, "added"),
    ...onlyIn(published, draft, "removed"),
    ...renameLines(groupsOf(was), groupsOf(now), sayWas, sayNow),
    ...renameLines(blocksWas, blocksNow, nameOf, nameOf),
    ...[...blocksNow.values()].flatMap(({ id, name }) => {
      const before = blocksWas.get(id)?.name;
      return newTimes(
        id,
        was,
        now,
        before === undefined || before === name ? null : name
      );
    }),
    ...dates
      .filter((date) => !hidden.has(date))
      .flatMap((date) => [
        ...cellLines(
          was.find((day) => day.date === date),
          now.find((day) => day.date === date),
          sayDay(date),
          sayNow
        ),
        // Its cells can be the same with a raindrop gone or come back (PublishedRain).
        ...(rainOn(published.rain, date).join() ===
        rainOn(draft.rain, date).join()
          ? []
          : [
              {
                kind: "rain" as const,
                text: `${sayDay(date)}: rain marks changed`,
                covers: 1
              }
            ])
      ])
  ];
  const covered = (some: readonly Line[]): number =>
    some.reduce((sum, { covers }) => sum + covers, 0);
  const rest = lines.slice(MOST_LINES);
  const many = (kind: Line["kind"]): number =>
    lines.filter((line) => line.kind === kind).length;
  return {
    lines: lines.slice(0, MOST_LINES).map(({ text }) => text),
    count: covered(lines),
    moreLines: rest.length,
    moreCount: covered(rest),
    renames: many("rename"),
    retimes: many("retime"),
    specialDays: many("specialDay"),
    events: many("event"),
    rainDays: many("rain")
  };
}
