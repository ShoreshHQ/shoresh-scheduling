/** The camp and its seasons: which there are, and a new one of either (Apex SeasonSetupController). */
import { name } from "../../../screens/records/records.ts";
import type { SeasonSetup } from "../../../screens/records/setup.ts";
import { id, record } from "../../../screens/records/shape.ts";
import { REQUIRED_BLANK } from "../../../screens/setup/names.ts";
import { NEW_SEASON } from "../../../screens/setup/season.ts";
import type { Sent } from "./calls.ts";
import type { CampInTab } from "./camp.ts";
import { refusalFromServer } from "./errors.ts";
import type { Row } from "./fields.ts";
import { cantSave, Edit, newId } from "./setup-edit.ts";
import { CAMP, seasonRow } from "./translate.ts";
import { setupWordsOf } from "./words.ts";

/** What a person calls a camp they begin here: a camp's file has no name of its own. */
const NAMED = "campNamed";
const campNamed = record({ id, name });

/** The one camp here, or none until it is begun. */
export async function campRows(camp: CampInTab): Promise<Row[]> {
  const Name =
    camp.kept(NAMED, campNamed)[0]?.name ?? (await camp.nameInFile());
  return Name === null ? [] : [{ Id: CAMP, Name }];
}

/** Begins the camp, and answers its id. */
export function nameCamp(camp: CampInTab, sent: unknown): string {
  const typed = typeof sent === "string" ? sent.trim() : "";
  if (typed === "") {
    throw refusalFromServer(REQUIRED_BLANK);
  }
  if (camp.kept(NAMED, campNamed).length > 0) {
    throw cantSave();
  }
  camp.keep([{ kind: NAMED, id: CAMP, row: { id: CAMP, name: typed } }]);
  return CAMP;
}

export const seasonRows = async (camp: CampInTab): Promise<Row[]> =>
  (await camp.seasons()).map((one) =>
    seasonRow(one, camp.isArchived(one.season.id))
  );

/** The season asked for, or a refusal in the camp's word for it (SeasonSetupReader). */
export async function seasonSetupOf(
  camp: CampInTab,
  { seasonId }: Sent
): Promise<SeasonSetup> {
  const words = setupWordsOf(await camp.campWords());
  return camp.setup(
    seasonId,
    refusalFromServer(
      `That ${words.sIn("Season")} wasn't found. Reload the page.`
    )
  );
}

/** A new season with nothing in it yet; the camp's own rules say what is wrong with it. */
export async function newSeason(camp: CampInTab, typed: Row): Promise<string> {
  const id = newId();
  await camp.addSeason(() => {
    const edit = new Edit();
    edit.put("add", "Season", {
      id,
      name: "",
      startDate: "",
      endDate: "",
      ...NEW_SEASON,
      ...typed
    });
    return { season: id, rows: edit.rows, beside: edit.beside };
  });
  return id;
}
