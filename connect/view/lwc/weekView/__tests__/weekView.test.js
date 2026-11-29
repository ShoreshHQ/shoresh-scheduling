/**
 * The AI's week view (API-1.26) heads two groups of one name as the Schedules screen does
 * (DIV-1.4): each with its division, from what /v1/week_view says of each group. Made-up camp.
 */
import { createElement } from "lwc";
import WeekView from "../weekView";
import {
  LABELS,
  opened
} from "../../../../../force-app/main/default/lwc/shoreshScheduleViews/__tests__/data/scheduleFixture";

/** The week opened with its first two groups both named "Bunk 4", every day. */
function twoBunkFours() {
  const view = opened();
  const [first, second] = view.days[0].groups;
  const ids = new Set([first.id, second.id]);
  view.days.forEach((day) => {
    day.groups = (day.groups || []).map((grp) => {
      if (ids.has(grp.id)) {
        return { ...grp, name: "Bunk 4" };
      }
      return grp;
    });
  });
  return { view, first, second };
}

/** The first day's columns, as the week view draws them. */
function columns(week) {
  const element = createElement("shoresh-week-view", { is: WeekView });
  element.week = week;
  document.body.appendChild(element);
  const grid = element.shadowRoot.querySelector("c-shoresh-schedule-grid");
  const out = grid.grid.columns;
  document.body.removeChild(element);
  return out;
}

/** The first day's column heads. */
function heads(week) {
  return columns(week).map((c) => c.label);
}

describe("shoresh/weekView", () => {
  it("DIV-1.4: two groups of one name are headed with their divisions, the others by name", () => {
    const { view, first, second } = twoBunkFours();
    const rest = view.days[0].groups.slice(2).map((g) => g.name);
    const week = {
      season: "Summer 2026",
      week: "Week 1",
      labels: LABELS,
      programs: [{ program: "Main", view }],
      groupDivisions: { [first.id]: "Hilltop", [second.id]: "Lakeside" }
    };
    expect(heads(week)).toEqual([
      "Bunk 4 (Hilltop)",
      "Bunk 4 (Lakeside)",
      ...rest
    ]);
    // A narrow header draws the division on its own line, as the screens' do (#611).
    expect(columns(week).map((c) => [c.name, c.division])).toEqual([
      ["Bunk 4", "Hilltop"],
      ["Bunk 4", "Lakeside"]
    ]);
  });

  it("DIV-1.4: groups whose names no other shares, and a week sent without divisions, keep their names", () => {
    const plain = opened();
    const names = plain.days[0].groups.map((g) => g.name);
    const divisions = Object.fromEntries(
      plain.days[0].groups.map((g) => [g.id, "Hilltop"])
    );
    const week = (view, groupDivisions) => ({
      season: "Summer 2026",
      week: "Week 1",
      labels: LABELS,
      programs: [{ program: "Main", view }],
      ...(groupDivisions ? { groupDivisions } : {})
    });
    expect(heads(week(plain, divisions))).toEqual(names);
    // Each drawn on one line.
    expect(columns(week(plain, divisions)).map((c) => c.division)).toEqual(
      names.map(() => undefined)
    );
    const { view } = twoBunkFours();
    expect(heads(week(view)).slice(0, 2)).toEqual(["Bunk 4", "Bunk 4"]);
  });
});
