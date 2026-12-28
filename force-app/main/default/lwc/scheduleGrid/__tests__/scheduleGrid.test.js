import { createElement } from "lwc";
import ScheduleGrid from "c/scheduleGrid";
import { flush } from "test-support/flush";

// Two groups, three time blocks. Swim runs blocks 1-2 for Hawks; Owls are not at camp in block 3.
const GRID = {
  columns: [
    { key: "hawks", label: "Hawks" },
    { key: "owls", label: "Owls" }
  ],
  rows: [
    { key: "b1", name: "Period 1", timeLines: [] },
    { key: "b2", name: "Period 2", timeLines: [] },
    { key: "b3", name: "Period 3", timeLines: [] }
  ],
  cells: [
    {
      key: "0-0",
      row: 0,
      column: 0,
      length: 2,
      text: "Swim",
      className: "cell"
    },
    {
      key: "1-0",
      row: 0,
      column: 1,
      length: 1,
      text: "Art",
      className: "cell"
    },
    {
      key: "1-1",
      row: 1,
      column: 1,
      length: 1,
      text: "Open",
      className: "cell"
    },
    {
      key: "0-2",
      row: 2,
      column: 0,
      length: 1,
      text: "Open",
      className: "cell"
    }
  ]
};

function render(label) {
  const element = createElement("c-schedule-grid", {
    is: ScheduleGrid
  });
  element.grid = GRID;
  element.corner = "Time block";
  element.label = label;
  document.body.appendChild(element);
  return element;
}

