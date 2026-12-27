// What a camper asked for, ticked where they got it (ELECT-6.7). Every name is made up.
import { buildTerms } from "c/terms";
import { askedFor } from "../asked";
import { buildBoard } from "../board";
import { readRun } from "../reading";
import { MONDAY, TUESDAY, runView, seat } from "./data/run";

const t = buildTerms([]);

/** The panel of one camper with these choices and seats, as the lines a person reads. */
function panel(choices, seats, extra = {}) {
  const view = runView({ assigned: true, seats, ...extra });
  view.campers = [
    {
      id: "c1",
      name: "Ivy Snowberry",
      groupId: "g1",
      choices: typeof choices === "string" ? choices : JSON.stringify(choices)
    }
  ];
  const run = readRun(view);
  return askedFor(run, buildBoard(run, t).seatAt, "c1", t);
}
const lines = (asked) =>
  asked.lists.map((list) => [
    list.heading,
    ...list.rows.map((row) =>
      [row.rank, row.name, row.got ? "✓" : "", row.when]
        .filter(Boolean)
        .join(" ")
    )
  ]);

const ranked = (n, a, r, more = {}) => ({ n, a, r, k: "ranked", ...more });
const ASKED = [
  ranked("Pottery", "a3", 3),
  ranked("Archery", "a1", 1),
  ranked("Drama", "a2", 2)
];

describe("askedFor", () => {
  it("lists them in the camper's order, one ticked alone when it is the seat at every time", () => {
    const asked = panel(ASKED, [
      seat("x1", "c1", MONDAY, "o2"),
      seat("x2", "c1", TUESDAY, "o2")
    ]);
    expect(lines(asked)).toEqual([
      ["", "1st Archery", "2nd Drama ✓", "3rd Pottery"]
    ]);
    expect(asked.lists[0].rows[1].spoken).toBe("got it");
  });

  it("says at which time each was got when the seats differ, or one time has none", () => {
    expect(
      lines(
        panel(ASKED, [
          seat("x1", "c1", MONDAY, "o1"),
          seat("x2", "c1", TUESDAY, "o3")
        ])
      )
    ).toEqual([
      ["", "1st Archery ✓ Mon 12:30", "2nd Drama", "3rd Pottery ✓ Tue 12:30"]
    ]);
    expect(lines(panel(ASKED, [seat("x1", "c1", MONDAY, "o1")]))).toEqual([
      ["", "1st Archery ✓ Mon 12:30", "2nd Drama", "3rd Pottery"]
    ]);
  });

  it("ticks nothing for a seat in something they didn't ask for", () => {
    const asked = panel(
      [ranked("Archery", "a1", 1)],
      [seat("x1", "c1", MONDAY, "o2"), seat("x2", "c1", TUESDAY, "o2")]
    );
    expect(lines(asked)).toEqual([["", "1st Archery"]]);
  });

  it("puts choices asked for one time under its name, ticked by that time's seat alone", () => {
    const at = (d) => ({ d, p: "Period 1" });
    const asked = panel(
      [
        ranked("Archery", "a1", 1, at("Monday")),
        ranked("Drama", "a2", 2, at("Monday")),
        ranked("Drama", "a2", 1, at("Tuesday")),
        ranked("Archery", "a1", 2, at("Tuesday"))
      ],
      [seat("x1", "c1", MONDAY, "o2"), seat("x2", "c1", TUESDAY, "o2")]
    );
    expect(lines(asked)).toEqual([
      ["Mon 12:30", "1st Archery", "2nd Drama ✓"],
      ["Tue 12:30", "1st Drama ✓", "2nd Archery"]
    ]);
  });

  it("gives choices in no order no number, as they were written", () => {
    const loose = (n, a) => ({ n, a, k: "unordered" });
    expect(
      lines(panel([loose("Pottery", "a3"), loose("Drama", "a2")], []))
    ).toEqual([["", "Pottery", "Drama"]]);
  });

  it("lists a choice for the week and one for a time by itself apart, each ticked once", () => {
    const asked = panel(
      [
        ranked("Archery", "a1", 1),
        ranked("Drama", "a2", 2),
        ranked("Drama", "a2", 1, { d: "Tuesday", p: "Period 1" })
      ],
      [seat("x1", "c1", MONDAY, "o1"), seat("x2", "c1", TUESDAY, "o2")]
    );
    expect(lines(asked)).toEqual([
      ["", "1st Archery ✓ Mon 12:30", "2nd Drama"],
      ["Tue 12:30", "1st Drama ✓"]
    ]);
  });

  it("keeps a time this schedule doesn't have in the sheet's words, never as the whole week's", () => {
    const asked = panel(
      [
        ranked("Archery", "a1", 1),
        ranked("Drama", "a2", 1, { d: "Friday", p: "Period 9" })
      ],
      []
    );
    expect(lines(asked)).toEqual([
      ["", "1st Archery"],
      ["Friday Period 9", "1st Drama"]
    ]);
  });

  it("calls a linked choice by its own name, ticked by the seats at its times", () => {
    const linkedChoices = [
      {
        id: "l1",
        name: "Drama Both Days",
        offeringId: "o2",
        appliesTo: "All",
        divisionIds: [],
        periods: [
          { weekday: "Monday", blockId: "b1" },
          { weekday: "Tuesday", blockId: "b1" }
        ]
      }
    ];
    const chosen = [ranked("Drama", "a2", 1, { l: "l1" })];
    const both = [
      seat("x1", "c1", MONDAY, "o2"),
      seat("x2", "c1", TUESDAY, "o2")
    ];
    expect(lines(panel(chosen, both, { linkedChoices }))).toEqual([
      ["", "1st Drama Both Days ✓"]
    ]);
    // Only part of it: the time says which, so the tick isn't read as all of it.
    expect(lines(panel(chosen, both.slice(0, 1), { linkedChoices }))).toEqual([
      ["", "1st Drama Both Days ✓ Mon 12:30"]
    ]);
  });

  it("names something the set no longer offers as the sheet did", () => {
    expect(lines(panel([ranked("Kayaking", "a9", 1)], []))).toEqual([
      ["", "1st Kayaking"]
    ]);
  });

  it("tells no choices from choices that can't be read (ELECT-2.10)", () => {
    expect(panel("", [])).toMatchObject({
      none: true,
      unreadable: false,
      lists: []
    });
    expect(panel("not a list", [])).toMatchObject({
      none: false,
      unreadable: true,
      lists: []
    });
  });
});
