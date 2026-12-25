/**
 * What changed in setup since a week was opened or built, from the rows this tab keeps (camp.ts). A
 * name alone is no difference to a built week, which says names as they are now (WEEK-6.21). How a
 * week and setup differ, cell by cell (SetupMatch, about 2,000 lines), isn't here.
 */
import { list, record, text } from "../../../screens/records/shape.ts";
import { LIST_KINDS } from "../../../screens/records/setup.ts";
import type { CampInTab, ChangedRow, KeptRow } from "./camp.ts";

/** Setup as it was at some moment: every row changed by then, as text. */
export type SetupThen = ReadonlyMap<string, string>;

const said = (row: object | null, names: boolean): string =>
  JSON.stringify(
    row === null
      ? null
      : Object.entries(row)
          .filter(([field]) => names || field !== "name")
          .sort(([a], [b]) => (a < b ? -1 : 1))
  );
const keyOf = ({ kind, id }: ChangedRow): string => `${kind} ${id}`;

/** What no week is built from: words, and special days and events themselves. */
const NOT_THE_WEEKS = new Set(["campWords", "specialDays", "specialEvents"]);

/** Whether a row says nothing of this week: it is of another, or it follows the week's own cells. */
function isNotOf(week: string, kind: string, row: object): boolean {
  if ("specialEvent" in row && row.specialEvent !== null) {
    return true;
  }
  if (kind === "weeks") {
    return !("id" in row) || row.id !== week;
  }
  return "week" in row && row.week !== week;
}

/** Whether a week could be built otherwise for this row. */
const isOf = (week: string, { kind, row, was }: ChangedRow): boolean =>
  !NOT_THE_WEEKS.has(kind) && !isNotOf(week, kind, row ?? was ?? {});

/** What of the setup of this week's season it is built from. */
export const setupNow = async (
  camp: CampInTab,
  week: string
): Promise<SetupThen> =>
  new Map(
    (await camp.changes(week))
      .filter((one) => isOf(week, one))
      .map((one) => [keyOf(one), JSON.stringify(one.row)])
  );

/**
 * The names of what changed since, each once: a row with none by what it is about. What only another
 * week has, or a word of the camp's, is no change to this one.
 */
export async function changedSince(
  camp: CampInTab,
  then: SetupThen,
  week: string,
  { names }: { readonly names: boolean }
): Promise<string[]> {
  const setup = await camp.setup(week);
  const known = new Map(
    Object.values(setup)
      .filter(Array.isArray)
      .flat()
      .filter(
        (row): row is { id: string; name: string } =>
          typeof row === "object" &&
          row !== null &&
          "id" in row &&
          "name" in row
      )
      .map(({ id, name }) => [id, name])
  );
  const nameOf = (row: object): string =>
    "name" in row
      ? String(row.name)
      : (Object.entries(row)
          .filter(([field]) => field !== "week")
          .map(([, value]) => known.get(String(value)))
          .find((name) => name !== undefined) ?? "Setup");
  const now = new Map(
    (await camp.changes(week))
      .filter((one) => isOf(week, one))
      .map((one) => [keyOf(one), one])
  );
  const changed = [...now].flatMap(([key, { row, was }]) => {
    const text = then.get(key);
    const before =
      text === undefined ? was : (JSON.parse(text) as object | null);
    return said(row, names) === said(before, names)
      ? []
      : [row ?? before ?? {}];
  });
  // What was changed by then and isn't now is as the file has it again, or gone.
  const putBack = [...then].flatMap(([key, text]) => {
    if (now.has(key)) {
      return [];
    }
    const row = LIST_KINDS.flatMap((kind): readonly object[] =>
      setup[kind].filter((one) => "id" in one && `${kind} ${one.id}` === key)
    )[0];
    const before = JSON.parse(text) as object | null;
    return said(row ?? null, names) === said(before, names)
      ? []
      : [row ?? before ?? {}];
  });
  return [...new Set([...changed, ...putBack].map(nameOf))];
}

const STARTED = "startedFrom";
const anyText = text(10_000_000);
export const started = record({
  id: anyText,
  setup: list(list(anyText, 2), 100_000)
});

/**
 * Setup as a schedule is started or built from it: a row to keep in the same `keep` as the schedule,
 * so neither is ever kept without the other.
 */
export const startedFrom = async (
  camp: CampInTab,
  id: string,
  week: string
): Promise<KeptRow> => ({
  kind: STARTED,
  id,
  row: { id, setup: [...(await setupNow(camp, week))] }
});

/** The same setup for another schedule made of that one's days; null: of none. */
export const startedAs = (
  camp: CampInTab,
  from: string | null,
  id: string
): KeptRow => {
  const row = camp.kept(STARTED).find((one) => one.id === from);
  return {
    kind: STARTED,
    id,
    row: row === undefined ? null : { ...row, id }
  };
};

/** What changed since that schedule was started or built, names aside. */
export async function changedSinceStart(
  camp: CampInTab,
  week: string,
  id: unknown
): Promise<string[]> {
  const from = camp.kept(STARTED).find((one) => one.id === id);
  const then = (from?.setup ?? []) as [string, string][];
  return changedSince(camp, new Map(then), week, { names: false });
}
