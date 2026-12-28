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
  describeDateButtons,
  isSalesforcePickerFact,
  matchDateButtons,
  describeRootsCards,
  nameHoldsLabel,
  isRootsPictureMismatch,
  AFTER_LINE_UNDO,
  scrub,
  Results,
  renderReport,
  AXE_SCREENS,
  missingAxeScreens,
  handEditProblems,
  lockRefusalProblems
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

/** jsdom draws nothing: the sizes a page would give, by what an element is. */
const SIZES = (el) => {
  if (el.tagName === "BUTTON" && /^Select a date/.test(el.title || ""))
    return { width: 16, height: 16 };
  if (el.tagName === "INPUT") return { width: 180, height: 32 };
  return { width: 100, height: 100 };
};

/**
 * Salesforce's date field as the org draws it: lightning-input's shadow holds lightning-datepicker,
 * whose shadow holds the text box and a lightning-button-icon, whose shadow holds the button.
 */
function dateField({ withText = true, exportparts = null, extra = "" } = {}) {
  const field = document.createElement("lightning-input");
  if (exportparts) field.setAttribute("exportparts", exportparts);
  document.body.appendChild(field);
  const fieldRoot = field.attachShadow({ mode: "open" });
  const picker = document.createElement("lightning-datepicker");
  fieldRoot.appendChild(picker);
  const pickerRoot = picker.attachShadow({ mode: "open" });
  pickerRoot.innerHTML = `${withText ? '<input type="text">' : ""}<div><lightning-button-icon></lightning-button-icon></div>${extra}`;
  const icon = pickerRoot.querySelector("lightning-button-icon");
  icon.attachShadow({ mode: "open" }).appendChild(
    Object.assign(document.createElement("button"), {
      title: "Select a date for First day"
    })
  );
  return field;
}

describe("describeDateButtons and isSalesforcePickerFact: only Salesforce's own 16 px date button", () => {
  it("accepts the button drawn by lightning-datepicker inside lightning-input, a text box beside it", () => {
    dateField();
    const facts = describeDateButtons(document, SIZES);
    expect(facts).toEqual([
      {
        title: "Select a date for First day",
        width: 16,
        height: 16,
        hosts: [
          "lightning-button-icon",
          "lightning-datepicker",
          "lightning-input"
        ],
        exportsParts: false,
        typedHeight: 32
      }
    ]);
    expect(facts.every(isSalesforcePickerFact)).toBe(true);
  });

  it("does not accept our own small button, with Salesforce's title, class and part, outside lightning-input", () => {
    document.body.innerHTML =
      '<div><button class="slds-button slds-button_icon" part="button button-icon" title="Select a date for First day" type="button"></button></div>';
    const facts = describeDateButtons(document, SIZES);
    expect(facts).toHaveLength(1);
    expect(isSalesforcePickerFact(facts[0])).toBe(false);
  });

  it("does not accept it inside a component of ours that is not Salesforce's date field", () => {
    const ours = document.createElement("c-date-box");
    document.body.appendChild(ours);
    ours.attachShadow({ mode: "open" }).innerHTML =
      '<input type="text"><button title="Select a date for First day"></button>';
    const facts = describeDateButtons(document, SIZES);
    expect(facts[0].hosts).toEqual(["c-date-box"]);
    expect(isSalesforcePickerFact(facts[0])).toBe(false);
  });

  it("does not accept it with no text box to type the date in, or one under 24 px", () => {
    dateField({ withText: false });
    expect(
      isSalesforcePickerFact(describeDateButtons(document, SIZES)[0])
    ).toBe(false);
    document.body.innerHTML = "";
    dateField();
    const short = (el) =>
      el.tagName === "INPUT" ? { width: 180, height: 20 } : SIZES(el);
    expect(
      isSalesforcePickerFact(describeDateButtons(document, short)[0])
    ).toBe(false);
  });

  it("does not accept it once lightning-input passes ::part through, so the app could size it", () => {
    dateField({ exportparts: "button:date-button" });
    expect(
      isSalesforcePickerFact(describeDateButtons(document, SIZES)[0])
    ).toBe(false);
  });

  it("does not accept a button that lightning-input holds itself, outside lightning-datepicker", () => {
    const field = document.createElement("lightning-input");
    document.body.appendChild(field);
    field.attachShadow({ mode: "open" }).innerHTML =
      '<input type="text"><button title="Select a date for First day"></button>';
    const facts = describeDateButtons(document, SIZES);
    expect(facts[0].hosts).toEqual(["lightning-input"]);
    expect(isSalesforcePickerFact(facts[0])).toBe(false);
  });

  it("does not accept a button of another size, bigger or smaller", () => {
    dateField();
    const other = (w, h) => (el) =>
      el.tagName === "BUTTON" ? { width: w, height: h } : SIZES(el);
    expect(
      isSalesforcePickerFact(describeDateButtons(document, other(12, 12))[0])
    ).toBe(false);
    expect(
      isSalesforcePickerFact(describeDateButtons(document, other(16, 20))[0])
    ).toBe(false);
  });

  it("does not accept it when the only text box is disabled or read-only", () => {
    dateField({ withText: false, extra: '<input type="text" disabled>' });
    expect(
      isSalesforcePickerFact(describeDateButtons(document, SIZES)[0])
    ).toBe(false);
    document.body.innerHTML = "";
    dateField({ withText: false, extra: '<input type="text" readonly>' });
    expect(
      isSalesforcePickerFact(describeDateButtons(document, SIZES)[0])
    ).toBe(false);
  });

  it("leaves out a button that is not on screen", () => {
    dateField();
    expect(
      describeDateButtons(document, () => ({ width: 0, height: 0 }))
    ).toEqual([]);
  });
});

