/**
 * Which of the season's campers each row of a choices sheet is (Apex ChoicesCamperMatch, ELECT-2.7): by
 * number, else by name. A name more than one camper has is a question for the person, never a guess, and
 * no refusal names a camper.
 */
import type { CampInTab } from "./camp.ts";
import type { Camper } from "./elective-rows.ts";
import { byText } from "./elective-run.ts";
import { refusalFromServer } from "./errors.ts";
import { rowWords, type SheetCamper } from "./choices-sheet.ts";
import { isBlank } from "./choices-merge.ts";
import type { FullSetup } from "./setup-rows.ts";
import type { Words } from "./words.ts";

export const oneSpaced = (name: string): string =>
  name.trim().replaceAll(/\s+/g, " ");

/** What finds a camper: the number, spacing and capitals aside; with none, the name (CamperKeys.of). */
export const keyOf = ({
  camperNumber,
  name
}: Pick<SheetCamper, "camperNumber" | "name">): string =>
  isBlank(camperNumber)
    ? `n|${oneSpaced(name ?? "").toLowerCase()}`
    : `#|${camperNumber.replaceAll(/\s+/g, "").toLowerCase()}`;

export interface Match {
  readonly row: SheetCamper;
  /** The saved camper it is; none for a new one, or one still to be said. */
  readonly camper: Camper | null;
  /** The season's campers of that number or name, when a person says which it is. */
  readonly asked: readonly Camper[] | null;
  readonly isUnsettled: boolean;
}

const rowOf = ({ row }: SheetCamper): string => String(row);

/** Refuses two rows of one number or name, unless the person said they are different campers. */
function refuseTwoWays(rows: readonly SheetCamper[]): void {
  const first = new Map<string, SheetCamper>();
  for (const row of rows) {
    const key = keyOf(row);
    const before = first.get(key);
    if (before !== undefined && row.apart !== true) {
      throw refusalFromServer(
        `Rows ${rowOf(before)} and ${rowOf(row)} are one camper written two ways. Write them one way in the sheet, then choose it again.`
      );
    }
    first.set(key, row);
  }
}

function matchOf(
  row: SheetCamper,
  found: readonly Camper[],
  words: Words
): Match {
  const isAsked =
    found.length > 1 || (found.length === 1 && row.apart === true);
  const asked = isAsked ? found : null;
  if (row.newCamper === true) {
    return { row, camper: null, asked, isUnsettled: false };
  }
  if (row.camperId === null) {
    const camper = isAsked ? null : (found[0] ?? null);
    return { row, camper, asked, isUnsettled: isAsked };
  }
  const camper = found.find(({ id }) => id === row.camperId);
  if (camper === undefined) {
    throw refusalFromServer(
      `${rowWords(row)}the ${words.sIn("Camper")} chosen for this row is not one of this name in the season. Check the file again.`
    );
  }
  return { row, camper, asked, isUnsettled: false };
}

function refuseOneTwice(matches: readonly Match[], words: Words): void {
  const rows = new Map<string, SheetCamper>();
  for (const { row, camper } of matches) {
    if (camper === null) {
      continue;
    }
    const before = rows.get(camper.id);
    if (before !== undefined) {
      throw refusalFromServer(
        `Rows ${rowOf(before)} and ${rowOf(row)} are one ${words.sIn("Camper")} here. Choose another for one of them.`
      );
    }
    rows.set(camper.id, row);
  }
}

/** Each row's camper, in the sheet's order. The season's are found the first added first. */
export function matched(
  camp: Pick<CampInTab, "kept">,
  { season }: Pick<FullSetup, "season">,
  rows: readonly SheetCamper[],
  words: Words
): Match[] {
  refuseTwoWays(rows);
  const byKey = new Map<string, Camper[]>();
  for (const one of camp.kept("campers")) {
    if (one.season === season.id) {
      byKey.set(keyOf(one), [...(byKey.get(keyOf(one)) ?? []), one]);
    }
  }
  const matches = rows.map((row) =>
    matchOf(row, byKey.get(keyOf(row)) ?? [], words)
  );
  refuseOneTwice(matches, words);
  return matches;
}

/** Refuses a save while which camper a row is hasn't been said. */
export function refuseUnsettled(matches: readonly Match[], words: Words): void {
  const open = matches.find(({ isUnsettled }) => isUnsettled);
  if (open !== undefined) {
    throw refusalFromServer(
      `${rowWords(open.row)}more than one ${words.sIn("Camper")} in this season has this name. Choose which, or a new one.`
    );
  }
}

const ORDINALS = ["first", "second", "third", "fourth", "fifth"];
const ordinal = (n: number): string => ORDINALS[n - 1] ?? `${String(n)}th`;

/** "Ari Green, Oak"; those that read the same are told apart by when each was added. */
function picksOf(
  campers: readonly Camper[],
  bunkOf: ReadonlyMap<string, string>
): object[] {
  const said = campers.map(({ id, name }) => {
    const bunk = bunkOf.get(id);
    return `${oneSpaced(name)}${bunk === undefined ? "" : `, ${bunk}`}`;
  });
  const alike = (label: string): string => label.toLowerCase();
  return campers.map(({ id }, i) => {
    const label = said[i] ?? "";
    const isSame = (other: string): boolean => alike(other) === alike(label);
    const nth = said.slice(0, i + 1).filter(isSame).length;
    return {
      id,
      label:
        said.filter(isSame).length > 1
          ? `${label}, added ${ordinal(nth)}`
          : label
    };
  });
}

/** Each camper's group in the choices they made last (ChoicesWhichCamper). */
function bunksOf(
  camp: Pick<CampInTab, "kept">,
  { groups }: Pick<FullSetup, "groups">
): Map<string, string> {
  const madeAt = new Map(
    camp.kept("electiveRuns").map(({ id, createdAt }) => [id, createdAt])
  );
  const nameOf = new Map(groups.map(({ id, name }) => [id, name]));
  return new Map(
    byText(
      camp.kept("camperChoices"),
      ({ run, id }) => `${madeAt.get(run) ?? ""} ${id}`
    ).flatMap(({ camper, group }) => {
      const name = group === null ? undefined : nameOf.get(group);
      return name === undefined ? [] : [[camper, name] as const];
    })
  );
}

/** "Which camper is row 7?" for each row it is asked of, answered or not, so an answer can be changed. */
export function questions(
  camp: Pick<CampInTab, "kept">,
  now: Pick<FullSetup, "groups">,
  matches: readonly Match[]
): object[] {
  const bunkOf = bunksOf(camp, now);
  return matches.flatMap(({ row, asked }, index) =>
    asked === null
      ? []
      : [{ index, row: row.row, choices: picksOf(asked, bunkOf) }]
  );
}
