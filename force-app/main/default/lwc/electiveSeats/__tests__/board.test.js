// The board, the counter and its sentences (board.js), from the seats screen's working (electives slice E7; repo ADR 0018 choices 28 to 37).

import { buildTerms } from "c/terms";
import { buildBoard, needsLook, problemSections, timeLabel } from "../board";
import { readRun } from "../reading";
import { MONDAY, TUESDAY, assignedView, runView, seat } from "./data/run";

const t = buildTerms([
  { term: "Group", singular: "Bunk", plural: "Bunks", isCustom: true },
  { term: "Seats", singular: "Seats", plural: "Seats", isCustom: false }
]);
describe("a time's name", () => {
  it("names a time by its day and start", () => {
    expect(timeLabel(runView().times[1])).toBe("Tue 12:30");
    expect(timeLabel({ ...runView().times[1], startTime: null })).toBe(
      "Tue Period 1"
    );
  });
});

// A set across three bunks in no division showed three columns all headed "Day 2 10:00" (UI
// pass, 2026-11-10): each time names its bunks under it, as the build screens name a column.
describe("the board's columns", () => {
  it("names the groups under a time shared by several, when they're in no division", () => {
    const base = runView();
    const view = runView({
      groups: [
        { id: "g1", name: "Aspen", divisionId: null, divisionName: null },
        { id: "g2", name: "Willow", divisionId: null, divisionName: null }
      ],
      times: [
        {
          ...base.times[0],
          key: `${MONDAY}|b1|g1`,
          divisionId: null,
          groupIds: ["g1"]
        },
        {
          ...base.times[0],
          key: `${MONDAY}|b1|g2`,
          divisionId: null,
          groupIds: ["g2"]
        }
      ]
    });
    const board = buildBoard(readRun(view), t);
    expect(board.columns.map((c) => [c.heading, c.groups])).toEqual([
      [timeLabel(base.times[0]), "Aspen"],
      [timeLabel(base.times[0]), "Willow"]
    ]);
    // Wherever else the time is named (downloads, problems, a seat's dialog), the group with it.
    expect(board.columns.map((c) => c.label)).toEqual([
      `${timeLabel(base.times[0])} · Aspen`,
      `${timeLabel(base.times[0])} · Willow`
    ]);
    expect(board.columns[1].words).toMatch(/, Willow$/);
  });

  it("a time on its own, or one named by its division, has no groups line", () => {
    const board = buildBoard(readRun(runView()), t);
    expect(board.columns.every((c) => c.groups === "")).toBe(true);
  });
});