describe("matchDateButtons: each button axe listed has its own proof", () => {
  const node = (title) => ({
    html: `<button class="slds-button slds-button_icon" title="${title}" type="button" part="button button-icon">`
  });
  it("proves each listed button by its title, and says which", () => {
    dateField();
    const facts = describeDateButtons(document, SIZES);
    expect(
      matchDateButtons([node("Select a date for First day")], facts)
    ).toEqual(["Select a date for First day"]);
  });

  it("refuses all of them when one button with that title is a lookalike, even outside what axe listed", () => {
    dateField();
    document.body.insertAdjacentHTML(
      "beforeend",
      '<button title="Select a date for First day"></button>'
    );
    const facts = describeDateButtons(document, SIZES);
    expect(facts).toHaveLength(2);
    expect(
      matchDateButtons([node("Select a date for First day")], facts)
    ).toBeNull();
  });

  it("refuses a node with no proof of its own, though other buttons have one (not a count)", () => {
    dateField();
    const facts = describeDateButtons(document, SIZES);
    expect(
      matchDateButtons(
        [
          node("Select a date for First day"),
          node("Select a date for Last day")
        ],
        facts
      )
    ).toBeNull();
    expect(
      matchDateButtons(
        [
          node("Select a date for First day"),
          node("Select a date for First day")
        ],
        facts
      )
    ).toBeNull();
  });

  it("refuses a node with no title, and no nodes at all", () => {
    dateField();
    const facts = describeDateButtons(document, SIZES);
    expect(matchDateButtons([{ html: "<button>" }], facts)).toBeNull();
    expect(matchDateButtons([], facts)).toBeNull();
  });
});

