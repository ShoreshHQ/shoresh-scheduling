/** Files brought in: setup, lists, last year and choices. */
import { FIELD } from "c/schema";
import type { Family } from "./door.ts";
import { named } from "./fields.ts";
import type { Here } from "./here.ts";
import { answersFor } from "./import-answers.ts";
import { saveList, stampNow } from "./import-lists.ts";
import { importsOf } from "./import-log.ts";
import { undoImport } from "./import-undo.ts";
import { CAMP } from "./translate.ts";

export const imports = (
  { camp, whole }: Here,
  clock: () => Date = () => new Date()
): Family => {
  /** The season's last import, for its Undo; none once that is undone (an earlier one never is). */
  const lastImport = (): Record<string, unknown> | null => {
    const [last] = importsOf(camp);
    return last?.undoneAt !== null
      ? null
      : {
          Id: last.id,
          CreatedDate: last.createdAt,
          ...(last.files !== null && {
            [named(FIELD, "Import", "Files")]: last.files
          })
        };
  };
  return {
    answers: {
      "ImportController.getSetupToReview": async () => {
        // The stamp first: a change between the two is refused needlessly, never missed.
        const seen = await stampNow(camp);
        return { ...(await whole("seasonSetup", await camp.setup())), seen };
      },
      "ImportController.getAnswers": ({ campId }) =>
        Promise.resolve(campId === CAMP ? answersFor(camp) : []),
      "ImportController.saveList": ({ plan }) => saveList(camp, clock, plan),
      "ImportController.saveWorkbook": ({ plan }) =>
        saveList(camp, clock, plan, "worksheet"),
      "ImportController.undoImport": ({ importId }) =>
        undoImport(camp, clock, importId)
    },
    parts: {
      seasonSetup: () => ({ lastImport: lastImport(), lastFromOutside: [] }),
      weekInputs: () => ({ engine: { imported: null } }),
      roots: () => ({ noted: [] })
    }
  };
};
