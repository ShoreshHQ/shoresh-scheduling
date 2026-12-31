/*
 * The menu folds to its icons on the schedule screens and opens full on setup screens (Greg,
 * 2026-12-30). The person's own fold or open holds on that screen only. Synthetic data only.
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

/** The Shoresh page, on a season, at the screen the address names. */
async function render() {
  getLabels.mockResolvedValue(nsRecord(LABELS));
  getCamps.mockResolvedValue(nsRecord([CAMP]));
  getSeasons.mockResolvedValue(nsRecord([SEASON]));
  getSeasonSetup.mockResolvedValue(nsRecord(SETUP));
  const element = createElement("c-camp-setup", { is: CampSetup });
  document.body.appendChild(element);
  navigation.CurrentPageReference.emit({
    type: "standard__navItemPage",
    state: { c__camp: "c1", c__season: "s1", c__preview: "activities" }
  });
  await flush();
  await flush();
  return element;
}

const menu = (element) => element.shadowRoot.querySelector('[data-id="menu"]');
const layout = (element) => element.shadowRoot.querySelector(".layout");

async function go(element, screen) {
  menu(element).dispatchEvent(
    new CustomEvent("navigate", { detail: { screen } })
  );
  await flush();
}

describe("c-camp-setup: the menu folds on the schedule screens", () => {
  afterEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
  });

  it("opens full on a setup screen, folded on a schedule screen, and full again back in setup", async () => {
    const element = await render();
    expect(menu(element).folded).toBe(false);
    expect(layout(element).classList).not.toContain("layout_folded");
    await go(element, "manualBuild");
    expect(menu(element).folded).toBe(true);
    expect(layout(element).classList).toContain("layout_folded");
    await go(element, "groups");
    expect(menu(element).folded).toBe(false);
  });

  it("keeps the person's own open on that screen, and folds again on the next schedule screen", async () => {
    const element = await render();
    await go(element, "generatedSchedule");
    menu(element).dispatchEvent(
      new CustomEvent("fold", { detail: { folded: false } })
    );
    await flush();
    expect(menu(element).folded).toBe(false);
    expect(layout(element).classList).not.toContain("layout_folded");
    await go(element, "manualBuild");
    expect(menu(element).folded).toBe(true);
  });

  it("forgets the person's fold once they leave: back on the screen, it opens as that screen does", async () => {
    const element = await render();
    await go(element, "manualBuild");
    menu(element).dispatchEvent(
      new CustomEvent("fold", { detail: { folded: false } })
    );
    await flush();
    await go(element, "groups");
    await go(element, "manualBuild");
    expect(menu(element).folded).toBe(true);
  });

  it("never folds on a narrow window, and folds once it is wide again", async () => {
    let change;
    // Only the page's narrow-window question answers "narrow"; any other is not.
    window.matchMedia = jest.fn((asked) => ({
      matches: asked.includes("max-width: 47.9375em"),
      addEventListener: (kind, listener) => {
        if (asked.includes("max-width: 47.9375em")) {
          change = listener;
        }
      },
      removeEventListener: jest.fn()
    }));
    try {
      const element = await render();
      await go(element, "manualBuild");
      expect(menu(element).folded).toBe(false);
      change({ matches: false });
      await flush();
      expect(menu(element).folded).toBe(true);
    } finally {
      delete window.matchMedia;
    }
  });

  it("comes back from New Season's Cancel to the menu as it was", async () => {
    const element = await render();
    await go(element, "manualBuild");
    menu(element).dispatchEvent(
      new CustomEvent("fold", { detail: { folded: false } })
    );
    await flush();
    element.shadowRoot
      .querySelector('[data-id="season-menu"]')
      .dispatchEvent(new CustomEvent("select", { detail: { value: "new" } }));
    await flush();
    [...element.shadowRoot.querySelectorAll("lightning-button")]
      .find((button) => button.label === "Cancel")
      .click();
    await flush();
    expect(menu(element).folded).toBe(false);
  });

  it("folds a setup screen's menu when the person asks", async () => {
    const element = await render();
    menu(element).dispatchEvent(
      new CustomEvent("fold", { detail: { folded: true } })
    );
    await flush();
    expect(menu(element).folded).toBe(true);
  });
});

describe("c-camp-setup: a schedule that can be updated to match setup", () => {
  afterEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
  });

  it("keeps the menu folded and still shows Update to Match Setup, so nothing moves mid-edit", async () => {
    const element = await render();
    await go(element, "manualBuild");
    const changed = jest.fn();
    menu(element).addEventListener("updatetomatch", changed);
    element.shadowRoot
      .querySelector('[data-setup-state="manualBuild"]')
      .dispatchEvent(
        new CustomEvent("setupstate", {
          detail: { changed: true, busy: false }
        })
      );
    await flush();
    expect(menu(element).folded).toBe(true);
    const update = menu(element).shadowRoot.querySelector(
      '[data-id="menu-update-to-match"]'
    );
    expect(update.getAttribute("aria-label")).toBe("Update to Match Setup");
    update.click();
    expect(changed).toHaveBeenCalled();
  });
});