/** A Roots card as c-roots draws it, its picture in c-roots-glimpse's shadow. */
function rootsCard({
  key = "divisions",
  name = "Divisions",
  small = "",
  aria = name,
  hiddenPicture = true,
  host = "c-roots"
} = {}) {
  const outer = document.createElement(host);
  document.body.appendChild(outer);
  const root = outer.attachShadow({ mode: "open" });
  root.innerHTML = `<button class="card" type="button" data-card="${key}" aria-label="${aria}"><span class="face"><span class="name"><span class="name-text">${name}</span>${small ? `<small> ${small}</small>` : ""}</span><span class="glimpse"><c-roots-glimpse></c-roots-glimpse></span></span></button>`;
  const glimpse = root.querySelector("c-roots-glimpse");
  glimpse.attachShadow({ mode: "open" }).innerHTML =
    `<svg ${hiddenPicture ? 'aria-hidden="true"' : ""}><text>Juniors</text><text>Seniors</text></svg>`;
  return root.querySelector("button");
}
const failing = (key, extra = "") => ({
  html: `<button lwc-3ivgsba8a0u="" class="card" type="button" data-card="${key}" aria-label="x"${extra}>`
});

describe("isRootsPictureMismatch: only the words drawn in a card's hidden picture are let go", () => {
  it("lets go the picture's drawn words when the card's own label is in its spoken name", () => {
    rootsCard();
    const facts = describeRootsCards(document, SIZES);
    expect(facts).toEqual([
      expect.objectContaining({
        card: "divisions",
        name: "Divisions",
        label: "Divisions",
        picture: ["Juniors", "Seniors"],
        pictureHidden: true,
        inRoots: true
      })
    ]);
    expect(isRootsPictureMismatch(failing("divisions"), facts)).toBe(true);
  });

  it("holds a card whose small tag is seen but not in its name (the year, the week)", () => {
    rootsCard({ key: "weeks", name: "Weeks", small: "2027", aria: "Weeks" });
    const facts = describeRootsCards(document, SIZES);
    expect(facts[0].label).toBe("Weeks 2027");
    expect(isRootsPictureMismatch(failing("weeks"), facts)).toBe(false);
  });

  it("holds a table card whose name and small tag run together as written", () => {
    const button = rootsCard({
      key: "weeks",
      name: "Weeks",
      small: "2027",
      aria: "Weeks, 2027"
    });
    button.querySelector("small").textContent = "2027";
    const facts = describeRootsCards(document, SIZES);
    expect(facts[0].label).toBe("Weeks2027");
    expect(isRootsPictureMismatch(failing("weeks"), facts)).toBe(false);
  });

  it("lets it go once the name holds the tag, in the order seen", () => {
    rootsCard({
      key: "weeks",
      name: "Weeks",
      small: "2027",
      aria: "Weeks, 2027"
    });
    const facts = describeRootsCards(document, SIZES);
    expect(isRootsPictureMismatch(failing("weeks"), facts)).toBe(true);
    expect(nameHoldsLabel("2027, Weeks", "Weeks 2027")).toBe(false);
  });

  it("holds a card whose name has another word than its label shows", () => {
    rootsCard({ aria: "Units" });
    const facts = describeRootsCards(document, SIZES);
    expect(isRootsPictureMismatch(failing("divisions"), facts)).toBe(false);
  });

  it("holds a card whose picture is not hidden from screen readers", () => {
    rootsCard({ hiddenPicture: false });
    const facts = describeRootsCards(document, SIZES);
    expect(isRootsPictureMismatch(failing("divisions"), facts)).toBe(false);
  });

  it("takes an installed namespace's hand: herecomesthe-roots-hand", () => {
    handCard({ host: "herecomesthe-roots-hand" });
    const facts = describeRootsCards(document, SIZES);
    expect(facts[0].inRoots).toBe(true);
  });

  it("holds a button that c-roots did not draw, and one axe listed that is not a card", () => {
    rootsCard({ host: "c-other" });
    const facts = describeRootsCards(document, SIZES);
    expect(isRootsPictureMismatch(failing("divisions"), facts)).toBe(false);
    document.body.innerHTML = "";
    rootsCard();
    const here = describeRootsCards(document, SIZES);
    expect(
      isRootsPictureMismatch(
        { html: '<button class="tile" type="button" aria-label="Art">' },
        here
      )
    ).toBe(false);
    expect(isRootsPictureMismatch(null, here)).toBe(false);
    expect(isRootsPictureMismatch(failing("divisions"), [])).toBe(false);
  });

  it("holds a card with a stray visible text in the picture's host (a word neither the label nor the hidden picture's)", () => {
    const button = rootsCard();
    button
      .querySelector(".glimpse")
      .insertAdjacentText("afterbegin", "Hidden fee");
    const facts = describeRootsCards(document, SIZES);
    expect(facts[0].stray).toEqual(["Hidden fee"]);
    expect(isRootsPictureMismatch(failing("divisions"), facts)).toBe(false);
  });

  it("holds a card with a visible sibling of the hidden svg (text beside it in the picture's own shadow)", () => {
    const button = rootsCard();
    const glimpse = button.querySelector("c-roots-glimpse");
    glimpse.shadowRoot.innerHTML += "<p>Sold out</p>";
    const facts = describeRootsCards(document, SIZES);
    expect(facts[0].stray).toEqual(["Sold out"]);
    expect(isRootsPictureMismatch(failing("divisions"), facts)).toBe(false);
  });

  it("holds a card whose picture holds a second svg that is not hidden", () => {
    const button = rootsCard();
    const glimpse = button.querySelector("c-roots-glimpse");
    glimpse.shadowRoot.innerHTML += "<svg><text>x</text></svg>";
    const facts = describeRootsCards(document, SIZES);
    expect(facts[0].pictureHidden).toBe(false);
    expect(isRootsPictureMismatch(failing("divisions"), facts)).toBe(false);
  });

  it("sorts every text once: the label outside the picture's host, the drawn words inside the hidden svg", () => {
    rootsCard({
      key: "weeks",
      name: "Weeks",
      small: "2027",
      aria: "Weeks, 2027"
    });
    const [fact] = describeRootsCards(document, SIZES);
    expect(fact.label).toBe("Weeks 2027");
    expect(fact.picture).toEqual(["Juniors", "Seniors"]);
    expect(fact.stray).toEqual([]);
  });

  it("holds a card with no label of its own to compare, or no name", () => {
    rootsCard({ name: "", aria: "Divisions" });
    expect(
      isRootsPictureMismatch(
        failing("divisions"),
        describeRootsCards(document, SIZES)
      )
    ).toBe(false);
  });
});

