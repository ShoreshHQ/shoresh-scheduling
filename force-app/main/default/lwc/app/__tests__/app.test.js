/*
 * The Shoresh Scheduling tab (c-app) is the page's boundary (CORE-6.23): a part that stops working
 * (while made, drawn, after drawing, or in a click) is said in Shoresh's words, naming the part,
 * with a support code whose detail is kept; only that part goes, and the line outlives the page
 * itself. The parts are made to throw as a bug would. Synthetic data only.
 */
import Menu from "c/menu";
import EditableTable from "c/editableTable";
import CampSetup from "c/campSetup";
import { partName } from "c/app";
import keepFromScreen from "@salesforce/apex/ErrorCodes.keepFromScreen";
import { flush } from "test-support/flush";
import { createElement } from "lwc";
import App from "c/app";
import termsState from "@salesforce/apex/TermsGate.state";
import { TERMS_VERSION } from "c/termsText";

/** Several flushes in a row: what a page opened again does, and anything after it, is done. */
const settle = (times) =>
  Array.from({ length: times }).reduce(
    (done) => done.then(() => flush()),
    Promise.resolve()
  );
import {
  closeButton,
  inPage,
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

// How parts break in the next render. Set before the tab is made; empty draws them normally.
const breaking = {
  menuDraw: null, // the menu's getter throws this message while drawing
  frozen: false, // ...as a frozen error, which LWC can't mark with where it was thrown
  menuAfter: false, // the menu's renderedCallback throws once
  menuClick: false, // a click on a menu entry throws
  tables: false, // each table throws its own message while drawing
  page: null, // the page's own getter throws: "once", or "always" with new words each time
  pageClick: false // the page's own handler for the menu's navigate event throws
};
let pageThrows = 0;
function patchGetter(Ctor, name, wrap) {
  const real = Object.getOwnPropertyDescriptor(Ctor.prototype, name);
  Object.defineProperty(Ctor.prototype, name, {
    configurable: true,
    get() {
      return wrap.call(this, () => real.get.call(this));
    }
  });
}
patchGetter(Menu, "view", function view(real) {
  if (breaking.menuDraw) {
    const error = new TypeError(breaking.menuDraw);
    throw breaking.frozen ? Object.freeze(error) : error;
  }
  return real();
});
Menu.prototype.renderedCallback = function renderedCallback() {
  if (breaking.menuAfter) {
    breaking.menuAfter = false;
    throw new Error("The menu broke after drawing.");
  }
};
const realClick = Menu.prototype.handleClick;
Menu.prototype.handleClick = function handleClick(event) {
  if (breaking.menuClick) {
    throw new Error("The menu's click broke.");
  }
  return realClick.call(this, event);
};
// Each table its own message (its list), the same one each time it draws.
patchGetter(EditableTable, "sectionClass", function sectionClass(real) {
  if (breaking.tables) {
    throw new Error(`Table bug in ${this.getAttribute("data-id")}`);
  }
  return real();
});
patchGetter(CampSetup, "seasonName", function seasonName(real) {
  if (breaking.page === "once") {
    breaking.page = null;
    throw new TypeError("Cannot read properties of undefined (reading 'Name')");
  }
  if (breaking.page === "always") {
    pageThrows += 1;
    throw new TypeError(`Page bug ${pageThrows}`);
  }
  if (breaking.page === "limit") {
    // Salesforce's limit, as a server answer the page met while drawing (errors TOO_BIG).
    pageThrows += 1;
    const error = new Error(`Limit ${pageThrows}`);
    error.body = {
      exceptionType: "System.LimitException",
      message: "Too many SOQL queries: 101"
    };
    throw error;
  }
  return real();
});
const realNavigate = CampSetup.prototype.handleNavigate;
CampSetup.prototype.handleNavigate = function handleNavigate(event) {
  if (breaking.pageClick) {
    throw new Error("The page's handler broke.");
  }
  return realNavigate.call(this, event);
};

/** The menu asks the page for another screen (as a click on it does). */
async function chooseScreen(element, screen = "weeks") {
  inPage(element, "c-menu").dispatchEvent(
    new CustomEvent("navigate", { detail: { screen } })
  );
  await flush();
  await flush();
}
/** Where the cursor is: the element with focus inside the tab, or the page's. */
const focusedInTab = (element) => element.shadowRoot.activeElement;
const focusedInPage = (element) => page(element).shadowRoot.activeElement;

describe("c-app: a part of the page that stops working", () => {
  let consoleError;
  beforeEach(() => {
    // The page says each code and its detail in the console too (errors supportCode).
    consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    Object.assign(breaking, {
      menuDraw: null,
      frozen: false,
      menuAfter: false,
      menuClick: false,
      tables: false,
      page: null,
      pageClick: false
    });
    pageThrows = 0;
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
    consoleError.mockRestore();
    jest.clearAllMocks();
  });

  // CORE-6.23
  it("a getter that throws while drawing: the part named, a support code, its detail kept, and only it goes", async () => {
    breaking.menuDraw = "Cannot read properties of undefined (reading 'x')";
    const element = await renderTab();
    const line = spoken(said(element));
    expect(line).toEqual({
      part: "The menu",
      next: "Try again",
      code: expect.any(String)
    });
    // One problem, one code, although the menu fails again each time the page redraws.
    expect(partCodes()).toHaveLength(1);
    const { code, detail } = partCodes()[0];
    expect(code).toBe(line.code);
    expect(detail).toContain("Cannot read properties of undefined");
    expect(detail).toContain("c-menu");
    // Only the menu went: the page and its screen are drawn.
    expect(inPage(element, "c-menu").shadowRoot.childNodes).toHaveLength(0);
    expect(
      inPage(element, 'c-editable-table[data-id="activities"]')
    ).not.toBeNull();
    // While it is up, the screens' floating refusals are raised above it.
    const area = element.shadowRoot.querySelector('[data-id="page-area"]');
    expect(area.getAttribute("style")).toMatch(/--scheduler-float-lift: \d+px/);
    // Close puts it away, the lift with it, and the cursor goes to the screen's heading.
    expect(openAgain(element)).toBeNull();
    closeButton(element).click();
    await flush();
    expect(said(element)).toBeNull();
    expect(area.getAttribute("style") || "").not.toContain(
      "--scheduler-float-lift"
    );
    // (Here the screen's own component, which puts it on its heading.)
    expect(focusedInTab(element)).toBe(page(element));
    expect(focusedInPage(element)).not.toBeNull();
  });

  // CORE-6.23
  it("a lifecycle hook that throws after drawing is said the same way, once", async () => {
    breaking.menuAfter = true;
    const element = await renderTab();
    expect(spoken(said(element)).part).toBe("The menu");
    expect(partCodes()).toHaveLength(1);
    expect(partCodes()[0].detail).toContain("The menu broke after drawing.");
  });

  // CORE-6.23
  it("a click whose handler throws: LWC empties that part, and it is said as stopped working", async () => {
    const element = await renderTab();
    expect(said(element)).toBeNull();
    breaking.menuClick = true;
    // As a keyboard user does: the cursor on the entry, then Enter (a click).
    const entry = inPage(element, "c-menu").shadowRoot.querySelector(
      "a[data-item]"
    );
    entry.focus();
    expect(focusedInTab(element)).toBe(page(element));
    entry.click();
    await flush();
    // The cursor was on what went: it goes to the line, never to the page's top.
    expect(focusedInTab(element).dataset.id).toBe("error");
    expect(spoken(said(element)).part).toBe("The menu");
    expect(partCodes()).toHaveLength(1);
    expect(partCodes()[0].detail).toContain("The menu's click broke.");
    expect(page(element).shadowRoot.childNodes.length).toBeGreaterThan(0);
  });

  // CORE-6.23
  it("the page's own getter throwing: the line outlives the page, with Open again instead of Close", async () => {
    const element = await renderTab();
    const before = page(element);
    breaking.page = "once";
    // Another screen draws the page again, reading the season's name.
    await chooseScreen(element);
    expect(spoken(said(element))).toEqual({
      part: "This page",
      next: "Try again",
      code: expect.any(String)
    });
    expect(partCodes()).toHaveLength(1);
    expect(partCodes()[0].detail).toContain("c-camp-setup");
    expect(page(element).isDrawn()).toBe(false);
    // Never closed into a blank tab: Open again, with the cursor on it.
    expect(closeButton(element)).toBeNull();
    expect(focusedInTab(element)).toBe(openAgain(element));
    openAgain(element).click();
    await flush();
    await flush();
    // A new page, fresh, with its menu and screen, the cursor on its heading; the line gone.
    expect(page(element)).not.toBe(before);
    expect(page(element).isDrawn()).toBe(true);
    expect(said(element)).toBeNull();
    expect(inPage(element, "c-menu")).not.toBeNull();
    expect(focusedInPage(element).hasAttribute("data-heading")).toBe(true);
  });

  // CORE-6.23
  it("the page's own handler throwing: the page goes (what was typed and not saved with it), and opens again fresh", async () => {
    const element = await renderTab();
    const before = page(element);
    breaking.pageClick = true;
    await chooseScreen(element);
    breaking.pageClick = false;
    expect(spoken(said(element)).part).toBe("This page");
    expect(partCodes()).toHaveLength(1);
    expect(partCodes()[0].detail).toContain("The page's handler broke.");
    expect(page(element).isDrawn()).toBe(false);
    openAgain(element).click();
    await flush();
    await flush();
    expect(page(element)).not.toBe(before);
    expect(page(element).isDrawn()).toBe(true);
  });

  // CORE-6.23
  it("a page that fails every time it opens, in new words each time: opened again once, then the line says to reload", async () => {
    const element = await renderTab();
    breaking.page = "always";
    await chooseScreen(element);
    expect(spoken(said(element)).next).toBe("Try again");
    openAgain(element).click();
    await settle(10);
    // The second time: nothing left to try here but reloading. No Open again, no Close.
    const line = spoken(said(element));
    expect(line).toEqual({
      part: "This page",
      next: "Reload the page",
      code: expect.any(String)
    });
    expect(openAgain(element)).toBeNull();
    expect(closeButton(element)).toBeNull();
    expect(focusedInTab(element).dataset.id).toBe("error");
    expect(partCodes()).toHaveLength(2);
    // Nothing more happens by itself: no new page, no new code.
    await settle(10);
    expect(partCodes()).toHaveLength(2);
  });

  // CORE-6.23
  it("a part failing a new way every time it draws keeps at most twenty codes in one visit, then is said without one", async () => {
    breaking.menuDraw = "Menu bug 0";
    const element = await renderTab();
    // 24 more screens, the menu failing a new way on each.
    await Array.from({ length: 24 }, (_, i) => i + 1).reduce(
      (done, n) =>
        done.then(() => {
          breaking.menuDraw = `Menu bug ${n}`;
          return chooseScreen(element, n % 2 ? "weeks" : "activities");
        }),
      Promise.resolve()
    );
    const menuCodes = partCodes().filter((kept) =>
      kept.detail.includes("Menu bug")
    );
    expect(menuCodes).toHaveLength(20);
    expect(spoken(said(element))).toEqual({
      part: "The menu",
      next: "Try again",
      code: null
    });
  });

  // CORE-6.23
  it("a part failing away from the cursor leaves the cursor in the page", async () => {
    const element = await renderTab();
    breaking.menuDraw = "Elsewhere bug";
    // Another screen: the page puts the cursor on its heading as the menu fails to draw.
    await chooseScreen(element, "weeks");
    expect(spoken(said(element)).part).toBe("The menu");
    // The cursor stays where the page put it; the line doesn't take it.
    expect(focusedInTab(element) === page(element)).toBe(true);
    expect(focusedInPage(element).tagName).toBe("H2");
  });

  // CORE-6.23
  it("a page emptied again by Salesforce's limit says to reload before the limit's words", async () => {
    const element = await renderTab();
    breaking.page = "limit";
    await chooseScreen(element);
    openAgain(element).click();
    await settle(10);
    expect(said(element)).toMatch(
      /^This page stopped working\. Reload the page\. This camp is bigger than Salesforce lets Shoresh handle in one go/
    );
    expect(openAgain(element)).toBeNull();
    expect(closeButton(element)).toBeNull();
  });

  // CORE-6.23
  it("the same part failing again differently is a new problem: said again with a new code", async () => {
    breaking.menuDraw = "First bug";
    const element = await renderTab();
    const first = spoken(said(element));
    expect(first.part).toBe("The menu");
    const menuCodes = () =>
      partCodes().filter((kept) => kept.detail.includes("c-menu"));
    expect(menuCodes()).toHaveLength(1);
    // Another screen (as the menu itself would ask): the page hands the menu its new place, and
    // the menu draws again, failing another way.
    breaking.menuDraw = "Second bug";
    inPage(element, "c-menu").dispatchEvent(
      new CustomEvent("navigate", { detail: { screen: "weeks" } })
    );
    await flush();
    expect(menuCodes()).toHaveLength(2);
    expect(menuCodes()[1].detail).toContain("Second bug");
    const second = spoken(said(element));
    expect(second.part).toBe("The menu");
    expect(second.code).not.toBe(first.code);
    // The first problem again, once the line said another: a problem of its own again.
    breaking.menuDraw = "First bug";
    await chooseScreen(element, "activities");
    expect(menuCodes()).toHaveLength(3);
    expect(spoken(said(element)).code).not.toBe(second.code);
  });

  // CORE-6.23
  it("frozen errors, which carry no place, are still told apart by their words", async () => {
    breaking.menuDraw = "First bug";
    breaking.frozen = true;
    const element = await renderTab();
    const first = spoken(said(element));
    expect(first.part).toBe("Part of this screen");
    // No components named in their detail: found by their words.
    const bugCodes = () =>
      keepFromScreen.mock.calls
        .map(([kept]) => kept)
        .filter((kept) => /(First|Second) bug/.test(kept.detail));
    expect(bugCodes()).toHaveLength(1);
    breaking.menuDraw = "Second bug";
    inPage(element, "c-menu").dispatchEvent(
      new CustomEvent("navigate", { detail: { screen: "weeks" } })
    );
    await flush();
    expect(bugCodes()).toHaveLength(2);
    expect(spoken(said(element)).code).not.toBe(first.code);
  });

  // CORE-6.23
  it("several tables failing each in its own way are each kept with a code, none silenced", async () => {
    breaking.tables = true;
    const element = await renderTab();
    const lists = [
      ...page(element).shadowRoot.querySelectorAll("c-editable-table")
    ].map((table) => table.dataset.id);
    expect(new Set(lists).size).toBeGreaterThan(1);
    const tableCodes = partCodes().filter((kept) =>
      kept.detail.includes("Table bug")
    );
    // Every list's failure is kept, each under its own code: none hides another.
    new Set(lists).forEach((list) =>
      expect(
        tableCodes.some((kept) => kept.detail.includes(`Table bug in ${list} `))
      ).toBe(true)
    );
    expect(new Set(tableCodes.map((kept) => kept.code)).size).toBe(
      tableCodes.length
    );
    expect(spoken(said(element)).part).toBe("A table");
  });

  // CORE-6.23
  it("with nothing failing, nothing is said and nothing is kept", async () => {
    const element = await renderTab();
    expect(said(element)).toBeNull();
    expect(partCodes()).toEqual([]);
    expect(keepFromScreen).not.toHaveBeenCalledWith(
      expect.objectContaining({
        detail: expect.stringContaining("c-app")
      })
    );
  });
});

describe("c-app: the part's name", () => {
  const thrownIn = (...tags) => {
    const error = new Error("bug");
    error.wcStack = tags.map((tag) => `<${tag}>`).join("\n\t");
    return error;
  };

  // CORE-6.23
  it("is the innermost part with a plain name, the page only when it threw itself, else a part of the screen", () => {
    const onPage = ["c-app", "c-camp-setup"];
    expect(partName(thrownIn(...onPage))).toBe("This page");
    expect(partName(thrownIn(...onPage, "c-menu"))).toBe("The menu");
    expect(
      partName(
        thrownIn(...onPage, "c-program", "c-editable-table", "c-saved-mark")
      )
    ).toBe("A table");
    expect(
      partName(thrownIn(...onPage, "c-generated-schedule", "c-week-editor"))
    ).toBe("The schedule grid");
    expect(partName(thrownIn(...onPage, "c-saved-mark"))).toBe(
      "Part of this screen"
    );
    // A frozen error carries no components.
    expect(partName(Object.freeze(new Error("bug")))).toBe(
      "Part of this screen"
    );
  });
});

describe("c-app: the line's place", () => {
  // CORE-6.23
  it("raises the screens' floating refusals above the tab's line while it is up", () => {
    const css = (name) =>
      require("fs").readFileSync(
        `${__dirname}/../../${name}/${name}.css`,
        "utf8"
      );
    expect(css("tokens")).toMatch(
      /\.scheduler-refusal_float \{[^}]*bottom: calc\(\s*var\(--scheduler-space-page-margin\) \+ var\(--scheduler-float-lift, 0px\)\s*\)/
    );
    // The tab's own line stays at the foot, over the screens' (it sets the lift on the page only).
    expect(css("app")).toMatch(
      /\.app-line \{[^}]*bottom: var\(--scheduler-space-page-margin\);[^}]*z-index: 9001;/
    );
  });
});

// CORE-6.34
describe("while the tab asks whether the terms are accepted", () => {
  it("shows the busy state the page opens with, announced, then the page", async () => {
    let answer;
    termsState.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      })
    );
    const element = createElement("c-app", { is: App });
    document.body.appendChild(element);
    await flush();
    const busy = element.shadowRoot.querySelector('[data-id="terms-loading"]');
    expect(busy).not.toBeNull();
    expect(busy.alternativeText).toBe("Opening your camp");
    expect(
      element.shadowRoot.querySelector('[data-id="camp-setup"]')
    ).toBeNull();
    expect(
      element.shadowRoot.querySelector('[data-id="terms-gate"]')
    ).toBeNull();
    answer({ version: TERMS_VERSION, accepted: true });
    await flush();
    expect(
      element.shadowRoot.querySelector('[data-id="terms-loading"]')
    ).toBeNull();
    expect(
      element.shadowRoot.querySelector('[data-id="camp-setup"]')
    ).not.toBeNull();
  });
});
