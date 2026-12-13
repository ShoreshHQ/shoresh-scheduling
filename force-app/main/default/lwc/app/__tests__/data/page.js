/*
 * The Shoresh Scheduling tab, opened on a made-up camp's Activities screen, for the boundary's tests. The
 * Apex the page reads at the start is mocked by each test file (jest.mock must be in the file).
 * Synthetic data only.
 */
import { createElement } from "lwc";
import App from "c/app";
import * as navigation from "lightning/navigation";
import getCamps from "@salesforce/apex/SeasonSetupController.getCamps";
import getSeasons from "@salesforce/apex/SeasonSetupController.getSeasons";
import getLabels from "@salesforce/apex/SeasonSetupController.getLabels";
import getSeasonSetup from "@salesforce/apex/SeasonSetupController.getSeasonSetupInCamp";
import keepFromScreen from "@salesforce/apex/ErrorCodes.keepFromScreen";
import termsState from "@salesforce/apex/TermsGate.state";
import { nsRecord } from "test-support/namespace";
import { flush } from "test-support/flush";
import { TERMS_VERSION } from "c/termsText";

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

/** The Shoresh Scheduling tab (c-app), on the Activities screen. */
export async function renderTab() {
  getLabels.mockResolvedValue(nsRecord(LABELS));
  getCamps.mockResolvedValue(nsRecord([CAMP]));
  getSeasons.mockResolvedValue(nsRecord([SEASON]));
  getSeasonSetup.mockResolvedValue(nsRecord(SETUP));
  keepFromScreen.mockResolvedValue(true);
  // The camp has accepted Shoresh's terms (CORE-6.34; the gate's own tests are in termsGate).
  termsState.mockResolvedValue({ version: TERMS_VERSION, accepted: true });
  const element = createElement("c-app", { is: App });
  document.body.appendChild(element);
  navigation.CurrentPageReference.emit({
    type: "standard__navItemPage",
    state: { c__preview: "activities" }
  });
  await flush();
  await flush();
  return element;
}

/** The page inside the tab, and something in it. */
export const page = (element) =>
  element.shadowRoot.querySelector("c-camp-setup");
export const inPage = (element, selector) => {
  const shown = page(element);
  return shown ? shown.shadowRoot.querySelector(selector) : null;
};

/** The tab's own line (a part that stopped working), or null. */
export function said(element) {
  const line = element.shadowRoot.querySelector('[data-id="error"]');
  return line ? line.textContent : null;
}

/**
 * The codes kept for a part that stopped working: their detail names the components it was in.
 * (Other screens on the page load on their own, and one meeting this bare data keeps its own.)
 */
export const partCodes = () =>
  keepFromScreen.mock.calls
    .map(([kept]) => kept)
    .filter((kept) => kept.detail.includes("c-app"));

/**
 * "<Part> stopped working. Try again. For support: K7Q-4MX." -> its part, what to do ("Try
 * again" or "Reload the page") and code (null when said without one).
 */
export function spoken(text) {
  const found =
    /^(.+) stopped working\. (Try again|Reload the page)\.(?: For support: ([A-Z0-9]{3}-[A-Z0-9]{3})\.)?$/.exec(
      text || ""
    );
  return found
    ? { part: found[1], next: found[2], code: found[3] || null }
    : null;
}

/** The line's own controls: Open again and Close (null when not shown). */
export const openAgain = (element) =>
  element.shadowRoot.querySelector('[data-id="open-again"]');
export const closeButton = (element) =>
  element.shadowRoot.querySelector('[data-id="error-close"]');
