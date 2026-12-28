import { createElement } from "lwc";
import ManualBuild from "c/manualBuild";
import getDraft from "@salesforce/apex/ManualBuildController.getDraft";
import addActivity from "@salesforce/apex/ManualBuildController.addActivity";
import saveSlots from "@salesforce/apex/ManualBuildController.saveSlots";
import { buildTerms } from "c/terms";
import { draft, schedule } from "../../weekEditor/__tests__/data/draftFixture";
import { find } from "test-support/week-editor";
import { nsRecord } from "test-support/namespace";
import {
  listedCells,
  useYoursSendsWhatWasShown as shownIsSent
} from "../../weekEditor/__tests__/data/shownIsSent";
import { flush } from "test-support/flush";

const SETUP = {
  season: { Id: "se1", Name: "Summer 2026" },
  weeks: [{ Id: "w1", Name: "Week 1" }],
  programs: [{ program: { Id: "p1", Name: "Main" } }],
  activities: [],
  locations: []
};
const LABELS = [
  { term: "Group", singular: "Bunk", plural: "Bunks", isCustom: true },
  { term: "TimeBlock", singular: "Period", plural: "Periods", isCustom: true }
];
const FLAGPOLE = { kind: "F", id: "f1", name: "Flagpole", gone: false };
const SWIM = { kind: "A", id: "a1", name: "Swim", gone: false };
const SOCCER = { kind: "A", id: "a3", name: "Soccer", gone: false };
const BOATING = { kind: "A", id: "a2", name: "Boating", gone: false };

function later() {
  let answer;
  const promise = new Promise((resolve) => {
    answer = resolve;
  });
  return { promise, answer };
}

// Monday: Bunk 1 has Swim in Period 2; Bunk 2 has Soccer in Period 2.
const MONDAY_ITEMS = [FLAGPOLE, SWIM, SOCCER];
const MONDAY_ROWS = ["1,2,", "1,3,"];

// The week as the director saw it: each test's saves answer with it.
let lastStart;

async function render(start = draft(MONDAY_ITEMS, MONDAY_ROWS)) {
  lastStart = start;
  getDraft.mockResolvedValue(start);
  saveSlots.mockImplementation(() =>
    Promise.resolve({ conflicts: [], schedule: start.schedule })
  );
  const element = createElement("c-manual-build", {
    is: ManualBuild
  });
  element.terms = buildTerms(LABELS);
  element.setup = SETUP;
  document.body.appendChild(element);
  await flush();
  return element;
}

const q = (element, selector) => find(element, selector);
const grid = (element) => q(element, '[data-id="edit-grid"]');
const cell = (element, key) =>
  grid(element).shadowRoot.querySelector(`[data-cell="${key}"]`);
const palette = (element) => q(element, "c-build-palette");
const chip = (element, id) =>
  palette(element).shadowRoot.querySelector(`button[data-id="${id}"]`);
const sentRuns = (call = 0) => saveSlots.mock.calls[call][0].edits[0].runs;
/** The cells the question lists, as "day|group|block" positions. */
const rowCells = (element) => listedCells(element);

/** Use yours sends a change to exactly the cells the question listed (and to nothing unseen). */
const useYoursSendsWhatWasShown = (element) =>
  shownIsSent(element, saveSlots, lastStart.schedule, flush);

async function fire(target, type) {
  target.dispatchEvent(new CustomEvent(type, { bubbles: true }));
  await flush();
}

async function press(target, key, extra = {}) {
  target.dispatchEvent(
    new KeyboardEvent("keydown", {
      key,
      bubbles: true,
      composed: true,
      ...extra
    })
  );
  await flush();
}

