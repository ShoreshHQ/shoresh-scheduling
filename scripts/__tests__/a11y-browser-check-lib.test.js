/**
 * scripts/a11y-browser-check-lib.js: the parts of the real-browser check that need no browser
 * and no org. The check itself runs by hand against the test org (docs/ci-setup.md).
 */
const {
  describeFocus,
  formatFocus,
  focusMatches,
  failingElements,
  isSalesforceDateButton,
  AFTER_LINE_UNDO,
  scrub,
  Results,
  renderReport
} = require("../a11y-browser-check-lib.js");
const { ownTags } = require("../org-namespace.js");

afterEach(() => {
  document.body.innerHTML = "";
});

/**
 * <c-outer> with a shadow root holding a toolbar, and <c-inner> inside it with a button; drawn
 * with another tag start (`herecomesthe`) as an org made with the namespace draws them.
 */
function nested(tag = "c") {
  const outer = document.createElement(`${tag}-outer`);
  document.body.appendChild(outer);
  const outerRoot = outer.attachShadow({ mode: "open" });
  outerRoot.innerHTML = `<div class="toolbar"><${tag}-inner></${tag}-inner><lightning-x></lightning-x></div><div data-id="edit-grid"><div tabindex="0" data-id="cell">Swim</div></div>`;
  const inner = outerRoot.querySelector(`${tag}-inner`);
  const innerRoot = inner.attachShadow({ mode: "open" });
  innerRoot.innerHTML =
    '<button data-id="versions-button" aria-label="Versions">Versions ▾</button>';
  return { outerRoot, innerRoot };
}

