/**
 * The season's kept schedules as an import or its Undo is leaving them (Apex ImportVersionWrites,
 * ImportSupersededCells): last year's weeks brought in as versions, the cells a removed item had in an
 * earlier import's week, and both put back. What differs in the end is kept beside the change to setup,
 * so a week and what it names are saved together or not at all.
 */
import { day as dayShape } from "../../../../screens/records/records.ts";
import type { SeasonSetup } from "../../../../screens/records/setup.ts";
import { readAs } from "../../../../screens/records/shape.ts";
import type { CampInTab, KeptRow } from "../shared/camp.ts";
import { refusalFromServer } from "../shared/errors.ts";
import type { Row } from "../shared/fields.ts";
import type { Keys } from "./import-entry.ts";
import { rowIn, unreadable } from "./import-plan.ts";
import type { Item } from "./import-setup-plan.ts";
import { SCHEDULES, type Schedule } from "../shared/schedules.ts";
import { newId } from "../shared/setup-edit.ts";
import {
  factsRow,
  scheduleRowOf,
  withoutSchedule
} from "../shared/version-rows.ts";

type Day = Schedule["days"][number];
const MOST_NAME = 80;

/** A version an import brought in: only another import, or its Undo, changes what it holds. */
export const isImported = ({
  status,
  origin
}: Pick<Schedule, "status" | "origin">): boolean =>
  status === "Version" && origin === "Imported";

const tuples = (value: unknown): string[][] => {
  if (!Array.isArray(value)) {
    throw unreadable();
  }
  return (value as unknown[]).map((one) => {
    if (!Array.isArray(one)) {
      throw unreadable();
    }
    return (one as unknown[]).map((part) =>
      typeof part === "string" || typeof part === "number" ? String(part) : ""
    );
  });
};
const TERM_OF: Readonly<Record<string, Parameters<Keys["of"]>[1]>> = {
  A: "Activity",
  F: "FixedActivity",
  R: "RecurringActivity",
  E: "ElectiveSet"
};

/** A day's cells as the screen read them, each key now the id of its row; `block` says a time block's. */
export function cellsIn(
  sent: unknown,
  keys: Keys,
  block: (key: string | undefined) => string | null | undefined
): Row {
  const grid = rowIn(sent);
  return {
    blocks: tuples(grid["b"]).map(([key, name, startTime, endTime]) => ({
      id: block(key),
      name,
      startTime,
      endTime
    })),
    groups: tuples(grid["g"]).map(([key, name]) => ({
      id: keys.of(key, "Group"),
      name
    })),
    items: tuples(grid["i"]).map(([kind = "", key, name]) => {
      const term = TERM_OF[kind];
      return {
        kind,
        id: term === undefined ? null : keys.of(key, term),
        name
      };
    }),
    rows: grid["r"]
  };
}

const isTwice = (all: readonly { readonly id: string }[]): boolean =>
  new Set(all.map(({ id }) => id)).size < all.length;

/**
 * The day, or refused with a time block or a group in it twice. The screen's import joins the file's
 * that the camp keeps as one, and lists what lost its place once it is saved, so no day of its has one
 * twice (INGEST-4.20, ScheduleGridJoins.check).
 */
export function unrepeated<Its extends Pick<Day, "blocks" | "groups">>(
  its: Its
): Its {
  if (isTwice(its.blocks) || isTwice(its.groups)) {
    throw refusalFromServer(
      "This schedule can't be saved as it is here. Reload the page."
    );
  }
  return its;
}

/** One day as the screen read it, each key in it now the id of its row. */
function dayIn(sent: Row, keys: Keys): Day {
  const read = readAs(dayShape, {
    date: sent["date"],
    ...cellsIn(sent["grid"], keys, (key) => keys.of(key, "TimeBlock")),
    locks: []
  });
  if ("failure" in read) {
    throw unreadable();
  }
  return unrepeated(read.answer);
}

