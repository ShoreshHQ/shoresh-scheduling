/**
 * One entry of an import's plan as a row of setup (Apex ImportListRows, ImportKeys, ImportSeenRows):
 * only the fields its kind may be given, each link to a row of this season, and a row that was there
 * changed only while it is still as the review showed it.
 */
import { FIELD } from "c/schema";
import { WEEKDAYS } from "../../../../screens/setup/weekdays.ts";
import {
  changedFromServer,
  type FromServer,
  refusalFromServer
} from "../shared/errors.ts";
import {
  asRecord,
  changesIn,
  comparable,
  named,
  small,
  type Row,
  type Term
} from "../shared/fields.ts";
import {
  kindOf,
  type Holds,
  type ImportTerm,
  type SavedTerm
} from "./import-kinds.ts";
import { unreadable, type Entry } from "./import-plan.ts";
import { blankRow, cantSave, newId, type Whole } from "../shared/setup-edit.ts";
import type { Draft } from "../shared/setup-draft.ts";
import type { Words } from "../shared/words.ts";

/** ImportSeen.CHANGED: the screen knows it by its first words, and reads the setup again. */
export const changedSince = (): FromServer =>
  changedFromServer(
    "Changed by someone else since you opened the file: the review now shows the setup as it is. Look it over and save again."
  );

/** The rows a plan refers to: the ones it adds by their key, the ones there by their id. */
export class Keys {
  readonly #draft: Draft;
  readonly #words: Words;
  readonly #added = new Map<string, { term: ImportTerm; id: string }>();

  constructor(draft: Draft, words: Words) {
    this.#draft = draft;
    this.#words = words;
  }

  notHere(): FromServer {
    return refusalFromServer(
      `The import refers to something that is not in this ${this.#words.sIn("Season")}. Start it again.`
    );
  }

  add(key: string | null, term: ImportTerm, id: string): void {
    if (key !== null) {
      this.#added.set(key, { term, id });
    }
  }

  /** The id of the row a key or an id names, of one of these kinds; none for a blank one. */
  of(key: unknown, ...terms: readonly Term[]): string | null {
    if (key === null || (typeof key === "string" && key.trim() === "")) {
      return null;
    }
    if (typeof key !== "string") {
      throw unreadable();
    }
    const added = this.#added.get(key);
    const isThere =
      added === undefined
        ? terms.some((term) => this.#draft.row(term, key) !== undefined)
        : terms.includes(added.term);
    if (!isThere) {
      throw this.notHere();
    }
    return added?.id ?? key;
  }

  /** The same, for a row that can't do without it. */
  must(key: unknown, ...terms: readonly Term[]): string {
    const id = this.of(key, ...terms);
    if (id === null) {
      throw this.notHere();
    }
    return id;
  }
}

const CLOCK = /^([01]?\d|2[0-4]):([0-5]\d)$/;
/** A value as its field takes it; one of another kind was never sent by a screen. */
function valueAs(holds: Holds, value: unknown): unknown {
  if (value === null) {
    return null;
  }
  if (holds === "time") {
    const [, hour = "", minutes = ""] =
      (typeof value === "string" ? CLOCK.exec(value) : null) ?? [];
    if (hour === "") {
      throw unreadable();
    }
    // Midnight at a day's end is no time of that day: it is before the start, and refused as that.
    return `${String(Number(hour) % 24).padStart(2, "0")}:${minutes}`;
  }
  const type = {
    text: "string",
    date: "string",
    number: "number",
    yes: "boolean"
  }[holds];
  if (typeof value !== type) {
    throw unreadable();
  }
  return value;
}

/** What the entry says of its row, by the row's own fields; refuses a field its kind is never given. */
function written(term: SavedTerm, entry: Entry, was: Whole, keys: Keys): Row {
  const { plain, links, fixedPlain = ["Name"], fixedLinks = [] } = kindOf(term);
  const values: Record<string, unknown> = {};
  const byApi = (fields: readonly string[]): Map<string, string> =>
    new Map(
      fields.map((field) => [
        field === "Name" ? field : named(FIELD, term, field),
        field
      ])
    );
  const plainByApi = byApi(Object.keys(plain));
  for (const [api, value] of Object.entries(entry.fields)) {
    const field = plainByApi.get(api) ?? "";
    const holds = plain[field];
    // A list never renames: a name is how a file's row finds the one that is there.
    if (
      holds === undefined ||
      (entry.id !== null && fixedPlain.includes(field))
    ) {
      throw unreadable();
    }
    values[api] = valueAs(holds, value);
  }
  const { days, ...changes } = changesIn(term, values, was);
  const hasDays = [...plainByApi].some(
    ([api, field]) =>
      WEEKDAYS.some((day) => day === field) && Object.hasOwn(values, api)
  );
  const linksByApi = byApi(Object.keys(links));
  const pointed = Object.entries(entry.refs).map(([api, key]) => {
    const field = linksByApi.get(api) ?? "";
    const to = links[field];
    if (to === undefined || (entry.id !== null && fixedLinks.includes(field))) {
      throw unreadable();
    }
    return [small(field), keys.of(key, to)] as const;
  });
  return {
    ...changes,
    ...(hasDays && { days }),
    ...Object.fromEntries(pointed)
  };
}

/** Refuses when someone else changed what this would write over since the review showed it. */
function refuseUnseen(
  term: SavedTerm,
  entry: Entry,
  was: Whole,
  row: Whole
): void {
  const [theirs, wanted] = [asRecord(term, was), asRecord(term, row)];
  for (const api of [
    ...Object.keys(entry.fields),
    ...Object.keys(entry.refs)
  ]) {
    if (!Object.hasOwn(entry.seen, api)) {
      throw cantSave();
    }
    const is = (one: unknown, other: unknown): boolean =>
      comparable(term, api, one) === comparable(term, api, other);
    if (!is(entry.seen[api], theirs[api]) && !is(wanted[api], theirs[api])) {
      throw changedSince();
    }
  }
}

/** A row an entry adds or changes: how it was, or how a new one starts, and what is written on it. */
export interface Planned {
  readonly entry: Entry;
  readonly was: Whole;
  readonly wrote: Row;
}

/** One kind's entries as rows. They may name each other, whichever comes first. */
export function rowsOfKind(
  term: SavedTerm,
  entries: readonly Entry[],
  draft: Draft,
  keys: Keys
): Planned[] {
  const { isChanged, starts } = kindOf(term);
  const there = new Set<string>();
  const rows = entries.map((entry) => {
    if (entry.id === null) {
      const was =
        starts === undefined ? blankRow(term) : { ...starts, id: newId() };
      keys.add(entry.key, term, was.id);
      return { entry, was };
    }
    if (isChanged !== true || there.has(entry.id)) {
      throw unreadable();
    }
    there.add(entry.id);
    const was = draft.row(term, entry.id);
    if (was === undefined) {
      throw keys.notHere();
    }
    return { entry, was };
  });
  return rows.map(({ entry, was }) => {
    const wrote = written(term, entry, was, keys);
    if (entry.id !== null) {
      refuseUnseen(term, entry, was, { ...was, ...wrote });
    }
    return { entry, was, wrote };
  });
}