describe("describeFocus", () => {
  it("follows focus through nested shadow roots to the element itself", () => {
    const { innerRoot } = nested();
    innerRoot.querySelector("button").focus();
    const f = describeFocus(document);
    expect(f.tag).toBe("button");
    expect(f.dataId).toBe("versions-button");
    expect(f.name).toBe("Versions");
    expect(f.components).toEqual(["c-outer", "c-inner"]);
    expect(f.inToolbar).toBe(true);
    expect(f.inGrid).toBe(false);
    expect(f.inDialog).toBe(false);
  });

  // Greg, 2026-12-06: the test org is made with the package's namespace.
  it("names our components c-... in an org that draws them under the namespace", () => {
    const { innerRoot } = nested("herecomesthe");
    innerRoot.querySelector("button").focus();
    expect(describeFocus(document, "herecomesthe").components).toEqual([
      "c-outer",
      "c-inner"
    ]);
    // Read as if there were no namespace, they aren't ours.
    expect(describeFocus(document).components).toEqual([]);
  });

  it("finds components drawn c-... inside a namespaced tab component (an unpackaged deploy)", () => {
    // As seen in the test org: <herecomesthe-app> outside, <c-...> inside.
    const outer = document.createElement("herecomesthe-app");
    document.body.appendChild(outer);
    const outerRoot = outer.attachShadow({ mode: "open" });
    outerRoot.innerHTML = "<c-camp-setup></c-camp-setup>";
    const inner = outerRoot.querySelector("c-camp-setup");
    inner.attachShadow({ mode: "open" }).innerHTML =
      '<button data-id="go" aria-label="Go">Go</button>';
    inner.shadowRoot.querySelector("button").focus();
    const components = describeFocus(document, "herecomesthe").components;
    // The tab component is named c-app too, and the screen is found by c-camp-setup.
    expect(components).toEqual(["c-app", "c-camp-setup"]);
  });

  it("says when focus is in the grid, and uses the text when there is no aria-label", () => {
    const { outerRoot } = nested();
    outerRoot.querySelector('[data-id="cell"]').focus();
    const f = describeFocus(document);
    expect(f.inGrid).toBe(true);
    expect(f.inToolbar).toBe(false);
    expect(f.name).toBe("Swim");
  });

  it("says when focus is inside a dialog, alert dialogs included", () => {
    document.body.innerHTML =
      '<section role="alertdialog"><div><button>Cancel</button></div></section>';
    document.querySelector("button").focus();
    expect(describeFocus(document).inDialog).toBe(true);
  });

  it("names a box by its label, labelledby or placeholder before its value", () => {
    document.body.innerHTML =
      '<label for="a">Season name</label><input id="a" value="Summer">' +
      '<span id="t">First day</span><input id="b" aria-labelledby="t" value="Jun 28">' +
      '<input id="c" placeholder="Add Fixed activity">' +
      '<input id="d" type="checkbox">';
    const nameOf = (id) => {
      document.getElementById(id).focus();
      return describeFocus(document).name;
    };
    expect(nameOf("a")).toBe("Season name");
    expect(nameOf("b")).toBe("First day");
    expect(nameOf("c")).toBe("Add Fixed activity");
    // A tick box with no name has none: its value ("on") is not a name.
    expect(nameOf("d")).toBe("");
    expect(describeFocus(document).type).toBe("checkbox");
  });

  // Word walk 2026-11-12 (commit 9f1bc218): a rail picker's button says its choice once
  // ("Week 2"); what it chooses is the name of the group around it ("Week").
  it("names the nearest named group around it, across shadow roots", () => {
    document.body.innerHTML =
      '<div role="group" aria-label="View"><div role="group" aria-label="Week"><c-pop></c-pop></div></div><button id="alone">Alone</button>';
    const pop = document.querySelector("c-pop");
    pop.attachShadow({ mode: "open" }).innerHTML =
      '<button aria-haspopup="true">Week 2</button>';
    pop.shadowRoot.querySelector("button").focus();
    const f = describeFocus(document);
    expect(f.name).toBe("Week 2");
    expect(f.group).toBe("Week");
    expect(focusMatches(f, { name: /^Week 2$/, group: "Week" })).toBe(true);
    expect(focusMatches(f, { group: "View" })).toBe(false);
    document.getElementById("alone").focus();
    expect(describeFocus(document).group).toBe("");
  });

  it("is null when focus fell to the page", () => {
    nested();
    expect(describeFocus(document)).toBeNull();
  });

  it("carries the toolbar check's mark", () => {
    document.body.innerHTML = '<button data-a11y-check="3">Publish</button>';
    document.querySelector("button").focus();
    expect(describeFocus(document).checkMark).toBe("3");
  });

  it("uses nothing from outside itself, so it can run inside the page", () => {
    const { innerRoot } = nested();
    innerRoot.querySelector("button").focus();
    // What Playwright does: send the source and evaluate it in the page.
    const inPage = new Function(
      `return (${describeFocus.toString()})(document, "c");`
    );
    expect(inPage()).toEqual(describeFocus(document));
  });
});

describe("formatFocus and focusMatches", () => {
  const cancel = {
    tag: "button",
    type: "button",
    dataId: "no",
    role: null,
    name: "Cancel",
    components: ["c-ask"],
    inToolbar: false,
    inDialog: true,
    inGrid: false,
    checkMark: null
  };

  it("words where focus is for the report", () => {
    expect(formatFocus(cancel)).toBe('button "Cancel" in a dialog');
    expect(formatFocus(null)).toBe("nowhere (the page itself)");
  });

  it("matches exact values and regular expressions, all of them", () => {
    expect(focusMatches(cancel, { inDialog: true, name: /^Cancel$/ })).toBe(
      true
    );
    expect(focusMatches(cancel, { inDialog: true, name: /^Close$/ })).toBe(
      false
    );
    expect(focusMatches(cancel, { dataId: "yes" })).toBe(false);
    expect(focusMatches(cancel, { dataId: /^no$/ })).toBe(true);
  });

  it("never matches when nothing has focus", () => {
    expect(focusMatches(null, {})).toBe(false);
  });

  it("does not match a pattern against a missing value", () => {
    expect(focusMatches(cancel, { role: /menuitem/ })).toBe(false);
  });
});

