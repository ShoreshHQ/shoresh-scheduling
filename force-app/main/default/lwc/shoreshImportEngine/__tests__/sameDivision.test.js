// docs/import/classification.md INGEST-3.19 (Greg 2026-12-05): an activity the file only ever shows
// shared by groups of one division comes in "Same division only", said on the review. Made-up camp
// only.
import { buildProposal, foundLists, planFor } from "./data/engine";
import { csv, existingSetup, terms } from "./data/samples";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
const TIMES = [
  "9:00-9:45",
  "10:00-10:45",
  "11:00-11:45",
  "12:00-12:45",
  "1:00-1:45"
];
const GROUPS = ["Bunk 1", "Bunk 2", "Bunk 3", "Bunk 4", "Bunk 5"];
// Bunks 1 and 2 are Juniors, 3 and 4 Seniors, 5 Leaders on its own.
const DIVISIONS = ["Juniors", "", "Seniors", "", "Leaders"];
const ROTATION = ["Art", "Soccer", "Drama", "Music", "Archery"];
const LUNCH_AT = [2, 2, 3, 3, 3];

function week(cell, divisions = true) {
  return DAYS.map((day, d) =>
    csv(`Camp ${day}.csv`, [
      ...(divisions ? [["", ...DIVISIONS]] : []),
      ["Time", ...GROUPS],
      ...TIMES.map((t, b) => [t, ...GROUPS.map((_, g) => cell(g, d, b))])
    ])
  );
}

function plain(g, d, b) {
  return b === LUNCH_AT[g] ? "Lunch" : ROTATION[(g + d + b) % ROTATION.length];
}

// Hiking at three different times a week (so an activity, INGEST-3.2): the Juniors' two bunks
// together Monday, Tuesday and Wednesday, the Seniors' two together Thursday and Friday.
const TOGETHER = [
  [[0, 1], 0, 0],
  [[0, 1], 1, 1],
  [[0, 1], 2, 4],
  [[2, 3], 3, 0],
  [[2, 3], 4, 1]
];
const hiking =
  (extra = () => false) =>
  (g, d, b) => {
    const together = TOGETHER.some(
      ([gs, dd, bb]) => gs.includes(g) && dd === d && bb === b
    );
    return extra(g, d, b) || together ? "Hiking" : plain(g, d, b);
  };

const propose = (cell, { divisions = true, existing = null } = {}) =>
  buildProposal({
    files: week(cell, divisions),
    existing,
    terms,
    answers: { "kind|Lunch": "recurring" }
  });
const hikingOf = (p) => p.activities.find((a) => a.name === "Hiking");
const planned = (p, existing = existingSetup()) =>
  planFor(p, existing, "s").activities.find((a) => a.name === "Hiking");
const detail = (p) =>
  foundLists(p, terms)
    .find((l) => l.key === "activities")
    .items.find((i) => i.name === "Hiking").detail;

// DIV-3.3
describe("INGEST-3.19: Same division only, read from the file", () => {
  it("INGEST-3.19: shared only ever by groups of one division, it comes in Same division only, said on the review", () => {
    const p = propose(hiking());
    expect(hikingOf(p)).toMatchObject({ groupsAtOnce: 2, sameDivision: true });
    expect(planned(p)).toMatchObject({ groupsAtOnce: 2, sameDivision: true });
    expect(detail(p)).toContain("2 groups at once, same division only");
  });

  it("INGEST-3.19: counter-case: shared once by two divisions, it stays off", () => {
    // Bunk 2 (Juniors) and Bunk 3 (Seniors) together once, Friday's last block.
    const p = propose(
      hiking((g, d, b) => (g === 1 || g === 2) && d === 4 && b === 4)
    );
    expect(hikingOf(p).groupsAtOnce).toBe(2);
    expect(hikingOf(p).sameDivision).toBeUndefined();
    expect(planned(p).sameDivision).toBeUndefined();
    expect(detail(p)).toContain("2 groups at once");
    expect(detail(p)).not.toContain("same division");
  });

  it("INGEST-3.19: counter-case: never shared, it stays off", () => {
    // Bunks 1 to 3 each hike alone, Monday to Wednesday, at three times a week.
    const alone = (g, d, b) => {
      return g < 3 && d < 3 && b === [0, 1, 4][(d + g) % 3]
        ? "Hiking"
        : plain(g, d, b);
    };
    const p = propose(alone);
    expect(hikingOf(p).groupsAtOnce).toBe(1);
    expect(hikingOf(p).sameDivision).toBeUndefined();
    expect(planned(p).sameDivision).toBeUndefined();
  });

  it("INGEST-3.19: counter-case: a camp with no divisions keeps it off", () => {
    const p = propose(hiking(), { divisions: false });
    expect(hikingOf(p).groupsAtOnce).toBe(2);
    expect(hikingOf(p).sameDivision).toBeUndefined();
    expect(planned(p).sameDivision).toBeUndefined();
  });

  it("INGEST-3.19: counter-case: an activity the camp already has keeps its own setting", () => {
    const existing = existingSetup({
      activities: [
        {
          Id: "a01",
          Name: "Hiking",
          Length__c: 1,
          GroupsAtOnce__c: 2,
          SameDivisionOnly__c: false
        }
      ]
    });
    const p = propose(hiking(), { existing });
    expect(hikingOf(p)).toBeUndefined();
    // Only the camp's own row may come back as a change, and never with this setting.
    const own = planFor(p, existing, "s").activities.filter(
      (a) => a.id === "a01" || a.name === "Hiking"
    );
    own.forEach((a) => expect(a.sameDivision).toBeUndefined());
  });
});
