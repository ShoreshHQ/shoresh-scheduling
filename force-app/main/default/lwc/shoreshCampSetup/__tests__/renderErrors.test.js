/*
 * A part of the Shoresh page that fails while it is drawn (CORE-6.22): the page says Shoresh's
 * sentence with a support code, keeps the detail under that code, and the rest stays usable.
 * The part that fails here is the screen menu (c-shoresh-menu), made to throw as a bug would:
 * while drawing (a getter its template reads) or just after (renderedCallback). Synthetic data
 * only.
 */
import { createElement } from "lwc";
import ShoreshCampSetup from "c/shoreshCampSetup";
import ShoreshMenu from "c/shoreshMenu";
import * as navigation from "lightning/navigation";
import getCamps from "@salesforce/apex/SeasonSetupController.getCamps";
import getSeasons from "@salesforce/apex/SeasonSetupController.getSeasons";
import getLabels from "@salesforce/apex/SeasonSetupController.getLabels";
import getSeasonSetup from "@salesforce/apex/SeasonSetupController.getSeasonSetupInCamp";
import keepFromScreen from "@salesforce/apex/ErrorCodes.keepFromScreen";
import { nsRecord } from "shoresh-jest/namespace";
import { flush } from "shoresh-jest/flush";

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
jest.mock("@salesforce/apex/ErrorCodes.keepFromScreen", () => apex(), {
  virtual: true
});

// How the menu breaks in the next render: "draw" (its template's getter throws) or "after" (its
// renderedCallback throws once). Set before the page is made; null draws it normally.
let breaking = null;
const view = Object.getOwnPropertyDescriptor(ShoreshMenu.prototype, "view");
Object.defineProperty(ShoreshMenu.prototype, "view", {
  configurable: true,
  get() {
    if (breaking === "draw") {
      throw new TypeError("Cannot read properties of undefined (reading 'x')");
    }
    return view.get.call(this);
  }
});
ShoreshMenu.prototype.renderedCallback = function renderedCallback() {
  if (breaking === "after") {
    breaking = null;
    throw new Error("The menu broke after drawing.");
  }
};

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

/** The Shoresh page, opened on the Activities screen. */
async function render() {
  getLabels.mockResolvedValue(nsRecord(LABELS));
  getCamps.mockResolvedValue(nsRecord([CAMP]));
  getSeasons.mockResolvedValue(nsRecord([SEASON]));
  getSeasonSetup.mockResolvedValue(nsRecord(SETUP));
  keepFromScreen.mockResolvedValue(true);
  const element = createElement("c-shoresh-camp-setup", {
    is: ShoreshCampSetup
  });
  document.body.appendChild(element);
  navigation.CurrentPageReference.emit({
    type: "standard__navItemPage",
    state: { c__preview: "activities" }
  });
  await flush();
  await flush();
  return element;
}

const q = (element, selector) => element.shadowRoot.querySelector(selector);
const shown = (element) => {
  const line = q(element, '[data-id="error"]');
  return line ? line.textContent : null;
};
// Codes kept for a part that failed while drawn: their detail names the page's components. (Other
// screens on the page load on their own, and one meeting this test's bare data keeps its own.)
const drawCodes = () =>
  keepFromScreen.mock.calls
    .map(([kept]) => kept)
    .filter((kept) => kept.detail.includes("c-shoresh-camp-setup"));
const SAID =
  /^Part of this screen couldn't be shown\. Try again\. For support: ([A-Z0-9]{3}-[A-Z0-9]{3})\.$/;

describe("c-shoresh-camp-setup: a part that fails while it is drawn", () => {
  let consoleError;
  beforeEach(() => {
    // The page says the code and its detail in the console too (shoreshErrors supportCode).
    consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    breaking = null;
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
    consoleError.mockRestore();
    jest.clearAllMocks();
  });

  // CORE-6.22
  it("a getter that throws while drawing: Shoresh's sentence with a support code, its detail kept, never a raw error", async () => {
    breaking = "draw";
    const element = await render();
    const said = shown(element);
    expect(said).toMatch(SAID);
    const code = said.match(SAID)[1];
    // One problem, one code, although the menu fails again each time the page redraws.
    expect(drawCodes()).toHaveLength(1);
    const { code: kept, detail } = drawCodes()[0];
    expect(kept).toBe(code);
    // The detail names the error and which components it was drawn in, for support.
    expect(detail).toContain("Cannot read properties of undefined");
    expect(detail).toContain("c-shoresh-menu");
    expect(detail).toContain("c-shoresh-camp-setup");
    // Only the menu went; the screen beside it is drawn and usable.
    expect(q(element, "c-shoresh-menu").shadowRoot.childNodes.length).toBe(0);
    const table = q(element, 'c-shoresh-editable-table[data-id="activities"]');
    expect(table).not.toBeNull();
    // Close puts it away for good: the menu failing again as the page redraws is not said again.
    q(element, '[data-id="error-close"]').click();
    await flush();
    expect(shown(element)).toBeNull();
    expect(drawCodes()).toHaveLength(1);
  });

  // CORE-6.22
  it("a lifecycle hook that throws after drawing is said the same way, once, and the page stays", async () => {
    breaking = "after";
    const element = await render();
    expect(shown(element)).toMatch(SAID);
    expect(drawCodes()).toHaveLength(1);
    expect(drawCodes()[0].detail).toContain("The menu broke after drawing.");
    expect(
      q(element, 'c-shoresh-editable-table[data-id="activities"]')
    ).not.toBeNull();
  });

  // CORE-6.22
  it("with nothing failing, nothing is said and nothing is kept", async () => {
    const element = await render();
    expect(shown(element)).toBeNull();
    expect(drawCodes()).toEqual([]);
    expect(
      q(element, "c-shoresh-menu").shadowRoot.childNodes.length
    ).toBeGreaterThan(0);
  });
});
