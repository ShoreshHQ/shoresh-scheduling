/**
 * The week editor's commands (commands.js) on a week alone, without the screen: what a rainy day,
 * a clear, an event put over cells, a copy and a paste are on a day or range. The screen and an
 * AI's tools (connect/cells.js) both give their commands through these.
 */
import { nsRecord } from "test-support/namespace";
import { buildTerms } from "c/terms";
import { editContextOf, lockedWords } from "../handEdits";
import { markOf, switchedOf } from "../rain";
import {
  clearCommand,
  clearDayTool,
  clearWeekTool,
  copyRange,
  pasteOnDay,
  placeOver,
  placeOverRange,
  rainyDay,
  rainyTool,
  sideBySide
} from "../commands";

// A made-up week, synthetic data only: Monday and Tuesday; Period 1, Period 2, Lunch; Bunk 1 to
// Bunk 3. Soccer is outdoors and its rain plan is Gym games; Boating runs two blocks.
const BLOCKS = [
  { id: "t1", name: "Period 1", startTime: "09:00", endTime: "09:45" },
  { id: "t2", name: "Period 2", startTime: "10:00", endTime: "10:45" },
  { id: "t3", name: "Lunch", startTime: "12:00", endTime: "12:45" }
];
const GROUPS = ["g1", "g2", "g3"].map((id, i) => ({
  id,
  name: `Bunk ${i + 1}`
}));
// Item numbers in rows: 1 Soccer, 2 Gym games, 3 Boating.
const ITEMS = [
  { kind: "A", id: "soccer", name: "Soccer" },
  { kind: "A", id: "gym", name: "Gym games" },
  { kind: "A", id: "boat", name: "Boating" }
];
const RECORDS = nsRecord({
  activities: [
    {
      Id: "soccer",
      Name: "Soccer",
      Outdoor__c: true,
      RainPlan__c: "gym",
      NoGroupLimit__c: true
    },
    { Id: "gym", Name: "Gym games", NoGroupLimit__c: true },
    { Id: "boat", Name: "Boating", NoGroupLimit__c: true, Length__c: 2 }
  ]
});
const SETUP = {
  special: { specialEvents: [{ Id: "ev1", Name: "Color War" }] },
  electives: { sets: [] }
};

const day = (rows, dateValue, rain) => ({
  dateValue,
  problem: null,
  blocks: BLOCKS,
  groups: GROUPS,
  items: ITEMS,
  rows,
  ...(rain ? { rain } : {})
});

// Monday: Bunk 1 Soccer then Boating over Period 2 and Lunch; Bunk 2 Soccer, Gym games; Bunk 3
// Open. Tuesday: all Open.
function draftOf(monday = ["1,3,^", "1,2,", ",,"], rain) {
  return {
    schedule: {
      days: [
        day(monday, "2026-06-29", rain),
        day([",,", ",,", ",,"], "2026-06-30")
      ]
    },
    activities: [
      { id: "soccer", name: "Soccer", length: 1 },
      { id: "gym", name: "Gym games", length: 1 },
      { id: "boat", name: "Boating", length: 2 }
    ],
    activityRecords: RECORDS.activities,
    locationRecords: [],
    fixedActivityRecords: [],
    recurringActivityRecords: [],
    otherPrograms: []
  };
}

const ctxOf = (draft = draftOf(), locks = null) =>
  editContextOf({ draft, t: buildTerms([]), setup: SETUP, locks });