describe("c-manual-build: moving things", () => {
  afterEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
    jest.clearAllMocks();
  });

  it("shows the drawer under Daily and Group View, not Activity View", async () => {
    const element = await render();
    expect(palette(element)).not.toBeNull();
    expect(palette(element).heading).toBe("Activities");
    // One tile per activity, by name (this draft sends no activity records, so nothing is
    // measured under: the order under-first is counts.test.js's).
    expect(palette(element).tiles.map((c) => c.name)).toEqual([
      "Boating",
      "Soccer",
      "Swim"
    ]);
    q(element, '[data-view="activity"]').click();
    await flush();
    expect(palette(element)).toBeNull();
  });

  it("an activity dragged from the list onto a slot is placed at its full length", async () => {
    const element = await render();
    await fire(chip(element, "a2"), "dragstart");
    await fire(cell(element, "1-2"), "drop");
    // Bunk 2 is not at camp at Lunch in the fixture: placed all the same, as the director chose
    // (Greg, 2026-10-26); the Why list reminds them.
    expect(sentRuns(0)).toEqual([
      {
        day: "2026-06-29",
        groupId: "g2",
        firstBlockId: "t3",
        before: [""],
        after: ["A:a2"],
        blockIds: ["t3"]
      }
    ]);
    await fire(chip(element, "a2"), "dragstart");
    await fire(cell(element, "0-2"), "drop");
    expect(sentRuns(1)).toEqual([
      {
        day: "2026-06-29",
        groupId: "g1",
        firstBlockId: "t3",
        before: [""],
        after: ["A:a2"],
        blockIds: ["t3"]
      }
    ]);
    // Only one Period left before the day ends: placed as far as it goes, and said so.
    expect(q(element, '[data-id="announce"]').textContent).toBe(
      "Placed Boating · Bunk 1 · Monday · Lunch (1 of 2)"
    );
    expect(q(element, '[data-id="undo"]').title).toBe(
      "Undo: Placed Boating · Bunk 1 · Monday · Lunch (1 of 2)"
    );
  });

  it("a placement dragged onto an Open slot moves; onto a filled one they swap", async () => {
    const element = await render();
    await fire(cell(element, "0-1"), "dragstart");
    await fire(cell(element, "0-2"), "drop");
    expect(sentRuns(0)).toEqual([
      {
        day: "2026-06-29",
        groupId: "g1",
        firstBlockId: "t2",
        before: ["A:a1", ""],
        after: ["", "A:a1"],
        blockIds: ["t2", "t3"]
      }
    ]);
    await render();
    const second = document.body.lastChild;
    await fire(cell(second, "0-1"), "dragstart");
    await fire(cell(second, "1-1"), "drop");
    expect(sentRuns(1)).toEqual([
      {
        day: "2026-06-29",
        groupId: "g1",
        firstBlockId: "t2",
        before: ["A:a1"],
        after: ["A:a3"],
        blockIds: ["t2"]
      },
      {
        day: "2026-06-29",
        groupId: "g2",
        firstBlockId: "t2",
        before: ["A:a3"],
        after: ["A:a1"],
        blockIds: ["t2"]
      }
    ]);
    expect(q(second, '[data-id="undo"]').title).toBe(
      "Undo: Swapped Swim and Soccer"
    );
  });

  it("a swap with a multi-block activity is refused in a few words", async () => {
    const element = await render(
      draft([FLAGPOLE, SWIM, BOATING], ["1,2,", "1,3,^"])
    );
    // Bunk 2's Boating runs two blocks, but Bunk 2 is away at Lunch in the fixture's setup;
    // the grid still shows what was saved.
    await fire(cell(element, "0-1"), "dragstart");
    await fire(cell(element, "1-1"), "drop");
    expect(saveSlots).not.toHaveBeenCalled();
    expect(q(element, '[data-id="notice"]').textContent).toBe(
      "Longer activities don't swap."
    );
  });

  it("a placement dragged back onto the list is cleared, in the same word as Delete", async () => {
    const element = await render();
    await fire(cell(element, "1-1"), "dragstart");
    palette(element)
      .shadowRoot.querySelector('[data-id="palette"]')
      .dispatchEvent(new CustomEvent("drop"));
    await flush();
    expect(sentRuns()).toEqual([
      {
        day: "2026-06-29",
        groupId: "g2",
        firstBlockId: "t2",
        before: ["A:a3"],
        after: [""],
        blockIds: ["t2"]
      }
    ]);
    expect(q(element, '[data-id="undo"]').title).toBe(
      "Undo: Cleared Soccer · Bunk 2 · Monday · Period 2"
    );
  });

  it("from the keyboard: Space picks up, arrows choose, Space puts down", async () => {
    const element = await render();
    await press(cell(element, "0-1"), " ");
    expect(cell(element, "0-1").className).toContain("cell_picked");
    expect(q(element, '[data-id="announce"]').textContent).toBe(
      "Swim picked up from Bunk 1 · Monday · Period 2."
    );
    await press(cell(element, "0-1"), "ArrowDown");
    await press(cell(element, "0-2"), " ");
    expect(sentRuns()[0].after).toEqual(["", "A:a1"]);
    expect(cell(element, "0-2").className).not.toContain("cell_picked");
  });

  it("a list activity picked with the keyboard is put down on a slot; Escape lets go", async () => {
    const element = await render();
    chip(element, "a3").click();
    await flush();
    expect(palette(element).pickedId).toBe("a3");
    await press(cell(element, "0-2"), "Escape");
    expect(palette(element).pickedId).toBeNull();
    expect(saveSlots).not.toHaveBeenCalled();
    chip(element, "a3").click();
    await flush();
    await press(cell(element, "0-2"), "Enter");
    expect(sentRuns()[0]).toMatchObject({
      firstBlockId: "t3",
      after: ["A:a3"]
    });
    // Enter put it down; the typing box did not open.
    expect(q(element, '[data-id="slot-editor"]')).toBeNull();
  });

  it("Shift with Down makes a placement longer, Shift with Up shorter", async () => {
    const element = await render();
    await press(cell(element, "0-1"), "ArrowDown", { shiftKey: true });
    expect(sentRuns(0)).toEqual([
      {
        day: "2026-06-29",
        groupId: "g1",
        firstBlockId: "t2",
        before: ["A:a1", ""],
        after: ["A:a1", "^A:a1"],
        blockIds: ["t2", "t3"]
      }
    ]);
    expect(q(element, '[data-id="undo"]').title).toBe(
      "Undo: Swim runs 2 Periods · Bunk 1 · Monday · Period 2"
    );
    // A two-block Swim: Shift with Up takes its last block off.
    const longer = await render(draft([FLAGPOLE, SWIM], ["1,2,^", "1,,"]));
    await press(cell(longer, "0-1"), "ArrowUp", { shiftKey: true });
    expect(sentRuns(1)[0].after).toEqual(["A:a1", ""]);
  });

  // Greg's way (2026-10-21): press the bottom handle, drag across the next block's line, let go.
  // The grid's time blocks are laid out 80 px tall from y = 100 (jsdom draws nothing).
  const ROW_TOP = 100;
  const ROW = 80;
  const rowY = (row, within = 0.5) => ROW_TOP + (row + within) * ROW;
  function layOut(element) {
    grid(element)
      .shadowRoot.querySelectorAll('.grid_body [role="rowheader"]')
      .forEach((head, i) => {
        head.getBoundingClientRect = () => ({
          top: ROW_TOP + i * ROW,
          bottom: ROW_TOP + (i + 1) * ROW,
          left: 0,
          right: 140,
          width: 140,
          height: ROW
        });
      });
  }
  /** A pointer event as Chrome and Safari send them (jsdom has no PointerEvent). */
  function pointer(target, type, y, id = 1) {
    const event = new MouseEvent(type, {
      bubbles: true,
      composed: true,
      cancelable: true,
      clientX: 200,
      clientY: y,
      button: type === "pointermove" ? -1 : 0
    });
    Object.defineProperty(event, "pointerId", { value: id });
    Object.defineProperty(event, "isPrimary", { value: true });
    target.dispatchEvent(event);
    return event;
  }
  const handleOf = (element, key) =>
    cell(element, key).querySelector("[data-handle]");
  /** Presses the handle at the foot of `key`'s cell and moves in small steps to `toY`. */
  async function stretch(element, key, toY, { letGo = true, steps = 8 } = {}) {
    layOut(element);
    const handle = handleOf(element, key);
    const fromY = rowY(Number(key.split("-")[1]), 0.95);
    const down = pointer(handle, "pointerdown", fromY);
    // Moves keep reaching the grid wherever the pointer is (captured on the grid).
    const frame = grid(element).shadowRoot.querySelector(".frame");
    // One move, then a render, per step, in order.
    await Array.from({ length: steps }, (_, n) => n + 1).reduce(
      (previous, i) =>
        previous.then(() => {
          pointer(frame, "pointermove", fromY + ((toY - fromY) * i) / steps);
          return flush();
        }),
      Promise.resolve()
    );
    if (letGo) {
      pointer(frame, "pointerup", toY);
      await flush();
    }
    return down;
  }
  const spanOf = (element, key) =>
    /span (\d+);/.exec(cell(element, key).getAttribute("style"))[1];

  it("the bottom handle dragged down grows the cell live, and letting go makes it reach there", async () => {
    const element = await render();
    const down = await stretch(element, "0-1", rowY(2, 0.2), {
      letGo: false
    });
    // No browser drag of the cell, no text selected: the handle's own gesture.
    expect(down.defaultPrevented).toBe(true);
    expect(cell(element, "0-1").classList).toContain("cell_stretching");
    expect(spanOf(element, "0-1")).toBe("2");
    expect(saveSlots).not.toHaveBeenCalled();
    pointer(
      grid(element).shadowRoot.querySelector(".frame"),
      "pointerup",
      rowY(2, 0.2)
    );
    await flush();
    expect(sentRuns()[0].after).toEqual(["A:a1", "^A:a1"]);
    expect(cell(element, "0-1").classList).not.toContain("cell_stretching");
  });

  it("stretching stops at a filled slot: a ghost shows why, and letting go says so", async () => {
    const element = await render(
      draft([FLAGPOLE, SWIM, SOCCER], ["1,2,3", "1,3,"])
    );
    await stretch(element, "0-1", rowY(2), { letGo: false });
    expect(spanOf(element, "0-1")).toBe("1");
    const blocked = cell(element, "0-2");
    expect(blocked.classList).toContain("cell_stretch-blocked");
    expect(blocked.dataset.ghost).toBe("Swim");
    pointer(
      grid(element).shadowRoot.querySelector(".frame"),
      "pointerup",
      rowY(2)
    );
    await flush();
    expect(saveSlots).not.toHaveBeenCalled();
    expect(q(element, '[data-id="notice"]').textContent).toBe(
      "Swim doesn't fit there."
    );
    expect(cell(element, "0-2").classList).not.toContain(
      "cell_stretch-blocked"
    );
  });

  it("the handle dragged up shortens a longer placement; above its start says why", async () => {
    const element = await render(draft([FLAGPOLE, BOATING], ["1,2,^", "1,,"]));
    await stretch(element, "0-1", rowY(1, 0.5), { letGo: false });
    expect(spanOf(element, "0-1")).toBe("1");
    pointer(
      grid(element).shadowRoot.querySelector(".frame"),
      "pointerup",
      rowY(1, 0.5)
    );
    await flush();
    expect(sentRuns()[0].after).toEqual(["A:a2", ""]);

    const single = await render();
    await stretch(single, "0-1", rowY(0));
    expect(saveSlots).toHaveBeenCalledTimes(1);
    expect(q(single, '[data-id="notice"]').textContent).toBe(
      "Swim can't end before it starts."
    );
  });

  it("Escape while stretching lets go with no change; a press that doesn't move is a click", async () => {
    const element = await render();
    await stretch(element, "0-1", rowY(2), { letGo: false });
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
    );
    await flush();
    expect(cell(element, "0-1").classList).not.toContain("cell_stretching");
    pointer(
      grid(element).shadowRoot.querySelector(".frame"),
      "pointerup",
      rowY(2)
    );
    await flush();
    expect(saveSlots).not.toHaveBeenCalled();

    const handle = handleOf(element, "0-1");
    pointer(handle, "pointerdown", rowY(1, 0.95));
    pointer(handle, "pointermove", rowY(1, 0.95) + 2);
    pointer(handle, "pointerup", rowY(1, 0.95) + 2);
    handle.click();
    await flush();
    expect(q(element, '[data-id="announce"]').textContent).toBe(
      "Swim: choose where it ends."
    );
  });

  it("another pointer's moves (a second finger) don't stretch", async () => {
    const element = await render();
    layOut(element);
    pointer(handleOf(element, "0-1"), "pointerdown", rowY(1, 0.95), 1);
    const frame = grid(element).shadowRoot.querySelector(".frame");
    pointer(frame, "pointermove", rowY(2), 2);
    pointer(frame, "pointerup", rowY(2), 2);
    await flush();
    expect(cell(element, "0-1").classList).not.toContain("cell_stretching");
    expect(saveSlots).not.toHaveBeenCalled();
  });

  it("Undo sends the change back the other way, and Redo again; Ctrl+Z and Ctrl+Shift+Z too", async () => {
    const element = await render();
    expect(q(element, '[data-id="undo"]').disabled).toBe(true);
    await press(cell(element, "1-1"), "Delete");
    expect(q(element, '[data-id="undo"]').disabled).toBe(false);
    q(element, '[data-id="undo"]').click();
    await flush();
    expect(sentRuns(1)).toEqual([
      {
        day: "2026-06-29",
        groupId: "g2",
        firstBlockId: "t2",
        before: [""],
        after: ["A:a3"],
        blockIds: ["t2"]
      }
    ]);
    expect(q(element, '[data-id="redo"]').title).toBe(
      "Redo: Cleared Bunk 2 · Monday · Period 2"
    );
    await press(cell(element, "1-1"), "z", { ctrlKey: true, shiftKey: true });
    expect(sentRuns(2)[0].after).toEqual([""]);
    await press(cell(element, "1-1"), "z", { metaKey: true });
    expect(sentRuns(3)[0].after).toEqual(["A:a3"]);
  });

  it("an Undo someone else's change got in the way of, kept as theirs, is gone from Undo", async () => {
    const element = await render();
    await press(cell(element, "0-1"), "Delete");
    // Meanwhile someone put Soccer there; my Undo (putting Swim back) conflicts.
    saveSlots.mockResolvedValueOnce({
      conflicts: [0],
      schedule: schedule([FLAGPOLE, SOCCER], ["1,2,", "1,2,"])
    });
    q(element, '[data-id="undo"]').click();
    await flush();
    expect(q(element, '[data-id="theirs"]').textContent).toBe("Soccer");
    q(element, '[data-id="keep-theirs"]').click();
    await flush();
    expect(q(element, '[data-id="undo"]').disabled).toBe(true);
    expect(q(element, '[data-id="redo"]').disabled).toBe(true);
  });

  it("Ctrl+Z typed in the Filter box doesn't undo a schedule change", async () => {
    const element = await render();
    await press(cell(element, "0-1"), "Delete");
    const filter = palette(element).shadowRoot.querySelector(
      '[data-id="palette-filter"]'
    );
    await press(filter, "z", { ctrlKey: true });
    expect(saveSlots).toHaveBeenCalledTimes(1);
  });

  describe("Ctrl+Z with nothing focused (after a click on the page or a drag)", () => {
    // jsdom lays nothing out; in a browser the editor on screen has boxes, a hidden one none.
    let onScreen;
    beforeEach(() => {
      onScreen = true;
      jest
        .spyOn(HTMLElement.prototype, "getClientRects")
        .mockImplementation(() => (onScreen ? [{}] : []));
    });
    afterEach(() => {
      jest.restoreAllMocks();
    });

    it("undoes and redoes, Cmd as Ctrl, and says what was undone", async () => {
      const element = await render();
      await press(cell(element, "1-1"), "Delete");
      await press(document.body, "z", { ctrlKey: true });
      expect(saveSlots).toHaveBeenCalledTimes(2);
      expect(sentRuns(1)[0].after).toEqual(["A:a3"]);
      expect(q(element, '[data-id="announce"]').textContent.trim()).toBe(
        "Undone: Cleared Bunk 2 · Monday · Period 2"
      );
      await press(document.body, "Z", { metaKey: true, shiftKey: true });
      expect(sentRuns(2)[0].after).toEqual([""]);
      expect(q(element, '[data-id="announce"]').textContent.trim()).toBe(
        "Redone: Cleared Bunk 2 · Monday · Period 2"
      );
      await press(document.body, "z", { metaKey: true });
      await press(document.body, "y", { ctrlKey: true });
      expect(saveSlots).toHaveBeenCalledTimes(5);
      expect(sentRuns(3)[0].after).toEqual(["A:a3"]);
      expect(sentRuns(4)[0].after).toEqual([""]);
    });

    it("leaves a box elsewhere on the page its own Undo", async () => {
      const element = await render();
      await press(cell(element, "1-1"), "Delete");
      const search = document.createElement("input");
      document.body.appendChild(search);
      await press(search, "z", { ctrlKey: true });
      expect(saveSlots).toHaveBeenCalledTimes(1);
    });

    it("does nothing while the screen is hidden (another screen is shown)", async () => {
      const element = await render();
      await press(cell(element, "1-1"), "Delete");
      onScreen = false;
      await press(document.body, "z", { ctrlKey: true });
      expect(saveSlots).toHaveBeenCalledTimes(1);
    });

    it("one press is one Undo, though it passes through the editor and the page", async () => {
      const element = await render();
      await press(cell(element, "1-1"), "Delete");
      await press(cell(element, "0-1"), "Delete");
      await press(cell(element, "0-1"), "z", { ctrlKey: true });
      expect(saveSlots).toHaveBeenCalledTimes(3);
      expect(q(element, '[data-id="redo"]').title).toBe(
        "Redo: Cleared Bunk 1 · Monday · Period 2"
      );
    });

    it("stops after the screen is gone", async () => {
      const element = await render();
      await press(cell(element, "1-1"), "Delete");
      document.body.removeChild(element);
      await press(document.body, "z", { ctrlKey: true });
      expect(saveSlots).toHaveBeenCalledTimes(1);
    });
  });

  it("a drag that ended without a drop can't act later", async () => {
    const element = await render();
    await fire(cell(element, "0-1"), "dragstart");
    // A real dragend crosses into the page (composed), as the browser sends it.
    cell(element, "0-1").dispatchEvent(
      new CustomEvent("dragend", { bubbles: true, composed: true })
    );
    await flush();
    palette(element)
      .shadowRoot.querySelector('[data-id="palette"]')
      .dispatchEvent(new CustomEvent("drop"));
    await flush();
    await fire(cell(element, "0-2"), "drop");
    expect(saveSlots).not.toHaveBeenCalled();
  });

  it("after Use yours, Undo takes back what was really saved", async () => {
    const element = await render(draft([FLAGPOLE, SOCCER], ["1,,", "1,2,"]));
    // I place Swim in Bunk 1's Period 2; someone had put two-block Boating there.
    saveSlots.mockResolvedValueOnce({
      conflicts: [0],
      schedule: schedule([FLAGPOLE, SOCCER, BOATING], ["1,3,^", "1,2,"])
    });
    await fire(chip(element, "a1"), "dragstart");
    await fire(cell(element, "0-1"), "drop");
    // Their Boating's Lunch would be cleared too: it is listed, not done unseen.
    expect(rowCells(element)).toEqual(["0|0|1", "0|0|2"]);
    expect(
      [
        ...q(element, '[data-id="conflict"]').querySelectorAll(
          '[data-id="yours"]'
        )
      ].map((d) => d.textContent)
    ).toEqual(["Swim", "Open"]);
    await useYoursSendsWhatWasShown(element);
    expect(sentRuns(1)[0]).toMatchObject({
      before: ["A:a2", "^A:a2"],
      after: ["A:a1", ""]
    });
    q(element, '[data-id="undo"]').click();
    await flush();
    // Boating comes back, all of it.
    expect(sentRuns(2)[0]).toMatchObject({
      before: ["A:a1", ""],
      after: ["A:a2", "^A:a2"]
    });
  });

  it("what was picked up is let go when the day, view, or bunk changes", async () => {
    const element = await render();
    await press(cell(element, "0-1"), " ");
    q(element, '[data-id="day-pills"] button:nth-child(2)').click();
    await flush();
    expect(cell(element, "0-1").className).not.toContain("cell_picked");
    await press(cell(element, "0-2"), " ");
    expect(saveSlots).not.toHaveBeenCalled();
  });

  it("a picked slot is selected for screen readers too", async () => {
    const element = await render();
    await press(cell(element, "0-1"), " ");
    expect(cell(element, "0-1").getAttribute("aria-selected")).toBe("true");
  });

  it("a click on the handle, then a click on a slot below, sets where it ends", async () => {
    const element = await render();
    cell(element, "0-1").querySelector("[data-handle]").click();
    await flush();
    expect(q(element, '[data-id="announce"]').textContent).toBe(
      "Swim: choose where it ends."
    );
    cell(element, "0-2").click();
    await flush();
    expect(sentRuns()[0].after).toEqual(["A:a1", "^A:a1"]);
  });

  it("when a swap meets someone else's change, the question lists every cell that differs", async () => {
    const element = await render();
    // Someone put Boating in both Bunk 1's and Bunk 2's Period 2.
    saveSlots.mockResolvedValueOnce({
      conflicts: [0],
      schedule: schedule([FLAGPOLE, BOATING], ["1,2,", "1,2,"])
    });
    await fire(cell(element, "0-1"), "dragstart");
    await fire(cell(element, "1-1"), "drop");
    const rows = [
      ...q(element, '[data-id="conflict"]').querySelectorAll(".conflict-row")
    ].map((row) =>
      [...row.querySelectorAll("p, dt, dd")].map((n) => n.textContent).join(" ")
    );
    expect(rows).toEqual([
      "Bunk 1 · Monday · Period 2 Theirs Boating Yours Soccer",
      "Bunk 2 · Monday · Period 2 Theirs Boating Yours Swim"
    ]);
    expect(q(element, '[data-id="announce"]').textContent).toBe(
      "2 cells changed since you opened it."
    );
    await useYoursSendsWhatWasShown(element);
  });

  it("when a move meets someone else's change, the cell it leaves is listed too", async () => {
    const element = await render();
    saveSlots.mockResolvedValueOnce({
      conflicts: [0],
      schedule: schedule([FLAGPOLE, BOATING], ["1,2,", "1,,2"])
    });
    // Swim moves down to Bunk 1's Lunch; someone had put Boating where it was.
    await fire(cell(element, "0-1"), "dragstart");
    await fire(cell(element, "0-2"), "drop");
    const wheres = [
      ...q(element, '[data-id="conflict"]').querySelectorAll(".conflict-where")
    ].map((w) => w.textContent);
    expect(wheres).toEqual(["Bunk 1 · Monday · Period 2"]);
    expect(q(element, '[data-id="theirs"]').textContent).toBe("Boating");
  });

  it("an Undo of a swap that meets someone else's change lists both cells", async () => {
    const element = await render();
    await fire(cell(element, "0-1"), "dragstart");
    await fire(cell(element, "1-1"), "drop");
    saveSlots.mockResolvedValueOnce({
      conflicts: [0],
      schedule: schedule([FLAGPOLE, BOATING], ["1,2,", "1,2,"])
    });
    q(element, '[data-id="undo"]').click();
    await flush();
    expect(
      q(element, '[data-id="conflict"]').querySelectorAll(".conflict-row")
        .length
    ).toBe(2);
  });

  it("Use yours drops an Undo of the same change still waiting, and Undo stays true", async () => {
    const element = await render(draft([FLAGPOLE, SOCCER], ["1,,", "1,2,"]));
    const placing = later();
    saveSlots.mockReturnValueOnce(placing.promise);
    await fire(chip(element, "a1"), "dragstart");
    await fire(cell(element, "0-1"), "drop");
    // Undo straight away, while the placing is still saving.
    await press(cell(element, "0-1"), "z", { ctrlKey: true });
    // Someone had put two-block Boating there.
    placing.answer({
      conflicts: [0],
      schedule: schedule([FLAGPOLE, SOCCER, BOATING], ["1,3,^", "1,2,"])
    });
    await flush();
    await useYoursSendsWhatWasShown(element);
    // Only the Use yours went: the waiting Undo was dropped.
    expect(saveSlots).toHaveBeenCalledTimes(2);
    expect(sentRuns(1)[0]).toMatchObject({
      before: ["A:a2", "^A:a2"],
      after: ["A:a1", ""]
    });
    expect(q(element, '[data-id="undo"]').title).toBe(
      "Undo: Placed Swim · Bunk 1 · Monday · Period 2"
    );
  });

  it("Use yours on an Undo's question doesn't make an Undo of an Undo", async () => {
    const element = await render();
    await press(cell(element, "0-1"), "Delete");
    saveSlots.mockResolvedValueOnce({
      conflicts: [0],
      schedule: schedule([FLAGPOLE, SOCCER], ["1,2,", "1,2,"])
    });
    q(element, '[data-id="undo"]').click();
    await flush();
    await useYoursSendsWhatWasShown(element);
    expect(q(element, '[data-id="undo"]').title).toBe("Undo");
    expect(q(element, '[data-id="undo"]').disabled).toBe(true);
  });

  it("a swap may send an activity to where its new bunk isn't at camp (Greg, 2026-10-26)", async () => {
    // Swim left in Bunk 2's Lunch (Bunk 2 isn't at camp then), Soccer in Bunk 1's Period 2.
    const element = await render(
      draft([FLAGPOLE, SWIM, SOCCER], ["1,3,", "1,,2"])
    );
    await fire(cell(element, "1-2"), "dragstart");
    await fire(cell(element, "0-1"), "drop");
    expect(sentRuns(0)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          groupId: "g2",
          firstBlockId: "t3",
          before: ["A:a1"],
          after: ["A:a3"]
        }),
        expect.objectContaining({
          groupId: "g1",
          firstBlockId: "t2",
          before: ["A:a3"],
          after: ["A:a1"]
        })
      ])
    );
    expect(q(element, '[data-id="build-error"]')).toBeNull();
  });

  it("Space on a fixed activity picks it up, to move by hand (Greg, 2026-10-26)", async () => {
    const element = await render();
    await press(cell(element, "0-0"), " ");
    expect(q(element, '[data-id="announce"]').textContent).toBe(
      "Flagpole picked up from Bunk 1 · Monday · Period 1."
    );
  });

  it("a length ending in another bunk, or before it starts, says so", async () => {
    const element = await render();
    cell(element, "0-1").querySelector("[data-handle]").click();
    await flush();
    cell(element, "1-2").click();
    await flush();
    expect(q(element, '[data-id="notice"]').textContent).toBe(
      "Swim can only change length within Bunk 1 · Monday."
    );
    cell(element, "0-1").querySelector("[data-handle]").click();
    await flush();
    cell(element, "0-0").click();
    await flush();
    expect(q(element, '[data-id="notice"]').textContent).toBe(
      "Swim can't end before it starts."
    );
    expect(saveSlots).not.toHaveBeenCalled();
  });

  it("placing after the start of their longer activity lists the part of theirs before it", async () => {
    const element = await render(draft([FLAGPOLE, SOCCER], ["1,,", "1,2,"]));
    // Someone had put two-block Boating in Bunk 1's Period 2 and Lunch; I drop Swim on Lunch.
    saveSlots.mockResolvedValueOnce({
      conflicts: [0],
      schedule: schedule([FLAGPOLE, SOCCER, BOATING], ["1,3,^", "1,2,"])
    });
    await fire(chip(element, "a1"), "dragstart");
    await fire(cell(element, "0-2"), "drop");
    expect(rowCells(element)).toEqual(["0|0|1", "0|0|2"]);
    const yours = [
      ...q(element, '[data-id="conflict"]').querySelectorAll(
        '[data-id="yours"]'
      )
    ].map((d) => d.textContent);
    expect(yours).toEqual(["Open", "Swim"]);
    await useYoursSendsWhatWasShown(element);
  });

  it("with something picked up, a click on another placement's handle puts it down there", async () => {
    const element = await render();
    await press(cell(element, "1-1"), " ");
    cell(element, "0-1").querySelector("[data-handle]").click();
    await flush();
    // Soccer swapped with Swim, rather than Swim's length being picked up instead.
    expect(sentRuns()).toHaveLength(2);
    expect(q(element, '[data-id="announce"]').textContent).not.toContain(
      "choose where it ends"
    );
  });

  it("a browser drag that starts anywhere in the handle's area never moves the placement", async () => {
    // Before (Greg, 2026-10-21): only the 5 px bar stretched; a press a little off it dragged
    // the whole placement, so Swim moved down instead of getting longer.
    const element = await render();
    const start = new CustomEvent("dragstart", {
      bubbles: true,
      composed: true,
      cancelable: true
    });
    handleOf(element, "0-1").dispatchEvent(start);
    await flush();
    expect(start.defaultPrevented).toBe(true);
    await fire(cell(element, "0-2"), "drop");
    expect(saveSlots).not.toHaveBeenCalled();
  });

  it("Use yours on a Redo leaves the change there to undo", async () => {
    const element = await render();
    await press(cell(element, "0-1"), "Delete");
    q(element, '[data-id="undo"]').click();
    await flush();
    saveSlots.mockResolvedValueOnce({
      conflicts: [0],
      schedule: schedule([FLAGPOLE, SOCCER], ["1,2,", "1,2,"])
    });
    q(element, '[data-id="redo"]').click();
    await flush();
    await useYoursSendsWhatWasShown(element);
    expect(q(element, '[data-id="undo"]').title).toBe(
      "Undo: Cleared Bunk 1 · Monday · Period 2"
    );
  });

  it("a fixed activity moved by hand to an Open slot is sent as a move", async () => {
    const element = await render();
    await fire(cell(element, "0-0"), "dragstart");
    await fire(cell(element, "0-2"), "drop");
    expect(sentRuns(0)).toEqual([
      {
        day: "2026-06-29",
        groupId: "g1",
        firstBlockId: "t1",
        before: ["F:f1"],
        after: [""],
        blockIds: ["t1"]
      },
      {
        day: "2026-06-29",
        groupId: "g1",
        firstBlockId: "t3",
        before: [""],
        after: ["F:f1"],
        blockIds: ["t3"]
      }
    ]);
  });

  it("after Use yours, the director's saved change can always be undone", async () => {
    const element = await render(draft([FLAGPOLE, SOCCER], ["1,,", "1,2,"]));
    const placing = later();
    saveSlots.mockReturnValueOnce(placing.promise);
    // Swim placed, undone at once, and Soccer placed elsewhere, all before Swim's save answers.
    await fire(chip(element, "a1"), "dragstart");
    await fire(cell(element, "0-1"), "drop");
    await press(cell(element, "0-1"), "z", { ctrlKey: true });
    await fire(chip(element, "a3"), "dragstart");
    await fire(cell(element, "0-2"), "drop");
    // Swim's save meets someone's Boating.
    placing.answer({
      conflicts: [0],
      schedule: schedule([FLAGPOLE, SOCCER, BOATING], ["1,3,", "1,2,"])
    });
    await flush();
    await useYoursSendsWhatWasShown(element);
    expect(q(element, '[data-id="undo"]').title).toBe(
      "Undo: Placed Swim · Bunk 1 · Monday · Period 2"
    );
  });

  it("a Redo dropped by Use yours is said, and stays on the line after the save", async () => {
    const element = await render(draft([FLAGPOLE, SOCCER], ["1,,", "1,2,"]));
    const placing = later();
    saveSlots.mockReturnValueOnce(placing.promise);
    await fire(chip(element, "a1"), "dragstart");
    await fire(cell(element, "0-1"), "drop");
    await press(cell(element, "0-1"), "z", { ctrlKey: true });
    await press(cell(element, "0-1"), "z", { ctrlKey: true, shiftKey: true });
    placing.answer({
      conflicts: [0],
      schedule: schedule([FLAGPOLE, SOCCER, BOATING], ["1,3,", "1,2,"])
    });
    await flush();
    await useYoursSendsWhatWasShown(element);
    expect(q(element, '[data-id="notice"]').textContent).toBe(
      "Redo wasn't made."
    );
    expect(q(element, '[data-id="announce"]').textContent).toBe(
      "Placed Swim · Bunk 1 · Monday · Period 2. Redo wasn't made."
    );
  });

  it("after a cell left the week, Undo doesn't offer the change that never saved, and doesn't break", async () => {
    const element = await render(draft([FLAGPOLE, SOCCER], ["1,,", "1,2,"]));
    const shorter = schedule([FLAGPOLE, SOCCER], ["1,", "1,2"]);
    shorter.days[0] = {
      ...shorter.days[0],
      blocks: shorter.days[0].blocks.slice(0, 2)
    };
    saveSlots.mockResolvedValueOnce({ conflicts: [0], schedule: shorter });
    // Two-block Boating dropped on Bunk 1's Period 2; Lunch was taken out of the day meanwhile.
    await fire(chip(element, "a2"), "dragstart");
    await fire(cell(element, "0-1"), "drop");
    expect(q(element, '[data-id="notice"]').textContent).toBe(
      "Bunk 1 · Monday · Lunch isn't in the week any more."
    );
    expect(q(element, '[data-id="undo"]').disabled).toBe(true);
    await press(cell(element, "0-1"), "z", { ctrlKey: true });
    await press(cell(element, "0-1"), "z", { ctrlKey: true, shiftKey: true });
    expect(saveSlots).toHaveBeenCalledTimes(1);
  });

  it("an Undo of a change whose block has gone says it can't, instead of breaking", async () => {
    const element = await render(draft([FLAGPOLE, SOCCER], ["1,,", "1,2,"]));
    const shorter = schedule([FLAGPOLE, SWIM, SOCCER], ["1,", "1,3"]);
    shorter.days[0] = {
      ...shorter.days[0],
      blocks: shorter.days[0].blocks.slice(0, 2)
    };
    // Swim placed in Lunch and saved; the server's answer no longer has Lunch.
    saveSlots.mockResolvedValueOnce({ conflicts: [], schedule: shorter });
    await fire(chip(element, "a1"), "dragstart");
    await fire(cell(element, "0-2"), "drop");
    await press(cell(element, "0-1"), "z", { ctrlKey: true });
    expect(q(element, '[data-id="notice"]').textContent).toBe(
      "Can't undo Placed Swim · Bunk 1 · Monday · Lunch: the week has changed."
    );
    expect(saveSlots).toHaveBeenCalledTimes(1);
    expect(q(element, '[data-id="undo"]').disabled).toBe(true);
  });

  it("a time block added inside the change says the bunk's day changed, and nothing saves", async () => {
    const element = await render(draft([FLAGPOLE, SOCCER], ["1,,", "1,2,"]));
    const wider = schedule([FLAGPOLE, SOCCER], ["1,,,", "1,2,,"]);
    const blocks = wider.days[0].blocks;
    wider.days[0] = {
      ...wider.days[0],
      blocks: [
        blocks[0],
        blocks[1],
        {
          id: "t9",
          name: "Rest",
          startTime: "11:00",
          endTime: "11:30",
          gone: false
        },
        blocks[2]
      ]
    };
    saveSlots.mockResolvedValueOnce({ conflicts: [0], schedule: wider });
    await fire(chip(element, "a2"), "dragstart");
    await fire(cell(element, "0-1"), "drop");
    expect(q(element, '[data-id="conflict"]')).toBeNull();
    expect(q(element, '[data-id="notice"]').textContent).toBe(
      "Bunk 1 · Monday has changed. Try again."
    );
    expect(saveSlots).toHaveBeenCalledTimes(1);
    expect(q(element, '[data-id="undo"]').disabled).toBe(true);
  });

  it("a fixed activity now where the change goes stays, and says so", async () => {
    const element = await render(draft([FLAGPOLE, SOCCER], ["1,,", "1,2,"]));
    saveSlots.mockResolvedValueOnce({
      conflicts: [0],
      schedule: schedule([FLAGPOLE, SOCCER], ["1,1,", "1,2,"])
    });
    await fire(chip(element, "a1"), "dragstart");
    await fire(cell(element, "0-1"), "drop");
    expect(q(element, '[data-id="conflict"]')).toBeNull();
    expect(q(element, '[data-id="notice"]').textContent).toBe(
      "Flagpole stays where it is set up."
    );
  });

  it("Redo wasn't made is kept through a second question", async () => {
    const element = await render(draft([FLAGPOLE, SOCCER], ["1,,", "1,2,"]));
    const placing = later();
    saveSlots.mockReturnValueOnce(placing.promise);
    await fire(chip(element, "a1"), "dragstart");
    await fire(cell(element, "0-1"), "drop");
    await press(cell(element, "0-1"), "z", { ctrlKey: true });
    await press(cell(element, "0-1"), "z", { ctrlKey: true, shiftKey: true });
    placing.answer({
      conflicts: [0],
      schedule: schedule([FLAGPOLE, SOCCER, BOATING], ["1,3,", "1,2,"])
    });
    await flush();
    // Use yours meets yet another change (Soccer there now).
    saveSlots.mockResolvedValueOnce({
      conflicts: [0],
      schedule: schedule([FLAGPOLE, SOCCER], ["1,2,", "1,2,"])
    });
    await useYoursSendsWhatWasShown(element);
    await useYoursSendsWhatWasShown(element);
    expect(q(element, '[data-id="notice"]').textContent).toBe(
      "Redo wasn't made."
    );
  });

  it("an Undo after the screen refreshed to someone else's change asks before replacing it", async () => {
    const element = await render(draft([FLAGPOLE, SOCCER], ["1,,", "1,2,"]));
    // Swim placed and saved; by the answer, someone has changed it to Soccer.
    const theirs = schedule([FLAGPOLE, SOCCER], ["1,2,", "1,2,"]);
    saveSlots.mockResolvedValueOnce({ conflicts: [], schedule: theirs });
    await fire(chip(element, "a1"), "dragstart");
    await fire(cell(element, "0-1"), "drop");
    expect(q(element, '[data-id="undo"]').title).toBe(
      "Undo: Placed Swim · Bunk 1 · Monday · Period 2"
    );
    saveSlots.mockResolvedValueOnce({ conflicts: [0], schedule: theirs });
    await press(cell(element, "0-1"), "z", { ctrlKey: true });
    // The Undo expects Swim there: Soccer is someone else's, so it is asked about.
    expect(sentRuns(1)[0].before).toEqual(["A:a1"]);
    expect(rowCells(element)).toEqual(["0|0|1"]);
    expect(q(element, '[data-id="theirs"]').textContent).toBe("Soccer");
    await useYoursSendsWhatWasShown(element);
  });

  it("a Redo after the screen refreshed to someone else's change asks before replacing it", async () => {
    const element = await render(draft([FLAGPOLE, SOCCER], ["1,,", "1,2,"]));
    saveSlots.mockResolvedValueOnce({
      conflicts: [],
      schedule: schedule([FLAGPOLE, SWIM, SOCCER], ["1,2,", "1,3,"])
    });
    await fire(chip(element, "a1"), "dragstart");
    await fire(cell(element, "0-1"), "drop");
    // Undone and saved; by the answer, someone has put Soccer there.
    const theirs = schedule([FLAGPOLE, SOCCER], ["1,2,", "1,2,"]);
    saveSlots.mockResolvedValueOnce({ conflicts: [], schedule: theirs });
    await press(cell(element, "0-1"), "z", { ctrlKey: true });
    saveSlots.mockResolvedValueOnce({ conflicts: [0], schedule: theirs });
    await press(cell(element, "0-1"), "z", { ctrlKey: true, shiftKey: true });
    expect(sentRuns(2)[0].before).toEqual([""]);
    expect(rowCells(element)).toEqual(["0|0|1"]);
    expect(q(element, '[data-id="theirs"]').textContent).toBe("Soccer");
    q(element, '[data-id="keep-theirs"]').click();
    await flush();
    expect(saveSlots).toHaveBeenCalledTimes(3);
    expect(q(element, '[data-id="redo"]').disabled).toBe(true);
  });

  it("a change that couldn't be made stays on the line while the next one saves", async () => {
    const element = await render(draft([FLAGPOLE, SOCCER], ["1,,", "1,2,"]));
    const placing = later();
    const clearing = later();
    const placingAgain = later();
    saveSlots
      .mockReturnValueOnce(placing.promise)
      .mockReturnValueOnce(clearing.promise)
      .mockReturnValueOnce(placingAgain.promise);
    await fire(chip(element, "a1"), "dragstart");
    await fire(cell(element, "0-1"), "drop");
    await press(cell(element, "1-1"), "Delete");
    await fire(chip(element, "a1"), "dragstart");
    await fire(cell(element, "0-2"), "drop");
    placing.answer({
      conflicts: [0],
      schedule: schedule([FLAGPOLE, SOCCER], ["1,1,", "1,2,"])
    });
    await flush();
    clearing.answer({
      conflicts: [],
      schedule: schedule([FLAGPOLE, SOCCER], ["1,1,", "1,,"])
    });
    await flush();
    expect(q(element, '[data-id="notice"]').textContent).toBe(
      "Flagpole stays where it is set up."
    );
    // Said again with the first save after it, which would otherwise talk over it…
    expect(q(element, '[data-id="announce"]').textContent.trim()).toBe(
      "Cleared Bunk 2 · Monday · Period 2. Flagpole stays where it is set up."
    );
    // …and only that one; it stays on the line.
    placingAgain.answer({
      conflicts: [],
      schedule: schedule([FLAGPOLE, SWIM], ["1,1,2", "1,,"])
    });
    await flush();
    expect(saveSlots).toHaveBeenCalledTimes(3);
    // Swim is now twice in Bunk 1's Monday: both get the dot, said once with the save.
    expect(q(element, '[data-id="announce"]').textContent.trim()).toBe(
      "Placed Swim · Bunk 1 · Monday · Lunch. Bunk 1 · Monday · Period 2 · Swim: Twice in a day, and 1 more"
    );
    expect(q(element, '[data-id="notice"]').textContent).toBe(
      "Flagpole stays where it is set up."
    );
    // The director's next change clears it.
    await press(cell(element, "1-1"), "z", { ctrlKey: true });
    expect(q(element, '[data-id="notice"]')).toBeNull();
  });

  it("a refused Undo says it can't be undone, not to try again", async () => {
    const element = await render(draft([FLAGPOLE, SOCCER], ["1,,", "1,2,"]));
    await fire(chip(element, "a1"), "dragstart");
    await fire(cell(element, "0-1"), "drop");
    // Flagpole is now set up where the Undo goes.
    saveSlots.mockResolvedValueOnce({
      conflicts: [0],
      schedule: schedule([FLAGPOLE, SOCCER], ["1,1,", "1,2,"])
    });
    await press(cell(element, "0-1"), "z", { ctrlKey: true });
    expect(q(element, '[data-id="conflict"]')).toBeNull();
    expect(q(element, '[data-id="notice"]').textContent).toBe(
      "Can't undo Placed Swim · Bunk 1 · Monday · Period 2: Flagpole stays where it is set up."
    );
    expect(q(element, '[data-id="redo"]').disabled).toBe(true);
  });

  it("an Undo of a placement with a time block added inside it since says it can't", async () => {
    const element = await render(draft([FLAGPOLE, SOCCER], ["1,,", "1,2,"]));
    // Boating placed in Period 2 and Lunch and saved; by the answer, a Rest block sits between
    // them, and Boating runs through it.
    const wider = schedule([FLAGPOLE, BOATING, SOCCER], ["1,2,^,^", "1,3,,"]);
    const blocks = wider.days[0].blocks;
    wider.days[0] = {
      ...wider.days[0],
      blocks: [
        blocks[0],
        blocks[1],
        {
          id: "t9",
          name: "Rest",
          startTime: "11:00",
          endTime: "11:30",
          gone: false
        },
        blocks[2]
      ]
    };
    saveSlots.mockResolvedValueOnce({ conflicts: [], schedule: wider });
    await fire(chip(element, "a2"), "dragstart");
    await fire(cell(element, "0-1"), "drop");
    expect(sentRuns(0)[0].blockIds).toEqual(["t2", "t3"]);
    await press(cell(element, "0-1"), "z", { ctrlKey: true });
    // Taking back Period 2 and Lunch can't mean Period 2 and Rest.
    expect(saveSlots).toHaveBeenCalledTimes(1);
    expect(q(element, '[data-id="notice"]').textContent).toBe(
      "Can't undo Placed Boating · Bunk 1 · Monday · Period 2: the week has changed."
    );
  });

  it("Keep theirs clears an earlier refusal from the line", async () => {
    const element = await refusedThenAsked();
    q(element, '[data-id="keep-theirs"]').click();
    await flush();
    expect(q(element, '[data-id="notice"]')).toBeNull();
  });

  it("Use yours clears an earlier refusal from the line", async () => {
    const element = await refusedThenAsked();
    q(element, '[data-id="use-yours"]').click();
    await flush();
    expect(q(element, '[data-id="notice"]')).toBeNull();
  });

  it("Redo wasn't made is said once, and not again with the next save", async () => {
    const element = await render(draft([FLAGPOLE, SOCCER], ["1,,", "1,2,"]));
    const placing = later();
    saveSlots.mockReturnValueOnce(placing.promise);
    // Two changes, each undone and redone, all waiting behind the first save.
    await fire(chip(element, "a1"), "dragstart");
    await fire(cell(element, "0-1"), "drop");
    await press(cell(element, "0-1"), "z", { ctrlKey: true });
    await press(cell(element, "0-1"), "z", { ctrlKey: true, shiftKey: true });
    await press(cell(element, "1-1"), "Delete");
    await press(cell(element, "1-1"), "z", { ctrlKey: true });
    await press(cell(element, "1-1"), "z", { ctrlKey: true, shiftKey: true });
    // Each change meets a conflict with nothing of anyone else's to replace: made without a
    // question, and its waiting Undo and Redo are dropped.
    const before = schedule([FLAGPOLE, SOCCER], ["1,,", "1,2,"]);
    const placed = schedule([FLAGPOLE, SWIM, SOCCER], ["1,2,", "1,3,"]);
    saveSlots
      .mockResolvedValueOnce({ conflicts: [], schedule: placed })
      .mockResolvedValueOnce({ conflicts: [0], schedule: placed });
    const cleared = later();
    saveSlots.mockReturnValueOnce(cleared.promise);
    placing.answer({ conflicts: [0], schedule: before });
    await flush();
    expect(q(element, '[data-id="announce"]').textContent.trim()).toBe(
      "Placed Swim · Bunk 1 · Monday · Period 2. Redo wasn't made."
    );
    cleared.answer({
      conflicts: [],
      schedule: schedule([FLAGPOLE, SWIM], ["1,2,", "1,,"])
    });
    await flush();
    expect(saveSlots).toHaveBeenCalledTimes(4);
    expect(q(element, '[data-id="notice"]').textContent).toBe(
      "Redo wasn't made."
    );
    expect(q(element, '[data-id="announce"]').textContent.trim()).toBe(
      "Cleared Bunk 2 · Monday · Period 2"
    );
  });

  it("Already done is said once, not with the next save", async () => {
    const element = await render(draft([FLAGPOLE, SOCCER], ["1,,", "1,2,"]));
    const placing = later();
    const clearing = later();
    saveSlots
      .mockReturnValueOnce(placing.promise)
      .mockReturnValueOnce(clearing.promise);
    await fire(chip(element, "a1"), "dragstart");
    await fire(cell(element, "0-1"), "drop");
    await press(cell(element, "1-1"), "Delete");
    // Someone else already placed Swim there.
    const placed = schedule([FLAGPOLE, SWIM, SOCCER], ["1,2,", "1,3,"]);
    placing.answer({ conflicts: [0], schedule: placed });
    await flush();
    expect(q(element, '[data-id="notice"]').textContent).toBe("Already done.");
    clearing.answer({
      conflicts: [],
      schedule: schedule([FLAGPOLE, SWIM], ["1,2,", "1,,"])
    });
    await flush();
    expect(q(element, '[data-id="announce"]').textContent.trim()).toBe(
      "Cleared Bunk 2 · Monday · Period 2"
    );
  });
});