describe("scrub", () => {
  it("removes a sign-in link, whole", () => {
    const text =
      "page.goto: Timeout navigating to https://example.my.salesforce.com/secur/frontdoor.jsp?otp=abc123&startURL=%2Flightning now";
    const out = scrub(text);
    expect(out).toBe("page.goto: Timeout navigating to [link removed] now");
  });

  it("removes session ids and tokens in any text", () => {
    expect(scrub("sid=00Dxx0000001gPL!AQ4AQF.abc_def-ghijklmnopqrstu")).toBe(
      "sid=[removed]"
    );
    expect(scrub("access_token=abc.def&x=1")).toBe(
      "access_token=[removed]&x=1"
    );
    expect(
      scrub("token 00DRL00000AbCdE!ARcAQGx1y2z3abcdefghijklmnop end")
    ).toBe("token [session removed] end");
  });

  it("leaves ordinary words alone", () => {
    expect(scrub('Focus on button "Publish".')).toBe(
      'Focus on button "Publish".'
    );
  });
});

describe("Results and renderReport", () => {
  const about = {
    date: "2026-10-20",
    commit: "abc1234",
    browser: "Google Chrome 141 (headless)",
    axeVersion: "4.13.0",
    camp: "Keyboard check camp (made up)",
    week: "Week 3"
  };

  it("counts each outcome and refuses unknown ones", () => {
    const r = new Results();
    r.pass("Roots", "axe", "No violations.");
    r.fail("Manual Build", "Start", "Focus fell to the page.");
    r.notRun("Generated Schedule", "Lock", "Lock not reached.");
    expect([r.count("pass"), r.count("fail"), r.count("not run")]).toEqual([
      1, 1, 1
    ]);
    expect(() => r.add("x", "y", "maybe")).toThrow("Unknown outcome");
  });

  it("scrubs what it records", () => {
    const r = new Results();
    r.notRun(
      "Camp setup",
      "Open",
      "at https://x.salesforce.com/secur/frontdoor.jsp?otp=1"
    );
    expect(r.rows[0].detail).toBe("at [link removed]");
  });

  it("lists failures with their screen and step, before what passed", () => {
    const r = new Results();
    r.pass("Roots", "axe", "No violations.");
    r.fail(
      "Manual Build",
      "Start a blank week: focus not lost",
      "Focus fell | to the page."
    );
    const md = renderReport(r, about);
    expect(md).toContain("# Real-browser accessibility check, 2026-10-20");
    expect(md).toContain("**1 passed, 1 failed, 0 not run.**");
    expect(md).toContain(
      "| Manual Build | Start a blank week: focus not lost | Focus fell \\| to the page. |"
    );
    expect(md.indexOf("## Failed")).toBeLessThan(md.indexOf("## Passed"));
    expect(md).toContain("Every step ran.");
    expect(md).toContain("`abc1234`");
    expect(md).toContain('"Keyboard check camp (made up)"');
    expect(md).toContain("on Week 3,");
  });

  it("says so when nothing failed", () => {
    const r = new Results();
    r.pass("Roots", "axe", "No violations.");
    expect(renderReport(r, about)).toContain("Nothing failed.");
  });
});

describe("ownTags in a page", () => {
  it("finds both forms in a real document, as the screen check's selectors do", () => {
    document.body.innerHTML =
      '<herecomesthe-app><c-menu></c-menu><herecomesthe-menu id="m2"></herecomesthe-menu><div class="cell-lock"><c-lock id="l1"></c-lock><herecomesthe-lock id="l2"></herecomesthe-lock></div></herecomesthe-app>';
    const find = (selector) =>
      [...document.querySelectorAll(ownTags(selector, "HereComesThe"))].map(
        (el) => el.tagName.toLowerCase() + (el.id ? `#${el.id}` : "")
      );
    expect(find("c-menu")).toEqual(["c-menu", "herecomesthe-menu#m2"]);
    expect(find(".cell-lock c-lock")).toEqual([
      "c-lock#l1",
      "herecomesthe-lock#l2"
    ]);
    expect(find("c-app")).toEqual(["herecomesthe-app"]);
    expect(find("c-missing")).toEqual([]);
  });
});

