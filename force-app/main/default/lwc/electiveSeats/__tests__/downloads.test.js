// The elective downloads (electives slice E10; repo ADR 0018 choices 51 to 54): rosters one page
// per offering, each camper's week, the full report, and the campers file that Bring in choices
// reads back as it was. Every name is made up.
import { readChoices } from "c/choicesReader";
import { buildTerms } from "c/terms";
import {
  camperScheduleRows,
  camperScheduleSheets,
  campersRows,
  campersSheets,
  downloadTitle,
  fullReportSheets,
  readDownload,
  rosterPages,
  rosterSheets,
  summaryRows
} from "../downloads";
import { finalDownload, finalView } from "./data/download";

const t = buildTerms([
  { term: "Group", singular: "Bunk", plural: "Bunks", isCustom: true },
  { term: "Seats", singular: "Seats", plural: "Seats", isCustom: false },
  { term: "Camper", singular: "Camper", plural: "Campers", isCustom: false },
  {
    term: "ElectiveSet",
    singular: "Elective set",
    plural: "Elective sets",
    isCustom: false
  }
]);

const reading = (download = finalDownload()) => readDownload(download, t);

/** Every text cell of every sheet, flattened. */
const cellsOf = (sheets) =>
  sheets.flatMap((s) => s.rows.flat()).filter((c) => typeof c === "string");

describe("rosters: one page per offering, its whole week", () => {
  it("lists each time it is offered with who is there, by bunk, the bunk beside each", () => {
    const d = reading();
    const pages = rosterPages(d);
    expect(pages.map((p) => p.title)).toEqual(["Archery", "Drama", "Pottery"]);
    const archery = pages[0];
    expect(archery.columns.map((c) => [c.label, c.count])).toEqual([
      ["Mon 12:30", "2 of 2"],
      ["Tue 12:30", "2 of 2"]
    ]);
    expect(archery.columns[1].people).toEqual([
      { key: "x5", name: "Maya Fernwood", bunk: "Aspen" },
      { key: "x7", name: "Eli Marblecrest", bunk: "Willow" }
    ]);
    // No limit: the count alone. A camper with no bunk says so.
    const drama = pages[1];
    expect(drama.columns[0].count).toBe("2");
    expect(drama.columns[0].people.map((p) => p.bunk)).toEqual([
      "Willow",
      "No Bunk"
    ]);
    expect(d.header).toBe("Chugim · Week 1 · Final Oct 14");
  });

  it("a final run's roster keeps the names it was finalized with", () => {
    const view = finalView();
    view.seats = view.seats.map((s) => {
      return s.offeringId === "o1"
        ? { ...s, activityName: "Archery range" }
        : s;
    });
    const pages = rosterPages(reading(finalDownload({ view })));
    expect(pages[0].title).toBe("Archery range");
  });

  it("as a file: a sheet per offering, laid out as its page, every cell guarded", () => {
    const view = finalView();
    view.campers = view.campers.map((c) => {
      return c.id === "c1" ? { ...c, name: "=HYPERLINK(1)" } : c;
    });
    const sheets = rosterSheets(reading(finalDownload({ view })));
    expect(sheets.map((s) => s.name)).toEqual(["Archery", "Drama", "Pottery"]);
    expect(sheets[0].rows.slice(0, 4)).toEqual([
      ["Archery"],
      ["Chugim · Week 1 · Final Oct 14"],
      [],
      ["Mon 12:30", "2 of 2", "Tue 12:30", "2 of 2"]
    ]);
    // "=HYPERLINK(1)" sorts first in Aspen, on both days; written so it is never a formula.
    expect(sheets[0].rows[4]).toEqual([
      "'=HYPERLINK(1)",
      "Aspen",
      "'=HYPERLINK(1)",
      "Aspen"
    ]);
  });
});

