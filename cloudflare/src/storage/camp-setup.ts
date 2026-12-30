/**
 * A camp's setup in its own tables (migrations.ts), for the one place setup is read and saved
 * (screens/records/setup-store.ts). Nothing here decides anything.
 *
 * Rows are written a kind at a time from one JSON text, so a season's worth is a few statements
 * whatever its size, and none meets SQLite's limit on values. What a row points at is written before
 * it, and taken out after it, so every statement leaves every link whole.
 */
import type { Core } from "../core/core.ts";
import {
  columns,
  formatOf,
  kept,
  TABLES,
  textIn,
  withYesOrNo,
  type Row
} from "./camp-week.ts";
import type { Person } from "../access/people.ts";
import type { Answer } from "../../../screens/records/failure.ts";
import { OTHER_PROGRAM_KINDS } from "../../../screens/records/other-programs.ts";
import {
  LIST_KINDS,
  rowKinds,
  type Kind,
  type SeasonSetup,
  type SetupSaved
} from "../../../screens/records/setup.ts";
import {
  type KeptSchedule,
  type SetupKept,
  type SetupWrite
} from "../../../screens/records/setup-store.ts";
import {
  setupWordsIn,
  setupWordsRequest,
  type CampWordsNow,
  type SetupWordsAnswer
} from "../../../screens/records/setup-words.ts";

interface Table {
  readonly table: string;
  /** The columns a row is found by; the last is its own id. */
  readonly key: readonly string[];
}

const OTHER_TABLES: Readonly<Partial<Record<Kind, Table>>> = {
  campWords: { table: "campWord", key: ["term"] },
  programs: { table: "program", key: ["season", "id"] },
  weeks: { table: "week", key: ["season", "id"] },
  whoRows: { table: "whoRow", key: ["season", "id"] },
  weekExceptions: { table: "weekException", key: ["season", "week", "id"] },
  specialDays: { table: "specialDay", key: ["season", "id"] },
  specialEvents: { table: "specialEvent", key: ["season", "id"] },
  specialDates: { table: "specialDate", key: ["season", "id"] }
};

/** The fields kept as their own JSON text. */
const AS_JSON = ["days", "plan"] as const;

function tableOf(kind: Kind): Table {
  return (
    OTHER_TABLES[kind] ?? {
      table: TABLES[kind as keyof typeof TABLES],
      key: ["season", "id"]
    }
  );
}

/** The core's reply to one request, asked in the Worker that keeps the camp. */
export const askIn =
  (core: Core) =>
  (request: string): Answer<unknown> =>
    JSON.parse(
      new TextDecoder().decode(core.ask(new TextEncoder().encode(request)).json)
    ) as Answer<unknown>;

/** The core's words for a camp. */
export function campWordsNow(
  ask: (request: string) => Answer<unknown>,
  campWords: SeasonSetup["campWords"]
): CampWordsNow {
  const reply = ask(setupWordsRequest(campWords));
  if ("failure" in reply) {
    throw new Error("the core refused the camp's words");
  }
  return setupWordsIn(campWords, reply.answer as SetupWordsAnswer, ask);
}

/** Every row of a kind the season has, in order of its key. */
function listIn(
  storage: DurableObjectStorage,
  kind: Kind,
  season: string
): Record<string, unknown>[] {
  const { table, key } = tableOf(kind);
  const isCamps = kind === "campWords";
  const rows = storage.sql
    .exec<Row>(
      `SELECT ${columns(rowKinds[kind].fields)} FROM "${table}"
       ${isCamps ? "" : `WHERE "season" = ?`} ORDER BY "${key.at(-1) ?? ""}"`,
      ...(isCamps ? [] : [season])
    )
    .toArray()
    .map(withYesOrNo);
  const asJson = AS_JSON.filter((name) => rowKinds[kind].fields.includes(name));
  return rows.map((row) => ({
    ...row,
    ...Object.fromEntries(
      asJson.map((name) => [name, kept(row[name] as SqlStorageValue)])
    )
  }));
}