describe("c-schedule-grid", () => {
  afterEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
  });

  it("is a named table with its size", () => {
    const table = render("Monday").shadowRoot.querySelector('[role="table"]');
    expect(table.getAttribute("aria-label")).toBe("Monday");
    expect(table.getAttribute("aria-rowcount")).toBe("4");
    expect(table.getAttribute("aria-colcount")).toBe("3");
  });

  it("numbers the rows and the header columns", () => {
    const root = render("Monday").shadowRoot;
    const rows = [...root.querySelectorAll('[role="row"]')];
    expect(rows.map((r) => r.getAttribute("aria-rowindex"))).toEqual([
      "1",
      "2",
      "3",
      "4"
    ]);
    const heads = [...root.querySelectorAll('[role="columnheader"]')];
    expect(heads.map((h) => h.getAttribute("aria-colindex"))).toEqual([
      "1",
      "2",
      "3"
    ]);
    root
      .querySelectorAll('[role="rowheader"]')
      .forEach((h) => expect(h.getAttribute("aria-colindex")).toBe("1"));
  });

  it("says where each cell is and how many blocks it runs", () => {
    const root = render("Monday").shadowRoot;
    const at = (key) => root.querySelector(`[data-cell="${key}"]`);
    expect(at("0-0").getAttribute("aria-colindex")).toBe("2");
    expect(at("0-0").getAttribute("aria-rowspan")).toBe("2");
    expect(at("1-1").getAttribute("aria-colindex")).toBe("3");
    expect(at("1-1").getAttribute("aria-rowspan")).toBe("1");
    // Block 2 has no Hawks cell (Swim carries on) and block 3 no Owls cell (not at camp): the
    // column index keeps each remaining cell under its own column.
    const third = root.querySelectorAll('[role="row"]')[3];
    const cells = [...third.querySelectorAll('[role="cell"]')];
    expect(cells.map((c) => c.getAttribute("aria-colindex"))).toEqual(["2"]);
  });

  it("shows the whole name of the cell pressed, edited or only read, until another is", async () => {
    const element = render("Daily");
    const whole = () =>
      [...element.shadowRoot.querySelectorAll(".cell_whole")].map(
        (cell) => cell.dataset.cell
      );
    const press = async (key) => {
      element.shadowRoot
        .querySelector(`[data-cell="${key}"] .cell-name`)
        .click();
      await flush();
    };
    expect(whole()).toEqual([]);
    await press("0-0");
    expect(whole()).toEqual(["0-0"]);
    await press("1-0");
    expect(whole()).toEqual(["1-0"]);
  });

  // "blur": a press in another frame.
  it.each([
    ["a press anywhere else", () => new CustomEvent("pointerdown")],
    ["Escape", () => new KeyboardEvent("keydown", { key: "Escape" })],
    ["focus gone to another frame", () => new CustomEvent("blur")]
  ])("cuts the pressed cell's name again on %s", async (_, event) => {
    const element = render("Daily");
    const cell = element.shadowRoot.querySelector('[data-cell="0-0"]');
    cell.click();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "a" }));
    await flush();
    expect(cell.classList).toContain("cell_whole");
    window.dispatchEvent(event());
    await flush();
    expect(cell.classList).not.toContain("cell_whole");
  });

  it("shows the whole name of the cell with keyboard focus, until focus leaves it or Escape", async () => {
    const element = createElement("c-schedule-grid", { is: ScheduleGrid });
    element.grid = GRID;
    element.editable = true;
    document.body.appendChild(element);
    await flush();
    const cell = element.shadowRoot.querySelector('[data-cell="0-0"]');
    const whole = () => cell.classList.contains("cell_whole");
    cell.focus();
    await flush();
    expect(whole()).toBe(true);
    cell.blur();
    await flush();
    expect(whole()).toBe(false);
    cell.focus();
    await flush();
    cell.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        composed: true
      })
    );
    await flush();
    expect(whole()).toBe(false);
  });

  describe("locks and focus (Generated Schedule)", () => {
    function editable(cells) {
      const element = createElement("c-schedule-grid", {
        is: ScheduleGrid
      });
      element.grid = { ...GRID, cells };
      element.editable = true;
      document.body.appendChild(element);
      return element;
    }

    it("draws the lock with its words: Locked, or what the page says", async () => {
      const element = editable([
        { ...GRID.cells[0], locked: true },
        { ...GRID.cells[2], locked: true, lockLabel: "Locked empty" },
        GRID.cells[1]
      ]);
      await flush();
      const lockOf = (key) =>
        element.shadowRoot.querySelector(
          `[data-cell="${key}"] .cell-lock [data-id="lock-words"]`
        );
      expect(lockOf("0-0").textContent).toBe("Locked");
      expect(lockOf("1-1").textContent).toBe("Locked empty");
      expect(lockOf("1-0")).toBeNull();
    });

    it("a locked cell shows the shared padlock, before its name for screen readers, and nothing else", async () => {
      const element = editable([
        { ...GRID.cells[0], locked: true, dot: "Twice in a day" },
        {
          ...GRID.cells[2],
          text: "",
          locked: true,
          lockLabel: "Locked empty",
          className: "cell cell_locked-empty"
        },
        GRID.cells[1]
      ]);
      await flush();
      const cell = (key) =>
        element.shadowRoot.querySelector(`[data-cell="${key}"]`);
      // A placement running two blocks: one padlock, on the one cell that spans them.
      const swim = cell("0-0");
      expect(swim.getAttribute("aria-rowspan")).toBe("2");
      expect(swim.querySelectorAll(".cell-lock c-lock")).toHaveLength(1);
      expect(swim.querySelector(".cell-lock svg")).toBeNull();
      expect(swim.querySelector(".cell-lock").getAttribute("title")).toBe(
        "Locked"
      );
      // Nothing from the checks beside it (engine care plan Q18).
      expect(swim.querySelector("c-dot")).toBeNull();
      // Said as before: "Locked", then the name.
      // The padlock is outside the name's box, which slides inside a wide cell.
      const inner = swim.querySelector(".cell-inner");
      expect(inner.firstElementChild.className).toBe("cell-lock");
      expect(swim.querySelector(".cell-said .cell-lock")).toBeNull();
      expect(inner.textContent.trim()).toMatch(/^Locked\s*Swim/);
      // Locked empty: only the padlock shows; its words are for screen readers.
      const kept = cell("1-1");
      expect(kept.querySelector(".cell-lock c-lock")).not.toBeNull();
      expect(kept.querySelector('[data-id="lock-words"]').textContent).toBe(
        "Locked empty"
      );
      expect(kept.querySelector(".cell-name").className).toContain(
        "slds-assistive-text"
      );
      expect(cell("1-0").querySelector("c-lock")).toBeNull();
      await expect(element).toBeAccessible();
    });

    // "Synchronized" broke as "Synchroniz / ed" at 390 (UI pass, 2026-11-10), "Morning" as
    // "Mornin / g" at 1920 with 22 bunks (2026-12-25): never inside a word.
    it("a name wraps between words, and a word wider than its cell ends in …", () => {
      const css = require("fs").readFileSync(
        require("path").join(__dirname, "../scheduleGrid.css"),
        "utf8"
      );
      const name = css.match(/\.cell-name\s*{[^}]*}/)[0];
      expect(name).not.toMatch(/hyphens|overflow-wrap|word-break/);
      expect(name).toMatch(/overflow: hidden;/);
      expect(name).toMatch(/text-overflow: ellipsis;/);
    });

    it("the padlock sits in the bottom-right corner, and a lock draws no edge", () => {
      const fs = require("fs");
      const path = require("path");
      const css = fs
        .readFileSync(path.join(__dirname, "../scheduleGrid.css"), "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "");
      const rules = [...css.matchAll(/([^{}@]+)\{([^{}]*)\}/g)].map((m) => ({
        selector: m[1].trim(),
        body: m[2]
      }));
      const body = (selector) =>
        rules
          .filter((r) => r.selector.split(/\s*,\s*/).includes(selector))
          .map((r) => r.body)
          .join(";");
      const lock = body(".cell-lock");
      expect(lock).toMatch(/align-self:\s*flex-end/);
      expect(lock).toMatch(/justify-content:\s*flex-end/);
      // No border, outline or edge for a lock: the padlock is the whole mark. (Locked empty
      // keeps the recessed look every empty cell has.)
      rules
        .filter((r) => /\.cell_locked(?![-\w])|\.cell-lock/.test(r.selector))
        .forEach((r) =>
          expect(r.body).not.toMatch(/border|outline|box-shadow/)
        );
    });

    // LOCK-6.4: measured in a real browser by cloudflare/app/test/bar-drag-walk.test.ts.
    it("a lock asks for no more height than the cell had", () => {
      const css = require("fs").readFileSync(
        require("path").join(__dirname, "../scheduleGrid.css"),
        "utf8"
      );
      const rule = (selector) =>
        css.split(`\n${selector} {`)[1].split("}")[0].replace(/\s+/g, " ");
      // Unlocked: one step above the words and one below. Locked: both of them below, no more.
      expect(rule(".cell-inner")).toContain("padding: var(--scheduler-s2) ");
      const locked = rule(".cell_locked .cell-inner");
      expect(locked).toContain("--lock-room: calc(2 * var(--scheduler-s2))");
      expect(locked).toContain("padding-top: 0; padding-bottom: 0;");
      expect(rule(".cell-lock")).toContain("min-height: var(--lock-room)");
    });

    // LOCK-4.16
    it("typing a letter or number on a cell asks to change it with that letter, and no shortcut does", async () => {
      const element = editable([GRID.cells[0], GRID.cells[1]]);
      const asked = jest.fn();
      element.addEventListener("editcell", (e) => asked(e.detail.typed));
      await flush();
      const key = (init) => {
        const event = new KeyboardEvent("keydown", {
          bubbles: true,
          cancelable: true,
          ...init
        });
        element.shadowRoot
          .querySelector('[data-cell="1-0"]')
          .dispatchEvent(event);
        return event.defaultPrevented;
      };
      // The letter goes in the box once: not typed there by the browser as well.
      ["k", "K", "4", "\u05d0", "\u00e9"].forEach((one) =>
        expect(key({ key: one })).toBe(true)
      );
      expect(asked.mock.calls.flat()).toEqual([
        "k",
        "K",
        "4",
        "\u05d0",
        "\u00e9"
      ]);
      asked.mockClear();
      // AltGr types letters; Windows calls it Ctrl with Alt.
      const altGr = { modifierAltGraph: true };
      key({ key: "\u0142", ...altGr });
      key({ key: "\u0105", ctrlKey: true, altKey: true, ...altGr });
      expect(asked.mock.calls.flat()).toEqual(["\u0142", "\u0105"]);
      asked.mockClear();
      [
        { key: "c", ctrlKey: true },
        { key: "c", ctrlKey: true, altKey: true },
        { key: "v", metaKey: true },
        { key: "f", altKey: true },
        { key: "k", isComposing: true },
        { key: "Process" },
        { key: "Dead" },
        { key: "Tab" },
        { key: "?" },
        { key: " " },
        { key: "Delete" },
        { key: "ArrowDown" }
      ].forEach((init) => key(init));
      expect(asked).not.toHaveBeenCalled();
    });

    // LOCK-4.15
    it("a press of the mouse never scrolls to the cell focus goes to, a key does", async () => {
      const element = editable([GRID.cells[0], GRID.cells[1]]);
      await flush();
      const focus = jest.spyOn(
        element.shadowRoot.querySelector('[data-cell="1-0"]'),
        "focus"
      );
      const after = async (event, how) => {
        window.dispatchEvent(event);
        element.focusCell("1-0", how);
        await flush();
        return focus.mock.lastCall[0].preventScroll;
      };
      const press = () => new CustomEvent("pointerdown");
      const enter = () => new KeyboardEvent("keydown", { key: "Enter" });
      expect(await after(press(), { still: true })).toBe(true);
      expect(await after(enter(), { still: true })).toBe(false);
      // Asked to show a cell (from the Why list), it is brought into view all the same.
      expect(await after(press())).toBe(false);
      // Shift held to choose cells with the mouse, and repeating, is still the mouse.
      window.dispatchEvent(press());
      const shift = new KeyboardEvent("keydown", {
        key: "Shift",
        repeat: true
      });
      expect(await after(shift, { still: true })).toBe(true);
      // A screen reader's click presses nothing: it is the keyboard's.
      window.dispatchEvent(press());
      const click = (detail) => new MouseEvent("click", { detail });
      expect(await after(click(1), { still: true })).toBe(true);
      expect(await after(click(0), { still: true })).toBe(false);
    });

    // LOCK-4.15
    it("a key that would change a cell asks the page first; refused it goes no further, but a letter still opens the box", async () => {
      const element = editable([GRID.cells[0], GRID.cells[1]]);
      const said = [];
      [
        "editcell",
        "clearcell",
        "cellspace",
        "cellresize",
        "cellescape"
      ].forEach((name) =>
        element.addEventListener(name, (e) =>
          said.push(name + (e.detail.typed || ""))
        )
      );
      const asked = [];
      let refuse = true;
      element.addEventListener("cellkey", (e) => {
        asked.push(e.detail);
        if (refuse) {
          e.preventDefault();
        }
      });
      await flush();
      const press = (init) =>
        element.shadowRoot
          .querySelector('[data-cell="1-0"]')
          .dispatchEvent(
            new KeyboardEvent("keydown", { bubbles: true, ...init })
          );
      const keys = [
        { key: "Delete" },
        { key: "Backspace" },
        { key: "Enter" },
        { key: "F2" },
        { key: " ", repeat: true },
        { key: "ArrowDown", shiftKey: true }
      ];
      keys.forEach(press);
      expect(said).toEqual([]);
      expect(asked).toEqual(
        keys.map(({ repeat = false }) => ({
          key: "1-0",
          repeat,
          typed: false
        }))
      );
      press({ key: "k" });
      expect(said).toEqual(["editcellk"]);
      expect(asked.at(-1).typed).toBe(true);
      expect(asked).toHaveLength(7);
      // Letting go changes nothing.
      press({ key: "Escape" });
      expect(asked).toHaveLength(7);
      said.length = 0;
      refuse = false;
      keys.forEach(press);
      expect(said).toEqual([
        "clearcell",
        "clearcell",
        "editcell",
        "editcell",
        "cellspace",
        "cellresize"
      ]);
    });

    // LOCK-4.15
    it.each([
      // The zone is 0 to 400 each way; the names end at 40, the times at 60, their shadow at 64.
      ["wholly in view", [64, 164, 40, 90], false, false],
      ["a sliver under the names", [64, 164, -8, 42], false, true],
      ["behind the names", [64, 164, -10, 40], true, true],
      ["a sliver above the foot", [64, 164, 398, 448], false, true],
      ["below the foot", [64, 164, 400, 450], true, true],
      ["a sliver beside the times", [-34, 66, 100, 150], false, true],
      ["behind the times and their shadow", [-36, 64, 100, 150], true, true],
      ["off to the right", [400, 500, 100, 150], true, true]
    ])(
      "bringing a cell that is %s",
      async (_, [left, right, top, bottom], hidden, moved) => {
        const element = editable([GRID.cells[0], GRID.cells[1]]);
        await flush();
        const root = element.shadowRoot;
        root.querySelector(".grid_body").style.columnGap = "8px";
        const at = (selector, rect) => {
          root.querySelector(selector).getBoundingClientRect = () => rect;
        };
        at(".grid_header", { bottom: 40 });
        at(".corner", { right: 60 });
        const cell = root.querySelector('[data-cell="1-0"]');
        at('[data-cell="1-0"]', {
          left,
          right,
          top,
          bottom,
          width: right - left,
          height: bottom - top
        });
        cell.scrollIntoView = jest.fn();
        expect(element.bring("1-0", { right: 400, bottom: 400 })).toBe(hidden);
        expect(cell.scrollIntoView).toHaveBeenCalledTimes(moved ? 1 : 0);
      }
    );

    // LOCK-4.14
    it("a drag is answered as it comes onto a cell, and between two cells the nearer takes the drop", async () => {
      const element = editable([GRID.cells[0], GRID.cells[1]]);
      const dropped = jest.fn();
      element.addEventListener("celldrop", (e) => dropped(e.detail.key));
      await flush();
      const root = element.shadowRoot;
      const body = root.querySelector(".grid_body");
      body.style.columnGap = "8px";
      const place = (key, left, right) => {
        root.querySelector(`[data-cell="${key}"]`).getBoundingClientRect =
          () => ({ left, right, top: 0, bottom: 50, height: 50 });
      };
      place("0-0", 0, 100);
      place("1-0", 108, 208);
      // What is drawn at a point; jsdom draws nothing.
      let hidden = false;
      root.elementFromPoint = (x) => {
        const key = x < 104 ? "0-0" : "1-0";
        return hidden
          ? root.querySelector(".head")
          : root.querySelector(`[data-cell="${key}"] .cell-name`);
      };
      const drag = (type, on, clientX = 0) => {
        const event = new MouseEvent(type, {
          bubbles: true,
          cancelable: true,
          clientX,
          clientY: 20
        });
        on.dispatchEvent(event);
        return event.defaultPrevented;
      };
      const name = root.querySelector('[data-cell="1-0"] .cell-name');
      expect(drag("dragenter", name)).toBe(true);
      expect(drag("dragover", name)).toBe(true);
      ["dragenter", "dragover", "drop"].forEach((type) => {
        expect(drag(type, body, 102)).toBe(true);
        expect(drag(type, body, 106)).toBe(true);
      });
      expect(dropped.mock.calls.flat()).toEqual(["0-0", "1-0"]);
      // Past the zone's edge, or under the names, a cell takes nothing.
      hidden = true;
      expect(drag("dragover", body, 101)).toBe(false);
      expect(drag("drop", body, 101)).toBe(false);
      expect(dropped).toHaveBeenCalledTimes(2);
      hidden = false;
      // Farther than the gap from any cell, or on a time or a name over the columns: nothing.
      expect(drag("dragover", body, 300)).toBe(false);
      expect(drag("dragover", root.querySelector(".row-head"), 2)).toBe(false);
      expect(drag("dragover", root.querySelector(".head"), 2)).toBe(false);
    });

    it("says which cell focus reached", async () => {
      const element = editable([GRID.cells[0], GRID.cells[1]]);
      const reached = jest.fn();
      element.addEventListener("cellfocus", reached);
      await flush();
      const cell = element.shadowRoot.querySelector('[data-cell="1-0"]');
      cell.dispatchEvent(
        new CustomEvent("focusin", { bubbles: true, composed: true })
      );
      element.shadowRoot
        .querySelector('[data-cell="0-0"]')
        .dispatchEvent(
          new CustomEvent("focusin", { bubbles: true, composed: true })
        );
      expect(reached.mock.calls.map((c) => c[0].detail.key)).toEqual([
        "1-0",
        "0-0"
      ]);
    });
  });
});