describe("camper schedules: each camper's week", () => {
  it("is their bunk's week with their seat where the set sits, and a long activity once", () => {
    const rows = camperScheduleRows(reading());
    expect(rows[0]).toEqual([
      "Camper",
      "Bunk",
      "Day",
      "Time block",
      "Starts",
      "Activity",
      "Elective set",
      "Length"
    ]);
    const maya = rows.filter((r) => r[0] === "Maya Fernwood");
    expect(maya).toEqual([
      ["Maya Fernwood", "Aspen", "Monday", "Morning", "9:00", "Flag", "", 1],
      [
        "Maya Fernwood",
        "Aspen",
        "Monday",
        "Period 1",
        "12:30",
        "Archery",
        "Chugim",
        1
      ],
      ["Maya Fernwood", "Aspen", "Monday", "Period 2", "2:00", "Swim", "", 2],
      ["Maya Fernwood", "Aspen", "Tuesday", "Morning", "9:00", "Flag", "", 1],
      [
        "Maya Fernwood",
        "Aspen",
        "Tuesday",
        "Period 1",
        "12:30",
        "Archery",
        "Chugim",
        1
      ],
      ["Maya Fernwood", "Aspen", "Tuesday", "Period 2", "2:00", "Swim", "", 2]
    ]);
    // Bunk order, then name; the camper with no bunk last, with only their electives.
    expect([...new Set(rows.slice(1).map((r) => r[0]))]).toEqual([
      "Ari Brookfield",
      "Maya Fernwood",
      "Eli Marblecrest",
      "Bea Stonebridge"
    ]);
    expect(rows.filter((r) => r[0] === "Bea Stonebridge")).toEqual([
      [
        "Bea Stonebridge",
        "No Bunk",
        "Monday",
        "Period 1",
        "12:30",
        "Drama",
        "Chugim",
        1
      ],
      [
        "Bea Stonebridge",
        "No Bunk",
        "Tuesday",
        "Period 1",
        "12:30",
        "Couldn't be placed",
        "Chugim",
        1
      ]
    ]);
  });
});

