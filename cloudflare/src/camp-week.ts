/**
 * One program's week in the camp's tables: read whole, and a built week saved all or none
 * (migrations.ts has the tables; screens/records/ the shapes and what every adapter keeps to).
 */
import {
  changedSince,
  refused,
  type Answer
} from "../../screens/records/failure.ts";
import {
  item,
  setupKinds,
  type Change,
  type Item,
  type Saved,
  type WhatToRead
} from "../../screens/records/records.ts";
import { list, readAs } from "../../screens/records/shape.ts";
import type { Core } from "./core.ts";
import type { Who } from "./who.ts";

type Row = Record<string, SqlStorageValue>;

/** Where each kind of setup record is kept. */
const TABLES: Readonly<
  Record<Exclude<keyof typeof setupKinds, "weekExceptions">, string>
> = {
  divisions: "division",
  groups: "group",
  timeBlocks: "timeBlock",
  locations: "location",
  activities: "activity",
  eligibilities: "eligibility",
  offTimes: "offTime",
  staffMembers: "staffMember",
  leaders: "leader",
  fixedActivities: "fixedActivity",
  recurringActivities: "recurringActivity",
  electiveSets: "electiveSet",
  offerings: "offering"
};

/** SQLite has no yes or no: these are kept as 1 and 0. */
const YES_OR_NO = new Set([
  "numberedDays",
  "shrinkShortWeek",
  "noDivision",
  "noWeeklyMax",
  "noGroupLimit",
  "sameDivisionOnly",
  "outdoor",
  "proposed",
  "noSeatLimit"
]);

/** How a day's cells are written now. An older format is read as it is; a newer one can't be. */
const FORMAT = 1;

function withYesOrNo(row: Row): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(row).map(([name, value]) => [
      name,
      YES_OR_NO.has(name) ? value === 1 : value
    ])
  );
}

function columns(names: readonly string[]): string {
  return names.map((name) => `"${name}"`).join(", ");
}

/** A column the tables hold only text in. */
function textIn(value: SqlStorageValue | undefined): string {
  return typeof value === "string" ? value : "";
}

/** JSON this file wrote, read back. */
function kept(value: SqlStorageValue | undefined): unknown {
  return typeof value === "string" ? JSON.parse(value) : null;
}

/** A day's row in its own cells; a day with no time blocks has none. */
function cellsOf(row: string, blocks: number): string[] {
  return blocks === 0 && row === "" ? [] : row.split(",");
}

/**
 * What a cell holds, as the core names it: "" Open, `A:swim`, or `^A:swim` carrying on. A damaged
 * row that carries on from nothing is Open there, as every screen reads it.
 */
function slotsOf(cells: readonly string[], items: readonly Item[]): string[] {
  let owner = "";
  return cells.map((cell) => {
    if (cell === "^") {
      return owner && `^${owner}`;
    }
    const held = items[Number(cell) - 1];
    owner = held === undefined ? "" : `${held.kind}:${held.id ?? held.name}`;
    return owner;
  });
}

/** Whether every cell names one of the day's items, or carries on from a cell that holds one. */
function readable(cells: readonly string[], items: number): boolean {
  return cells.every((cell, b) =>
    cell === "^" ? b > 0 && cells[b - 1] !== "" : Number(cell) <= items
  );
}

/** A kept day's row, and its items read. */
interface KeptDay {
  readonly row: Row;
  readonly items: Item[];
}

const itemsKept = list(item, Infinity);

function itemsOf(value: SqlStorageValue | undefined): Item[] {
  const items = readAs(itemsKept, kept(value));
  if ("failure" in items) {
    throw new Error("a kept day's items can't be read");
  }
  return items.answer;
}

export class CampWeeks {
  readonly #storage: DurableObjectStorage;
  readonly #core: Core;

  constructor(storage: DurableObjectStorage, core: Core) {
    this.#storage = storage;
    this.#core = core;
  }

