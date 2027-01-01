// docs/import/names-and-divisions.md: a division of one (rule 1), and names read as the same
// without asking (rules 2 and 3), each with its counter-case.
import {
  LEAVE_OUT,
  buildProposal,
  importNotes,
  planFor,
  questionCards,
  readAsGroups
} from "./data/engine";
import { csv, existingSetup, program, terms } from "./data/samples";
import {
  plainEnding,
  readWithoutAsking,
  sameSpelling,
  sitsLike
} from "../names";
import { ownDivisions } from "../structure";
import { LEAVE_OUT_ANSWER } from "../questions";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
const BLOCKS = ["9:00-9:45", "9:50-10:35", "12:00-12:45"];

/** An all-camp week; divisionRow null for a file with no divisions. */
function campWeek(divisionRow, groups, cell) {
  return DAYS.map((day, d) =>
    csv(`Camp ${day}.csv`, [
      ...(divisionRow ? [["", ...divisionRow]] : []),
      ["Time", ...groups],
      ...BLOCKS.map((b, bi) => [b, ...groups.map((_, g) => cell(g, d, bi))])
    ])
  );
}

const GROUPS = ["Bunk 1", "Bunk 2", "Bunk 3", "Bunk 4"];
const ACTIVITIES = ["Art", "Soccer", "Drama", "Music"];

/** Block 0 a rotation, block 1 `second`, block 2 `lunch` (each a function of g, d). */
function week(second, lunch = () => "Lunch 2") {
  return campWeek(null, GROUPS, (g, d, b) => {
    if (b === 0) {
      return ACTIVITIES[(g + d) % 4];
    }
    return b === 1 ? second(g, d) : lunch(g, d);
  });
}

const propose = (files, answers = {}) =>
  buildProposal({ files, existing: null, terms, answers });
const unanswered = (p) =>
  questionCards(p, terms, {}).filter((c) => c.answer === null);
const notesOf = (p) => importNotes(p, terms).map((n) => n.key);
// review.md INGEST-5: what was read without asking is listed under "Read as", not in the notes.
const readAsLines = (p, answers = {}) =>
  readAsGroups(p, terms, questionCards(p, terms, answers)).flatMap((g) =>
    g.lines.map((l) => ({ group: g.key, name: l.name, answer: l.answer }))
  );
const readAsOf = (p, answers) =>
  readAsLines(p, answers).map((l) => `${l.group}|${l.name}`);
const names = (p) => [...new Set(p.usable.map((x) => x.text))].sort();

