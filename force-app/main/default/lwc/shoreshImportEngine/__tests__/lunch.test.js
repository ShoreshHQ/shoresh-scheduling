// docs/import/classification.md INGEST-3.13 (Greg 2026-12-05): a group the file shows with no Lunch
// on a day has none added, unless a trip or event covers its Lunch's time then: an overlay of that
// time, that week (INGEST-3.18), so its weekly Lunch keeps the day. Made-up camp only.
import { buildProposal, importNotes } from "./data/engine";
import * as XLSX from "xlsx";
import { workbookFile } from "c/shoreshImportEngine";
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

const plain = (g, d, b) => {
  return b === LUNCH_AT[g] ? "Lunch" : ROTATION[(g + d + b) % ROTATION.length];
};
const propose = (cell, answers = {}) =>
  buildProposal({
    files: week(cell),
    existing: null,
    terms,
    answers: { "kind|Lunch": "recurring", ...answers }
  });
/** The days each Lunch record gives a group. */
const lunchDays = (p, group) =>
  p.recurring
    .filter((r) => r.name === "Lunch" && r.groups.includes(group))
    .flatMap((r) => r.days);
const once = (p, group) =>
  expect(new Set(lunchDays(p, group)).size).toBe(lunchDays(p, group).length);

describe("INGEST-3.13: a day the file shows no Lunch for a group", () => {
  it("INGEST-3.13: a group at an event over Lunch keeps its Lunch that day, one record with its division's, nothing said", () => {
    // The event is over the middle of Tuesday: Bunk 2 is at camp first and last thing.
    const event = (g, d, b) => {
      return g === 1 && d === 1 && b >= 1 && b <= 3
        ? "Special Event"
        : plain(g, d, b);
    };
    const p = propose(event);
    expect(lunchDays(p, "Bunk 2")).toHaveLength(5);
    once(p, "Bunk 2");
    // Bunk 2 is in Bunk 1's Lunch, which is every day: no record is added.
    expect(p.recurring.filter((r) => r.name === "Lunch")).toHaveLength(2);
    expect(importNotes(p, terms).filter((n) => /Lunch/.test(n.text))).toEqual(
      []
    );
  });

  it("INGEST-3.13: a group alone in its division keeps its own Lunch's time on its event days, never two alike", () => {
    // Bunk 5 is at an event over Lunch Monday and Tuesday; it eats at 12:00 the other days.
    const event = (g, d, b) => {
      return g === 4 && d < 2 && b >= 1 && b <= 3
        ? "Special Event"
        : plain(g, d, b);
    };
    const p = propose(event);
    expect(lunchDays(p, "Bunk 5")).toHaveLength(5);
    const keys = p.recurring.map((r) => r.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("INGEST-3.13: a group at an event all day keeps the day; one with Lunch at another time has no second one", () => {
    const away = (g, d, b) => {
      return g === 1 && d === 1 ? "Special Event" : plain(g, d, b);
    };
    expect(lunchDays(propose(away), "Bunk 2")).toHaveLength(5);
    const late = (g, d, b) => {
      if (g === 1 && d === 1) return b === 4 ? "Lunch" : ROTATION[b];
      return plain(g, d, b);
    };
    once(propose(late), "Bunk 2");
  });

  it("INGEST-3.13: counter-case: another Lunch name is never given; a block taken by an activity has nothing added", () => {
    const event = (g, d, b) => g === 1 && d === 1 && b >= 1 && b <= 3;
    // Bunk 1 writes its Lunch otherwise: Bunk 2's own Lunch keeps its event day.
    const early = (g, d, b) => {
      if (event(g, d, b)) return "Special Event";
      if (g === 0 && b === LUNCH_AT[g]) return "Early Lunch";
      return plain(g, d, b);
    };
    expect(lunchDays(propose(early), "Bunk 2")).toHaveLength(5);
    expect(
      propose(early).recurring.filter((r) => r.name === "Early Lunch")
    ).toEqual([expect.objectContaining({ groups: ["Bunk 1"] })]);
    // Bunk 2 has Archery in its Lunch block on Tuesday, the event around it.
    const taken = (g, d, b) => {
      if (g === 1 && d === 1 && b === LUNCH_AT[g]) return "Archery";
      return event(g, d, b) && b !== LUNCH_AT[g]
        ? "Special Event"
        : plain(g, d, b);
    };
    expect(lunchDays(propose(taken), "Bunk 2")).not.toContain("Tuesday");
  });

  it("INGEST-3.13: counter-case: a group with no Lunch and nothing over it has none added", () => {
    // Bunk 2's Lunch block is empty on Tuesday: gone home, or simply none.
    const none = (g, d, b) => {
      if (g === 1 && d === 1 && b === LUNCH_AT[g]) return "";
      return plain(g, d, b);
    };
    expect(lunchDays(propose(none), "Bunk 2")).not.toContain("Tuesday");
  });

  it("INGEST-3.13: counter-case: a Lunch at another time one day is never joined to one on more days", () => {
    // Bunks 1 and 2 at block 2 every day; Bunk 2 at block 3 on Tuesday, at an event Friday.
    const moved = (g, d, b) => {
      if (g === 1 && d === 4 && b >= 1 && b <= 3) return "Special Event";
      if (g === 1 && d === 1) return b === 3 ? "Lunch" : ROTATION[b];
      return plain(g, d, b);
    };
    const p = propose(moved);
    const twice = p.recurring.filter(
      (r) =>
        r.name === "Lunch" &&
        r.groups.includes("Bunk 2") &&
        r.days.includes("Tuesday")
    );
    // Its own Tuesday Lunch at block 3 stands (set up, INGEST-3.14); no Lunch is added beside it.
    expect(twice.map((r) => [r.block, r.days])).toEqual([[3, ["Tuesday"]]]);
  });

  it("INGEST-3.13: the camp's Lunch on every day, the file with an event over it one day: nothing to change", () => {
    // Bunk 1 has Lunch at block 2, at an event over it on Tuesday.
    const one = (g, d, b) => {
      if (g === 0 && d === 1 && b >= 1 && b <= 3) return "Special Event";
      if (g === 0 && b === 2) return "Lunch";
      return ROTATION[(g + d + b) % ROTATION.length];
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
      files: week(one),
      existing,
      terms,
      answers: {}
    });
    expect(p.asks.map((a) => a.id).join()).not.toContain("change|recurring");
    expect(p.updates.recurring).toEqual([]);
    // Nothing says the camp's Lunch is at other times in the file.
    expect(p.notes.filter((n) => n.type === "kindDiffers")).toEqual([]);
  });

  it("INGEST-3.13: counter-case: a day no group has Lunch (a short Friday, a cookout) has none added", () => {
    // Camp ends at 11:45 on Friday for the Seniors; the Juniors still eat at 11:00.
    const short = (g, d, b) => {
      if (d === 4 && b >= 3) return "";
      return plain(g, d, b);
    };
    // Nothing is over the Seniors' Lunch on Friday: no Friday Lunch for them.
    expect(lunchDays(propose(short), "Bunk 3")).not.toContain("Friday");
    const cookout = (g, d, b) => {
      if (d === 4 && b === LUNCH_AT[g]) return "";
      if (d === 4 && b === 4) return "Cookout";
      return plain(g, d, b);
    };
    GROUPS.forEach((g) =>
      expect(lunchDays(propose(cookout), g)).not.toContain("Friday")
    );
  });
});

describe("INGEST-3.13: the files read in any order", () => {
  // One workbook, its sheets Monday to Friday in reading order (the CSVs above sort
  // alphabetically, Friday first, and hid it).
  function workbookWeek(cell) {
    const wb = XLSX.utils.book_new();
    DAYS.forEach((day, d) =>
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.aoa_to_sheet([
          ["", ...DIVISIONS],
          ["Time", ...GROUPS],
          ...TIMES.map((t, b) => [t, ...GROUPS.map((_, g) => cell(g, d, b))])
        ]),
        day
      )
    );
    const data = XLSX.write(wb, { type: "array", bookType: "xlsx" });
    return workbookFile(XLSX, "Camp Willow Bend.xlsx", new Uint8Array(data));
  }

  it("INGEST-3.13: a Monday-to-Friday workbook keeps the event day in its division's Lunch, never a second Lunch", () => {
    const event = (g, d, b) => {
      return g === 1 && d === 1 && b >= 1 && b <= 3
        ? "Special Event"
        : plain(g, d, b);
    };
    const p = buildProposal({
      files: [workbookWeek(event)],
      existing: null,
      terms,
      answers: { "kind|Lunch": "recurring" }
    });
    expect(lunchDays(p, "Bunk 2")).toHaveLength(5);
    GROUPS.forEach((g) => once(p, g));
    expect(p.recurring.filter((r) => r.name === "Lunch")).toHaveLength(2);
  });
});
