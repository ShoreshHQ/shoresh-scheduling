/**
 * Hand editing on the Generated Schedule screen (ADR 0010 §38): the shared week editor embedded
 * with this screen's saver, locks, Lock menu and checks. One test per connection, each failing if
 * that connection is taken away. Synthetic data only.
 */
import { createElement } from "lwc";
import GeneratedSchedule from "c/generatedSchedule";
import {
  chooseLock,
  editorRoot,
  expectCleanGrid,
  find,
  lockLabels,
  lockRows,
  whyAt,
  whyLines
} from "test-support/week-editor";
import getInputs from "@salesforce/apex/GeneratedScheduleController.getInputs";
import saveWeekOnServer from "@salesforce/apex/GeneratedScheduleController.saveWeek";
import setLocksOnServer from "@salesforce/apex/GeneratedScheduleController.setLocks";
import saveSlots from "@salesforce/apex/GeneratedScheduleController.saveSlots";
import addOnGenerated from "@salesforce/apex/GeneratedScheduleController.addActivity";
import addOnManualBuild from "@salesforce/apex/ManualBuildController.addActivity";
import removeOnGenerated from "@salesforce/apex/AddedActivityController.removeFromGenerated";
import { buildTerms } from "c/terms";
import { nsRecord } from "test-support/namespace";
import { PROGRAM, SCHEDULE, SMALL, WEEK, camp, keeping } from "./data/camp";
import { flush, until } from "test-support/flush";

const SETUP = nsRecord({
  season: { Id: "a0Z000000000001AAA", Name: "Summer 2026" },
  weeks: [{ Id: WEEK, Name: "Week 1" }],
  programs: [
    {
      program: { Id: PROGRAM, Name: "Main", Monday__c: true },
      divisions: [
        {
          division: { Id: "a0D000000000001AAA", Name: "Juniors" },
          groups: [{ Id: "a0G000000000001AAA" }]
        }
      ],
      timeBlocks: [{ Id: "a0B000000000001AAA", Name: "Period 1" }]
    }
  ],
  activities: [{ Id: "a0A000000000001AAA", Name: "Swim" }],
  locations: []
});
const terms = buildTerms([
  { term: "Group", singular: "Bunk", plural: "Bunks", isCustom: true }
]);

const slow = () => {
  const held = {};
  held.promise = new Promise((resolve) => {
    held.answer = resolve;
  });
  return held;
};

/**
 * A saved week (SMALL: Flag, Period 1, Period 2, Period 3; Bunk 2 mornings only): Bunk 1 swims in
 * Period 1 both days; rows and locks per day can be given.
 */
function savedWeek({ rows = ["1,2,,", "1,,,"], locks = [], revision } = {}) {
  const inputs = camp({ ...SMALL, scheduleId: SCHEDULE });
  const swim = {
    kind: "A",
    id: inputs.activities[0].Id,
    name: "Swim",
    gone: false
  };
  inputs.days = inputs.days.map((day, d) => ({
    ...day,
    items: [...day.items, swim],
    rows: d === 0 ? rows : ["1,2,,", "1,,,"],
    locks: locks[d] || undefined
  }));
  if (revision) {
    inputs.revision = revision;
  }
  return inputs;
}

/** saveSlots's answer: the week as saved now (Monday's rows and locks), at a revision. */
function slotAnswer(rows, mondayLocks, revision = "2026-06-29:2|2026-06-30:1") {
  const week = savedWeek({ rows });
  return {
    conflicts: [],
    revision,
    schedule: {
      schedule: { id: SCHEDULE },
      days: week.days.map((day, d) => ({
        ...day,
        locks: d === 0 ? mondayLocks : []
      }))
    }
  };
}

async function render(inputs = savedWeek(), setup = SETUP) {
  getInputs.mockResolvedValue(inputs);
  const element = createElement("c-generated-schedule", {
    is: GeneratedSchedule
  });
  element.terms = terms;
  element.setup = setup;
  document.body.appendChild(element);
  await flush();
  return element;
}

const q = (element, selector) => find(element, selector);
const editor = (element) => q(element, "c-week-editor");
const grid = (element) => q(element, '[data-id="edit-grid"]');
const cellAt = (element, key) =>
  grid(element).shadowRoot.querySelector(`[data-cell="${key}"]`);
const textAt = (element, key) =>
  cellAt(element, key).querySelector(".cell-name").textContent;
const lockAt = (element, key) => {
  const words = cellAt(element, key).querySelector(
    '.cell-lock [data-id="lock-words"]'
  );
  return words ? words.textContent : null;
};
// Lock's choices are in the rail's Edit menu (ADR 0010 §58).
const menuLabels = (element) => lockLabels(element);
const action = (element, name) => q(element, `[data-id="build-${name}"]`);
const notice = (element) => {
  const line = editorRoot(element).querySelector('[data-id="notice"]');
  return line ? line.textContent : null;
};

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

/** Clears Bunk 1's Monday Period 1 (Swim) by hand. */
async function clearSwim(element) {
  await press(cellAt(element, "0-1"), "Delete");
}

/** Try another meets someone else's save: the conflict box with Reload shows. */
async function conflictShown(element) {
  saveWeekOnServer.mockImplementationOnce(
    keeping({
      conflict: true,
      message: "Someone else changed this schedule since you opened it."
    })
  );
  action(element, "TryAnother").click();
  await until(() => q(element, '[data-id="conflict"]') !== null);
}

/** The slot of the editor a node of this screen is drawn in, and whether it comes after the rail. */
function underToolbar(element, node) {
  const slot = node.assignedSlot;
  const toolbar = editorRoot(element).querySelector(".bar");
  return {
    slot: slot ? slot.name : null,
    after: !!(
      slot &&
      toolbar.compareDocumentPosition(slot) & Node.DOCUMENT_POSITION_FOLLOWING
    )
  };
}