/** What a week asks of its season's other programs (camp-week.ts). */
export const forOtherPrograms =
  (storage: DurableObjectStorage) =>
  (season: string): Pick<SeasonSetup, (typeof OTHER_PROGRAM_KINDS)[number]> =>
    // The tables hold only what `rowKinds` read.
    Object.fromEntries(
      OTHER_PROGRAM_KINDS.map((kind) => [kind, listIn(storage, kind, season)])
    ) as unknown as ReturnType<ReturnType<typeof forOtherPrograms>>;

export class CampSetupRows implements SetupKept {
  readonly #storage: DurableObjectStorage;
  readonly #person: Person;

  /** `person` is who asks: sign-in has checked them, and that they may. */
  constructor(storage: DurableObjectStorage, person: Person) {
    this.#storage = storage;
    this.#person = person;
  }

  #rows(query: string, ...values: SqlStorageValue[]): Row[] {
    return this.#storage.sql.exec<Row>(query, ...values).toArray();
  }

  // Anything thrown inside puts back every row it wrote.
  readonly atOnce = <T>(work: () => T): T =>
    this.#storage.transactionSync(work);

  readonly season = (id: string): ReturnType<SetupKept["season"]> => {
    const [found] = this.#rows(`SELECT * FROM "season" WHERE "id" = ?`, id);
    if (found === undefined) {
      return null;
    }
    const { revision, ...season } = found;
    // The tables hold only what `rowKinds` read.
    const setup = {
      season: withYesOrNo(season),
      ...Object.fromEntries(
        LIST_KINDS.map((kind) => [kind, listIn(this.#storage, kind, id)])
      )
    } as unknown as SeasonSetup;
    return { setup, revision: textIn(revision) };
  };

  readonly campWords = (): SeasonSetup["campWords"] =>
    listIn(
      this.#storage,
      "campWords",
      ""
    ) as unknown as SeasonSetup["campWords"];

  readonly otherSeasons = (id: string): string[] =>
    this.#rows(`SELECT "name" FROM "season" WHERE "id" <> ?`, id).map(
      ({ name }) => textIn(name)
    );

  readonly schedules = (season: string): readonly KeptSchedule[] => {
    const days = Map.groupBy(
      this.#rows(
        `SELECT "program", "week", "date", "groups", "items"
         FROM "scheduleDay" WHERE "season" = ?`,
        season
      ),
      ({ program, week }) => JSON.stringify([program, week])
    );
    return this.#rows(
      `SELECT "program", "week" FROM "schedule" WHERE "season" = ?`,
      season
    ).map(({ program, week }) => ({
      program: textIn(program),
      week: textIn(week),
      days: (days.get(JSON.stringify([program, week])) ?? []).map((day) => ({
        date: textIn(day["date"]),
        groups: kept(day["groups"]) as KeptSchedule["days"][number]["groups"],
        items: kept(day["items"]) as KeptSchedule["days"][number]["items"]
      }))
    }));
  };

  readonly savedFrom = (
    season: string,
    from: string
  ): { print: string; answer: SetupSaved } | null => {
    const [found] = this.#rows(
      `SELECT "print", "answer" FROM "setupSave" WHERE "season" = ? AND "from" = ?`,
      season,
      from
    );
    return found === undefined
      ? null
      : {
          print: textIn(found["print"]),
          answer: kept(found["answer"]) as SetupSaved
        };
  };

  readonly write = (save: SetupWrite): void => {
    const { season, next, written, from, to, print, answer } = save;
    if (next !== null) {
      this.#rows(
        `INSERT INTO "season" (${columns(rowKinds.seasons.fields)}, "revision")
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT ("id") DO UPDATE SET ${this.#asSent([...rowKinds.seasons.fields.slice(1), "revision"])}`,
        next.season.id,
        next.season.name,
        next.season.startDate,
        next.season.endDate,
        Number(next.season.numberedDays),
        Number(next.season.shrinkShortWeek),
        to
      );
    }
    for (const kind of LIST_KINDS) {
      if (written[kind].put.length > 0) {
        this.#put(kind, season, written[kind].put);
      }
    }
    for (const column of ["program", "week"] as const) {
      const { gone } = written[`${column}s`];
      if (gone.length > 0) {
        // Its days go with it.
        this.#rows(
          `DELETE FROM "schedule" WHERE "season" = ?
           AND "${column}" IN (SELECT "value" FROM json_each(?))`,
          season,
          JSON.stringify(gone)
        );
      }
    }
    for (const kind of LIST_KINDS.toReversed()) {
      if (written[kind].gone.length > 0) {
        this.#takeOut(kind, season, written[kind].gone);
      }
    }
    if (next === null) {
      this.#rows(`DELETE FROM "season" WHERE "id" = ?`, season);
    }
    const words = written.campWords;
    if (words.put.length + words.gone.length > 0) {
      this.#rows(
        `UPDATE "season" SET "revision" = ? WHERE "id" <> ?`,
        to,
        season
      );
    }
    this.#rows(
      `INSERT INTO "setupSave" ("season", "from", "print", "answer", "savedBy", "savedAt")
       VALUES (?, ?, ?, ?, ?, ?)`,
      season,
      from,
      print,
      JSON.stringify(answer),
      this.#person.email,
      new Date().toISOString()
    );
  };

  #asSent(names: readonly string[]): string {
    return names.map((name) => `"${name}" = excluded."${name}"`).join(", ");
  }

  #put(kind: Kind, season: string, rows: readonly object[]): void {
    const { table, key } = tableOf(kind);
    const { fields } = rowKinds[kind];
    const inSeason = key.includes("season");
    // JSON's true and false come out as 1 and 0, and a list as its own JSON text.
    this.#rows(
      `INSERT INTO "${table}" (${inSeason ? `"season", ` : ""}${columns(fields)})
       SELECT ${inSeason ? "?1, " : ""}${fields.map((name) => `json_extract("value", '$.${name}')`).join(", ")}
       FROM json_each(${inSeason ? "?2" : "?1"}) WHERE true
       ON CONFLICT (${columns(key)}) DO UPDATE SET ${this.#asSent(fields.filter((name) => !key.includes(name)))}`,
      ...(inSeason ? [season] : []),
      JSON.stringify(rows)
    );
  }

  #takeOut(kind: Kind, season: string, keys: readonly string[]): void {
    const { table, key } = tableOf(kind);
    const inSeason = key.includes("season");
    this.#rows(
      `DELETE FROM "${table}" WHERE ${inSeason ? `"season" = ?1 AND ` : ""}"${key.at(-1) ?? ""}"
       IN (SELECT "value" FROM json_each(${inSeason ? "?2" : "?1"}))`,
      ...(inSeason ? [season] : []),
      JSON.stringify(keys)
    );
  }

  readonly start: SetupKept["start"] = ({ season, program, week }, days) => {
    this.#rows(
      `INSERT INTO "schedule" ("season", "program", "week", "revision", "savedBy", "savedAt")
       VALUES (?, ?, ?, ?, ?, ?)`,
      season,
      program,
      week,
      crypto.randomUUID(),
      this.#person.email,
      new Date().toISOString()
    );
    for (const { date, blocks, groups, items, rows, locks } of days) {
      this.#rows(
        `INSERT INTO "scheduleDay" ("season", "program", "week", "date", "format",
           "blocks", "groups", "items", "rows", "locks")
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        season,
        program,
        week,
        date,
        formatOf(locks),
        JSON.stringify(blocks),
        JSON.stringify(groups),
        JSON.stringify(items),
        JSON.stringify(rows),
        JSON.stringify(locks)
      );
    }
  };
}