const DATE_BUTTON = {
  html: '<button lwc-485vfn4rmof="" class="slds-button slds-button_icon" title="Select a date for First day" type="button" part="button button-icon">',
  any: [
    {
      message:
        "Target has insufficient size (16px by 16px, should be at least 24px by 24px)"
    }
  ]
};

describe("isSalesforceDateButton: the one named exception to the 24 px target size", () => {
  it("accepts Salesforce's calendar button, as axe listed it in the org", () => {
    expect(isSalesforceDateButton(DATE_BUTTON)).toBe(true);
  });

  it("does not accept any other target that is too small", () => {
    const small = {
      html: '<button class="slds-button slds-button_icon" title="Close" type="button">',
      any: DATE_BUTTON.any
    };
    expect(isSalesforceDateButton(small)).toBe(false);
    // Our own control that happens to be named like it, outside Salesforce's picker.
    const ours = {
      ...DATE_BUTTON,
      html: DATE_BUTTON.html.replace(' part="button button-icon"', "")
    };
    expect(isSalesforceDateButton(ours)).toBe(false);
    expect(
      isSalesforceDateButton({
        ...DATE_BUTTON,
        html: DATE_BUTTON.html.replace("<button", "<a")
      })
    ).toBe(false);
  });

  it("stops applying once axe no longer calls the button too small, or it has no reason at all", () => {
    expect(
      isSalesforceDateButton({
        ...DATE_BUTTON,
        any: [{ message: "Target has insufficient space to its neighbors" }]
      })
    ).toBe(false);
    expect(isSalesforceDateButton({ html: DATE_BUTTON.html })).toBe(false);
    expect(isSalesforceDateButton(null)).toBe(false);
  });
});

describe("failingElements", () => {
  it("lists each failing element's markup and axe's reason, not only the first", () => {
    const text = failingElements([
      { html: "<b>one</b>", any: [{ message: "too small" }] },
      { html: "<i>two</i>", none: [{ message: "not allowed" }] }
    ]);
    expect(text).toContain("`<b>one</b>` (too small)");
    expect(text).toContain("`<i>two</i>` (not allowed)");
  });

  it("stops at six and says there are more; says nothing for no elements", () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ html: `<p>${i}</p>` }));
    const text = failingElements(many);
    expect(text).toContain("<p>5</p>");
    expect(text).not.toContain("<p>6</p>");
    expect(text).toContain("and more");
    expect(failingElements([])).toBe("");
    expect(failingElements(undefined)).toBe("");
  });
});

describe("AFTER_LINE_UNDO: focus after a line's own Undo", () => {
  const on = (name) => ({ tag: "button", name, components: ["c-week-editor"] });

  it("is the Edit menu, where Undo is", () => {
    expect(focusMatches(on("Edit"), AFTER_LINE_UNDO)).toBe(true);
  });

  it("fails when focus is on Build, on another button, on the page, or on nothing", () => {
    expect(focusMatches(on("Build"), AFTER_LINE_UNDO)).toBe(false);
    expect(
      focusMatches(on("Build, needs a look: 3 Open"), AFTER_LINE_UNDO)
    ).toBe(false);
    expect(focusMatches(on("Edit menu"), AFTER_LINE_UNDO)).toBe(false);
    expect(focusMatches(on("Publish"), AFTER_LINE_UNDO)).toBe(false);
    expect(focusMatches(null, AFTER_LINE_UNDO)).toBe(false);
  });
});
