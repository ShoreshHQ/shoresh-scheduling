import {
  activityCards,
  activityGrid,
  clock,
  dailyGrid,
  dayLabel,
  days,
  divisionsOfGroups,
  groupCells,
  groupGrid,
  groupNamesShown,
  groups,
  kindLabel,
  shortClock,
  withDivisionNames,
  withDivisionsOf
} from "c/shoreshScheduleViews";
import { FIELD } from "c/shoreshSchema";
import { buildTerms } from "c/shoreshTerms";
import { LABELS, opened } from "./data/scheduleFixture";

const t = buildTerms(LABELS);

/** DIV-1.4 fixtures: the week opened with its first two groups both named "Cedar", every day. */
function twoCedars() {
  const view = opened();
  const [first, second] = view.days[0].groups;
  const ids = new Set([first.id, second.id]);
  view.days.forEach((day) => {
    day.groups = (day.groups || []).map((grp) => {
      if (ids.has(grp.id)) {
        return { ...grp, name: "Cedar" };
      }
      return grp;
    });
  });
  return {
    view,
    first: { ...first, name: "Cedar" },
    second: { ...second, name: "Cedar" }
  };
}

describe("c/shoreshScheduleViews", () => {
  it("names days and times the way a camp reads them", () => {
    expect(dayLabel("2026-06-29")).toEqual({
      label: "Monday",
      short: "Mon",
      sub: "Jun 29"
    });
    expect(clock("09:00")).toBe("9:00 AM");
    expect(clock("12:30")).toBe("12:30 PM");
    expect(clock("00:15")).toBe("12:15 AM");
    expect(shortClock("09:00")).toBe("9:00");
    expect(shortClock("13:15")).toBe("1:15");
    expect(shortClock("")).toBe("");
  });

  it("reads a group's row: what starts where, and how long it runs", () => {
    const cells = groupCells(opened().days[0], 0);
    expect(cells.map((c) => [c.blockIndex, c.length, c.item.name])).toEqual([
      [0, 2, "Swim"],
      [2, 1, "Lunch"]
    ]);
    const tuesday = groupCells(opened().days[1], 0);
    expect(tuesday[0].item).toBeNull();
  });

  it("shows a damaged row's cells as Open, as every screen reads it (engine readRow)", () => {
    const day = { ...opened().days[0], rows: ["^,9,x"] };
    expect(
      groupCells(day, 0).map((c) => [c.blockIndex, c.length, c.item])
    ).toEqual([
      [0, 1, null],
      [1, 1, null],
      [2, 1, null]
    ]);
  });

  it("DIV-1.4: two groups of one name are headed with their divisions, the others by name", () => {
    const { view, first, second } = twoCedars();
    const rest = view.days[0].groups.slice(2);
    const divisionOf = divisionsOfGroups({
      programs: [
        {
          divisions: [
            { division: { Name: "Juniors" }, groups: [{ Id: first.id }] },
            { division: { Name: "Seniors" }, groups: [{ Id: second.id }] }
          ]
        }
      ]
    });
    const heads = dailyGrid(view, 0, t, divisionOf).columns.map((c) => c.label);
    expect(heads.slice(0, 2)).toEqual(["Cedar (Juniors)", "Cedar (Seniors)"]);
    expect(heads.slice(2)).toEqual(rest.map((g) => g.name));
    expect(groups(view, divisionOf)[0].name).toBe("Cedar (Juniors)");
    // Counter-case: without the setup's divisions, the names as they are.
    expect(dailyGrid(view, 0, t).columns[0].label).toBe("Cedar");
  });

  it("DIV-1.4: the week to print or export names them so too, the same ids, twice the same", () => {
    const { view, first, second } = twoCedars();
    const setup = {
      programs: [
        {
          divisions: [
            { division: { Name: "Juniors" }, groups: [{ Id: first.id }] },
            { division: { Name: "Seniors" }, groups: [{ Id: second.id }] }
          ]
        }
      ]
    };
    const shown = withDivisionNames(view, setup);
    expect(shown.days[0].groups.slice(0, 2)).toEqual([
      {
        ...first,
        name: "Cedar (Juniors)",
        twin: { name: "Cedar", division: "Juniors" }
      },
      {
        ...second,
        name: "Cedar (Seniors)",
        twin: { name: "Cedar", division: "Seniors" }
      }
    ]);
    expect(withDivisionNames(shown, setup)).toEqual(shown);
    // The week opened is not changed: it is what is saved.
    expect(view.days[0].groups[0].name).toBe("Cedar");
  });

  it("DIV-1.4: a week sent with its groups' divisions (the AI's week view) names them as the setup's do", () => {
    const { view, first, second } = twoCedars();
    const setup = {
      programs: [
        {
          divisions: [
            { division: { Name: "Juniors" }, groups: [{ Id: first.id }] },
            { division: { Name: "Seniors" }, groups: [{ Id: second.id }] }
          ]
        }
      ]
    };
    const divisionOf = new Map([
      [first.id, "Juniors"],
      [second.id, "Seniors"]
    ]);
    expect(withDivisionsOf(view, divisionOf)).toEqual(
      withDivisionNames(view, setup)
    );
    // Counter-case: no divisions, the names as they are.
    expect(withDivisionsOf(view, new Map())).toEqual(view);
  });

  it("DIV-1.4: a narrow header draws the division on its own line, on a week named for showing too", () => {
    const { view, first, second } = twoCedars();
    const setup = {
      programs: [
        {
          divisions: [
            { division: { Name: "Juniors" }, groups: [{ Id: first.id }] },
            { division: { Name: "Seniors" }, groups: [{ Id: second.id }] }
          ]
        }
      ]
    };
    const lines = (grid) =>
      grid.columns.map((c) => [c.label, c.name, c.division]);
    const expected = [
      ["Cedar (Juniors)", "Cedar", "Juniors"],
      ["Cedar (Seniors)", "Cedar", "Seniors"]
    ];
    // Manual Build and Generated Schedule: the week and its divisions.
    const divisionOf = divisionsOfGroups(setup);
    expect(lines(dailyGrid(view, 0, t, divisionOf)).slice(0, 2)).toEqual(
      expected
    );
    // The Schedules page and the AI's view: the week already named for showing.
    const shown = withDivisionNames(view, setup);
    expect(lines(dailyGrid(shown, 0, t)).slice(0, 2)).toEqual(expected);
    // Counter-case: a group no other shares a name with is one line, as before.
    const other = dailyGrid(opened(), 0, t, divisionOf).columns[0];
    expect(other.division).toBeUndefined();
    expect(other.name).toBeUndefined();
  });

  it("DIV-1.4: the lines that name a group name it as its header does", () => {
    const { view, first, second } = twoCedars();
    const setup = {
      programs: [
        {
          divisions: [
            { division: { Name: "Juniors" }, groups: [{ Id: first.id }] },
            { division: { Name: "Seniors" }, groups: [{ Id: second.id }] }
          ]
        }
      ]
    };
    expect([...groupNamesShown(view, setup)]).toEqual([
      [first.id, "Cedar (Juniors)"],
      [second.id, "Cedar (Seniors)"]
    ]);
    // Counter-case: with no two of one name, nothing is renamed, and the week is the same one.
    expect(groupNamesShown(opened(), setup).size).toBe(0);
    const plain = opened();
    expect(withDivisionNames(plain, setup)).toBe(plain);
  });

  it("DIV-1.4: a group in no division keeps its name, beside one of the same name in a division", () => {
    const { view, first, second } = twoCedars();
    const setup = {
      programs: [
        {
          divisions: [
            { division: { Name: "Juniors" }, groups: [{ Id: first.id }] },
            {
              // DIV-1.1: the holding record of a group in no division, named after it.
              division: { Name: "Cedar", [FIELD.Division.NoDivision]: true },
              groups: [{ Id: second.id }]
            }
          ]
        }
      ]
    };
    expect(
      withDivisionNames(view, setup)
        .days[0].groups.slice(0, 2)
        .map((g) => g.name)
    ).toEqual(["Cedar (Juniors)", "Cedar"]);
  });

  it("DIV-1.4: a group is named the same every day of the week", () => {
    const { view, first, second } = twoCedars();
    // Monday has both Cedars, Tuesday only the first.
    view.days[1].groups = [first];
    const divisionOf = divisionsOfGroups({
      programs: [
        {
          divisions: [
            { division: { Name: "Juniors" }, groups: [{ Id: first.id }] },
            { division: { Name: "Seniors" }, groups: [{ Id: second.id }] }
          ]
        }
      ]
    });
    expect(dailyGrid(view, 1, t, divisionOf).columns[0].label).toBe(
      "Cedar (Juniors)"
    );
  });

  it("DIV-1.4: a twin only on a day that can't be read names nobody, in headers and lines alike", () => {
    const { view, first, second } = twoCedars();
    const setup = {
      programs: [
        {
          divisions: [
            { division: { Name: "Juniors" }, groups: [{ Id: first.id }] },
            { division: { Name: "Seniors" }, groups: [{ Id: second.id }] }
          ]
        }
      ]
    };
    // Every readable day has only the first Cedar; the second is on a day that can't be read.
    view.days.forEach((day) => (day.groups = [first]));
    view.days[1] = { ...view.days[1], problem: "Unreadable", groups: [second] };
    const divisionOf = divisionsOfGroups(setup);
    expect(groups(view, divisionOf)[0].name).toBe("Cedar");
    expect(groupNamesShown(view, setup).size).toBe(0);
    expect(withDivisionNames(view, setup)).toBe(view);
  });

  it("a block named by its time range shows its times once (desktop blockLabelParts)", () => {
    const view = opened();
    const [first, ...rest] = view.days[0].blocks;
    view.days[0].blocks = [{ ...first, name: "9:00 AM – 9:45 AM" }, ...rest];
    const grid = dailyGrid(view, 0, t);
    expect(grid.rows[0].name).toBe("9:00 AM – 9:45 AM");
    expect(grid.rows[0].said).toBe("9:00 AM – 9:45 AM");
    expect(grid.rows[1].said).toMatch(/^Period 2, \d+:\d\d [AP]M – /);
  });

  it("Daily View: a column per group, a two-block activity spanning two rows", () => {
    const grid = dailyGrid(opened(), 0, t);
    expect(grid.columns.map((c) => c.label)).toEqual(["Bunk 1", "Bunk 2"]);
    expect(grid.rows.map((r) => r.name)).toEqual([
      "Period 1",
      "Period 2",
      "Lunch"
    ]);
    // The time column shows times only (decision 36); the block's name is for screen readers.
    expect(grid.rows[0].time).toBe("9:00–9:45");
    expect(grid.rows[0].said).toBe("Period 1, 9:00 AM – 9:45 AM");
    const swim = grid.cells.find((c) => c.key === "0-0");
    expect(swim.text).toBe("Swim");
    expect(swim.style).toContain("grid-row: 1 / span 2");
    expect(swim.className).toContain("cell_activity");
    expect(swim.activityKey).toMatch(/^A:/);
    const lunch = grid.cells.find((c) => c.key === "0-2");
    expect(lunch.className).toContain("cell_set-time");
    expect(lunch.setTime).toBe(true);
    expect(lunch.activityKey).toBeNull();
    expect(lunch.title).toBe("Lunch: Fixed activity");
  });

  it("marks what is not set up yet and what has been deleted since", () => {
    const grid = dailyGrid(opened(), 0, t);
    const chugim = grid.cells.find((c) => c.key === "1-0");
    expect(chugim.className).toContain("cell_not-set-up");
    expect(chugim.note).toBe("not set up yet");
    expect(chugim.title).toBe("Chugim: Chug, not set up in Shoresh yet");
    const pottery = grid.cells.find((c) => c.key === "1-1");
    expect(pottery.note).toBe("(removed)");
  });

  it("calls a trip by the camp's own word", () => {
    const camp = buildTerms([
      ...LABELS,
      { term: "Trip", singular: "Tiyul", plural: "Tiyulim", isCustom: true }
    ]);
    expect(kindLabel("T", camp)).toBe("Tiyul");
    expect(kindLabel("T", t)).toBe("Trip");
    const view = opened();
    view.days[0].items = [
      ...view.days[0].items.slice(0, 2),
      { kind: "T", id: "", name: "Zoo trip", gone: false },
      view.days[0].items[3]
    ];
    const zoo = dailyGrid(view, 0, camp).cells.find((c) => c.key === "1-0");
    expect(zoo.title).toBe("Zoo trip: Tiyul, not set up in Shoresh yet");
    expect(zoo.note).toBe("not set up yet");
  });

  it("shows nothing placed as Open", () => {
    const grid = dailyGrid(opened(), 1, t);
    expect(grid.cells.find((c) => c.key === "0-0").text).toBe("Open");
  });

  it("gives no grid for a day that could not be read", () => {
    expect(dailyGrid(opened(), 2, t)).toBeNull();
    expect(days(opened())[2].problem).toBe("it is not in the grid format");
  });

  it("Group View: one group's week, a column per day, an unreadable day said so", () => {
    expect(groups(opened()).map((g) => g.name)).toEqual(["Bunk 1", "Bunk 2"]);
    const grid = groupGrid(opened(), "g1", t);
    expect(grid.columns.map((c) => c.label)).toEqual([
      "Monday",
      "Tuesday",
      "Wednesday"
    ]);
    expect(grid.cells.find((c) => c.key === "0-0").text).toBe("Swim");
    expect(grid.cells.find((c) => c.key === "1-0").text).toBe("Open");
    expect(grid.cells.find((c) => c.key === "1-1").text).toBe("Swim");
    const problem = grid.cells.find((c) => c.key === "2-problem");
    expect(problem.text).toBe("Can't be shown");
    expect(problem.style).toContain("grid-row: 1 / span 3");
  });

  it("a week where no day could be read still says so in Group View", () => {
    const view = opened();
    view.days = [view.days[2]];
    const grid = groupGrid(view, "g1", t);
    expect(grid.rows).toHaveLength(1);
    expect(grid.cells.map((c) => [c.row, c.text])).toEqual([
      [0, "Can't be shown"]
    ]);
  });

  it("Activity View: the catalogue's cards with how often each runs, and one opened", () => {
    const cards = activityCards(
      opened(),
      [
        { Id: "a1", Name: "Swim" },
        { Id: "a2", Name: "Archery" }
      ],
      t
    );
    expect(cards.map((c) => [c.name, c.summary])).toEqual([
      ["Swim", "2 Bunks · 3 times this week"],
      ["Archery", "0 Bunks · 0 times this week"],
      ["Pottery", "1 Bunk · 1 time this week"]
    ]);
    expect(cards[2].gone).toBe(true);
    // Not in the catalogue but still there (the server did not mark it deleted): listed, unmarked.
    const view = opened();
    view.days.forEach((day) =>
      day.items.forEach((item) => {
        if (item.name === "Pottery") {
          item.gone = false;
        }
      })
    );
    const kept = activityCards(view, [{ Id: "a1", Name: "Swim" }], t);
    expect(kept.find((c) => c.name === "Pottery").gone).toBe(false);

    const grid = activityGrid(opened(), "a1");
    // Monday: Bunk 1 in Period 1 and Period 2 (one two-block Swim).
    expect(
      grid.cells.find((c) => c.key === "0-0").names.map((n) => n.name)
    ).toEqual(["Bunk 1"]);
    expect(
      grid.cells.find((c) => c.key === "0-1").names.map((n) => n.name)
    ).toEqual(["Bunk 1"]);
    expect(grid.cells.find((c) => c.key === "0-2").title).toBe("Open");
    // Tuesday: Bunk 2 in Period 1, Bunk 1 in Period 2.
    expect(
      grid.cells.find((c) => c.key === "1-0").names.map((n) => n.name)
    ).toEqual(["Bunk 2"]);
  });
});
