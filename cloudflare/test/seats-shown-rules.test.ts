/**
 * What Elective Seats shows under its bar (`screens/seats/shown.ts`), from the rules in docs/protocol
 * themselves. That it is what today's screen draws is `seat-boards.test.ts`'s.
 */
import assert from "node:assert/strict";
import { it } from "node:test";
import type { Board, Cell } from "../../screens/seats/board.ts";
import type { SeatsState } from "../../screens/seats/open-run.ts";
import { boardShown, whyNone } from "../../screens/seats/shown.ts";
import type { SeatTerm, SeatWords } from "../../screens/seats/words.ts";

const term =
  (more: string) =>
  (of: SeatTerm): string =>
    ({ Camper: "kid", Seats: "spot" })[of as string] === undefined
      ? of
      : `${of === "Camper" ? "kid" : "spot"}${more}`;
const words: SeatWords = {
  s: term(""),
  p: term("s"),
  sIn: term(""),
  pIn: term("s"),
  aIn: term(""),
  sFirst: term(""),
  pFirst: term("s")
};
const time = {
  key: "t1",
  day: "2027-07-06",
  blockId: "b1",
  blockName: "Period 1",
  startTime: null,
  blockOrder: 1,
  divisionId: null,
  divisionOrder: 1,
  groupIds: [],
  offeringIds: ["o1"]
};
const column = {
  key: "t1",
  time,
  label: "Tue 12:30",
  words: "Tuesday 12:30",
  groups: "",
  heading: null
};
const offering = {
  id: "o1",
  activityId: "a1",
  name: "Art",
  seats: 2,
  noLimit: false,
  limit: 2,
  minimum: 2,
  proposed: false
};
const cell: Cell = {
  key: "t1|o1",
  column,
  offering,
  offered: true,
  roster: [],
  count: 1,
  seats: 3,
  dropped: null,
  over: false,
  below: false
};
const ada = {
  id: "c1",
  name: "Ada",
  groupId: null,
  choices: null,
  group: null
};
const seat = {
  id: "s1",
  camperId: "c1",
  day: time.day,
  blockId: "b1",
  offeringId: "o1",
  locked: true
};
const board = (more: Partial<Board> = {}, one: Partial<Cell> = {}): Board => ({
  columns: [column],
  columnByKey: new Map(),
  camperTimes: [{ key: "slot", label: "Tue 12:30" }],
  offeringRows: [{ offering, subs: ["2 spots"], cells: [{ ...cell, ...one }] }],
  camperSections: [],
  counter: { placed: 0, total: 0 },
  seatAt: new Map(),
  problems: {
    unplaced: [],
    dropped: [],
    belowMinimum: [],
    overSeats: [],
    stray: [{ camper: ada, seat }],
    noSeats: [],
    noOfferings: [],
    linked: [],
    split: [],
    uncovered: [],
    unreadable: [],
    unmatched: []
  },
  sections: [],
  needsLook: true,
  ...more
});
const shows = (one: Partial<Cell>) => {
  const { rows } = boardShown(
    board({}, one),
    { by: "offering", isDraft: true },
    words
  );
  assert.ok(rows.by === "offering");
  const [drawn] = rows.electives[0]?.cells ?? [];
  assert.ok(drawn);
  return drawn;
};

it("a cell says how many are there, of how many, and reads its elective and time out", () => {
  assert.deepEqual(shows({}), {
    key: "t1|o1",
    spoken: "Art, Tuesday 12:30: 1 of 3",
    seats: {
      count: "1",
      of: "of 3",
      dots: [true, false, false],
      isDropped: false
    },
    look: null
  });
  assert.equal(shows({ seats: null }).spoken, "Art, Tuesday 12:30: 1");
  assert.equal(shows({ seats: null }).seats?.of, "");
});

it("a dot for each of up to 40 seats, and none beyond, where the number says it", () => {
  const dots = (one: Partial<Cell>) => shows(one).seats?.dots.length;
  assert.deepEqual(
    [
      { seats: 40 },
      { seats: 41 },
      { seats: null, count: 40 },
      { seats: 2, count: 41 },
      { seats: 2, count: 3 }
    ].map(dots),
    [40, 0, 40, 0, 3]
  );
});