/** A hand card as c-roots-hand draws it (c-roots-hand-face inside its button), its picture in c-roots-glimpse. */
function handCard({
  key = "hand:eventNoPlan|a0Y1",
  name = "Hand check event",
  small = "WEEK 2",
  off = "no activities",
  aria = "Hand check event, WEEK 2, no activities.",
  hiddenPicture = true,
  host = "c-roots-hand",
  gap = " "
} = {}) {
  const outer = document.createElement("c-roots");
  document.body.appendChild(outer);
  const hand = document.createElement(host);
  outer.attachShadow({ mode: "open" }).appendChild(hand);
  const root = hand.attachShadow({ mode: "open" });
  root.innerHTML = `<button class="hcard" type="button" data-hand="${key}" aria-label="${aria}"><c-roots-hand-face></c-roots-hand-face></button>`;
  const face = root.querySelector("c-roots-hand-face");
  face.attachShadow({ mode: "open" }).innerHTML =
    `<span class="name" aria-hidden="true"><span class="name-text">${name}</span>${gap}<small>${small}</small></span>${gap}<span class="off" aria-hidden="true">${off}</span><span class="glimpse"><c-roots-glimpse></c-roots-glimpse></span>`;
  face.shadowRoot
    .querySelector("c-roots-glimpse")
    .attachShadow({ mode: "open" }).innerHTML =
    `<svg ${hiddenPicture ? 'aria-hidden="true"' : ""}><text>M</text><text>T</text></svg>`;
  return root.querySelector("button");
}
const failingHand = (key = "hand:eventNoPlan|a0Y1") => ({
  html: `<button lwc-66o0eri8i5s="" class="hcard" type="button" data-hand="${key}" tabindex="0" aria-label="x">`
});