describe("rainy day", () => {
  it("is the tool for the day, named as the day is, with the locks now", () => {
    const draft = draftOf();
    const tool = rainyTool(
      ctxOf(draft, new Set(["2026-06-29|g1|t1"])),
      draft,
      "2026-06-29"
    );
    expect(tool).toMatchObject({
      kind: "rain",
      dates: ["2026-06-29"],
      name: "Monday",
      label: "Rainy Monday"
    });
    expect([...tool.locks]).toEqual(["2026-06-29|g1|t1"]);
    expect(rainyTool(ctxOf(draft), draft, "2026-06-29").locks).toBeNull();
  });

  it("as a step switches the outdoor cells and says the marks before and after", () => {
    // Bunk 2 already has Gym games that day, so only Bunk 1's Soccer switches.
    const before = [markOf("g3", "t2", "soccer")];
    const draft = draftOf(undefined, before);
    const step = rainyDay(ctxOf(draft), draft, "2026-06-29");
    expect(step.label).toBe("Rainy Monday");
    expect(step.result.runs.map((r) => [r.group, r.after])).toEqual([
      [0, ["A:gym"]]
    ]);
    expect(step.marks.date).toBe("2026-06-29");
    expect(step.marks.before).toEqual(before);
    // Bunk 2's Soccer keeps its cell, marked full.
    expect(step.marks.after).toEqual([
      ...before,
      markOf("g2", "t1", "soccer"),
      switchedOf("g1", "t1", "gym")
    ]);
  });

  // LOCK-4.5
  it("switches a cell changed by hand, and leaves only a locked one", () => {
    const SOCCER = "2026-06-29|g1|t1";
    const draft = draftOf();
    const rained = (locks) =>
      rainyDay(ctxOf(draft, new Set(locks)), draft, "2026-06-29");
    const switched = rained([`${SOCCER}|hand`]);
    expect(switched.result.rain.locked).toEqual([]);
    expect(switched.result.runs.map((r) => [r.group, r.after])).toEqual([
      [0, ["A:gym"]]
    ]);
    const both = rained([SOCCER, `${SOCCER}|hand`]);
    expect(both.result.rain.locked).toHaveLength(1);
    expect(both.result.runs).toEqual([]);
  });

  it("on a dry day is nothing, said with the receipt", () => {
    const draft = draftOf();
    expect(rainyDay(ctxOf(draft), draft, "2026-06-30")).toEqual({
      nothing: "Rainy Tuesday: nothing outdoors to switch"
    });
  });
});

describe("clear", () => {
  it("names a day, a group's day and the week as Manual Build's Edit menu does", () => {
    const ctx = ctxOf();
    expect(clearDayTool(ctx, 0)).toEqual({
      kind: "clear",
      dates: ["2026-06-29"],
      name: "Monday"
    });
    expect(clearDayTool(ctx, 0, 1)).toEqual({
      kind: "clear",
      dates: ["2026-06-29"],
      name: "Bunk 2 · Monday",
      groupId: "g2"
    });
    expect(clearWeekTool(ctx, "Week 1")).toEqual({
      kind: "clear",
      dates: ["2026-06-29", "2026-06-30"],
      name: "Week 1",
      inWeek: true
    });
  });

  it("DIV-1.4: names two groups of one name with their divisions, in the menu, Undo and the lines", () => {
    // Bunk 1 and Bunk 2 are both "Bunk 4", one in Hilltop and one in Lakeside; Bunk 3 is its own.
    const twin = (grp) => (grp.id === "g3" ? grp : { ...grp, name: "Bunk 4" });
    const draft = draftOf();
    draft.schedule.days = draft.schedule.days.map((d) => ({
      ...d,
      groups: d.groups.map(twin)
    }));
    const division = (name, id) =>
      nsRecord({ division: { Name: name }, groups: [{ Id: id }] });
    const ctx = editContextOf({
      draft,
      t: buildTerms([]),
      setup: {
        ...SETUP,
        programs: [
          {
            divisions: [
              division("Hilltop", "g1"),
              division("Lakeside", "g2"),
              division("Pines", "g3")
            ]
          }
        ]
      }
    });
    const step = clearCommand(ctx, clearDayTool(ctx, 0, 1));
    expect(step.label).toBe("Cleared Bunk 4 (Lakeside) · Monday");
    expect(step.preview.lines[0]).toBe(
      "Bunk 4 (Lakeside) · Monday: Soccer, Gym games"
    );
    expect(lockedWords(ctx, { day: 0, group: 0, block: 0 })).toMatch(
      /^Locked: Bunk 4 \(Hilltop\) · Monday · /
    );
    // Counter-case: a group no other shares a name with keeps its own name.
    expect(clearDayTool(ctx, 0, 2).name).toBe("Bunk 3 · Monday");
  });

  it("is its step with the preview it is asked with first, or nothing", () => {
    const ctx = ctxOf();
    const step = clearCommand(ctx, clearDayTool(ctx, 0, 1));
    expect(step.label).toBe("Cleared Bunk 2 · Monday");
    expect(step.result.runs).toHaveLength(1);
    expect(step.preview.heading).toBe("Clear Bunk 2 · Monday?");
    expect(step.preview.lines[0]).toBe("Bunk 2 · Monday: Soccer, Gym games");
    expect(step.preview.rows).toBe(1);
    expect(clearCommand(ctx, clearDayTool(ctx, 1))).toEqual({
      nothing: "Nothing to clear on Tuesday."
    });
  });
});

