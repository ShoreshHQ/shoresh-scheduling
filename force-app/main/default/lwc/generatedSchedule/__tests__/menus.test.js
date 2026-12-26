/**
 * The Generated Schedule screen's rail menus, each checked open: Build (with its option group of
 * radio items) and the shared week editor's Edit (Undo, Redo, Copy, Paste). A screen-reader
 * user hears a menu of items, never loose items (the structure rules jest/sa11y-setup.js adds to
 * toBeAccessible). Synthetic data only.
 */
import { createElement } from "lwc";
import GeneratedSchedule from "c/generatedSchedule";
import { find } from "test-support/week-editor";
import getInputs from "@salesforce/apex/GeneratedScheduleController.getInputs";
import { buildTerms } from "c/terms";
import { nsRecord } from "test-support/namespace";
import { PROGRAM, SCHEDULE, SMALL, WEEK, camp } from "./data/camp";
import { flush } from "test-support/flush";

jest.mock(
  "@salesforce/apex/GeneratedScheduleController.getInputs",
  () => ({ default: jest.fn() }),
  { virtual: true }
);

const SETUP = nsRecord({
  season: { Id: "a0Z000000000001AAA", Name: "Summer 2026" },
  weeks: [{ Id: WEEK, Name: "Week 1" }],
  programs: [
    {
      program: { Id: PROGRAM, Name: "Main", Monday__c: true },
      divisions: [
        {
          division: { Id: "a0D000000000001AAA", Name: "Juniors" },
          groups: [{ Id: "a0G000000000001AAA" }]
        }
      ],
      timeBlocks: [{ Id: "a0B000000000001AAA", Name: "Period 1" }]
    }
  ],
  activities: [{ Id: "a0A000000000001AAA", Name: "Swim" }],
  locations: []
});

/** A saved week: Bunk 1 swims in Period 1 both days. */
function savedWeek() {
  const inputs = camp({ ...SMALL, scheduleId: SCHEDULE });
  const swim = {
    kind: "A",
    id: inputs.activities[0].Id,
    name: "Swim",
    gone: false
  };
  inputs.days = inputs.days.map((day) => ({
    ...day,
    items: [...day.items, swim],
    rows: ["1,2,,", "1,,,"]
  }));
  return inputs;
}

async function render() {
  getInputs.mockResolvedValue(savedWeek());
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

/**
 * Opens a rail menu (c-rail-pop) and checks it is open as a menu with items in it: axe
 * passes a menu with nothing in it, so a check of an empty menu would prove nothing.
 */
async function open(pop) {
  pop.shadowRoot.querySelector('[data-id="button"]').click();
  await flush();
  const list = pop.shadowRoot.querySelector('[data-id="pop"]');
  expect(list.hidden).toBe(false);
  // The menu is its rows' own box inside the drawn one (c/railPop), so a box beside it is never inside.
  expect(list.querySelector('[data-id="rows"]').getAttribute("role")).toBe(
    "menu"
  );
  expect(pop.querySelectorAll('[role^="menuitem"]').length).toBeGreaterThan(0);
}

afterEach(() => {
  while (document.body.firstChild) {
    document.body.removeChild(document.body.firstChild);
  }
  jest.resetAllMocks();
});

describe("the Generated Schedule screen's menus, open", () => {
  it("Build is a menu of items, its options a group of radio items", async () => {
    const element = await render();
    await open(find(element, '[data-id="build-menu"]'));
    expect(
      find(element, '[data-id="build-menu"] [role="menuitemradio"]')
    ).not.toBeNull();
    await expect(element).toBeAccessible();
  });

  it("the week editor's Edit is a menu of items", async () => {
    const element = await render();
    await open(find(element, '[data-id="edit-menu"]'));
    expect(find(element, '[data-id="undo"]').getAttribute("role")).toBe(
      "menuitem"
    );
    await expect(element).toBeAccessible();
  });
});
