/**
 * Undo last import (Apex ImportUndo, INGEST-5.10): what it took out comes back, what it changed goes
 * back as it was, and what it made goes, all in one step. What a person changed since, or something
 * else uses, stays, and is named.
 */
import type { Plan } from "../../../../screens/records/plan.ts";
import { LINKS } from "../../../../screens/records/setup-links.ts";
import type { CampInTab } from "../shared/camp.ts";
import { refusalFromServer, type FromServer } from "../shared/errors.ts";
import { listOf, TERMS, type Row, type Term } from "../shared/fields.ts";
import { kindOf, UNDO_ORDER, type ImportTerm } from "./import-kinds.ts";
import {
  importOf,
  importsOf,
  keptImport,
  type Change,
  type Changed,
  type Imported,
  type Made
} from "./import-log.ts";
import { isMarked, itemOf } from "./import-marks.ts";
import { filesKept } from "./import-files.ts";
import { Versions } from "./import-versions.ts";
import { putBackWords } from "./import-words.ts";
import { runsOfSeason } from "../elective-run.ts";
import { usedBy } from "./import-uses.ts";
import {
  hasWho,
  rowsFor,
  targetsOf,
  whoRowsIn,
  whoTerm
} from "./import-who.ts";
import { nameOf, pick } from "./import-writer.ts";
import { goesWithSeason } from "./season-contents.ts";
import { blankRow, changing, newId, type Whole } from "../shared/setup-edit.ts";
import { Draft } from "../shared/setup-draft.ts";
import { isCopied } from "../shared/setup-rows.ts";

/** ImportUndo.Result: what the screen says Undo did. */
export class Undone {
  removed = 0;
  restored = 0;
  readonly keptEdited: string[] = [];
  readonly keptInUse: string[] = [];
  readonly gone: string[] = [];
  /** A copied season went, with everything in it: the screen leaves it. */
  seasonRemoved = false;
}

const isSame = (one: unknown, other: unknown): boolean =>
  JSON.stringify(one ?? null) === JSON.stringify(other ?? null);
/** Whether a row still holds what was written, exactly: another capital is a person's change. */
const holds = (row: Row, wrote: Row): boolean =>
  Object.entries(wrote).every(([field, value]) => isSame(row[field], value));

const nothingUndone = (why: string): FromServer =>
  refusalFromServer(`Nothing was undone. ${why}`);

/** The links of a kind's rows, each to the kind it names. */
const linksOf = (
  term: Term
): readonly { readonly field: string; readonly to: Term }[] => [
  ...LINKS.filter(({ from }) => from === listOf(term)).flatMap(
    ({ field, to }) =>
      TERMS.filter((one) => listOf(one) === to).map((one) => ({
        field,
        to: one
      }))
  ),
  ...(term === "Location"
    ? [{ field: "locationType", to: "LocationType" as const }]
    : [])
];
const pointsAtNothing = (draft: Draft, term: Term, row: Row): boolean =>
  linksOf(term).some(
    ({ field, to }) =>
      typeof row[field] === "string" && draft.row(to, row[field]) === undefined
  );

/** What it took out, back as it was, unless what it belonged to is gone. */
function putBackOut(
  draft: Draft,
  { term, name, row, parts }: Changed<"out">,
  undone: Undone
): void {
  const whole = row as Whole;
  if (term === "WeekException") {
    if (
      draft.row("Week", whole["week"]) === undefined ||
      itemOf(draft, whole) === undefined
    ) {
      undone.gone.push(name);
      return;
    }
    if (isMarked(draft, whole)) {
      return;
    }
  } else if (pointsAtNothing(draft, term, whole)) {
    undone.gone.push(name);
    return;
  }
  draft.putBack(term, whole);
  for (const part of parts) {
    if (!pointsAtNothing(draft, part.term, part.row)) {
      draft.putBack(part.term, part.row as Whole);
    }
  }
  undone.restored += 1;
}

/** An earlier import's day, with the cells taken out of it, unless it was changed since. */
function putBackCells(
  versions: Versions,
  { id, name, before, after }: Changed<"cells">,
  undone: Undone
): void {
  const version = versions.row(id);
  const day = version?.days.find(({ date }) => date === after.date);
  if (version === undefined || day === undefined) {
    undone.gone.push(name);
  } else if (!isSame(day, after)) {
    undone.keptEdited.push(name);
  } else {
    versions.put({
      ...version,
      days: version.days.map((one) => (one === day ? before : one))
    });
    undone.restored += 1;
  }
}

