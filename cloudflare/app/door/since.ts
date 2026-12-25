/**
 * What changed in setup since a week was opened, by name, from the rows this tab keeps (camp.ts). How a
 * built week and setup differ, cell by cell, is setup-match.ts.
 */
import type { CampInTab, ChangedRow } from "./camp.ts";

/** Setup as it was at some moment: every row changed by then, as text. */
export type SetupThen = ReadonlyMap<string, string>;

const said = (row: object | null): string =>
  JSON.stringify(
    row === null
      ? null
      : Object.entries(row).sort(([a], [b]) => (a < b ? -1 : 1))
  );
const keyOf = ({ kind, id }: ChangedRow): string => `${kind} ${id}`;

/** The setup of this week's season. */
export const setupNow = async (
  camp: CampInTab,
  week: string
): Promise<SetupThen> =>
  new Map(
    (await camp.changes(week)).map((one) => [
      keyOf(one),
      JSON.stringify(one.row)
    ])
  );

/** Whether a row says something of another week alone, so nothing of this one. */
function isOfAnotherWeek(kind: string, row: object, week: string): boolean {
  if (kind === "weeks") {
    return !("id" in row) || row.id !== week;
  }
  return "week" in row && row.week !== week;
}

/**
 * The names of what changed since, each once: a row with none by what it is about. What only another
 * week has, or a word of the camp's, is no change to this one.
 */
export async function changedSince(
  camp: CampInTab,
  then: SetupThen,
  week: string
): Promise<string[]> {
  const known = new Map(
    Object.values(await camp.setup(week))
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
      : (Object.values(row)
          .map((value) => known.get(String(value)))
          .find((name) => name !== undefined) ?? "Setup");
  const changed = (await camp.changes(week)).filter((one) => {
    if (
      one.kind === "campWords" ||
      isOfAnotherWeek(one.kind, one.row ?? one.was ?? {}, week)
    ) {
      return false;
    }
    const text = then.get(keyOf(one));
    const before =
      text === undefined ? one.was : (JSON.parse(text) as object | null);
    return said(one.row) !== said(before);
  });
  return [...new Set(changed.map(({ row, was }) => nameOf(row ?? was ?? {})))];
}