describe("c-schedule-grid, the round 13 look (ADR 0008 part 8)", () => {
  afterEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
  });

  // Three bunks, four blocks: Lunch for everyone in block 3; Swim twice, Art once; one Open.
  const lunch = (column) => ({
    key: `${column}-2`,
    row: 2,
    column,
    length: 1,
    text: "Lunch",
    title: "Lunch: Fixed activity",
    setTime: true,
    className: "cell cell_set-time"
  });
  const LOOK = {
    columns: [
      { key: "a", label: "Cedar" },
      { key: "b", label: "Birch", note: "(removed)" },
      { key: "c", label: "Maple" }
    ],
    rows: [
      {
        key: "b1",
        name: "Period 1",
        time: "9:00–9:45",
        said: "Period 1, 9:00 AM – 9:45 AM"
      },
      { key: "b2", name: "Period 2", time: "9:50–10:35", said: "Period 2" },
      { key: "b3", name: "Lunch", time: "11:30–12:20", said: "Lunch" },
      { key: "b4", name: "Period 4", time: "12:30–1:15", said: "Period 4" }
    ],
    cells: [
      {
        key: "0-0",
        row: 0,
        column: 0,
        length: 1,
        text: "Swim",
        activityKey: "A:swim",
        className: "cell cell_activity"
      },
      {
        key: "1-0",
        row: 0,
        column: 1,
        length: 1,
        text: "Art",
        activityKey: "A:art",
        className: "cell cell_activity"
      },
      {
        key: "2-0",
        row: 0,
        column: 2,
        length: 1,
        text: "Swim",
        activityKey: "A:swim",
        className: "cell cell_activity"
      },
      {
        key: "0-1",
        row: 1,
        column: 0,
        length: 1,
        text: "Open",
        open: true,
        className: "cell cell_open"
      },
      {
        key: "1-1",
        row: 1,
        column: 1,
        length: 1,
        text: "Swim",
        activityKey: "A:swim",
        className: "cell cell_activity"
      },
      {
        key: "2-1",
        row: 1,
        column: 2,
        length: 1,
        text: "Not at camp",
        away: true,
        className: "cell cell_away"
      },
      lunch(0),
      lunch(1),
      lunch(2),
      {
        key: "0-3",
        row: 3,
        column: 0,
        length: 1,
        text: "Open",
        open: true,
        className: "cell cell_open"
      },
      {
        key: "1-3",
        row: 3,
        column: 1,
        length: 1,
        text: "Chugim",
        notSetUp: true,
        note: "not set up yet",
        className: "cell cell_not-set-up"
      },
      {
        key: "2-3",
        row: 3,
        column: 2,
        length: 1,
        text: "Pottery",
        gone: true,
        note: "(removed)",
        activityKey: "A:pottery",
        className: "cell cell_activity"
      }
    ]
  };

  function renderLook(grid = LOOK, editable = true) {
    const element = createElement("c-schedule-grid", {
      is: ScheduleGrid
    });
    element.grid = grid;
    element.corner = "Time block";
    element.label = "Monday";
    element.editable = editable;
    document.body.appendChild(element);
    return element;
  }
  const at = (element, key) =>
    element.shadowRoot.querySelector(`[data-cell="${key}"]`);
  const classes = (element, name) =>
    [...element.shadowRoot.querySelectorAll(`.${name}`)].map(
      (c) => c.dataset.cell
    );

  it("shows times only down the side and names only across the top; the rest is for screen readers", () => {
    const root = renderLook().shadowRoot;
    const head = root.querySelector('[role="rowheader"]');
    expect(head.querySelector(".block-time").textContent).toBe("9:00–9:45");
    expect(head.querySelector(".block-time").getAttribute("aria-hidden")).toBe(
      "true"
    );
    expect(head.querySelector(".slds-assistive-text").textContent).toBe(
      "Period 1, 9:00 AM – 9:45 AM"
    );
    const corner = root.querySelector('[role="columnheader"]');
    expect(corner.querySelector(".slds-assistive-text").textContent).toBe(
      "Time block"
    );
    // A removed bunk: struck through, and said.
    const birch = root.querySelector('[data-column="b"]');
    expect(birch.querySelector(".head-name_gone").textContent).toBe("Birch");
    expect(birch.querySelector(".slds-assistive-text").textContent).toContain(
      "(removed)"
    );
  });

  it("DIV-1.4: heads two groups of one name with the division on its own line, said once", () => {
    const element = renderLook({
      ...LOOK,
      columns: [
        {
          key: "g1",
          label: "Bunk 4 (Hilltop)",
          name: "Bunk 4",
          division: "Hilltop"
        },
        { key: "g2", label: "Bunk 5" }
      ]
    });
    const twin = element.shadowRoot.querySelector('[data-column="g1"]');
    expect(
      [...twin.querySelectorAll(".head-line")].map((l) => l.textContent)
    ).toEqual(["Bunk 4", "Hilltop"]);
    const label = twin.querySelector(".head-name");
    expect(label.classList).toContain("head-name_two");
    expect(label.getAttribute("title")).toBe("Bunk 4 (Hilltop)");
    expect(label.getAttribute("aria-hidden")).toBe("true");
    expect(twin.querySelector(".slds-assistive-text").textContent).toBe(
      "Bunk 4 (Hilltop)"
    );
    // Counter-case: a group no other shares a name with is one line, as before.
    const plain = element.shadowRoot.querySelector('[data-column="g2"]');
    expect(plain.querySelector(".head-line")).toBeNull();
    expect(plain.querySelector(".head-name").textContent).toBe("Bunk 5");
    expect(plain.querySelector(".head-name").classList).not.toContain(
      "head-name_two"
    );
  });

  it("says a day's column as one name, with no space before its comma", () => {
    const element = renderLook({
      ...LOOK,
      columns: [{ key: "mon", label: "Monday", sub: "Jun 29" }]
    });
    const head = element.shadowRoot.querySelector('[data-column="mon"]');
    expect(head.querySelector(".slds-assistive-text").textContent).toBe(
      "Monday, Jun 29"
    );
    expect(head.querySelector(".head-name").getAttribute("aria-hidden")).toBe(
      "true"
    );
  });

  it("draws a row every bunk spends on the same fixed activity as one slim cell with the lock", () => {
    // Read-only (a published week, a view): an editable grid draws each bunk's cell, below.
    const element = renderLook(LOOK, false);
    const row = element.shadowRoot.querySelectorAll('[role="row"]')[3];
    const cells = [...row.querySelectorAll('[role="cell"]')];
    expect(cells.map((c) => c.dataset.cell)).toEqual(["0-2"]);
    expect(cells[0].getAttribute("aria-colspan")).toBe("3");
    expect(cells[0].getAttribute("style")).toContain("grid-column: 2 / span 3");
    expect(cells[0].className).toContain("cell_slim");
    expect(cells[0].querySelector(".set-lock svg")).not.toBeNull();
    // Not a director's Lock: no "Locked" words.
    expect(cells[0].querySelector(".cell-lock")).toBeNull();
    // A tile tall, or two lines of a name where that is more.
    const tall =
      "minmax(max(var(--scheduler-tile-h), 2.5em + 2 * var(--scheduler-s2)), auto)";
    expect(
      element.shadowRoot
        .querySelector('[data-id="schedule-grid"] .grid_body')
        .getAttribute("style")
    ).toContain(
      `grid-template-rows: ${tall} ${tall} var(--scheduler-short-h) ${tall}`
    );
  });

  it("keeps a row whole when one bunk's fixed cell differs (its words would be lost)", () => {
    const cells = LOOK.cells.map((c) => {
      return c.key === "1-2" ? { ...c, title: "Flagpole, Birch only" } : c;
    });
    const element = renderLook({ ...LOOK, cells });
    expect(at(element, "1-2")).not.toBeNull();
    expect(at(element, "0-2").getAttribute("aria-colspan")).toBeNull();
  });

  it("an Open cell shows no word but keeps its name; not at camp and not set up yet say so", () => {
    const element = renderLook();
    const open = at(element, "0-1");
    expect(open.querySelector(".cell-name").className).toContain(
      "slds-assistive-text"
    );
    expect(open.textContent.trim()).toBe("Open");
    expect(
      at(element, "2-1").querySelector(".slds-assistive-text").textContent
    ).toBe("Not at camp");
    expect(at(element, "1-3").textContent).toContain("not set up yet");
    expect(at(element, "2-3").querySelector(".cell-name_gone")).not.toBeNull();
    expect(at(element, "2-3").textContent).toContain("(removed)");
  });

  it("a quiet line names only the marks on the grid", () => {
    const element = renderLook();
    const legend = element.shadowRoot.querySelector('[data-id="legend"]');
    expect(
      [...legend.querySelectorAll(".legend-entry")].map((e) => e.textContent)
    ).toEqual(["not at camp", "not set up yet", "removed"]);
    const plain = renderLook({
      ...LOOK,
      columns: LOOK.columns.map((c) => ({ ...c, note: null })),
      cells: LOOK.cells.filter((c) => !c.away && !c.notSetUp && !c.gone)
    });
    expect(plain.shadowRoot.querySelector('[data-id="legend"]')).toBeNull();
  });

  // CORE-6.3
  it("a cell given a check's words draws no mark: the Why list says them (engine care plan Q18)", () => {
    const cells = LOOK.cells.map((c) => {
      return c.key === "0-0" ? { ...c, dot: "Twice in a day" } : c;
    });
    const element = renderLook({ ...LOOK, cells });
    expect(at(element, "0-0").querySelector("c-dot")).toBeNull();
    expect(at(element, "0-0").className).not.toContain("cell_look");
  });

  it("pointing at a cell outlines every other cell of its activity, never an Open one", async () => {
    const element = renderLook();
    at(element, "0-0").dispatchEvent(
      new CustomEvent("pointerover", { bubbles: true, composed: true })
    );
    await flush();
    expect(classes(element, "cell_same")).toEqual(["2-0", "1-1"]);
    element.shadowRoot
      .querySelector('[data-id="schedule-grid"]')
      .dispatchEvent(new CustomEvent("pointerleave"));
    await flush();
    expect(classes(element, "cell_same")).toEqual([]);
  });

  it("the selected cell keeps its selection outline, never the pale same-activity one", async () => {
    const cells = LOOK.cells.map((c) => {
      return c.key === "0-0"
        ? { ...c, className: `${c.className} cell_picked`, selected: true }
        : c;
    });
    const element = renderLook({ ...LOOK, cells });
    // Picked up "0-0", then the pointer crosses another cell of the same activity.
    at(element, "2-0").dispatchEvent(
      new CustomEvent("pointerover", { bubbles: true, composed: true })
    );
    await flush();
    expect(classes(element, "cell_same")).toEqual(["1-1"]);
    expect(at(element, "0-0").className).toContain("cell_picked");
    // While the activity is held, every other cell of it is outlined, but not the selected one.
    element.held = { activityKey: "A:swim", fits: [] };
    await flush();
    expect(classes(element, "cell_same")).toEqual(["2-0", "1-1"]);
  });

  it("keyboard focus on a cell outlines its activity too", async () => {
    const element = renderLook();
    at(element, "1-1").dispatchEvent(
      new CustomEvent("focusin", { bubbles: true, composed: true })
    );
    await flush();
    expect(classes(element, "cell_same")).toEqual(["0-0", "2-0"]);
  });

  it("a held activity outlines all its cells and draws fits here on the Open cells named", async () => {
    const element = renderLook();
    element.held = { activityKey: "A:swim", fits: ["0-3", "1-1"] };
    await flush();
    expect(classes(element, "cell_same")).toEqual(["0-0", "2-0", "1-1"]);
    // "1-1" is filled: fits only ever lands on an Open cell.
    expect(classes(element, "cell_fits")).toEqual(["0-3"]);
    element.held = null;
    await flush();
    expect(classes(element, "cell_fits")).toEqual([]);
  });

  it("an editable grid draws each bunk's fixed activity, so a hand edit can move or cover one", () => {
    // Greg, 2026-10-26: a hand edit is always allowed, so no bunk's cell is hidden in a slim row.
    const element = renderLook();
    const row = element.shadowRoot.querySelectorAll('[role="row"]')[3];
    const cells = [...row.querySelectorAll('[role="gridcell"]')];
    expect(cells.map((c) => c.dataset.cell)).toEqual(["0-2", "1-2", "2-2"]);
    expect(cells[0].getAttribute("aria-colspan")).toBeNull();
    expect(cells[0].className).not.toContain("cell_slim");
    expect(cells[0].querySelector(".set-lock svg")).not.toBeNull();
  });
});

