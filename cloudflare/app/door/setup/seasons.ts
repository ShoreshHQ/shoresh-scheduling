/** The camp and its seasons: which there are, and a new one of either (Apex SeasonSetupController). */
import type { SeasonSetup } from "../../../../screens/records/setup.ts";
import { REQUIRED_BLANK } from "../../../../screens/setup/names.ts";
import { NEW_SEASON } from "../../../../screens/setup/season.ts";
import type { Sent } from "../shared/calls.ts";
import { seasonOrOpen, type CampInTab } from "../shared/camp.ts";
import { refusalFromServer } from "../shared/errors.ts";
import type { Row } from "../shared/fields.ts";
import { Edit, newId } from "../shared/setup-edit.ts";
import { CAMP, seasonRow } from "../shared/translate.ts";
import { setupWordsOf } from "../shared/words.ts";

/** What a camp is called: by a person who begins one here, or by its file. With neither, it is its first season's name. */
const NAMED = "campNamed";

/** The one camp here, or none until it is begun. */
export async function campRows(camp: CampInTab): Promise<Row[]> {
  // First, since what the file names is among what is kept only once the file has come.
  const inFile = await camp.nameInFile();
  const Name = camp.kept(NAMED)[0]?.name ?? inFile;
  return Name === null ? [] : [{ Id: CAMP, Name }];
}

/** Begins the camp, and answers its id. */
export function nameCamp(camp: CampInTab, sent: unknown): string {
  const typed = typeof sent === "string" ? sent.trim() : "";
  if (typed === "") {
    throw refusalFromServer(REQUIRED_BLANK);
  }
  if (camp.kept(NAMED).length > 0) {
    // Also what a second person is told, whose save is done again over the camp the first named.
    throw refusalFromServer(
      "Your camp already has a name. Reload the page to see it."
    );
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
    seasonOrOpen(seasonId),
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