describe("isRootsPictureMismatch: a hand card's drawn words are let go as a table card's are", () => {
  it("lets go the picture's words when the name holds the name, the small tag and what is off, in that order", () => {
    handCard();
    const facts = describeRootsCards(document, SIZES);
    expect(facts).toEqual([
      expect.objectContaining({
        card: "hand:eventNoPlan|a0Y1",
        label: "Hand check event WEEK 2 no activities",
        picture: ["M", "T"],
        stray: [],
        pictureHidden: true,
        inRoots: true
      })
    ]);
    expect(isRootsPictureMismatch(failingHand(), facts)).toBe(true);
  });

  it("holds a hand card whose name lacks a word its face shows (the small tag, or what is off)", () => {
    handCard({ aria: "Hand check event, no activities." });
    expect(
      isRootsPictureMismatch(failingHand(), describeRootsCards(document, SIZES))
    ).toBe(false);
    document.body.innerHTML = "";
    handCard({ aria: "Hand check event, WEEK 2." });
    expect(
      isRootsPictureMismatch(failingHand(), describeRootsCards(document, SIZES))
    ).toBe(false);
  });

  it("holds a hand card whose name has the words in another order", () => {
    handCard({ aria: "WEEK 2, Hand check event, no activities." });
    expect(
      isRootsPictureMismatch(failingHand(), describeRootsCards(document, SIZES))
    ).toBe(false);
  });

  it("holds a hand card whose picture is not hidden, and one c-roots-hand did not draw", () => {
    handCard({ hiddenPicture: false });
    expect(
      isRootsPictureMismatch(failingHand(), describeRootsCards(document, SIZES))
    ).toBe(false);
    document.body.innerHTML = "";
    handCard({ host: "c-other-hand" });
    expect(
      isRootsPictureMismatch(failingHand(), describeRootsCards(document, SIZES))
    ).toBe(false);
  });

  it("holds a hand card whose shown words run together, whatever its picture draws (axe joins them as written)", () => {
    handCard({ gap: "" });
    const facts = describeRootsCards(document, SIZES);
    expect(facts[0].label).toBe("Hand check eventWEEK 2no activities");
    expect(isRootsPictureMismatch(failingHand(), facts)).toBe(false);
  });

  it("does not take a hand card's key for a table card's, nor the other way round", () => {
    handCard();
    const facts = describeRootsCards(document, SIZES);
    expect(
      isRootsPictureMismatch(
        {
          html: '<button class="card" type="button" data-card="hand:eventNoPlan|a0Y1">'
        },
        facts
      )
    ).toBe(false);
    document.body.innerHTML = "";
    rootsCard();
    expect(
      isRootsPictureMismatch(
        {
          html: '<button class="hcard" type="button" data-hand="divisions">'
        },
        describeRootsCards(document, SIZES)
      )
    ).toBe(false);
  });
});

