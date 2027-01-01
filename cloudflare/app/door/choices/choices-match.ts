/**
 * Which of the season's campers each row of a choices sheet is (Apex ChoicesCamperMatch, ELECT-2.7): by
 * number, else by name. A name more than one camper has is a question for the person, never a guess, and
 * no refusal names a camper.
 */
import type { CampInTab } from "../shared/camp.ts";
import type { Camper } from "../shared/elective-rows.ts";
import { byText, runsOfSeason } from "../elective-run.ts";
import { refusalFromServer } from "../shared/errors.ts";
import { rowWords, type SheetCamper } from "./choices-sheet.ts";
import { isBlank } from "./choices-merge.ts";
import type { FullSetup } from "../shared/setup-rows.ts";
import type { Words } from "../shared/words.ts";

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
  const byKey = Map.groupBy(
    camp.kept("campers").filter((one) => one.season === season.id),
    keyOf
  );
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
    const label = `${oneSpaced(name)}${bunk === undefined ? "" : `, ${bunk}`}`;
    return { id, label, alike: label.toLowerCase() };
  });
  const inAll = new Map<string, number>();
  for (const { alike } of said) {
    inAll.set(alike, (inAll.get(alike) ?? 0) + 1);
  }
  const soFar = new Map<string, number>();
  return said.map(({ id, label, alike }) => {
    const nth = (soFar.get(alike) ?? 0) + 1;
    soFar.set(alike, nth);
    return {
      id,
      label:
        (inAll.get(alike) ?? 0) > 1 ? `${label}, added ${ordinal(nth)}` : label
    };
  });
}

/** Each camper's group in the choices they made last (ChoicesWhichCamper). */
async function bunksOf(
  camp: Pick<CampInTab, "kept" | "inRuns" | "bring">,
  { groups, season }: Pick<FullSetup, "groups" | "season">
): Promise<Map<string, string>> {
  const runs = runsOfSeason(camp, season.id);
  await camp.bring(runs);
  const madeAt = new Map(
    camp.kept("electiveRuns").map(({ id, createdAt }) => [id, createdAt])
  );
  const nameOf = new Map(groups.map(({ id, name }) => [id, name]));
  return new Map(
    byText(
      camp.inRuns("camperChoices", runs),
      ({ run, id }) => `${madeAt.get(run) ?? ""} ${id}`
    ).flatMap(({ camper, group }) => {
      const name = group === null ? undefined : nameOf.get(group);
      return name === undefined ? [] : [[camper, name] as const];
    })
  );
}

/** "Which camper is row 7?" for each row it is asked of, answered or not, so an answer can be changed. */
export async function questions(
  camp: Pick<CampInTab, "kept" | "inRuns" | "bring">,
  now: Pick<FullSetup, "groups" | "season">,
  matches: readonly Match[]
): Promise<object[]> {
  if (matches.every(({ asked }) => asked === null)) {
    return [];
  }
  const bunkOf = await bunksOf(camp, now);
  // Every row of one name is asked about the same campers, so they are written once.
  const picks = new Map<readonly Camper[], object[]>();
  return matches.flatMap(({ row, asked }, index) => {
    if (asked === null) {
      return [];
    }
    const choices = picks.get(asked) ?? picksOf(asked, bunkOf);
    picks.set(asked, choices);
    return [{ index, row: row.row, choices }];
  });
}
