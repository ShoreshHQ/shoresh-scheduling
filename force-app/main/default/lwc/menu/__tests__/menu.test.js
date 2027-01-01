import { readFileSync } from "fs";
import path from "path";
import { createElement } from "lwc";
import Menu from "c/menu";
import {
  menuSections,
  canOpen,
  nextScreen,
  opensFolded,
  previewScreen
} from "c/screens";
import { buildTerms } from "c/terms";
import { flush } from "test-support/flush";

const terms = buildTerms([
  { term: "Group", singular: "Bunk", plural: "Bunks", isCustom: true },
  {
    term: "Activity",
    singular: "Period",
    plural: "Periods",
    isCustom: true
  },
  {
    term: "FixedActivity",
    singular: "Anchor",
    plural: "Anchors",
    isCustom: true
  },
  {
    term: "RecurringActivity",
    singular: "Recurring activity",
    plural: "Recurring Activities",
    isCustom: false
  },
  {
    term: "SpecialEvent",
    singular: "Special event",
    plural: "Special Events",
    isCustom: false
  }
]);

async function render(
  hasSeason = true,
  current = "roots",
  marks = {},
  more = {}
) {
  const element = createElement("c-menu", { is: Menu });
  element.sections = menuSections(terms, hasSeason, marks);
  element.current = current;
  Object.assign(element, more);
  document.body.appendChild(element);
  await flush();
  return element;
}