describe("missingAxeScreens: a screen axe never reported on is a failure", () => {
  const withRows = (rows) => {
    const r = new Results();
    rows.forEach(([screen, step, outcome]) => r.add(screen, step, outcome));
    return r;
  };
  it("names the screens of the mode with no axe row", () => {
    const r = withRows([["Roots", "axe", "pass"]]);
    expect(missingAxeScreens(r, "roots")).toEqual([
      "Season details, blank name"
    ]);
  });
  it("counts a failed rule as reported, an axe that was not run as not", () => {
    const r = withRows([
      ["Roots", "axe: label-content-name-mismatch", "fail"],
      ["Season details, blank name", "axe", "not run"]
    ]);
    expect(missingAxeScreens(r, "roots")).toEqual([
      "Season details, blank name"
    ]);
  });
  it("a row of another step is not an axe row", () => {
    const r = withRows([
      ["Roots", "Open from the menu: focus on the heading", "pass"],
      ["Season details, blank name", "axe", "pass"]
    ]);
    expect(missingAxeScreens(r, "roots")).toEqual(["Roots"]);
  });
  it("the whole run lists every screen, and knows every --only mode", () => {
    expect(missingAxeScreens(withRows([]), null)).toEqual(AXE_SCREENS.all);
    expect(AXE_SCREENS.all.length).toBeGreaterThan(60);
    expect(Object.keys(AXE_SCREENS).sort()).toEqual(
      [
        "all",
        "electives",
        "lists",
        "locks",
        "publish",
        "roots",
        "seats",
        "settings"
      ].sort()
    );
  });
  it("Elective Seats alone wants every seats screen the whole run wants", () => {
    expect(missingAxeScreens(withRows([]), "seats")).toEqual(
      AXE_SCREENS.all.filter((s) => s.startsWith("Elective seats: "))
    );
  });
  it("refuses a mode with no list, instead of passing it", () => {
    expect(() => missingAxeScreens(withRows([]), "new-mode")).toThrow(
      "--only new-mode has no list"
    );
  });
});

// LOCK-1.1 (docs/protocol): a cell changed by hand shows no padlock, stays free to change, and a
// build keeps it; only a cell a person locks shows a padlock and refuses a change.
describe("handEditProblems: what the browser check judges of one cell", () => {
  const free = { name: "Swim", locked: false, padlock: false };
  it("passes a cell showing the hand's choice with no padlock", () => {
    expect(handEditProblems(free, { name: "Swim", padlock: false })).toEqual(
      []
    );
  });
  it("fails a padlock drawn on a cell changed by hand", () => {
    expect(
      handEditProblems(
        { ...free, padlock: true },
        { name: "Swim", padlock: false }
      )
    ).toEqual(["shows a padlock though no one locked it"]);
  });
  it("fails a cell the grid draws as locked, even with no padlock seen", () => {
    expect(
      handEditProblems(
        { ...free, locked: true },
        { name: "Swim", padlock: false }
      )
    ).toEqual(["is drawn locked though no one locked it"]);
  });
  it("fails a Rebuild that dropped the hand's choice", () => {
    expect(
      handEditProblems(
        { ...free, name: "Open" },
        { name: "Swim", padlock: false }
      )
    ).toEqual(['shows "Open", not "Swim"']);
  });
  it("fails a cell that is gone", () => {
    expect(
      handEditProblems(undefined, { name: "Swim", padlock: false })
    ).toEqual(["is not on the grid"]);
  });
  it("wants the padlock on a cell the person locked", () => {
    const locked = { name: "Swim", locked: true, padlock: true };
    expect(handEditProblems(locked, { name: "Swim", padlock: true })).toEqual(
      []
    );
    expect(
      handEditProblems(
        { ...locked, padlock: false },
        { name: "Swim", padlock: true }
      )
    ).toEqual(["shows no padlock though a person locked it"]);
  });
});

describe("lockRefusalProblems: a locked cell refuses a change and says why", () => {
  it("passes when it says Locked and the cell stays", () => {
    expect(
      lockRefusalProblems({
        said: "Locked: Bunk 1 · Monday · Period 2",
        before: "Swim",
        after: "Swim"
      })
    ).toEqual([]);
  });
  it("fails a refusal that says nothing", () => {
    expect(
      lockRefusalProblems({ said: "", before: "Swim", after: "Swim" })
    ).toEqual(['said no reason (wanted words starting "Locked: ")']);
  });
  it("fails a locked cell that changed", () => {
    expect(
      lockRefusalProblems({ said: "Locked: x", before: "Swim", after: "Open" })
    ).toEqual(['changed from "Swim" to "Open"']);
  });
});
