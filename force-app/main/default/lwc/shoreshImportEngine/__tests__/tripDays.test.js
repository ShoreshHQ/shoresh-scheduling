// docs/import/classification.md INGEST-3.18 (Greg 2026-12-05): a trip or event is an overlay of
// exactly the blocks it covers, for the groups it covers, in its week. The import never fills
// anything in under it and never takes a set time away for it; the trip is still noted. Made-up
// camp only.
import { buildProposal, importNotes, planFor } from "./data/engine";
import { csv, existingSetup, program, terms } from "./data/samples";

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

function week(cell) {
  return DAYS.map((day, d) =>
    csv(`Camp ${day}.csv`, [
      ["", ...DIVISIONS],
      ["Time", ...GROUPS],
      ...TIMES.map((t, b) => [t, ...GROUPS.map((_, g) => cell(g, d, b))])
    ])
  );
}

function plain(g, d, b) {
  return b === LUNCH_AT[g] ? "Lunch" : ROTATION[(g + d + b) % ROTATION.length];
}
const propose = (cell, answers = {}) =>
  buildProposal({
    files: week(cell),
    existing: null,
    terms,
    answers: { "kind|Lunch": "recurring", ...answers }
  });
/** The days each set-time record of a name gives a group. */
const daysOf = (p, name, group) =>
  p.recurring
    .filter((r) => r.name === name && r.groups.includes(group))
    .flatMap((r) => r.days);
// Bunk 2 is on a trip over the middle of Tuesday: at camp first and last thing.
const over = (text) => (g, d, b) => {
  return g === 1 && d === 1 && b >= 1 && b <= 3 ? text : plain(g, d, b);
};

describe("INGEST-3.18: a trip or event is an overlay of the time it covers", () => {
  it("INGEST-3.18: a group on a trip over Lunch has no Lunch added that day, and the trip is still noted", () => {
    const p = propose(over("Field Trip"));
    expect(daysOf(p, "Lunch", "Bunk 2")).not.toContain("Tuesday");
    expect(daysOf(p, "Lunch", "Bunk 2").sort()).toEqual(
      ["Friday", "Monday", "Thursday", "Wednesday"].sort()
    );
    // Nothing on the review says a Lunch was filled in.
    expect(
      importNotes(p, terms).filter((n) => n.key.startsWith("lunchFor|"))
    ).toEqual([]);
    // Still noted, to be set up later ("Set it up"), never set up silently.
    expect(p.noted).toEqual([
      expect.objectContaining({ name: "Field Trip", kind: "T" })
    ]);
  });

  it("INGEST-3.18: an event over Lunch is the same: no Lunch added that day", () => {
    const p = propose(over("Special Event"));
    expect(daysOf(p, "Lunch", "Bunk 2")).not.toContain("Tuesday");
    expect(
      importNotes(p, terms).filter((n) => n.key.startsWith("lunchFor|"))
    ).toEqual([]);
  });

  it("INGEST-3.18: a Lunch read as everyone every day keeps every group every day: the trip covers only its own time, in its week", () => {
    // Every bunk eats in the same block (rule 9 asks: fixed, recurring or activity); Bunk 2 is on
    // a trip over it on Tuesday.
    const together = (g, d, b) => {
      if (g === 1 && d === 1 && b >= 1 && b <= 3) return "Field Trip";
      return b === 2 ? "Lunch" : ROTATION[(g + d + b) % ROTATION.length];
    };
    const p = propose(together);
    expect(
      p.recurring.filter((r) => r.name === "Lunch").length
    ).toBeGreaterThan(0);
    // Never taken away for the trip: in the imported week the trip's own cells win (SPECIAL-1.6).
    GROUPS.forEach((g) => expect(daysOf(p, "Lunch", g)).toHaveLength(5));
    // Each group is in one Lunch record: no day twice.
    GROUPS.forEach((g) =>
      expect(new Set(daysOf(p, "Lunch", g)).size).toBe(
        daysOf(p, "Lunch", g).length
      )
    );
  });

  it("INGEST-3.18: counter-case: the camp's everyday Lunch, the file with a trip over it: nothing said or changed", () => {
    const together = (g, d, b) => {
      if (g === 1 && d === 1 && b >= 1 && b <= 3) return "Field Trip";
      return b === 2 ? "Lunch" : ROTATION[(g + d + b) % ROTATION.length];
    };
    const existing = existingSetup({
      programs: [
        program("p1", "Main", {
          blocks: TIMES.map((t, i) => {
            const [a, z] = t.split("-").map((x) => {
              const [h, m] = x.split(":").map(Number);
              return (h < 7 ? h + 12 : h) * 60 + m;
            });
            return [`b${i}`, t, a, z];
          }),
          recurring: [
            {
              Id: "r1",
              Name: "Lunch",
              TimeBlock__c: "b2",
              Length__c: 1,
              Monday__c: true,
              Tuesday__c: true,
              Wednesday__c: true,
              Thursday__c: true,
              Friday__c: true
            }
          ]
        })
      ]
    });
    const p = buildProposal({
      files: week(together),
      existing,
      terms,
      answers: {}
    });
    expect(p.asks.map((a) => a.id).join()).not.toContain("change|recurring");
    expect(p.updates.recurring).toEqual([]);
    expect(
      importNotes(p, terms).filter((n) =>
        /Lunch is already set up/.test(n.text)
      )
    ).toEqual([]);
  });

  it("INGEST-3.18: a division's set time is as the file shows it: nothing filled in on the trip day", () => {
    // The Seniors swim in the first block every day; Bunk 3 is on a trip all Wednesday morning.
    const swim = (g, d, b) => {
      if (g === 2 && d === 2 && b <= 2) return "Field Trip";
      if ((g === 2 || g === 3) && b === 0) return "Swim";
      return plain(g, d, b);
    };
    const p = propose(swim, { "kind|Swim": "recurring" });
    expect(daysOf(p, "Swim", "Bunk 3")).not.toContain("Wednesday");
    expect(daysOf(p, "Swim", "Bunk 4")).toContain("Wednesday");
  });
});

