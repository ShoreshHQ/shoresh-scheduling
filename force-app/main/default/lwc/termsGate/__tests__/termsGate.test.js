/*
 * Shoresh's terms on the Shoresh Scheduling tab (c-app), before anything else opens
 * (docs/protocol/core.md CORE-6.34, CORE-6.37): a Salesforce admin reads the Terms of Use and the
 * AI Use Policy and accepts once for the camp; everyone else waits. The page itself is stood in
 * for (its own tests are campSetup's); TermsGate's Apex is mocked as the server answers.
 * Synthetic data only.
 */
import { createElement } from "lwc";
import App from "c/app";
import termsState from "@salesforce/apex/TermsGate.state";
import accept from "@salesforce/apex/TermsGate.accept";
import { TERMS_VERSION } from "c/termsText";
import { WAITING } from "c/termsGate";
import { flush } from "test-support/flush";

const apex = () => ({ default: jest.fn() });
jest.mock("@salesforce/apex/TermsGate.state", () => apex(), { virtual: true });
jest.mock("@salesforce/apex/TermsGate.accept", () => apex(), { virtual: true });
jest.mock("@salesforce/apex/ErrorCodes.keepFromScreen", () => apex(), {
  virtual: true
});
// The page, stood in for (jest/fixtures/lwc/pageFixture): what c-app asks of it, and nothing else.
jest.mock("c/campSetup", () => require("c/pageFixture"));

const CAMP = "Camp Tamarack (made up)";
const NOT_YET = {
  version: TERMS_VERSION,
  accepted: false,
  mayAccept: true,
  camp: CAMP
};
const ACCEPTED = {
  ...NOT_YET,
  accepted: true,
  mayAccept: false,
  acceptedVersion: TERMS_VERSION,
  acceptedBy: "Dana Admin",
  acceptedOn: "December 13, 2026"
};

async function openTab(state) {
  if (state instanceof Error || (state && state.body)) {
    termsState.mockRejectedValue(state);
  } else {
    termsState.mockResolvedValue(state);
  }
  const element = createElement("c-app", { is: App });
  document.body.appendChild(element);
  await flush();
  await flush();
  return element;
}

const $ = (element, selector) => element.shadowRoot.querySelector(selector);
const gate = (element) => $(element, '[data-id="terms-gate"]');
const inGate = (element, selector) => {
  const shown = gate(element);
  return shown ? shown.shadowRoot.querySelector(selector) : null;
};
const titles = (element) =>
  [...gate(element).shadowRoot.querySelectorAll("[data-id] ")]
    .filter(
      (n) => n.dataset.id === "terms-of-use" || n.dataset.id === "ai-policy"
    )
    .map((page) => page.shadowRoot.querySelector("h2").textContent.trim());
const text = (node) => node.textContent.replace(/\s+/g, " ").trim();

afterEach(() => {
  while (document.body.firstChild) document.body.firstChild.remove();
  jest.clearAllMocks();
});

// CORE-6.34
describe("before the camp accepts Shoresh's terms", () => {
  it("an admin sees the Terms of Use and the AI Use Policy in full, who is accepting, and one Accept; no page", async () => {
    const element = await openTab(NOT_YET);
    expect($(element, '[data-id="camp-setup"]')).toBeNull();
    expect(titles(element)).toEqual([
      "Shoresh Terms of Use",
      "Shoresh AI Use Policy"
    ]);
    const pages = gate(element).shadowRoot.querySelectorAll(
      "c-terms-page, herecomesthe-terms-page"
    );
    expect(pages).toHaveLength(2);
    expect(
      text(pages[0].shadowRoot.querySelector('[data-id="terms-page"]'))
    ).toMatch(/19\. Contact/);
    expect(text(inGate(element, '[data-id="accept-statement"]'))).toBe(
      `I'm 18 or older, and I can accept these terms for ${CAMP}.`
    );
    const buttons = gate(element).shadowRoot.querySelectorAll("button");
    expect(buttons).toHaveLength(1);
    expect(text(buttons[0])).toBe("Accept");
    expect(buttons[0].getAttribute("aria-describedby")).toBeTruthy();
    await expect(gate(element)).toBeAccessible();
  });

  it("Accept accepts the version read, once, and the page opens for the admin", async () => {
    const element = await openTab(NOT_YET);
    accept.mockResolvedValue(ACCEPTED);
    inGate(element, '[data-id="accept"]').click();
    await flush();
    await flush();
    expect(accept).toHaveBeenCalledTimes(1);
    expect(accept).toHaveBeenCalledWith({ versionRead: TERMS_VERSION });
    expect(gate(element)).toBeNull();
    expect($(element, '[data-id="camp-setup"]')).not.toBeNull();
  });

  it("a refused Accept says why, and the page stays closed", async () => {
    const element = await openTab(NOT_YET);
    accept.mockRejectedValue({
      body: {
        message: "Only a Salesforce admin can accept Shoresh's terms.",
        exceptionType: "System.AuraHandledException"
      }
    });
    inGate(element, '[data-id="accept"]').click();
    await flush();
    await flush();
    expect(text(inGate(element, '[data-id="refused"]'))).toBe(
      "Only a Salesforce admin can accept Shoresh's terms."
    );
    expect($(element, '[data-id="camp-setup"]')).toBeNull();
  });

  it("everyone else sees only that Shoresh waits for their admin: no terms, no Accept, no page", async () => {
    const element = await openTab({ ...NOT_YET, mayAccept: false });
    expect($(element, '[data-id="camp-setup"]')).toBeNull();
    expect(inGate(element, '[data-id="accept"]')).toBeNull();
    expect(inGate(element, '[data-id="terms-of-use"]')).toBeNull();
    const waiting = inGate(element, '[data-id="terms-waiting"]');
    const empty = waiting.querySelector(
      "c-empty-state, herecomesthe-empty-state"
    );
    expect(empty.title).toBe(WAITING);
    expect(WAITING).toBe(
      "Waiting for your Salesforce admin to accept Shoresh's terms."
    );
    await expect(gate(element)).toBeAccessible();
  });

  it("terms that can't be read are said, never shown as a page", async () => {
    const element = await openTab({
      body: {
        message:
          "Shoresh can't be used until a Salesforce admin accepts its terms in the Shoresh Scheduling tab.",
        exceptionType: "System.AuraHandledException"
      }
    });
    expect($(element, '[data-id="camp-setup"]')).toBeNull();
    expect(text(inGate(element, '[data-id="terms-problem"]'))).toBe(
      "Shoresh can't be used until a Salesforce admin accepts its terms in the Shoresh Scheduling tab."
    );
  });
});

// CORE-6.34, CORE-6.37
describe("once accepted, and when the terms change", () => {
  it("accepted, the page opens for everyone with no terms in the way", async () => {
    const element = await openTab(ACCEPTED);
    expect(gate(element)).toBeNull();
    expect($(element, '[data-id="camp-setup"]')).not.toBeNull();
  });

  it("a new version shows the terms again, though an older one was accepted", async () => {
    const element = await openTab({
      ...NOT_YET,
      acceptedVersion: "2026-01-01",
      acceptedBy: "Dana Admin",
      acceptedOn: "January 1, 2026"
    });
    expect($(element, '[data-id="camp-setup"]')).toBeNull();
    expect(inGate(element, '[data-id="accept"]')).not.toBeNull();
  });
});
