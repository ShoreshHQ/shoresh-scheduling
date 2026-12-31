/**
 * What an earlier import brought in and the new file no longer has, taken out where the person chose
 * Remove (Apex ImportRemovals, INGEST-5.8): only what is still the import's and nothing else uses, or
 * nothing is saved. Its cells in an earlier import's own week go with it, when this import brings that
 * week in again.
 */
import { LINKS } from "../../../../screens/records/setup-links.ts";
import { refusalFromServer } from "../shared/errors.ts";
import { listOf, TERMS } from "../shared/fields.ts";
import type { SetupPlan } from "./import-setup-plan.ts";
import { itemIn, standingOf, type Uses } from "./import-standing.ts";
import { isImported, withoutItems, type Versions } from "./import-versions.ts";
import type { Writer } from "./import-writer.ts";
import type { Schedule } from "../shared/schedules.ts";
import type { Draft } from "../shared/setup-draft.ts";
import type { Whole } from "../shared/setup-edit.ts";
import type { Term } from "../shared/fields.ts";

export interface Removing {
  readonly writer: Writer;
  readonly versions: Versions;
  /** The versions this import brought in just now. */
  readonly fresh: readonly Schedule[];
  readonly untouched: ReadonlySet<string>;
  readonly built: Uses["built"];
  readonly plans: Uses["plans"];
}

/** The rows that go with this one, each with its kind. */
function partsOf(
  draft: Draft,
  term: Term,
  id: string
): { readonly term: Term; readonly row: Whole }[] {
  return LINKS.filter(
    ({ to, onDelete }) => to === listOf(term) && onDelete === "goes"
  ).flatMap(({ from, field }) =>
    TERMS.filter((by) => listOf(by) === from).flatMap((by) =>
      draft
        .rows(by)
        .filter((row) => row[field] === id)
        .map((row) => ({ term: by, row }))
    )
  );
}

export function takeOutRemoved(
  { removals, lists }: SetupPlan,
  { writer, versions, fresh, untouched, built, plans }: Removing
): void {
  const { draft } = writer;
  if (removals.length === 0) {
    return;
  }
  const items = removals.map(({ id, name }) => {
    const item =
      id !== null && untouched.has(id) ? itemIn(draft, id) : undefined;
    if (item === undefined) {
      throw refusalFromServer(
        `${name} was made or changed by hand, so this import does not remove it. Nothing was saved.`
      );
    }
    return { ...item, name };
  });
  const gone = new Set(items.map(({ row }) => row.id));
  const again = new Set(
    lists.versions.map(
      (one) => `${one.text("programKey") ?? ""}|${one.text("weekId") ?? ""}`
    )
  );
  const isSuperseded = ({ id, program, week }: Schedule): boolean =>
    again.has(`${program}|${week}`) && !fresh.some((one) => one.id === id);
  const all = versions.all();
  const { inUse, versionUses } = standingOf(draft, gone, {
    built,
    schedules: all,
    plans
  });
  for (const { row, name } of items) {
    const use = versionUses[row.id]?.find(
      ({ scheduleId }) =>
        !all.some((one) => one.id === scheduleId && isSuperseded(one))
    );
    const reason =
      inUse[row.id] ?? (use === undefined ? null : `${name} is on ${use.name}`);
    if (reason !== null) {
      throw refusalFromServer(
        `${reason}, so it can't be removed. Nothing was saved.`
      );
    }
  }
  for (const one of all.filter(isImported).filter(isSuperseded)) {
    const days = one.days.map((day) =>
      day.items.some(({ id }) => id !== null && gone.has(id))
        ? writer.cellsOut(one, day, withoutItems(day, gone))
        : day
    );
    versions.put({ ...one, days });
  }
  for (const { term, row, name } of items) {
    writer.takeOut(term, row, name, partsOf(draft, term, row.id));
    writer.countRemoved(term);
  }
}
