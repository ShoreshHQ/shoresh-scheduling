import { createElement } from "lwc";
import BuildPalette from "c/buildPalette";
import { flush } from "test-support/flush";
import { nameHoldsWhatIsSeen } from "test-support/label-in-name";

// From the week editor's counts.js: Soccer under its goal first, then Swim (over) and Boating.
const TILES = [
  {
    id: "a3",
    name: "Soccer",
    under: true,
    over: false,
    words: "1 of 4",
    said: "Soccer, 1 of 4"
  },
  {
    id: "a1",
    name: "Swim",
    under: false,
    over: true,
    words: "3 of 2",
    said: "Swim, 3 of 2, Over its weekly limit"
  },
  {
    id: "a2",
    name: "Boating",
    under: false,
    over: false,
    words: "0 placed",
    said: "Boating, 0 placed"
  }
];

function render(props = {}) {
  const element = createElement("c-build-palette", {
    is: BuildPalette
  });
  Object.assign(element, {
    tiles: TILES,
    short: 1,
    columns: 7,
    heading: "Activities",
    ...props
  });
  document.body.appendChild(element);
  return element;
}

const q = (element, selector) => element.shadowRoot.querySelector(selector);
const qa = (element, selector) => [
  ...element.shadowRoot.querySelectorAll(selector)
];