// Elective sets: a set's time is one time for every group it is for (ELECT-7.4).
const SET_GROUPS = [
  "Juniors - Bunk 1",
  "Juniors - Bunk 2",
  "Seniors - Bunk 3",
  "Seniors - Bunk 4"
];
const BLOCKS = [
  "Period 1 9:00-9:45",
  "Period 2 9:50-10:35",
  "Lunch 11:30-12:15",
  "Period 3 1:00-1:45"
];
const WEEK1 = {
  Id: "w1",
  Name: "Week 1",
  StartDate__c: "2027-06-28",
  EndDate__c: "2027-07-02"
};

function setWeek(cell) {
  return SET_GROUPS.map((g, gi) =>
    csv(`Camp - ${g}.csv`, [
      ["Time", ...DAYS],
      ...BLOCKS.map((b, bi) => [b, ...DAYS.map((_, d) => cell(gi, d, bi))])
    ])
  );
}

/** Chugim in Period 3 on Tuesday and Thursday for every bunk, but where `trip` says. */
const chugim = (trip) => (g, d, b) => {
  if (trip(g, d, b)) return "Field Trip";
  if (b === 3 && (d === 1 || d === 3)) return "Chugim";
  if (b === 2) return "Lunch";
  return ["Swim", "Art", "Soccer", "Drama"][(g + b + d) % 4];
};
const proposeSet = (cell) => {
  const existing = existingSetup({ weeks: [WEEK1] });
  const p = buildProposal({
    files: setWeek(cell),
    existing,
    terms,
    answers: {}
  });
  return {
    p,
    set: planFor(p, existingSetup({ weeks: [WEEK1] }), "s").electiveSets[0]
  };
};

describe("INGEST-3.18: an elective set keeps its time and groups over a trip", () => {
  it("INGEST-3.18: a bunk on a trip during the set on Thursday stays in who it is for, and nothing is said", () => {
    // Bunk 2 is out from Lunch on Thursday: its Chugim cell that day says the trip.
    const { p, set } = proposeSet(
      chugim((g, d, b) => g === 1 && d === 3 && b >= 2)
    );
    expect(set).toMatchObject({
      name: "Chugim",
      days: ["Tuesday", "Thursday"],
      who: []
    });
    expect(
      importNotes(p, terms).filter((n) => n.key.startsWith("setTrip|"))
    ).toEqual([]);
    expect(p.noted).toEqual([
      expect.objectContaining({ name: "Field Trip", kind: "T" })
    ]);
  });

  it("INGEST-3.18: a morning trip leaves the afternoon set as it is", () => {
    const { set } = proposeSet(
      chugim((g, d, b) => g === 1 && d === 3 && b <= 1)
    );
    expect(set).toMatchObject({ days: ["Tuesday", "Thursday"], who: [] });
  });

  it("INGEST-3.18: every bunk on a trip during it on one of its days still keeps the set's time", () => {
    // The Juniors are out on Tuesday afternoon, the Seniors on Thursday's.
    const { set } = proposeSet(
      chugim((g, d, b) => b >= 2 && (g < 2 ? d === 1 : d === 3))
    );
    expect(set).toMatchObject({ days: ["Tuesday", "Thursday"], who: [] });
  });
});