/** The weeks it brought in go with it, but for one a person has named since. */
function takeOutVersions(
  versions: Versions,
  brought: Imported["versions"],
  undone: Undone
): void {
  for (const { id, name } of brought) {
    const now = versions.row(id);
    if (now !== undefined && now.name !== name) {
      undone.keptEdited.push(now.name ?? "");
    } else {
      versions.takeOut(id);
    }
  }
}

/**
 * A group that was in no division goes back into none: its holder went as it left, so it gets a new
 * one, in the program it is in now (NoDivisions.restoreHolders).
 */
function heldAgain(draft: Draft, was: Whole, before: Row): Row {
  const { division } = before;
  const program = draft.row("Division", was["division"])?.["program"];
  if (
    typeof division !== "string" ||
    draft.row("Division", division) !== undefined ||
    !draft.now.goneHolders.has(division)
  ) {
    return before;
  }
  const holder = draft.put("Division", {
    ...blankRow("Division"),
    program,
    name: before["name"] ?? was["name"],
    noDivision: true
  });
  return { ...before, division: holder.id };
}

/** Values the import changed, as they were. */
function putBackValues(
  draft: Draft,
  { term, id, name, before, after }: Changed<"values">,
  undone: Undone
): void {
  const row = draft.row(term, id);
  if (row === undefined) {
    undone.gone.push(name);
    return;
  }
  const called = nameOf(draft, term, row);
  if (!holds(row, after)) {
    undone.keptEdited.push(called);
    return;
  }
  const back = term === "Group" ? heldAgain(draft, row, before) : before;
  if (pointsAtNothing(draft, term, pick(back, Object.keys(back)))) {
    throw nothingUndone(
      `${called}: couldn't put back what it was before. That was removed. Reload the page.`
    );
  }
  draft.putBack(term, { ...row, ...back });
  undone.restored += 1;
}

/** Who one was for, unless that was changed since. */
function putBackWho(
  draft: Draft,
  { term, id, name, before, after }: Changed<"who">,
  undone: Undone
): void {
  const owner = draft.row(term, id);
  if (owner === undefined || !hasWho(term)) {
    undone.gone.push(name);
    return;
  }
  const called = String(owner["name"]);
  const now = whoRowsIn(draft, term, id);
  if (!isSame(targetsOf(now), after)) {
    undone.keptEdited.push(called);
    return;
  }
  const isThere = (target: string): boolean =>
    draft.row("Division", target) !== undefined ||
    draft.row("Group", target) !== undefined;
  now.forEach((row) => {
    draft.takeOut(whoTerm(term), row.id);
  });
  rowsFor(draft, term, id, before.filter(isThere)).forEach((row) =>
    draft.put(whoTerm(term), { ...row, id: newId() })
  );
  if (!before.every(isThere)) {
    undone.gone.push(called);
  }
  undone.restored += 1;
}

/** The ids in a field: one link, a list of them, or a linked choice's time blocks by day. */
const idsAt = (value: unknown): unknown[] =>
  Array.isArray(value)
    ? value.map((one: unknown) =>
        typeof one === "object" && one !== null && "timeBlock" in one
          ? one.timeBlock
          : one
      )
    : [value];
const hasMore = (now: unknown, wrote: unknown): boolean => {
  const [has, had] = [now, wrote].map((list) =>
    ((list ?? []) as unknown[]).map((one) => JSON.stringify(one))
  );
  return has?.some((one) => had?.includes(one) !== true) === true;
};

/** Takes away what the import made, each kind before what it is in; what stays keeps what it needs. */
class TakingAway {
  readonly #draft: Draft;
  readonly #undone: Undone;
  #used: ReturnType<typeof usedBy> = new Map();
  readonly #made: ReadonlyMap<ImportTerm, readonly Made[]>;
  /** What is still the import's: a row kept is the camp's own from then on. */
  readonly #its: Set<string>;
  readonly #kept = new Set<string>();

  constructor(draft: Draft, made: readonly Made[], undone: Undone) {
    this.#draft = draft;
    this.#undone = undone;
    this.#made = Map.groupBy(made, ({ term }) => term);
    this.#its = new Set(made.map(({ id }) => id));
  }

