import { createElement } from "lwc";
import ManualBuild from "c/manualBuild";
import getDraft from "@salesforce/apex/ManualBuildController.getDraft";
import saveSlots from "@salesforce/apex/ManualBuildController.saveSlots";
import getSetupChanges from "@salesforce/apex/SetupMatchController.getSetupChanges";
import getVersions from "@salesforce/apex/SchedulesController.getVersions";
import { buildTerms } from "c/terms";
import { nsRecord } from "test-support/namespace";
import { drawnDots, find, findAll, whyLines } from "test-support/week-editor";
import { day, draft } from "../../weekEditor/__tests__/data/draftFixture";
import { flush } from "test-support/flush";

// Greg, 2026-12-26: "the only dot I want to see is the one on publish". Manual Build draws no dot
// but Publish's "changed since published", in a week that has an activity over its limit, a cell
// setup changed, a full rain plan and something left out; the Build list still names each problem
// (CORE-6.1). Synthetic camp: draftFixture, with the setup below.

const apex = () => ({ default: jest.fn() });
jest.mock("@salesforce/apex/ManualBuildController.getDraft", () => apex(), {
  virtual: true
});
jest.mock(
  "@salesforce/apex/ManualBuildController.startBlankWeek",
  () => apex(),
  { virtual: true }
);
jest.mock("@salesforce/apex/ManualBuildController.saveSlots", () => apex(), {
  virtual: true
});
jest.mock("@salesforce/apex/ManualBuildController.addActivity", () => apex(), {
  virtual: true
});
jest.mock(
  "@salesforce/apex/SetupMatchController.getSetupChanges",
  () => apex(),
  { virtual: true }
);
jest.mock("@salesforce/apex/SchedulesController.getVersions", () => apex(), {
  virtual: true
});

// Swim: 1 to 2 a week. Soccer: 2 to 3 a week, one bunk at a time. Both bunks are in Juniors.
const SETUP = nsRecord({
  season: { Id: "se1", Name: "Summer 2026" },
  weeks: [{ Id: "w1", Name: "Week 1" }],
  programs: [
    {
      program: { Id: "p1", Name: "Main" },
      divisions: [
        {
          division: { Id: "dv1", Name: "Juniors" },
          groups: [
            { Id: "g1", Name: "Bunk 1", Division__c: "dv1" },
            { Id: "g2", Name: "Bunk 2", Division__c: "dv1" }
          ]
        }
      ],
      fixedActivities: [{ Id: "f1", Name: "Flagpole", Location__c: null }],
      recurringActivities: []
    }
  ],
  activities: [
    {
      Id: "a1",
      Name: "Swim",
      TimesPerWeekMin__c: 1,
      TimesPerWeekMax__c: 1,
      NoGroupLimit__c: true
    },
    {
      Id: "a3",
      Name: "Soccer",
      TimesPerWeekMin__c: 2,
      TimesPerWeekMax__c: 3,
      GroupsAtOnce__c: 1,
      NoGroupLimit__c: false
    }
  ],
  locations: []
});
const LABELS = [
  { term: "Group", singular: "Bunk", plural: "Bunks", isCustom: true },
  { term: "TimeBlock", singular: "Period", plural: "Periods", isCustom: true }
];
const FLAGPOLE = { kind: "F", id: "f1", name: "Flagpole", gone: false };
const SWIM = { kind: "A", id: "a1", name: "Swim", gone: false };
const SOCCER = { kind: "A", id: "a3", name: "Soccer", gone: false };

/**
 * A draft as the server sends it: with the season's activity and location records, the program's
 * groups (with their divisions), and its fixed and recurring activities.
 */
function withRecords(start, setup = SETUP) {
  const program = setup.programs[0];
  return {
    ...start,
    activityRecords: setup.activities,
    locationRecords: setup.locations,
    groupRecords: program.divisions.flatMap((d) => d.groups),
    fixedActivityRecords: program.fixedActivities,
    recurringActivityRecords: program.recurringActivities
  };
}

const MONDAY = "2026-06-29";
const PREVIEW = {
  revisions: "r1",
  closedActivityIds: [],
  problem: null,
  dots: [{ key: `${MONDAY}|g1|t2`, words: "Its Periods changed" }],
  changes: [
    {
      key: "k1",
      dateValue: MONDAY,
      summary: null,
      takesChoices: false,
      lines: [
        {
          place: "Bunk 1 · Monday · Period 2",
          before: "Soccer",
          after: "Open",
          reason: "Its Periods changed"
        }
      ]
    }
  ]
};

/**
 * Bunk 1 and Bunk 2 at Soccer together (it takes one bunk at once) and Bunk 1 at Swim twice in the
 * week (once is its most); Monday's Soccer for Bunk 1 had no room in its rain plan; one cell was left
 * Open when the week started and one placement had no room.
 */
function problemWeek(changedSince) {
  const start = draft([FLAGPOLE, SOCCER, SWIM], ["1,2,3", "1,2,"]);
  start.schedule.days[1] = day("2026-06-30", [FLAGPOLE, SWIM], ["1,2,", ","]);
  start.schedule.days[0] = { ...start.schedule.days[0], rain: ["g1|t2|a3"] };
  start.activities = start.activities.map((a) => {
    return a.id === "a1" ? { ...a, maxPerWeek: 1 } : a;
  });
  return {
    ...start,
    leftOut: ["Tuesday: not in this Session"],
    notPlaced: ["Art · Bunk 1 · Monday · Period 2"],
    published: {
      id: "pub1",
      publishedAt: "2026-10-18T10:00:00.000Z",
      publishedBy: "Pat Director",
      changedSince
    }
  };
}

async function render(start) {
  getDraft.mockResolvedValue(withRecords(start));
  getVersions.mockResolvedValue([]);
  getSetupChanges.mockResolvedValue(PREVIEW);
  saveSlots.mockImplementation(() =>
    Promise.resolve({ conflicts: [], schedule: start.schedule })
  );
  const element = createElement("c-manual-build", { is: ManualBuild });
  element.terms = buildTerms(LABELS);
  element.setup = SETUP;
  document.body.appendChild(element);
  await flush();
  return element;
}

describe("CORE-6.14: c-manual-build: no dot but Publish's", () => {
  afterEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
    jest.resetAllMocks();
  });

  it("draws none for what is over, what setup changed, a full rain plan or what was left out; the list still names each", async () => {
    const element = await render(problemWeek(false));
    const lines = whyLines(element).join(" | ");
    expect(lines).toContain("Over its limit of 1 Bunk at once");
    expect(lines).toContain("Its Periods changed");
    expect(lines).toContain("Rain plan full: choose another");
    // Over its weekly most, in the Build list's Over group, said in words.
    expect(find(element, "c-week-checks").measure.over.rows).toHaveLength(1);
    // What was left out and not placed say it in plain words first.
    expect(find(element, '[data-id="left-out-words"]').textContent).toBe(
      "Left Open: it couldn't go there this week"
    );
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
