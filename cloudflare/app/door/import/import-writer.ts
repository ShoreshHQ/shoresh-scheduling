/**
 * An import's rows on their way into setup (Apex ImportWriter): each put in the draft, counted as the
 * screen says it, and noted for Undo with what it was before.
 */
import type { Saves, Word } from "../shared/camp-words.ts";
import type { Row } from "../shared/fields.ts";
import type { Keys } from "./import-entry.ts";
import { kindOf, type ImportTerm } from "./import-kinds.ts";
import type { Change, Changed, Made } from "./import-log.ts";
import type { Schedule } from "../shared/schedules.ts";
import type { Whole } from "../shared/setup-edit.ts";

import type { Draft } from "../shared/setup-draft.ts";

type Day = Schedule["days"][number];
type Counts = Record<string, number>;
const addTo = (counts: Counts, term: string): void => {
  counts[term] = (counts[term] ?? 0) + 1;
};

/** Of these fields, what the row holds. */
export const pick = (row: Row, fields: Iterable<string>): Row =>
  Object.fromEntries([...fields].map((field) => [field, row[field]]));

/**
 * Where one ended, kept beside a new time block or length: the store works it out again, and Undo puts
 * it back with them, and with it a note that its blocks had changed (ImportLogValues).
 */
const endOf = (was: Row, now: Row): string[] =>
  "lastTimeBlock" in was &&
  (was["timeBlock"] !== now["timeBlock"] || was["length"] !== now["length"])
    ? ["lastTimeBlock"]
    : [];

/** How a person knows it: an offering has no name but its activity's. */
export function nameOf(draft: Draft, term: ImportTerm, row: Row): string {
  const named =
    term === "Offering" ? draft.row("Activity", row["activity"]) : row;
  return typeof named?.["name"] === "string" ? named["name"] : "";
}

export class Writer {
  readonly draft: Draft;
  readonly added: Counts = {};
  readonly changed: Counts = {};
  readonly removed: Counts = {};
  readonly #made = new Map<string, Made>();
  readonly #values = new Map<string, Changed<"values">>();
  readonly #rest: Change[] = [];
  /** Each is counted as changed once, however many of its things are. */
  readonly #counted = new Set<string>();

  constructor(draft: Draft) {
    this.draft = draft;
  }

  get made(): Made[] {
    return [...this.#made.values()];
  }
  get changes(): Change[] {
    return [...this.#values.values(), ...this.#rest];
  }

  /** A new row: `wrote` is what the import says of it, on top of what a new one has. */
  add(term: ImportTerm, starts: Whole, wrote: Row): void {
    const row = this.draft.put(term, { ...starts, ...wrote });
    this.#made.set(row.id, {
      term,
      id: row.id,
      wrote: pick(row, Object.keys(wrote))
    });
    if (kindOf(term).undo.isUncounted !== true) {
      addTo(this.added, term);
    }
  }

  /** A row that was there, only in these fields. */
  change(term: ImportTerm, was: Whole, wrote: Row): void {
    const row = this.draft.put(term, { ...was, ...wrote });
    const fields = Object.keys(wrote);
    this.#values.set(row.id, {
      what: "values",
      term,
      id: row.id,
      name: nameOf(this.draft, term, was),
      before: pick(was, [...fields, ...endOf(was, row)]),
      after: pick(row, fields)
    });
    this.countChanged(term, row.id);
  }

  /** Who one that was there is for, instead of who it was for. */
  changeWho(change: Omit<Changed<"who">, "what">): void {
    this.#rest.push({ what: "who", ...change });
    this.countChanged(change.term, change.id);
  }

  /** A row taken out, `name` as Undo says it. */
  takeOut(
    term: ImportTerm,
    row: Whole,
    name: string,
    parts: Changed<"out">["parts"] = []
  ): void {
    this.draft.takeOut(term, row.id);
    parts.forEach((one) => {
      this.draft.takeOut(one.term, String(one.row["id"]));
    });
    this.#rest.push({ what: "out", term, id: row.id, name, row, parts });
  }

  /** A day of an earlier import's week, without the cells of what this import takes out. */
  cellsOut({ id, name }: Schedule, before: Day, after: Day): Day {
    this.#rest.push({ what: "cells", id, name: name ?? "", before, after });
    return after;
  }

  /** The camp's words, as saving them changes them. */
  saveWords({ added, changed, removed }: Saves, now: readonly Word[]): void {
    const wordsOf = (word: string): Omit<Word, "term"> | null => {
      const its = now.find(({ term }) => term === word);
      return its === undefined
        ? null
        : { singular: its.singular, plural: its.plural };
    };
    for (const { term, singular, plural } of [...added, ...changed]) {
      this.#rest.push({
        what: "word",
        word: term,
        before: wordsOf(term),
        after: { singular, plural }
      });
    }
    for (const { term } of removed) {
      this.#rest.push({
        what: "word",
        word: term,
        before: wordsOf(term),
        after: null
      });
    }
    added.forEach(() => {
      addTo(this.added, "CampLabel");
    });
    [...changed, ...removed].forEach(() => {
      addTo(this.changed, "CampLabel");
    });
  }

  /** Last year's weeks, which are no rows of setup (import-versions.ts). */
  countVersions(many: number): void {
    if (many > 0) {
      this.added["Version"] = many;
    }
  }

  countRemoved(term: ImportTerm): void {
    addTo(this.removed, term);
  }

  /** An item changed in itself or in what belongs to it, unless this import made it. */
  countChanged(term: ImportTerm, id: string): void {
    if (!this.#made.has(id) && !this.#counted.has(id)) {
      this.#counted.add(id);
      addTo(this.changed, term);
    }
  }
}

/** A save under way: setup as it leaves it, what its keys name, and what is said of it. */
export interface Saving {
  readonly draft: Draft;
  readonly keys: Keys;
  readonly writer: Writer;
}
