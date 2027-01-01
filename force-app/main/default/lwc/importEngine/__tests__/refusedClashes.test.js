// INGEST-3.16: the import's review asks about every clash the save would refuse, so answering
// every question never ends in Add refused with nothing to fix. Camp Willow Bend, made up.
import {
  buildProposal,
  importNotes,
  LEAVE_OUT,
  planFor,
  questionCards
} from "./data/engine";
import * as XLSX from "xlsx";
import { workbookFile } from "c/importEngine";
import { nsRecord } from "test-support/namespace";
import { clashesLeft as clashesLeftIn } from "../refusedClashes";

// The camp handed over as the package sends it (namespaced in the namespaced run).
const clashesLeft = (p, existing) => clashesLeftIn(p, nsRecord(existing));
import { CHILDREN, FIELD, childRows } from "c/schema";
import { setTimeClashes } from "../setTimeClashes";
import { byGroupFiles, existingSetup, program, terms } from "./data/samples";
import { LEAVE_OUT_ANSWER } from "../questions";

const WEEKDAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday"
];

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
    const id = "refused|Main|Field games|group";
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
    const answered = propose({ "refused|Main|Swim|group": LEAVE_OUT });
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
    const answered = propose({ "refused|Main|Archery|place": "noPlace" });
    expect(
      answered.recurring
        .filter((r) => r.name === "Archery")
        .map((r) => r.locationKey)
    ).toEqual([null]);
    expect(
      refusedCards(answered, { "refused|Main|Archery|place": "noPlace" })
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

// ---------- every answer leaves nothing for the save to refuse ----------

const BLOCK_LABELS = [
  "Period 1 9:00-9:45",
  "Period 2 9:50-10:35",
  "Lunch 11:30-12:15",
  "Period 3 1:00-1:45"
];
const FIVE_DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];

/**
 * A by-group workbook per group: cell(g, d, b) -> text, or { text, span } for a cell merged down
 * over the next blocks.
 */
function mergedFiles(cell) {
  return GROUPS.map((g, gi) => {
    const rows = [["Time", ...FIVE_DAYS]];
    const merges = [];
    BLOCK_LABELS.forEach((label, b) => {
      rows.push([
        label,
        ...FIVE_DAYS.map((_, d) => {
          const c = cell(gi, d, b);
          if (c && c.span) {
            merges.push({
              s: { r: b + 1, c: d + 1 },
              e: { r: b + c.span, c: d + 1 }
            });
            return c.text;
          }
          return c || "";
        })
      ]);
    });
    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws["!merges"] = merges;
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, g);
    const data = XLSX.write(wb, { type: "array", bookType: "xlsx" });
    return workbookFile(XLSX, `Camp - ${g}.xlsx`, new Uint8Array(data));
  });
}

/** Every key once in each list of the save. */
function keysOnce(plan) {
  return Object.entries(plan)
    .filter(([, list]) => Array.isArray(list))
    .every(([, list]) => {
      const keys = list.map((e) => e && e.key).filter(Boolean);
      return new Set(keys).size === keys.length;
    });
}

/**
 * Every way of answering the clash questions (INGEST-3.11 and 3.16), each with each of its options,
 * the questions an answer brings answered too: { answers, proposal } for each way, all answered.
 */
function everyWay(propose, base = {}, limit = 400) {
  const done = [];
  const queue = [base];
  while (queue.length && done.length < limit) {
    const answers = queue.shift();
    const p = propose(answers);
    const open = questionCards(p, terms, answers).find(
      (c) => /^(clash|refused)\|/.test(c.id) && !(c.id in answers)
    );
    if (!open) {
      done.push({ answers, p });
      continue;
    }
    open.options.forEach((o) => queue.push({ ...answers, [open.id]: o.value }));
  }
  // Every way was gone through: none left waiting at the cap.
  expect(queue).toEqual([]);
  return done;
}

const clockMinutes = (text) => {
  const [h, m] = text.split(":").map(Number);
  return h * 60 + m;
};