describe("rule 1: a division of one", () => {
  // INGEST-2.1 DIV-3.1
  it("a group with no division beside divided groups is its own division, said in the notes", () => {
    const files = campWeek(
      null,
      ["Juniors - Bunk 1", "Juniors - Bunk 2", "Seniors - Bunk 3", "CIT"],
      (g, d, b) => (b === 2 ? "Lunch" : ACTIVITIES[(g + b + d) % 4])
    );
    const p = propose(files);
    expect(p.groups.map((g) => [g.name, g.division])).toEqual([
      ["Bunk 1", "Juniors"],
      ["Bunk 2", "Juniors"],
      ["Bunk 3", "Seniors"],
      ["CIT", "CIT"]
    ]);
    expect(unanswered(p).filter((c) => c.select === "division")).toEqual([]);
    expect(readAsOf(p)).toContain("division|CIT");
    expect(notesOf(p).some((k) => k.startsWith("ownDivision|"))).toBe(false);
  });

  // DIV-1.1 DIV-3.1
  it("CIT alone in division CIT is a division, never a group in no division", () => {
    const files = campWeek(
      null,
      ["Juniors - Bunk 1", "Juniors - Bunk 2", "Seniors - Bunk 3", "CIT"],
      (g, d, b) => (b === 2 ? "Lunch" : ACTIVITIES[(g + b + d) % 4])
    );
    const p = propose(files);
    expect(p.groups.find((g) => g.name === "CIT").noDivision).toBeUndefined();
    const plan = planFor(p, null, "s");
    expect(plan.divisions.find((d) => d.name === "CIT").noDivision).toBe(
      undefined
    );
    // Saved before as division CIT, unflagged: read again as that division.
    const existing = existingSetup({
      programs: [
        program("p1", "Main", {
          divisions: [
            [
              "d1",
              "Juniors",
              [
                ["g1", "Bunk 1"],
                ["g2", "Bunk 2"]
              ]
            ],
            ["d2", "Seniors", [["g3", "Bunk 3"]]],
            ["d3", "CIT", [["g4", "CIT"]]]
          ]
        })
      ]
    });
    const again = buildProposal({ files, existing, terms, answers: {} });
    expect(
      again.groups.map((g) => [g.name, g.division, !!g.noDivision])
    ).toContainEqual(["CIT", "CIT", false]);
  });

  // DIV-1.1
  it("a renamed group in no division never takes its holding record's old name as a division", () => {
    const files = campWeek(
      null,
      ["Juniors - Bunk 1", "Juniors - Bunk 2", "Seniors - Bunk 3", "CIT"],
      (g, d, b) => (b === 2 ? "Lunch" : ACTIVITIES[(g + b + d) % 4])
    );
    const setup = program("p1", "Main", {
      divisions: [
        [
          "d1",
          "Juniors",
          [
            ["g1", "Bunk 1"],
            ["g2", "Bunk 2"]
          ]
        ],
        ["d2", "Seniors", [["g3", "Bunk 3"]]],
        ["d3", "Counselors", [["g4", "CIT"]]]
      ]
    });
    setup.divisions[2].division.NoDivision__c = true;
    const again = buildProposal({
      files,
      existing: existingSetup({ programs: [setup] }),
      terms,
      answers: {}
    });
    const cit = again.groups.find((g) => g.name === "CIT");
    expect([cit.division, !!cit.noDivision]).toEqual([null, true]);
    expect(again.groups.map((g) => g.division)).not.toContain("Counselors");
  });

  // DIV-1.1
  it("a group saved in a flagged holding record is read again in no division", () => {
    const files = campWeek(
      null,
      ["Juniors - Bunk 1", "Juniors - Bunk 2", "Seniors - Bunk 3", "CIT"],
      (g, d, b) => (b === 2 ? "Lunch" : ACTIVITIES[(g + b + d) % 4])
    );
    const setup = program("p1", "Main", {
      divisions: [
        [
          "d1",
          "Juniors",
          [
            ["g1", "Bunk 1"],
            ["g2", "Bunk 2"]
          ]
        ],
        ["d2", "Seniors", [["g3", "Bunk 3"]]],
        ["d3", "CIT", [["g4", "CIT"]]]
      ]
    });
    setup.divisions[2].division.NoDivision__c = true;
    const again = buildProposal({
      files,
      existing: existingSetup({ programs: [setup] }),
      terms,
      answers: {}
    });
    expect(
      again.groups.map((g) => [g.name, g.division, !!g.noDivision])
    ).toContainEqual(["CIT", null, true]);
  });

  // INGEST-2.1
  it("counter-case: a file with no divisions anywhere keeps its groups undivided", () => {
    const groups = [
      { name: "Bunk 1", division: null, timetable: 0 },
      { name: "CIT", division: null, timetable: 0 }
    ];
    expect(ownDivisions(groups)).toEqual(groups);
    const p = propose(week((g) => ACTIVITIES[(g + 1) % 4]));
    expect(p.reading.groups.some((g) => g.ownDivision)).toBe(false);
    expect(readAsOf(p).some((k) => k.startsWith("division|"))).toBe(false);
  });
});

describe("rule 2: the same name spelled with other spacing, capitals or punctuation", () => {
  // INGEST-2.2
  it("Lunch2 once among Lunch 2 is read as Lunch 2, not asked, said in the notes", () => {
    const p = propose(
      week(
        (g, d) => ACTIVITIES[(g + d + 1) % 4],
        (g, d) => (g === 0 && d === 2 ? "Lunch2" : "Lunch 2")
      )
    );
    expect(p.reading.pairs).toEqual([]);
    expect(names(p)).not.toContain("Lunch2");
    expect(readAsOf(p)).toContain("joined|Lunch2 → Lunch 2");
    expect(sameSpelling("Arts&Crafts", "Arts & Crafts")).toBe(true);
  });

  // INGEST-2.2
  it("counter-case: different numbers never merge", () => {
    expect(sameSpelling("Lunch 2", "Lunch 3")).toBe(false);
    expect(sameSpelling("Bunk 1 2", "Bunk 12")).toBe(false);
  });

  it("a remembered answer about the pair still wins (keyed by the pair, read name kept)", () => {
    const files = week(
      (g, d) => ACTIVITIES[(g + d + 1) % 4],
      (g, d) => (g === 0 && d === 2 ? "Lunch2" : "Lunch 2")
    );
    const first = propose(files);
    expect(
      first.activities.concat(first.fixed, first.recurring).map((a) => a.name)
    ).not.toContain("Lunch2");
    const id = "similar|activity|lunch2|lunch2|Lunch 2|Lunch2";
    const kept = propose(files, { [id]: "different" });
    expect(names(kept)).toContain("Lunch2");
  });
});

