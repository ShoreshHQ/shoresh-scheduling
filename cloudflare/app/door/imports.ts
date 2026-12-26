/** Files brought in: setup, lists, last year and choices. */
import { FIELD } from "c/schema";
import type { SeasonSetup } from "../../../screens/records/setup.ts";
import type { Family } from "./door.ts";
import { named } from "./fields.ts";
import type { Here } from "./here.ts";
import { answersFor } from "./import-answers.ts";
import { openFiles, openText } from "./import-files.ts";
import { saveList, stampLastYear, stampNow, weeksIn } from "./import-lists.ts";
import { importsOf } from "./import-log.ts";
import { notedIn } from "./import-noted.ts";
import { saveSetup } from "./import-setup.ts";
import { standingOf, untouchedIn } from "./import-standing.ts";
import { plansIn } from "./import-uses.ts";
import { undoImport } from "./import-undo.ts";
import { schedulesIn } from "./import-versions.ts";
import { Draft } from "./setup-draft.ts";
import { fullSetup } from "./setup-rows.ts";
import { CAMP } from "./translate.ts";

export const imports = (
  { camp, whole }: Here,
  clock: () => Date = () => new Date()
): Family => {
  /** The season's last import, for its Undo; none once that is undone (an earlier one never is). */
  const lastImport = ({
    season
  }: SeasonSetup): Record<string, unknown> | null => {
    const [last] = importsOf(camp, season.id);
    return last?.undoneAt !== null
      ? null
      : {
          Id: last.id,
          CreatedDate: last.createdAt,
          ...(last.files !== null && {
            [named(FIELD, "Import", "Files")]: last.files
          }),
          ...(last.open.length > 0 && {
            [named(FIELD, "Import", "Open")]: openText(last.open)
          })
        };
  };
  return {
    answers: {
      "ImportController.getSetupToReview": async ({ seasonId }) => {
        // The stamp first: a change between the two is refused needlessly, never missed.
        const seen = await stampNow(camp, seasonId);
        return {
          ...(await whole("seasonSetup", await camp.setup(seasonId))),
          seen
        };
      },
      "ImportController.getLastYearToReview": async ({ seasonId }) => {
        const seen = await stampLastYear(camp, seasonId);
        return {
          ...(await whole("seasonSetup", await camp.setup(seasonId))),
          seen
        };
      },
      "ImportController.getImported": async ({ seasonId }) => {
        const now = await camp.setup(seasonId);
        const built = await weeksIn(camp, seasonId);
        const draft = new Draft(fullSetup(now, camp));
        const schedules = schedulesIn(camp, now);
        return standingOf(draft, untouchedIn(camp, draft), {
          built,
          schedules,
          plans: plansIn(camp, draft, schedules)
        });
      },
      "ImportController.getOpenFiles": async ({ importId }) =>
        Promise.resolve(openFiles(camp, importId)),
      "ImportController.saveSetup": ({ plan }) => saveSetup(camp, clock, plan),
      "ImportController.getAnswers": ({ campId }) =>
        Promise.resolve(campId === CAMP ? answersFor(camp) : []),
      "ImportController.saveList": ({ plan }) => saveList(camp, clock, plan),
      "ImportController.saveWorkbook": ({ plan }) =>
        saveList(camp, clock, plan, "worksheet"),
      "ImportController.undoImport": ({ importId }) =>
        undoImport(camp, clock, importId)
    },
    parts: {
      seasonSetup: (setup) => ({
        lastImport: lastImport(setup),
        lastFromOutside: []
      }),
      weekInputs: () => ({ engine: { imported: null } }),
      roots: (setup) => ({ noted: notedIn(camp, setup) })
    }
  };
};
