/*
 * A part that can't even be made (its constructor throws) is made while the page draws, so LWC
 * counts it as the page failing and empties the page. The tab's line still says it, naming the
 * part, with one code, and the page is opened again once (CORE-6.23). Its own file: the menu is
 * replaced for the whole file. Synthetic data only.
 */
import getCamps from "@salesforce/apex/SeasonSetupController.getCamps";
import { flush } from "shoresh-jest/flush";
import { page, partCodes, renderTab, said, spoken } from "./data/page";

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
// The screen menu, made to throw as it is made.
jest.mock("c/shoreshMenu", () => {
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

describe("c-shoresh-app: a part whose constructor throws", () => {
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
    await flush();
    // The page was opened again once (a second page reads the camps), and failed the same way.
    expect(getCamps).toHaveBeenCalledTimes(2);
    expect(spoken(said(element))).toEqual({
      part: "The menu",
      code: expect.any(String)
    });
    // Opened again once, it fails the same way: still one problem, one code, the line kept.
    expect(partCodes()).toHaveLength(1);
    expect(partCodes()[0].detail).toContain("The menu couldn't be made.");
    expect(page(element)).not.toBeNull();
    expect(page(element).isDrawn()).toBe(false);
  });
});
