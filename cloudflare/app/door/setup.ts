/** A season's setup: its rows, dates, weeks and copies. */
import { OBJECT } from "c/schema";
import { refusalFromServer } from "./errors.ts";
import { CAMP, seasonRow, seasonSetup } from "./translate.ts";
import { labelsOf } from "./words.ts";
import { draftOf, textOr } from "./here.ts";
import type { Door, Sent } from "./calls.ts";
import type { Here } from "./here.ts";

const LONGEST_NAME = 80;

export const setup = ({ camp, setup, opened }: Here): Door => ({
  "SeasonSetupController.getCamps": async () => [
    { Id: CAMP, Name: (await setup()).season.name }
  ],
  "SeasonSetupController.getSeasons": async () => [seasonRow(await setup())],
  "SeasonSetupController.getSeasonSetupInCamp": async () => {
    const week = await opened();
    return seasonSetup(week, draftOf(week), labelsOf(week));
  },
  "SetupTablesController.saveRow": async ({ record, seen }: Sent) => {
    const wanted = (record ?? {}) as Sent;
    const was = (seen ?? {}) as Sent;
    const { sobjectType, Id: id, ...fields } = wanted;
    const only = Object.keys(fields);
    if (
      sobjectType !== OBJECT["Group"] ||
      typeof id !== "string" ||
      only.length !== 1 ||
      only[0] !== "Name"
    ) {
      console.error("Not saved here yet:", sobjectType, only);
      throw refusalFromServer("This copy can only change a group's name.");
    }
    const group = (await setup()).groups.find((one) => one.id === id);
    if (group === undefined) {
      throw refusalFromServer("That was removed. Reload the page.");
    }
    const name = textOr(fields["Name"], "").trim();
    if (name === "") {
      throw refusalFromServer(
        "Something required is blank. Fill it in and save again."
      );
    }
    if (name.length > LONGEST_NAME) {
      throw refusalFromServer(
        "Something typed is too long. Shorten it and save again."
      );
    }
    // Compare and set, as RowSaves does: someone else's name is never written over unseen.
    if (was["Name"] !== group.name && name !== group.name) {
      return {
        id: null,
        changed: ["Name"],
        theirs: { Id: id, Name: group.name }
      };
    }
    try {
      camp.renameGroup(id, name);
    } catch {
      throw refusalFromServer(
        "This browser didn't keep it. A private window may keep nothing."
      );
    }
    return { id, changed: [] };
  }
});
