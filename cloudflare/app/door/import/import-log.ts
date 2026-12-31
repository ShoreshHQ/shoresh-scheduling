/**
 * What is kept of each import (Apex Import__c, ImportLogEntries): what it made and changed, with the
 * values it wrote, so that its Undo can put the camp back as it was and tell what a person changed
 * since. Kept in the same step as the import itself.
 */
import { day } from "../../../../screens/records/records.ts";
import {
  id,
  kindsOf,
  list,
  oneOf,
  orNull,
  record,
  text,
  typed,
  type Of,
  type Shape
} from "../../../../screens/records/shape.ts";
import type { CampInTab, KeptRow } from "../shared/camp.ts";
import { refusalFromServer } from "../shared/errors.ts";
import { TERMS, type Row } from "../shared/fields.ts";
import { UNDO_ORDER } from "./import-kinds.ts";
import { nextId } from "../learned/learned-book.ts";

export const IMPORTS = "imports";
const MANY = 100_000;
/** The most of its files' names that is kept (Import__c.Files__c). */
const MOST_FILES = 255;

const term = oneOf(...UNDO_ORDER);
/** Some fields of a row of setup: the row itself is held to its kind's shape where it is kept. */
const fields: Shape<Row> = (value, at) => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return record({})(null, at);
  }
  return value as Row;
};
const about = { term, id, name: typed };

export const change = kindsOf("what", {
  /** Its values: what they were, and what the import wrote. */
  values: record({
    what: oneOf("values"),
    ...about,
    before: fields,
    after: fields
  }),
  /** Who it is for: the divisions and groups, in order. */
  who: record({
    what: oneOf("who"),
    ...about,
    before: list(id, MANY),
    after: list(id, MANY)
  }),
  /** A word of the camp's: none before is a new one, none after is Shoresh's own again. */
  word: record({
    what: oneOf("word"),
    word: typed,
    before: orNull(record({ singular: typed, plural: typed })),
    after: orNull(record({ singular: typed, plural: typed }))
  }),
  /** A row taken out, named as Undo names it when it can't come back. */
  out: record({
    what: oneOf("out"),
    ...about,
    row: fields,
    /** What belonged to it, and went and comes back with it. */
    parts: list(record({ term: oneOf(...TERMS), row: fields }), MANY)
  }),
  /** One day of an earlier import's week, which lost the cells of what was taken out. */
  cells: record({
    what: oneOf("cells"),
    id,
    name: typed,
    before: day,
    after: day
  })
});
export type Change = Of<typeof change>;
export type Changed<W extends Change["what"]> = Extract<
  Change,
  { readonly what: W }
>;

export const made = record({ term, id, wrote: fields });
export type Made = Of<typeof made>;

export const imported = record({
  id,
  /** The season it was brought into: each has a last import of its own. */
  season: id,
  files: orNull(text(MOST_FILES)),
  /** ISO times. */
  createdAt: typed,
  undoneAt: orNull(typed),
  made: list(made, MANY),
  changed: list(change, MANY),
  /** The weeks it brought in as versions, by the names it gave them. */
  versions: list(record({ id, name: typed }), MANY),
  /** The items that were the imports' own when it was done, with all each held then. */
  left: list(record({ id, holds: typed }), MANY),
  /** The questions its person left for later. */
  open: list(record({ key: typed, title: typed }), MANY)
});
export type Imported = Of<typeof imported>;

/** Every import into this season, the last one first. */
export const importsOf = (camp: CampInTab, season: string): Imported[] =>
  camp
    .kept(IMPORTS)
    .filter((one) => one.season === season)
    .sort((a, b) => (a.id < b.id ? 1 : -1));
export const importOf = (camp: CampInTab, id: unknown): Imported | undefined =>
  camp.kept(IMPORTS).find((one) => one.id === id);

export const keptImport = (one: Imported): KeptRow => ({
  kind: IMPORTS,
  id: one.id,
  row: one
});

/** The most Salesforce keeps of what an import made, and of what it changed (ImportLogged). */
const MOST_KEPT = 131_072 * 3 - 2;
const A_SALESFORCE_ID = "x".repeat(18);
const A_PRINT = "x".repeat(16);

/** How long today's record of what was made is: each row's id, which fields it was given, and their print. */
function madeLength(rows: readonly Made[]): number {
  const byTerm: Record<string, { fieldsets: string[]; rows: unknown[] }> = {};
  for (const one of rows) {
    const its = (byTerm[one.term] ??= { fieldsets: [], rows: [] });
    const set = Object.keys(one.wrote).sort().join('","');
    if (!its.fieldsets.includes(set)) {
      its.fieldsets.push(set);
    }
    its.rows.push([A_SALESFORCE_ID, its.fieldsets.indexOf(set), A_PRINT]);
  }
  return JSON.stringify(byTerm).length;
}
const NEW_ID = /[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}/g;
const changedLength = (rows: readonly Change[]): number =>
  JSON.stringify(rows).replaceAll(NEW_ID, A_SALESFORCE_ID).length;

/** A new import's record, or `tooBig`: what can't be undone later is never saved (INGEST-5.10). */
export function recordOf(
  camp: CampInTab,
  one: Omit<Imported, "id" | "undoneAt">,
  tooBig: string
): Imported {
  if (Math.max(madeLength(one.made), changedLength(one.changed)) > MOST_KEPT) {
    throw refusalFromServer(tooBig);
  }
  const files = (one.files ?? "").trim().slice(0, MOST_FILES).toWellFormed();
  return {
    ...one,
    id: nextId("import-", camp.kept(IMPORTS)),
    files: files === "" ? null : files,
    undoneAt: null
  };
}