/**
 * The season as the server would hold it after this save, built from the save itself (the plan)
 * and the camp as it was, the way SetTimePlanReader reads a season: each program's blocks in time
 * order (the camp's and the plan's), its days as the plan writes them, its groups, and every
 * fixed and recurring activity, the camp's with the plan's changes and the plan's new ones, who
 * read from its keys. Nothing of the review's own model is used, so the shared-examples clash
 * finder run on it checks the save the server's way.
 */
function seasonAfter(plan, existing) {
  const camp = nsRecord(existing) || { programs: [], locations: [] };
  const F = FIELD;
  const programs = new Map();
  const programOfKey = new Map();
  for (const entry of camp.programs || []) {
    const held = {
      days: WEEKDAYS.filter((d) => entry.program[F.Program[d]]),
      blocks: (entry.timeBlocks || []).map((b, i) => ({
        key: b.Id,
        name: b.Name,
        start: b[F.TimeBlock.StartTime] / 60000,
        end: b[F.TimeBlock.EndTime] / 60000,
        partOfDay: b[F.TimeBlock.PartOfDay] || null,
        order: b[F.TimeBlock.SortOrder] || i
      })),
      groups: (entry.divisions || []).flatMap((d) =>
        (d.groups || []).map((g) => ({
          id: g.Id,
          division: d.division.Id,
          availability: g[F.Group.Availability] || null
        }))
      )
    };
    programs.set(entry.program.Id, held);
  }
  for (const e of plan.programs) {
    if (e.id) {
      programs.get(e.id).days = e.days;
    } else {
      programs.set(e.key, { days: e.days, blocks: [], groups: [] });
    }
  }
  for (const e of plan.timeBlocks) {
    if (e.id) {
      const block = [...programs.values()]
        .flatMap((x) => x.blocks)
        .find((b) => b.key === e.id);
      Object.assign(block, {
        start: clockMinutes(e.start),
        end: clockMinutes(e.end)
      });
    } else {
      programs.get(e.programKey).blocks.push({
        key: e.key,
        name: e.name,
        start: clockMinutes(e.start),
        end: clockMinutes(e.end),
        partOfDay: e.partOfDay,
        order: e.sortOrder
      });
    }
  }
  for (const held of programs.values()) {
    held.blocks.sort((a, b) => a.start - b.start || a.order - b.order);
  }
  for (const e of plan.divisions) {
    programOfKey.set(e.key, e.programKey);
  }
  for (const entry of camp.programs || []) {
    for (const d of entry.divisions || []) {
      programOfKey.set(d.division.Id, entry.program.Id);
    }
  }
  for (const e of plan.groups) {
    if (e.id) {
      const g = [...programs.values()]
        .flatMap((x) => x.groups)
        .find((x) => x.id === e.id);
      g.division = e.divisionKey;
    } else {
      programs.get(programOfKey.get(e.divisionKey)).groups.push({
        id: e.key,
        division: e.divisionKey,
        availability: e.availability || null
      });
    }
  }
  const items = [];
  const removed = new Set(plan.removals.map((r) => r.id));
  const item = (term, held, values) => {
    const start = held.blocks.findIndex((b) => b.key === values.blockKey);
    const who = values.who || [];
    items.push({
      name: values.name,
      term,
      program: held,
      start: start < 0 ? null : start,
      length: values.length || 1,
      days: term === "FixedActivity" ? held.days : values.days,
      groupIds: new Set(
        held.groups
          .filter(
            (g) =>
              term === "FixedActivity" ||
              !who.length ||
              who.includes(g.id) ||
              who.includes(g.division)
          )
          .map((g) => g.id)
      ),
      weekIds: null,
      locationId: values.locationKey || null,
      earlyDay: values.earlyDay || null,
      early: values.earlyBlocks || 0
    });
  };
  for (const [list, term, ofCamp] of [
    ["fixedActivities", "FixedActivity", "fixedActivities"],
    ["recurringActivities", "RecurringActivity", "recurringActivities"]
  ]) {
    const f = F[term];
    for (const entry of camp.programs || []) {
      for (const r of entry[ofCamp] || []) {
        if (removed.has(r.Id)) continue;
        const change = plan[list].find((e) => e.id === r.Id) || {};
        item(term, programs.get(entry.program.Id), {
          name: r.Name,
          blockKey: change.blockKey || r[f.TimeBlock],
          length: change.length || r[f.Length],
          days: change.days || WEEKDAYS.filter((d) => r[f[d]]),
          who: childRows(r, CHILDREN.RecurringActivity.Coverages).flatMap((c) =>
            [c[F.Coverage.Division], c[F.Coverage.Group]].filter(Boolean)
          ),
          locationKey: r[f.Location],
          earlyDay: change.earlyDay || r[f.EarlyDay],
          earlyBlocks: change.earlyBlocks || r[f.EarlyBlocks]
        });
      }
    }
    for (const e of plan[list].filter((x) => !x.id)) {
      item(term, programs.get(e.programKey), e);
    }
  }
  return {
    weeks: [],
    off: {},
    locations: Object.fromEntries([
      ...(camp.locations || []).map((l) => [
        l.Id,
        { name: l.Name, fits: l[F.Location.GroupsThatFit] }
      ]),
      ...plan.locations.map((l) => [
        l.key,
        { name: l.name, fits: l.groupsThatFit }
      ])
    ]),
    items: [
      ...items.filter((i) => i.term === "FixedActivity"),
      ...items.filter((i) => i.term === "RecurringActivity")
    ]
  };
}

