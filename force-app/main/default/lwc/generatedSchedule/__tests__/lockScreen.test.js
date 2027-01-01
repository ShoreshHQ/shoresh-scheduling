/**
 * Locks on the Generated Schedule screen (ADR 0010 decision 3, G4): the lock icon, the Lock menu
 * (a cell, the day, the bunk, the bunk's day), and builds that keep locks.
 * Synthetic data only.
 */
import { createElement } from "lwc";
import GeneratedSchedule from "c/generatedSchedule";
import {
  chooseLock,
  placedText,
  editorRoot,
  find,
  lockLabels,
  lockRows
} from "test-support/week-editor";
import getInputs from "@salesforce/apex/GeneratedScheduleController.getInputs";
import saveWeekOnServer from "@salesforce/apex/GeneratedScheduleController.saveWeek";
import setLocksOnServer from "@salesforce/apex/GeneratedScheduleController.setLocks";
import { buildTerms } from "c/terms";
import { nsRecord } from "test-support/namespace";
import { PROGRAM, SCHEDULE, SMALL, WEEK, camp, keeping } from "./data/camp";
import { savesTold } from "test-support/saves-told";
import { flush, until } from "test-support/flush";

const SETUP = nsRecord({
  season: { Id: "a0Z000000000001AAA", Name: "Summer 2026" },
  weeks: [{ Id: WEEK, Name: "Week 1" }],
  // Everything building needs (desktop readiness.js), so Generate is offered.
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

/** A saved week: Bunk 1 swims in Period 1 on both days, the rest Open (SMALL's frame). */
function savedWeek(locks = []) {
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
    rows: ["1,2,,", "1,,,"],
    locks: locks[d] || undefined
  }));
  return inputs;
}

async function render(inputs) {
  getInputs.mockResolvedValue(inputs);
  const element = createElement("c-generated-schedule", {
    is: GeneratedSchedule
  });
  element.terms = terms;
  element.setup = SETUP;
  document.body.appendChild(element);
  await flush();
  return element;
}

const q = (element, selector) => find(element, selector);
const grid = (element) => q(element, '[data-id="edit-grid"]');
const cellAt = (element, key) =>
  grid(element).shadowRoot.querySelector(`[data-cell="${key}"]`);
// Lock's choices are in the rail's Edit menu, after Undo and Redo (ADR 0010 §58).
const editMenu = (element) => q(element, '[data-id="edit-menu"]');
const menuLabels = (element) => lockLabels(element);
const filled = (element) => placedText(element);

async function focusCell(element, key) {
  cellAt(element, key).dispatchEvent(
    new CustomEvent("focusin", { bubbles: true, composed: true })
  );
  await flush();
}
async function choose(element, label) {
  chooseLock(element, label);
  await flush();
}