describe("rule 3: the same name with another ending, in the same place", () => {
  const swimReturn = (rare) => (g, d) => {
    return g === 0 && d === 2 ? rare : "Swim Return";
  };

  // INGEST-2.3
  it("Swim Returning once where every other group has Swim Return is read as Swim Return", () => {
    const p = propose(week(swimReturn("Swim Returning")));
    expect(p.reading.pairs).toEqual([]);
    expect(names(p)).not.toContain("Swim Returning");
    expect(readAsOf(p)).toContain("joined|Swim Returning → Swim Return");
  });

  it("a deleted name is matched by the read name: Swim Returning goes with Swim Return", () => {
    const p = propose(week(swimReturn("Swim Returning")), {
      "deleted|Activity||Swim Return": "deleted"
    });
    const all = [...p.activities, ...p.fixed, ...p.recurring].map(
      (a) => a.name
    );
    expect(all).not.toContain("Swim Returning");
    expect(all).not.toContain("Swim Return");
    expect(p.deleted.map((d) => d.name)).toEqual(["Swim Return"]);
  });

  // INGEST-2.3
  it("counter-case: Swim and Swimming both common are asked", () => {
    const p = propose(week((g) => (g < 2 ? "Swim" : "Swimming")));
    expect(p.reading.pairs.map((x) => [x.a, x.b])).toEqual([
      ["Swim", "Swimming"]
    ]);
  });

  // INGEST-2.3
  it("counter-case: the rare form at an unrelated time is asked", () => {
    const placements = [
      ...GROUPS.map((group) => ({
        text: "Swim Return",
        group,
        week: "",
        day: "Monday",
        block: "9:50-10:35"
      })),
      {
        text: "Swim Returning",
        group: "Bunk 1",
        week: "",
        day: "Tuesday",
        block: "12:00-12:45"
      }
    ];
    expect(sitsLike("Swim Returning", "Swim Return", placements)).toBe(false);
    const pair = {
      id: "x",
      kind: "activity",
      a: "Swim Return",
      b: "Swim Returning",
      aCount: 10,
      bCount: 1,
      existing: null,
      reason: "ending"
    };
    expect(readWithoutAsking([pair], placements).asked).toEqual([pair]);
  });

  // INGEST-2.3
  it("counter-case: never across different words", () => {
    expect(plainEnding("Swim Returning", "Swim Return")).toBe(true);
    expect(plainEnding("Free Swimming", "Swim Return")).toBe(false);
    expect(plainEnding("Swim Returning", "Lake Return")).toBe(false);
  });
});

// Review of PR 166.
const DIVIDED = ["Juniors - Bunk 1", "Juniors - Bunk 2", "Seniors - Bunk 3"];
const rotate = (g, d, b) => (b === 2 ? "Lunch" : ACTIVITIES[(g + b + d) % 4]);
const kindOf = (p, name) => {
  if (p.fixed.some((a) => a.name === name)) {
    return "fixed";
  }
  if (p.recurring.some((a) => a.name === name)) {
    return "recurring";
  }
  return p.activities.some((a) => a.name === name) ? "activity" : null;
};

describe("rule 1 with answers and camp-wide columns", () => {
  // INGEST-2.1
  it("a remembered division answer replaces rule 1, and its Read as line shows the answer", () => {
    const files = campWeek(null, [...DIVIDED, "CIT"], rotate);
    const answers = { "division|CIT": "Seniors" };
    const p = propose(files, answers);
    expect(p.groups.find((g) => g.name === "CIT").division).toBe("Seniors");
    expect(readAsLines(p, answers).find((l) => l.group === "division")).toEqual(
      { group: "division", name: "CIT", answer: "Seniors" }
    );
  });

  // INGEST-2.1
  it("an All Camp, Everyone or Staff column is never a division of one", () => {
    for (const column of ["All Camp", "everyone", "STAFF", "Counselors"]) {
      const p = propose(campWeek(null, [...DIVIDED, column], rotate));
      const g = p.groups.find((x) => x.recordName === column);
      expect({ column, own: !!g && g.division === column }).toEqual({
        column,
        own: false
      });
      expect(readAsOf(p).some((k) => k.startsWith("division|"))).toBe(false);
    }
  });
});