// The camp's Archery in a short Flag block the file doesn't show, between Periods 1 and 2.
const CAMP_WITH_FLAG = existingSetup({
  weeks: [WEEK1],
  programs: [
    program("p1", "Main", {
      blocks: [
        ["b1", "Period 1", at(9), at(9, 45)],
        ["bf", "Flag", at(9, 45), at(9, 50)],
        ["b2", "Period 2", at(9, 50), at(10, 35)],
        ["b3", "Lunch", at(11, 30), at(12, 15)],
        ["b4", "Period 3", at(13), at(13, 45)]
      ],
      divisions: MAIN.divisions.map((d) => [
        d.division.Id,
        d.division.Name,
        d.groups.map((g) => [g.Id, g.Name])
      ]),
      fixed: [{ Id: "f1", Name: "Lunch", TimeBlock__c: "b3", Length__c: 1 }],
      recurring: [
        {
          Id: "r1",
          Name: "Archery",
          TimeBlock__c: "bf",
          Length__c: 1,
          Monday__c: true,
          Coverages__r: [{ Group__c: "g1" }]
        }
      ]
    })
  ]
});

// The camp's Archery for Cedar in Period 2 every day and Swim in Period 1 on Mondays; the file
// moves Archery to Period 1 every day.
const CAMP_WITH_SWIM = existingSetup({
  weeks: [WEEK1],
  programs: [
    program("p1", "Main", {
      blocks: MAIN.timeBlocks.map((b) => [
        b.Id,
        b.Name,
        b.StartTime__c / 60000,
        b.EndTime__c / 60000
      ]),
      divisions: MAIN.divisions.map((d) => [
        d.division.Id,
        d.division.Name,
        d.groups.map((g) => [g.Id, g.Name])
      ]),
      fixed: [{ Id: "f1", Name: "Lunch", TimeBlock__c: "b3", Length__c: 1 }],
      recurring: [
        {
          Id: "r1",
          Name: "Archery",
          TimeBlock__c: "b2",
          Length__c: 1,
          Monday__c: true,
          Tuesday__c: true,
          Wednesday__c: true,
          Thursday__c: true,
          Friday__c: true,
          Coverages__r: [{ Group__c: "g1" }]
        },
        {
          Id: "r2",
          Name: "Swim",
          TimeBlock__c: "b1",
          Length__c: 1,
          Monday__c: true,
          Coverages__r: [{ Group__c: "g1" }]
        }
      ]
    })
  ]
});
const MOVE =
  "change|recurring|Main|Archery|Period 1|1|Monday,Tuesday,Wednesday,Thursday,Friday";
