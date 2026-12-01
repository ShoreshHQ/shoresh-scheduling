/*
 * The import review (flow.js reviewStarted, reviewChanged, reviewSavePlan), through its interface
 * only: the state the screen and the connector both hold, and how it changes. Made-up camp.
 */
import { csvFile, planFor } from "c/shoreshImportEngine";
import { buildTerms } from "c/shoreshTerms";
import { nsRecord } from "shoresh-jest/namespace";
import { reviewChanged, reviewSavePlan, reviewStarted } from "../flow";

// The plan Add would save is worked out by the engine; one test fails it as a bug in it would.
jest.mock("c/shoreshImportEngine", () => {
  const actual = jest.requireActual("c/shoreshImportEngine");
  return { ...actual, planFor: jest.fn(actual.planFor) };
});

const SPEC = "kind|Specialty 4";
const earlier = (n, day, extra = {}) => ({
  key: `kind|Specialty ${n}`,
  answer: "fixed",
  byYou: true,
  byName: "Greg",
  answeredOn: day,
  savedAt: `${day}T12:00:00.000Z`,
  shape: "scattered|everyone|one",
  fromSuggestion: false,
  ...extra
});
// Three earlier answers that Specialty N is a fixed activity: a steady pattern (MEMO-5.1).
const STEADY = [
  earlier(1, "2026-07-03"),
  earlier(2, "2026-07-03", { fromSuggestion: true }),
  earlier(3, "2026-07-10", { fromSuggestion: true })
];

const day = (bunk2) =>
  [
    "Time,Bunk 1,Bunk 2",
    "9:00-9:45,Specialty 4,Specialty 4",
    "10:00-10:45,Lunch,Lunch",
    `11:00-11:45,Swim,${bunk2}`
  ].join("\n");

function input() {
  return {
    files: [
      csvFile("Monday.csv", day("Swim")),
      csvFile("Tuesday.csv", day("Specialty 4"))
    ],
    setup: nsRecord({
      season: { Id: "se1", Name: "Summer 2027", Camp__c: "c1" },
      weeks: [
        {
          Id: "w1",
          Name: "Week 1",
          StartDate__c: "2027-06-28",
          EndDate__c: "2027-07-02"
        }
      ],
      programs: [],
      activities: [],
      locations: []
    }),
    terms: buildTerms([]),
    layouts: {},
    imported: [],
    inUse: {},
    versionUses: {}
  };
}

const started = (rows = STEADY) =>
  reviewStarted(input(), { savedRows: rows, remembered: {} });

describe("the import review", () => {
  afterEach(() => {
    jest.restoreAllMocks();
    planFor.mockImplementation(
      jest.requireActual("c/shoreshImportEngine").planFor
    );
  });

  it("MEMO-5.1: starts with a steady pattern filled in on its own, and the plan Add would save", () => {
    const review = started();
    expect(review.answers[SPEC]).toBe("fixed");
    expect(Object.keys(review.autoApplied)).toEqual([SPEC]);
    expect(review.autoUndone).toEqual([]);
    expect(review.plan).not.toBeNull();
    expect(review.planError).toBeNull();
    expect(review.kept).not.toBeNull();
    // Same files, same answers, same review.
    const again = started();
    expect(again.answers).toEqual(review.answers);
    expect(again.plan).toEqual(review.plan);
  });

  it("MEMO-5.1: asked again, an answer filled in on its own is taken back and kept off", () => {
    const review = reviewChanged(started(), { askAgain: [SPEC] });
    expect(review.answers[SPEC]).toBeUndefined();
    expect(review.autoApplied).toEqual({});
    expect(review.autoUndone).toEqual([SPEC]);
    // An id that wasn't filled in on its own is not undone.
    const none = reviewChanged(started([]), { askAgain: [SPEC] });
    expect(none.autoUndone).toEqual([]);
  });

  it("MEMO-5.1: a person's own answer is theirs, and an empty one takes it back", () => {
    const own = reviewChanged(started(), { answers: { [SPEC]: "fixed" } });
    expect(own.answers[SPEC]).toBe("fixed");
    expect(own.autoApplied).toEqual({});
    const back = reviewChanged(own, { answers: { [SPEC]: null } });
    expect(back.answers[SPEC]).toBeUndefined();
    expect(back.autoApplied).toEqual({});
  });

  it("a place ticked, Bring back, Keep or Remove is set and leaves what was filled in on its own as it is", () => {
    const review = reviewChanged(started(), {
      marks: { [SPEC]: "fixed", "place|Lake": "add" }
    });
    expect(review.answers[SPEC]).toBe("fixed");
    expect(review.answers["place|Lake"]).toBe("add");
    expect(Object.keys(review.autoApplied)).toEqual([SPEC]);
  });

  it("a file's layout goes on every page of that file, and only that file", () => {
    const review = reviewChanged(started(), {
      layouts: { "Monday.csv": "byGroup" }
    });
    const pages = started().proposal.reading.pages;
    expect(pages.some((p) => p.file === "Monday.csv")).toBe(true);
    pages.forEach((p) => {
      expect(review.input.layouts[p.key]).toBe(
        p.file === "Monday.csv" ? "byGroup" : undefined
      );
    });
  });

  it("the save carries what was filled in on its own apart from the answers to learn from", () => {
    const plan = reviewSavePlan(started());
    expect(plan.autoApplied).toEqual([{ key: SPEC, answer: "fixed" }]);
    expect(plan.remember.map((r) => r.key)).not.toContain(SPEC);
  });

  it("INGEST-5.5: a plan that can't be worked out says why with one support code, until it can", () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    planFor.mockImplementation(() => {
      throw new TypeError("Cannot read properties of undefined");
    });
    const failing = started();
    expect(failing.plan).toBeNull();
    expect(failing.planError).toMatch(
      /^This file can't be added yet\. Try again\. For support: [A-Z0-9]{3}-[A-Z0-9]{3}\.$/
    );
    expect(reviewSavePlan(failing)).toBeNull();
    // Worked out again on a change: the same failure keeps its one message and code.
    const logged = console.error.mock.calls.length;
    const still = reviewChanged(failing, { askAgain: [SPEC] });
    expect(still.planError).toBe(failing.planError);
    expect(console.error.mock.calls.length).toBe(logged);
    // Once it can be made, the reason goes.
    planFor.mockImplementation(
      jest.requireActual("c/shoreshImportEngine").planFor
    );
    const fixed = reviewChanged(still, { answers: {} });
    expect(fixed.plan).not.toBeNull();
    expect(fixed.planError).toBeNull();
  });
});

// INGEST-1.12
describe("INGEST-1.12: a block ending at midnight holds Add", () => {
  const evening = (last) =>
    reviewStarted(
      {
        ...input(),
        files: [
          csvFile(
            "Evening Monday.csv",
            [
              "Time,Bunk 1,Bunk 2",
              "22:30-23:00,Campfire,Stars",
              `${last},Stars,Campfire`
            ].join("\n")
          )
        ]
      },
      { savedRows: [], remembered: {} }
    );

  it("INGEST-1.12: Add is off, saying what the save would refuse, before Add", () => {
    const review = evening("23:30-24:00");
    expect(review.plan).toBeNull();
    expect(review.planError).toBe(
      "“23:30-24:00” ends at midnight, and a time block ends by 11:59 PM. Nothing can be imported until it ends earlier in the file."
    );
  });

  it("INGEST-1.12 counter-case: a block ending before midnight leaves Add on", () => {
    const review = evening("23:00-23:45");
    expect(review.plan).not.toBeNull();
    expect(review.planError).toBeNull();
  });
});