describe("c-menu", () => {
  afterEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
  });

  it("lists Roots, Camp, Activities & Events and Schedules, in the camp's words", async () => {
    const element = await render();
    // The desktop's section titles (navSections.js NAV_SECTIONS), activities in the camp's word.
    expect(
      [...element.shadowRoot.querySelectorAll("h2")].map((h) => h.textContent)
    ).toEqual(["Camp", "Periods & Events", "Schedules"]);
    // Each entry: its words, without the reason read out beside it.
    const entries = [...element.shadowRoot.querySelectorAll("[data-item]")].map(
      (item) => {
        const reason = item.querySelector("[data-reason]");
        return item.textContent
          .replace(reason ? reason.textContent : "", "")
          .trim();
      }
    );
    expect(entries).toEqual([
      "Roots",
      "Weeks",
      "Programs",
      "Divisions",
      "Bunks",
      "Time Blocks",
      "Locations",
      "Staff Members",
      "Camp Words",
      "Periods",
      "Anchors",
      "Recurring Activities",
      "Special Events",
      "Electives",
      "Generated Schedule",
      "Manual Build",
      "Elective Seats",
      "Saved Versions",
      "Settings"
    ]);
  });

  // MEMO-7.1
  it("puts Settings at the foot, as the desktop's footer link: it opens What Shoresh has learned", async () => {
    const element = await render(false, null);
    const foot = element.shadowRoot.querySelector(".section_foot");
    const items = [...foot.querySelectorAll("[data-item]")];
    expect(items.map((i) => i.dataset.item)).toEqual(["learned"]);
    expect(items[0].textContent).toBe("Settings");
    expect(foot.querySelector("h2")).toBeNull();
  });

  it("electives wear the camp's word too: Chugim, Chug seats (wiki decision 66)", () => {
    const chugim = buildTerms([
      { term: "Elective", singular: "Chug", plural: "Chugim", isCustom: true }
    ]);
    const labels = menuSections(chugim, true)
      .flatMap((section) => section.items)
      .map((item) => item.label);
    expect(labels).toContain("Chugim");
    expect(labels).toContain("Chug Seats");
    expect(labels).not.toContain("Electives");
    expect(labels).not.toContain("Elective Seats");
    // The button at the bottom of Special events names the next screen the same way.
    expect(nextScreen("specialEvents", chugim, true).label).toBe("Chugim →");
  });

  it("marks the screen shown", async () => {
    const element = await render(true, "groups");
    const active = element.shadowRoot.querySelectorAll(".slds-is-active");
    expect(active.length).toBe(1);
    expect(active[0].textContent.trim()).toBe("Bunks");
    expect(active[0].querySelector("a").getAttribute("aria-current")).toBe(
      "page"
    );
  });

  it("the screen shown wears the one raised treatment; the rest don't (ADR 0015)", async () => {
    const element = await render(true, "manualBuild");
    const raised = [
      ...element.shadowRoot.querySelectorAll(".scheduler-raised")
    ];
    expect(raised.map((a) => a.dataset.screen)).toEqual(["manualBuild"]);
    // Roots has its sprout; the entries under a section title sit in from it.
    const roots = element.shadowRoot.querySelector('a[data-screen="roots"]');
    expect(roots.querySelector("svg").getAttribute("aria-hidden")).toBe("true");
    expect(element.shadowRoot.querySelectorAll(".section_titled").length).toBe(
      3
    );
    await expect(element).toBeAccessible();
  });

  it("no entry draws a dot to say it is the screen shown: the raised box and aria-current say it (Greg, 2026-12-26)", async () => {
    // Stylesheets are not drawn here, so the sheet itself is read: no dot (a pseudo-element, or
    // a round box) on an entry, raised or not.
    const css = readFileSync(path.join(__dirname, "..", "menu.css"), "utf8");
    expect(css).not.toMatch(/\.(menu-action|door)[^{]*::(before|after)/);
    expect(css).not.toMatch(/border-radius:\s*50%/);
    const elements = await Promise.all(
      ["groups", "manualBuild", "learned", "roots"].map((current) =>
        render(true, current)
      )
    );
    elements.forEach((element, i) => {
      const current = ["groups", "manualBuild", "learned", "roots"][i];
      const shown = element.shadowRoot.querySelector('[aria-current="page"]');
      expect(shown.dataset.screen).toBe(current);
      // Only its name (and sprout, and a mark if it has one): nothing else drawn in it.
      const parts = [...shown.children].map((part) =>
        part.matches(
          "svg.menu-icon, .menu-label, [data-mark], .slds-assistive-text"
        )
      );
      expect(parts.every(Boolean)).toBe(true);
      expect(shown.className).toContain("scheduler-raised");
    });
  });

  it("shows the camp's name and season at the top", async () => {
    const element = await render(
      true,
      "roots",
      {},
      {
        campName: "Camp Willow",
        seasonName: "Summer 2026"
      }
    );
    const camp = element.shadowRoot.querySelector('[data-id="camp"]');
    expect(camp.querySelector(".camp-name").textContent).toBe("Camp Willow");
    expect(camp.querySelector('[data-id="season"]').textContent).toBe(
      "Summer 2026"
    );
    // No camp yet (the page asks for one): no row.
    const bare = await render();
    expect(bare.shadowRoot.querySelector('[data-id="camp"]')).toBeNull();
  });

  it("with the page's own controls, the camp row is their slot, under the same hairline", async () => {
    const element = await render(
      true,
      "roots",
      {},
      { campName: "Camp Willow", seasonName: "Summer 2026", controls: true }
    );
    const camp = element.shadowRoot.querySelector('[data-id="camp"]');
    expect(camp.querySelector('slot[name="camp"]')).not.toBeNull();
    // The words are the page's pickers now, never shown twice.
    expect(camp.querySelector(".camp-name")).toBeNull();
    expect(camp.querySelector('[data-id="season"]')).toBeNull();
    expect(camp.nextElementSibling.classList).toContain("scheduler-hairline");
  });

  it("its foot says setup changed, with Update to match setup, only when asked", async () => {
    const element = await render(true, "manualBuild");
    expect(
      element.shadowRoot.querySelector('[data-id="setup-notice"]')
    ).toBeNull();
    element.setupChanged = true;
    await flush();
    const foot = element.shadowRoot.querySelector('[data-id="setup-notice"]');
    expect(foot.querySelector(".notice-what").textContent.trim()).toBe(
      "Changed since: setup"
    );
    // Said in words alone: no ring and no dot (Greg, 2026-12-26).
    expect(foot.querySelector(".scheduler-look-mark")).toBeNull();
    expect(foot.querySelector("[class*=mark]")).toBeNull();
    const go = foot.querySelector('[data-id="menu-update-to-match"]');
    expect(go.textContent.trim()).toBe("Update to Match Setup");
    expect(go.tagName).toBe("BUTTON");
    expect(go.disabled).toBe(false);
    const handler = jest.fn();
    element.addEventListener("updatetomatch", handler);
    go.click();
    expect(handler).toHaveBeenCalledTimes(1);
    await expect(element).toBeAccessible();
    // While the schedule is busy it waits, as the screen's own button does.
    element.setupBusy = true;
    await flush();
    expect(go.disabled).toBe(true);
  });

  describe("the Schedules title is a doorway (wiki decision 61)", () => {
    const door = (element) =>
      element.shadowRoot.querySelector('button[data-door="scheduleWeeks"]');

    it("is a real button inside the Schedules heading, named Schedules; the other titles stay plain", async () => {
      const element = await render();
      const button = door(element);
      expect(button).not.toBeNull();
      expect(button.getAttribute("type")).toBe("button");
      expect(button.closest("h2").textContent.trim()).toBe("Schedules");
      expect(button.textContent.trim()).toBe("Schedules");
      // Camp and Activities & Events: headings with no button.
      const plain = [...element.shadowRoot.querySelectorAll("h2")].filter(
        (h) => !h.querySelector("button")
      );
      expect(plain.map((h) => h.textContent.trim())).toEqual([
        "Camp",
        "Periods & Events"
      ]);
      expect(element.shadowRoot.querySelectorAll("h2 button").length).toBe(1);
      await expect(element).toBeAccessible();
    });

    it("opens the season's weeks when clicked, or from the keyboard (a button takes Enter and Space)", async () => {
      const element = await render();
      const handler = jest.fn();
      element.addEventListener("navigate", handler);
      door(element).click();
      expect(handler.mock.calls[0][0].detail).toEqual({
        screen: "scheduleWeeks"
      });
      // A native button: in the tab order, and Enter or Space clicks it.
      expect(door(element).tabIndex).toBe(0);
      expect(door(element).disabled).toBe(false);
      door(element).focus();
      expect(element.shadowRoot.activeElement).toBe(door(element));
    });

    it("while its page is shown it is the screen shown (raised, the current page); not otherwise", async () => {
      const element = await render(true, "scheduleWeeks");
      expect(door(element).getAttribute("aria-current")).toBe("page");
      expect(door(element).classList.contains("scheduler-raised")).toBe(true);
      expect(
        [...element.shadowRoot.querySelectorAll(".scheduler-raised")].length
      ).toBe(1);
      element.current = "manualBuild";
      await flush();
      expect(door(element).getAttribute("aria-current")).toBeNull();
      expect(door(element).classList.contains("scheduler-raised")).toBe(false);
    });

    it("before a season it stays in the tab order, unavailable, says why, and opens nothing", async () => {
      const element = await render(false, null);
      const button = door(element);
      expect(button.disabled).toBe(false);
      expect(button.getAttribute("aria-disabled")).toBe("true");
      expect(button.querySelector("[data-reason]").textContent).toBe(
        "Needs a season"
      );
      const handler = jest.fn();
      element.addEventListener("navigate", handler);
      button.click();
      expect(handler).not.toHaveBeenCalled();
      expect(canOpen("scheduleWeeks", true)).toBe(true);
      expect(canOpen("scheduleWeeks", false)).toBe(false);
      await expect(element).toBeAccessible();
    });

    it("only the Schedules section has a door", () => {
      const doors = menuSections(terms, true).map(
        (section) => section.door && section.door.key
      );
      expect(doors).toEqual([null, null, null, "scheduleWeeks", null]);
    });
  });

  it("asks to open a screen when one is clicked", async () => {
    const element = await render();
    const handler = jest.fn();
    element.addEventListener("navigate", handler);
    element.shadowRoot.querySelector('a[data-screen="locations"]').click();
    expect(handler.mock.calls[0][0].detail).toEqual({ screen: "locations" });
  });

  it("before a season, everything but camp words and what Shoresh has learned, cannot be opened", async () => {
    const element = await render(false, null);
    const links = [...element.shadowRoot.querySelectorAll("a[data-screen]")];
    expect(links.map((a) => a.dataset.screen)).toEqual([
      "campWords",
      "learned"
    ]);
    expect(canOpen("specialEvents", true)).toBe(true);
    expect(canOpen("specialEvents", false)).toBe(false);
    expect(canOpen("schedules", true)).toBe(true);
    expect(canOpen("generatedSchedule", true)).toBe(true);
    expect(canOpen("generatedSchedule", false)).toBe(false);
    expect(canOpen("schedules", false)).toBe(false);
    expect(canOpen("fixedActivities", true)).toBe(true);
    expect(canOpen("recurringActivities", false)).toBe(false);
    expect(canOpen("weeks", false)).toBe(false);
    expect(canOpen("weeks", true)).toBe(true);
    // Electives are in the menu since slice E11 (decision 44; repo ADR 0018 choice 59).
    expect(canOpen("electives", true)).toBe(true);
    expect(canOpen("electiveSeats", true)).toBe(true);
    expect(canOpen("electives", false)).toBe(false);
    expect(canOpen("electiveSeats", false)).toBe(false);
  });

  it("the page's address opens Electives, Elective seats and Bring in choices, and nothing else (ADR 0018)", async () => {
    expect(previewScreen("electives")).toBe("electives");
    expect(previewScreen("weeks")).toBeNull();
    expect(previewScreen(undefined)).toBeNull();
    expect(previewScreen("electiveSeats")).toBe("electiveSeats");
    expect(previewScreen("bringInChoices")).toBe("bringInChoices");
    // Without it, the menu lists both electives screens as built (slice E11, ADR 0018 choice 59).
    const items = menuSections(terms, true, {}).flatMap(
      (section) => section.items
    );
    for (const key of ["electives", "electiveSeats"]) {
      expect(items.find((item) => item.key === key)).toMatchObject({
        disabled: false,
        reason: null
      });
    }
  });

  it("an entry that can't open stays in the tab order, unavailable, and says why", async () => {
    const element = await render(false, null);
    const weeks = element.shadowRoot.querySelector('[data-item="weeks"]');
    expect(weeks.tagName).toBe("A");
    expect(weeks.getAttribute("href")).toBe("#");
    expect(weeks.getAttribute("aria-disabled")).toBe("true");
    expect(weeks.querySelector("[data-reason]").textContent).toBe(
      "Needs a season"
    );
    const handler = jest.fn();
    element.addEventListener("navigate", handler);
    const click = new CustomEvent("click", { bubbles: true, cancelable: true });
    weeks.dispatchEvent(click);
    expect(handler).not.toHaveBeenCalled();
    expect(click.defaultPrevented).toBe(true);
  });

  it("CORE-6.14: shows the bronze needs-a-look dot and the desktop's ✓ (Done), and reads Changed since out as words with no mark", async () => {
    const element = await render(true, "roots", {
      groups: "needed",
      weeks: "done",
      manualBuild: "changed"
    });
    const item = (screen) =>
      element.shadowRoot.querySelector(`a[data-screen="${screen}"]`);
    const mark = (screen) => item(screen).querySelector("[data-mark]");
    // Word walk W3: the desktop's "!" is the guide's bronze dot, no words beside it.
    expect(mark("groups").textContent).toBe("");
    expect(mark("groups").querySelector(".scheduler-look-mark")).not.toBeNull();
    expect(mark("groups").querySelector("svg")).toBeNull();
    expect(mark("groups").getAttribute("aria-hidden")).toBe("true");
    expect(mark("groups").title).toBe("Needs a look");
    expect(mark("groups").className).toContain("menu-mark_needed");
    // Changed since: no mark at all, only its words, read out (Greg, 2026-12-26).
    expect(mark("manualBuild")).toBeNull();
    expect(
      item("manualBuild").querySelector(".scheduler-look-mark")
    ).toBeNull();
    expect(
      item("manualBuild").querySelector(".slds-assistive-text").textContent
    ).toBe("Changed since: setup");
    // Done is a check drawn as an icon (contrast for a mark, not text).
    expect(mark("weeks").querySelector("svg")).not.toBeNull();
    expect(mark("weeks").title).toBe("Done");
    // Screen readers hear the entry's name, then its mark in words.
    expect(item("groups").textContent).toBe("BunksNeeds a look");
    expect(
      item("groups").querySelector(".slds-assistive-text").textContent
    ).toBe("Needs a look");
    expect(mark("locations")).toBeNull();
  });

  it("an entry that can't be opened shows no mark", async () => {
    const element = await render(false, null, { groups: "needed" });
    expect(element.shadowRoot.querySelector("[data-mark]")).toBeNull();
  });

  it("each setup screen's next follows the menu, skipping what can't open yet", () => {
    expect(nextScreen("timeBlocks", terms, true)).toEqual({
      key: "locations",
      label: "Locations →"
    });
    expect(nextScreen("campWords", terms, true)).toEqual({
      key: "activities",
      label: "Periods →"
    });
    expect(nextScreen("activities", terms, true).label).toBe("Anchors →");
    expect(nextScreen("recurringActivities", terms, true)).toEqual({
      key: "specialEvents",
      label: "Special Events →"
    });
    // Electives follow Special events (slice E11), and the last setup screen has no next.
    expect(nextScreen("specialEvents", terms, true)).toEqual({
      key: "electives",
      label: "Electives →"
    });
    expect(nextScreen("electives", terms, true)).toBeNull();
    // Not setup screens.
    expect(nextScreen("roots", terms, true)).toBeNull();
    expect(nextScreen("generatedSchedule", terms, true)).toBeNull();
    // Before a season only camp words opens.
    expect(nextScreen("locations", terms, false)).toEqual({
      key: "campWords",
      label: "Camp Words →"
    });
    expect(nextScreen("campWords", terms, false)).toBeNull();
  });
});

