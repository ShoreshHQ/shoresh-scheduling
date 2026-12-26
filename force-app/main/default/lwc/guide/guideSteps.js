// Getting started's steps (CORE-6.17): each one a short name and the exact things to click, in
// the words on screen, drawn as a row of buttons; no sentences. The Salesforce clicks are
// Salesforce's own words in November 2026 (docs/try-camp-setup.md section 34). Screen names
// come from c/screens, so a camp that calls electives Chugim reads Chugim here too.
import { createSeasonLabel, newSeasonLabel, screenLabels } from "c/screens";
import { article, capital } from "c/terms";
// The button words come from the screens that own them (never typed again here), so a renamed
// button changes this row too.
import { PUBLISH_LABEL } from "c/buildScreen";
import {
  assignLabel,
  BUILD_MENU_LABEL,
  FINALIZE_LABEL,
  IMPORT_CHOICES_LABEL
} from "c/electiveSeats";
import { GENERATE_LABEL } from "c/generatedSchedule";
import { IMPORT_LIST_LABEL } from "c/listImport";

export const SAMPLE_CAMP_FILE = "Sample camp (made up).xlsx";
export const SAMPLE_ELECTIVES_FILE = "Sample electives (made up).csv";
export const SAMPLE_CHOICES_FILE = "Sample choices (made up).csv";

/** The steps, in order: [{ key, title, who, paths: [[click, ...]], sample }]. */
export function guideSteps(t) {
  const screens = screenLabels(t);
  return [
    {
      key: "people",
      title: "Give People Shoresh",
      who: "Salesforce admin",
      paths: [
        [
          "Setup",
          "Users",
          "The person's name",
          "Permission Set Assignments",
          "Edit Assignments"
        ],
        ["Shoresh Scheduler", "Add", "Save"]
      ]
    },
    { key: "sample", title: "Sample Camp", sample: true, paths: [] },
    {
      key: "season",
      title: capital(article(t.sIn("Season"))),
      // Season actions is the bare ▾ beside the season picker.
      paths: [
        ["▾", newSeasonLabel(t), createSeasonLabel(t)],
        [screens.roots, screens.import, SAMPLE_CAMP_FILE]
      ]
    },
    {
      key: "week",
      title: `Build ${article(t.sIn("Week"))}`,
      paths: [[screens.generatedSchedule, GENERATE_LABEL]]
    },
    {
      key: "electives",
      title: screens.electives,
      paths: [
        // The sample's elective set comes in empty: its list first, then the campers' choices.
        [screens.electives, IMPORT_LIST_LABEL, SAMPLE_ELECTIVES_FILE],
        [
          screens.electiveSeats,
          BUILD_MENU_LABEL,
          IMPORT_CHOICES_LABEL,
          SAMPLE_CHOICES_FILE,
          assignLabel(t),
          FINALIZE_LABEL
        ]
      ]
    },
    {
      key: "publish",
      title: PUBLISH_LABEL,
      paths: [[screens.generatedSchedule, PUBLISH_LABEL]]
    }
  ];
}