describe("the full report", () => {
  it("says what an elective had and what it needed, dropped or kept below its minimum", () => {
    const view = finalView();
    const [time] = view.times;
    view.offerings = view.offerings.map((o) => ({
      ...o,
      minimum: o.id === "o1" ? 5 : 3
    }));
    view.seats = view.seats.filter(({ offeringId }) => offeringId === "o1");
    view.dropped = JSON.stringify(
      view.offerings
        .filter(({ id }) => id === "o2")
        .map(({ activityId }) => ({ t: time.key, a: activityId, h: 2, m: 3 }))
    );
    const rows = fullReportSheets(reading(finalDownload({ view })))[2].rows;
    const about = (problem) => rows.filter(([one]) => one === problem);
    expect(about("Dropped below minimum")).toEqual([
      ["Dropped below minimum", "", "Monday 12:30", "Drama: had 2 of 3"]
    ]);
    expect(about("Kept below minimum")).toEqual([
      ["Kept below minimum", "", "Monday 12:30", "Archery: 2 of 5"],
      ["Kept below minimum", "", "Tuesday 12:30", "Archery: 2 of 5"]
    ]);
  });

  it("has the desktop's four sheets, the problems sheet named Problems", () => {
    const sheets = fullReportSheets(reading());
    expect(sheets.map((s) => s.name)).toEqual([
      "Camper schedules",
      "Rosters",
      "Problems",
      "Summary"
    ]);
    const roster = sheets[1].rows;
    expect(roster[0]).toEqual([
      "Day",
      "Time block",
      "Activity",
      "Camper",
      "Bunk",
      "Count",
      "Seats"
    ]);
    // The count once, on the first row of each time.
    expect(roster.slice(1, 3)).toEqual([
      ["Monday", "Period 1", "Archery", "Ari Brookfield", "Aspen", 2, 2],
      ["Monday", "Period 1", "Archery", "Maya Fernwood", "Aspen", "", ""]
    ]);
    // ELECT-4.1: 0 seats is no limit, left blank as blank seats are, never "0".
    const view = finalView();
    view.offerings = view.offerings.map((o) => ({
      ...o,
      seats: o.id === "o1" ? 0 : o.seats
    }));
    expect(
      fullReportSheets(reading(finalDownload({ view })))[1].rows[1]
    ).toEqual([
      "Monday",
      "Period 1",
      "Archery",
      "Ari Brookfield",
      "Aspen",
      2,
      ""
    ]);
    // ...and listed with the problems, as the screen lists it (ELECT-4.1).
    expect(
      fullReportSheets(reading(finalDownload({ view })))[2].rows
    ).toContainEqual([
      "Needs its seats chosen",
      "",
      "",
      'Choose how many seats "Archery" has'
    ]);
    expect(sheets[2].rows.map((r) => r[0])).not.toContain(
      "Needs its seats chosen"
    );
    const problems = sheets[2].rows.map((r) => r[0]);
    expect(problems).toEqual(
      expect.arrayContaining([
        "Couldn't be placed",
        "Not one they chose",
        "No Bunk on the sheet"
      ])
    );
  });

  it("counts seats by how they were chosen, never an unordered choice as a rank", () => {
    const summary = new Map(summaryRows(reading()));
    expect(summary.get("Seats")).toBe("Chugim · Week 1");
    // Plain labels (word walk 2026-11-12), never "Status" or "Source file".
    expect(summary.get("Final")).toBe("Oct 14 · Greg");
    expect(summary.get("Choices from")).toBe("chugim.xlsx");
    expect(summary.has("Status")).toBe(false);
    expect(summary.get("Placed")).toBe("3 of 4");
    expect(summary.get("First choice")).toBe(4);
    expect(summary.get("Second choice")).toBe(1);
    expect(summary.get("One of their choices")).toBe(1);
    expect(summary.get("Not one they chose")).toBe(1);
    expect(summary.get("Couldn't be placed")).toBe(1);
    // Maya is in Archery twice.
    expect(summary.get("In one elective more than once")).toBe(1);
  });

  it("CORE-6.1: says the choices couldn't be read in place of how the seats were chosen", () => {
    const d = reading();
    const chosen = { ...d.board.chosen, known: false };
    const seatAt = new Map(
      [...d.board.seatAt].map(([key, one]) => [key, { ...one, ranked: null }])
    );
    const problems = { ...d.board.problems, unreadable: d.run.campers };
    const board = { ...d.board, chosen, seatAt, problems };
    const how = (rows) =>
      rows.filter(([label]) => /choice|chose|read/i.test(label));
    expect(how(summaryRows({ ...d, board }))).toEqual([
      ["Choices from", "chugim.xlsx"],
      ["Choices couldn't be read", d.run.campers.length]
    ]);
    expect(how(summaryRows(d)).map(([label]) => label)).not.toContain(
      "Choices couldn't be read"
    );
    // Nobody had any to read: never a count of 0 (CORE-6.13).
    const none = { ...board, problems: { ...problems, unreadable: [] } };
    expect(how(summaryRows({ ...d, board: none }))).toEqual([
      ["Choices from", "chugim.xlsx"]
    ]);
  });

  it("says a sixth choice or later as the counter does", () => {
    const d = reading();
    const [one] = d.board.seatAt.values();
    const seatAt = new Map(
      [22, 6, 21, 11].map((rank) => [
        String(rank),
        { ...one, ranked: { ...one.ranked, rank, kind: null } }
      ])
    );
    const labels = summaryRows({ ...d, board: { ...d.board, seatAt } }).map(
      ([label]) => label
    );
    expect(labels.filter((label) => /^\d/.test(label))).toEqual([
      "6th choice",
      "11th choice",
      "21st choice",
      "22nd choice"
    ]);
  });

  it("CORE-6.13: leaves out a count of something to look at when it is 0", () => {
    const d = reading();
    const calm = {
      ...d,
      board: {
        ...d.board,
        seatAt: [],
        problems: { ...d.board.problems, unplaced: [] }
      }
    };
    const labels = summaryRows(calm).map((row) => row[0]);
    expect(labels).not.toContain("Couldn't be placed");
    expect(labels).not.toContain("In one elective more than once");
    expect(labels).toContain("Placed");
    // No empty line for a file that was never named.
    const noFile = reading(
      finalDownload({ view: finalView({ sourceFile: "" }) })
    );
    expect(summaryRows(noFile).map((row) => row[0])).not.toContain(
      "Choices from"
    );
  });

  // ELECT-2.10
  it("says a camper's choices couldn't be read, never that they made none", () => {
    const view = finalView();
    view.campers[0] = { ...view.campers[0], choices: "Archery, Drama" };
    view.campers[1] = { ...view.campers[1], choices: "" };
    const problems = fullReportSheets(reading(finalDownload({ view })))[2].rows;
    expect(problems).toContainEqual([
      "Choices couldn't be read",
      view.campers[0].name,
      "",
      ""
    ]);
    expect(problems).not.toContainEqual([
      "No choices",
      view.campers[0].name,
      "",
      ""
    ]);
    // Blank is none, as before.
    expect(problems).toContainEqual([
      "No choices",
      view.campers[1].name,
      "",
      ""
    ]);
  });

  it("final seats whose schedule changed say Changed since (Greg's pick, 2026-11-12)", () => {
    const d = reading(
      finalDownload({ view: finalView({ scheduleChanged: true }) })
    );
    expect(new Map(summaryRows(d)).get("Final")).toBe("Changed since");
    expect(fullReportSheets(d)[2].rows.map((r) => r[0])).toContain(
      "Changed since"
    );
  });
});