describe("hand editing on the Generated Schedule screen", () => {
  afterEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
    jest.resetAllMocks();
  });

  it("draws the week in the shared editor, with Undo and the activity list", async () => {
    const element = await render();
    expect(editor(element)).not.toBeNull();
    expect(textAt(element, "0-1")).toBe("Swim");
    expect(q(element, '[data-id="undo"]')).not.toBeNull();
    expect(q(element, "c-build-palette")).not.toBeNull();
  });

  // Greg 2026-12-25: Week, the days, the views, Build, Edit, and Publish at the right end.
  it("keeps one bar, in Greg's order", async () => {
    const element = await render();
    // No second row of the screen's own: the editor's bar holds it all.
    expect(element.shadowRoot.querySelector(".bar")).toBeNull();
    const bar = editorRoot(element).querySelector(".bar");
    const inBar = (selector) => bar.querySelector(selector);
    const build = inBar('[data-id="build-menu"]');
    const edit = inBar('[data-id="edit-menu"]');
    // Every build action is in Build; Lock is with the other hand edits, in Edit.
    ["Rebuild", "TryAnother", "FillOpen", "StartOver"].forEach((name) =>
      expect(action(element, name).parentElement).toBe(build)
    );
    expect(lockRows(element)[0].parentElement).toBe(edit);
    [
      q(element, '[data-id="week"]').assignedSlot,
      inBar('[data-id="day-pills"]'),
      inBar('[role="group"][aria-label="View"]'),
      build,
      edit,
      inBar('[data-id="messages"]'),
      q(element, '[data-id="publish-menu"]').assignedSlot
    ].reduce((before, after) => {
      expect(bar.contains(after)).toBe(true);
      expect(
        before.compareDocumentPosition(after) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
      return after;
    });
    expect(
      editorRoot(element)
        .querySelector('[data-id="edit-menu"]')
        .contains(q(element, '[data-id="undo"]'))
    ).toBe(true);
  });

  it("a hand edit is saved through Generated's slot save, naming the marks seen, and shows no padlock", async () => {
    const element = await render(savedWeek({ rows: ["1,,,", "1,,,"] }));
    saveSlots.mockReturnValue(new Promise(() => {}));
    // Bunk 1's Monday Period 2: Swim typed in.
    await press(cellAt(element, "0-2"), "Enter");
    const input = q(element, '[data-id="slot-input"]');
    input.value = "swim";
    input.dispatchEvent(new CustomEvent("input"));
    await flush();
    await press(input, "Enter");
    expect(saveSlots).toHaveBeenCalledTimes(1);
    const request = saveSlots.mock.calls[0][0].request;
    expect(request.scheduleId).toBe(SCHEDULE);
    expect(request.revision).toBe("2026-06-29:1");
    const [run] = request.edits[0].runs;
    expect(run.after).toEqual([`A:${savedWeek().activities[0].Id}`]);
    expect(run.locksBefore).toEqual([""]);
    // Shown at once, and nobody locked it (LOCK-1.1).
    expect(textAt(element, "0-2")).toBe("Swim");
    expect(lockAt(element, "0-2")).toBeNull();
    expect(saveWeekOnServer).not.toHaveBeenCalled();
  });

  it("the week saved by a hand edit replaces the screen's: Rebuild builds on its revision and locks", async () => {
    const element = await render();
    saveSlots.mockResolvedValue(
      slotAnswer(["1,,,", "1,,,"], [",,,", ",,,"], "2026-06-29:7|2026-06-30:1")
    );
    await clearSwim(element);
    expect(saveSlots).toHaveBeenCalledTimes(1);
    saveWeekOnServer.mockImplementation(
      keeping({
        conflict: false,
        scheduleId: SCHEDULE,
        revision: "2026-06-29:8|2026-06-30:2",
        versionId: null,
        locks: []
      })
    );
    action(element, "Rebuild").click();
    await until(() => saveWeekOnServer.mock.calls.length > 0);
    await flush();
    expect(saveWeekOnServer.mock.calls[0][0].request.revision).toBe(
      "2026-06-29:7|2026-06-30:1"
    );
  });

  it("builds, Lock and the week picker wait while a hand edit saves", async () => {
    const element = await render();
    const held = slow();
    saveSlots.mockReturnValue(held.promise);
    await clearSwim(element);
    expect(action(element, "Rebuild").disabled).toBe(true);
    expect(action(element, "TryAnother").disabled).toBe(true);
    expect(lockRows(element).every((row) => row.disabled)).toBe(true);
    expect(q(element, '[data-id="week"]').disabled).toBe(true);
    held.answer(slotAnswer(["1,,,", "1,,,"], [",,,", ",,,"]));
    await flush();
    expect(action(element, "Rebuild").disabled).toBe(false);
    expect(action(element, "TryAnother").disabled).toBe(false);
    expect(q(element, '[data-id="week"]').disabled).toBe(false);
  });

  it("a second hand edit made while the first saves is sent from the first's revision, and Rebuild from the second's", async () => {
    const element = await render();
    const first = slow();
    const second = slow();
    saveSlots
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    await clearSwim(element);
    // Bunk 1's Monday Period 2: Swim typed in while the clear still saves.
    await press(cellAt(element, "0-2"), "Enter");
    const input = q(element, '[data-id="slot-input"]');
    input.value = "swim";
    input.dispatchEvent(new CustomEvent("input"));
    await flush();
    await press(input, "Enter");
    expect(saveSlots).toHaveBeenCalledTimes(1);
    first.answer(
      slotAnswer(["1,,,", "1,,,"], [",,,", ",,,"], "2026-06-29:2|2026-06-30:1")
    );
    await flush();
    expect(saveSlots).toHaveBeenCalledTimes(2);
    expect(saveSlots.mock.calls[1][0].request.revision).toBe(
      "2026-06-29:2|2026-06-30:1"
    );
    second.answer(
      slotAnswer(
        ["1,1,,", "1,,,"],
        [",1,,", ",,,"],
        "2026-06-29:3|2026-06-30:1"
      )
    );
    await flush();
    saveWeekOnServer.mockImplementation(
      keeping({
        conflict: false,
        scheduleId: SCHEDULE,
        revision: "2026-06-29:4|2026-06-30:2",
        versionId: null,
        locks: []
      })
    );
    action(element, "Rebuild").click();
    await until(() => saveWeekOnServer.mock.calls.length > 0);
    await flush();
    expect(saveWeekOnServer.mock.calls[0][0].request.revision).toBe(
      "2026-06-29:3|2026-06-30:1"
    );
  });

  it("holding a drawer tile outlines its cells and marks only Open cells it fits, as on Manual Build", async () => {
    const element = await render(savedWeek());
    const drawer = q(element, "c-build-palette");
    const swim = drawer.tiles.find((t) => t.name === "Swim");
    expect(swim).toBeTruthy();
    drawer.shadowRoot.querySelector(`[data-id="${swim.id}"]`).click();
    await flush();
    const root = q(element, '[data-id="edit-grid"]').shadowRoot;
    const fits = [...root.querySelectorAll(".cell_fits")];
    expect(fits.length).toBeGreaterThan(0);
    fits.forEach((c) => expect(c.className).toContain("cell_open"));
    const same = [...root.querySelectorAll(".cell_same")];
    expect(same.length).toBeGreaterThan(0);
    same.forEach((c) =>
      expect(c.querySelector(".cell-name").textContent).toBe("Swim")
    );
  });

  // LOCK-6.1
  it("shows the locks the week has, each lock with its words (it needs no legend)", async () => {
    const element = await render(savedWeek({ locks: [[",1,,", ",,,"]] }));
    expect(lockAt(element, "0-1")).toBe("Locked");
    expect(lockAt(element, "0-2")).toBeNull();
    const legend = q(element, '[data-id="edit-grid"]').shadowRoot.querySelector(
      '[data-id="legend"]'
    );
    expect(legend ? legend.textContent : "").not.toContain("Locked");
  });

  it("a cell changed by hand has no padlock, takes typing, and is offered a Lock, never an Unlock", async () => {
    const element = await render(savedWeek({ locks: [[",2,,", ",,,"]] }));
    const cell = cellAt(element, "0-1");
    expect(lockAt(element, "0-1")).toBeNull();
    cell.dispatchEvent(
      new CustomEvent("focusin", { bubbles: true, composed: true })
    );
    await flush();
    const offered = menuLabels(element);
    expect(offered).toContain("Lock Bunk 1 · Monday · Period 1");
    expect(offered).not.toContain("Unlock Bunk 1 · Monday · Period 1");
    await press(cell, "Enter");
    expect(q(element, '[data-id="slot-editor"]')).not.toBeNull();
  });

  it("after another cell is changed, one cleared by hand is still said in the Why list and not counted as to fill", async () => {
    const element = await render(savedWeek({ locks: [[",,2,", ",,,"]] }));
    const measured = () => q(element, "c-week-checks").measure;
    const said = () =>
      measured()
        .open.map((line) => line.text)
        .filter((text) => text.includes("by hand"));
    const { total } = measured();
    expect(said()).toEqual(["Bunk 1 · Monday · Period 2: Cleared by hand"]);
    saveSlots.mockReturnValue(new Promise(() => {}));
    await clearSwim(element);
    await flush();
    expect(saveSlots).toHaveBeenCalledTimes(1);
    expect(said()).toEqual(["Bunk 1 · Monday · Period 2: Cleared by hand"]);
    expect(measured().total).toBe(total);
  });

  it("Enter on a locked cell doesn't unlock it: the Lock menu offers its Unlock, the line says it is locked, and focus stays on the cell", async () => {
    const element = await render(savedWeek({ locks: [[",1,,", ",,,"]] }));
    const cell = cellAt(element, "0-1");
    await press(cell, "Enter");
    expect(setLocksOnServer).not.toHaveBeenCalled();
    expect(q(element, '[data-id="slot-editor"]')).toBeNull();
    expect(menuLabels(element)).toContain("Unlock Bunk 1 · Monday · Period 1");
    expect(notice(element)).toBe("Locked: Bunk 1 · Monday · Period 1");
    expect(grid(element).shadowRoot.activeElement).toBe(cell);
  });

  it("the cell keyboard focus reaches in the editor is the one the Lock menu offers", async () => {
    const element = await render();
    cellAt(element, "0-2").dispatchEvent(
      new CustomEvent("focusin", { bubbles: true, composed: true })
    );
    await flush();
    expect(menuLabels(element)).toContain("Lock Bunk 1 · Monday · Period 2");
  });

  it("an Unlock from the menu reaches the editor: the line saying it is locked goes, and the cell can be typed into again", async () => {
    const element = await render(savedWeek({ locks: [[",1,,", ",,,"]] }));
    await press(cellAt(element, "0-1"), "Enter");
    expect(notice(element)).toBe("Locked: Bunk 1 · Monday · Period 1");
    const unlocked = savedWeek();
    setLocksOnServer.mockResolvedValue({
      conflict: false,
      revision: "2026-06-29:2|2026-06-30:1",
      schedule: {
        schedule: { id: SCHEDULE },
        days: unlocked.days.map((day) => ({ ...day, locks: [] }))
      }
    });
    chooseLock(element, "Unlock Bunk 1 · Monday · Period 1");
    await flush();
    expect(lockAt(element, "0-1")).toBeNull();
    expect(notice(element)).toBeNull();
    await press(cellAt(element, "0-1"), "Enter");
    expect(q(element, '[data-id="slot-editor"]')).not.toBeNull();
  });

  // LOCK-5.2
  it("a Lock chosen from the menu after a hand edit stays when the edit is undone", async () => {
    const element = await render(savedWeek({ rows: ["1,,,", "1,,,"] }));
    const swimAt = ["1,,2,", "1,,,"];
    saveSlots.mockResolvedValueOnce(slotAnswer(swimAt, [",,2,", ",,,"]));
    // Swim typed into Bunk 1's Monday Period 2: saved, and nobody locked it.
    await press(cellAt(element, "0-2"), "Enter");
    const input = q(element, '[data-id="slot-input"]');
    input.value = "swim";
    input.dispatchEvent(new CustomEvent("input"));
    await flush();
    await press(input, "Enter");
    expect(lockAt(element, "0-2")).toBe(null);
    const choose = async (label, mondayLocks, revision) => {
      setLocksOnServer.mockResolvedValueOnce(
        slotAnswer(swimAt, mondayLocks, revision)
      );
      cellAt(element, "0-2").dispatchEvent(
        new CustomEvent("focusin", { bubbles: true, composed: true })
      );
      await flush();
      chooseLock(element, label);
      await flush();
    };
    // The director locks it from the Lock menu, unlocks it, then locks it again.
    const cell = "Bunk 1 · Monday · Period 2";
    const revisionOf = (n) => `2026-06-29:${n}|2026-06-30:1`;
    await choose(`Lock ${cell}`, [",,3,", ",,,"], revisionOf(3));
    await choose(`Unlock ${cell}`, [",,2,", ",,,"], revisionOf(4));
    await choose(`Lock ${cell}`, [",,3,", ",,,"], revisionOf(5));
    saveSlots.mockReturnValueOnce(new Promise(() => {}));
    q(element, '[data-id="undo"]').click();
    await flush();
    const [run] = saveSlots.mock.calls[1][0].request.edits[0].runs;
    expect(run.after).toEqual([""]);
    expect(run.locksAfter).toEqual(["1"]);
    expect(lockAt(element, "0-2")).toBe("Locked empty");
  });

  it("Ctrl+Z with nothing focused undoes a hand edit here too, and says so", async () => {
    // jsdom lays nothing out: the screen is on screen when it has boxes.
    jest.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue([{}]);
    const element = await render(savedWeek({ rows: ["1,,,", "1,,,"] }));
    saveSlots.mockResolvedValueOnce(
      slotAnswer(["1,,2,", "1,,,"], [",,2,", ",,,"])
    );
    await press(cellAt(element, "0-2"), "Enter");
    const input = q(element, '[data-id="slot-input"]');
    input.value = "swim";
    input.dispatchEvent(new CustomEvent("input"));
    await flush();
    await press(input, "Enter");
    saveSlots.mockResolvedValueOnce(
      slotAnswer(["1,,,", "1,,,"], [",,,", ",,,"])
    );
    await press(document.body, "z", { ctrlKey: true });
    jest.restoreAllMocks();
    expect(saveSlots).toHaveBeenCalledTimes(2);
    expect(saveSlots.mock.calls[1][0].request.edits[0].runs[0].after).toEqual([
      ""
    ]);
    expect(q(element, '[data-id="announce"]').textContent).toContain(
      "Undone: Placed Swim · Bunk 1 · Monday · Period 2"
    );
  });

  it("a bunk's day Locked from the menu locks a cell changed by hand too, and that stays when the edit is undone", async () => {
    const element = await render();
    const swimAt = ["1,2,2,", "1,,,"];
    saveSlots.mockResolvedValueOnce(slotAnswer(swimAt, [",,2,", ",,,"]));
    // Swim typed into Bunk 1's Monday Period 2: saved, and nobody locked it.
    await press(cellAt(element, "0-2"), "Enter");
    const input = q(element, '[data-id="slot-input"]');
    input.value = "swim";
    input.dispatchEvent(new CustomEvent("input"));
    await flush();
    await press(input, "Enter");
    expect(lockAt(element, "0-2")).toBe(null);
    // Lock Bunk 1 · Monday: it locks both Swims.
    setLocksOnServer.mockResolvedValueOnce(
      slotAnswer(swimAt, [",1,3,", ",,,"], "2026-06-29:3|2026-06-30:1")
    );
    cellAt(element, "0-2").dispatchEvent(
      new CustomEvent("focusin", { bubbles: true, composed: true })
    );
    await flush();
    chooseLock(element, "Lock Bunk 1 · Monday");
    await flush();
    saveSlots.mockReturnValueOnce(new Promise(() => {}));
    q(element, '[data-id="undo"]').click();
    await flush();
    const [run] = saveSlots.mock.calls[1][0].request.edits[0].runs;
    expect(run.after).toEqual([""]);
    expect(run.locksAfter).toEqual(["1"]);
    expect(lockAt(element, "0-2")).toBe("Locked empty");
  });

  it("a bunk's day Locked from the menu passes over an Open cell: Redo of a hand edit into it marks it changed by hand again", async () => {
    const element = await render();
    const swimAt = ["1,2,2,", "1,,,"];
    saveSlots.mockResolvedValueOnce(slotAnswer(swimAt, [",,2,", ",,,"]));
    // Swim typed into Bunk 1's Monday Period 2: saved, and nobody locked it.
    await press(cellAt(element, "0-2"), "Enter");
    const input = q(element, '[data-id="slot-input"]');
    input.value = "swim";
    input.dispatchEvent(new CustomEvent("input"));
    await flush();
    await press(input, "Enter");
    expect(lockAt(element, "0-2")).toBe(null);
    // Undone: Period 2 is Open again.
    saveSlots.mockResolvedValueOnce(
      slotAnswer(["1,2,,", "1,,,"], [",,,", ",,,"], "2026-06-29:3|2026-06-30:1")
    );
    q(element, '[data-id="undo"]').click();
    await flush();
    expect(lockAt(element, "0-2")).toBe(null);
    // Lock Bunk 1 · Monday: it locks Period 1's Swim and leaves the Open Period 2 alone.
    setLocksOnServer.mockResolvedValueOnce(
      slotAnswer(
        ["1,2,,", "1,,,"],
        [",1,,", ",,,"],
        "2026-06-29:4|2026-06-30:1"
      )
    );
    cellAt(element, "0-2").dispatchEvent(
      new CustomEvent("focusin", { bubbles: true, composed: true })
    );
    await flush();
    chooseLock(element, "Lock Bunk 1 · Monday");
    await flush();
    // Redo brings the hand edit back with its own mark.
    saveSlots.mockReturnValueOnce(new Promise(() => {}));
    q(element, '[data-id="redo"]').click();
    await flush();
    const [run] = saveSlots.mock.calls[2][0].request.edits[0].runs;
    expect(run.after).toEqual([`A:${savedWeek().activities[0].Id}`]);
    expect(run.locksAfter).toEqual(["2"]);
    expect(lockAt(element, "0-2")).toBe(null);
  });

  it("the Why list follows the marks on screen while an edit saves: over the limit skips the session just placed by hand", async () => {
    // Swim (at most 2 a week) in Bunk 1's Period 1 on Monday and Tuesday; a third on Tuesday's
    // Period 2 is typed in and still saving. It is the person's own, so the line names the
    // latest built session, Tuesday's Period 1, as the engine places it.
    const element = await render();
    saveSlots.mockReturnValue(new Promise(() => {}));
    q(element, '[data-id="day-pills"] button:nth-child(2)').click();
    await flush();
    await press(cellAt(element, "0-2"), "Enter");
    const input = q(element, '[data-id="slot-input"]');
    input.value = "swim";
    input.dispatchEvent(new CustomEvent("input"));
    await flush();
    await press(input, "Enter");
    expect(textAt(element, "0-2")).toBe("Swim");
    expectCleanGrid(element);
    expect(whyAt(element, "Bunk 1 · Tuesday · Period 1")).toMatch(
      /weekly limit/
    );
    expect(whyAt(element, "Bunk 1 · Tuesday · Period 2") || "").not.toMatch(
      /weekly limit/
    );
  });

  it("after a build Undo starts over; after an Unlock the editor has the week as saved", async () => {
    const element = await render(savedWeek({ locks: [[",1,,", ",,,"]] }));
    saveSlots.mockResolvedValue(slotAnswer(["1,2,,", "1,,,"], [",1,,", ",,,"]));
    // A hand edit on Tuesday... (Bunk 1's Period 2, then undone later by a build).
    await press(cellAt(element, "0-2"), "Delete");
    setLocksOnServer.mockResolvedValue({
      conflict: false,
      revision: "2026-06-29:3|2026-06-30:1",
      schedule: {
        schedule: { id: SCHEDULE },
        days: savedWeek().days.map((day) => ({ ...day, locks: [] }))
      }
    });
    await press(cellAt(element, "0-1"), "Enter");
    chooseLock(element, "Unlock Bunk 1 · Monday · Period 1");
    await flush();
    expect(editor(element).savedWeek.days[0].locks).toEqual([]);
    // Fill the open cells: a build. Undo had a step; now it has none.
    await press(cellAt(element, "0-1"), "Delete");
    expect(q(element, '[data-id="undo"]').disabled).toBe(false);
    saveWeekOnServer.mockImplementation(
      keeping({
        conflict: false,
        scheduleId: SCHEDULE,
        revision: "2026-06-29:9|2026-06-30:9",
        versionId: null,
        locks: []
      })
    );
    action(element, "TryAnother").click();
    await until(() => saveWeekOnServer.mock.calls.length > 0);
    await flush();
    expect(saveWeekOnServer).toHaveBeenCalled();
    expect(q(element, '[data-id="undo"]').disabled).toBe(true);
  });

  it("coming back to the window doesn't read the week over a typing box left open", async () => {
    const element = await render();
    await press(cellAt(element, "0-2"), "Enter");
    expect(q(element, '[data-id="slot-editor"]')).not.toBeNull();
    const reads = getInputs.mock.calls.length;
    window.dispatchEvent(new CustomEvent("focus"));
    await flush();
    expect(getInputs.mock.calls.length).toBe(reads);
  });

  // WEEK-6.7 (review of #398): the season read again after a change on any screen, this one's
  // own Publish included, waits for the editor as coming back to the window does.
  it("WEEK-6.7: the season read again doesn't read the week over a typing box; it is read once the edit typed there is saved", async () => {
    const element = await render();
    await press(cellAt(element, "0-2"), "Enter");
    expect(q(element, '[data-id="slot-editor"]')).not.toBeNull();
    const reads = getInputs.mock.calls.length;
    element.setup = { ...SETUP };
    await flush();
    expect(getInputs.mock.calls.length).toBe(reads);
    saveSlots.mockResolvedValueOnce(slotAnswer(["1,2,2,", "1,,,"], []));
    const input = q(element, '[data-id="slot-input"]');
    input.value = "Swim";
    input.dispatchEvent(new CustomEvent("input"));
    await flush();
    await press(input, "Enter");
    await flush();
    expect(saveSlots).toHaveBeenCalledTimes(1);
    expect(getInputs.mock.calls.length).toBe(reads + 1);
  });

  it("DIV-1.4: two bunks of one name are told apart in their headers, the checks, the Why list and Lock", async () => {
    // Both bunks are "Bunk 4", one in Hilltop and one in Lakeside. Monday: Hilltop's Bunk 4 swims
    // in Period 1, 2 and 3, and again Tuesday: past Swim's limit of 2. The build left Lakeside's
    // Monday Period 2 Open: everything for it was taken then.
    const week = savedWeek({ rows: ["1,2,2,2", "1,,,"] });
    week.days = week.days.map((day) => ({
      ...day,
      groups: day.groups.map((g) => ({ ...g, name: "Bunk 4" }))
    }));
    week.groups = week.groups.map((g) => ({ ...g, Name: "Bunk 4" }));
    const [hilltop, lakeside] = week.groups;
    const monday = week.days[0].dateValue;
    const period2 = week.timeBlocks.find((b) => b.Name === "Period 2").Id;
    week.engine = {
      notes: JSON.stringify({
        v: 1,
        open: [[monday, lakeside.Id, period2, "full"]],
        blank: [],
        floor: null,
        cut: 0
      })
    };
    const [program] = SETUP.programs;
    const division = (name, grp) =>
      nsRecord({ division: { Name: name }, groups: [{ Id: grp.Id }] });
    const element = await render(week, {
      ...SETUP,
      programs: [
        {
          ...program,
          divisions: [
            division("Hilltop", hilltop),
            division("Lakeside", lakeside)
          ]
        }
      ]
    });
    // The headers: each bunk's division on its own line under its name.
    expect(
      [...grid(element).shadowRoot.querySelectorAll(".head-line")].map(
        (line) => line.textContent
      )
    ).toEqual(["Bunk 4", "Hilltop", "Bunk 4", "Lakeside"]);
    // The checks and the Why list: every line names the bunk with its division.
    expect(whyAt(element, "Bunk 4 (Lakeside) · Monday · Period 2")).toBe(
      "Everything for Bunk 4 (Lakeside) is taken then"
    );
    const lines = whyLines(element);
    expect(
      lines.some((line) => line.startsWith("Bunk 4 (Hilltop) · Monday · "))
    ).toBe(true);
    expect(lines.filter((line) => line.startsWith("Bunk 4 · "))).toEqual([]);
    // Lock: the cell and its bunk's day named the same way.
    cellAt(element, "0-1").dispatchEvent(
      new CustomEvent("focusin", { bubbles: true, composed: true })
    );
    await flush();
    expect(menuLabels(element)).toContain(
      "Lock Bunk 4 (Hilltop) · Monday · Period 1"
    );
    expect(menuLabels(element)).toContain("Lock Bunk 4 (Hilltop) · Monday");
  });

  it("the engine's reasons kept with the week show after a reload; a cell changed by hand loses its own, for good", async () => {
    // Saved after a build that left Bunk 1's Monday Period 2 and Period 3 Open: everything for
    // Bunk 1 was taken then (codes and Ids, worded when shown).
    const week = savedWeek();
    const [bunk1] = week.groups;
    const monday = week.days[0].dateValue;
    const block = (name) => week.timeBlocks.find((b) => b.Name === name).Id;
    const row = (name) => [monday, bunk1.Id, block(name), "full"];
    week.engine = { notes: null };
    week.engine.notes = JSON.stringify({
      v: 1,
      open: [row("Period 2"), row("Period 3")],
      blank: [],
      floor: null,
      cut: 0
    });
    const element = await render(week);
    expect(whyAt(element, "Bunk 1 · Monday · Period 2")).toBe(
      "Everything for Bunk 1 is taken then"
    );
    expect(whyAt(element, "Bunk 1 · Monday · Period 3")).toBe(
      "Everything for Bunk 1 is taken then"
    );
    // Swim typed into Period 2: its reason goes, and the week keeps the notes without it.
    saveSlots.mockReturnValue(new Promise(() => {}));
    await press(cellAt(element, "0-2"), "Enter");
    const input = q(element, '[data-id="slot-input"]');
    input.value = "swim";
    input.dispatchEvent(new CustomEvent("input"));
    await flush();
    await press(input, "Enter");
    const kept = JSON.parse(saveSlots.mock.calls[0][0].request.engineNotes);
    expect(kept.open).toEqual([row("Period 3")]);
    // Opened again later with Period 2 cleared since: it says what the week shows, not the
    // build's reason; Period 3 still has the build's.
    document.body.removeChild(element);
    const later = savedWeek();
    later.engine = { notes: null };
    later.engine.notes = saveSlots.mock.calls[0][0].request.engineNotes;
    const again = await render(later);
    expect(whyAt(again, "Bunk 1 · Monday · Period 2")).toBeNull();
    expect(whyAt(again, "Bunk 1 · Monday · Period 3")).toBe(
      "Everything for Bunk 1 is taken then"
    );
  });

  it("any hand edit drops the floor note (its counts go stale), and keeps the week without it", async () => {
    const week = savedWeek();
    week.engine = { notes: null };
    week.engine.notes = JSON.stringify({
      v: 1,
      open: [],
      blank: [],
      floor: { kind: "emptier", name: "Last summer", built: 5, imported: 7 },
      cut: 0
    });
    const element = await render(week);
    const notesShown = () =>
      q(element, "c-week-checks").measure.notes.map((l) => l.text);
    expect(notesShown()).toEqual([
      'This week has 5 cells filled; the imported week ("Last summer") has 7.'
    ]);
    saveSlots.mockReturnValue(new Promise(() => {}));
    await clearSwim(element);
    expect(
      JSON.parse(saveSlots.mock.calls[0][0].request.engineNotes).floor
    ).toBeNull();
    await flush();
    expect(notesShown()).toEqual([]);
  });

  it("a hand edit on a cell with no kept reason leaves the kept notes as they are", async () => {
    const element = await render();
    saveSlots.mockReturnValue(new Promise(() => {}));
    await clearSwim(element);
    expect(saveSlots.mock.calls[0][0].request.engineNotes).toBeNull();
  });

  it("the Why list is Generated's own: an Open cell no activity fits says why", async () => {
    // Bunk 1's Monday: Swim, Art, then the one Open Period 3; every activity is two blocks long
    // here, so none fits it.
    const week = savedWeek({ rows: ["1,2,3,", "1,,,"] });
    const art = {
      kind: "A",
      id: week.activities[1].Id,
      name: "Art",
      gone: false
    };
    week.days = week.days.map((day) => ({
      ...day,
      items: [...day.items, art]
    }));
    const length = Object.keys(week.activities[0]).find((k) =>
      /Length__c$/.test(k)
    );
    week.activities = week.activities.map((a) => ({ ...a, [length]: 2 }));
    const element = await render(week);
    expectCleanGrid(element);
    expect(whyAt(element, "Bunk 1 · Monday · Period 3")).toBe(
      "No activity fits here"
    );
  });

  it.each([
    ["added", (adding) => adding.answer(null)],
    ["refused", (adding) => adding.fail({ body: { message: "Taken." } })]
  ])(
    "CORE-6.40: the week waits while an activity is being added (%s), keeping the focus and saying why",
    async (how, end) => {
      const element = await render(savedWeek({ rows: ["1,,,", "1,,,"] }));
      saveSlots.mockResolvedValue(
        slotAnswer(["1,2,2,", "1,,,"], [",,,", ",,,"])
      );
      const adding = {};
      addOnGenerated.mockReturnValueOnce(
        new Promise((resolve, reject) => {
          adding.answer = () =>
            resolve({
              id: "a0A000000000009AAA",
              name: "Archery",
              length: 1,
              notFor: []
            });
          adding.fail = reject;
        })
      );
      await press(cellAt(element, "0-2"), "Enter");
      const input = q(element, '[data-id="slot-input"]');
      input.value = "Archery";
      input.dispatchEvent(new CustomEvent("input"));
      await flush();
      await press(input, "Enter");
      expect(addOnGenerated).toHaveBeenCalledTimes(1);
      const week = q(element, '[data-id="week"]');
      expect(week.disabled).toBe(true);
      const pop =
        week.shadowRoot.querySelector('[data-id="choose"]').shadowRoot;
      expect(
        pop.querySelector('[data-id="button"]').getAttribute("aria-disabled")
      ).toBe("true");
      expect(pop.querySelector('[data-id="held"]').textContent).toBe(
        "One moment: a change is still being saved."
      );
      const reads = getInputs.mock.calls.length;
      week.dispatchEvent(
        new CustomEvent("change", { detail: { value: "w2" } })
      );
      await flush();
      expect(getInputs).toHaveBeenCalledTimes(reads);
      end(adding);
      await flush();
      await flush();
      expect(week.disabled).toBe(false);
    }
  );

  it.each([["Rebuild"], ["StartOver"]])(
    "CORE-6.40: %s waits while an activity is being added, which then lands on the week it was typed in",
    async (what) => {
      const element = await render(savedWeek({ rows: ["1,,,", "1,,,"] }));
      const adding = slow();
      addOnGenerated.mockReturnValueOnce(adding.promise);
      saveSlots.mockReturnValue(new Promise(() => {}));
      await press(cellAt(element, "0-2"), "Enter");
      const input = q(element, '[data-id="slot-input"]');
      input.value = "Archery";
      input.dispatchEvent(new CustomEvent("input"));
      await flush();
      await press(input, "Enter");
      expect(action(element, what).disabled).toBe(true);
      action(element, what).click();
      // The season read again meanwhile waits too: the week is not read under the add.
      const reads = getInputs.mock.calls.length;
      element.setup = { ...SETUP };
      await flush();
      expect(getInputs).toHaveBeenCalledTimes(reads);
      expect(saveWeekOnServer).not.toHaveBeenCalled();
      adding.answer({
        id: "a0A000000000009AAA",
        name: "Archery",
        length: 1,
        notFor: []
      });
      await flush();
      expect(textAt(element, "0-2")).toBe("Archery");
      expect(textAt(element, "0-1")).toBe("Open");
      expect(saveSlots).toHaveBeenCalledTimes(1);
    }
  );

  it("CORE-6.40: the season read again while the question is open waits for Use Yours to be saved, so that edit stays shown", async () => {
    const element = await render();
    const chess = {
      kind: "A",
      id: "a0A000000000077AAA",
      name: "Chess",
      gone: false
    };
    const theirs = (rows, conflicts, monday) => {
      const answer = slotAnswer(rows, [], `2026-06-29:${monday}|2026-06-30:1`);
      answer.schedule.days.forEach((day) => day.items.push(chess));
      return { ...answer, conflicts };
    };
    // Someone else put Chess where Swim is cleared.
    saveSlots.mockResolvedValueOnce(theirs(["1,3,,", "1,,,"], [0], 2));
    await clearSwim(element);
    await flush();
    expect(q(element, '[data-id="conflict"]')).not.toBeNull();
    const reads = getInputs.mock.calls.length;
    element.setup = { ...SETUP };
    await flush();
    const save = slow();
    saveSlots.mockReturnValueOnce(save.promise);
    q(element, '[data-id="use-yours"]').click();
    await flush();
    expect(saveSlots).toHaveBeenCalledTimes(2);
    expect(getInputs).toHaveBeenCalledTimes(reads);
    getInputs.mockResolvedValue(
      savedWeek({
        rows: ["1,,,", "1,,,"],
        revision: "2026-06-29:3|2026-06-30:1"
      })
    );
    save.answer(theirs(["1,,,", "1,,,"], [], 3));
    await flush();
    // Read once, after the save.
    expect(getInputs).toHaveBeenCalledTimes(reads + 1);
    expect(textAt(element, "0-1")).toBe("Open");
  });

  it("CORE-6.40: a hand edit that fails after the screen has gone is told to the page", async () => {
    const element = await render();
    const told = [];
    element.addEventListener("leftproblem", (e) => told.push(e.detail.message));
    let fail;
    saveSlots.mockReturnValue(
      new Promise((resolve, reject) => {
        fail = reject;
      })
    );
    await clearSwim(element);
    document.body.removeChild(element);
    fail({ body: { message: "Locked." } });
    await flush();
    expect(told).toHaveLength(1);
    expect(told[0]).toMatch(/^In Week 1: Your change wasn't saved: .*Locked\./);
  });

  it("Add <name> to activities adds on the Generated draft, not Manual Build's, and places it", async () => {
    const element = await render(savedWeek({ rows: ["1,,,", "1,,,"] }));
    saveSlots.mockReturnValue(new Promise(() => {}));
    const archery = "a0A000000000009AAA";
    addOnGenerated.mockResolvedValue({
      id: archery,
      name: "Archery",
      length: 1,
      notFor: [],
      record: nsRecord({
        Id: archery,
        Name: "Archery",
        Length__c: 1,
        TimesPerWeekMin__c: 0,
        TimesPerWeekMax__c: 1,
        GroupsAtOnce__c: 1
      })
    });
    addOnManualBuild.mockResolvedValue({
      id: "a0A000000000008AAA",
      name: "Wrong draft",
      length: 1,
      notFor: []
    });
    await press(cellAt(element, "0-2"), "Enter");
    const input = q(element, '[data-id="slot-input"]');
    input.value = "Archery";
    input.dispatchEvent(new CustomEvent("input"));
    await flush();
    await press(input, "Enter");
    expect(addOnGenerated).toHaveBeenCalledWith({
      scheduleId: SCHEDULE,
      name: "Archery"
    });
    expect(addOnManualBuild).not.toHaveBeenCalled();
    expect(textAt(element, "0-2")).toBe("Archery");
    expect(saveSlots.mock.calls[0][0].request.edits[0].runs[0].after).toEqual([
      `A:${archery}`
    ]);
    // Known to the checks at once: counted in the drawer before the week is read again.
    expect(whyAt(element, "Bunk 1 · Monday · Period 2")).toBeNull();
    const palette = q(element, "c-build-palette").shadowRoot;
    const tile = palette.querySelector(`[data-id="${archery}"]`);
    expect(tile.getAttribute("aria-label")).toMatch(
      /^Archery, 1 (placed|of \d+)$/
    );
    // Its setup is known too: a second Archery this week goes over its weekly limit of 1.
    await press(cellAt(element, "0-3"), "Enter");
    const again = q(element, '[data-id="slot-input"]');
    again.value = "Archery";
    again.dispatchEvent(new CustomEvent("input"));
    await flush();
    await press(again, "Enter");
    expect(textAt(element, "0-3")).toBe("Archery");
    expect(
      [
        whyAt(element, "Bunk 1 · Monday · Period 2"),
        whyAt(element, "Bunk 1 · Monday · Period 3")
      ].join(" ")
    ).toMatch(/weekly limit/);
  });

  // LOCK-4.12, LOCK-5.5
  it("an activity typed in at 0 a week is never over where it is typed, and its Undo takes it off this draft's way", async () => {
    const element = await render(savedWeek({ rows: ["1,,,", "1,,,"] }));
    saveSlots.mockReturnValue(new Promise(() => {}));
    const zoo = "a0A000000000009AAA";
    addOnGenerated.mockResolvedValue({
      id: zoo,
      name: "Zoo trip",
      length: 1,
      minPerWeek: 0,
      maxPerWeek: 0,
      notFor: [],
      record: nsRecord({
        Id: zoo,
        Name: "Zoo trip",
        Length__c: 1,
        TimesPerWeekMin__c: 0,
        TimesPerWeekMax__c: 0,
        GroupsAtOnce__c: 1
      })
    });
    const typeZoo = async (key) => {
      await press(cellAt(element, key), "Enter");
      const input = q(element, '[data-id="slot-input"]');
      input.value = "Zoo trip";
      input.dispatchEvent(new CustomEvent("input"));
      await flush();
      await press(input, "Enter");
    };
    await typeZoo("0-2");
    await typeZoo("0-3");
    expect(textAt(element, "0-3")).toBe("Zoo trip");
    // Both typed by hand (locked): neither is over its weekly limit of 0.
    expect(
      [
        whyAt(element, "Bunk 1 · Monday · Period 2"),
        whyAt(element, "Bunk 1 · Monday · Period 3")
      ].join(" ")
    ).not.toMatch(/weekly limit/);
    // Undo's take-off goes to Generated Schedule's draft.
    removeOnGenerated.mockResolvedValue(true);
    await expect(
      editor(element).removeActivityWith({
        scheduleId: SCHEDULE,
        activityId: zoo
      })
    ).resolves.toBe(true);
    expect(removeOnGenerated).toHaveBeenCalledWith({
      scheduleId: SCHEDULE,
      activityId: zoo
    });
  });

  it("an activity added while another edit saves is on the Activity View as this week's, not deleted, after both save", async () => {
    const element = await render();
    const first = slow();
    const archery = "a0A000000000009AAA";
    saveSlots
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(new Promise(() => {}));
    addOnGenerated.mockResolvedValue({
      id: archery,
      name: "Archery",
      length: 1,
      notFor: [],
      record: nsRecord({
        Id: archery,
        Name: "Archery",
        Length__c: 1,
        TimesPerWeekMin__c: 0,
        TimesPerWeekMax__c: 1,
        GroupsAtOnce__c: 1
      })
    });
    // Swim cleared (saving), then Archery added and typed into Period 2.
    await clearSwim(element);
    await press(cellAt(element, "0-2"), "Enter");
    const input = q(element, '[data-id="slot-input"]');
    input.value = "Archery";
    input.dispatchEvent(new CustomEvent("input"));
    await flush();
    await press(input, "Enter");
    expect(addOnGenerated).toHaveBeenCalled();
    first.answer(slotAnswer(["1,,,", "1,,,"], [",,,", ",,,"]));
    await flush();
    expect(saveSlots).toHaveBeenCalledTimes(2);
    q(element, '[data-view="activity"]').click();
    await flush();
    const cards = [
      ...editorRoot(element).querySelectorAll(
        '[data-id="activity-cards"] .card'
      )
    ];
    const card = cards.find((c) => c.dataset.key === archery);
    expect(card).toBeDefined();
    expect(card.textContent).not.toContain("(removed)");
  });

  it("a read of the week already on its way when a hand edit is made doesn't replace it", async () => {
    const element = await render();
    const read = slow();
    getInputs.mockReturnValueOnce(read.promise);
    window.dispatchEvent(new CustomEvent("focus"));
    await flush();
    saveSlots.mockResolvedValue(slotAnswer(["1,,,", "1,,,"], [",,,", ",,,"]));
    await clearSwim(element);
    read.answer(savedWeek());
    await flush();
    expect(textAt(element, "0-1")).toBe("Open");
  });

  it("a hand edit the server refuses says why, and the week is read again", async () => {
    const element = await render();
    saveSlots.mockRejectedValue({
      body: { message: "Group A isn't at camp." }
    });
    const reads = getInputs.mock.calls.length;
    await clearSwim(element);
    expect(q(element, '[data-id="build-error"]').textContent).toContain(
      "wasn't saved"
    );
    expect(getInputs.mock.calls.length).toBe(reads + 1);
  });

  it("an edit waits while a Lock is saved", async () => {
    const element = await render();
    setLocksOnServer.mockReturnValue(new Promise(() => {}));
    cellAt(element, "0-1").dispatchEvent(
      new CustomEvent("focusin", { bubbles: true, composed: true })
    );
    await flush();
    chooseLock(element, "Lock Bunk 1 · Monday · Period 1");
    await flush();
    await clearSwim(element);
    expect(saveSlots).not.toHaveBeenCalled();
    expect(notice(element)).toBe(
      "One moment: the week is being saved or restored."
    );
  });

  it("an edit waits while a build is saved", async () => {
    const element = await render();
    saveWeekOnServer.mockReturnValue(new Promise(() => {}));
    action(element, "TryAnother").click();
    await flush();
    expect(saveWeekOnServer).toHaveBeenCalledTimes(1);
    await clearSwim(element);
    expect(saveSlots).not.toHaveBeenCalled();
    expect(textAt(element, "0-1")).toBe("Swim");
    expect(notice(element)).toBe(
      "One moment: the week is being saved or restored."
    );
  });

  it("the setup read again while an edit saves waits for it, then reads the week", async () => {
    const element = await render();
    const held = slow();
    saveSlots.mockReturnValue(held.promise);
    await clearSwim(element);
    const reads = getInputs.mock.calls.length;
    element.setup = { ...SETUP };
    await flush();
    expect(getInputs.mock.calls.length).toBe(reads);
    held.answer(slotAnswer(["1,,,", "1,,,"], [",,,", ",,,"]));
    await flush();
    expect(getInputs.mock.calls.length).toBe(reads + 1);
  });

  it("Reload waits while a hand edit saves, then reads the week with it", async () => {
    const element = await render();
    await conflictShown(element);
    const held = slow();
    saveSlots.mockReturnValue(held.promise);
    await clearSwim(element);
    const reload = q(element, '[data-id="reload"]');
    expect(reload.disabled).toBe(true);
    const reads = getInputs.mock.calls.length;
    reload.click();
    await flush();
    expect(getInputs.mock.calls.length).toBe(reads);
    expect(textAt(element, "0-1")).toBe("Open");
    held.answer(slotAnswer(["1,,,", "1,,,"], [",,,", ",,,"]));
    await flush();
    expect(q(element, '[data-id="reload"]').disabled).toBe(false);
  });

  it("an edit waits while Reload reads the week, and only the week read is said to be as saved now", async () => {
    const element = await render();
    await conflictShown(element);
    const read = slow();
    getInputs.mockReturnValueOnce(read.promise);
    q(element, '[data-id="reload"]').click();
    await flush();
    await clearSwim(element);
    expect(saveSlots).not.toHaveBeenCalled();
    expect(notice(element)).toBe(
      "One moment: the week is being saved or restored."
    );
    read.answer(savedWeek());
    await flush();
    expect(textAt(element, "0-1")).toBe("Swim");
    expect(q(element, '[data-id="announce"]').textContent.trim()).toBe(
      "Week 1 as saved now."
    );
  });

  it("once Reload's week is shown, edits save again", async () => {
    const element = await render();
    await conflictShown(element);
    const read = slow();
    getInputs.mockReturnValueOnce(read.promise);
    q(element, '[data-id="reload"]').click();
    await flush();
    read.answer(savedWeek());
    await flush();
    saveSlots.mockReturnValue(new Promise(() => {}));
    await clearSwim(element);
    expect(saveSlots).toHaveBeenCalledTimes(1);
    expect(notice(element)).not.toBe(
      "One moment: the week is being saved or restored."
    );
  });

  it("another week picked while Reload reads: edits on it save once it shows, without waiting for Reload's read", async () => {
    const WEEK_2 = "a0W000000000002AAA";
    getInputs.mockResolvedValue(savedWeek());
    const element = createElement("c-generated-schedule", {
      is: GeneratedSchedule
    });
    element.terms = terms;
    element.setup = {
      ...SETUP,
      weeks: [...SETUP.weeks, { Id: WEEK_2, Name: "Week 2" }]
    };
    document.body.appendChild(element);
    await flush();
    await conflictShown(element);
    // Reload's read never answers.
    getInputs.mockReturnValueOnce(new Promise(() => {}));
    q(element, '[data-id="reload"]').click();
    await flush();
    getInputs.mockResolvedValueOnce(savedWeek());
    q(element, '[data-id="week"]').dispatchEvent(
      new CustomEvent("change", { detail: { value: WEEK_2 } })
    );
    await flush();
    expect(textAt(element, "0-1")).toBe("Swim");
    saveSlots.mockReturnValue(new Promise(() => {}));
    await clearSwim(element);
    expect(saveSlots).toHaveBeenCalledTimes(1);
    // Week 2 was not what Reload asked for: it is not said to be as saved now.
    expect(q(element, '[data-id="announce"]').textContent.trim()).not.toBe(
      "Week 2 as saved now."
    );
  });

  it("the season read again while Reload reads: edits wait for the week it brings, which is said to be as saved now", async () => {
    const element = await render();
    await conflictShown(element);
    const reloadRead = slow();
    getInputs.mockReturnValueOnce(reloadRead.promise);
    q(element, '[data-id="reload"]').click();
    await flush();
    const seasonRead = slow();
    getInputs.mockReturnValueOnce(seasonRead.promise);
    element.setup = { ...SETUP };
    await flush();
    // Reload's own read answers first: it is no longer the latest, so edits still wait.
    reloadRead.answer(savedWeek());
    await flush();
    await clearSwim(element);
    expect(saveSlots).not.toHaveBeenCalled();
    expect(notice(element)).toBe(
      "One moment: the week is being saved or restored."
    );
    seasonRead.answer(savedWeek());
    await flush();
    expect(q(element, '[data-id="announce"]').textContent.trim()).toBe(
      "Week 1 as saved now."
    );
    expect(editorRoot(element).activeElement).toBe(
      q(element, '[data-id="build-menu"]')
    );
    saveSlots.mockReturnValue(new Promise(() => {}));
    await clearSwim(element);
    expect(saveSlots).toHaveBeenCalledTimes(1);
  });

  it("the week read again without Reload is not said to be as saved now", async () => {
    const element = await render();
    const reads = getInputs.mock.calls.length;
    element.setup = { ...SETUP };
    await flush();
    expect(getInputs.mock.calls.length).toBe(reads + 1);
    expect(q(element, '[data-id="announce"]').textContent.trim()).not.toBe(
      "Week 1 as saved now."
    );
    expect(element.shadowRoot.activeElement).not.toBe(
      action(element, "Rebuild")
    );
  });

  it("Reload's week picked again while Reload reads: it shows fresh, not as Reload's answer", async () => {
    const WEEK_2 = "a0W000000000002AAA";
    getInputs.mockResolvedValue(savedWeek());
    const element = createElement("c-generated-schedule", {
      is: GeneratedSchedule
    });
    element.terms = terms;
    element.setup = {
      ...SETUP,
      weeks: [...SETUP.weeks, { Id: WEEK_2, Name: "Week 2" }]
    };
    document.body.appendChild(element);
    await flush();
    await conflictShown(element);
    // Reload's read and Week 2's never answer.
    getInputs.mockReturnValueOnce(new Promise(() => {}));
    q(element, '[data-id="reload"]').click();
    await flush();
    const pick = async (value) => {
      q(element, '[data-id="week"]').dispatchEvent(
        new CustomEvent("change", { detail: { value } })
      );
      await flush();
    };
    getInputs.mockReturnValueOnce(new Promise(() => {}));
    await pick(WEEK_2);
    getInputs.mockResolvedValueOnce(savedWeek());
    await pick(WEEK);
    expect(textAt(element, "0-1")).toBe("Swim");
    expect(q(element, '[data-id="announce"]').textContent.trim()).not.toBe(
      "Week 1 as saved now."
    );
    expect(element.shadowRoot.activeElement).not.toBe(
      action(element, "Rebuild")
    );
  });

  it("once the week shows, the build's bar, its error and a conflict sit under the toolbar", async () => {
    const element = await render();
    saveWeekOnServer.mockReturnValueOnce(new Promise(() => {}));
    action(element, "TryAnother").click();
    await until(() => q(element, '[data-id="busy"]') !== null);
    expect(underToolbar(element, q(element, '[data-id="busy"]'))).toEqual({
      slot: "status",
      after: true
    });

    const second = await render();
    element.remove();
    saveWeekOnServer.mockRejectedValueOnce({
      body: { message: "The engine stopped." }
    });
    action(second, "TryAnother").click();
    await until(() => q(second, '[data-id="build-error"]') !== null);
    expect(underToolbar(second, q(second, '[data-id="build-error"]'))).toEqual({
      slot: "status",
      after: true
    });

    await conflictShown(second);
    expect(underToolbar(second, q(second, '[data-id="conflict"]'))).toEqual({
      slot: "status",
      after: true
    });
  });
});