describe("rule 4: a division spelled like another is asked, never a division of one", () => {
  const files = () =>
    campWeek(
      null,
      [
        "Juniors - Bunk 1",
        "Juniors - Bunk 2",
        "Junoirs - Bunk 4",
        "Seniors - Bunk 3"
      ],
      rotate
    );

  // INGEST-2.4
  it("Junoirs beside Juniors is asked as a similar division name", () => {
    const p = propose(files());
    expect(p.reading.pairs.map((x) => [x.kind, x.a, x.b])).toEqual([
      ["division", "Juniors", "Junoirs"]
    ]);
    const card = unanswered(p).find((c) => c.id === p.reading.pairs[0].id);
    expect(card.title).toContain("Division".toLowerCase());
  });

  // INGEST-2.4
  it("answered the same, Bunk 4 is in Juniors", () => {
    const first = propose(files());
    const p = propose(files(), { [first.reading.pairs[0].id]: "a" });
    expect(p.groups.find((g) => g.name === "Bunk 4").division).toBe("Juniors");
  });
});

// INGEST-2.40: Leave it out on two names leaves both out, a group's or a division's groups too.
// Made-up camp only.
describe("INGEST-2.40: Leave it out on two names adds neither", () => {
  // Robins all week, written Robinns on Wednesday: one group's name, asked.
  const birds = () =>
    DAYS.map((day, d) => {
      const groups = ["Hawks", "Owls", d === 2 ? "Robinns" : "Robins"];
      return csv(`Camp ${day}.csv`, [
        ["Time", ...groups],
        ...BLOCKS.map((b, bi) => [
          b,
          ...groups.map((_, g) => ACTIVITIES[(g + d + bi) % 4])
        ])
      ]);
    });
  const planGroups = (p, answers) =>
    planFor(p, null, "s1", { answers }).groups.map((g) => g.name);

  it("INGEST-2.40: a group's two names left out: neither group is made, and none of their cells", () => {
    const first = propose(birds());
    const pair = first.reading.pairs.find((x) => x.kind === "group");
    expect([pair.a, pair.b]).toEqual(["Robinns", "Robins"]);
    const card = unanswered(first).find((c) => c.id === pair.id);
    expect(card.options.map((o) => o.value)).toContain(LEAVE_OUT);
    const answers = { [pair.id]: LEAVE_OUT };
    const left = propose(birds(), answers);
    expect(left.reading.groups.map((g) => g.name)).toEqual(["Hawks", "Owls"]);
    expect(left.groups.map((g) => g.name)).toEqual(["Hawks", "Owls"]);
    expect(planGroups(left, answers)).toEqual(["Hawks", "Owls"]);
    expect(
      left.reading.placements.filter((x) => /^Robin/.test(x.group))
    ).toEqual([]);
  });

  it("INGEST-2.40: counter-case: answered the same, the group is made once, under the name kept", () => {
    const first = propose(birds());
    const pair = first.reading.pairs.find((x) => x.kind === "group");
    const answers = { [pair.id]: "b" };
    expect(planGroups(propose(birds(), answers), answers)).toEqual([
      "Hawks",
      "Owls",
      "Robins"
    ]);
  });

  it("INGEST-2.40: a division's two names left out: none of its groups is made", () => {
    const files = campWeek(
      null,
      [
        "Juniors - Bunk 1",
        "Juniors - Bunk 2",
        "Junoirs - Bunk 4",
        "Seniors - Bunk 3"
      ],
      rotate
    );
    const first = propose(files);
    const [pair] = first.reading.pairs;
    expect([pair.kind, pair.a, pair.b]).toEqual([
      "division",
      "Juniors",
      "Junoirs"
    ]);
    const answers = { [pair.id]: LEAVE_OUT };
    const left = propose(files, answers);
    expect(left.groups.map((g) => [g.name, g.division])).toEqual([
      ["Bunk 3", "Seniors"]
    ]);
    expect(planGroups(left, answers)).toEqual(["Bunk 3"]);
  });
});