/** A refusal on the line (the first change), then a question about the second. */
async function refusedThenAsked() {
  const element = await render(draft([FLAGPOLE, SOCCER], ["1,,", "1,2,"]));
  const placing = later();
  saveSlots.mockReturnValueOnce(placing.promise);
  await fire(chip(element, "a1"), "dragstart");
  await fire(cell(element, "0-1"), "drop");
  await press(cell(element, "1-1"), "Delete");
  // Flagpole is now set up in Bunk 1 · Period 2, and someone put Boating in Bunk 2 · Period 2.
  const changed = schedule([FLAGPOLE, BOATING], ["1,1,", "1,2,"]);
  saveSlots.mockResolvedValueOnce({ conflicts: [0], schedule: changed });
  placing.answer({ conflicts: [0], schedule: changed });
  await flush();
  expect(q(element, '[data-id="notice"]').textContent).toBe(
    "Flagpole stays where it is set up."
  );
  expect(q(element, '[data-id="conflict"]')).not.toBeNull();
  return element;
}

describe("c-manual-build: the drawer, holding and the outlines (ADR 0008 part 8)", () => {
  // The fixture's activities as setup records, so the checks know their goals and limits:
  // Swim 1 to 2 a week, Boating (two blocks) any number, Soccer 2 to 3.
  const RECORDS = nsRecord([
    {
      Id: "a1",
      Name: "Swim",
      TimesPerWeekMin__c: 1,
      TimesPerWeekMax__c: 2,
      NoGroupLimit__c: true
    },
    {
      Id: "a2",
      Name: "Boating",
      Length__c: 2,
      NoWeeklyMax__c: true,
      NoGroupLimit__c: true
    },
    {
      Id: "a3",
      Name: "Soccer",
      TimesPerWeekMin__c: 2,
      TimesPerWeekMax__c: 3,
      NoGroupLimit__c: true
    }
  ]);
  const withRecords = () => ({
    ...draft(MONDAY_ITEMS, MONDAY_ROWS),
    activityRecords: RECORDS
  });
  const classed = (element, name) =>
    [...grid(element).shadowRoot.querySelectorAll(`.${name}`)].map(
      (c) => c.dataset.cell
    );

  afterEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
    jest.clearAllMocks();
  });

  it("has how many activities are short, those first, each tile's numbers in the counter's words", async () => {
    const element = await render(withRecords());
    const drawer = palette(element);
    // Swim: one a week for Bunk 1 (Bunk 1 has it); Soccer: two each for two bunks, Bunk 2 has 1.
    // Three Soccer are missing: one activity.
    expect(drawer.short).toBe(1);
    expect(q(element, "c-week-checks").measure.under.count).toBe(3);
    expect(drawer.tiles.map((t) => [t.name, t.words])).toEqual([
      ["Soccer", "1 of 4"],
      ["Boating", "0 placed"],
      ["Swim", "1 of 1"]
    ]);
    // On the grid's columns: two bunks.
    expect(drawer.columns).toBe(2);
  });

  const tell = async (element, name, detail) => {
    palette(element).dispatchEvent(new CustomEvent(name, { detail }));
    await flush();
  };
  const names = (element) => palette(element).tiles.map((t) => t.name);

  it("Short of Goal shows as many activities as its count, and typing takes its place", async () => {
    const element = await render(withRecords());
    await tell(element, "filter", { value: "boat" });
    await tell(element, "shortonly", { on: true });
    expect(palette(element).shortOnly).toBe(true);
    // What was typed goes: every short one shows.
    expect(palette(element).filter).toBe("");
    expect(names(element)).toEqual(["Soccer"]);
    expect(names(element)).toHaveLength(palette(element).short);
    await tell(element, "filter", { value: "boat" });
    expect(palette(element).shortOnly).toBe(false);
    expect(names(element)).toEqual(["Boating"]);
    await tell(element, "filter", { value: "" });
    expect(names(element)).toEqual(["Soccer", "Boating", "Swim"]);
  });

  it("the last short one placed takes Short of Goal off, and Undo doesn't put it on again", async () => {
    // Once a week is Soccer's goal: Bunk 2 has it, Bunk 1 doesn't.
    const start = withRecords();
    const activities = start.activities.map((one) => ({
      ...one,
      minPerWeek: Math.min(one.minPerWeek || 0, 1)
    }));
    const element = await render({ ...start, activities });
    await tell(element, "shortonly", { on: true });
    expect(names(element)).toEqual(["Soccer"]);
    chip(element, "a3").click();
    await flush();
    saveSlots.mockResolvedValueOnce({
      conflicts: [],
      schedule: schedule(MONDAY_ITEMS, ["1,2,3", "1,3,"])
    });
    await press(cell(element, "0-2"), " ");
    await flush();
    expect(palette(element).short).toBe(0);
    expect(palette(element).shortOnly).toBe(false);
    // All of them, Soccer still in the place it had.
    expect(names(element)).toEqual(["Soccer", "Boating", "Swim"]);
    await press(cell(element, "0-2"), "z", { ctrlKey: true });
    await flush();
    expect(palette(element).short).toBe(1);
    expect(palette(element).shortOnly).toBe(false);
  });

  // LOCK-4.17
  it("the tiles keep their places while things are placed, and short ones lead again on another day", async () => {
    const start = withRecords();
    const activities = start.activities.map((one) => ({
      ...one,
      minPerWeek: Math.min(one.minPerWeek || 0, 1)
    }));
    const element = await render({ ...start, activities });
    expect(names(element)).toEqual(["Soccer", "Boating", "Swim"]);
    saveSlots.mockResolvedValueOnce({
      conflicts: [],
      schedule: schedule(MONDAY_ITEMS, ["1,2,3", "1,3,"])
    });
    chip(element, "a3").click();
    await press(cell(element, "0-2"), " ");
    await flush();
    // None is short now, and nothing moved.
    expect(palette(element).short).toBe(0);
    expect(names(element)).toEqual(["Soccer", "Boating", "Swim"]);
    q(element, '[data-id="day-pills"] button[data-index="1"]').click();
    await flush();
    expect(names(element)).toEqual(["Boating", "Soccer", "Swim"]);
  });

  /** Once a week is every goal, and Soccer put in Bunk 1's Lunch: nothing is short any more. */
  const allPlaced = async (extra = {}) => {
    const start = { ...withRecords(), ...extra };
    const activities = start.activities.map((one) => ({
      ...one,
      minPerWeek: Math.min(one.minPerWeek || 0, 1)
    }));
    const element = await render({ ...start, activities });
    saveSlots.mockResolvedValueOnce({
      conflicts: [],
      schedule: schedule(MONDAY_ITEMS, ["1,2,3", "1,3,"])
    });
    chip(element, "a3").click();
    await press(cell(element, "0-2"), " ");
    await flush();
    expect(names(element)).toEqual(["Soccer", "Boating", "Swim"]);
    return element;
  };
  const choose = async (element, selector) => {
    q(element, selector).click();
    await flush();
  };

  // LOCK-4.17
  it("back from Activity View the tiles are sorted again", async () => {
    const element = await allPlaced();
    await choose(element, 'button[data-view="activity"]');
    expect(palette(element)).toBeNull();
    await choose(element, 'button[data-view="day"]');
    expect(names(element)).toEqual(["Boating", "Soccer", "Swim"]);
  });

  // LOCK-4.17
  it("and back from a day a special day replaces", async () => {
    const element = await allPlaced({
      specials: { days: [{ dateValue: "2026-06-30", name: "Visiting Day" }] }
    });
    await choose(element, '[data-id="day-pills"] button[data-index="1"]');
    expect(palette(element)).toBeNull();
    await choose(element, '[data-id="day-pills"] button[data-index="0"]');
    expect(names(element)).toEqual(["Boating", "Soccer", "Swim"]);
  });

  // LOCK-4.17
  it("a filter and Short of Goal hide tiles and bring them back in their places", async () => {
    const element = await allPlaced();
    await tell(element, "filter", { value: "s" });
    expect(names(element)).toEqual(["Soccer", "Swim"]);
    await tell(element, "filter", { value: "" });
    expect(names(element)).toEqual(["Soccer", "Boating", "Swim"]);
    await tell(element, "shortonly", { on: true });
    await tell(element, "filter", { value: "" });
    expect(names(element)).toEqual(["Soccer", "Boating", "Swim"]);
  });

  // LOCK-4.17
  it("an activity added from a cell goes after the others, which stay", async () => {
    const element = await allPlaced();
    addActivity.mockResolvedValue({
      id: "a7",
      name: "Archery",
      length: 1,
      notFor: []
    });
    await press(cell(element, "0-2"), "Enter");
    const input = q(element, '[data-id="slot-input"]');
    input.value = "Archery";
    input.dispatchEvent(new CustomEvent("input"));
    await flush();
    await press(input, "Enter");
    await flush();
    expect(names(element)).toEqual(["Soccer", "Boating", "Swim", "Archery"]);
  });

  // LOCK-4.17
  it("a week built again starts with its short ones", async () => {
    const element = await allPlaced();
    const editor = q(element, "c-week-editor");
    const shown = withRecords();
    editor.restored({
      ...shown,
      activities: shown.activities.map((one) => ({
        ...one,
        minPerWeek: one.id === "a1" ? 2 : 0
      }))
    });
    await flush();
    expect(names(element)[0]).toBe("Swim");
  });

  const clicked = async (target) => {
    target.focus();
    target.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 })
    );
    await flush();
  };
  const cellFocused = (element) =>
    grid(element).shadowRoot.activeElement?.dataset.cell;

  // LOCK-4.15
  it("picked with the mouse the keys stay on the tile, where Escape lets go; from the keyboard they go to the week", async () => {
    const element = await render(withRecords());
    await clicked(chip(element, "a3"));
    expect(palette(element).pickedId).toBe("a3");
    expect(cellFocused(element)).toBeUndefined();
    expect(palette(element).shadowRoot.activeElement).toBe(chip(element, "a3"));
    await press(palette(element), "Escape");
    expect(palette(element).pickedId).toBeNull();
    chip(element, "a3").click();
    await flush();
    expect(cellFocused(element)).toBe("0-0");
  });

  // LOCK-4.15
  it("a key on a cell out of sight only shows it, held down too; the next press changes it", async () => {
    const element = await render(withRecords());
    const bring = jest.spyOn(grid(element), "bring").mockReturnValue(true);
    const swim = cell(element, "0-1");
    await press(swim, "Delete");
    await press(swim, "Delete", { repeat: true });
    expect(bring).toHaveBeenCalledTimes(1);
    expect(bring.mock.calls[0][0]).toBe("0-1");
    // Nothing else tells a screen reader why the key did nothing.
    expect(q(element, '[data-id="announce"]').textContent.trim()).toBe(
      "Bunk 1 · Monday · Period 2: Swim. Press again."
    );
    expect(saveSlots).not.toHaveBeenCalled();
    bring.mockReturnValue(false);
    await press(swim, "Delete");
    expect(saveSlots).toHaveBeenCalledTimes(1);
  });

  // LOCK-4.15
  it("a key from a cell the week no longer has shows and says nothing", async () => {
    const element = await render(withRecords());
    const bring = jest.spyOn(grid(element), "bring").mockReturnValue(true);
    grid(element).dispatchEvent(
      new CustomEvent("cellkey", { detail: { key: "9-9", repeat: false } })
    );
    await flush();
    expect(bring).not.toHaveBeenCalled();
    expect(q(element, '[data-id="announce"]').textContent).toBe("");
    // Nothing is left waiting: the next cell's key is asked about as ever.
    bring.mockReturnValue(false);
    await press(cell(element, "0-1"), "Delete");
    expect(saveSlots).toHaveBeenCalledTimes(1);
  });

  // LOCK-4.15, LOCK-4.16
  it("a letter on a cell out of sight opens its box all the same, with the letter in", async () => {
    const element = await render(withRecords());
    const bring = jest.spyOn(grid(element), "bring").mockReturnValue(true);
    await press(cell(element, "0-2"), "S");
    expect(bring).toHaveBeenCalledTimes(1);
    expect(q(element, '[data-id="slot-input"]').value).toBe("S");
    // The box has opened: nothing to press again.
    expect(q(element, '[data-id="announce"]').textContent).not.toContain(
      "again"
    );
    expect(saveSlots).not.toHaveBeenCalled();
  });

  // LOCK-4.14
  it.each([
    ["a tile", (element) => chip(element, "a1")],
    ["a cell", (element) => cell(element, "0-1")]
  ])(
    "a drag lets go of what was picked up before, dragging %s",
    async (_, from) => {
      const element = await render(withRecords());
      chip(element, "a3").click();
      await flush();
      expect(palette(element).pickedId).toBe("a3");
      await fire(from(element), "dragstart");
      await fire(palette(element), "dragend");
      expect(palette(element).pickedId).toBeNull();
      // So the next plain click on a cell puts nothing there.
      cell(element, "0-2").click();
      await flush();
      expect(saveSlots).not.toHaveBeenCalled();
    }
  );

  // LOCK-4.14
  it.each(["event", "elective"])(
    "so does a drag of an %s's tile",
    async (kind) => {
      const element = await render(withRecords());
      chip(element, "a3").click();
      await flush();
      await tell(element, `${kind}dragstart`, { id: "x1" });
      await fire(palette(element), "dragend");
      expect(palette(element).pickedId).toBeNull();
    }
  );

  // LOCK-4.16
  it("typing on a cell opens its typing box with the letter in", async () => {
    const element = await render(withRecords());
    chip(element, "a3").click();
    await flush();
    await press(cell(element, "0-2"), "b");
    // What was held is let go, not put down by the letter.
    expect(palette(element).pickedId).toBeNull();
    const input = q(element, '[data-id="slot-input"]');
    expect(input.value).toBe("b");
    expect(
      [
        ...q(element, '[data-id="slot-editor"]').querySelectorAll(".option")
      ].map((one) => one.textContent)
    ).toEqual(["Boating", 'Add "b" to activities']);
    expect(saveSlots).not.toHaveBeenCalled();
  });

  it("a tile under the pointer outlines its activity's cells; leaving it takes them away", async () => {
    const element = await render(withRecords());
    chip(element, "a3").dispatchEvent(new CustomEvent("mouseenter"));
    await flush();
    expect(classed(element, "cell_same")).toEqual(["1-1"]);
    expect(classed(element, "cell_fits")).toEqual([]);
    chip(element, "a3").dispatchEvent(new CustomEvent("mouseleave"));
    await flush();
    expect(classed(element, "cell_same")).toEqual([]);
  });

  it("holding a tile draws fits here on the Open cells it fits, by the checks that draw the marks", async () => {
    const element = await render(withRecords());
    // Soccer fits Bunk 1's Lunch; Bunk 2 isn't at camp then.
    chip(element, "a3").click();
    await flush();
    expect(classed(element, "cell_fits")).toEqual(["0-2"]);
    expect(classed(element, "cell_same")).toEqual(["1-1"]);
    // Escape lets go: no outlines.
    await press(cell(element, "0-2"), "Escape");
    expect(classed(element, "cell_fits")).toEqual([]);
    expect(classed(element, "cell_same")).toEqual([]);
    // Swim there would be Bunk 1's second Swim on Monday: a new mark, so it doesn't fit.
    chip(element, "a1").click();
    await flush();
    expect(classed(element, "cell_fits")).toEqual([]);
    expect(classed(element, "cell_same")).toEqual(["0-1"]);
    await press(cell(element, "0-2"), "Escape");
    // Boating runs two blocks: Lunch is the last, so it can't fit there whole.
    chip(element, "a2").click();
    await flush();
    expect(classed(element, "cell_fits")).toEqual([]);
  });

  it("dragging a tile holds it until the drag ends", async () => {
    const element = await render(withRecords());
    await fire(chip(element, "a3"), "dragstart");
    expect(classed(element, "cell_fits")).toEqual(["0-2"]);
    // The drag ends on the tile it started from, and the end reaches the page.
    chip(element, "a3").dispatchEvent(
      new CustomEvent("dragend", { bubbles: true, composed: true })
    );
    await flush();
    expect(classed(element, "cell_fits")).toEqual([]);
  });

  it("placing the held activity where it fits leaves no new mark", async () => {
    const element = await render(withRecords());
    chip(element, "a3").click();
    await flush();
    await press(cell(element, "0-2"), " ");
    expect(sentRuns()).toEqual([
      expect.objectContaining({ firstBlockId: "t3", after: ["A:a3"] })
    ]);
    expect(cell(element, "0-2").querySelector("c-dot")).toBeNull();
  });

  it("the drawer is the same in Group View, counting the one bunk", async () => {
    const element = await render(withRecords());
    q(element, '[data-view="group"]').click();
    await flush();
    const drawer = palette(element);
    // Bunk 1: Soccer 0 of 2 (it has none), Swim 1 of 1.
    expect(drawer.short).toBe(1);
    expect(drawer.tiles[0]).toMatchObject({ name: "Soccer", words: "0 of 2" });
    // Group View's columns are the days.
    expect(drawer.columns).toBe(2);
  });
});
