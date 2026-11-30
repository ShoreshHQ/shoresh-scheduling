// INGEST-3.16: the import's review asks about every clash the save would refuse, so answering
// every question never ends in Add refused with nothing to fix. Camp Willow Bend, made up.
import {
  buildProposal,
  LEAVE_OUT,
  planFor,
  questionCards
} from "./data/engine";
import { byGroupFiles, existingSetup, program, terms } from "./data/samples";

const GROUPS = [
  "Juniors - Cedar",
  "Juniors - Birch",
  "Seniors - Maple",
  "Seniors - Oak"
];
const ROTATION = ["Swim", "Art", "Soccer", "Drama"];
// Blocks: 0 Period 1, 1 Period 2, 2 Lunch, 3 Period 3. Days 0-4.
function rotation(g, d, b) {
  return b === 2 ? "Lunch" : ROTATION[(g + b + d) % ROTATION.length];
}

const at = (h, m = 0) => h * 60 + m;
// Main as the camp already has it: the file's blocks, Cedar and Birch in Juniors.
const MAIN = program("p1", "Main", {
  blocks: [
    ["b1", "Period 1", at(9), at(9, 45)],
    ["b2", "Period 2", at(9, 50), at(10, 35)],
    ["b3", "Lunch", at(11, 30), at(12, 15)],
    ["b4", "Period 3", at(13), at(13, 45)]
  ],
  divisions: [
    [
      "d1",
      "Juniors",
      [
        ["g1", "Cedar"],
        ["g2", "Birch"]
      ]
    ],
    [
      "d2",
      "Seniors",
      [
        ["g3", "Maple"],
        ["g4", "Oak"]
      ]
    ]
  ],
  fixed: [{ Id: "f1", Name: "Lunch", TimeBlock__c: "b3", Length__c: 1 }],
  recurring: [
    // Archery for Cedar, Monday Period 2.
    {
      Id: "r1",
      Name: "Archery",
      TimeBlock__c: "b2",
      Length__c: 1,
      Monday__c: true,
      Coverages__r: [{ Group__c: "g1" }]
    }
  ]
});
const WEEK1 = {
  Id: "w1",
  Name: "Week 1",
  StartDate__c: "2027-06-28",
  EndDate__c: "2027-07-02"
};

const refusedCards = (p, answers) =>
  questionCards(p, terms, answers).filter((c) => c.id.startsWith("refused|"));
const blocksOf = (p, name) =>
  p.recurring
    .filter((r) => r.name === name)
    .flatMap((r) => Array.from({ length: r.length }, (_, k) => r.block + k))
    .sort();

describe("INGEST-3.16: a new set time over one the camp has", () => {
  // Field games for everyone on Monday morning, Periods 1 and 2, where Cedar has Archery.
  const fieldGames = (g, d, b) => {
    return d === 0 && b <= 1 ? "Field games" : rotation(g, d, b);
  };
  const existing = existingSetup({
    programs: [MAIN],
    weeks: [WEEK1],
    locations: []
  });
  const propose = (answers = {}) =>
    buildProposal({
      files: byGroupFiles(GROUPS, fieldGames),
      existing,
      terms,
      answers
    });

  it("INGEST-3.16: asked in the review, naming both, with its other time blocks offered and nothing pre-selected", () => {
    const p = propose();
    const [card] = refusedCards(p, {});
    expect(card.title).toBe(
      "What is “Field games” at Period 2 on Monday, where “Archery” is?"
    );
    expect(card.subtitle).toBe(
      "Main: “Archery” has Cedar at Period 2 on Monday."
    );
    expect(card.options.map((o) => o.value)).toEqual(["around", LEAVE_OUT]);
    expect(card.options[0].label).toBe("A recurring activity, not at Period 2");
    expect(card.answer).toBeNull();
    expect(card.lane).toBe("hold");
  });

  it("INGEST-3.16: answered, the save has no clash left: around Archery, or left out", () => {
    const id = "refused|Main|Field games";
    const aroundIt = propose({ [id]: "around" });
    expect(blocksOf(aroundIt, "Field games")).toEqual([0]);
    expect(refusedCards(aroundIt, { [id]: "around" })).toHaveLength(1);
    const plan = planFor(aroundIt, existing, "season1");
    expect(
      plan.recurringActivities
        .filter((r) => r.name === "Field games")
        .map((r) => [r.blockKey, r.length])
    ).toEqual([["b1", 1]]);
    const left = propose({ [id]: LEAVE_OUT });
    expect(blocksOf(left, "Field games")).toEqual([]);
    expect(left.leftOutNames).toContain("Field games");
  });
});