describe("the board", () => {
  it("counts each offering at each time, with its dots and what is free", () => {
    const board = buildBoard(readRun(assignedView()), t);
    expect(board.columns.map((c) => c.label)).toEqual([
      "Mon 12:30",
      "Tue 12:30"
    ]);
    // Ceramics is only proposed: not on the board.
    expect(board.offeringRows.map((r) => r.name)).toEqual([
      "Archery",
      "Drama",
      "Pottery"
    ]);
    const archery = board.offeringRows[0];
    expect(archery.subs.map((s) => s.text)).toEqual(["2 seats"]);
    expect(archery.cells[0]).toMatchObject({ count: 2, of: "of 2", free: 0 });
    expect(archery.cells[0].dots.map((d) => d.className)).toEqual([
      "dot dot_on",
      "dot dot_on"
    ]);
    const drama = board.offeringRows[1];
    expect(drama.subs.map((s) => s.text)).toEqual(["No limit"]);
    expect(drama.cells[0]).toMatchObject({ count: 2, of: "", free: null });
    const pottery = board.offeringRows[2];
    expect(pottery.subs.map((s) => s.text)).toEqual(["10 seats", "at least 3"]);
    // One camper where three are needed, kept (they are there): marked.
    expect(pottery.cells[1]).toMatchObject({ count: 1, look: true });
  });

  it("shows what did not run as Dropped, with what it had", () => {
    const board = buildBoard(
      readRun(
        assignedView({
          dropped: JSON.stringify([
            { t: `${MONDAY}|b1|d1`, a: "a3", h: 2, m: 3 }
          ])
        })
      ),
      t
    );
    const cell = board.offeringRows[2].cells[0];
    expect(cell).toMatchObject({ dropped: { had: 2, needed: 3 }, look: true });
    expect(board.problems.dropped).toHaveLength(1);
  });

  // ELECT-6.1
  it("lists every offering that didn't run, by name, with what it had", () => {
    const board = buildBoard(
      readRun(
        assignedView({
          dropped: JSON.stringify([
            { t: `${MONDAY}|b1|d1`, a: "a3", h: 2, m: 3 }
          ])
        })
      ),
      t
    );
    const section = problemSections(board, t).find((s) => s.key === "dropped");
    expect(section.head).toBe("1 dropped below minimum");
    expect(section.rows).toEqual([
      expect.objectContaining({
        text: "Pottery",
        aside: expect.stringContaining("2 of 3")
      })
    ]);
  });

  // ELECT-6.2: what the counter says names an offering by its name, never its key, in the camp's
  // words (the engine says nothing itself since 2026-11-30, 21e).
  it("says every problem in the camp's words, an offering by its name", () => {
    const words = buildTerms([
      { term: "Seats", singular: "Spot", plural: "Spots", isCustom: true },
      {
        term: "TimeBlock",
        singular: "Perek",
        plural: "Perakim",
        isCustom: true
      }
    ]);
    const view = assignedView({
      dropped: JSON.stringify([{ t: `${MONDAY}|b1|d1`, a: "a3", h: 2, m: 3 }])
    });
    view.offerings = view.offerings.map((o) => ({
      ...o,
      seats: o.id === "o1" ? null : o.seats
    }));
    // Tuesday offers nothing.
    view.times = [view.times[0], { ...view.times[1], offeringIds: [] }];
    const sections = problemSections(buildBoard(readRun(view), words), words);
    const said = (key) => sections.find((s) => s.key === key);
    expect(said("dropped").rows.map((r) => r.text)).toEqual(["Pottery"]);
    expect(said("noSeats").head).toBe("1 needs its Spots chosen");
    expect(said("noSeats").rows.map((r) => r.aside)).toEqual([
      'Choose how many Spots "Archery" has'
    ]);
    expect(said("nothing").rows.map((r) => r.aside)).toEqual([
      "Nothing is offered in this Perek, so nobody was placed in it."
    ]);
    // What is shown (heads, names, asides) never holds a key.
    const shown = sections.flatMap((x) => [
      x.head,
      ...x.rows.flatMap((r) => [r.text, r.aside])
    ]);
    expect(shown.join("|")).not.toMatch(/\b(a3|o1|o3)\b/);
  });

  it("counts who is placed, and lists every problem in the counter's words", () => {
    const board = buildBoard(readRun(assignedView()), t);
    expect(board.counter).toEqual({ placed: 3, total: 4 });
    expect(needsLook(board)).toBe(true);
    const sections = problemSections(board, t);
    expect(sections.map((s) => s.head)).toEqual([
      "1 couldn't be placed",
      "1 kept below minimum",
      "3 not their first choice",
      "Also"
    ]);
    expect(sections[0].rows[0]).toMatchObject({
      text: "Bea Stonebridge",
      aside: "Tue 12:30",
      target: { view: "camper", camperId: "c4" }
    });
    // Ari's Pottery (2nd), Bea's Drama (in no order), Eli's Drama (not one he chose).
    expect(sections[2].rows.map((r) => [r.text, r.aside])).toEqual([
      ["Second choice", "1"],
      ["One of their choices", "1"],
      ["Not one they chose", "1"]
    ]);
    expect(sections[3].rows.map((r) => r.text)).toEqual([
      "No Bunk on the sheet"
    ]);
  });

  it("lists campers by bunk, then those with no bunk, with how each seat ranked", () => {
    const board = buildBoard(readRun(assignedView()), t);
    expect(board.camperSections.map((s) => [s.name, s.count])).toEqual([
      ["Aspen", 2],
      ["Willow", 1],
      ["No Bunk", 1]
    ]);
    const ari = board.camperSections[0].rows[0];
    expect(ari.camper.name).toBe("Ari Brookfield");
    expect(ari.cells.map((c) => [c.name, c.words, c.locked])).toEqual([
      ["Archery", "", true],
      ["Pottery", "2nd", false]
    ]);
    const bea = board.camperSections[2].rows[0];
    expect(bea.cells[1]).toMatchObject({ unplaced: true });
  });

  // DIV-1.5
  it("two bunks of one name: each section is named with its division", () => {
    const view = assignedView();
    view.groups = view.groups.map((g) => {
      return g.id === "g2"
        ? { ...g, name: "Aspen", divisionId: "d2", divisionName: "Seniors" }
        : g;
    });
    const board = buildBoard(readRun(view), t);
    expect(board.camperSections.map((s) => [s.name, s.count])).toEqual([
      ["Aspen (Juniors)", 2],
      ["Aspen (Seniors)", 1],
      ["No Bunk", 1]
    ]);
  });

  it("says when a hand move put an offering over its seats", () => {
    const view = assignedView();
    view.seats.push(
      seat("x10", "c4", TUESDAY, "o1", { locked: true, byHand: true })
    );
    const board = buildBoard(readRun(view), t);
    expect(board.problems.overSeats).toEqual([
      expect.objectContaining({ count: 3, seats: 2 })
    ]);
    expect(problemSections(board, t).map((s) => s.head)).toContain(
      "1 over seats"
    );
  });
});

// ELECT-4.1, ELECT-4.11: the shared seat examples (staticresources/SeatExamples.json),
// which ElectiveSeatCounts must also pass (ElectiveSeatExamplesTest): the board counts each time.
describe("shared seat counts", () => {
  const { counts } = JSON.parse(
    require("fs").readFileSync(
      require("path").join(
        __dirname,
        "../../../staticresources/SeatExamples.json"
      ),
      "utf8"
    )
  );
  it.each(counts.map((c) => [c.name, c]))("%s", (name, example) => {
    const base = runView();
    const bunks = [...new Set(example.times.flat())];
    const view = runView({
      times: example.times.map((groupIds, i) => ({
        ...base.times[0],
        key: `${MONDAY}|b1|d${i}`,
        divisionId: `d${i}`,
        divisionOrder: i,
        groupIds,
        offeringIds: ["o1"]
      })),
      offerings: [
        {
          ...base.offerings[0],
          seats: example.seats,
          noLimit: example.noLimit
        }
      ],
      groups: bunks.map((id) => {
        const i = example.times.findIndex((g) => g.includes(id));
        return { id, name: id, divisionId: `d${i}`, divisionName: `D${i}` };
      }),
      campers: example.seated.map((groupId, i) => ({
        id: `c${i}`,
        name: `Camper ${i}`,
        groupId,
        choices: "[]"
      })),
      seats: example.seated.map((groupId, i) =>
        seat(`x${i}`, `c${i}`, MONDAY, "o1")
      )
    });
    const row = buildBoard(readRun(view), t).offeringRows[0];
    expect(row.cells.map((c) => c.count)).toEqual(example.count);
    expect(row.cells.map((c) => !!c.over)).toEqual(example.over);
  });
});