  /** Takes these kinds away, but for what is used by now. */
  run(terms: readonly ImportTerm[], used: ReturnType<typeof usedBy>): void {
    this.#used = used;
    const items = new Map(
      terms
        .filter((term) => kindOf(term).undo.as === "item")
        .map((term) => [term, this.#decided(term)])
    );
    for (const term of terms) {
      const { as } = kindOf(term).undo;
      if (as === "withParent") {
        continue;
      }
      const rows = items.get(term) ?? this.#decided(term);
      const goes = rows.filter((row) => {
        const isKept = as === "withItem" && this.#isOfKept(term, row);
        if (isKept) {
          this.#keep(row);
        }
        return !isKept;
      });
      this.#unused(term, goes).forEach((row) => {
        this.#takeOut(term, row);
      });
    }
  }

  /** The import's rows of a kind that are there and may go; the others are kept, and named. */
  #decided(term: ImportTerm): Whole[] {
    return (this.#made.get(term) ?? []).flatMap(({ id, wrote }) => {
      const row = this.#draft.row(term, id);
      if (row === undefined) {
        return [];
      }
      const { inside = [] } = kindOf(term).undo;
      const values = Object.entries(wrote).filter(
        ([field]) => !inside.includes(field)
      );
      if (!holds(row, Object.fromEntries(values))) {
        this.#keep(row);
        this.#undone.keptEdited.push(this.#said(term, row));
        return [];
      }
      const isMore = inside.some((list) => hasMore(row[list], wrote[list]));
      if (isMore || this.#isPlanned(term, row) || this.#isHeld(term, id)) {
        this.#keep(row);
        this.#undone.keptInUse.push(this.#said(term, row));
        return [];
      }
      return [row];
    });
  }

  /** Its name, and the special day or event that uses it, if one does. */
  #said(term: ImportTerm, row: Whole): string {
    const by = this.#used.get(row.id) ?? null;
    const name = nameOf(this.#draft, term, row);
    return by === null ? name : `${name} (${by} uses it)`;
  }

  /** Whether a person has saved a schedule of its own for it. */
  #isPlanned(term: ImportTerm, { plan }: Row): boolean {
    const { ownSaves } = kindOf(term).undo;
    return (
      ownSaves !== undefined &&
      ((plan as Plan | null)?.revision ?? 0) > ownSaves
    );
  }

  /** Whether a schedule uses it, or a row that isn't the import's is in it or names it. */
  #isHeld(term: ImportTerm, id: string): boolean {
    return (
      this.#used.has(id) ||
      (term === "Season" && this.#isAnythingLeft()) ||
      (kindOf(term).undo.keptBy ?? []).some(([by, field]) =>
        this.#draft
          .rows(by)
          .some(
            (row) => idsAt(row[field]).includes(id) && !this.#its.has(row.id)
          )
      )
    );
  }

  /** Whether the season still has anything in it: what was kept, or was never the copy's. */
  #isAnythingLeft(): boolean {
    return TERMS.some(
      (term) => term !== "Season" && this.#draft.rows(term).length > 0
    );
  }

  #keep({ id }: Whole): void {
    this.#its.delete(id);
    this.#kept.add(id);
  }

  #isOfKept(term: ImportTerm, row: Whole): boolean {
    return (kindOf(term).undo.items ?? []).some((field) =>
      this.#kept.has(String(row[field]))
    );
  }

  /**
   * Of these rows of one kind, the ones nothing that stays names. One that is named stays, and then so
   * does what it names itself.
   */
  #unused(term: ImportTerm, rows: readonly Whole[]): readonly Whole[] {
    const going = new Set(rows.map(({ id }) => id));
    const named = rows.filter(({ id }) =>
      this.#pointingAt(term, "refuses").some(({ by, field }) =>
        this.#draft
          .rows(by)
          .some((row) => row[field] === id && !going.has(row.id))
      )
    );
    if (named.length === 0) {
      return rows;
    }
    for (const row of named) {
      this.#keep(row);
      this.#undone.keptInUse.push(this.#said(term, row));
    }
    return this.#unused(
      term,
      rows.filter((row) => !named.includes(row))
    );
  }

  #takeOut(term: ImportTerm, { id }: Whole): void {
    this.#draft.takeOut(term, id);
    this.#takeOutParts(term, id);
    if (kindOf(term).undo.isUncounted !== true) {
      this.#undone.removed += 1;
    }
  }

  /** What only makes sense with a row goes with it. */
  #takeOutParts(term: ImportTerm, id: string): void {
    for (const { by, field } of this.#pointingAt(term, "goes")) {
      for (const row of this.#draft.rows(by)) {
        if (row[field] === id) {
          this.#draft.takeOut(by, row.id);
        }
      }
    }
  }

  #pointingAt(
    term: ImportTerm,
    onDelete: "refuses" | "goes"
  ): { readonly by: Term; readonly field: string }[] {
    return LINKS.filter(
      (link) => link.to === listOf(term) && link.onDelete === onDelete
    ).flatMap(({ from, field }) =>
      TERMS.filter((by) => listOf(by) === from).map((by) => ({ by, field }))
    );
  }
}

