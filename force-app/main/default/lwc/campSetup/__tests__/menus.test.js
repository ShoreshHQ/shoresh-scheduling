/*
 * The Shoresh page's season menu, checked open: a screen-reader user hears a menu of items (New
 * season, Copy, Bring back, the archived seasons in their own group), never loose items (the
 * structure rules of jest/sa11y-setup.js). Synthetic data only.
 */
import { createElement } from "lwc";
import CampSetup from "c/campSetup";
import * as navigation from "lightning/navigation";
import getCamps from "@salesforce/apex/SeasonSetupController.getCamps";
import getSeasons from "@salesforce/apex/SeasonSetupController.getSeasons";
import getLabels from "@salesforce/apex/SeasonSetupController.getLabels";
import getSeasonSetup from "@salesforce/apex/SeasonSetupController.getSeasonSetupInCamp";
import { nsRecord } from "test-support/namespace";
import { flush } from "test-support/flush";

const apex = () => ({ default: jest.fn() });
jest.mock("@salesforce/apex/SeasonSetupController.getCamps", () => apex(), {
  virtual: true
});
jest.mock("@salesforce/apex/SeasonSetupController.getSeasons", () => apex(), {
  virtual: true
});
jest.mock("@salesforce/apex/SeasonSetupController.getLabels", () => apex(), {
  virtual: true
});
jest.mock(
  "@salesforce/apex/SeasonSetupController.getSeasonSetupInCamp",
  () => apex(),
  { virtual: true }
);

const LABELS = [
  { term: "Group", singular: "Bunk", plural: "Bunks", isCustom: true }
];
const CAMP = { Id: "c1", Name: "Camp Tamarack" };
const SEASON = {
  Id: "s1",
  Name: "Summer 2027",
  StartDate__c: "2027-06-28",
  EndDate__c: "2027-08-06",
  Camp__c: "c1"
};
// Summer 2026 is archived, and is the season open: Bring back and the Archived group both show.
const ARCHIVED = {
  ...SEASON,
  Id: "s0",
  Name: "Summer 2026",
  Archived__c: true
};
const SETUP = {
  season: SEASON,
  weeks: [
    {
      Id: "w1",
      Name: "Week 1",
      StartDate__c: "2027-06-28",
      EndDate__c: "2027-07-02"
    }
  ],
  programs: [
    {
      program: { Id: "p1", Name: "Main", Monday__c: true },
      timeBlocks: [],
      divisions: []
    }
  ],
  locations: [],
  activities: [{ Id: "a1", Name: "Archery" }],
  labels: LABELS
};

/** The Shoresh page on the archived season. */
async function render() {
  getLabels.mockResolvedValue(nsRecord(LABELS));
  getCamps.mockResolvedValue(nsRecord([CAMP]));
  getSeasons.mockResolvedValue(nsRecord([SEASON, ARCHIVED]));
  getSeasonSetup.mockResolvedValue(nsRecord({ ...SETUP, season: ARCHIVED }));
  const element = createElement("c-camp-setup", {
    is: CampSetup
  });
  document.body.appendChild(element);
  navigation.CurrentPageReference.emit({
    type: "standard__navItemPage",
    state: { c__camp: "c1", c__season: "s0", c__preview: "activities" }
  });
  await flush();
  await flush();
  return element;
}

const q = (element, selector) => element.shadowRoot.querySelector(selector);

describe("c-camp-setup: the season menu, open", () => {
  afterEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
    jest.clearAllMocks();
  });

  it("is a menu of items, the archived seasons a group of items in it", async () => {
    const element = await render();
    const pop = q(element, '[data-id="season-menu"]');
    pop.shadowRoot.querySelector('[data-id="button"]').click();
    await flush();
    const list = pop.shadowRoot.querySelector('[data-id="pop"]');
    expect(list.hidden).toBe(false);
    // The menu is its rows' own box inside the drawn one (c/railPop).
    expect(list.querySelector('[data-id="rows"]').getAttribute("role")).toBe(
      "menu"
    );
    // axe passes a menu with nothing in it: its items are counted here.
    expect(pop.querySelectorAll('[role="menuitem"]').length).toBeGreaterThan(2);
    expect(q(element, '[data-id="bring-back-season"]')).not.toBeNull();
    expect(
      q(element, '[data-id="archived-seasons"] [role="menuitem"]')
    ).not.toBeNull();
    // The structure rules alone (jest/sa11y-setup.js says why): sa11y's whole check over this
    // page is in Camp Setup's own tests.
    await expect(pop).toHaveAccessibleStructure();
  });
});