describe("campers: to edit and import again", () => {
  it("is laid out as Bring in choices reads it: a row per choice, no rank for no order", () => {
    const rows = campersRows(reading());
    expect(rows[0]).toEqual([
      "Camper number",
      "Camper name",
      "Division",
      "Bunk",
      "Day",
      "Time block",
      "Rank",
      "Activity"
    ]);
    expect(rows.slice(1)).toEqual([
      ["", "Ari Brookfield", "Juniors", "Aspen", "", "", 1, "Archery"],
      ["", "Ari Brookfield", "Juniors", "Aspen", "", "", 2, "Pottery"],
      ["", "Bea Stonebridge", "", "", "", "", "", "Drama"],
      ["", "Bea Stonebridge", "", "", "", "", "", "Pottery"],
      [
        "SYN-1003",
        "Eli Marblecrest",
        "Juniors",
        "Willow",
        "",
        "",
        1,
        "Archery"
      ],
      [
        "SYN-1003",
        "Eli Marblecrest",
        "Juniors",
        "Willow",
        "Tuesday",
        "Period 1",
        1,
        "Drama"
      ],
      ["SYN-1001", "Maya Fernwood", "Juniors", "Aspen", "", "", 1, "Archery"],
      ["SYN-1001", "Maya Fernwood", "Juniors", "Aspen", "", "", 2, "Drama"]
    ]);
  });

  it("reads back through Bring in choices as the same campers and choices", () => {
    const d = reading();
    const sheet = campersSheets(d)[0];
    const read = readChoices(
      { sheets: [{ name: sheet.name, rows: sheet.rows }] },
      { activities: ["Archery", "Drama", "Pottery"] }
    );
    expect(read.cantTellApart).toEqual([]);
    expect(read.newNames).toEqual([]);
    const back = new Map(read.campers.map((c) => [c.name, c]));
    expect([...back.keys()].sort()).toEqual([
      "Ari Brookfield",
      "Bea Stonebridge",
      "Eli Marblecrest",
      "Maya Fernwood"
    ]);
    expect(back.get("Maya Fernwood").number).toBe("SYN-1001");
    expect(back.get("Maya Fernwood").bunk).toBe("Aspen");
    expect(back.get("Maya Fernwood").division).toBe("Juniors");
    const choices = (name) =>
      back
        .get(name)
        .choices.map((c) => [c.name, c.rank, c.kind, c.day, c.period]);
    expect(choices("Maya Fernwood")).toEqual([
      ["Archery", 1, "ranked", null, null],
      ["Drama", 2, "ranked", null, null]
    ]);
    // In no order stays in no order.
    expect(choices("Bea Stonebridge")).toEqual([
      ["Drama", null, "unordered", null, null],
      ["Pottery", null, "unordered", null, null]
    ]);
    // The camper's one choice for Tuesday's Period 1 comes back for that period, first.
    expect(choices("Eli Marblecrest")).toEqual([
      ["Archery", 1, "ranked", null, null],
      ["Drama", 1, "ranked", "Tuesday", "Period 1"]
    ]);
  });

  it("names a choice of an activity the set doesn't offer by the season's name for it", () => {
    const view = finalView();
    view.campers = [
      {
        ...view.campers[0],
        choices: JSON.stringify([{ n: "Rope", a: "a9", r: 1, k: "ranked" }])
      }
    ];
    const rows = campersRows(
      reading(finalDownload({ view })),
      new Map([["a9", "Ropes course"]])
    );
    expect(rows[1][7]).toBe("Ropes course");
  });

  it("names a linked choice by its name on the sheet", () => {
    const view = finalView({
      linkedChoices: [{ id: "l1", name: "Pottery double" }]
    });
    view.campers = [
      {
        ...view.campers[0],
        choices: JSON.stringify([
          { n: "Pottery double", a: "a3", l: "l1", r: 1, k: "ranked" }
        ])
      }
    ];
    expect(campersRows(reading(finalDownload({ view })))[1][7]).toBe(
      "Pottery double"
    );
  });

  it("uses the camp's own words for the bunk and division only when Bring in choices reads them", () => {
    const words = buildTerms([
      { term: "Group", singular: "Cabin", plural: "Cabins", isCustom: true },
      { term: "Division", singular: "Tzrif", plural: "Tzrifim", isCustom: true }
    ]);
    const rows = campersRows(readDownload(finalDownload(), words));
    expect(rows[0].slice(2, 4)).toEqual(["Division", "Cabin"]);
  });
});

describe("what never goes into a download", () => {
  it("a parent's comment, in any file", () => {
    const d = reading();
    const all = cellsOf([
      ...rosterSheets(d),
      ...fullReportSheets(d),
      ...campersSheets(d)
    ]);
    expect(all.some((c) => c.includes("cousin"))).toBe(false);
  });

  it("a child's name, in a file name", () => {
    const d = reading();
    expect(downloadTitle(d, "rosters")).toBe("Chugim Week 1 rosters");
  });
});

