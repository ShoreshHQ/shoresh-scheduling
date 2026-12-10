/*
 * Import a list's review, start to save (flow.js), through its interface only: the review the
 * screen and the connector both hold, the plan Save sends and what was saved, in the camp's
 * words. Made-up camp.
 */
import { csvFile } from "c/importEngine";
import { buildTerms } from "c/terms";
import { counted, rainAddKey, savedLines } from "c/lists";
import { listReview, listSaveLabel, listSavePlan, listSaved } from "../flow";

const t = buildTerms([]);
const setup = {
  season: { Id: "a00000000000001AAA", Name: "Summer 2026" },
  weeks: [],
  weekExceptions: [],
  locationTypes: [],
  locations: [{ Id: "l1", Name: "Gym" }],
  activities: [],
  programs: [],
  schedules: [],
  labels: []
};
const input = (csv, extra = {}) => ({
  workbook: false,
  screenKey: "activities",
  file: csvFile("activities.csv", csv),
  setup,
  terms: t,
  savedRows: [],
  remembered: {},
  ...extra
});
const texts = (lines) => lines.map((l) => l.text);

describe("listReview", () => {
  it("a row that can't be read doesn't hold up Save, and is said once saved: Not imported", () => {
    const review = listReview(
      input("Activity,Location,Length\nCanoeing,Gym,1\nDrama,Gym,lots"),
      {}
    );
    expect(review.waiting).toEqual([]);
    expect(listSaveLabel(review)).toBe("Add 1 activity");
    const plan = listSavePlan(review, setup.season.Id);
    expect(plan.files).toBe("activities.csv (Activities)");
    expect(plan.records.map((r) => r.key)).toEqual(["Activity:Canoeing"]);
    expect(
      texts(listSaved(review, { added: { Activity: 1 }, importId: "i1" }))
    ).toEqual(["Added 1 activity", "Not imported: Drama"]);
  });

  it("a row saved without the rain plan the file gave it is said once saved", () => {
    const review = listReview(input("Activity,Rain plan\nHiking,Movies"), {
      [rainAddKey("Movies")]: "skip"
    });
    expect(texts(listSaved(review, { added: { Activity: 1 } }))).toEqual([
      "Added 1 activity",
      "Hiking · no rain plan"
    ]);
  });

  it("Save waits while something is still waiting, and says only Save", () => {
    const review = listReview(input("Thing\nCanoeing"), {});
    expect(review.waiting.length).toBeGreaterThan(0);
    expect(listSaveLabel(review)).toBe("Save");
    expect(listSaveLabel(null)).toBe("Save");
  });
});

describe("listSaved", () => {
  it("counts kind by kind in the camp's words, then the weeks that followed and what a new special day left out", () => {
    const review = listReview(input("Activity\nCanoeing"), {});
    expect(
      texts(
        listSaved(review, {
          added: { WeekException: 2, CampLabel: 1 },
          changed: { Week: 2 },
          weeksFollowed: "Week 1 and Week 2 now run Monday to Saturday.",
          seeded: { program: "Main", timeBlocks: 4, notEveryDay: ["Swim"] }
        })
      )
    ).toEqual([
      "Added 1 camp word",
      "Added 2 weeks off",
      "Changed 2 weeks",
      "Week 1 and Week 2 now run Monday to Saturday.",
      "Not copied, since they don't run every day: Swim."
    ]);
  });

  it("the camp worksheet shows its own Not imported, so its summary has none", () => {
    const review = listReview(
      input("Activity,Location,Length\nDrama,Gym,lots"),
      {}
    );
    const asWorkbook = {
      ...review,
      input: { ...review.input, workbook: true }
    };
    expect(texts(listSaved(asWorkbook, { added: {} }))).toEqual([]);
  });

  it("two sheets' rows with the same row number each get their own line, keyed apart", () => {
    const row = (name) => ({
      name,
      rowNumber: 2,
      status: "new",
      droppedPlan: "Movies"
    });
    const lines = savedLines({
      result: {},
      proposals: [{ rows: [row("Hiking")] }, { rows: [row("Archery")] }],
      workbook: true,
      t
    });
    expect(texts(lines)).toEqual([
      "Hiking · no rain plan",
      "Archery · no rain plan"
    ]);
    expect(new Set(lines.map((l) => l.key)).size).toBe(lines.length);
  });

  it("a kind with no camp word of its own has its own words, one and many", () => {
    expect(counted(t, 1, "WeekException")).toBe("1 week off");
    expect(counted(t, 3, "CampLabel")).toBe("3 camp words");
    expect(counted(t, 2, "Activity")).toBe("2 activities");
  });
});
