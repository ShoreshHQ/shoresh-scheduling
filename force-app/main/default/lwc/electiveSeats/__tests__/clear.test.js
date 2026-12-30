// End-of-season Clear as a picture (electives slice E10; repo ADR 0018 choices 55 to 58; Greg's
// decision 59): what goes is what Clear removes, the whole season or one week. Names made up.
import { buildTerms } from "c/terms";
import {
  campersGoing,
  clearBoard,
  clearCell,
  clearSave,
  saysAnything,
  workingWords
} from "../clear";
import { PICTURE } from "./data/clear";

const t = buildTerms([
  { term: "Camper", singular: "Camper", plural: "Campers", isCustom: false },
  { term: "Seats", singular: "Seats", plural: "Seats", isCustom: false },
  {
    term: "ElectiveSet",
    singular: "Elective set",
    plural: "Elective sets",
    isCustom: false
  },
  {
    term: "Offering",
    singular: "Offering",
    plural: "Offerings",
    isCustom: false
  }
]);

describe("the picture", () => {
  it("the whole season: every week with anything goes, and every camper", () => {
    const view = clearBoard(PICTURE, null, t);
    expect(view.columns.map((c) => [c.name, c.going])).toEqual([
      ["Week 1", true],
      ["Week 2", true],
      ["Week 3", false]
    ]);
    expect(view.totals).toEqual({
      campers: 52,
      choices: 270,
      seats: 634,
      runs: 3
    });
    expect(view.columns[0].campers).toMatchObject({
      count: 44,
      stay: null
    });
    expect(view.columns[0].runs).toMatchObject({
      state: "Final · Oct\u00a014"
    });
    // A run still being worked on is drawn so, and named.
    expect(view.columns[1].runs).toMatchObject({
      state: "Draft"
    });
    expect(view.working).toEqual(["Chugim · Week 2"]);
    expect(view.nothing).toBe(false);
  });

  // ELECT-2.12: draft seats left on a schedule the week had published before are said apart, in
  // the server's words.
  it("ELECT-2.12: seats on an earlier published schedule are named with how to get to them", () => {
    const earlier =
      '"Chugim · Week 1" is still being worked on, on an earlier published schedule. Unpublish Week 1 and publish it again, then finalize, then clear.';
    const weeks = PICTURE.weeks.map((week) => ({
      ...week,
      workingEarlier: week.weekId === "w1" ? ["Chugim · Week 1"] : [],
      workingEarlierWhy: week.weekId === "w1" ? [earlier] : []
    }));
    const one = clearBoard({ ...PICTURE, weeks }, "w1", t);
    expect(one.columns[0].runs).toMatchObject({ state: "Draft" });
    expect(workingWords(one)).toBe(earlier);
    expect(workingWords(clearBoard({ ...PICTURE, weeks }, null, t))).toBe(
      `"Chugim · Week 2" is still being worked on. Finalize first, then clear. ${earlier}`
    );
    expect(workingWords(clearBoard(PICTURE, "w1", t))).toBeNull();
    expect(workingWords(null)).toBeNull();
  });

  it("one week: only that week goes, and of its campers only those no other week has", () => {
    const view = clearBoard(PICTURE, "w1", t);
    expect(view.columns.map((c) => c.going)).toEqual([true, false, false]);
    expect(view.columns[0].campers).toMatchObject({ count: 4, stay: 40 });
    expect(view.columns[0].campers.words).toBe(
      "Week 1, campers: 4, goes; 40 stay"
    );
    // Another week is drawn as it is, solid.
    expect(view.columns[1].campers).toMatchObject({ count: 46, stay: null });
    expect(view.columns[1].seats.words).toBe("Week 2, seats: 322, stays");
    expect(view.totals).toEqual({
      campers: 4,
      choices: 132,
      seats: 312,
      runs: 2
    });
    expect(view.working).toEqual([]);
  });

  it("a week never assigned or finalized is not called Final: its Draft / Final is empty", () => {
    const unbuilt = {
      ...PICTURE.weeks[1],
      runs: 0,
      finals: 0,
      working: []
    };
    const picture = { ...PICTURE, weeks: [PICTURE.weeks[0], unbuilt] };
    const { columns } = clearBoard(picture, null, t);
    expect(clearCell("runs", columns[1])).toMatchObject({
      words: null,
      className: "clear-cell clear-cell_empty",
      going: "false"
    });
    expect(saysAnything("runs", columns)).toBe(true);
    // The week itself has campers, so the rest of its column is drawn.
    expect(clearCell("campers", columns[1]).words).toBe(
      "Week 2, campers: 46, goes"
    );
    // With none in any week, the row is left out.
    const none = clearBoard({ ...PICTURE, weeks: [unbuilt] }, null, t);
    expect(saysAnything("runs", none.columns)).toBe(false);
  });

  it("a week finalized with no day kept still says Final", () => {
    const dayless = {
      ...PICTURE.weeks[1],
      finals: 1,
      lastFinalized: null,
      working: []
    };
    const { columns } = clearBoard({ ...PICTURE, weeks: [dayless] }, null, t);
    expect(clearCell("runs", columns[0]).count).toBe("Final");
  });

  it("what stays: sets, electives (never 'offerings') and linked choices, with how many", () => {
    const view = clearBoard(PICTURE, null, t);
    expect(view.stays.map((s) => [s.label, s.count])).toEqual([
      ["Elective Sets", 2],
      ["Electives", 5],
      ["Linked Choices", 1]
    ]);
  });

  it("a camp's Elective word followed by its sets: the two rows never read the same", () => {
    const chugim = buildTerms([
      { term: "Elective", singular: "Chug", plural: "Chugim", isCustom: true },
      {
        term: "ElectiveSet",
        singular: "Elective set",
        plural: "Elective sets",
        isCustom: false
      }
    ]);
    const view = clearBoard(PICTURE, null, chugim);
    expect(view.stays.map((s) => s.label).slice(0, 2)).toEqual([
      "Chug Sets",
      "Chugim"
    ]);
    expect(view.stays[0].words).toBe("Chug Sets: 2, stay");
  });

  it("a row that is 0 is left out: of what stays, and of what goes when every week has none", () => {
    const view = clearBoard({ ...PICTURE, linked: [] }, null, t);
    expect(view.stays.map((s) => s.key)).toEqual(["sets", "offerings"]);
    expect(saysAnything("choices", view.columns)).toBe(true);
    const none = PICTURE.weeks.map((week) => ({ ...week, choices: 0 }));
    const { columns } = clearBoard({ ...PICTURE, weeks: none }, null, t);
    expect(saysAnything("choices", columns)).toBe(false);
    expect(saysAnything("runs", columns)).toBe(true);
    // One week picked, none of its campers its own: those that stay are still said.
    const shared = PICTURE.weeks
      .slice(0, 1)
      .map((week) => ({ ...week, campersOnlyHere: 0 }));
    const one = clearBoard({ ...PICTURE, weeks: shared }, "w1", t);
    expect(saysAnything("campers", one.columns)).toBe(true);
  });

  it("a week with nothing has nothing to clear", () => {
    expect(clearBoard(PICTURE, "w3", t).nothing).toBe(true);
  });

  it("how many campers go: every one with the season, those no other week has with one", () => {
    expect(campersGoing(PICTURE, null)).toBe(52);
    expect(campersGoing(PICTURE, "w1")).toBe(4);
    expect(campersGoing(PICTURE, "w3")).toBe(0);
    expect(campersGoing(PICTURE, "gone")).toBe(0);
    expect(campersGoing(null, null)).toBe(0);
  });

  it("a cell: struck where it goes, plain where it stays, empty for a week with nothing", () => {
    const { columns } = clearBoard(PICTURE, "w1", t);
    const cells = columns.map((column) => clearCell("campers", column));
    expect(cells.map((c) => [c.className, c.count, c.stay, c.words])).toEqual([
      [
        "clear-cell clear-cell_going",
        "4",
        "40",
        "Week 1, campers: 4, goes; 40 stay"
      ],
      ["clear-cell", "46", null, "Week 2, campers: 46, stays"],
      ["clear-cell clear-cell_empty", "0", null, null]
    ]);
    expect(clearCell("runs", columns[1]).count).toBe("Draft");
  });
});