describe("rules 2 and 3: a question both of whose names are read as one is not asked", () => {
  // INGEST-2.5
  it("lunch 2 and Lunch-2, both read as Lunch 2", () => {
    const p = propose(
      week(
        (g, d) => ACTIVITIES[(g + d + 1) % 4],
        (g, d) => {
          if (g === 0 && d === 2) {
            return "lunch 2";
          }
          return g === 1 && d === 3 ? "Lunch-2" : "Lunch 2";
        }
      )
    );
    expect(p.reading.pairs).toEqual([]);
    expect(names(p).filter((n) => /lunch/i.test(n))).toEqual(["Lunch 2"]);
  });

  // INGEST-2.5
  it("swim and Swims, both read as Swim", () => {
    const pairs = [
      {
        id: "1",
        kind: "activity",
        a: "Swim",
        b: "swim",
        aCount: 20,
        bCount: 1,
        existing: null,
        reason: "spelling"
      },
      {
        id: "2",
        kind: "activity",
        a: "Swim",
        b: "Swims",
        aCount: 20,
        bCount: 1,
        existing: null,
        reason: "ending"
      },
      {
        id: "3",
        kind: "activity",
        a: "Swims",
        b: "swim",
        aCount: 1,
        bCount: 1,
        existing: null,
        reason: "ending"
      }
    ];
    const at = (text, group) => ({
      text,
      group,
      week: "",
      day: "Monday",
      block: "9:00"
    });
    const placements = [at("Swim", "A"), at("swim", "B"), at("Swims", "C")];
    const r = readWithoutAsking(pairs, placements);
    expect(r.read.map((x) => [x.from, x.to])).toEqual([
      ["swim", "Swim"],
      ["Swims", "Swim"]
    ]);
    expect(r.asked).toEqual([]);
  });
});

describe("rules 1-3 with rule 7 (whole divisions at once) and rule 8 (one group)", () => {
  it("an activity only CIT does, at different times, stays an activity", () => {
    const files = campWeek(null, [...DIVIDED, "CIT"], (g, d, b) => {
      if (g === 3 && b === d % 2) {
        return "Leadership";
      }
      return rotate(g, d, b);
    });
    const p = propose(files);
    expect(p.groups.find((g) => g.name === "CIT").division).toBe("CIT");
    expect(kindOf(p, "Leadership")).toBe("activity");
  });

  it("an item only CIT has, in one slot every day, is a set time like any division's", () => {
    const files = campWeek(null, [...DIVIDED, "CIT"], (g, d, b) => {
      return g === 3 && b === 0 ? "Staff Training" : rotate(g, d, b);
    });
    expect(kindOf(propose(files), "Staff Training")).toBe("recurring");
  });

  it("a division read as one group (rule 8) is not split or re-divided by rule 1", () => {
    const files = campWeek(
      null,
      [
        "Juniors - Bunk 1",
        "Juniors - Bunk 2",
        "Seniors - Bunk 3",
        "Seniors - Bunk 4",
        "CIT"
      ],
      (g, d, b) => {
        if (b === 2) {
          return "Lunch";
        }
        const unit = g < 2 ? 0 : g < 4 ? 1 : 2;
        return ACTIVITIES[(unit + b + d) % 4];
      }
    );
    const p = propose(files);
    expect(p.groups.map((g) => [g.name, g.division])).toEqual([
      ["Juniors", null],
      ["Seniors", null],
      ["CIT", "CIT"]
    ]);
    expect(notesOf(p)).toContain("oneGroup|Juniors");
    expect(readAsOf(p)).toContain("division|CIT");
  });
});

