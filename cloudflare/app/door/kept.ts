/**
 * What this tab keeps of a camp: the camp itself (`KeptCamp`, once anything in it is changed) and
 * every family's own rows, as one text written whole. So whatever one call changes is kept together
 * or not at all, and it stays across a reload and goes when the tab closes.
 */
import {
  campWord,
  day,
  MANY,
  MOST_DAYS,
  notes
} from "../../../screens/records/records.ts";
import type { KeptCamp } from "../../../screens/records/setup-in-memory.ts";
import { seasonSetup, setupSaved } from "../../../screens/records/setup.ts";
import {
  id,
  list,
  orNull,
  readAs,
  record,
  text,
  typed,
  whole,
  type Shape
} from "../../../screens/records/shape.ts";
import { refusalFromServer, type FromServer } from "./errors.ts";
import { shapeOf, type KeptKind } from "./kept-kinds.ts";

/** A row of a family's own. */
export interface KeptRow {
  readonly kind: KeptKind;
  readonly id: string;
  /** The row whole, as it is now; null once it is deleted. */
  readonly row: object | null;
}

const revision = text(100);
/** A camp's own file is one too (app/camps.ts). */
export const keptCamp: Shape<KeptCamp> = record({
  format: (value: unknown, at: string) => whole(1, 1)(value, at) as 1,
  campWords: list(campWord, MANY),
  seasons: list(record({ setup: seasonSetup, revision }), 1000),
  schedules: list(
    record({
      season: id,
      program: id,
      week: id,
      rev: whole(0, 1_000_000_000),
      option: orNull(whole(1, 9999)),
      notes: orNull(notes),
      days: list(day, MOST_DAYS)
    }),
    MANY
  ),
  saves: list(
    // A new season is made from no revision.
    record({ season: id, from: typed, print: revision, answer: setupSaved }),
    MANY
  )
});

/** What is wrong with a row, or null: checked as it is kept, never first as it is read. */
function whatIsWrong({ kind, id, row }: KeptRow): string | null {
  const shape = shapeOf(kind);
  if (shape === undefined) {
    return "no such kind (kept-kinds.ts)";
  }
  if (row === null) {
    return null;
  }
  const read = readAs(shape, row);
  if ("failure" in read) {
    return JSON.stringify(read.failure);
  }
  return read.answer.id === id ? null : `its id is ${read.answer.id}`;
}

const keyOf = ({ kind, id }: KeptRow): string => `${kind} ${id}`;

const keptRow: Shape<KeptRow> = (value, at) => {
  const one = record({
    kind: text(100),
    id,
    row: (row: unknown) => row
  })(value, at);
  if (typeof one.row !== "object" || whatIsWrong(one as KeptRow) !== null) {
    // Refused as any other row that can't be read.
    id(null, at);
  }
  return one as KeptRow;
};
const keptText = record({
  camp: orNull(keptCamp),
  rows: list(keptRow, MANY)
});

/**
 * The tab is full, which it is only once it has kept something, or keeps nothing: known, so never
 * "can't tell whether".
 */
const notKept = (isFull: boolean): FromServer =>
  refusalFromServer(
    isFull
      ? "This browser didn't keep it. Delete old versions to make room."
      : "This browser didn't keep it. A private window may keep nothing."
  );

export class KeptInTab {
  readonly #tab: Storage;
  readonly #where: string;
  readonly #follows: (
    camp: KeptCamp | null,
    rows: readonly KeptRow[]
  ) => readonly KeptRow[];
  #camp: KeptCamp | null = null;
  #rows: ReadonlyMap<string, KeptRow> = new Map();
  /**
   * Whether what was kept couldn't be read as this page opened. None of it is used then, since one
   * wrong row would stop every screen, and it is taken away, so that this is so only once.
   */
  readonly isLost: boolean;

  /** `follows`: the rows that change because of what is kept, given all there would then be. */
  constructor(
    tab: Storage,
    where: string,
    follows: (
      camp: KeptCamp | null,
      rows: readonly KeptRow[]
    ) => readonly KeptRow[]
  ) {
    this.#tab = tab;
    this.#where = where;
    this.#follows = follows;
    this.isLost = !this.#read();
  }

  /** Null until anything in the camp is changed: it is then as its file has it. */
  get camp(): KeptCamp | null {
    return this.#camp;
  }

  get rows(): readonly KeptRow[] {
    return [...this.#rows.values()];
  }

  /**
   * Keeps the camp and these rows, added, changed or deleted. When a row isn't of its
   * kind's shape, or the tab can't keep it all, it refuses as Apex would and nothing has changed.
   */
  keep(camp: KeptCamp | null, changed: readonly KeptRow[]): void {
    for (const one of changed) {
      const wrong = whatIsWrong(one);
      if (wrong !== null) {
        console.error(`Not kept: ${keyOf(one)}: ${wrong}`);
        throw refusalFromServer(
          "That didn't work, and nothing was changed.",
          `${keyOf(one)}: ${wrong}`
        );
      }
    }
    const rows = new Map(this.#rows);
    for (const one of changed) {
      rows.set(keyOf(one), one);
    }
    for (const one of this.#follows(camp, [...rows.values()])) {
      rows.set(keyOf(one), one);
    }
    try {
      this.#tab.setItem(
        this.#where,
        JSON.stringify({ camp, rows: [...rows.values()] })
      );
    } catch {
      throw notKept(this.#camp !== null || this.#rows.size > 0);
    }
    this.#camp = camp;
    this.#rows = rows;
  }

  #read(): boolean {
    let text: string | null = null;
    try {
      text = this.#tab.getItem(this.#where);
      const read = readAs(keptText, text === null ? null : JSON.parse(text));
      if ("answer" in read) {
        this.#camp = read.answer.camp;
        this.#rows = new Map(read.answer.rows.map((one) => [keyOf(one), one]));
        return true;
      }
    } catch {
      // Not ours to read, or a tab that keeps nothing.
    }
    if (text === null) {
      return true;
    }
    console.error("What this tab kept can't be read, so it isn't used.");
    try {
      this.#tab.removeItem(this.#where);
    } catch {
      // The next save writes over it.
    }
    return false;
  }
}
