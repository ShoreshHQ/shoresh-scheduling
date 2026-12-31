/** A choices sheet's campers as they are once saved (Apex ChoicesImportCampers). */
import type { CampInTab } from "../shared/camp.ts";
import { keyOf, type Match } from "./choices-match.ts";
import { isBlank, joined } from "./choices-merge.ts";
import { rowWords, TOO_LONG, type SheetCamper } from "./choices-sheet.ts";
import type { Camper } from "../shared/elective-rows.ts";
import { refusalFromServer } from "../shared/errors.ts";
import { newId } from "../shared/setup-edit.ts";
import type { Words } from "../shared/words.ts";

const MOST_NAME = 80;
/** The camper a row makes; a refusal says the sheet's row, never the name. */
function newCamper(row: SheetCamper, season: string): Camper {
  const name = (row.name ?? "").trim();
  const camperNumber = isBlank(row.camperNumber)
    ? null
    : row.camperNumber.trim();
  if (name === "") {
    throw refusalFromServer(
      `${rowWords(row)}Something required is blank. Fill it in and save again.`
    );
  }
  if (name.length > MOST_NAME || (camperNumber ?? "").length > MOST_NAME) {
    throw refusalFromServer(`${rowWords(row)}${TOO_LONG}`);
  }
  return {
    id: newId(),
    season,
    name,
    camperNumber,
    comment: joined(null, row.comment),
    withdrawn: false
  };
}

/** Each row's camper once saved: the one it is, with a comment that says something new, or a new one. */
export function campersAfter(
  camp: CampInTab,
  season: string,
  matches: readonly Match[],
  words: Words
): Camper[] {
  const isNumbered = (one: Pick<Camper, "camperNumber">): boolean =>
    !isBlank(one.camperNumber);
  const taken = new Set(
    camp
      .kept("campers")
      .filter((one) => one.season === season && isNumbered(one))
      .map(keyOf)
  );
  return matches.map(({ row, camper }) => {
    if (camper !== null) {
      return { ...camper, comment: joined(camper.comment, row.comment) };
    }
    const made = newCamper(row, season);
    if (isNumbered(made)) {
      if (taken.has(keyOf(made))) {
        throw refusalFromServer(
          `${rowWords(row)}Another ${words.sIn("Camper")} in this ${words.sIn("Season")} has this number.`
        );
      }
      taken.add(keyOf(made));
    }
    return made;
  });
}
