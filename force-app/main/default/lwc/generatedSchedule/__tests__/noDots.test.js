import { createElement } from "lwc";
import GeneratedSchedule from "c/generatedSchedule";
import { drawnDots, find, findAll, whyLines } from "test-support/week-editor";
import getInputs from "@salesforce/apex/GeneratedScheduleController.getInputs";
import saveWeekOnServer from "@salesforce/apex/GeneratedScheduleController.saveWeek";
import getSetupChanges from "@salesforce/apex/SetupMatchController.getSetupChanges";
import getVersions from "@salesforce/apex/SchedulesController.getVersions";
import { buildTerms } from "c/terms";
import { nsRecord } from "test-support/namespace";
import { PROGRAM, SCHEDULE, WEEK, camp, dateAt } from "./data/camp";
import { flush } from "test-support/flush";

// Greg, 2026-12-26: "the only dot I want to see is the one on publish". Generated Schedule draws no
// dot but Publish's "changed since published", in a week that has an activity over its limit, a
// cell setup changed, a full rain plan and a placement with no room; the Build list still names
// each (CORE-6.1). Synthetic data only.

const apex = () => ({ default: jest.fn() });
jest.mock(
  "@salesforce/apex/GeneratedScheduleController.getInputs",
  () => apex(),
  { virtual: true }
);
jest.mock(
  "@salesforce/apex/GeneratedScheduleController.saveWeek",
  () => apex(),
  { virtual: true }
);
jest.mock(
  "@salesforce/apex/SetupMatchController.getSetupChanges",
  () => apex(),
  { virtual: true }
);
jest.mock("@salesforce/apex/SchedulesController.getVersions", () => apex(), {
  virtual: true
});

const SETUP = nsRecord({
  season: { Id: "a0Z000000000001AAA", Name: "Summer 2026" },
  weeks: [{ Id: WEEK, Name: "Week 1" }],
  programs: [
    {
      program: { Id: PROGRAM, Name: "Main", Monday__c: true },
      divisions: [
        {
          division: { Id: "a0D000000000001AAA", Name: "Juniors" },
          groups: [{ Id: "a0G000000000001AAA" }]
        }
      ],
      timeBlocks: [{ Id: "a0B000000000001AAA", Name: "Period 1" }]
    }
  ],
  activities: [{ Id: "a0A000000000001AAA", Name: "Swim" }],
  locations: []
});
const terms = buildTerms([
  { term: "Group", singular: "Bunk", plural: "Bunks", isCustom: true }
]);

const REVISION = "2026-06-29:1";
const BUNK_1 = "a0G000000000001AAA";
const PERIOD_2 = "a0B000000000003AAA";
const SWIM = "a0A000000000001AAA";

const PREVIEW = {
  revisions: REVISION,
  changes: [
    {
      key: "k1",
      dateValue: dateAt(0),
      summary: null,
      takesChoices: false,
      lines: [
        {
          place: "Bunk 1 · Monday · Period 2",
          before: "Swim",
          after: "Open",
          reason: "Its Periods changed"
        }
      ]
    }
  ],
  dots: [
    { key: `${dateAt(0)}|${BUNK_1}|${PERIOD_2}`, words: "Its Periods changed" }
  ],
  closedActivityIds: [],
  problem: null
};

/**
 * Two bunks at Swim in Period 1 (it takes one bunk at once); Bunk 1's Swim in Period 2 had no
 * room in its rain plan; a placement had no room when the week was built.
 */
function problemWeek(changedSince) {
  const inputs = camp({
    bunks: [{ name: "Bunk 1" }, { name: "Bunk 2" }],
    days: 1,
    blocks: [
      { name: "Flag", start: "08:30", end: "09:00" },
      { name: "Period 1", start: "09:00", end: "10:00" },
      { name: "Period 2", start: "10:00", end: "11:00" }
    ],
    activities: [{ name: "Swim", min: 0, max: 5, atOnce: 1 }],
    scheduleId: SCHEDULE,
    notPlaced: ["Art · Bunk 2 · Monday · Period 2"]
  });
  inputs.revision = REVISION;
  inputs.days = inputs.days.map((day) => ({
    ...day,
    items: [...day.items, { kind: "A", id: SWIM, name: "Swim", gone: false }],
    rows: ["1,2,2", "1,2,"],
    rain: [`${BUNK_1}|${PERIOD_2}|${SWIM}`]
  }));
  inputs.published = {
    id: SCHEDULE,
    publishedAt: "2026-10-18T14:04:00.000Z",
    publishedBy: "Pat",
    origin: "Generated",
    changedSince
  };
  return inputs;
}

async function render(inputs) {
  getInputs.mockResolvedValue(inputs);
  getVersions.mockResolvedValue([]);
  getSetupChanges.mockResolvedValue(PREVIEW);
  saveWeekOnServer.mockResolvedValue({});
  const element = createElement("c-generated-schedule", {
    is: GeneratedSchedule
  });
  element.terms = terms;
  element.setup = SETUP;
  document.body.appendChild(element);
  await flush();
  return element;
}

describe("CORE-6.14: c-generated-schedule: no dot but Publish's", () => {
  afterEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
    jest.resetAllMocks();
  });

  it("draws none for what is over, what setup changed, a full rain plan or what had no room; the list still names each", async () => {
    const element = await render(problemWeek(false));
    const lines = whyLines(element).join(" | ");
    expect(lines).toContain("Over its limit of 1 Bunk at once");
    expect(lines).toContain("Its Periods changed");
    expect(lines).toContain("Rain plan full: choose another");
    expect(find(element, '[data-id="not-placed-words"]').textContent).toBe(
      "Not placed: the cell was taken"
    );
    // A changed setup is a line in that list too, in the menu foot's words (found without scrolling).
    expect(find(element, "c-week-checks").setupChanged).toBe(true);
    expect(drawnDots(element)).toEqual({ inPublish: 0, outsidePublish: [] });
    // The chosen row of a bar menu is marked with the check the left menu draws (tokens.css, drawn
    // from the row's checked state, pinned in the tokens test): no dot beside it. Any checked row
    // that is open here must be one of those rows.
    const chosen = findAll(element, '[aria-checked="true"]');
    chosen.forEach((row) => {
      expect(row.classList.contains("scheduler-pop-row")).toBe(true);
      expect(row.querySelector("c-dot, .scheduler-look-mark")).toBeNull();
    });
  });

  it("draws Publish's when the week changed since it was published", async () => {
    const element = await render(problemWeek(true));
    const { inPublish, outsidePublish } = drawnDots(element);
    expect(inPublish).toBeGreaterThan(0);
    expect(outsidePublish).toEqual([]);
  });
});
