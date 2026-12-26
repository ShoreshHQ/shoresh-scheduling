// ELECT-7.6, INGEST-4.21: what is back to back on a regular day, in a week where another day has its own times
// (INGEST-4.3). That day's blocks sit between the regular ones by the clock, and never in a
// regular day.
import * as XLSX from "xlsx";
import { workbookFile } from "c/importEngine";
import { buildProposal, planFor, questionCards } from "./data/engine";
import { existingSetup, program, terms } from "./data/samples";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
const LIST = "Hiking, Fishing, Kayaking";
const ROTATION = ["Swim", "Archery", "Pottery", "Gaga Ball", "Dance"];
const REGULAR = [
  "8:00-8:45",
  "8:50-9:35",
  "10:00-10:45",
  "11:00-11:45",
  "11:50-12:35"
];
const SHORT = ["8:00-8:30", "8:40-9:10", "9:20-9:50", "11:10-11:48"];
const LISTED = (d, t) => (d === 1 && t < 2 ? LIST : null);

/** A sheet for each day; at(day, row) says what a cell holds, or nothing for the usual. */
function week(at, { regular = REGULAR, friday = SHORT } = {}) {
  const book = XLSX.utils.book_new();
  DAYS.forEach((day, d) => {
    const rows = (d === 4 ? friday : regular).map((time, t) => [
      time,
      ...[0, 1].map((g) => at(d, t) ?? ROTATION[(g + t + d) % ROTATION.length])
    ]);
    XLSX.utils.book_append_sheet(
      book,
      XLSX.utils.aoa_to_sheet([["Time", "Acorns", "Badgers"], ...rows]),
      day
    );
  });
  const data = XLSX.write(book, { type: "array", bookType: "xlsx" });
  return workbookFile(XLSX, "last year.xlsx", new Uint8Array(data));
}

const minutes = (time) => {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
};
/** A camp whose regular blocks are these ("8:00-8:45"), named Period 1 and on. */
const campOf = (times) =>
  program("p1", "Day Camp", {
    blocks: times.map((time, i) => [
      `b${i + 1}`,
      `Period ${i + 1}`,
      ...time.split("-").map(minutes)
    ]),
    divisions: [
      [
        "d1",
        "Lower",
        [
          ["g1", "Acorns"],
          ["g2", "Badgers"]
        ]
      ]
    ]
  });
const setup = (programs = []) =>
  existingSetup({
    weeks: [
      {
        Id: "w1",
        Name: "Week 1",
        StartDate__c: "2027-06-28",
        EndDate__c: "2027-07-02"
      }
    ],
    programs
  });
const ONCE = { "everyWeek|Friday": "once" };
const propose = (file, programs = [], answers = ONCE) =>
  buildProposal({ files: [file], existing: setup(programs), terms, answers });
const linkedOf = (p) =>
  p.electives.sets.flatMap((s) =>
    s.linked.map((c) => [c.name, c.day, c.blockNames])
  );