describe("locks on the Generated Schedule screen", () => {
  afterEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
    jest.resetAllMocks();
  });

  it("shows the lock icon on a locked cell, every block of a placement, and nowhere else", async () => {
    // Monday: Bunk 1's Swim (Period 1) locked.
    const element = await render(savedWeek([[",1,,", ",,,"]]));
    const swim = cellAt(element, "0-1");
    expect(swim.querySelector(".cell-name").textContent).toBe("Swim");
    expect(swim.querySelector(".cell-lock c-lock")).not.toBeNull();
    expect(
      swim.querySelector('.cell-lock [data-id="lock-words"]').textContent
    ).toBe("Locked");
    expect(cellAt(element, "0-2").querySelector(".cell-lock")).toBeNull();
    expect(cellAt(element, "1-1").querySelector(".cell-lock")).toBeNull();
  });

  // LOCK-4.2
  it("a cell locked empty is kept empty: not Open, not counted to fill", async () => {
    // Monday: Bunk 1's Period 2 Open and locked.
    const element = await render(savedWeek([[",,1,", ",,,"]]));
    expect(cellAt(element, "0-2").querySelector(".cell-lock")).not.toBeNull();
    // Bunk 1: 3 periods a day, Bunk 2: 2 mornings; Swim twice: 2 of 9 (10 less the locked one).
    expect(filled(element)).toBe("2of 9 placed");
    // Not Open: Fill the open cells passes it over (its dot says nothing about a gap either).
    expect(cellAt(element, "0-2").querySelector("c-dot")).toBeNull();
  });

  it("the Lock menu offers the day shown, then the cell focus reached, its bunk's day too", async () => {
    const element = await render(savedWeek());
    // In Edit, after Undo and Redo and a line.
    expect(editMenu(element).label).toBe("Edit");
    const rows = [
      ...editorRoot(element).querySelectorAll(
        '[data-id="edit-menu"] [role="menuitem"], [data-id="edit-menu"] [role="separator"]'
      )
    ].map((row) => row.dataset.id || row.getAttribute("role"));
    expect(rows.slice(0, 3)).toEqual(["undo", "redo", "separator"]);
    expect(menuLabels(element)).toEqual(["Lock Monday"]);
    await focusCell(element, "0-1");
    expect(menuLabels(element)).toEqual([
      "Lock Bunk 1 · Monday · Period 1",
      "Lock Monday",
      "Lock Bunk 1 · Monday"
    ]);
    // Another day: the cell reached was Monday's, so it isn't offered there.
    q(element, '[data-index="1"]').click();
    await flush();
    expect(menuLabels(element)).toEqual(["Lock Tuesday"]);
    // Group View: the bunk instead of the day.
    q(element, '[data-view="group"]').click();
    await flush();
    expect(menuLabels(element)).toContain("Lock Bunk 1");
    expect(menuLabels(element)).not.toContain("Lock Monday");
  });

  it("CORE-6.39: a Lock on its way is told to the page, with what to say if this screen goes", async () => {
    const element = await render(savedWeek());
    const told = savesTold(element);
    setLocksOnServer.mockReturnValueOnce(new Promise(() => {}));
    await choose(element, "Lock Monday");
    // By its cells: another day's lock is other work.
    expect(told[0].work.length).toBeGreaterThan(0);
    expect(new Set(told[0].work).size).toBe(told[0].work.length);
    expect(told[0].done()).toBe("Locked Monday.");
    expect(
      told[0].refused({
        status: "refused",
        error: { body: { message: "Offline." } }
      })
    ).toBe("Monday wasn't locked. Offline.");
  });

  it("Lock saves through the data module, then shows the week as saved and says so", async () => {
    const element = await render(savedWeek());
    await focusCell(element, "0-1");
    const after = savedWeek([[",1,,", ",,,"]]);
    setLocksOnServer.mockResolvedValue({
      conflict: false,
      revision: "2026-06-29:2|2026-06-30:1",
      schedule: { days: after.days }
    });
    await choose(element, "Lock Bunk 1 · Monday · Period 1");
    expect(setLocksOnServer).toHaveBeenCalledWith({
      scheduleId: SCHEDULE,
      changes: [
        {
          action: "Lock",
          dateValue: "2026-06-29",
          groupId: after.groups[0].Id,
          blockId: after.timeBlocks[1].Id
        }
      ],
      revision: "2026-06-29:1"
    });
    expect(cellAt(element, "0-1").querySelector(".cell-lock")).not.toBeNull();
    expect(q(element, '[data-id="announce"]').textContent).toContain(
      "Locked Bunk 1, Monday, Period 1."
    );
    // Now the menu offers Unlock for it.
    expect(menuLabels(element)).toContain("Unlock Bunk 1 · Monday · Period 1");

    // The next build keeps the lock: the engine gets it, and the save names the new revision.
    saveWeekOnServer.mockImplementation(
      keeping({
        conflict: false,
        scheduleId: SCHEDULE,
        revision: "2026-06-29:3|2026-06-30:2",
        locks: [
          {
            dateValue: "2026-06-29",
            groupId: after.groups[0].Id,
            blockId: after.timeBlocks[1].Id
          }
        ]
      })
    );
    q(element, '[data-id="build-TryAnother"]').click();
    await until(() => saveWeekOnServer.mock.calls.length > 0);
    const request = saveWeekOnServer.mock.calls[0][0].request;
    expect(request.revision).toBe("2026-06-29:2|2026-06-30:1");
    // Bunk 1's locked Swim is where it was.
    const monday = request.days[0];
    const token = monday.rows[0].split(",")[1];
    expect(monday.items[Number(token) - 1].name).toBe("Swim");
    await flush();
    expect(cellAt(element, "0-1").querySelector(".cell-lock")).not.toBeNull();
  });

  it("someone else saved first: the conflict box, focus on Reload, nothing changed", async () => {
    const element = await render(savedWeek());
    setLocksOnServer.mockResolvedValue({
      conflict: true,
      message:
        "Someone else changed this schedule since you opened it. Open it again to see their changes, then make yours."
    });
    await choose(element, "Lock Monday");
    expect(q(element, '[data-id="conflict"] span').textContent).toBe(
      "Someone else changed this schedule since you opened it."
    );
    expect(element.shadowRoot.activeElement).toBe(
      q(element, '[data-id="reload"]')
    );
    expect(cellAt(element, "0-1").querySelector(".cell-lock")).toBeNull();
  });

  it("a refused change says why", async () => {
    const element = await render(savedWeek());
    setLocksOnServer.mockRejectedValue({
      body: { message: "A saved version can't be changed." }
    });
    await choose(element, "Lock Monday");
    expect(q(element, '[data-id="build-error"]').textContent.trim()).toBe(
      "Monday wasn't locked. A saved version can't be changed."
    );
  });

  it("CORE-6.44: a Lock done but not shown never says it wasn't locked, and the week is read again once", async () => {
    const element = await render(savedWeek());
    setLocksOnServer.mockRejectedValue({
      body: {
        message: "Done, but the screen couldn't show it yet. Reload the page.",
        exceptionType: "System.AuraHandledException"
      }
    });
    const reads = getInputs.mock.calls.length;
    await choose(element, "Lock Monday");
    await flush();
    expect(getInputs.mock.calls.length).toBe(reads + 1);
    const error = q(element, '[data-id="build-error"]');
    expect(error ? error.textContent : "").not.toMatch(/wasn't locked/);
  });

  it("CORE-6.44: a Lock done but not shown, read again, says it was locked", async () => {
    const element = await render(savedWeek());
    setLocksOnServer.mockRejectedValue({
      body: {
        message: "Done, but the screen couldn't show it yet. Reload the page.",
        exceptionType: "System.AuraHandledException"
      }
    });
    await choose(element, "Lock Monday");
    await flush();
    expect(q(element, '[data-id="announce"]').textContent).toContain("Locked");
  });

  it("CORE-6.25: a Lock the online app kept but couldn't show, read again, shows on its cell and is said once", async () => {
    const element = await render(savedWeek());
    await focusCell(element, "0-1");
    // The door's answer: the schedule it would answer can only come from the read that failed.
    setLocksOnServer.mockRejectedValue({
      doneUnshown: true,
      cause: new Error("The read failed.")
    });
    getInputs.mockResolvedValue(savedWeek([[",1,,", ",,,"]]));
    const said = q(element, '[data-id="announce"]');
    // Every write of the live line, the same words again too: a screen reader may read each.
    const records = [];
    const observer = new MutationObserver((some) => records.push(...some));
    observer.observe(said, {
      childList: true,
      characterData: true,
      characterDataOldValue: true,
      subtree: true
    });
    jest.spyOn(console, "error").mockImplementation(() => {});
    await choose(element, "Lock Bunk 1 · Monday · Period 1");
    await flush();
    console.error.mockRestore();
    records.push(...observer.takeRecords());
    observer.disconnect();
    // What a write wrote is what the next one of the same node found there.
    const written = records.flatMap((record, i) => {
      if (record.type === "childList") {
        return [...record.addedNodes].map((node) => node.textContent);
      }
      const next = records
        .slice(i + 1)
        .find((other) => other.target === record.target);
      return [next ? next.oldValue : record.target.data];
    });
    expect(cellAt(element, "0-1").querySelector(".cell-lock")).not.toBeNull();
    expect(q(element, '[data-id="announce"]')).toBe(said);
    expect(
      written.map((text) => text.trim()).filter((text) => text !== "")
    ).toEqual(["Locked Bunk 1, Monday, Period 1."]);
    expect(q(element, '[data-id="build-error"]')).toBeNull();
  });

  it("CORE-6.44: a Lock done but not shown, read again, puts the cursor back on the Edit menu", async () => {
    const element = await render(savedWeek());
    setLocksOnServer.mockRejectedValue({
      body: {
        message: "Done, but the screen couldn't show it yet. Reload the page.",
        exceptionType: "System.AuraHandledException"
      }
    });
    await choose(element, "Lock Monday");
    await flush();
    expect(editorRoot(element).activeElement).toBe(editMenu(element));
  });

  it("CORE-6.44: a Lock kept with the save's own answer, read again, says it was locked and goes back to the Edit menu", async () => {
    const element = await render(savedWeek());
    setLocksOnServer.mockRejectedValue({
      doneUnshown: true,
      cause: { body: { message: "Disconnected or Canceled" } },
      answer: {
        conflict: false,
        revision: "2026-06-29:2|2026-06-30:1",
        schedule: { days: savedWeek().days }
      }
    });
    await choose(element, "Lock Monday");
    await flush();
    expect(q(element, '[data-id="announce"]').textContent).toContain("Locked");
    expect(editorRoot(element).activeElement).toBe(editMenu(element));
  });

  it("CORE-6.44: a Lock done but not shown whose read fails too keeps the Done line", async () => {
    const element = await render(savedWeek());
    setLocksOnServer.mockRejectedValue({
      body: {
        message: "Done, but the screen couldn't show it yet. Reload the page.",
        exceptionType: "System.AuraHandledException"
      }
    });
    getInputs.mockRejectedValue({
      body: { message: "Disconnected or Canceled" }
    });
    jest.spyOn(console, "error").mockImplementation(() => {});
    await choose(element, "Lock Monday");
    await flush();
    console.error.mockRestore();
    expect(q(element, '[data-id="build-error"]').textContent.trim()).toMatch(
      /^Done, but the screen couldn't show it yet\. Reload the page\./
    );
  });

  it("CORE-6.44: a Lock done but not shown whose read fails after another week is opened says nothing over that week", async () => {
    const element = await render(savedWeek());
    element.setup = nsRecord({
      ...SETUP,
      weeks: [...SETUP.weeks, { Id: "a0W000000000002AAA", Name: "Week 2" }]
    });
    await flush();
    setLocksOnServer.mockRejectedValue({
      body: {
        message: "Done, but the screen couldn't show it yet. Reload the page.",
        exceptionType: "System.AuraHandledException"
      }
    });
    let failRead;
    getInputs.mockImplementationOnce(
      () =>
        new Promise((resolve, reject) => {
          failRead = reject;
        })
    );
    await choose(element, "Lock Monday");
    element.openWeek("a0W000000000002AAA");
    await flush();
    jest.spyOn(console, "error").mockImplementation(() => {});
    failRead({ body: { message: "Disconnected or Canceled" } });
    await flush();
    console.error.mockRestore();
    const error = q(element, '[data-id="build-error"]');
    expect(error ? error.textContent : "").not.toMatch(/^Done, but/);
  });

  it("CORE-6.44: a Lock done but not shown after another week is opened says nothing of it there, though that week reads well", async () => {
    const element = await render(savedWeek());
    element.setup = nsRecord({
      ...SETUP,
      weeks: [...SETUP.weeks, { Id: "a0W000000000002AAA", Name: "Week 2" }]
    });
    await flush();
    let answer;
    setLocksOnServer.mockImplementation(
      () =>
        new Promise((resolve, reject) => {
          answer = reject;
        })
    );
    await choose(element, "Lock Monday");
    // The picker is held while the Lock is on its way; another season's setup still moves it.
    element.setup = nsRecord({
      ...SETUP,
      weeks: [{ Id: "a0W000000000002AAA", Name: "Week 2" }]
    });
    await flush();
    answer({
      body: {
        message: "Done, but the screen couldn't show it yet. Reload the page.",
        exceptionType: "System.AuraHandledException"
      }
    });
    await flush();
    await flush();
    expect(q(element, '[data-id="announce"]').textContent).not.toMatch(
      /Locked/
    );
  });

  // GEN-10.12 (Greg 2026-11-12): Rebuild keeps the week as a version first, so it asks nothing.
  it("Rebuild with locks asks nothing: it goes at once", async () => {
    const element = await render(savedWeek([[",1,,", ",,,"]]));
    saveWeekOnServer.mockImplementation(
      keeping({
        conflict: false,
        scheduleId: SCHEDULE,
        revision: "2026-06-29:2|2026-06-30:2",
        locks: []
      })
    );
    q(element, '[data-id="build-Rebuild"]').click();
    await flush();
    expect(q(element, '[data-id="confirm"]')).toBeNull();
    await until(() => saveWeekOnServer.mock.calls.length > 0);
    expect(saveWeekOnServer.mock.calls[0][0].request.action).toBe("Rebuild");
  });

  it("Start over: the server clears the locks, and none show after", async () => {
    const element = await render(savedWeek([[",1,,", ",,,"]]));
    saveWeekOnServer.mockImplementation(
      keeping({
        conflict: false,
        scheduleId: SCHEDULE,
        revision: "2026-06-29:2|2026-06-30:2",
        locks: []
      })
    );
    q(element, '[data-id="build-StartOver"]').click();
    await until(() => saveWeekOnServer.mock.calls.length > 0);
    await flush();
    expect(saveWeekOnServer.mock.calls[0][0].request.action).toBe("StartOver");
    expect(cellAt(element, "0-1").querySelector(".cell-lock")).toBeNull();
  });

  it("a cell cleared by hand is kept empty by Fill Open Cells, as one locked empty is, and the Why list says why", async () => {
    const element = await render(savedWeek([[",,2,", ",,,"]]));
    const cell = cellAt(element, "0-2");
    expect(cell.querySelector(".cell-lock")).toBeNull();
    expect(cell.textContent).toContain("Open");
    const { open } = q(element, "c-week-checks").measure;
    expect(open.map((line) => line.text)).toEqual([
      "Bunk 1 · Monday · Period 2: Cleared by hand"
    ]);
    q(element, '[data-id="build-FillOpen"]').click();
    await until(() => saveWeekOnServer.mock.calls.length > 0);
    const [bunk1] = saveWeekOnServer.mock.calls[0][0].request.days[0].rows;
    expect(bunk1.split(",")[2]).toBe("");
    expect(bunk1.split(",")[3]).not.toBe("");
  });

  it("Fill Open Cells isn't offered when every cell left empty was cleared by hand", async () => {
    const inputs = savedWeek([
      [",,2,2", ",2,2,2"],
      [",,2,2", ",2,2,2"]
    ]);
    const element = await render(inputs);
    expect(q(element, '[data-id="build-FillOpen"]').disabled).toBe(true);
  });

  it("lock a cell, Start over, then fill: the cleared lock no longer keeps the cell empty", async () => {
    // Monday, Bunk 1, Period 3 is Open and locked: a build would leave it empty.
    const element = await render(savedWeek([[",,1,", ",,,"]]));
    saveWeekOnServer.mockImplementationOnce(
      keeping({
        conflict: false,
        scheduleId: SCHEDULE,
        revision: "2026-06-29:2|2026-06-30:2",
        locks: []
      })
    );
    q(element, '[data-id="build-StartOver"]').click();
    await until(() => saveWeekOnServer.mock.calls.length > 0);
    await flush();
    saveWeekOnServer.mockImplementationOnce(
      keeping({
        conflict: false,
        scheduleId: SCHEDULE,
        revision: "2026-06-29:3|2026-06-30:3",
        locks: []
      })
    );
    q(element, '[data-id="build-FillOpen"]').click();
    await until(() => saveWeekOnServer.mock.calls.length > 1);
    const sent = saveWeekOnServer.mock.calls[1][0].request;
    expect(sent.action).toBe("FillOpen");
    // The cell the lock held empty is filled now (the server cleared the lock).
    expect(sent.days[0].rows[0].split(",")[2]).not.toBe("");
  });

  it("CORE-6.43: a Lock with no answer puts the cursor back on the Edit menu, after the week is read again", async () => {
    const element = await render(savedWeek());
    setLocksOnServer.mockRejectedValueOnce({
      body: { message: "Disconnected or Canceled" }
    });
    const reads = getInputs.mock.calls.length;
    jest.spyOn(console, "error").mockImplementation(() => {});
    await focusCell(element, "0-1");
    await choose(element, "Lock Bunk 1 · Monday · Period 1");
    await flush();
    console.error.mockRestore();
    expect(getInputs.mock.calls.length).toBe(reads + 1);
    expect(editorRoot(element).activeElement).toBe(editMenu(element));
  });

  it("CORE-6.43: a Lock with no answer leaves the cursor where it was moved while the week was read again", async () => {
    const element = await render(savedWeek());
    setLocksOnServer.mockRejectedValueOnce({
      body: { message: "Disconnected or Canceled" }
    });
    let answer;
    getInputs.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      })
    );
    jest.spyOn(console, "error").mockImplementation(() => {});
    await focusCell(element, "0-1");
    await choose(element, "Lock Bunk 1 · Monday · Period 1");
    await flush();
    const outside = document.createElement("button");
    document.body.appendChild(outside);
    outside.focus();
    answer(savedWeek());
    await flush();
    console.error.mockRestore();
    expect(document.activeElement).toBe(outside);
    outside.remove();
  });

  it("after a Lock is saved, focus is back on the Edit menu", async () => {
    const element = await render(savedWeek());
    const after = savedWeek([[",1,,", ",,,"]]);
    setLocksOnServer.mockResolvedValue({
      conflict: false,
      revision: "2026-06-29:2|2026-06-30:1",
      schedule: { days: after.days }
    });
    await choose(element, "Lock Monday");
    await flush();
    expect(editorRoot(element).activeElement).toBe(editMenu(element));
  });

  it("another week chosen while a Lock saves: the screen isn't left waiting", async () => {
    const element = await render(savedWeek());
    let answer;
    setLocksOnServer.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      })
    );
    await choose(element, "Lock Monday");
    // The pickers wait while it saves...
    expect(q(element, '[data-id="week"]').disabled).toBe(true);
    // ...but setup read again without this week moves on (as if the week was deleted).
    getInputs.mockResolvedValue(savedWeek());
    element.setup = {
      ...SETUP,
      weeks: [{ Id: "a0K000000000002AAA", Name: "Week 2" }]
    };
    await flush();
    answer({ conflict: false, revision: "x", schedule: { days: [] } });
    await flush();
    expect(q(element, '[data-id="build-Rebuild"]').disabled).toBe(false);
    expect(lockRows(element).every((row) => !row.disabled)).toBe(true);
  });

  it("a cell reached in one week isn't offered in the next", async () => {
    const element = await render(savedWeek());
    await focusCell(element, "0-1");
    expect(menuLabels(element)).toContain("Lock Bunk 1 · Monday · Period 1");
    getInputs.mockResolvedValue(savedWeek());
    element.setup = {
      ...SETUP,
      weeks: [{ Id: "a0K000000000002AAA", Name: "Week 2" }]
    };
    await flush();
    expect(menuLabels(element)).toEqual(["Lock Monday"]);
  });

  it("Start over with only locks on Open cells clears them too", async () => {
    // Nothing placed but Flagpole; Bunk 1's Period 2 locked empty.
    const inputs = camp({ ...SMALL, scheduleId: SCHEDULE });
    inputs.days[0] = { ...inputs.days[0], locks: [",,1,", ",,,"] };
    const element = await render(inputs);
    saveWeekOnServer.mockImplementation(
      keeping({
        conflict: false,
        scheduleId: SCHEDULE,
        revision: "2026-06-29:2|2026-06-30:2",
        locks: []
      })
    );
    q(element, '[data-id="build-StartOver"]').click();
    await until(() => saveWeekOnServer.mock.calls.length > 0);
    await flush();
    expect(saveWeekOnServer.mock.calls[0][0].request.action).toBe("StartOver");
    expect(cellAt(element, "0-2").querySelector(".cell-lock")).toBeNull();
  });

  it("a day that can't be read: Edit offers no Lock (the server would refuse)", async () => {
    const inputs = savedWeek();
    inputs.days[1] = { ...inputs.days[1], problem: "the grid has 3 rows" };
    const element = await render(inputs);
    expect(menuLabels(element)).toEqual([]);
  });
});
