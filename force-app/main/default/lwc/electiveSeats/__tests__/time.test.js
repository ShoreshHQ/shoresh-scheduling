// One elective at one time, as the pop-out is given it (ELECT-6.8). Every name is made up.
import { buildTerms } from "c/terms";
import { askedAt, electiveAt } from "../time";
import { buildBoard } from "../board";
import { readRun, toldApart } from "../reading";
import { MONDAY, TUESDAY, assignedView, seat } from "./data/run";

const t = buildTerms([]);
const ARCHERY = `${MONDAY}|b1|d1|o1`;
const read = (view) => {
  const run = readRun(view);
  return { run, board: buildBoard(run, t) };
};
const namesOf = (people) => people.map(({ name }) => name);

describe("electiveAt", () => {
  it("has everyone with that time, by name, and where each is", () => {
    const view = assignedView();
    const { run, board } = read(view);
    const { people, own, offeringId, timeKey } = electiveAt(
      run,
      board,
      ARCHERY,
      t
    );
    expect(offeringId).toBe("o1");
    expect(namesOf(people)).toEqual(namesOf(people).sort());
    expect(people).toHaveLength(view.campers.length);
    const here = people.filter(({ at }) => at === "o1");
    expect(own.words.split(" ")[0]).toBe(String(here.length));
    for (const { camperId, at, isPlaced } of people) {
      const placed = board.seatAt.get(`${camperId}|${timeKey}`);
      expect([isPlaced, at]).toEqual([
        !!placed,
        placed ? placed.offering.id : null
      ]);
    }
  });

  it("has the others offered then along the bottom, never itself, and nothing for a cell that is gone", () => {
    const { run, board } = read(assignedView());
    const ids = electiveAt(run, board, ARCHERY, t).tiles.map(({ id }) => id);
    const offered = board.offeringRows
      .flatMap(({ cells }) => cells)
      .filter((one) => one.offered && one.key.startsWith(`${MONDAY}|`))
      .map(({ offering }) => offering.id);
    expect(ids).toEqual(offered.filter((id) => id !== "o1"));
    expect(ids.length).toBeGreaterThan(1);
    expect(electiveAt(run, board, "gone", t)).toBeNull();
  });

  it("says a tile over its seats is over them, in the seat cell's words", () => {
    const { run, board } = read(assignedView());
    const at = electiveAt(run, board, ARCHERY, t);
    expect(at.own.overWords).toBe(
      at.own.over ? `over its ${t.pIn("Seats")}` : ""
    );
    for (const tile of at.tiles) expect(tile.overWords !== "").toBe(tile.over);
  });

  it("CORE-6.1: says the choices couldn't be read when nobody knows who chose it", () => {
    const { run, board } = read(assignedView());
    expect(electiveAt(run, board, ARCHERY, t).unread).toBe("");
    const chosen = { ...board.chosen, known: false, rankAt: () => null };
    expect(electiveAt(run, { ...board, chosen }, ARCHERY, t).unread).toBe(
      "Choices couldn't be read"
    );
  });
});

it("a lock that no longer applies is a lock still, at its own time only, with no seat there", () => {
  const seats = assignedView().seats.filter(({ day }) => day === MONDAY);
  const stray = seat("x9", "c3", TUESDAY, "o4", { locked: true });
  const { run, board } = read(assignedView({ seats: [...seats, stray] }));
  const lockedAt = (day) =>
    electiveAt(run, board, `${day}|b1|d1|o1`, t)
      .people.filter(({ locked }) => locked)
      .map(({ camperId, isPlaced }) => [camperId, isPlaced]);
  expect(lockedAt(TUESDAY)).toEqual([["c3", false]]);
  expect(lockedAt(MONDAY)).toEqual([["c2", true]]);
});

describe("toldApart", () => {
  const sharing = (campers) => {
    const { run } = read(assignedView({ campers }));
    return Object.fromEntries(toldApart(run, t));
  };
  it("gives the bunk only to campers who share a name, whatever its capitals", () => {
    expect(
      sharing([
        { id: "c1", name: "Ivy Snowberry", groupId: "g1" },
        { id: "c2", name: "ivy snowberry ", groupId: "g2" },
        { id: "c3", name: "Ivy Snow", groupId: "g1" },
        { id: "c4", name: "Ivy Snowberry", groupId: null }
      ])
    ).toEqual({ c1: "Aspen", c2: expect.any(String), c4: "No group" });
  });
});

describe("askedAt", () => {
  const now = (seats, choices, cell = ARCHERY) => {
    const { run, board } = read(
      assignedView({
        seats,
        campers: [
          {
            id: "c1",
            name: "Ivy Snowberry",
            groupId: "g1",
            comment: "With Bea",
            choices: JSON.stringify(choices)
          }
        ]
      })
    );
    const asked = askedAt(run, board, "c1", electiveAt(run, board, cell, t), t);
    expect([asked.bunk, asked.comment]).toEqual(["Aspen", "With Bea"]);
    return asked.now;
  };
  const drama = [{ n: "Drama", a: "a2", r: 1, k: "ranked" }];

  const DRAMA = `${MONDAY}|b1|d1|o2`;
  const both = (offering) => [
    seat("x1", "c1", MONDAY, offering),
    seat("x2", "c1", TUESDAY, offering)
  ];

  it("says where they are when placed elsewhere, unless a tick does", () => {
    expect(now(both("o2"), drama)).toBe("");
    expect(now(both("o1"), drama, DRAMA)).toBe("Now in Archery");
    expect(now(both("o1"), [], DRAMA)).toBe("Now in Archery");
  });

  it("says it when the tick is for another time, not when it is for this one", () => {
    const mixed = (monday, tuesday) => [
      seat("x1", "c1", MONDAY, monday),
      seat("x2", "c1", TUESDAY, tuesday)
    ];
    expect(now(mixed("o1", "o2"), drama, DRAMA)).toBe("Now in Archery");
    expect(now(mixed("o2", "o1"), drama)).toBe("");
  });

  it("says it when the tick is under another time's own choices", () => {
    const tuesday = [{ ...drama[0], d: "Tuesday" }];
    const elsewhere = `${MONDAY}|b1|d1|o1`;
    expect(now(both("o2"), tuesday, elsewhere)).toBe("Now in Drama");
  });

  it("leaves it to their list when they are placed here or not at all", () => {
    expect(now(both("o1"), drama)).toBe("");
    expect(now([], drama)).toBe("");
  });
});
