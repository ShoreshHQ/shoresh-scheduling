/**
 * One program's week in the camp's tables: read whole, and a change to it saved all or none
 * (migrations.ts has the tables; screens/records/ the shapes and what every adapter keeps to).
 */
import {
  changedSince,
  refused,
  type Answer
} from "../../screens/records/failure.ts";
import {
  lockedAt,
  lockGateRequest,
  savedByHand,
  seenAfter
} from "../../screens/records/edited.ts";
import {
  item,
  setupKinds,
  type BuiltWeekSave,
  type Change,
  type Day,
  type HandEdit,
  type Item,
  type LockChange,
  type Notes,
  type Saved,
  type WhatToRead
} from "../../screens/records/records.ts";
import { list, readAs } from "../../screens/records/shape.ts";
import type { Core } from "./core.ts";
import type { Person } from "./people.ts";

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
 * What an item is, for telling one from another. An activity set up is its id, called what setup
 * calls it; anything else, set up or only noted from a file, is its id and its name.
 */
function nameOf({ kind, id, name }: Item): string {
  return `${kind}:${JSON.stringify(kind === "A" && id !== null ? [id] : [id, name])}`;
}

/**
 * What a cell holds, as the core's lock gate compares them: "" Open, an item, or `^` and the item
 * it carries on. A damaged row that carries on from nothing is Open there, as every screen reads it.
 */