/** The same program, week, name and cells: the same week read again. */
const said = ({ program, week, name, days }: Schedule): string =>
  JSON.stringify([
    program,
    week,
    name,
    days.map(({ date, blocks, groups, items, rows }) => [
      date,
      blocks.map(({ id, name: called, startTime, endTime }) => [
        id,
        called,
        startTime,
        endTime
      ]),
      groups.map(({ id, name: called }) => [id, called]),
      items.map(({ kind, id, name: called }) => [kind, id, called]),
      rows
    ])
  ]);

/** The day with these items' cells empty, and the time blocks they carried on into. */
export function withoutItems(day: Day, gone: ReadonlySet<string>): Day {
  const left = day.items.filter(({ id }) => id === null || !gone.has(id));
  const numberNow = new Map(
    day.items.map((one, i) => [String(i + 1), left.indexOf(one) + 1])
  );
  const rows = day.rows.map((row) => {
    let isEmptied = false;
    return row
      .split(",")
      .map((cell) => {
        if (cell === "^") {
          return isEmptied ? "" : cell;
        }
        const now = numberNow.get(cell);
        isEmptied = now === 0;
        return now === undefined || now === 0 ? "" : String(now);
      })
      .join(",");
  });
  return { ...day, items: left, rows };
}

/** The kept schedules of this season's programs. */
export const schedulesIn = (
  camp: CampInTab,
  { programs }: Pick<SeasonSetup, "programs">
): Schedule[] =>
  camp
    .kept(SCHEDULES)
    .filter(({ program }) => programs.some(({ id }) => id === program));

export class Versions {
  readonly #was: ReadonlyMap<string, Schedule>;
  readonly #now: Map<string, Schedule>;

  constructor(camp: CampInTab, now: Pick<SeasonSetup, "programs">) {
    const kept = schedulesIn(camp, now).map((one) => [one.id, one] as const);
    this.#was = new Map(kept);
    this.#now = new Map(kept);
  }

  all(): Schedule[] {
    return [...this.#now.values()];
  }
  row(id: string): Schedule | undefined {
    return this.#now.get(id);
  }
  put(one: Schedule): void {
    this.#now.set(one.id, one);
  }
  takeOut(id: string): void {
    this.#now.delete(id);
  }

  /** Brings in the weeks a file held; one kept already, the same in every cell, isn't kept twice. */
  bringIn(asked: readonly Item[], keys: Keys): Schedule[] {
    const kept = new Set(this.all().filter(isImported).map(said));
    const fresh = asked
      .map((one): Schedule => ({
        id: newId(),
        program: keys.must(one.text("programKey"), "Program"),
        week: weekOf(one, keys),
        status: "Version",
        origin: "Imported",
        name: one.name(MOST_NAME),
        revision: 1,
        option: null,
        notes: null,
        days: one.rows("days").map((day) => dayIn(day, keys))
      }))
      .filter((one) => !kept.has(said(one)));
    fresh.forEach((one) => {
      this.put(one);
    });
    return fresh;
  }

  /** Every schedule that differs, to be kept or deleted beside the change to setup. */
  changes(): KeptRow[] {
    const savedAt = new Date().toISOString();
    const kept = this.all()
      .filter((one) => this.#was.get(one.id) !== one)
      .flatMap((one) => [
        scheduleRowOf(one),
        ...(this.#was.has(one.id)
          ? []
          : [
              factsRow({ id: one.id, savedAt, reason: null, publishedAt: null })
            ])
      ]);
    const gone = [...this.#was.keys()]
      .filter((id) => !this.#now.has(id))
      .flatMap((id) => withoutSchedule(id));
    return [...kept, ...gone];
  }
}

/** A week of the season by its id, or one this import fills in, by its key. */
export function weekOf(one: Item, keys: Keys): string {
  const key = one.text("weekKey") ?? "";
  if (key.trim() === "") {
    return keys.must(one.text("weekId"), "Week");
  }
  if (!key.startsWith("Week:")) {
    throw unreadable();
  }
  return keys.must(key, "Week");
}