describe("INGEST-3.16: two of the import's own set times with one group at once", () => {
  // Week 1 has Juniors' Swim in Period 2 every day; Week 2 has Juniors' Hiking there instead,
  // and no Swim. Each is a set time every week, so the two would share Period 2.
  const files = [1, 2].flatMap((n) =>
    byGroupFiles(GROUPS, (g, d, b) => {
      if (g < 2 && b === 1) return n === 1 ? "Swim" : "Hiking";
      if (b === 2) return "Lunch";
      return ["Art", "Soccer", "Drama"][(g + b + d) % 3];
    }).map((f) => ({ ...f, name: `Week ${n} - ${f.name}` }))
  );
  const propose = (answers = {}) =>
    buildProposal({ files, existing: null, terms, answers });

  it("INGEST-3.16: one is asked about, where the other is; left out, the other alone comes in", () => {
    const p = propose();
    const cards = refusedCards(p, {});
    expect(cards.map((c) => c.title)).toEqual([
      "What is “Swim” at Period 2 on Monday, where “Hiking” is?"
    ]);
    // One time block each: nothing is left around the other.
    expect(cards[0].options.map((o) => o.value)).toEqual([LEAVE_OUT]);
    const answered = propose({ "refused|Main|Swim": LEAVE_OUT });
    expect(answered.recurring.map((r) => r.name)).toEqual(["Hiking"]);
    const plan = planFor(answered, null, "season1");
    expect(plan.recurringActivities.map((r) => r.name)).toEqual(["Hiking"]);
  });
});

describe("INGEST-3.16: more groups at a place than fit", () => {
  // Juniors at Archery on the Range, Tuesday Period 3; the camp's Range fits one group.
  const range = (g, d, b) => {
    return g < 2 && d === 1 && b === 3 ? "Archery @ Range" : rotation(g, d, b);
  };
  const existing = existingSetup({
    weeks: [WEEK1],
    locations: [{ Id: "l1", Name: "Range", GroupsThatFit__c: 1 }]
  });
  const propose = (answers = {}) =>
    buildProposal({
      files: byGroupFiles(GROUPS, range),
      existing,
      terms,
      answers
    });

  it("INGEST-3.16: asked, with Without the place offered; answered, nothing is left to refuse", () => {
    const p = propose();
    const [card] = refusedCards(p, {});
    expect(card.title).toBe(
      "“Archery” at Range puts 2 groups there at Period 3 on Tuesday"
    );
    expect(card.subtitle).toBe("Range fits 1 at once.");
    expect(card.options.map((o) => o.value)).toEqual(["noPlace", LEAVE_OUT]);
    const answered = propose({ "refused|Main|Archery": "noPlace" });
    expect(
      answered.recurring
        .filter((r) => r.name === "Archery")
        .map((r) => r.locationKey)
    ).toEqual([null]);
    expect(
      refusedCards(answered, { "refused|Main|Archery": "noPlace" })
    ).toHaveLength(1);
  });
});

describe("INGEST-3.16 counter-cases", () => {
  it("INGEST-3.16 counter-case: a file with nothing the save would refuse asks nothing more", () => {
    const p = buildProposal({
      files: byGroupFiles(GROUPS, rotation),
      existing: null,
      terms,
      answers: {}
    });
    expect(refusedCards(p, {})).toEqual([]);
  });

  it("INGEST-3.16 counter-case: INGEST-3.11's question is never asked twice", () => {
    // Field day over the whole of each Friday, Lunch a fixed activity every other day.
    const fieldDay = (g, d, b) => (d === 4 ? "Field day" : rotation(g, d, b));
    const files = [1, 2].flatMap((n) =>
      byGroupFiles(GROUPS, fieldDay).map((f) => ({
        ...f,
        name: `Week ${n} - ${f.name}`
      }))
    );
    const first = buildProposal({ files, existing: null, terms, answers: {} });
    const lunch = first.asks.find(
      (a) => a.type === "kind" && a.name === "Lunch"
    );
    const answers = lunch ? { [lunch.id]: "fixed" } : {};
    const p = buildProposal({ files, existing: null, terms, answers });
    const ids = questionCards(p, terms, answers).map((c) => c.id);
    expect(ids).toContain("clash|Main|Field day");
    expect(ids.filter((id) => id.startsWith("refused|"))).toEqual([]);
  });
});