function archeryMoved(g, d, b) {
  if (b === 2) return "Lunch";
  return g === 0 && b === 0
    ? "Archery"
    : ["Art", "Soccer", "Drama", "Music"][(g + b + d) % 4];
}

// Juniors' Color games at the Range on Friday from Period 2 on.
function colorGames(g, d, b) {
  return d === 4 && g < 2 && b >= 1 ? "Color games @ Range" : rotation(g, d, b);
}

const CAMP_WITH_RANGE = existingSetup({
  programs: [MAIN],
  weeks: [WEEK1],
  locations: [{ Id: "l1", Name: "Range", GroupsThatFit__c: 1 }]
});

describe("INGEST-3.16: every answer leaves nothing for the save to refuse", () => {
  // Juniors have Field games over Periods 1 and 2 on Monday (one cell over both), Seniors in
  // Period 1 only, where Cedar has the camp's Archery in Period 2.
  const merged = (g, d, b) => {
    if (d === 0 && b === 0)
      return g < 2 ? { text: "Field games", span: 2 } : "Field games";
    if (d === 0 && b === 1 && g < 2) return "";
    return rotation(g, d, b);
  };

  it("INGEST-3.16: going around leaves a run keyed like another of its name: both keep their groups, each key once", () => {
    const existing = existingSetup({ programs: [MAIN], weeks: [WEEK1] });
    const propose = (answers) =>
      buildProposal({ files: mergedFiles(merged), existing, terms, answers });
    const [card] = refusedCards(propose({}), {});
    expect(card.options.map((o) => o.value)).toEqual(["around", LEAVE_OUT]);
    const p = propose({ [card.id]: "around" });
    const runs = p.recurring
      .filter((r) => r.name === "Field games")
      .map((r) => [r.block, r.length, [...r.groups].sort().join(",")]);
    expect(runs.sort()).toEqual([
      [0, 1, "Birch,Cedar"],
      [0, 1, "Maple,Oak"]
    ]);
    expect(keysOnce(planFor(p, existing, "season1"))).toBe(true);
  });

  // INGEST-3.17
  it("INGEST-3.17: a set time over a camp block the file doesn't show is set up on exactly the file's blocks, and said", () => {
    // Juniors' Field games over Periods 1 and 2 on Monday; the camp has a short Flag block
    // between them, where Cedar has Archery. Saved from Period 1 for two blocks, it would hold
    // Period 1 and Flag, not Period 2.
    const p = buildProposal({
      files: mergedFiles(merged),
      existing: CAMP_WITH_FLAG,
      terms,
      answers: {}
    });
    expect(refusedCards(p, {})).toEqual([]);
    const plan = planFor(p, CAMP_WITH_FLAG, "season1");
    expect(
      plan.recurringActivities
        .filter((r) => r.name === "Field games")
        .map((r) => [r.blockKey, r.length])
        .sort()
    ).toEqual([
      ["b1", 1],
      ["b1", 1],
      ["b2", 1]
    ]);
    expect(keysOnce(plan)).toBe(true);
    expect(importNotes(p, terms).map((n) => n.text)).toContain(
      "Field games is set up at Period 1 and Period 2 in Main, around Flag, which the file doesn't show."
    );
    // The server's way: Period 2 held, Flag left to the camp's Archery, nothing to refuse.
    expect(
      setTimeClashes(seasonAfter(plan, CAMP_WITH_FLAG)).map((c) => c.kind)
    ).toEqual([]);
  });

  // INGEST-3.17
  describe("INGEST-3.17: the file against a camp set time, as the save counts them", () => {
    // The Flag camp, with one set time of the camp's own in place of its Archery.
    const campWith = (kind, item) =>
      existingSetup({
        weeks: [WEEK1],
        programs: [
          {
            ...CAMP_WITH_FLAG.programs[0],
            fixedActivities:
              kind === "fixed"
                ? [item]
                : CAMP_WITH_FLAG.programs[0].fixedActivities,
            recurringActivities: kind === "recurring" ? [item] : []
          }
        ]
      });
    const everyDay = Object.fromEntries(
      FIVE_DAYS.map((d) => [`${d}__c`, true])
    );
    // Cedar's Archery written over Periods 1 and 2 every day.
    const longer = (g, d, b) => {
      if (g === 0 && b === 0) return { text: "Archery", span: 2 };
      if (g === 0 && b === 1) return "";
      return rotation(g, d, b);
    };
    const archery = (blockKey, length) => ({
      Id: "r1",
      Name: "Archery",
      TimeBlock__c: blockKey,
      Length__c: length,
      ...everyDay,
      Coverages__r: [{ Group__c: "g1" }]
    });
    function archeryInPeriodOne(g, d, b) {
      return g === 0 && b === 0 ? "Archery" : rotation(g, d, b);
    }
    const OVER =
      "Archery's time in the file runs over a time block of Main the file doesn't show, so it stays as it is.";
    const read = (camp, cell) =>
      buildProposal({
        files: mergedFiles(cell),
        existing: camp,
        terms,
        answers: {}
      });

    it("INGEST-3.17: the camp's Archery over Period 1 and Flag, the file's over Periods 1 and 2: noticed, and it stays as it is, said", () => {
      // Read as before, both "from Period 1 for 2 blocks": the same, and nothing was said.
      const camp = campWith("recurring", archery("b1", 2));
      const p = read(camp, longer);
      expect(p.asks.filter((a) => a.type === "recurring")).toEqual([]);
      expect(p.updates.recurring).toEqual([]);
      expect(importNotes(p, terms).map((n) => n.text)).toContain(OVER);
    });

    it("INGEST-3.17: a change the file makes that can't be one record is not asked about, and said", () => {
      const camp = campWith("recurring", archery("b1", 1));
      const p = read(camp, longer);
      expect(p.asks.filter((a) => a.type === "recurring")).toEqual([]);
      expect(p.updates.recurring).toEqual([]);
      expect(importNotes(p, terms).map((n) => n.text)).toContain(OVER);
    });

    it("INGEST-3.17: the camp's Archery over Period 1 and Flag, the file's in Period 1 only: the change is shown", () => {
      const camp = campWith("recurring", archery("b1", 2));
      const p = read(camp, archeryInPeriodOne);
      const [ask] = p.asks.filter((a) => a.type === "recurring");
      expect([ask.block.name, ask.length]).toEqual(["Period 1", 1]);
      expect(importNotes(p, terms).map((n) => n.text)).not.toContain(OVER);
    });

    it("INGEST-3.17: a fixed activity the same way: the camp's Assembly over Period 1 and Flag, the file's over Periods 1 and 2", () => {
      const camp = campWith("fixed", {
        Id: "f2",
        Name: "Assembly",
        TimeBlock__c: "b1",
        Length__c: 2
      });
      const p = read(camp, (g, d, b) => {
        if (b === 0) return { text: "Assembly", span: 2 };
        if (b === 1) return "";
        return rotation(g, d, b);
      });
      expect(p.asks.filter((a) => a.type === "fixed")).toEqual([]);
      expect(p.updates.fixed).toEqual([]);
      expect(importNotes(p, terms).map((n) => n.text)).toContain(
        "Assembly's time in the file runs over a time block of Main the file doesn't show, so it stays as it is."
      );
    });

    it("INGEST-3.17 counter-case: the same file again, the camp's records already a record per run, says nothing", () => {
      // As the first import of this file set it up: Archery in Period 1 and in Period 2, Flag
      // between them left to the camp.
      const camp = existingSetup({
        weeks: [WEEK1],
        programs: [
          {
            ...CAMP_WITH_FLAG.programs[0],
            recurringActivities: [
              archery("b1", 1),
              { ...archery("b2", 1), Id: "r2" }
            ]
          }
        ]
      });
      const p = read(camp, longer);
      expect(p.asks.filter((a) => a.type === "recurring")).toEqual([]);
      expect(p.updates.recurring).toEqual([]);
      expect(importNotes(p, terms).map((n) => n.text)).not.toContain(OVER);
    });

    it("INGEST-3.17: the same runs on other days still differ, and are said", () => {
      const fewerDays = (r) => ({ ...r, Friday__c: false });
      const camp = existingSetup({
        weeks: [WEEK1],
        programs: [
          {
            ...CAMP_WITH_FLAG.programs[0],
            recurringActivities: [
              fewerDays(archery("b1", 1)),
              fewerDays({ ...archery("b2", 1), Id: "r2" })
            ]
          }
        ]
      });
      expect(
        importNotes(read(camp, longer), terms).map((n) => n.text)
      ).toContain(OVER);
    });

    it("INGEST-3.17 counter-case: the camp's Archery in Period 1, the file's too: nothing to change or say", () => {
      const camp = campWith("recurring", archery("b1", 1));
      const p = read(camp, archeryInPeriodOne);
      expect(p.asks.filter((a) => a.type === "recurring")).toEqual([]);
      expect(importNotes(p, terms).map((n) => n.text)).not.toContain(OVER);
    });
  });

  it("INGEST-3.16: the file's change to a camp set time that the save would refuse is asked; Leave it out keeps it as it is", () => {
    const propose = (answers) =>
      buildProposal({
        files: byGroupFiles(GROUPS, archeryMoved),
        existing: CAMP_WITH_SWIM,
        terms,
        answers
      });
    const answers = { [MOVE]: "change" };
    const [card] = refusedCards(propose(answers), answers);
    expect([card.id, card.title]).toEqual([
      "refused|Main|Archery|group",
      "What is “Archery” at Period 1 on Monday, where “Swim” is?"
    ]);
    expect(card.options.map((o) => [o.value, o.description])).toEqual([
      [
        LEAVE_OUT,
        "“Archery” stays as it is; the file's change to it is not made."
      ]
    ]);
    expect(propose(answers).updates.recurring.map((u) => u.id)).toEqual(["r1"]);
    const kept = { ...answers, [card.id]: LEAVE_OUT };
    const p = propose(kept);
    expect(p.updates.recurring).toEqual([]);
    expect(clashesLeft(p, CAMP_WITH_SWIM)).toEqual([]);
  });

  it("INGEST-3.16: a name in two kinds of clash is asked about each, and answering both leaves nothing to refuse", () => {
    // Juniors' Field games at the Range over Periods 1 and 2 on Monday: Cedar's Archery is in
    // Period 2, and the Range fits one group.
    const atRange = (g, d, b) => {
      if (d === 0 && b <= 1 && g < 2) return "Field games @ Range";
      return rotation(g, d, b);
    };
    const propose = (answers) =>
      buildProposal({
        files: byGroupFiles(GROUPS, atRange),
        existing: CAMP_WITH_RANGE,
        terms,
        answers
      });
    const around = { "refused|Main|Field games|group": "around" };
    expect(refusedCards(propose(around), around).map((c) => c.id)).toEqual([
      "refused|Main|Field games|group",
      "refused|Main|Field games|place"
    ]);
    const both = { ...around, "refused|Main|Field games|place": "noPlace" };
    const p = propose(both);
    expect(clashesLeft(p, CAMP_WITH_RANGE)).toEqual([]);
    expect(blocksOf(p, "Field games")).toEqual([0]);
  });

  it("INGEST-3.16: a name INGEST-3.11 asks about is still asked about a place too full", () => {
    // Juniors' Color games at the Range on Friday from Period 2 on, over the camp's fixed Lunch;
    // the Range fits one group.
    const propose = (answers) =>
      buildProposal({
        files: byGroupFiles(GROUPS, colorGames),
        existing: CAMP_WITH_RANGE,
        terms,
        answers
      });
    const ids = questionCards(propose({}), terms, {})
      .map((c) => c.id)
      .filter((id) => /^(clash|refused)\|/.test(id));
    expect(ids).toEqual([
      "clash|Main|Color games",
      "refused|Main|Color games|place"
    ]);
  });

  it("INGEST-3.16: every answer to every clash question saves each key once and leaves no clash", () => {
    const atRange = (g, d, b) => {
      if (d === 0 && b <= 1 && g < 2) return "Field games @ Range";
      return rotation(g, d, b);
    };
    const twoWeeks = [1, 2].flatMap((n) =>
      byGroupFiles(GROUPS, (g, d, b) => {
        if (g < 2 && b === 1) return n === 1 ? "Swim" : "Hiking";
        return rotation(g, d, b);
      }).map((f) => ({ ...f, name: `Week ${n} - ${f.name}` }))
    );
    const cases = [
      [mergedFiles(merged), CAMP_WITH_RANGE, {}],
      [byGroupFiles(GROUPS, atRange), CAMP_WITH_RANGE, {}],
      [byGroupFiles(GROUPS, colorGames), CAMP_WITH_RANGE, {}],
      [twoWeeks, null, {}],
      [mergedFiles(merged), CAMP_WITH_FLAG, {}],
      [byGroupFiles(GROUPS, archeryMoved), CAMP_WITH_SWIM, { [MOVE]: "change" }]
    ];
    let ways = 0;
    for (const [files, existing, base] of cases) {
      for (const { answers, p } of everyWay(
        (a) => buildProposal({ files, existing, terms, answers: a }),
        base
      )) {
        ways++;
        expect([answers, keysOnce(planFor(p, existing, "season1"))]).toEqual([
          answers,
          true
        ]);
        expect([answers, clashesLeft(p, existing).length]).toEqual([
          answers,
          0
        ]);
        // The same, checked the server's way from the save itself.
        const plan = planFor(p, existing, "season1");
        expect([
          answers,
          setTimeClashes(seasonAfter(plan, existing)).map((c) => c.kind)
        ]).toEqual([answers, []]);
      }
    }
    expect(ways).toBeGreaterThanOrEqual(10);
  });
});

