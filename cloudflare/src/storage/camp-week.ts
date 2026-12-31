/**
 * One program's week in the camp's tables: read whole, and a change to it saved all or none
 * (migrations.ts has the tables; screens/records/ the shapes and what every adapter keeps to).
 */
import {
  changedSince,
  refused,
  type Answer
} from "../../../screens/records/failure.ts";
import {
  lockedAt,
  lockGateRequest,
  savedByHand,
  seenAfter,
  type ChangedRow
} from "../../../screens/records/edited.ts";
import {
  item,
  setupKinds,
  type Change,
  type Day,
  type HandEdit,
  type Item,
  type LockChange,
  type Notes,
  type Saved,
  type WhatToRead
} from "../../../screens/records/records.ts";
import {
  otherProgramsIn,
  otherProgramsRequest,
  type OtherProgramUse
} from "../../../screens/records/other-programs.ts";
import { PROGRAMS_OWN } from "../../../screens/records/rows-of-program.ts";
import { list, readAs } from "../../../screens/records/shape.ts";
import {
  builtRows,
  hasLock,
  named as namedItems,
  staysIn
} from "../../../screens/records/week-checks.ts";
import { replacedIn } from "../../../screens/setup/special-items.ts";
import type { Core } from "../core/core.ts";
import type { Person } from "../access/people.ts";

export type Row = Record<string, SqlStorageValue>;

/** Where each kind of setup record is kept. */
export const TABLES: Readonly<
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

/** The newest way a day's cells are written. An older one is read as it is; a newer one can't be. */
const FORMAT = 2;

/**
 * How a day with these marks is written: as it always was, unless a cell was changed by hand. Shoresh
 * from before that would build over such a cell, so it is told that it can't read the day.
 */
export const formatOf = (locks: readonly string[]): number =>
  locks.some((row) => /[23]/.test(row)) ? FORMAT : 1;

export function withYesOrNo(row: Row): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(row).map(([name, value]) => [
      name,
      YES_OR_NO.has(name) ? value === 1 : value
    ])
  );
}

export function columns(names: readonly string[]): string {
  return names.map((name) => `"${name}"`).join(", ");
}

/** A column the tables hold only text in. */
export function textIn(value: SqlStorageValue | undefined): string {
  return typeof value === "string" ? value : "";
}