describe("the Clear a scope has (ELECT-5.17)", () => {
  const stopped = { done: 4500, total: 9000, problem: "Stopped." };
  const going = { done: 10, total: 280 };
  const weeks = (...saves) => ({
    weeks: saves.map((save, i) => ({
      weekId: `w${i + 1}`,
      name: `Week ${i + 1}`,
      save
    }))
  });

  it("ELECT-5.17: is the week's own, and none for a week with none", () => {
    const picture = weeks(stopped, going, undefined);
    expect(clearSave(picture, "w1")).toEqual({ save: stopped, name: "Week 1" });
    expect(clearSave(picture, "w2")).toEqual({ save: going, name: "Week 2" });
    expect(clearSave(picture, "w3")).toBeNull();
    expect(clearSave(picture, "gone")).toBeNull();
  });

  it("ELECT-5.17: for the whole season is one still going, else one that stopped, by its week", () => {
    expect(clearSave(weeks(stopped, going), null).name).toBe("Week 2");
    expect(clearSave(weeks(going, stopped), null).name).toBe("Week 1");
    expect(clearSave(weeks(undefined, stopped), null)).toEqual({
      save: stopped,
      name: "Week 2"
    });
  });

  it("ELECT-5.17: weeks of one job are one Clear, named only when one week has it", () => {
    const job = { ...stopped, job: "j1" };
    // A season's Clear is on every week, with one job: no week is named.
    expect(clearSave(weeks(job, job, job), null).name).toBeNull();
    // Without a job id, the same count, total and reason are one Clear.
    expect(clearSave(weeks(stopped, { ...stopped }), null).name).toBeNull();
    // One week's own is named, and another week's different Clear doesn't make it several.
    expect(clearSave(weeks(job, { ...job, job: "j2" }), null).name).toBe(
      "Week 1"
    );
    expect(clearSave(weeks(job, undefined, job), "w3").name).toBe("Week 3");
  });

  it("ELECT-5.17: is none for a picture with no marks, or no picture", () => {
    expect(clearSave(weeks(undefined, null), null)).toBeNull();
    expect(clearSave({ weeks: [] }, null)).toBeNull();
    expect(clearSave({}, null)).toBeNull();
    expect(clearSave(null, "w1")).toBeNull();
    // An old picture that carries only the season's summary says nothing of a week.
    expect(clearSave({ ...weeks(undefined), save: stopped }, null)).toBeNull();
  });
});