describe("INGEST-3.16: the cards for a day the program doesn't run, and past the last block", () => {
  const cardOf = (ask) =>
    questionCards(
      {
        reading: {
          pairs: [],
          placements: [{}],
          timeAsks: [],
          groupAsks: [],
          disagreements: []
        },
        asks: [ask]
      },
      terms,
      {}
    )[0];
  const base = {
    type: "refused",
    name: "Hike",
    program: "Main",
    change: false,
    fixed: false,
    other: null,
    group: null,
    place: null,
    fits: null,
    count: null,
    around: false
  };

  it("INGEST-3.16: a day the program doesn't run offers its other days, or leaving it out", () => {
    const card = cardOf({
      ...base,
      id: "refused|Main|Hike|day",
      kind: "CLOSED_DAY",
      block: "Period 1",
      day: "Saturday",
      days: ["Monday", "Wednesday"],
      otherDays: true
    });
    expect(card.title).toBe("“Hike” is on Saturday, when Main doesn't run");
    expect(card.options.map((o) => [o.value, o.label])).toEqual([
      ["otherDays", "Only on Monday and Wednesday"],
      [LEAVE_OUT, LEAVE_OUT_ANSWER]
    ]);
  });

  it("INGEST-3.16: past the last block offers only leaving it out", () => {
    const card = cardOf({
      ...base,
      id: "refused|Main|Hike|end",
      kind: "PAST_END",
      block: "Period 3",
      day: null,
      days: ["Monday"],
      otherDays: false
    });
    expect(card.title).toBe("“Hike” runs past the last time block of Main");
    expect(card.options.map((o) => o.value)).toEqual([LEAVE_OUT]);
  });
});