const SPECIAL: readonly ImportTerm[] = [
  "SpecialDate",
  "SpecialDay",
  "SpecialEvent"
];

const NOT_THERE = refusalFromServer(
  "That import was already undone, or it was not found."
);

/** The import, while it is its season's last one and stands. */
function lastOf(camp: CampInTab, importId: unknown): Imported {
  const asked = importOf(camp, importId);
  if (asked?.undoneAt !== null) {
    throw NOT_THERE;
  }
  if (importsOf(camp, asked.season)[0]?.id !== asked.id) {
    throw refusalFromServer("Only the last import can be undone.");
  }
  return asked;
}

const isFromServer = (error: unknown): error is FromServer =>
  typeof error === "object" && error !== null && "body" in error;

export async function undoImport(
  camp: CampInTab,
  clock: () => Date,
  importId: unknown
): Promise<Undone> {
  const season = importOf(camp, importId)?.season;
  if (season === undefined) {
    throw NOT_THERE;
  }
  let isPlanned = false as boolean;
  try {
    const { answer } = await changing(
      camp,
      { of: season, gone: NOT_THERE },
      async ({ now, weeks, words, edit }) => {
        // A schedule is of one season, so its seats are in that season's runs.
        await camp.bring(runsOfSeason(camp, season));
        const done = lastOf(camp, importId);
        const draft = new Draft(now);
        const undone = new Undone();
        const versions = new Versions(camp, now);
        const changed = <W extends Change["what"]>(what: W): Changed<W>[] =>
          done.changed.filter((one): one is Changed<W> => one.what === what);
        const [weeksOn, taken] = [
          changed("out").filter(({ term }) => term === "WeekException"),
          changed("out").filter(({ term }) => term !== "WeekException")
        ];
        taken.forEach((one) => {
          putBackOut(draft, one, undone);
        });
        changed("cells").forEach((one) => {
          putBackCells(versions, one, undone);
        });
        changed("values").forEach((one) => {
          putBackValues(draft, one, undone);
        });
        changed("who").forEach((one) => {
          putBackWho(draft, one, undone);
        });
        weeksOn.forEach((one) => {
          putBackOut(draft, one, undone);
        });
        takeOutVersions(versions, done.versions, undone);
        const usedNow = (): ReturnType<typeof usedBy> => {
          const used = usedBy(camp, weeks, versions.all(), draft);
          return isCopied(camp, season) ? used.set(season, null) : used;
        };
        const taking = new TakingAway(draft, done.made, undone);
        // A special day that goes uses nothing; what one that stays uses, stays.
        taking.run(SPECIAL, usedNow());
        taking.run(
          UNDO_ORDER.filter((term) => !SPECIAL.includes(term)),
          usedNow()
        );
        if (draft.row("Season", season) === undefined) {
          isPlanned = true;
          // Everything of it goes with it, what is kept of its imports too.
          undone.seasonRemoved = true;
          edit.delete("Season", season);
          edit.beside.push(...goesWithSeason(camp, now));
          return undone;
        }
        draft.into(edit, words);
        putBackWords(edit, now.campWords, changed("word"), undone);
        edit.beside.push(
          // What its items held says nothing once it is undone (untouchedIn).
          keptImport({ ...done, undoneAt: clock().toISOString(), left: [] }),
          ...filesKept(camp, season),
          ...versions.changes()
        );
        isPlanned = true;
        return undone;
      }
    );
    return answer;
  } catch (error) {
    // A rule of the camp's, or a full tab, refused what was worked out: said as Undo's.
    if (isPlanned && isFromServer(error) && error.status !== 0) {
      throw nothingUndone(error.body.message);
    }
    throw error;
  }
}
