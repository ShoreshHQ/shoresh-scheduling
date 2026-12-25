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

it("CORE-6.21: Build lists each group's changes of area, apart from what needs a look", async () => {
  const bar = await opened(nsRecord(walkingDraft(["Lakefront", "Fields"])));
  const rows = [...bar.querySelectorAll('[data-id="movement"] button')];
  expect(
    rows.map((row) => row.ariaLabel || row.getAttribute("aria-label"))
  ).toEqual(["Bunk 1: 2 changes of area. Monday 2."]);
  const checks = bar.querySelector('[data-id="checks"]');
  expect(checks.shadowRoot.textContent).not.toMatch(/changes of area/);
});

it("CORE-6.21: a camp with no areas has no such row", async () => {
  const bar = await opened(nsRecord(walkingDraft([null, null])));
  expect(bar.querySelector('[data-id="movement"]')).toBeNull();
});