/** JSON this file wrote, read back. */
export function kept(value: SqlStorageValue | undefined): unknown {
  return typeof value === "string" ? JSON.parse(value) : null;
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

const itemsKept = list(item, Infinity);

/** The most bytes the items of the days one change writes may take, as they are kept: far over any camp's. */
export const MOST_KEPT = 6_000_000;

/** The first day at which they pass it, or -1. Added up one by one: written out whole they may not fit in memory. */
function tooBigFrom(days: readonly Pick<Day, "items">[]): number {
  const bytes = new TextEncoder();
  let kept = 0;
  return days.findIndex(({ items }) =>
    items.some((one) => {
      kept += bytes.encode(JSON.stringify(one)).byteLength + 1;
      return kept > MOST_KEPT;
    })
  );
}

function itemsOf(value: SqlStorageValue | undefined): Item[] {
  const items = readAs(itemsKept, kept(value));
  if ("failure" in items) {
    throw new Error("a kept day's items can't be read");
  }
  return items.answer;
}

/** What a season's other programs are asked about with (camp-setup.ts reads it). */
type SetupOf = (season: string) => Parameters<typeof otherProgramsRequest>[0];

/** The rest of a kind's WHERE: a program's own rows only, where it has its own (rows-of-program.ts). */
function ofProgram(kind: string): string {
  if (kind === "groups") {
    return ` AND "division" IN
           (SELECT "id" FROM "division" WHERE "season" = "group"."season" AND "program" = ?)`;
  }
  return PROGRAMS_OWN.some((own) => own === kind) ? ` AND "program" = ?` : "";
}

export class CampWeeks {
  readonly #storage: DurableObjectStorage;
  readonly #core: Core;
  readonly #setupOf: SetupOf;

  constructor(storage: DurableObjectStorage, core: Core, setupOf: SetupOf) {
    this.#storage = storage;
    this.#core = core;
    this.#setupOf = setupOf;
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
         FROM "${table}" WHERE "season" = ?${ofProgram(kind)} ORDER BY "id"`,
        season,
        ...(ofProgram(kind) === "" ? [] : [program])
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
        replacedDates: replacedIn(
          weekRow as unknown as Parameters<typeof replacedIn>[0],
          this.#rows(
            `SELECT "week", "day", "specialDay" FROM "specialDate"
             WHERE "season" = ? AND "week" = ? AND "specialDay" IS NOT NULL`,
            season,
            week
          ) as unknown as Parameters<typeof replacedIn>[1]
        ).map(({ date }) => date),
        otherPrograms:
          programs.length > 1 ? this.#otherPrograms(season, program, week) : [],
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

  /** This camp publishes nothing yet, so another program is where setup puts it (PROG-4.3). */
  #otherPrograms(
    season: string,
    program: string,
    week: string
  ): OtherProgramUse[] {
    const request = otherProgramsRequest(
      this.#setupOf(season),
      { program, week },
      []
    );
    return request === null
      ? []
      : otherProgramsIn(
          JSON.parse(
            new TextDecoder().decode(
              this.#core.ask(new TextEncoder().encode(request)).json
            )
          ) as Answer<unknown>
        );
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
    if (change.what === "handEdit" || change.what === "locks") {
      return this.#byHand(change, person, now, days);
    }
    const names = new Map(
      this.#rows(
        `SELECT "id", "name" FROM "activity" WHERE "season" = ?`,
        season
      ).map(({ id, name }) => [id, textIn(name)])
    );
    // An activity is called what setup calls it, whatever was sent.
    const named = (items: readonly Item[]): Item[] => namedItems(items, names);
    const sent = change.days.map((day) => ({
      ...day,
      items: named(day.items)
    }));
    const big = tooBigFrom(sent);
    if (big !== -1) {
      return refused("requestTooBig", { field: `days[${String(big)}].items` });
    }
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
      return {
        answer: { seen: change.seen, marksFound: [], nothingWritten: true }
      };
    }
    if (seenWeek !== now["week"]) {
      return changedSince("weekChangedSince", about);
    }
    if (seenSetup !== now["setup"]) {
      return changedSince("setupChangedSince", about);
    }
    const made = builtRows(
      days.map(dayOf),
      sent,
      change.notes,
      names,
      change.what
    );
    if ("failure" in made) {
      return made;
    }
    for (const row of made.rows) {
      const stays = staysIn(row, this.#keptIn(row));
      if (stays !== null) {
        return stays;
      }
    }
    const revision = this.#newRevision(change, person, change.option, notes);
    written.forEach(({ items, rows }, d) => {
      this.#rows(
        `UPDATE "scheduleDay" SET "format" = ?, "items" = ?, "rows" = ?
         WHERE "season" = ? AND "program" = ? AND "week" = ? AND "date" = ?`,
        formatOf(days[d] === undefined ? [] : dayOf(days[d]).locks),
        items,
        rows,
        season,
        program,
        week,
        sent[d]?.date ?? ""
      );
    });
    return {
      answer: {
        seen: `${textIn(now["setup"])}.${revision}`,
        marksFound: [],
        nothingWritten: false
      }
    };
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
        this.#setupName(change, kind, id)
    };
    const made = savedByHand(was, change);
    if ("failure" in made) {
      return made;
    }
    for (const row of made.gate) {
      const cell = this.#keptIn(row);
      if (cell !== null) {
        return lockedAt(row, cell);
      }
    }
    if (made.days === was.days) {
      return { answer: { seen, marksFound: [], nothingWritten: true } };
    }
    const changed = made.days.filter((day, d) => day !== was.days[d]);
    if (tooBigFrom(changed) !== -1) {
      return refused("requestTooBig", { field: "runs" });
    }
    const revision = this.#newRevision(
      change,
      person,
      option,
      made.notes && JSON.stringify(made.notes)
    );
    for (const { date, items, rows, locks } of changed) {
      this.#rows(
        `UPDATE "scheduleDay" SET "format" = ?, "items" = ?, "rows" = ?, "locks" = ?
         WHERE "season" = ? AND "program" = ? AND "week" = ? AND "date" = ?`,
        formatOf(locks),
        JSON.stringify(items),
        JSON.stringify(rows),
        JSON.stringify(locks),
        season,
        program,
        week,
        date
      );
    }
    return {
      answer: {
        seen: seenAfter(was, seen, revision),
        marksFound: [...made.marksFound],
        nothingWritten: false
      }
    };
  }

  /** What setup calls one of the kinds a person places or moves, or undefined. */
  #setupName(
    { season, program }: Change,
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
            `SELECT "name" FROM "${table}" WHERE "season" = ? AND "id" = ?${"FR".includes(kind) ? ` AND "program" = ?` : ""}`,
            season,
            id,
            ...("FR".includes(kind) ? [program] : [])
          );
    return row && textIn(row["name"]);
  }

  /** The cell of a row that the core's one lock gate says stays, or null (LOCK-4.13). */
  #keptIn(row: ChangedRow): number | null {
    if (!hasLock(row)) {
      return null;
    }
    const { kind, json } = this.#core.ask(
      new TextEncoder().encode(lockGateRequest(row))
    );
    if (kind !== "answer") {
      throw new Error("the core refused the lock gate's question");
    }
    const { answer } = JSON.parse(new TextDecoder().decode(json)) as {
      answer: { kept: number | null };
    };
    return answer.kept;
  }
}
