/**
 * The bar above a schedule after Greg's change of 2026-12-25: every control the old bar and its
 * menus had, and where it is now. Nothing was lost; nothing here may go without a decision.
 * Manual Build's own rows (Clear Day, Copy Day To…, Clear Week) are in its dayTools tests.
 * Synthetic data only.
 */
import { createElement } from "lwc";
import GeneratedSchedule from "c/generatedSchedule";
import { find, openVersions } from "test-support/week-editor";
import getInputs from "@salesforce/apex/GeneratedScheduleController.getInputs";
import getVersions from "@salesforce/apex/SchedulesController.getVersions";
import { buildTerms } from "c/terms";
import { nsRecord } from "test-support/namespace";
import { PROGRAM, SCHEDULE, SMALL, WEEK, camp } from "./data/camp";
import { flush } from "test-support/flush";

const apex = () => ({ default: jest.fn() });
jest.mock(
  "@salesforce/apex/GeneratedScheduleController.getInputs",
  () => apex(),
  { virtual: true }
);
jest.mock("@salesforce/apex/SchedulesController.getVersions", () => apex(), {
  virtual: true
});

const program = (Id, Name) => ({
  program: { Id, Name, Monday__c: true },
  divisions: [
    {
      division: { Id: "a0D000000000001AAA", Name: "Juniors" },
      groups: [{ Id: "a0G000000000001AAA" }]
    }
  ],
  timeBlocks: [{ Id: "a0B000000000001AAA", Name: "Period 1" }]
});
const SETUP = nsRecord({
  season: { Id: "a0Z000000000001AAA", Name: "Summer 2026" },
  weeks: [
    { Id: WEEK, Name: "Week 1" },
    { Id: "a0K000000000002AAA", Name: "Week 2" }
  ],
  programs: [program(PROGRAM, "Main"), program("a0P000000000002AAA", "Teens")],
  activities: [{ Id: "a0A000000000001AAA", Name: "Swim" }],
  locations: []
});
const VERSION = {
  id: "a0S000000000002AAA",
  name: "Before the trip",
  createdAt: "2026-06-20T14:04:00.000Z"
};

async function render() {
  const inputs = camp({ ...SMALL, scheduleId: SCHEDULE });
  // Bunk 1 swims in Period 1, so there is something to lock.
  const { Id: id } = inputs.activities[0];
  const swim = { kind: "A", id, name: "Swim", gone: false };
  getInputs.mockResolvedValue({
    ...inputs,
    days: inputs.days.map((day) => ({
      ...day,
      items: [...day.items, swim],
      rows: ["1,2,,", "1,,,"]
    })),
    published: {
      id: "a0S000000000009AAA",
      publishedAt: "2026-10-18T14:04:00.000Z",
      publishedBy: "Pat",
      origin: "Generated"
    }
  });
  getVersions.mockResolvedValue([VERSION]);
  const element = createElement("c-generated-schedule", {
    is: GeneratedSchedule
  });
  element.terms = buildTerms([
    { term: "Group", singular: "Bunk", plural: "Bunks", isCustom: true }
  ]);
  element.setup = SETUP;
  document.body.appendChild(element);
  await flush();
  return element;
}

const inMenu = (menu, id) => `[data-id="${menu}-menu"] [data-id="${id}"]`;
const PUBLISH = '[data-id="menu"]';

// What the old bar had: where it is on the new one. "‹ Roots" is the one that left it: Roots is in
// the side menu, open on every screen.
const WHERE = {
  "the program": '[data-id="program"]',
  "the week (its ‹ › too)": '[data-id="week"]',
  "Edit: Undo": inMenu("edit", "undo"),
  "Edit: Redo": inMenu("edit", "redo"),
  "Edit: Copy": inMenu("edit", "copy"),
  "Edit: Paste": inMenu("edit", "paste"),
  "Edit: Lock": '[data-id="edit-menu"] [data-value^="lock:"]',
  "Edit: Rainy day, now in Build": inMenu("build", "rainy-day"),
  "Build: Rebuild": inMenu("build", "build-Rebuild"),
  "Build: Try another": inMenu("build", "build-TryAnother"),
  "Build: Fill the open cells": inMenu("build", "build-FillOpen"),
  "Build: Option 1": inMenu("build", "build-Option:1"),
  "Build: Start over": inMenu("build", "build-StartOver"),
  "Daily View": '.bar [data-view="day"]',
  "Group View": '.bar [data-view="group"]',
  "Activity View": '.bar [data-view="activity"]',
  "the days": '.bar [data-id="day-pills"] button',
  "the counter and its Why list, now in Build": `${inMenu("build", "why")} c-week-checks`,
  "messages, now on the bar": '.bar [data-id="messages"]',
  "Excel, now in Publish": `${PUBLISH} [data-id="export"]`,
  "Print, now in Publish": `${PUBLISH} [data-id="print"]`,
  "Versions, now in Publish": `${PUBLISH} [data-id="versions-row"]`,
  Publish: `${PUBLISH} [data-id="publish"]`,
  "Published: when it was": `${PUBLISH} [data-id="published"]`,
  "Published: Unpublish": `${PUBLISH} [data-id="unpublish"]`
};

describe("the schedule's bar", () => {
  afterEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
    jest.resetAllMocks();
  });

  it("has every control the old one had", async () => {
    const element = await render();
    const lost = Object.keys(WHERE).filter(
      (control) => find(element, WHERE[control]) === null
    );
    expect(lost).toEqual([]);
  });

  it("chooses the bunk in the days' place in Group View", async () => {
    const element = await render();
    find(element, '[data-view="group"]').click();
    await flush();
    expect(
      find(element, '.bar-choice [data-id="group-picker"]').options
    ).toHaveLength(2);
  });

  it("Versions keeps all it did: Restore, Rename, Delete, Save, Apply and Copy", async () => {
    const element = await render();
    const list = (await openVersions(element)).shadowRoot;
    const missing = [
      '[data-action="open"]',
      '[data-action="rename"]',
      '[data-action="delete"]',
      '[data-id="save-button"]',
      '[data-id="apply-weeks"]',
      '[data-id="copy-weeks"]'
    ].filter((selector) => list.querySelector(selector) === null);
    expect(missing).toEqual([]);
  });

  // Greg 2026-12-25: "let's pull edit out to be it's own menu".
  it("Build and Edit are two menus, each row directly in its own", async () => {
    const element = await render();
    expect(find(element, '[data-id="build-menu"]').label).toBe("Build");
    expect(find(element, '[data-id="edit-menu"]').label).toBe("Edit");
    expect(find(element, '[data-id="edit-menu"] c-rail-sub')).toBeNull();
  });
});
