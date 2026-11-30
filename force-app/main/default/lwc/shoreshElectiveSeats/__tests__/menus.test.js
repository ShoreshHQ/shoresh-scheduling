/**
 * Elective seats' menus, each checked open: a screen-reader user hears a menu of items, never
 * loose items (the structure rules jest/sa11y-setup.js adds to toBeAccessible). Synthetic data only.
 */
import { createElement } from "lwc";
import ShoreshElectiveSeats from "c/shoreshElectiveSeats";
import seatsSetup from "@salesforce/apex/ElectiveSeatsController.seatsSetup";
import openRun from "@salesforce/apex/ElectiveSeatsController.openRun";
import { buildTerms } from "c/shoreshTerms";
import { nsRecord } from "shoresh-jest/namespace";
import { assignedView } from "./data/run";
import { finalView } from "./data/download";
import { flush } from "shoresh-jest/flush";

const apex = () => ({ default: jest.fn() });
jest.mock("@salesforce/apex/ElectiveSeatsController.seatsSetup", () => apex(), {
  virtual: true
});
jest.mock("@salesforce/apex/ElectiveSeatsController.openRun", () => apex(), {
  virtual: true
});

const SETUP = {
  season: { Id: "se1", Name: "Summer 2027", Camp__c: "ca1" },
  weeks: [{ Id: "w1", Name: "Week 1" }],
  programs: [{ program: { Id: "p1", Name: "Main" }, divisions: [] }],
  schedules: [
    {
      Id: "s1",
      Program__c: "p1",
      Week__c: "w1",
      Status__c: "Draft",
      Origin__c: "Manual"
    }
  ],
  electives: {
    sets: [{ Id: "e1", Name: "Chugim" }],
    offerings: [],
    linkedChoices: []
  },
  activities: [],
  labels: []
};

const $ = (element, selector) => element.shadowRoot.querySelector(selector);

async function render(view) {
  seatsSetup.mockResolvedValue({ runs: [view.run] });
  openRun.mockResolvedValue(view);
  const element = createElement("c-shoresh-elective-seats", {
    is: ShoreshElectiveSeats
  });
  element.terms = buildTerms([
    { term: "Group", singular: "Bunk", plural: "Bunks", isCustom: true },
    {
      term: "ElectiveSet",
      singular: "Elective set",
      plural: "Elective sets",
      isCustom: false
    }
  ]);
  element.setup = nsRecord(SETUP);
  document.body.appendChild(element);
  await flush();
  return element;
}

/**
 * Opens a rail menu (c-shoresh-rail-pop) and checks it is open as a menu with items in it: axe
 * passes a menu with nothing in it, so a check of an empty menu would prove nothing.
 */
async function open(pop) {
  pop.shadowRoot.querySelector('[data-id="button"]').click();
  await flush();
  const list = pop.shadowRoot.querySelector('[data-id="pop"]');
  expect(list.hidden).toBe(false);
  expect(list.getAttribute("role")).toBe("menu");
  expect(pop.querySelectorAll('[role^="menuitem"]').length).toBeGreaterThan(0);
}

afterEach(() => {
  while (document.body.firstChild)
    document.body.removeChild(document.body.firstChild);
  jest.clearAllMocks();
});

describe("Elective seats' menus, open", () => {
  it("Build, and the run's own menu with its note, are menus of items", async () => {
    const element = await render(assignedView({ scheduleChanged: true }));
    await open($(element, 'c-shoresh-rail-pop[data-id="build-menu"]'));
    await expect(element).toBeAccessible();
    await open($(element, 'c-shoresh-rail-pop[data-id="state"]'));
    expect($(element, '[data-id="state-note"]')).not.toBeNull();
    await expect(element).toBeAccessible();
  });

  it("a camper's Move to… is a menu of items inside the roster's list", async () => {
    const element = await render(assignedView());
    $(element, 'button[data-cell="2027-07-05|b1|d1|o1"]').click();
    await flush();
    await open(
      element.shadowRoot.querySelectorAll("c-shoresh-rail-pop.move")[1]
    );
    await expect(element).toBeAccessible();
  });

  it("a final run's Download is a menu of items", async () => {
    const element = await render(finalView());
    await open($(element, 'c-shoresh-rail-pop[data-id="download"]'));
    await expect(element).toBeAccessible();
  });
});
