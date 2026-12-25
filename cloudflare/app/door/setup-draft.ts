/**
 * A season's setup as one large change is leaving it: rows are read, put and taken out in any order,
 * and what differs in the end is one change for the camp's store, each row in it once. An import and
 * its Undo both work on one, so each is saved whole or not at all.
 */
import { locationTypeRefusal } from "../../../screens/setup/locations.ts";
import { REQUIRED_BLANK } from "../../../screens/setup/names.ts";
import {
  nameAfterTimesChange,
  newTimeBlock,
  type TimeBlockTyped
} from "../../../screens/setup/time-blocks.ts";
import type { TimeBlock } from "../../../screens/setup/setup.ts";
import { refusalFromServer } from "./errors.ts";
import { listOf, TERMS, type Term } from "./fields.ts";
import { rowsOf, type Edit, type Whole } from "./setup-edit.ts";
import type { FullSetup } from "./setup-rows.ts";
import type { Words } from "./words.ts";

/** Alike whatever order the fields came in: a row kept is read back in its shape's order. */
const said = (row: Whole): string =>
  JSON.stringify(Object.entries(row).sort(([a], [b]) => (a < b ? -1 : 1)));

/**
 * A row as it will be kept: a location type in its season, a time block named, and its part of day
 * chosen (PROG-1.4).
 */
function asKept(
  term: Term,
  row: Whole,
  was: Whole | undefined,
  season: string
): Whole {
  if (term === "LocationType") {
    return { ...row, season };
  }
  if (
    term !== "TimeBlock" ||
    row["startTime"] === "" ||
    row["endTime"] === ""
  ) {
    return row;
  }
  const typed = { ...row, partOfDay: row["partOfDay"] ?? "" };
  const block = newTimeBlock(typed as unknown as TimeBlockTyped);
  return {
    ...row,
    ...block,
    name:
      was === undefined
        ? block.name
        : nameAfterTimesChange(was as unknown as TimeBlock, block)
  };
}

export class Draft {
  readonly now: FullSetup;
  readonly #rows: ReadonlyMap<Term, Map<string, Whole>>;
  readonly #asItWas = new Set<string>();

  constructor(now: FullSetup) {
    this.now = now;
    this.#rows = new Map(
      TERMS.map((term) => [
        term,
        new Map(rowsOf(now, term).map((row) => [row.id, row]))
      ])
    );
  }

  #of(term: Term): Map<string, Whole> {
    const rows = this.#rows.get(term);
    if (rows === undefined) {
      throw new Error(`setup has no ${term}`);
    }
    return rows;
  }

  row(term: Term, id: unknown): Whole | undefined {
    return typeof id === "string" ? this.#of(term).get(id) : undefined;
  }

  rows(term: Term): Whole[] {
    return [...this.#of(term).values()];
  }

  /** Puts a row in, or in place of the one with its id; answers it as it will be kept. */
  put(term: Term, row: Whole): Whole {
    const kept = asKept(
      term,
      row,
      this.#of(term).get(row.id),
      this.now.season.id
    );
    this.#of(term).set(row.id, kept);
    return kept;
  }

  /** Setup as this leaves it, for what is worked out from all of it. */
  asSetup(): FullSetup {
    return {
      ...this.now,
      ...Object.fromEntries(
        TERMS.filter((term) => listOf(term) !== "seasons").map((term) => [
          listOf(term),
          this.rows(term)
        ])
      )
    };
  }

  /** Puts one back as an Undo knows it was: where it ended and its rain plan with it. */
  putBack(term: Term, row: Whole): void {
    this.put(term, row);
    this.#asItWas.add(row.id);
  }

  takeOut(term: Term, id: string): void {
    this.#of(term).delete(id);
  }

  /** Every row that differs from setup as it is, put in the change. */
  into(edit: Edit, words: Words): void {
    for (const term of TERMS) {
      const was = new Map(rowsOf(this.now, term).map((row) => [row.id, row]));
      for (const row of this.rows(term)) {
        const before = was.get(row.id);
        if (before === undefined || said(before) !== said(row)) {
          if (term === "LocationType") {
            this.#checkType(row, before, words);
          }
          edit.put(this.#how(before, row), term, row);
        }
      }
      for (const id of was.keys()) {
        if (this.row(term, id) === undefined) {
          edit.delete(term, id);
        }
      }
    }
    this.#keepWeeks(edit);
    this.#letHoldersGo(edit);
  }

  #how(
    before: Whole | undefined,
    row: Whole
  ): "add" | "change" | "putBack" | "bringBack" {
    const isNew = before === undefined;
    if (this.#asItWas.has(row.id) && this.#isEndStillAfterStart(row)) {
      return isNew ? "bringBack" : "putBack";
    }
    return isNew ? "add" : "change";
  }

  /** Where one ended is worked out again when its time blocks were changed about since. */
  #isEndStillAfterStart(row: Whole): boolean {
    const first = this.row("TimeBlock", row["timeBlock"]);
    const last = this.row("TimeBlock", row["lastTimeBlock"]);
    return (
      last === undefined ||
      first === undefined ||
      String(first["startTime"]) <= String(last["startTime"])
    );
  }

  /**
   * The weeks are as this change leaves them, whatever became of the programs' days: a change that
   * holds a week is one whose weeks the store doesn't move (WEEK-2.7).
   */
  #keepWeeks(edit: Edit): void {
    const [week] = this.rows("Week");
    if (
      week !== undefined &&
      edit.rows.some(({ kind }) => kind === "programs") &&
      !edit.rows.some((row) => row.kind === "weeks" && row.do !== "delete")
    ) {
      edit.put("change", "Week", week);
    }
  }

  /** A location type is no row of the store's, so its rules are asked here. */
  #checkType(row: Whole, before: Whole | undefined, words: Words): void {
    const name = String(row["name"]);
    const others = this.rows("LocationType")
      .filter(({ id }) => id !== row.id)
      .map((one) => String(one["name"]));
    const why =
      name === ""
        ? REQUIRED_BLANK
        : locationTypeRefusal(
            name,
            others,
            words,
            before === undefined ? undefined : String(before["name"])
          );
    if (why !== null) {
      throw refusalFromServer(why);
    }
  }

  /** Each holder of a group in no division goes when its group leaves it (DIV-1.1). */
  #letHoldersGo(edit: Edit): void {
    for (const group of this.now.groups) {
      const holder = this.now.divisions.find(({ id }) => id === group.division);
      const now = this.row("Group", group.id);
      if (
        holder?.noDivision === true &&
        now !== undefined &&
        now["division"] !== holder.id
      ) {
        edit.letGo(holder.id);
      }
    }
  }
}