// INGEST-2.31: three spellings or more asked as one question. Made-up camp only.
describe("INGEST-2.31: one card for every spelling of a name", () => {
  const BUNKS = ["Bunk 1", "Bunk 2", "Bunk 3"];
  const SPELLING = ["Music", "Musik", "Muzic"];
  // Music most days; written Musik on Tuesday and Muzic on Thursday (slips, each once).
  const music = (d, other) => ({ 1: "Musik", 3: other })[d] || "Music";
  const spellingWeek = (other) =>
    DAYS.map((day, d) =>
      csv(`Camp ${day}.csv`, [
        ["Time", ...BUNKS],
        [BLOCKS[0], music(d, other), "Art", "Drama"],
        [BLOCKS[1], "Drama", music(d, other), "Art"],
        [BLOCKS[2], "Art", "Drama", music(d, other)]
      ])
    );
  const files = spellingWeek("Muzic");
  const itemNames = (p) =>
    [...p.fixed, ...p.recurring, ...p.activities].map((x) => x.name);
  const proposeWith = (answers = {}) =>
    buildProposal({ files, existing: null, terms, answers });
  const spellingCard = (p, answers = {}) =>
    questionCards(p, terms, answers).filter((c) =>
      /^(similar|spellings)\|/.test(c.id)
    );

  it("INGEST-2.31: the spellings are one question, each a name to choose", () => {
    const cards = spellingCard(proposeWith());
    expect(cards.map((c) => c.id)).toEqual([
      "spellings|activity|Music|Musik|Muzic"
    ]);
    expect(cards[0].options.map((o) => o.label)).toEqual([
      "Same: call them all “Music”",
      "Same: call them all “Musik”",
      "Same: call them all “Muzic”",
      "Different: keep them all",
      LEAVE_OUT_ANSWER
    ]);
  });

  it("INGEST-2.31: the name chosen is the one kept for all, and remembered", () => {
    const id = "spellings|activity|Music|Musik|Muzic";
    const answers = { [id]: "Muzic" };
    const p = proposeWith(answers);
    const kept = itemNames(p);
    expect(kept).toContain("Muzic");
    expect(kept).not.toContain("Music");
    expect(kept).not.toContain("Musik");
    expect(planFor(p, null, "s1", { answers }).remember).toContainEqual({
      key: id,
      answer: "Muzic"
    });
  });

  it("INGEST-2.31: counter-case: kept apart, all three stay; two spellings are still one pair", () => {
    const p = proposeWith({
      "spellings|activity|Music|Musik|Muzic": "different"
    });
    expect(itemNames(p)).toEqual(expect.arrayContaining(SPELLING));
    const two = buildProposal({
      files: spellingWeek("Music"),
      existing: null,
      terms,
      answers: {}
    });
    expect(spellingCard(two).map((c) => c.id)).toEqual([
      "similar|activity|music|musik|Music|Musik"
    ]);
  });

  it("INGEST-2.31: counter-case: kept apart, nothing is renamed, also with a capitals slip read as one of them", () => {
    // "music" on Wednesday is Music by rule 2 (read, not asked); the card still lists it.
    const slip = (d) => ({ 1: "Musik", 2: "music", 3: "Muzic" })[d] || "Music";
    const withSlip = DAYS.map((day, d) =>
      csv(`Camp ${day}.csv`, [
        ["Time", ...BUNKS],
        [BLOCKS[0], slip(d), "Art", "Drama"],
        [BLOCKS[1], "Drama", slip(d), "Art"],
        [BLOCKS[2], "Art", "Drama", slip(d)]
      ])
    );
    const first = buildProposal({
      files: withSlip,
      existing: null,
      terms,
      answers: {}
    });
    const id = "spellings|activity|Music|Musik|Muzic|music";
    expect(spellingCard(first).map((c) => c.id)).toEqual([id]);
    const kept = buildProposal({
      files: withSlip,
      existing: null,
      terms,
      answers: { [id]: "different" }
    });
    expect([...new Set(itemNames(kept))].sort()).toEqual([
      "Art",
      "Drama",
      "Music",
      "Musik",
      "Muzic"
    ]);
    expect(
      [...new Set(kept.reading.placements.map((x) => x.text))].sort()
    ).toEqual(["Art", "Drama", "Music", "Musik", "Muzic"]);
  });

  it("INGEST-2.31: counter-case: a spelling paired with a name the camp has, or a pair answered alone, keeps the pairs' questions", () => {
    const withCamp = buildProposal({
      files,
      existing: existingSetup({
        programs: [program("p1", "Main")],
        activities: [{ Id: "a1", Name: "Musics", Length__c: 1 }]
      }),
      terms,
      answers: {}
    });
    const ids = spellingCard(withCamp).map((c) => c.id);
    // The camp's "Musics" is asked beside "Music", so the three spellings are asked by pairs.
    expect(ids.some((id) => id.includes("Musics"))).toBe(true);
    expect(ids.filter((id) => id.startsWith("spellings|"))).toEqual([]);
    expect(ids.filter((id) => id.startsWith("similar|"))).toHaveLength(3);
    const pairId = proposeWith().reading.spellings[0].pairs[0].id;
    const answered = proposeWith({ [pairId]: "a" });
    expect(answered.reading.spellings).toEqual([]);
  });
});