describe("c-build-palette (the drawer)", () => {
  afterEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
  });

  it("has one tile per activity on the grid's columns, its name only", () => {
    const element = render();
    expect(
      q(element, '[data-id="drawer-tiles"]').getAttribute("style")
    ).toContain("grid-template-columns: repeat(7, minmax(0, 1fr))");
    expect(qa(element, ".tile-name").map((n) => n.textContent)).toEqual([
      "Soccer",
      "Swim",
      "Boating"
    ]);
    // At rest, no numbers on a tile (decision 41); a screen reader hears them always.
    expect(qa(element, '[data-id="tile-words"]')).toEqual([]);
    expect(q(element, 'button[data-id="a3"]').getAttribute("aria-label")).toBe(
      "Soccer, 1 of 4"
    );
    expect(q(element, 'button[data-id="a1"]').getAttribute("draggable")).toBe(
      "true"
    );
    expect(
      q(element, '[data-id="palette-filter"]').getAttribute("aria-label")
    ).toBe("Filter activities");
  });

  it("an over-scheduled tile says so in its spoken name, and no tile draws a dot (Greg, 2026-12-26)", () => {
    const element = render();
    expect(element.shadowRoot.querySelector(".scheduler-look-mark")).toBeNull();
    expect(q(element, 'button[data-id="a1"]').className).toContain("tile_over");
    expect(q(element, 'button[data-id="a3"]').className).not.toContain(
      "tile_over"
    );
  });

  it("on hover or focus a tile shows placed of goal, and says which activity to outline", async () => {
    const element = render();
    const hovers = jest.fn();
    element.addEventListener("tilehover", hovers);
    const soccer = q(element, 'button[data-id="a3"]');
    soccer.dispatchEvent(new CustomEvent("mouseenter"));
    await flush();
    expect(soccer.querySelector('[data-id="tile-words"]').textContent).toBe(
      "1 of 4"
    );
    soccer.dispatchEvent(new CustomEvent("mouseleave"));
    await flush();
    expect(soccer.querySelector('[data-id="tile-words"]')).toBeNull();
    const swim = q(element, 'button[data-id="a1"]');
    swim.dispatchEvent(new CustomEvent("focus"));
    await flush();
    expect(swim.querySelector('[data-id="tile-words"]').textContent).toBe(
      "3 of 2"
    );
    expect(hovers.mock.calls.map((c) => c[0].detail.id)).toEqual([
      "a3",
      null,
      "a1"
    ]);
  });

  it("a held tile is pressed, outlined, and keeps its numbers showing", () => {
    const element = render({ pickedId: "a2" });
    const boating = q(element, 'button[data-id="a2"]');
    expect(boating.getAttribute("aria-pressed")).toBe("true");
    expect(boating.className).toContain("tile_held");
    expect(boating.querySelector('[data-id="tile-words"]').textContent).toBe(
      "0 placed"
    );
  });

  it("picks an activity, drags one, takes a dropped placement, and filters", () => {
    const element = render({ pickedId: "a2" });
    const picks = jest.fn();
    const drags = jest.fn();
    const removes = jest.fn();
    const filters = jest.fn();
    element.addEventListener("pickactivity", picks);
    element.addEventListener("activitydragstart", drags);
    element.addEventListener("removedrop", removes);
    element.addEventListener("filter", filters);
    q(element, 'button[data-id="a3"]').click();
    // A click no button was pressed for: Enter, Space or a screen reader's.
    expect(picks.mock.calls[0][0].detail).toEqual({
      id: "a3",
      byPointer: false
    });
    q(element, 'button[data-id="a3"]').dispatchEvent(
      new MouseEvent("click", { detail: 1 })
    );
    expect(picks.mock.calls[1][0].detail).toEqual({
      id: "a3",
      byPointer: true
    });
    q(element, 'button[data-id="a1"]').dispatchEvent(
      new CustomEvent("dragstart")
    );
    expect(drags.mock.calls[0][0].detail).toEqual({ id: "a1" });
    q(element, '[data-id="palette"]').dispatchEvent(new CustomEvent("drop"));
    expect(removes).toHaveBeenCalled();
    const input = q(element, '[data-id="palette-filter"]');
    input.value = "sw";
    input.dispatchEvent(new CustomEvent("input"));
    expect(filters.mock.calls[0][0].detail).toEqual({ value: "sw" });
  });

  // A long set or event name ends in "…" like an activity's, not cut mid-letter (UI pass,
  // 2026-11-10): the words sit in their own box beside the flag, which the stylesheet trims.
  it("an elective set's and an event's name sit in their own trimmed box beside the flag", () => {
    const element = render({
      electives: [
        { id: "e1", name: "Afternoon Chugim", said: "Afternoon Chugim" }
      ],
      events: [{ id: "v1", name: "Overnight trip", said: "Overnight trip" }]
    });
    const labels = qa(element, ".tile_event .tile-name > .tile-label");
    expect(labels.map((n) => n.textContent)).toEqual([
      "Afternoon Chugim",
      "Overnight trip"
    ]);
    const css = require("fs").readFileSync(
      require("path").join(__dirname, "../buildPalette.css"),
      "utf8"
    );
    expect(css.match(/\.tile-label\s*{[^}]*}/)[0]).toMatch(
      /text-overflow: ellipsis;/
    );
  });

  it("says No matches when the filter finds nothing", () => {
    const element = render({ tiles: [], filter: "zz" });
    expect(q(element, ".no-matches").textContent).toBe("No matches");
    // A camp with no activities and nothing typed says nothing.
    const empty = render({ tiles: [] });
    expect(q(empty, ".no-matches")).toBeNull();
  });

  it("Ctrl+Z or Cmd+Shift+Z in Filter stays in the box: no schedule Undo around it", () => {
    const element = render();
    const outside = jest.fn();
    element.addEventListener("keydown", outside);
    const filter = q(element, '[data-id="palette-filter"]');
    const press = (key, extra) =>
      filter.dispatchEvent(
        new KeyboardEvent("keydown", {
          key,
          bubbles: true,
          composed: true,
          ...extra
        })
      );
    press("z", { ctrlKey: true });
    press("Z", { metaKey: true, shiftKey: true });
    press("y", { ctrlKey: true });
    expect(outside).not.toHaveBeenCalled();
    press("s");
    expect(outside).toHaveBeenCalledTimes(1);
  });

  describe("Filter's list", () => {
    const box = (element) => q(element, '[data-id="palette-filter"]');
    const list = (element) => q(element, '[data-id="filter-list"]');
    const row = (element) => q(element, '[data-id="short-only"]');
    const chosen = (element) => {
      const told = jest.fn();
      element.addEventListener("shortonly", told);
      return () => told.mock.calls.map(([{ detail }]) => detail);
    };
    const press = async (element, key) => {
      const event = new KeyboardEvent("keydown", {
        key,
        bubbles: true,
        composed: true,
        cancelable: true
      });
      box(element).dispatchEvent(event);
      await flush();
      return event;
    };
    const opened = async (props) => {
      const element = render(props);
      box(element).focus();
      await flush();
      return element;
    };

    it("opens as the box is pressed into, with one choice and its count", async () => {
      const element = render();
      expect(list(element).hidden).toBe(true);
      box(element).focus();
      await flush();
      expect(list(element).hidden).toBe(false);
      expect(box(element).getAttribute("aria-expanded")).toBe("true");
      const options = qa(element, '[role="option"]');
      expect(options.map((o) => o.textContent)).toEqual(["Short1"]);
      expect(options[0].getAttribute("aria-label")).toBe("Short of Goal: 1");
      expect(options[0].title).toBe("Short of Goal");
      // Inside the box, under what is typed.
      expect(q(element, '[data-id="filter-box"]').contains(list(element))).toBe(
        true
      );
      box(element).blur();
      await flush();
      expect(list(element).hidden).toBe(true);
    });

    it("with nothing short is only the box", async () => {
      const element = await opened({ short: 0 });
      await press(element, "ArrowDown");
      expect(list(element).hidden).toBe(true);
      expect(row(element)).toBeNull();
      expect(box(element).getAttribute("aria-expanded")).toBe("false");
    });

    it("a press chooses it, and focus stays in the box", async () => {
      const element = await opened();
      const told = chosen(element);
      const down = new MouseEvent("mousedown", { cancelable: true });
      row(element).dispatchEvent(down);
      expect(down.defaultPrevented).toBe(true);
      row(element).click();
      await flush();
      expect(told()).toEqual([{ on: true }]);
      expect(list(element).hidden).toBe(true);
    });

    it("the arrows and Enter choose it; Enter alone doesn't", async () => {
      const element = await opened();
      const told = chosen(element);
      await press(element, "Enter");
      expect(told()).toEqual([]);
      await press(element, "ArrowDown");
      expect(box(element).getAttribute("aria-activedescendant")).toBe(
        row(element).id
      );
      expect(row(element).getAttribute("aria-selected")).toBe("true");
      await press(element, "Enter");
      expect(told()).toEqual([{ on: true }]);
      expect(element.shadowRoot.activeElement).toBe(box(element));
    });

    it("Escape closes the list and no more; the next one is the page's", async () => {
      const element = await opened();
      const outside = jest.fn();
      element.addEventListener("keydown", outside);
      const event = await press(element, "Escape");
      expect(list(element).hidden).toBe(true);
      // Else the box would empty what was typed.
      expect(event.defaultPrevented).toBe(true);
      expect(outside).not.toHaveBeenCalled();
      expect(element.shadowRoot.activeElement).toBe(box(element));
      await press(element, "Escape");
      expect(outside).toHaveBeenCalledTimes(1);
      await press(element, "ArrowDown");
      expect(list(element).hidden).toBe(false);
    });

    it("typing closes it", async () => {
      const element = await opened();
      box(element).value = "s";
      box(element).dispatchEvent(new CustomEvent("input"));
      await flush();
      expect(list(element).hidden).toBe(true);
    });

    it("chosen, the box says so, its name too, and every tile shows its numbers", async () => {
      const element = await opened({ shortOnly: true, tiles: [TILES[0]] });
      expect(box(element).placeholder).toBe("Short");
      expect(box(element).title).toBe("Short of Goal");
      expect(box(element).getAttribute("aria-label")).toBe(
        "Filter activities, Short of Goal"
      );
      expect(
        qa(element, '[data-id="tile-words"]').map((n) => n.textContent)
      ).toEqual(["1 of 4"]);
      // It is chosen: no list to choose it from.
      expect(list(element).hidden).toBe(true);
    });

    it("its number is read out as it goes on, and not again as activities are placed", async () => {
      const element = await opened({ short: 3 });
      const said = () => q(element, '[data-id="short-said"]').textContent;
      expect(said()).toBe("");
      row(element).click();
      element.shortOnly = true;
      await flush();
      expect(said()).toBe("Short of Goal: 3");
      element.short = 2;
      await flush();
      expect(said()).toBe("Short of Goal: 3");
    });

    it("one ring goes round all of the box while the keys are in it", async () => {
      const element = await opened();
      const ring = () =>
        q(element, '[data-id="filter-box"]').classList.contains("box_focus");
      expect(ring()).toBe(true);
      box(element).blur();
      await flush();
      expect(ring()).toBe(false);
    });

    it("its × takes it off, and focus goes to the box with no list opened", async () => {
      const element = render({ shortOnly: true });
      const told = chosen(element);
      q(element, '[data-id="short-off"]').click();
      element.shortOnly = false;
      await flush();
      expect(told()).toEqual([{ on: false }]);
      expect(q(element, '[data-id="short-off"]')).toBeNull();
      expect(box(element).placeholder).toBe("Filter");
      expect(q(element, '[data-id="short-said"]').textContent).toBe("");
      expect(element.shadowRoot.activeElement).toBe(box(element));
      expect(list(element).hidden).toBe(true);
    });

    it("is accessible, open and chosen", async () => {
      await expect(await opened()).toBeAccessible();
      await expect(render({ shortOnly: true })).toBeAccessible();
    });
  });

  it("is accessible", async () => {
    const element = render({ pickedId: "a1" });
    await expect(element).toBeAccessible();
  });

  // WCAG 2.5.3, axe label-content-name-mismatch in the org (2026-12-26): the words seen beside a
  // tile's name (hovered, held, or an elective set's count) are in its spoken name, in order, and
  // a space divides them (else "Art" and "0 of 6" read as "Art0 of 6").
  it("a tile's spoken name holds what is seen on it, words shown or not", async () => {
    const element = render({
      pickedId: "a3",
      electives: [
        {
          id: "e1",
          name: "Chugim",
          words: "3 electives",
          said: "Chugim, 3 electives, Elective set"
        }
      ]
    });
    await flush();
    q(element, '[data-id="a1"]').dispatchEvent(new CustomEvent("mouseenter"));
    await flush();
    const tiles = qa(element, "button[data-id]");
    expect(tiles.length).toBeGreaterThan(3);
    expect(qa(element, '[data-id="tile-words"]').length).toBeGreaterThan(0);
    for (const tile of tiles) {
      expect(nameHoldsWhatIsSeen(tile, { includeHidden: true })).toBe(true);
    }
  });
});