// At 1024 "Activities & events" wrapped onto two lines and climbed into "Camp words" above it
// (UI pass, 2026-11-10, measured in Chrome): a section title is at least one item tall, not fixed.
describe("c-menu: a section title's room", () => {
  it("grows down when it wraps", () => {
    const css = require("fs").readFileSync(
      require("path").join(__dirname, "../menu.css"),
      "utf8"
    );
    const title = css.match(/\.section-title\s*{[^}]*}/)[0];
    expect(title).toMatch(/min-height: var\(--scheduler-control-h\);/);
    expect(title).not.toMatch(/[^-]height:/);
  });
});

describe("c-menu: folded to its icons (Greg, 2026-12-30)", () => {
  afterEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
  });

  const names = (element) =>
    [...element.shadowRoot.querySelectorAll('[data-id="folded"] button')].map(
      (button) => button.getAttribute("aria-label")
    );

  it("shows Roots, a section icon each, then each schedule screen and the arrow that opens it", async () => {
    const element = await render(true, "manualBuild", {}, { folded: true });
    expect(names(element)).toEqual([
      "Roots",
      "Camp",
      "Periods & Events",
      "Schedules",
      "Generated Schedule",
      "Manual Build",
      expect.any(String), // Elective seats, in the camp's word
      "Saved Versions",
      "Open the Menu"
    ]);
    // No entries' words, no ticks, no Settings while folded.
    expect(element.shadowRoot.querySelector("[data-item]")).toBeNull();
    expect(
      element.shadowRoot.querySelectorAll('[role="presentation"].fold-line')
    ).toHaveLength(2);
  });

  it("raises the screen shown, and names each icon on hover and focus", async () => {
    const element = await render(true, "manualBuild", {}, { folded: true });
    const shown = element.shadowRoot.querySelector(
      '[data-screen="manualBuild"]'
    );
    expect(shown.classList).toContain("scheduler-raised");
    expect(shown.getAttribute("aria-current")).toBe("page");
    expect(shown.querySelector(".fold-tip").textContent).toBe("Manual Build");
    const other = element.shadowRoot.querySelector(
      '[data-screen="generatedSchedule"]'
    );
    expect(other.classList).not.toContain("scheduler-raised");
    expect(other.getAttribute("aria-current")).toBeNull();
  });

  it("raises the section of a setup screen shown folded, and says its icon opens the menu", async () => {
    const element = await render(true, "groups", {}, { folded: true });
    const camp = element.shadowRoot.querySelector('[data-section="camp"]');
    expect(camp.classList).toContain("scheduler-raised");
    expect(camp.getAttribute("aria-expanded")).toBe("false");
    expect(
      element.shadowRoot.querySelector('[data-section="activities"]').classList
    ).not.toContain("scheduler-raised");
  });

  it("opens a schedule screen from its icon", async () => {
    const element = await render(
      true,
      "generatedSchedule",
      {},
      { folded: true }
    );
    const navigate = jest.fn();
    element.addEventListener("navigate", navigate);
    element.shadowRoot.querySelector('[data-screen="manualBuild"]').click();
    expect(navigate.mock.calls[0][0].detail).toEqual({ screen: "manualBuild" });
  });

  it("opens the full menu at a section from its icon, the cursor on its first entry", async () => {
    const element = await render(
      true,
      "generatedSchedule",
      {},
      { folded: true }
    );
    const fold = jest.fn();
    element.addEventListener("fold", fold);
    element.addEventListener("fold", (event) => {
      element.folded = event.detail.folded;
    });
    element.shadowRoot.querySelector('[data-section="activities"]').click();
    await flush();
    expect(fold.mock.calls[0][0].detail).toEqual({ folded: false });
    const focused = element.shadowRoot.activeElement;
    expect(focused.dataset.item).toBe("activities");
  });

  it("opens with its foot arrow and folds again with the full menu's, each named and saying so", async () => {
    const element = await render(
      true,
      "generatedSchedule",
      {},
      { folded: true }
    );
    const fold = jest.fn();
    element.addEventListener("fold", fold);
    const open = element.shadowRoot.querySelector('[data-id="menu-open"]');
    expect(open.getAttribute("aria-expanded")).toBe("false");
    open.click();
    element.folded = false;
    await flush();
    const close = element.shadowRoot.querySelector('[data-id="menu-fold"]');
    expect(close.getAttribute("aria-label")).toBe("Fold the Menu");
    expect(close.getAttribute("aria-expanded")).toBe("true");
    close.click();
    expect(fold.mock.calls.map((call) => call[0].detail.folded)).toEqual([
      false,
      true
    ]);
  });

  it("puts the cursor on the arrow that undoes it, after opening and after folding", async () => {
    const element = await render(
      true,
      "generatedSchedule",
      {},
      { folded: true }
    );
    element.addEventListener("fold", (event) => {
      element.folded = event.detail.folded;
    });
    element.shadowRoot.querySelector('[data-id="menu-open"]').click();
    await flush();
    expect(element.shadowRoot.activeElement.dataset.id).toBe("menu-fold");
    element.shadowRoot.querySelector('[data-id="menu-fold"]').click();
    await flush();
    expect(element.shadowRoot.activeElement.dataset.id).toBe("menu-open");
  });

  it("puts an icon's name away on Escape, until the pointer or cursor leaves", async () => {
    const element = await render(
      true,
      "generatedSchedule",
      {},
      { folded: true }
    );
    const icon = element.shadowRoot.querySelector(
      '[data-screen="manualBuild"]'
    );
    icon.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(icon.classList).toContain("fold-icon_quiet");
    icon.dispatchEvent(new CustomEvent("mouseleave"));
    expect(icon.classList).not.toContain("fold-icon_quiet");
  });

  it("keeps a screen that can't open yet quieter, saying why, and its click does nothing", async () => {
    const element = await render(false, "roots", {}, { folded: true });
    const navigate = jest.fn();
    element.addEventListener("navigate", navigate);
    const closed = element.shadowRoot.querySelector(
      '[data-screen="manualBuild"]'
    );
    expect(closed.getAttribute("aria-disabled")).toBe("true");
    expect(closed.getAttribute("aria-label")).toMatch(/^Manual Build, .+/);
    // The name shown beside it says why too.
    expect(closed.querySelector(".fold-tip").textContent).toBe(
      closed.getAttribute("aria-label")
    );
    closed.click();
    expect(navigate).not.toHaveBeenCalled();
  });
});

describe("c-screens: where the menu opens folded", () => {
  it("opens folded on the schedule screens only", () => {
    const folded = [
      "scheduleWeeks",
      "generatedSchedule",
      "manualBuild",
      "electiveSeats",
      "schedules"
    ];
    expect(folded.every(opensFolded)).toBe(true);
    expect(
      ["roots", "weeks", "activities", "electives", "learned"].some(opensFolded)
    ).toBe(false);
  });
});