describe("an event put over cells", () => {
  it("covers the whole placements the cells reach, in the order of the week", () => {
    const ctx = ctxOf();
    const result = placeOver(
      ctx,
      [
        { slot: { day: 0, group: 1, block: 1 } },
        { slot: { day: 0, group: 0, block: 1 } }
      ],
      "S:ev1",
      "Color War"
    );
    // Bunk 1's Boating runs into Lunch, so Bunk 1 is covered to Lunch.
    expect(result.rows).toEqual([
      { day: 0, group: 0, first: 1, last: 2 },
      { day: 0, group: 1, first: 1, last: 1 }
    ]);
    expect(result.runs.map((r) => [r.group, r.after])).toEqual([
      [0, ["S:ev1", "^S:ev1"]],
      [1, ["S:ev1"]]
    ]);
    expect(result.label).toMatch(/^Placed Color War · /);
  });

  it("over a range is every cell of its groups and blocks, either way round", () => {
    const ctx = ctxOf();
    const range = { day: 0, groups: [1, 2], top: 2, bottom: 1 };
    const result = placeOverRange(ctx, range, "S:ev1", "Color War");
    expect(result.rows).toEqual([
      { day: 0, group: 1, first: 1, last: 2 },
      { day: 0, group: 2, first: 1, last: 2 }
    ]);
  });

  it("is refused on a locked cell", () => {
    const ctx = ctxOf(draftOf(), new Set(["2026-06-29|g2|t2"]));
    const result = placeOverRange(
      ctx,
      { day: 0, groups: [1], top: 1, bottom: 1 },
      "S:ev1",
      "Color War"
    );
    expect(result.refused).toBeTruthy();
  });
});

describe("groups side by side", () => {
  it("are in the day's order, or null when there is a gap", () => {
    expect(sideBySide([2, 1])).toEqual([1, 2]);
    expect(sideBySide([0])).toEqual([0]);
    expect(sideBySide([0, 2])).toBeNull();
    expect(sideBySide([1, 1])).toBeNull();
  });
});

