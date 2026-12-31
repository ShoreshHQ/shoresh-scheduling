/**
 * What bringing choices in does to a camper's saved ones and to the comment kept of them (Apex
 * CamperChoices, ParentComments): what a person changed stays, whatever the sheet says (ELECT-2.6).
 */
import type { CamperChoices } from "../shared/elective-rows.ts";
import type { SheetChoice } from "./choices-sheet.ts";

export type Choices = CamperChoices["choices"];

export const isBlank = (text: string | null): text is null =>
  text === null || text.trim() === "";
export const cut = (text: string, most: number): string =>
  text.slice(0, most).toWellFormed();

/** A name as camps type it (FoundByName.fold): spacing, capitals and punctuation aside, "&" as "and". */
export const fold = (name: string | null): string =>
  (name ?? "")
    .toLowerCase()
    .replaceAll(/[&+]/g, " and ")
    .replaceAll(/[^\p{L}\p{N}]+/gu, "");

/** The choices by what they are, not how or in what order they were written down. */
const signature = (choices: readonly SheetChoice[]): string =>
  JSON.stringify(
    choices
      .map(({ l, a, n, r, k, d, p }) =>
        JSON.stringify([l ?? a ?? fold(n), r, k, fold(d), fold(p)])
      )
      .sort()
  );
export const areSame = (
  some: readonly SheetChoice[],
  others: readonly SheetChoice[]
): boolean => signature(some) === signature(others);

/** Whether a person changed them: marked so, or no longer what was last brought in. */
export const isByHand = ({
  manualChange,
  choices,
  importedChoices
}: CamperChoices): boolean =>
  manualChange ||
  (importedChoices !== null && !areSame(choices, importedChoices));

/** The camper's choices once the sheet's are brought in, and whether a person's own stayed. */
export function merged(
  had: CamperChoices | undefined,
  sheet: { readonly choices: Choices; readonly group: string | null },
  fresh: Pick<CamperChoices, "id" | "run" | "camper">
): { readonly row: CamperChoices; readonly isKept: boolean } {
  const { choices, group } = sheet;
  if (had === undefined) {
    return {
      row: {
        ...fresh,
        group,
        choices,
        importedChoices: choices,
        manualChange: false
      },
      isKept: false
    };
  }
  const isKept = isByHand(had);
  return {
    row: {
      ...had,
      group: group ?? had.group,
      choices: isKept ? had.choices : choices,
      importedChoices: choices
    },
    isKept
  };
}

const MOST_COMMENT = 32_768;
/** The saved comment and the sheet's: a blank erases nothing, and the same words aren't added twice. */
export function joined(
  saved: string | null,
  sheet: string | null
): string | null {
  const given = (sheet ?? "").trim();
  if (given === "" || saved?.includes(given)) {
    return saved;
  }
  return cut(isBlank(saved) ? given : `${saved}\n${given}`, MOST_COMMENT);
}