function slotsOf(cells: readonly string[], items: readonly Item[]): string[] {
  let owner = "";
  return cells.map((cell) => {
    if (cell === "^") {
      return owner && `^${owner}`;
    }
    const held = items[Number(cell) - 1];
    owner = held === undefined ? "" : nameOf(held);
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

/** A kept day as every screen reads it. */
function dayOf({ row, items }: KeptDay): Day {
  return {
    date: textIn(row["date"]),
    blocks: kept(row["blocks"]) as Day["blocks"],
    groups: kept(row["groups"]) as Day["groups"],
    items,
    rows: kept(row["rows"]) as Day["rows"],
    locks: kept(row["locks"]) as Day["locks"]
  };
}

/** The ids of a kept day's groups or time blocks. */
function idsOf(value: SqlStorageValue | undefined): Set<string> {
  return new Set((kept(value) as { id: string }[]).map(({ id }) => id));
}

/** The first note that isn't about this week's cells or the camp's activities, or null. */
function problemWithNotes(
  notes: BuiltWeekSave["notes"],
  days: readonly KeptDay[],
  activities: ReadonlyMap<SqlStorageValue | undefined, string>
): Answer<Saved> | null {
  const cells = new Map(
    days.map(({ row }) => [
      row["date"],
      { groups: idsOf(row["groups"]), blocks: idsOf(row["blocks"]) }
    ])
  );
  const wrong = (notes?.open ?? []).findIndex(
    ([date, group, block, , shortGroup = group, shortActivity]) => {
      const day = cells.get(date);
      return !(
        day?.groups.has(group) === true &&
        day.blocks.has(block) &&
        day.groups.has(shortGroup) &&
        (shortActivity === undefined || activities.has(shortActivity))
      );
    }
  );
  return wrong === -1
    ? null
    : refused("notThisWeek", { field: `notes.open[${String(wrong)}]` });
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
      return refused("savedByNewerVersion");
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

  /**
   * Saves a change, or says why not with nothing written. `person` is who saves it: sign-in has checked
   * them, and that they may.
   */
  save(change: Change, person: Person): Answer<Saved> {
    // Anything thrown inside puts back every row it wrote.
    return this.#storage.transactionSync(() => this.#save(change, person));
  }

  #save(change: Change, person: Person): Answer<Saved> {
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
      return refused("savedByNewerVersion");
    }
    const days = rows.map((row) => ({
      row,
      items: itemsOf(row["items"])
    }));
    if (change.what !== "builtWeek") {
      return this.#byHand(change, person, now, days);
    }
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
    // Made from the camp as it is now, a new name is a change to save. Sent again after an activity
    // was renamed, it is still the same save.
    const isCurrent = seenSetup === now["setup"] && seenWeek === now["week"];
    if (
      now["option"] === change.option &&
      now["notes"] === notes &&
      sent.length === days.length &&
      days.every(
        ({ row, items }, d) =>
          row["date"] === sent[d]?.date &&
          row["rows"] === written[d]?.rows &&
          JSON.stringify(isCurrent ? items : named(items)) === written[d]?.items
      )
    ) {
      // The same save again, or someone else's that made the same week: no refusal (CORE-6.26). Its
      // sender's own `seen` goes back: a person may have locked cells of it since, and what they
      // haven't read is never passed off as read (LOCK-4.4).
      return { answer: { seen: change.seen } };
    }
    if (seenWeek !== now["week"]) {
      return changedSince("weekChangedSince", about);
    }
    if (seenSetup !== now["setup"]) {
      return changedSince("setupChangedSince", about);
    }
    const problem =
      this.#problemWith(days, sent, names) ??
      problemWithNotes(change.notes, days, names);
    if (problem !== null) {
      return problem;
    }
    const revision = this.#newRevision(change, person, change.option, notes);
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

  /** The schedule's own row, saved by this person now; gives its new revision. */
  #newRevision(
    { season, program, week }: Change,
    person: Person,
    option: SqlStorageValue,
    notes: SqlStorageValue
  ): string {
    const revision = crypto.randomUUID();
    this.#rows(
      `UPDATE "schedule" SET "revision" = ?, "option" = ?, "notes" = ?, "savedBy" = ?, "savedAt" = ?
       WHERE "season" = ? AND "program" = ? AND "week" = ?`,
      revision,
      option,
      notes,
      person.email,
      new Date().toISOString(),
      season,
      program,
      week
    );
    return revision;
  }

  /** A person's own change to the week as it is now (screens/records/edited.ts says what it makes). */
  #byHand(
    change: HandEdit | LockChange,
    person: Person,
    now: Row,
    kepts: readonly KeptDay[]
  ): Answer<Saved> {
    const { season, program, week, seen } = change;
    const { option = null } = now;
    const was = {
      days: kepts.map(dayOf),
      option: option === null ? null : Number(option),
      notes: kept(now["notes"]) as Notes | null,
      setup: textIn(now["setup"]),
      revision: textIn(now["week"]),
      setupName: (kind: Item["kind"], id: string) =>
        this.#setupName(season, kind, id)
    };
    const made = savedByHand(was, change);
    if ("failure" in made) {
      return made;
    }
    for (const row of made.gate) {
      const cell = this.#keptCell(lockGateRequest(row));
      if (cell !== null) {
        return lockedAt(row, cell);
      }
    }
    if (made.days === was.days) {
      return { answer: { seen } };
    }
    const revision = this.#newRevision(
      change,
      person,
      option,
      made.notes && JSON.stringify(made.notes)
    );
    for (const { date, items, rows, locks } of made.days.filter(
      (day, d) => day !== was.days[d]
    )) {
      this.#rows(
        `UPDATE "scheduleDay" SET "format" = ?, "items" = ?, "rows" = ?, "locks" = ?
         WHERE "season" = ? AND "program" = ? AND "week" = ? AND "date" = ?`,
        FORMAT,
        JSON.stringify(items),
        JSON.stringify(rows),
        JSON.stringify(locks),
        season,
        program,
        week,
        date
      );
    }
    return { answer: { seen: seenAfter(was, seen, revision) } };
  }

  /** What setup calls one of the kinds a person places or moves, or undefined. */
  #setupName(
    season: string,
    kind: Item["kind"],
    id: string
  ): string | undefined {
    const tables: Partial<Record<Item["kind"], string>> = {
      A: TABLES.activities,
      F: TABLES.fixedActivities,
      R: TABLES.recurringActivities,
      E: TABLES.electiveSets
    };
    const table = tables[kind];
    const [row] =
      table === undefined
        ? []
        : this.#rows(
            `SELECT "name" FROM "${table}" WHERE "season" = ? AND "id" = ?`,
            season,
            id
          );
    return row && textIn(row["name"]);
  }

  /**
   * What stops a week made from the camp's latest copy from being kept, or null. The core built it
   * from that same setup, so its rules aren't all checked again: only that it is this week's grid,
   * that it names what is there, and that what a person or setup put there stayed.
   */
  #problemWith(
    days: readonly KeptDay[],
    sent: BuiltWeekSave["days"],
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
      const used = new Set<string>();
      for (const [g, row] of rows.entries()) {
        const cells = cellsOf(row, blocks.length);
        if (cells.length !== blocks.length || !readable(cells, items.length)) {
          return refused("notThisWeek", {
            field: `days[${String(d)}].rows[${String(g)}]`
          });
        }
        cells.forEach((cell) => used.add(cell));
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
      // Every cell's was checked above, so only one in no cell could be made up.
      const unused = items.findIndex(
        ({ kind }, i) => kind !== "A" && !used.has(String(i + 1))
      );
      if (unused !== -1) {
        return refused("notThisWeek", {
          field: `days[${String(d)}].items[${String(unused)}]`
        });
      }
    }
    return null;
  }

  /** The first locked cell the change would alter: the core's one lock gate (LOCK-4.13). */
  #lockedCell(was: string[], now: string[], locks: string): number | null {
    return locks.includes("1")
      ? this.#keptCell(
          JSON.stringify({
            call: "lockGate",
            was,
            now,
            locked: locks.split(",")
          })
        )
      : null;
  }

  #keptCell(request: string): number | null {
    const { kind, json } = this.#core.ask(new TextEncoder().encode(request));
    const reply = JSON.parse(new TextDecoder().decode(json)) as {
      answer: { kept: number | null };
    };
    if (kind !== "answer") {
      throw new Error("the core refused the lock gate's question");
    }
    return reply.answer.kept;
  }
}
