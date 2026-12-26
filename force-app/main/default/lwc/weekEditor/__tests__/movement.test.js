// Changes of area of camp (CORE-6.21) on the bar: a row of their own in the Build menu, never
// marked, as the engine worked them out. Synthetic data only.
import { createElement } from "lwc";
import WeekEditor from "c/weekEditor";
import { buildTerms } from "c/terms";
import { nsRecord } from "test-support/namespace";
import { flush } from "test-support/flush";
import { walkingDraft } from "./data/draftFixture";

afterEach(() => {
  document.body.replaceChildren();
});

async function opened(week) {
  const element = createElement("c-week-editor", { is: WeekEditor });
  Object.assign(element, {
    terms: buildTerms([]),
    setup: { activities: [], locations: [] },
    weekName: "Week 1",
    programName: "Main"
  });
  document.body.append(element);
  element.show(week, true);
  await flush();
  await flush();
  return element.shadowRoot;
}

it("CORE-6.21: Build lists each group and its number, apart from what needs a look; its days open under it", async () => {
  const bar = await opened(nsRecord(walkingDraft(["Lakefront", "Fields"])));
  const movement = bar.querySelector('[data-id="movement"]');
  const row = () => movement.querySelector("button");
  const days = () =>
    [...movement.querySelectorAll(".moves-day")].map((day) =>
      [...day.children].map((part) => part.textContent)
    );
  expect(movement.querySelectorAll("button")).toHaveLength(1);
  expect([...row().children].map((part) => part.textContent)).toEqual([
    "Bunk 1",
    "2"
  ]);
  expect(row().getAttribute("aria-label")).toBe("Bunk 1: 2 changes of area");
  expect(row().getAttribute("aria-expanded")).toBe("false");
  expect(days()).toEqual([]);
  row().click();
  await flush();
  expect(row().getAttribute("aria-expanded")).toBe("true");
  expect(days()).toEqual([["Mon", "2"]]);
  expect(movement.querySelector(".moves-day").getAttribute("aria-label")).toBe(
    "Mon: 2 changes of area"
  );
  row().click();
  await flush();
  expect(row().getAttribute("aria-expanded")).toBe("false");
  expect(days()).toEqual([]);
  const checks = bar.querySelector('[data-id="checks"]');
  expect(checks.shadowRoot.textContent).not.toMatch(/changes of area/);
});

it("CORE-6.21: one group's days open at a time", async () => {
  const week = walkingDraft(["Lakefront", "Fields"]);
  const [monday] = week.schedule.days;
  monday.rows = ["1,2,1", "1,2,1"];
  week.away = [];
  const bar = await opened(nsRecord(week));
  const rows = () => [...bar.querySelectorAll('[data-id="movement"] .moves')];
  expect(rows()).toHaveLength(2);
  const open = () =>
    rows().map((row) => row.getAttribute("aria-expanded") === "true");
  rows()[0].click();
  await flush();
  expect(open()).toEqual([true, false]);
  rows()[1].click();
  await flush();
  expect(open()).toEqual([false, true]);
  expect(bar.querySelectorAll(".moves-day")).toHaveLength(1);
});

it("CORE-6.21: one of a group's days goes to that group's schedule, on that day", async () => {
  const week = walkingDraft(["Lakefront", "Fields"]);
  const [monday, tuesday] = week.schedule.days;
  week.schedule.days = [
    { ...monday, rows: [",,", ",,"] },
    { ...tuesday, items: monday.items, rows: ["1,2,1", ",,"] }
  ];
  const bar = await opened(nsRecord(week));
  bar.querySelector('[data-id="movement"] button').click();
  await flush();
  bar.querySelector(".moves-day").click();
  await flush();
  await flush();
  const grid = bar.querySelector('[data-id="edit-grid"]');
  const cell = grid.shadowRoot.activeElement;
  // Tuesday's column, Period 1.
  expect(cell.dataset.cell).toBe("1-0");
  expect(
    bar.querySelector('[data-view="group"]').getAttribute("aria-pressed")
  ).toBe("true");
});

it("CORE-6.21: a camp with no areas has no such row", async () => {
  const bar = await opened(nsRecord(walkingDraft([null, null])));
  expect(bar.querySelector('[data-id="movement"]')).toBeNull();
});
