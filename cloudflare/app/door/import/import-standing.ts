/**
 * What earlier imports brought in and no one has changed since (Apex ImportProvenance,
 * ImportProvenanceAttached), and what still uses it (ImportItemUses). A second import updates only
 * these without asking, and may take out only these (INGEST-5.7, 5.8).
 */
import type { CampInTab, KeptWeek } from "../shared/camp.ts";
import type { Row } from "../shared/fields.ts";
import { importsOf, type Change, type Imported } from "./import-log.ts";
import type { plansIn } from "./import-uses.ts";
import { isImported } from "./import-versions.ts";
import type { Schedule } from "../shared/schedules.ts";
import type { Draft } from "../shared/setup-draft.ts";
import type { Whole } from "../shared/setup-edit.ts";

/** The kinds a second import updates and lists, and the field that names one of each. */
const ITEMS = {
  Activity: "activity",
  FixedActivity: "fixedActivity",
  RecurringActivity: "recurringActivity"
} as const;
export type ItemTerm = keyof typeof ITEMS;
export const ITEM_TERMS = Object.keys(ITEMS) as readonly ItemTerm[];
/** What a hand change to is a change to its item. */
const ATTACHED = [
  "ActivityEligibility",
  "ActivityOffTime",
  "Coverage",
  "WeekException"
] as const;

/** Where the item with this id is, and what kind it is. */
export function itemIn(
  draft: Draft,
  id: string
): { readonly term: ItemTerm; readonly row: Whole } | undefined {
  for (const term of ITEM_TERMS) {
    const row = draft.row(term, id);
    if (row !== undefined) {
      return { term, row };
    }
  }
  return undefined;
}

/** All an item holds, itself and what belongs to it, as one text to compare. */
function holdsOf(draft: Draft, term: ItemTerm, row: Whole): string {
  const said = (one: Whole): string =>
    JSON.stringify(
      Object.entries(one)
        // The last time block is worked out from the first and its length, whoever changes those;
        // a row kept without a value may be read back with none.
        .filter(([field, value]) => field !== "lastTimeBlock" && value !== null)
        .sort(([a], [b]) => (a < b ? -1 : 1))
    );
  const attached = ATTACHED.flatMap((kind) =>
    draft.rows(kind).filter((one) => one[ITEMS[term]] === row.id)
  );
  return [said(row), ...attached.map(said).sort()].join("\n");
}

/** The items a change is about: itself, or the one its row belongs to. */
function itemsOf(change: Change): string[] {
  if (
    change.what !== "values" &&
    change.what !== "who" &&
    change.what !== "out"
  ) {
    return [];
  }
  const row: Row = change.what === "out" ? change.row : {};
  return [change.id, ...Object.values(ITEMS).map((field) => row[field])].filter(
    (id): id is string => typeof id === "string"
  );
}

/** The items earlier imports brought in that are as the last of them left them, by id. */
export function untouchedIn(camp: CampInTab, draft: Draft): Set<string> {
  const left = new Map<string, string>();
  for (const one of importsOf(camp, draft.now.season.id).reverse()) {
    if (one.undoneAt !== null) {
      // Put back by hand, as far as the imports before it can tell.
      one.changed.flatMap(itemsOf).forEach((id) => left.delete(id));
      continue;
    }
    one.left.forEach(({ id, holds }) => left.set(id, holds));
  }
  return new Set(
    [...left].flatMap(([id, holds]) => {
      const item = itemIn(draft, id);
      return item !== undefined && holdsOf(draft, item.term, item.row) === holds
        ? [id]
        : [];
    })
  );
}

/** What an import leaves of the items that are still the imports': its own, and those it changed. */
export function leftBy(
  draft: Draft,
  made: Imported["made"],
  untouched: ReadonlySet<string>
): Imported["left"] {
  return [...new Set([...untouched, ...made.map(({ id }) => id)])].flatMap(
    (id) => {
      const item = itemIn(draft, id);
      return item === undefined
        ? []
        : [{ id, holds: holdsOf(draft, item.term, item.row) }];
    }
  );
}

/** An item's cells in one day of an import's own version. */
export interface VersionUse {
  readonly scheduleId: string;
  readonly dayId: string;
  readonly programId: string;
  readonly weekId: string;
  readonly name: string;
}

/** ImportProvenance.Standing: what the screen asks before it reads the files. */
export interface Standing {
  readonly untouched: readonly string[];
  readonly inUse: Readonly<Record<string, string>>;
  readonly versionUses: Readonly<Record<string, readonly VersionUse[]>>;
}

/** GeneratedDrafts.NAME */
const DRAFT = "Generated Schedule";
const isOn = (day: Schedule["days"][number], id: string): boolean =>
  day.items.some((one) => one.id === id);

/** Every schedule there is that may have a cell of an item. */
export interface Uses {
  readonly built: readonly KeptWeek[];
  readonly schedules: readonly Schedule[];
  readonly plans: ReturnType<typeof plansIn>;
}

/** The first reason a kind of use gives, of what still uses this item outside imports' own weeks. */
function reasonFor(
  draft: Draft,
  { term, row }: { readonly term: ItemTerm; readonly row: Whole },
  { built, schedules, plans }: Uses
): string | null {
  const name = String(row["name"]);
  const nameIn = (kind: "ElectiveSet" | "Week", id: unknown): string =>
    String(draft.row(kind, id)?.["name"]);
  const plansFor = draft
    .rows("Activity")
    .find(({ rainPlan }) => rainPlan === row.id);
  if (plansFor !== undefined) {
    return `${name} is ${String(plansFor["name"])}'s rain plan`;
  }
  const offering = draft
    .rows("Offering")
    .find(({ activity }) => activity === row.id);
  if (offering !== undefined) {
    return `${name} is in ${nameIn("ElectiveSet", offering["electiveSet"])}'s choices`;
  }
  const off = draft
    .rows("WeekException")
    .find((one) => one[ITEMS[term]] === row.id);
  if (off !== undefined) {
    return `${name} is off in ${nameIn("Week", off["week"])}`;
  }
  const on = [
    ...built.map(({ days }) => ({ name: DRAFT, days })),
    ...schedules.filter((one) => !isImported(one))
  ].find(({ days }) => days.some((day) => isOn(day, row.id)));
  if (on !== undefined) {
    return `${name} is on ${on.name ?? DRAFT}`;
  }
  const planned = plans.find(({ plan }) =>
    plan.items.some(({ id }) => id === row.id)
  );
  return planned === undefined ? null : `${name} ${planned.where}`;
}

/** Of these items, what uses each, with the cells in imports' own weeks apart (INGEST-5.8). */
export function standingOf(
  draft: Draft,
  ids: ReadonlySet<string>,
  uses: Uses
): Standing {
  const inUse: Record<string, string> = {};
  const versionUses: Record<string, VersionUse[]> = {};
  for (const id of ids) {
    const item = itemIn(draft, id);
    const reason = item === undefined ? null : reasonFor(draft, item, uses);
    if (reason !== null) {
      inUse[id] = reason;
    }
    const inImports = uses.schedules.filter(isImported).flatMap((one) =>
      one.days
        .filter((day) => isOn(day, id))
        .map((day) => ({
          scheduleId: one.id,
          dayId: `${one.id}|${day.date}`,
          programId: one.program,
          weekId: one.week,
          name: one.name ?? ""
        }))
    );
    if (inImports.length > 0) {
      versionUses[id] = inImports;
    }
  }
  return { untouched: [...ids], inUse, versionUses };
}
