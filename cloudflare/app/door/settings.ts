/** The camp's words, the terms and what is installed. */
import { labelsOf } from "./words.ts";
import type { Family } from "./door.ts";
import type { Here } from "./here.ts";

export const settings = ({ camp }: Here): Family => ({
  answers: {
    // The trial has no terms to accept (Greg's to settle): the page opens. They are read in Settings.
    "TermsGate.state": () =>
      Promise.resolve({ version: "", accepted: true, mayAccept: false }),
    "SeasonSetupController.getLabels": async () =>
      labelsOf({ campWords: await camp.campWords() }),
    "SeasonSetupController.campWordsBlockedReason": () =>
      Promise.resolve("This copy can't change the camp's words yet."),
    // No package is installed.
    "AppVersion.installedVersion": () => Promise.resolve(null),
    // A support code's detail isn't kept: the console has it (c/errors says so).
    "ErrorCodes.keepFromScreen": () => Promise.resolve(false)
  },
  parts: { seasonSetup: (setup) => ({ labels: labelsOf(setup) }) }
});