it("CORE-6.1: over its seats, below its minimum and dropped each need a look, and are read out", () => {
  const over = shows({ count: 4, over: true });
  assert.equal(over.look, "Over its spots");
  assert.equal(over.spoken, "Art, Tuesday 12:30: 4 of 3, over its spots");
  assert.equal(shows({ below: true }).look, "Below its minimum");
  const dropped = shows({ count: 0, dropped: { had: 1, needed: 2 } });
  assert.notEqual(dropped.look, null);
  assert.equal(dropped.seats?.count, "Dropped");
  assert.equal(dropped.spoken, "Art, Tuesday 12:30: dropped, had 1 of 2");
  assert.deepEqual(shows({ offered: false }), {
    key: "t1|o1",
    spoken: "Art, Tuesday 12:30: not offered",
    seats: null,
    look: null
  });
});

it("ELECT-6.4: a draft's locks that no longer fit are shown, in both views; a final run's can't be let go", () => {
  for (const by of ["offering", "camper"] as const) {
    assert.deepEqual(boardShown(board(), { by, isDraft: true }, words).stray, [
      {
        seatId: "s1",
        words: "Ada's lock no longer applies.",
        unlock: "Unlock Ada"
      }
    ]);
    assert.deepEqual(
      boardShown(board(), { by, isDraft: false }, words).stray,
      []
    );
  }
});

it("by camper, each bunk with how many are in it, and who has no seat", () => {
  const place = {
    key: "slot",
    attends: true,
    unplaced: false,
    name: "Art",
    words: "2nd",
    locked: true
  };
  const row = (id: string, one: Partial<typeof place>) => ({
    key: id,
    camper: { ...ada, id },
    cells: [{ ...place, ...one }]
  });
  const { rows } = boardShown(
    board({
      camperSections: [
        {
          key: "g1",
          name: "Bunk 1",
          noBunk: false,
          count: 2,
          rows: [
            row("c1", {}),
            row("c2", { unplaced: true, name: "", words: "", locked: false })
          ]
        },
        {
          key: "none",
          name: "No bunk",
          noBunk: true,
          count: 1,
          rows: [row("c3", { attends: false, name: "", words: "" })]
        }
      ]
    }),
    { by: "camper", isDraft: true },
    words
  );
  assert.ok(rows.by === "camper");
  assert.deepEqual(
    rows.groups.map(({ spoken }) => spoken),
    ["Bunk 1, 2 kids", "No bunk, 1 kid, needs a look"]
  );
  assert.deepEqual(
    rows.groups.flatMap(({ campers }) => campers.flatMap(({ cells }) => cells)),
    [
      {
        key: "slot",
        noSeat: null,
        elective: "Art",
        rank: " · 2nd",
        isLocked: true
      },
      {
        key: "slot",
        noSeat: { spoken: "Ada: no spot", title: "No spot yet" },
        elective: "",
        rank: "",
        isLocked: false
      },
      { key: "slot", noSeat: null, elective: "", rank: "", isLocked: true }
    ]
  );
});

it("says why there is no board: no set, no choices imported, or the set isn't on that schedule", () => {
  const open: Extract<SeatsState<never, object>, { is: "open" }> = {
    is: "open",
    sets: [{ id: "e1", name: "Chugim" }],
    weeks: [{ id: "w1", name: "Week 1" }],
    schedules: [{ id: "s1", name: "Draft", weekId: "w1" }],
    at: { setId: "e1", weekId: "w1", scheduleId: "s1" },
    noSets: null,
    versions: [],
    run: { is: "open", id: "r1", view: {} },
    problem: null
  };
  assert.equal(whyNone({ is: "reading" }, true), null);
  assert.equal(whyNone(open, false), null);
  assert.equal(
    whyNone({ ...open, noSets: "Make one" }, true)?.words,
    "Make one"
  );
  assert.deepEqual(
    whyNone({ ...open, run: { is: "none", words: "None yet." } }, true),
    { is: "words", why: "no-run", words: "None yet." }
  );
  assert.equal(
    whyNone(open, true)?.words,
    "Chugim isn't on Week 1's Draft yet."
  );
  assert.equal(
    whyNone({ ...open, schedules: [] }, true)?.words,
    "Chugim isn't on Week 1's schedule yet."
  );
});
