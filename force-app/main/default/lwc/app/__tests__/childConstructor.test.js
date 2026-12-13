/*
 * A part that can't even be made (its constructor throws) is made while the page draws, so LWC
 * counts it as the page failing and empties the page. The tab's line still says it, naming the
 * part, with one code, and the page can be opened again once (CORE-6.23). Its own file: the menu is
 * replaced for the whole file. Synthetic data only.
 */
import getCamps from "@salesforce/apex/SeasonSetupController.getCamps";
import { flush } from "test-support/flush";

/** Several flushes in a row: what a page opened again does, and anything after it, is done. */
const settle = (times) =>
  Array.from({ length: times }).reduce(
    (done) => done.then(() => flush()),
    Promise.resolve()
  );
import {
  openAgain,
  page,
  partCodes,
  renderTab,
  said,
  spoken
} from "./data/page";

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
jest.mock("@salesforce/apex/TermsGate.state", () => apex(), {
  virtual: true
});
// The screen menu, made to throw as it is made.
jest.mock("c/menu", () => {
  const { LightningElement } = require("lwc");
  return {
    __esModule: true,
    default: class extends LightningElement {
      constructor() {
        super();
        throw new Error("The menu couldn't be made.");
      }
    }
  };
});

describe("c-app: a part whose constructor throws", () => {
  let consoleError;
  beforeEach(() => {
    consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
    consoleError.mockRestore();
    jest.clearAllMocks();
  });

  // CORE-6.23
  it("is said on the tab's line with one code, although the page that makes it goes", async () => {
    const element = await renderTab();
    expect(spoken(said(element))).toEqual({
      part: "The menu",
      next: "Try again",
      code: expect.any(String)
    });
    expect(partCodes()).toHaveLength(1);
    expect(partCodes()[0].detail).toContain("The menu couldn't be made.");
    expect(page(element).isDrawn()).toBe(false);
    // Open again makes a second page (it reads the camps again), which fails the same way: the
    // line now says to reload, with a second code and nothing to press.
    openAgain(element).click();
    await settle(4);
    expect(getCamps).toHaveBeenCalledTimes(2);
    expect(spoken(said(element)).next).toBe("Reload the page");
    expect(partCodes()).toHaveLength(2);
    expect(openAgain(element)).toBeNull();
    expect(page(element).isDrawn()).toBe(false);
  });
});