describe("copy and paste", () => {
  it("copies a range widened to whole placements, one cell per placement", () => {
    const ctx = ctxOf();
    // Bunk 1's Period 2 alone reaches the whole of Boating.
    const copied = copyRange(ctx, { day: 0, groups: [0], top: 1, bottom: 1 });
    expect(copied.clip.items).toEqual([
      expect.objectContaining({ slot: "A:boat", length: 2, dr: 0, dc: 0 })
    ]);
    expect(copied.said).toBe("Copied Boating.");
  });

  it("pastes with its top left at a cell of that day's grid, as one step", () => {
    const ctx = ctxOf();
    const copied = copyRange(ctx, {
      day: 0,
      groups: [0, 1],
      top: 0,
      bottom: 0
    });
    const step = pasteOnDay(ctx, copied.clip, { day: 1, group: 1, block: 0 });
    expect(step.label).toBe(
      "Pasted 2 activities · Bunk 2 · Tuesday · Period 1"
    );
    // Bunk 2 and Bunk 3 on Tuesday get Soccer.
    expect(step.result.runs.map((r) => [r.day, r.group, r.after])).toEqual([
      [1, 1, ["A:soccer"]],
      [1, 2, ["A:soccer"]]
    ]);
  });

  it("refuses a range with nothing in it to copy", () => {
    const ctx = ctxOf();
    expect(copyRange(ctx, { day: 1, groups: [], top: 0, bottom: 0 })).toEqual({
      refused: "Nothing to copy there."
    });
  });
});

// Greg, 2026-12-27: a hand edit isn't locked, so what the person puts over it goes in, and says so.
describe("replacing cells changed by hand", () => {
  const MON = "2026-06-29";
  // Bunk 1: Soccer changed by hand, Boating with only its second block marked. Bunk 2: Soccer as
  // built, Gym games changed by hand. Bunk 3: Period 1 cleared by hand.
  const BY_HAND = new Set(
    ["g1|t1", "g1|t3", "g2|t2", "g3|t1"].map((at) => `${MON}|${at}|hand`)
  );

  it("an event names each one once, a longer one whole, and the cell cleared by hand", () => {
    const range = { day: 0, groups: [0, 1, 2], top: 0, bottom: 1 };
    const placed = (ctx) => placeOverRange(ctx, range, "S:ev1", "Color War");
    expect(placed(ctxOf(draftOf(), BY_HAND)).said).toBe(
      "Replaced 4 changed by hand: Soccer · Bunk 1 · Monday; Boating · Bunk 1 · Monday; Gym games · Bunk 2 · Monday; Cleared by hand · Bunk 3 · Monday."
    );
    // As built, and on Manual Build (no marks): nothing to say.
    expect(placed(ctxOf(draftOf(), new Set())).said).toBeNull();
    expect(placed(ctxOf()).said).toBeNull();
  });

  it("one between two that change, already holding the same, isn't named", () => {
    const by = new Set([`${MON}|g1|t2|hand`]);
    const draft = draftOf(["2,4,2", ",,", ",,"]);
    const event = { kind: "S", id: "ev1", name: "Color War" };
    draft.schedule.days[0].items = [...ITEMS, event];
    const range = { day: 0, groups: [0], top: 0, bottom: 2 };
    const step = placeOverRange(
      ctxOf(draft, by),
      range,
      "S:ev1",
      "Color War",
      true
    );
    expect(step.runs.map((r) => r.before)).toEqual([
      ["A:gym", "S:ev1", "A:gym"]
    ]);
    expect(step.said).toBeNull();
  });

  it("a paste names them, but not one that already holds the same", () => {
    const ctx = ctxOf(draftOf(), BY_HAND);
    const copied = copyRange(ctx, {
      day: 0,
      groups: [1],
      top: 0,
      bottom: 1
    });
    const step = pasteOnDay(ctx, copied.clip, { day: 0, group: 0, block: 0 });
    // Bunk 1 has Soccer in Period 1 already; Gym games takes the place of Boating.
    expect(step.said).toBe(
      "Replaced 1 changed by hand: Boating · Bunk 1 · Monday."
    );
  });

  it("a rainy day names those it switched, in the same words", () => {
    const draft = draftOf();
    expect(rainyDay(ctxOf(draft, BY_HAND), draft, MON).said).toBe(
      "1 switched to rain plans, 1 full. Replaced 1 changed by hand: Soccer · Bunk 1 · Monday."
    );
    expect(rainyDay(ctxOf(draft, new Set()), draft, MON).said).toBe(
      "1 switched to rain plans, 1 full"
    );
  });
});