  #rows(query: string, ...values: SqlStorageValue[]): Row[] {
    return this.#storage.sql.exec<Row>(query, ...values).toArray();
  }

  /** The week with its season's setup, from one moment: nothing else runs while it is read. */
  read({ season, program, week }: WhatToRead): Answer<object> {
    const [seasonRow] = this.#rows(
      `SELECT * FROM "season" WHERE "id" = ?`,
      season
    );
    const programs = this.#rows(
      `SELECT "id", "name", "days" FROM "program" WHERE "season" = ?`,
      season
    );
    const programRow = programs.find(({ id }) => id === program);
    const [weekRow] = this.#rows(
      `SELECT "id", "name", "startDate", "endDate" FROM "week" WHERE "season" = ? AND "id" = ?`,
      season,
      week
    );
    if (!seasonRow || !programRow || !weekRow) {
      return refused("noSuchWeek", { program, week });
    }
    if (programs.length > 1) {
      // Building without knowing which places they fill would double-book them, unsaid.
      return refused("otherProgramsNotReadYet", { program });
    }
    const [schedule] = this.#rows(
      `SELECT "revision", "option", "notes" FROM "schedule"
       WHERE "season" = ? AND "program" = ? AND "week" = ?`,
      season,
      program,
      week
    );
    if (!schedule) {
      return refused("weekNotStarted", { program, week });
    }
    const days = this.#days(season, program, week);
    if (days === null) {
      return refused("savedByNewerShoresh");
    }
    const { revision, ...seasonFields } = seasonRow;
    const setup = Object.entries(TABLES).map(([kind, table]) => [
      kind,
      this.#rows(
        `SELECT ${columns(setupKinds[kind as keyof typeof TABLES].fields)}
         FROM "${table}" WHERE "season" = ? ORDER BY "id"`,
        season
      ).map(withYesOrNo)
    ]);
    return {
      answer: {
        seen: `${textIn(revision)}.${textIn(schedule["revision"])}`,
        season: withYesOrNo(seasonFields),
        program: { ...programRow, days: kept(programRow["days"]) },
        week: weekRow,
        campWords: this.#rows(`SELECT * FROM "campWord" ORDER BY "term"`),
        ...(Object.fromEntries(setup) as object),
        weekExceptions: this.#rows(
          `SELECT ${columns(setupKinds.weekExceptions.fields)}
           FROM "weekException" WHERE "season" = ? AND "week" = ? ORDER BY "id"`,
          season,
          week
        ),
        schedule: {
          option: schedule["option"],
          notes: kept(schedule["notes"]),
          days: days.map((day) => ({
            date: day["date"],
            blocks: kept(day["blocks"]),
            groups: kept(day["groups"]),
            items: kept(day["items"]),
            rows: kept(day["rows"]),
            locks: kept(day["locks"])
          }))
        }
      }
    };
  }

  /** The week's days in order; null when a newer Shoresh wrote one in a way this can't read. */
  #days(season: string, program: string, week: string): Row[] | null {
    const days = this.#rows(
      `SELECT "date", "format", "blocks", "groups", "items", "rows", "locks"
       FROM "scheduleDay" WHERE "season" = ? AND "program" = ? AND "week" = ?
       ORDER BY "date"`,
      season,
      program,
      week
    );
    return days.some(({ format }) => Number(format) > FORMAT) ? null : days;
  }

  /** Saves a built week, or says why not with nothing written. */
  save(change: Change, who: Who): Answer<Saved> {
    // Anything thrown inside puts back every row it wrote.
    return this.#storage.transactionSync(() => this.#save(change, who));
  }

  #save(change: Change, who: Who): Answer<Saved> {
    const { season, program, week } = change;
    const about = { program, week };
    const [now] = this.#rows(
      `SELECT "season"."revision" AS "setup", "schedule"."revision" AS "week", "option", "notes"
       FROM "schedule" JOIN "season" ON "season"."id" = "schedule"."season"
       WHERE "season" = ? AND "program" = ? AND "week" = ?`,
      season,
      program,
      week
    );
    if (!now) {
      return refused("noSuchWeek", about);
    }
    const rows = this.#days(season, program, week);
    if (rows === null) {
      return refused("savedByNewerShoresh");
    }
    const days = rows.map((row) => ({
      row,
      items: itemsOf(row["items"])
    }));
    const names = new Map(
      this.#rows(
        `SELECT "id", "name" FROM "activity" WHERE "season" = ?`,
        season
      ).map(({ id, name }) => [id, textIn(name)])
    );
    // An activity is called what setup calls it, whatever was sent.
    const named = (items: readonly Item[]): Item[] =>
      items.map(({ kind, id, name }) => ({
        kind,
        id,
        name: (kind === "A" ? names.get(id) : undefined) ?? name
      }));
    const sent = change.days.map((day) => ({
      ...day,
      items: named(day.items)
    }));
    const written = sent.map(({ items, rows }) => ({
      items: JSON.stringify(items),
      rows: JSON.stringify(rows)
    }));
    const notes = change.notes === null ? null : JSON.stringify(change.notes);
    const [seenSetup, seenWeek] = change.seen.split(".");
    if (
      now["option"] === change.option &&
      now["notes"] === notes &&
      sent.length === days.length &&
      days.every(
        ({ row, items }, d) =>
          row["date"] === sent[d]?.date &&
          row["rows"] === written[d]?.rows &&
          JSON.stringify(named(items)) === written[d]?.items
      )
    ) {
      // The same save again, or someone else's that made the same week: no refusal (CORE-6.26).
      // It hands back the setup it was made from, never one its sender hasn't seen.
      return { answer: { seen: `${seenSetup ?? ""}.${textIn(now["week"])}` } };
    }
    if (seenWeek !== now["week"]) {
      return changedSince("weekChangedSince", about);
    }
    if (seenSetup !== now["setup"]) {
      return changedSince("setupChangedSince", about);
    }
    const problem = this.#problemWith(days, sent, names);
    if (problem !== null) {
      return problem;
    }
    const revision = crypto.randomUUID();
    this.#rows(
      `UPDATE "schedule" SET "revision" = ?, "option" = ?, "notes" = ?, "savedBy" = ?, "savedAt" = ?
       WHERE "season" = ? AND "program" = ? AND "week" = ?`,
      revision,
      change.option,
      notes,
      who.email,
      new Date().toISOString(),
      season,
      program,
      week
    );
    written.forEach(({ items, rows }, d) => {
      this.#rows(
        `UPDATE "scheduleDay" SET "format" = ?, "items" = ?, "rows" = ?
         WHERE "season" = ? AND "program" = ? AND "week" = ? AND "date" = ?`,
        FORMAT,
        items,
        rows,
        season,
        program,
        week,
        sent[d]?.date ?? ""
      );
    });
    return { answer: { seen: `${textIn(now["setup"])}.${revision}` } };
  }

  /**
   * What stops a week made from the camp's latest copy from being kept, or null. The core built it
   * from that same setup, so its rules aren't all checked again: only that it is this week's grid,
   * that it names what is there, and that what a person or setup put there stayed.
   */
  #problemWith(
    days: readonly KeptDay[],
    sent: Change["days"],
    activities: ReadonlyMap<SqlStorageValue | undefined, string>
  ): Answer<Saved> | null {
    if (
      sent.length !== days.length ||
      sent.some(({ date }, d) => date !== days[d]?.row["date"])
    ) {
      return refused("notThisWeek", { field: "days" });
    }
    for (const [d, { date, items, rows }] of sent.entries()) {
      const day = days[d];
      if (day === undefined) {
        throw new Error("the week has as many days as were sent");
      }
      // One no longer set up, or only noted from a file, may stay in a day that has it already.
      const unknown = items.find(
        ({ kind, id, name }) =>
          kind === "A" &&
          !activities.has(id ?? undefined) &&
          !day.items.some((was) => was.id === id && was.name === name)
      );
      if (unknown !== undefined) {
        return refused("notSetUp", { activity: unknown.id ?? unknown.name });
      }
      const groups = kept(day.row["groups"]) as { id: string }[];
      const blocks = kept(day.row["blocks"]) as { id: string }[];
      const before = kept(day.row["rows"]) as string[];
      const locks = kept(day.row["locks"]) as string[];
      if (rows.length !== groups.length) {
        return refused("notThisWeek", { field: `days[${String(d)}].rows` });
      }
      for (const [g, row] of rows.entries()) {
        const cells = cellsOf(row, blocks.length);
        if (cells.length !== blocks.length || !readable(cells, items.length)) {
          return refused("notThisWeek", {
            field: `days[${String(d)}].rows[${String(g)}]`
          });
        }
        const was = slotsOf(cellsOf(before[g] ?? "", blocks.length), day.items);
        const now = slotsOf(cells, items);
        const at = (b: number): Record<string, string> => ({
          day: date,
          group: groups[g]?.id ?? "",
          timeBlock: blocks[b]?.id ?? ""
        });
        const locked = this.#lockedCell(was, now, locks[g] ?? "");
        if (locked !== null) {
          return refused("cellLocked", at(locked));
        }
        // Only setup and people place anything but an activity.
        const moved = now.findIndex(
          (slot, b) =>
            slot !== was[b] &&
            ![slot, was[b]].every((one) => /^(?:\^?A:|$)/.test(one ?? ""))
        );
        if (moved !== -1) {
          return refused("staysWhereItIs", at(moved));
        }
      }
    }
    return null;
  }

  /** The first locked cell the change would alter: the core's one lock gate (LOCK-4.13). */
  #lockedCell(was: string[], now: string[], locks: string): number | null {
    if (!locks.includes("1")) {
      return null;
    }
    const { kind, json } = this.#core.ask(
      new TextEncoder().encode(
        JSON.stringify({ call: "lockGate", was, now, locked: locks.split(",") })
      )
    );
    const reply = JSON.parse(new TextDecoder().decode(json)) as {
      answer: { kept: number | null };
    };
    if (kind !== "answer") {
      throw new Error("the core refused the lock gate's question");
    }
    return reply.answer.kept;
  }
}
