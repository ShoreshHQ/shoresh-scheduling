/**
 * import_last_year (connect/lastYear.js) when the plan Add would save can't be worked out: the
 * AI hears why in the screen's sentence (c/shoreshImport flow.js) with no support code, which only
 * the screen can keep, never a plan quietly missing.
 * No Salesforce here: the sf command line is a stand-in. Made-up camp.
 */
const { call: callAs } = require("../client");
const { FAMILIES } = require("../families");

const LWC = "../../force-app/main/default/lwc";

// The plan Add would save is worked out by the engine; here it fails as a bug in it would.
jest.mock("c/shoreshImportEngine", () => {
  const actual = jest.requireActual("c/shoreshImportEngine");
  return { ...actual, planFor: jest.fn(actual.planFor) };
});

/** The imports family's modules from their source, shaped as the connector shapes them. */
const imports = async () =>
  FAMILIES.imports.shape(
    FAMILIES.imports.modules.map((name) =>
      require(`${LWC}/${name.replace(".", "/")}.js`)
    )
  );

const setup = {
  season: { Id: "a00000000000001AAA", Name: "Summer 2026" },
  weeks: [],
  weekExceptions: [],
  programs: [],
  activities: [],
  locations: [],
  locationTypes: [],
  schedules: [],
  labels: [],
  electives: { sets: [], offerings: [], linkedChoices: [] }
};
const read = JSON.stringify({
  season: "Summer 2026",
  setup,
  answers: [],
  imported: {},
  seen: "s1"
});
const files = ["Bunk 1", "Bunk 2"].map((g) => ({
  file_name: `Camp - ${g}.csv`,
  csv_text: [
    "Time,Monday,Tuesday",
    "Period 1 9:00-9:45,Archery,Swim",
    "Period 2 9:50-10:35,Swim,Arts",
    "Lunch 11:30-12:15,Lunch,Lunch"
  ].join("\n")
}));

/** One call, Salesforce answering with what the screen reads; what was sent is kept. */
async function send(input) {
  const sent = [];
  const done = await callAs("import_last_year", input, {
    camp: async () => ({ namespace: "", version: null }),
    run: async (args, stdin) => {
      sent.push({ args, stdin });
      return `HTTP/1.1 200\n\n${read}`;
    },
    imports
  });
  return { done, sent };
}

describe("import_last_year: a plan that can't be made", () => {
  beforeEach(() => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    const { planFor } = require(
      `${LWC}/shoreshImportEngine/shoreshImportEngine.js`
    );
    planFor.mockImplementation(() => {
      throw new TypeError("Cannot read properties of undefined");
    });
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  // API-1.84, CORE-6.15
  it("aPlanThatCantBeMadeIsSaidWithNoCodeItCantKeep: the review and a save say why in the screen's sentence, with no support code, and nothing is sent", async () => {
    const said = /This file can't be added yet\. Try again\.$/m;
    const review = await send({ season: "Summer 2026", files });
    expect(review.done.ok).toBe(true);
    expect(review.done.text).toMatch(said);
    // The connector can't keep a code in the camp's org, so it gives none.
    expect(review.done.text).not.toMatch(/For support/);
    expect(review.done.text).not.toMatch(/Ready to save/);
    expect(review.done.text).not.toMatch(/can't be saved yet/);

    const saved = await send({
      season: "Summer 2026",
      files,
      save: true,
      seen: "s1"
    });
    expect(saved.done.ok).toBe(false);
    expect(saved.done.text).toBe(
      "Nothing was saved. This file can't be added yet. Try again."
    );
    // Only the read: no plan went to Salesforce.
    expect(saved.sent).toHaveLength(1);
  });
});
