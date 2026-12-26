// The seats screen's working (electives slice E7; repo ADR 0018 choices 28 to 37): the engine's
// input from a run, what Assign seats sends, the two views, the counter and the problems.
import { assignSeats } from "c/electiveEngine";
import { buildTerms } from "c/terms";
import {
  assignRequest,
  buildBoard,
  choicesOf,
  engineInput,
  locksOf,
  closedSeatsOf,
  heldOf,
  movedOf,
  moveTargets,
  needsLook,
  problemSections,
  rankAt,
  rankWords,
  readRun,
  timeLabel,
  timeOfChoice
} from "../seats";
import { MONDAY, TUESDAY, assignedView, runView, seat } from "./data/run";

const t = buildTerms([
  { term: "Group", singular: "Bunk", plural: "Bunks", isCustom: true },
  { term: "Seats", singular: "Seats", plural: "Seats", isCustom: false }
]);

describe("reading a run", () => {
  it("gives each camper their bunk's times, and one with no bunk the first division's", () => {
    const run = readRun(
      runView({
        times: [
          ...runView().times,
          {
            ...runView().times[0],
            key: `${MONDAY}|b1|d2`,
            divisionId: "d2",
            divisionOrder: 2,
            groupIds: ["g3"]
          }
        ]
      })
    );
    const aspen = run.camperById.get("c1");
    const noBunk = run.camperById.get("c4");
    expect(run.timesOf(aspen).map((x) => x.key)).toEqual([
      `${MONDAY}|b1|d1`,
      `${TUESDAY}|b1|d1`
    ]);
    // No bunk: one time per day and block, never two at once.
    expect(run.timesOf(noBunk).map((x) => x.key)).toEqual([
      `${MONDAY}|b1|d1`,
      `${TUESDAY}|b1|d1`
    ]);
    expect(run.timeOf(aspen, MONDAY, "b9")).toBeNull();
  });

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

describe("choices", () => {
  it("matches a choice for a day and period to that time, by the period's name or number", () => {
    const run = readRun(runView());
    const camper = run.camperById.get("c1");
    expect(timeOfChoice(run, camper, { d: "Tuesday", p: "Period 1" })).toEqual({
      timeKey: `${TUESDAY}|b1|d1`
    });
    expect(timeOfChoice(run, camper, { d: "Tue", p: "1" })).toEqual({
      timeKey: `${TUESDAY}|b1|d1`
    });
    expect(timeOfChoice(run, camper, { d: "Monday", p: "12:30" })).toEqual({
      timeKey: `${MONDAY}|b1|d1`
    });
    // For the whole week: no day or period.
    expect(timeOfChoice(run, camper, {})).toEqual({ timeKey: null });
  });

  it("uses a choice for a time this schedule doesn't have for the whole week, and says so", () => {
    const run = readRun(runView());
    const camper = run.camperById.get("c1");
    expect(timeOfChoice(run, camper, { d: "Friday", p: "Period 9" })).toEqual({
      timeKey: null,
      unmatched: "No session at Friday Period 9 on this schedule."
    });
    expect(timeOfChoice(run, camper, { d: "Friday" })).toEqual({
      timeKey: null,
      unmatched: "Day or time block missing: Friday (no time block)."
    });
  });

  it("never makes choices in no order into ranks: each is one of their choices", () => {
    const run = readRun(runView());
    const { choices } = choicesOf(run);
    const bea = choices.filter((c) => c.camperId === "c4");
    expect(bea.map((c) => [c.key, c.rank, c.rankKind])).toEqual([
      ["a2", 1, "unordered-set"],
      ["a3", 1, "unordered-set"]
    ]);
    expect(rankWords(rankAt(choices, "c4", `${MONDAY}|b1|d1`, "a3"))).toBe(
      "One of their choices"
    );
    expect(rankWords(rankAt(choices, "c1", `${MONDAY}|b1|d1`, "a1"))).toBe("");
    expect(rankWords(rankAt(choices, "c1", `${MONDAY}|b1|d1`, "a2"))).toBe(
      "2nd"
    );
    expect(rankWords(rankAt(choices, "c1", `${MONDAY}|b1|d1`, "a3"))).toBe(
      "Not chosen"
    );
  });

  it("prefers a choice for the time itself over one for the week", () => {
    const choices = [
      {
        camperId: "c1",
        key: "a1",
        timeId: null,
        rank: 1,
        rankKind: "ordered-fallback"
      },
      {
        camperId: "c1",
        key: "a1",
        timeId: "T2",
        rank: 3,
        rankKind: "cell-choice"
      }
    ];
    expect(rankAt(choices, "c1", "T2", "a1").rank).toBe(3);
    expect(rankAt(choices, "c1", "T1", "a1").rank).toBe(1);
  });
});

describe("the engine's input, and what Assign seats sends", () => {
  it("offers each time its confirmed offerings, keyed by activity; a set with no linked choices sends none", () => {
    const { input } = engineInput(readRun(runView()), t);
    expect(input.campers.map((c) => c.id)).toEqual(["c1", "c2", "c3", "c4"]);
    expect(input.times.map((x) => x.id)).toEqual([
      `${MONDAY}|b1|d1`,
      `${TUESDAY}|b1|d1`
    ]);
    const monday = input.offerings.filter(
      (o) => o.timeId === `${MONDAY}|b1|d1`
    );
    expect(monday.map((o) => [o.key, o.seats, o.noLimit, o.minimum])).toEqual([
      ["a1", 2, false, null],
      ["a2", null, true, null],
      ["a3", 10, false, 3]
    ]);
    expect(input.linkedChoices).toEqual([]);
    expect(input.linkedChoiceTimes).toEqual([]);
    expect(input.attendance.c4).toEqual([
      `${MONDAY}|b1|d1`,
      `${TUESDAY}|b1|d1`
    ]);
  });

  it("passes the locks that still fit, and keeps the others aside", () => {
    const run = readRun(
      assignedView({
        seats: [
          seat("x2", "c2", MONDAY, "o1", { locked: true }),
          // Ceramics is not confirmed: this lock no longer fits.
          seat("x9", "c3", TUESDAY, "o4", { locked: true }),
          // A time the schedule no longer has.
          seat("x8", "c1", "2027-07-09", "o2", { locked: true })
        ]
      })
    );
    const { locks, stray } = locksOf(run);
    expect(locks).toEqual([
      { camperId: "c2", timeId: `${MONDAY}|b1|d1`, activityId: "a1" }
    ]);
    expect(stray.map((s) => s.id)).toEqual(["x9", "x8"]);
  });

  it("never places a camper over a lock that no longer fits, so Assign is not refused", () => {
    const run = readRun(
      assignedView({
        // Ceramics is not confirmed, but c3 still takes Tuesday: the lock still holds it.
        seats: [seat("x9", "c3", TUESDAY, "o4", { locked: true })]
      })
    );
    const { input, stray } = engineInput(run, t);
    expect(stray.map((s) => s.id)).toEqual(["x9"]);
    expect(input.attendance.c3).toEqual([`${MONDAY}|b1|d1`]);
    const result = assignSeats(input);
    expect(result.ok).toBe(true);
    const request = assignRequest(run, result);
    // Nothing sent at the locked seat's camper, day and block (the server refuses a changed lock).
    expect(
      request.seats.filter((s) => s.camperId === "c3" && s.day === TUESDAY)
    ).toEqual([]);
    expect(
      request.seats.filter((s) => s.camperId === "c3" && s.day === MONDAY)
    ).toHaveLength(1);
  });

  it("sends the engine's seats except the locks, and what did not run", () => {
    const run = readRun(runView());
    const { input } = engineInput(run, t);
    const result = assignSeats(input);
    expect(result.ok).toBe(true);
    const request = assignRequest(run, result);
    expect(request.runId).toBe("r1");
    expect(request.revision).toBe(1);
    // Archery holds 2: three asked for it first each day.
    const archeryMonday = request.seats.filter(
      (s) => s.day === MONDAY && s.offeringId === "o1"
    );
    expect(archeryMonday).toHaveLength(2);
    expect(request.seats).toHaveLength(8);
    request.seats.forEach((s) => expect(s.blockId).toBe("b1"));
    // Pottery needs 3 and nobody is left for it: it did not run.
    expect(request.dropped).toEqual(
      expect.arrayContaining([expect.objectContaining({ a: "a3", m: 3 })])
    );
  });

  it("gives the same seats for the same run, whatever order its records came in", () => {
    const first = readRun(runView());
    const shuffled = readRun(
      runView({
        campers: [...runView().campers].reverse(),
        offerings: [...runView().offerings].reverse()
      })
    );
    const a = assignRequest(first, assignSeats(engineInput(first, t).input));
    const b = assignRequest(
      shuffled,
      assignSeats(engineInput(shuffled, t).input)
    );
    const key = (s) => `${s.camperId}|${s.day}|${s.offeringId}`;
    expect(b.seats.map(key).sort()).toEqual(a.seats.map(key).sort());
  });

  it("breaks a tie by record id alone: campers alike in all else get seats by their ids, whatever their names or order", () => {
    const alike = (id, name) => ({
      id,
      name,
      groupId: "g1",
      choices: JSON.stringify([
        { n: "Archery", a: "a1", r: 1, k: "ranked" },
        { n: "Drama", a: "a2", r: 2, k: "ranked" }
      ])
    });
    const seatsFor = (campers) => {
      const run = readRun(runView({ campers }));
      return assignRequest(run, assignSeats(engineInput(run, t).input))
        .seats.filter((s) => s.offeringId === "o1")
        .map((s) => `${s.camperId}|${s.day}`)
        .sort();
    };
    const named = seatsFor([
      alike("c1", "Ana"),
      alike("c2", "Ben"),
      alike("c3", "Cal")
    ]);
    // The same ids under other names, listed in another order: the same ids get Archery.
    expect(
      seatsFor([alike("c3", "Ana"), alike("c1", "Cal"), alike("c2", "Ben")])
    ).toEqual(named);
    expect(named.length).toBeGreaterThan(0);
  });

  // ELECT-4.1
  it("places an offering with blank or 0 seats as no limit, and says so", () => {
    const run = readRun(
      runView({
        offerings: runView().offerings.map((o) => ({
          ...o,
          seats: o.id === "o3" ? null : o.id === "o1" ? 0 : o.seats
        }))
      })
    );
    const result = assignSeats(engineInput(run, t).input);
    expect(result.ok).toBe(true);
    const board = buildBoard(run, t);
    const section = problemSections(board, t).find((s) => s.key === "noSeats");
    expect(section.head).toBe("2 need their seats chosen");
    expect(section.rows.map((r) => [r.text, r.aside])).toEqual([
      ["Archery", 'Choose how many seats "Archery" has'],
      ["Pottery", 'Choose how many seats "Pottery" has']
    ]);
    expect(needsLook(board)).toBe(true);
  });

  it("places 260 campers at every time they take, within the seats", () => {
    const campers = [];
    for (let i = 1; i <= 260; i++) {
      campers.push({
        id: `c${String(i).padStart(3, "0")}`,
        name: `Synthetic Camper ${i}`,
        groupId: i % 2 ? "g1" : "g2",
        choices: JSON.stringify([
          { n: "Archery", a: "a1", r: 1, k: "ranked" },
          { n: "Pottery", a: "a3", r: 2, k: "ranked" }
        ])
      });
    }
    const run = readRun(runView({ campers }));
    const result = assignSeats(engineInput(run, t).input);
    const request = assignRequest(run, result);
    expect(request.seats).toHaveLength(520);
    ["o1", "o3"].forEach((o) => {
      [MONDAY, TUESDAY].forEach((day) => {
        const n = request.seats.filter(
          (s) => s.day === day && s.offeringId === o
        ).length;
        expect(n).toBeLessThanOrEqual(o === "o1" ? 2 : 10);
      });
    });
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

  it("offers the other offerings of a time to move to", () => {
    const run = readRun(runView());
    expect(moveTargets(run, run.times[0], "o1")).toEqual([
      { value: "o2", label: "Drama" },
      { value: "o3", label: "Pottery" }
    ]);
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

// ELECT-4.13: Archery is closed that week, so it is in no time's offerings and the view names it.
describe("a closed elective", () => {
  const closedView = (more = {}) => {
    const base = runView();
    return assignedView({
      closedOfferingIds: ["o1"],
      times: base.times.map((time) => ({
        ...time,
        offeringIds: ["o2", "o3"]
      })),
      ...more
    });
  };
  const seatsIn = (...list) => list;

  it("is no lock, locked or not, and its seats are the draft's to seat again", () => {
    const run = readRun(
      closedView({
        seats: seatsIn(
          seat("x1", "c1", MONDAY, "o1", { locked: true }),
          seat("x2", "c2", MONDAY, "o1"),
          seat("x3", "c3", MONDAY, "o2")
        )
      })
    );
    expect(closedSeatsOf(run).map((x) => x.id)).toEqual(["x1", "x2"]);
    const { locks, stray } = locksOf(run);
    expect(locks).toEqual([]);
    expect(stray).toEqual([]);
  });

  it("shows its campers as not placed, saving nothing", () => {
    const run = readRun(
      closedView({
        seats: seatsIn(seat("x2", "c2", MONDAY, "o1"))
      })
    );
    const board = buildBoard(run, t);
    expect(board.seatAt.has(`c2|${MONDAY}|b1|d1`)).toBe(false);
    expect(board.problems.unplaced.some((p) => p.camper.id === "c2")).toBe(
      true
    );
  });

  it("holds every other seat as a lock, so only those campers are seated again, and sends them as they are", () => {
    const run = readRun(
      closedView({
        seats: seatsIn(
          seat("x2", "c2", MONDAY, "o1"),
          seat("x3", "c3", MONDAY, "o2"),
          seat("x4", "c1", MONDAY, "o3", { byHand: true })
        )
      })
    );
    expect(heldOf(run).map(({ seat: held }) => held.id)).toEqual(["x3", "x4"]);
    const { input } = engineInput(run, t);
    expect(input.locks.map((l) => l.camperId).sort()).toEqual(["c1", "c3"]);
    const request = assignRequest(run, assignSeats(input));
    const held = request.seats.filter(
      (s) => s.day === MONDAY && ["c1", "c3"].includes(s.camperId)
    );
    expect(held.map((s) => [s.camperId, s.offeringId]).sort()).toEqual([
      ["c1", "o3"],
      ["c3", "o2"]
    ]);
    expect(request.seats.some((s) => s.offeringId === "o1")).toBe(false);
    const moved = movedOf(run, request);
    expect(moved).toHaveLength(1);
    expect(moved[0]).toMatchObject({
      camperId: "c2",
      was: "assigned",
      from: { offeringId: "o1", day: MONDAY, blockId: "b1" }
    });
    expect(moved[0].to).not.toBeNull();
  });

  it("names a camper who could not be seated again, and says whether the seat was locked or by hand", () => {
    const run = readRun(
      closedView({
        times: runView().times.map((time) => ({
          ...time,
          offeringIds: ["o1"]
        })),
        seats: seatsIn(seat("x2", "c2", MONDAY, "o1", { locked: true }))
      })
    );
    const moved = movedOf(run, { seats: [] });
    expect(moved).toEqual([
      expect.objectContaining({ camperId: "c2", to: null, was: "locked" })
    ]);
  });

  it("changes nothing for a run with nothing closed", () => {
    const run = readRun(assignedView());
    expect(closedSeatsOf(run)).toEqual([]);
    expect(heldOf(run)).toEqual([]);
  });
});