describe("c-schedule-grid: choosing cells together (Greg decision 45)", () => {
  afterEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
  });

  async function editable() {
    const element = createElement("c-schedule-grid", {
      is: ScheduleGrid
    });
    element.grid = {
      ...GRID,
      cells: GRID.cells.map((c) => ({ ...c, movable: true }))
    };
    element.editable = true;
    const heard = [];
    [
      "cellselect",
      "cellfocus",
      "cellresize",
      "cellclick",
      "celldragstart"
    ].forEach((name) =>
      element.addEventListener(name, (e) =>
        heard.push({ name, detail: e.detail })
      )
    );
    document.body.appendChild(element);
    await flush();
    return { element, heard };
  }
  const at = (element, key) =>
    element.shadowRoot.querySelector(`[data-cell="${key}"]`);
  const named = (heard, name) =>
    heard.filter((h) => h.name === name).map((h) => h.detail);
  async function press(element, cellKey, init) {
    at(element, cellKey).dispatchEvent(
      new KeyboardEvent("keydown", {
        bubbles: true,
        composed: true,
        cancelable: true,
        ...init
      })
    );
    await flush();
  }
  /** A pointer event as Chrome and Safari send them (jsdom has no PointerEvent). */
  function pointer(target, type, init = {}) {
    const event = new MouseEvent(type, {
      bubbles: true,
      composed: true,
      cancelable: true,
      button: type === "pointermove" ? -1 : 0,
      ...init
    });
    Object.defineProperty(event, "pointerId", { value: 1 });
    Object.defineProperty(event, "isPrimary", { value: true });
    target.dispatchEvent(event);
    return event;
  }

  it("is a grid where several cells can be chosen", async () => {
    const { element } = await editable();
    expect(
      element.shadowRoot
        .querySelector('[role="grid"]')
        .getAttribute("aria-multiselectable")
    ).toBe("true");
    const table = render("Monday").shadowRoot.querySelector('[role="table"]');
    expect(table.getAttribute("aria-multiselectable")).toBeNull();
  });

  it("Shift with Right reaches the next cell; focus follows and says it extends", async () => {
    const { element, heard } = await editable();
    at(element, "0-0").focus();
    await flush();
    await press(element, "0-0", { key: "ArrowRight", shiftKey: true });
    expect(named(heard, "cellselect")).toEqual([{ key: "1-0", extend: true }]);
    expect(element.shadowRoot.activeElement.dataset.cell).toBe("1-0");
    expect(named(heard, "cellfocus").pop()).toEqual({
      key: "1-0",
      extend: true
    });
  });

  it("Shift with Down stays the length; Cmd/Ctrl+Shift with Down reaches the cell below", async () => {
    const { element, heard } = await editable();
    await press(element, "1-0", { key: "ArrowDown", shiftKey: true });
    expect(named(heard, "cellresize")).toEqual([{ key: "1-0", delta: 1 }]);
    expect(named(heard, "cellselect")).toEqual([]);
    await press(element, "1-0", {
      key: "ArrowDown",
      shiftKey: true,
      metaKey: true
    });
    expect(named(heard, "cellselect")).toEqual([{ key: "1-1", extend: true }]);
  });

  it("Shift with a click reaches a cell, Cmd/Ctrl with a click adds or takes one off; neither is a click", async () => {
    const { element, heard } = await editable();
    const down = pointer(at(element, "1-1"), "pointerdown", { shiftKey: true });
    expect(down.defaultPrevented).toBe(true);
    pointer(at(element, "1-1"), "pointerup", { shiftKey: true });
    at(element, "1-1").dispatchEvent(
      new MouseEvent("click", { bubbles: true, composed: true, shiftKey: true })
    );
    pointer(at(element, "0-2"), "pointerdown", { metaKey: true });
    at(element, "0-2").dispatchEvent(
      new MouseEvent("click", { bubbles: true, composed: true, metaKey: true })
    );
    await flush();
    expect(named(heard, "cellselect")).toEqual([
      { key: "1-1", extend: true },
      { key: "0-2", toggle: true }
    ]);
    expect(named(heard, "cellclick")).toEqual([]);
  });

  it("a drag with Shift held reaches each cell it passes, and never moves one", async () => {
    const { element, heard } = await editable();
    pointer(at(element, "0-0"), "pointerdown", { shiftKey: true });
    const drag = new MouseEvent("dragstart", {
      bubbles: true,
      composed: true,
      cancelable: true,
      shiftKey: true
    });
    at(element, "0-0").dispatchEvent(drag);
    expect(drag.defaultPrevented).toBe(true);
    pointer(at(element, "1-0"), "pointermove", { buttons: 1, shiftKey: true });
    pointer(at(element, "1-1"), "pointermove", { buttons: 1, shiftKey: true });
    pointer(at(element, "1-1"), "pointerup", { shiftKey: true });
    // Once let go, moving over cells chooses nothing.
    pointer(at(element, "0-2"), "pointermove", { buttons: 0 });
    await flush();
    expect(named(heard, "cellselect").map((d) => d.key)).toEqual([
      "0-0",
      "1-0",
      "1-1"
    ]);
    expect(named(heard, "celldragstart")).toEqual([]);
  });

  it("focus moved any other way says nothing of extending", async () => {
    const { element, heard } = await editable();
    at(element, "0-0").focus();
    await press(element, "0-0", { key: "ArrowRight" });
    expect(named(heard, "cellfocus").pop()).toEqual({ key: "1-0" });
  });
});