describe("back to back, beside a day with its own times", () => {
  it("the week has the short Friday's blocks beside the regular ones", () => {
    const [t] = propose(week(LISTED)).timetables;
    expect(t.blocks.filter((b) => b.ownDay)).toHaveLength(SHORT.length);
  });

  it.each([
    ["a new camp", [], ["8:00-8:45", "8:50-9:35"]],
    ["the camp's own blocks", [campOf(REGULAR)], ["Period 1", "Period 2"]]
  ])("links a double period and keeps its time: %s", (_, camp, names) => {
    for (const friday of [SHORT, REGULAR]) {
      for (const answers of [ONCE, {}]) {
        const p = propose(week(LISTED, { friday }), camp, answers);
        expect(linkedOf(p)).toEqual(
          ["Fishing", "Hiking", "Kayaking"].map((n) => [n, "Tuesday", names])
        );
        const [set] = planFor(p, setup(camp), "s").electiveSets;
        expect(set.days).toEqual(["Tuesday"]);
        expect(set.blockKey).toBeTruthy();
        expect(set.lastBlockKey).toBeTruthy();
        expect(set.lastBlockKey).not.toBe(set.blockKey);
      }
    }
  });

  // INGEST-4.21
  it("counter-case: a real gap in the day still breaks the pair, whatever Friday has in it", () => {
    const at = (d, t) => (d === 1 && (t === 1 || t === 2) ? LIST : null);
    const p = propose(week(at));
    expect(linkedOf(p)).toEqual([]);
    const [set] = planFor(p, setup(), "s").electiveSets;
    expect(set.lastBlockKey).toBeUndefined();
  });

  it("counter-case: two blocks at overlapping times are not one after the other", () => {
    const regular = ["8:00-8:45", "8:40-9:35", ...REGULAR.slice(2)];
    const p = propose(week(LISTED, { regular, friday: regular }));
    expect(p.timetables[0].blocks).toHaveLength(regular.length);
    expect(linkedOf(p)).toEqual([]);
  });

  // INGEST-4.21
  it("counter-case: the short day's own blocks are the special day's, so they are no linked choice and no set time", () => {
    const afternoon = ["8:00-8:30", "1:00-1:30", "1:35-2:05"];
    const at = (d, t) => (d === 4 && t > 0 ? LIST : null);
    const p = propose(week(at, { friday: afternoon }));
    expect(
      p.timetables[0].blocks.filter((b) => b.ownDay).map((b) => b.name)
    ).toEqual(afternoon);
    expect(linkedOf(p)).toEqual([]);
    const [set] = planFor(p, setup(), "s").electiveSets;
    expect(set.name).toBe("Electives (Fishing, Hiking, Kayaking)");
    expect(set.blockKey).toBeUndefined();
  });

  // INGEST-4.21
  it("asks about a long set time by the blocks it is over", () => {
    // Rest over the last two periods on three of the regular days: asked what it is.
    const at = (d, t) => (d < 3 && t >= 3 ? "Rest" : null);
    for (const friday of [SHORT, REGULAR]) {
      const p = propose(week(at, { friday }), [campOf(REGULAR)]);
      const asked = questionCards(p, terms, {}).find(
        (c) => c.id === "kind|Rest"
      );
      expect(asked.subtitle).toContain(
        "every group at Period 4 to Period 5 on Monday, Tuesday, and Wednesday"
      );
    }
  });

  // INGEST-4.21
  it("puts the special day's blocks in the clock's order, its own and the regular ones it shares", () => {
    const friday = ["8:00-8:30", "8:50-9:35", "9:40-10:10"];
    const p = propose(
      week(() => null, { friday }),
      [campOf(REGULAR)]
    );
    const [day] = planFor(p, setup([campOf(REGULAR)]), "s").specialDays;
    expect(day.grid.b.map((b) => b[1])).toEqual([
      "8:00-8:30",
      "Period 2",
      "9:40-10:10"
    ]);
  });

  it("draws last year's week at the times the camp's blocks are changed to", () => {
    const camp = campOf(["8:00-8:40", ...REGULAR.slice(1)]);
    const regular = REGULAR.map((time, i) => `Period ${i + 1} ${time}`);
    const file = week(() => null, { regular, friday: regular });
    const { asks } = propose(file, [camp]);
    const [ask] = asks.filter((x) => /block/i.test(x.type));
    const p = propose(file, [camp], { [ask.id]: "change" });
    const [version] = planFor(p, setup([camp]), "s").versions;
    expect(version.days[0].grid.b[0]).toEqual([
      "b1",
      "Period 1",
      "08:00",
      "08:45"
    ]);
  });

  it("INGEST-3.17: still sees a camp block inside a long set time", () => {
    // The camp has a Flag between the two periods Rest runs over, and the file doesn't show it.
    const camp = campOf([
      ...REGULAR.slice(0, 4),
      "11:45-11:50",
      ...REGULAR.slice(4)
    ]);
    const at = (d, t) => (d < 4 && t >= 3 ? "Rest" : null);
    const lengths = (friday) => {
      const p = propose(week(at, { friday }), [camp]);
      return [...p.fixed, ...p.recurring]
        .filter((r) => r.name === "Rest")
        .map((r) => r.length);
    };
    expect(lengths(SHORT)).toEqual([1, 1]);
  });
});
