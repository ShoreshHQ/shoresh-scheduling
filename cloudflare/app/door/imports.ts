/** Files brought in: setup, lists, last year and choices. */
import { FIELD } from "c/schema";
import type { SeasonSetup } from "../../../screens/records/setup.ts";
import {
  bringInChoices,
  checkChoices,
  choicesSetup
} from "./choices/choices-import.ts";
import type { Family } from "./door.ts";
import { named } from "./shared/fields.ts";
import type { Here, Week } from "./shared/here.ts";
import { answersFor } from "./import/import-answers.ts";
import { openFiles, openText } from "./import/import-files.ts";
import {
  saveList,
  stampLastYear,
  stampNow,
  weeksIn
} from "./import/import-lists.ts";
import { importsOf } from "./import/import-log.ts";
import { notedIn } from "./import/import-noted.ts";
import { saveSetup } from "./import/import-setup.ts";
import { standingOf, untouchedIn } from "./import/import-standing.ts";
import { plansIn } from "./import/import-uses.ts";
import { undoImport } from "./import/import-undo.ts";
import { isImported, schedulesIn } from "./import/import-versions.ts";
import { SCHEDULES } from "./shared/schedules.ts";
import { Draft } from "./shared/setup-draft.ts";
import { fullSetup } from "./shared/setup-rows.ts";
import { CAMP, dayView, goneFrom } from "./shared/translate.ts";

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
  /** The week as it was imported, which a build is held to (GEN-8.19): the one brought in last. */
  const importedWeek = (week: Week): object | null => {
    const last = camp
      .kept(SCHEDULES)
      .filter(
        (one) =>
          isImported(one) &&
          one.program === week.program.id &&
          one.week === week.week.id
      )
      .at(-1);
    const isGone = goneFrom(week);
    return last === undefined
      ? null
      : { name: last.name, days: last.days.map((day) => dayView(day, isGone)) };
  };
  return {
    answers: {
      "ChoicesImportController.choicesSetup": ({ seasonId }) =>
        choicesSetup(camp, seasonId),
      "ChoicesImportController.checkChoices": ({ request }) =>
        checkChoices(camp, request),
      "ChoicesImportController.bringInChoices": ({ request }) =>
        bringInChoices(camp, clock, request),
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
      weekInputs: (week) => ({ engine: { imported: importedWeek(week) } }),
      roots: (setup) => ({ noted: notedIn(camp, setup) })
    }
  };
};