/** The final run with Willow renamed Aspen in another division: two bunks called Aspen. */
function twinAspens(seniors = "Seniors") {
  const view = finalView();
  view.groups = view.groups.map((g) => {
    return g.id === "g2"
      ? { ...g, name: "Aspen", divisionId: "d2", divisionName: seniors }
      : g;
  });
  view.seats = view.seats.map((s) => {
    return s.groupName === "Willow" ? { ...s, groupName: "Aspen" } : s;
  });
  return finalDownload({ view });
}

// DIV-1.5
describe("two bunks of one name: each named with its division", () => {
  it("on the rosters, printed and as a file", () => {
    const d = reading(twinAspens());
    const archery = rosterPages(d)[0];
    expect(archery.columns[1].people).toEqual([
      { key: "x5", name: "Maya Fernwood", bunk: "Aspen (Juniors)" },
      { key: "x7", name: "Eli Marblecrest", bunk: "Aspen (Seniors)" }
    ]);
    expect(rosterPages(d)[1].columns[0].people.map((p) => p.bunk)).toEqual([
      "Aspen (Seniors)",
      "No Bunk"
    ]);
    expect(cellsOf(rosterSheets(d))).toEqual(
      expect.arrayContaining(["Aspen (Juniors)", "Aspen (Seniors)"])
    );
    expect(cellsOf(rosterSheets(d))).not.toContain("Aspen");
  });

  it("on each camper's week and in the full report", () => {
    const d = reading(twinAspens());
    const rows = camperScheduleRows(d);
    expect(rows.find((r) => r[0] === "Maya Fernwood")[1]).toBe(
      "Aspen (Juniors)"
    );
    expect(rows.find((r) => r[0] === "Eli Marblecrest")[1]).toBe(
      "Aspen (Seniors)"
    );
    expect(cellsOf(fullReportSheets(d))).not.toContain("Aspen");
  });

  it("the campers file keeps each bunk's own name beside its division, as Import choices reads it", () => {
    const rows = campersRows(reading(twinAspens()));
    const eli = rows.find((r) => r[1] === "Eli Marblecrest");
    expect([eli[2], eli[3]]).toEqual(["Seniors", "Aspen"]);
  });

  it("a bunk in no division, and a name no other bunk has, keep their own names", () => {
    const d = reading(twinAspens(null));
    const people = rosterPages(d)[0].columns[1].people.map((p) => p.bunk);
    // Only the bunk in a division is told apart: the other has no division to name.
    expect(people).toEqual(["Aspen (Juniors)", "Aspen"]);
    expect(
      rosterPages(reading())[0].columns[1].people.map((p) => p.bunk)
    ).toEqual(["Aspen", "Willow"]);
  });
});

describe("sheet names Excel will take", () => {
  it("are told apart after the characters Excel refuses are gone: Arts/Crafts and Arts Crafts", () => {
    const view = finalView();
    view.offerings = view.offerings.map((o) =>
      o.id === "o1"
        ? { ...o, name: "Arts/Crafts" }
        : o.id === "o2"
          ? { ...o, name: "Arts Crafts" }
          : o
    );
    view.seats = view.seats.map((s) => ({ ...s, activityName: undefined }));
    const names = rosterSheets(reading(finalDownload({ view }))).map(
      (s) => s.name
    );
    expect(names).toEqual(["Arts Crafts", "Arts Crafts 2", "Pottery"]);
  });
});

describe("the camp's own word for a camper, where the importer reads it back", () => {
  const withWord = (singular) =>
    buildTerms([
      {
        term: "Camper",
        singular,
        plural: `${singular}s`,
        isCustom: true
      }
    ]);
  it("heads the campers file with it when Bring in choices reads that heading, else plainly", () => {
    const heads = (word) =>
      campersRows(
        readDownload(finalDownload(), withWord(word)),
        new Map()
      )[0].slice(0, 2);
    expect(heads("Student")).toEqual(["Student number", "Student name"]);
    expect(heads("Kid")).toEqual(["Camper number", "Camper name"]);
  });
  it("names the schedules sheet with it, in the schedules file and the full report", () => {
    const d = readDownload(finalDownload(), withWord("Kid"));
    expect(camperScheduleSheets(d)[0].name).toBe("Kid schedules");
    expect(fullReportSheets(d)[0].name).toBe("Kid schedules");
  });
});
