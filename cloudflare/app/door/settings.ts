/** The camp's words, the terms and what is installed. */
import { savingWords } from "./camp-words.ts";
import { labelsOf } from "./words.ts";
import type { Family } from "./door.ts";
import type { Here } from "./here.ts";

export const settings = ({ camp, setup }: Here): Family => {
  const saveWords = savingWords(camp);
  return {
    answers: {
      // The trial has no terms to accept (Greg's to settle): the page opens. They are read in Settings.
      "TermsGate.state": () =>
        Promise.resolve({ version: "", accepted: true, mayAccept: false }),
      "SeasonSetupController.getLabels": async () => labelsOf(await setup()),
      // Anyone here may (CampLabelSaves.whyCannotEdit): none of the reasons it gives is so.
      "SeasonSetupController.campWordsBlockedReason": () =>
        Promise.resolve(null),
      "SeasonSetupController.saveCampLabels": ({ labels }) => saveWords(labels),
      // No package is installed.
      "AppVersion.installedVersion": () => Promise.resolve(null),
      // A support code's detail isn't kept: the console has it (c/errors says so).
      "ErrorCodes.keepFromScreen": () => Promise.resolve(false)
    },
    parts: { seasonSetup: (setup) => ({ labels: labelsOf(setup) }) }
  };
};
