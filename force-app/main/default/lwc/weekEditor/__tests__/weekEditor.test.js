// The week editor on its own, the way a host uses it: it is handed a week and a saver, and says
// what happened (Manual Build's own tests drive the same editor through the whole screen).
import { createElement } from "lwc";
import WeekEditor from "c/weekEditor";
import { buildTerms } from "c/terms";
import { nsRecord } from "test-support/namespace";
import { WITH_SOCCER, WITH_SWIM, draft, schedule } from "./data/draftFixture";
import { flush } from "test-support/flush";

const SETUP = { activities: [], locations: [] };
const LABELS = [
  { term: "Group", singular: "Bunk", plural: "Bunks", isCustom: true }
];

/** What the host's saver answers: the week as it now is. */
const saved = (items, rows, conflicts = []) => ({
  status: "saved",
  conflicts,
  schedule: schedule(items, rows)
});

async function render(saveRuns, options = {}) {
  const element = createElement("c-week-editor", {
    is: WeekEditor
  });
  element.terms = buildTerms(LABELS);
  element.setup = nsRecord(SETUP);
  element.weekName = "Week 1";
  element.programName = "Main";
  element.saveRuns = saveRuns;
  element.restoring = !!options.restoring;
  const heard = { state: [], edited: 0, errors: [], reloads: 0 };
  element.addEventListener("statechange", (e) => heard.state.push(e.detail));
  element.addEventListener("edited", () => (heard.edited += 1));
  element.addEventListener("errorchange", (e) =>
    heard.errors.push(e.detail.message)
  );
  element.addEventListener("reload", () => (heard.reloads += 1));
  document.body.appendChild(element);
  element.show(draft(), true);
  await flush();
  return { element, heard };
}

const q = (element, selector) => element.shadowRoot.querySelector(selector);
const grid = (element) => q(element, '[data-id="edit-grid"]');
const cellText = (element, key) =>
  grid(element)
    .shadowRoot.querySelector(`[data-cell="${key}"]`)
    .querySelector(".cell-name").textContent;

async function press(target, key) {
  target.dispatchEvent(
    new KeyboardEvent("keydown", { key, bubbles: true, composed: true })
  );
  await flush();
}

/** Types "swim" into Bunk 1's Period 2 and chooses it. */
async function placeSwim(element) {
  await press(
    grid(element).shadowRoot.querySelector('[data-cell="0-1"]'),
    "Enter"
  );
  const input = q(element, '[data-id="slot-input"]');
  input.value = "swim";
  input.dispatchEvent(new CustomEvent("input"));
  await flush();
  await press(input, "Enter");
}

describe("c-week-editor", () => {
  afterEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
  });

  // CORE-6.42: a screen reader reads a write, so the same words again must be written again.
  it("CORE-6.42: the same words announced twice are written to the live line twice", async () => {
    const { element } = await render(jest.fn());
    const line = q(element, '[data-id="announce"]');
    const written = [];
    const observer = new MutationObserver((records) =>
      records.forEach((record) =>
        record.addedNodes.forEach((node) => written.push(node.textContent))
      )
    );
    observer.observe(line, { childList: true });
    element.announce("Locked.");
    await flush();
    element.announce("Locked.");
    await flush();
    observer.disconnect();
    expect(written.filter((text) => text !== "")).toEqual([
      "Locked.",
      "Locked."
    ]);
  });

  it("draws the week it is shown, with the view buttons, Undo and Redo", async () => {
    const { element } = await render(jest.fn());
    expect(grid(element).editable).toBe(true);
    expect(cellText(element, "0-0")).toBe("Flagpole");
    expect(cellText(element, "0-1")).toBe("Open");
    expect(q(element, '[data-id="undo"]').disabled).toBe(true);
    expect(q(element, '[data-id="redo"]').disabled).toBe(true);
    expect(element.settled).toBe(true);
  });

  it("DIV-1.4: Manual Build heads two bunks of one name with their divisions and names them so in the Why list", async () => {
    const element = createElement("c-week-editor", {
      is: WeekEditor
    });
    element.terms = buildTerms(LABELS);
    const division = (name, id) => ({
      division: { Name: name },
      groups: [{ Id: id }]
    });
    element.setup = nsRecord({
      ...SETUP,
      programs: [
        { divisions: [division("Hilltop", "g1"), division("Lakeside", "g2")] }
      ]
    });
    element.saveRuns = jest.fn();
    // Setup changed under Lakeside's Bunk 4 on Monday, Period 2: a Why list row naming it.
    element.setupDots = new Map([["2026-06-29|g2|t2", "Setup changed"]]);
    document.body.appendChild(element);
    const week = draft();
    week.schedule.days = week.schedule.days.map((d) => ({
      ...d,
      groups: d.groups.map((g) => ({ ...g, name: "Bunk 4" }))
    }));
    element.show(week, true);
    await flush();
    expect(
      [...grid(element).shadowRoot.querySelectorAll(".head-line")].map(
        (line) => line.textContent
      )
    ).toEqual(["Bunk 4", "Hilltop", "Bunk 4", "Lakeside"]);
    expect(element.measure.look.map((row) => row.text)).toEqual([
      "Bunk 4 (Lakeside) · Monday · Period 2: Setup changed"
    ]);
  });

  it("DIV-1.4: Activity View names two bunks of one name with their divisions", async () => {
    const element = createElement("c-week-editor", {
      is: WeekEditor
    });
    element.terms = buildTerms(LABELS);
    const division = (name, id) => ({
      division: { Name: name },
      groups: [{ Id: id }]
    });
    element.setup = nsRecord({
      ...SETUP,
      programs: [
        { divisions: [division("Hilltop", "g1"), division("Lakeside", "g2")] }
      ]
    });
    element.saveRuns = jest.fn();
    document.body.appendChild(element);
    // Both bunks at Soccer in Monday's Period 2.
    const week = draft(WITH_SOCCER, ["1,2,", "1,2,"]);
    week.schedule.days = week.schedule.days.map((d) => ({
      ...d,
      groups: d.groups.map((g) => ({ ...g, name: "Bunk 4" }))
    }));
    element.show(week, true);
    await flush();
    element.showActivity("a3");
    await flush();
    const cell = q(
      element,
      '[data-id="activity-grid"]'
    ).shadowRoot.querySelector('[data-cell="0-1"]');
    expect(cell.title).toBe("Bunk 4 (Hilltop), Bunk 4 (Lakeside)");
  });

  // Manual Build asks for the first cell just after Start, and in Salesforce the editor may not
  // have drawn the new week's grid yet: focus fell to the page (real-browser check, 2026-10-20).
  // A special day's or event's own schedule (ADR 0014 choice 15): one day, called by its name.
  it("planName: one named day, with no view buttons, day pills or drawer", async () => {
    const element = createElement("c-week-editor", {
      is: WeekEditor
    });
    element.terms = buildTerms(LABELS);
    element.setup = nsRecord(SETUP);
    element.planName = "Color War";
    element.saveRuns = jest.fn();
    document.body.appendChild(element);
    element.show(draft(), true);
    await flush();
    expect(q(element, '[data-view="day"]')).toBeNull();
    expect(q(element, '[data-id="day-pills"]')).toBeNull();
    expect(q(element, "c-build-palette")).toBeNull();
    expect(grid(element).label).toBe("Color War");
    await press(
      grid(element).shadowRoot.querySelector('[data-cell="0-1"]'),
      "Enter"
    );
    expect(
      q(element, '[data-id="slot-editor"]').getAttribute("aria-label")
    ).toMatch(/Color War/);
  });

  // ADR 0014 choice 15: what a special day started with is an ordinary cell of it, as on the
  // desktop (SpecialDayGridEditor.jsx), not a fixed activity's padlocked one.
  it("planName: a fixed activity brought in is an ordinary cell, typed over in one bunk", async () => {
    const element = createElement("c-week-editor", {
      is: WeekEditor
    });
    element.terms = buildTerms(LABELS);
    element.setup = nsRecord(SETUP);
    element.planName = "Color War";
    const saveRuns = jest
      .fn()
      .mockResolvedValue({ status: "saved", conflicts: [], schedule: null });
    element.saveRuns = saveRuns;
    document.body.appendChild(element);
    element.show(draft(), true);
    await flush();
    const flagpole =
      grid(element).shadowRoot.querySelector('[data-cell="0-0"]');
    expect(flagpole.getAttribute("aria-readonly")).toBeNull();
    expect(flagpole.className).not.toMatch(/set-time/);
    await press(flagpole, "Enter");
    const input = q(element, '[data-id="slot-input"]');
    input.value = "boating";
    input.dispatchEvent(new CustomEvent("input"));
    await flush();
    await press(input, "Enter");
    expect(saveRuns).toHaveBeenCalled();
    const run = saveRuns.mock.calls[0][0][0].runs[0];
    expect(run.groupId).toBe("g1");
    expect(run.before[0]).toBe("F:f1");
    expect(run.after[0]).toBe("A:a2");
  });

  it("focusCell asked before the grid is drawn puts focus on it once it is", async () => {
    const element = createElement("c-week-editor", {
      is: WeekEditor
    });
    element.terms = buildTerms(LABELS);
    element.setup = nsRecord(SETUP);
    element.weekName = "Week 1";
    element.programName = "Main";
    element.saveRuns = jest.fn();
    document.body.appendChild(element);
    await flush();
    expect(grid(element)).toBeNull();
    element.focusCell();
    element.show(draft(), true);
    await flush();
    expect(element.shadowRoot.activeElement).toBe(grid(element));
    expect(grid(element).shadowRoot.activeElement.dataset.cell).toBe("0-0");
  });

  it("sends an edit to the saver it was given, shows it at once, and tells the host", async () => {
    const saveRuns = jest.fn().mockResolvedValue(saved(WITH_SWIM, ["1,2,"]));
    const { element, heard } = await render(saveRuns);
    await placeSwim(element);
    expect(saveRuns).toHaveBeenCalledTimes(1);
    const [edits] = saveRuns.mock.calls[0];
    expect(edits).toHaveLength(1);
    expect(edits[0].runs[0]).toMatchObject({
      day: "2026-06-29",
      groupId: "g1",
      firstBlockId: "t2",
      after: ["A:a1"]
    });
    expect(cellText(element, "0-1")).toBe("Swim");
    expect(heard.edited).toBe(1);
    expect(heard.errors).toEqual([null]);
    // The host heard the editor was busy, then not.
    const busy = heard.state.map((s) => s.busy);
    expect(busy).toContain(true);
    expect(busy[busy.length - 1]).toBe(false);
    expect(element.busy).toBe(false);
    expect(element.savedWeek).toBe(
      heard.state[heard.state.length - 1].draft.schedule
    );
    expect(q(element, '[data-id="undo"]').disabled).toBe(false);
  });

  it("Undo is for this visit's own steps first, then what the host can take back, never over a save", async () => {
    let answer;
    const saveRuns = jest.fn().mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      })
    );
    const { element } = await render(saveRuns);
    const asked = jest.fn();
    element.addEventListener("undobefore", asked);
    element.undoBefore = "Rebuilt Week 1";
    await flush();
    const undo = () => q(element, '[data-id="undo"]');
    expect(undo().title).toBe("Undo: Rebuilt Week 1");
    await placeSwim(element);
    expect(undo().title).toMatch(/^Undo: Placed Swim/);
    undo().click();
    await flush();
    // Both saves are still on their way: the week is no longer as the Rebuild left it.
    expect(undo().disabled).toBe(true);
    expect(asked).not.toHaveBeenCalled();
    answer({ status: "refused", message: "Not allowed." });
    await flush();
    undo().click();
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it("a refusal from the saver says why, empties the queue, and asks the host to reload", async () => {
    const saveRuns = jest
      .fn()
      .mockResolvedValue({ status: "refused", message: "Not allowed." });
    const { element, heard } = await render(saveRuns);
    await placeSwim(element);
    expect(heard.errors).toHaveLength(1);
    expect(heard.errors[0]).toMatch(
      /^Your change wasn't saved: Placed Swim · .*\. Not allowed\.$/
    );
    expect(heard.reloads).toBe(1);
    // What is saved is no longer known here: there is nothing to undo.
    expect(q(element, '[data-id="undo"]').disabled).toBe(true);
    expect(element.busy).toBe(false);
  });

  it("a slot someone else changed asks, and Keep theirs leaves theirs", async () => {
    const saveRuns = jest
      .fn()
      .mockResolvedValue(
        saved(
          [
            ...WITH_SWIM.slice(0, 1),
            { kind: "A", id: "a3", name: "Soccer", gone: false }
          ],
          ["1,2,"],
          [0]
        )
      );
    const { element } = await render(saveRuns);
    await placeSwim(element);
    expect(q(element, '[data-id="conflict"]')).not.toBeNull();
    expect(element.settled).toBe(false);
    q(element, '[data-id="keep-theirs"]').click();
    await flush();
    expect(q(element, '[data-id="conflict"]')).toBeNull();
    expect(saveRuns).toHaveBeenCalledTimes(1);
    expect(cellText(element, "0-1")).toBe("Soccer");
  });

  it("while the host is restoring, an edit waits: it says so and sends nothing", async () => {
    const saveRuns = jest.fn();
    const { element } = await render(saveRuns, { restoring: true });
    await placeSwim(element);
    expect(saveRuns).not.toHaveBeenCalled();
    expect(q(element, '[data-id="notice"]').textContent).toBe(
      "One moment: the week is being saved or restored."
    );
    expect(cellText(element, "0-1")).toBe("Open");
  });

  it("a tool the host runs goes through the same queue and Undo", async () => {
    const saveRuns = jest
      .fn()
      .mockResolvedValueOnce(saved(WITH_SWIM, ["1,2,"]))
      .mockResolvedValueOnce(saved(undefined, ["1,,"]));
    const { element } = await render(saveRuns);
    await placeSwim(element);
    element.runTool({
      kind: "clear",
      dates: ["2026-06-29"],
      name: "Monday"
    });
    await flush();
    expect(saveRuns).toHaveBeenCalledTimes(2);
    expect(saveRuns.mock.calls[1][0][0].runs[0].after).toEqual([""]);
    expect(q(element, '[data-id="tool-notice"]').textContent).toContain(
      "Cleared Monday"
    );
    // One Undo takes the whole tool back.
    q(element, '[data-id="undo"]').click();
    await flush();
    expect(saveRuns).toHaveBeenCalledTimes(3);
  });

  it("a tool refused while the host holds edits says nothing was done, and its line never names the edit before it", async () => {
    let answer;
    const saveRuns = jest.fn().mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      })
    );
    const { element } = await render(saveRuns);
    // An earlier edit, still saving, is the last waiting edit.
    await placeSwim(element);
    element.restoring = true;
    element.runTool({ kind: "clear", dates: ["2026-06-29"], name: "Monday" });
    await flush();
    expect(q(element, '[data-id="tool-notice"]')).toBeNull();
    expect(q(element, '[data-id="notice"]').textContent).toBe(
      "One moment: the week is being saved or restored."
    );
    element.restoring = false;
    answer(saved(WITH_SWIM, ["1,2,"]));
    await flush();
    // Only the earlier edit was sent, and nothing about a Clear is said with it.
    expect(saveRuns).toHaveBeenCalledTimes(1);
    expect(q(element, '[data-id="tool-notice"]')).toBeNull();
    expect(cellText(element, "0-1")).toBe("Swim");
  });

  it("clear() lets go of the old week: no notice, nothing to undo", async () => {
    const saveRuns = jest.fn().mockResolvedValue(saved(WITH_SWIM, ["1,2,"]));
    const { element, heard } = await render(saveRuns);
    await placeSwim(element);
    element.setNotice("Someone else started this week; nothing was copied.");
    await flush();
    expect(q(element, '[data-id="notice"]')).not.toBeNull();
    element.clear();
    await flush();
    expect(q(element, '[data-id="notice"]')).toBeNull();
    expect(grid(element)).toBeNull();
    expect(heard.state[heard.state.length - 1].draft).toBeNull();
  });

  it("clear() also ends Undo and the typing box: the next week starts with neither", async () => {
    const saveRuns = jest.fn().mockResolvedValue(saved(WITH_SWIM, ["1,2,"]));
    const { element } = await render(saveRuns);
    await placeSwim(element);
    expect(q(element, '[data-id="undo"]').disabled).toBe(false);
    await press(
      grid(element).shadowRoot.querySelector('[data-cell="0-2"]'),
      "Enter"
    );
    expect(q(element, '[data-id="slot-editor"]')).not.toBeNull();
    element.clear();
    element.show(draft(), true);
    await flush();
    expect(q(element, '[data-id="slot-editor"]')).toBeNull();
    expect(q(element, '[data-id="undo"]').disabled).toBe(true);
    expect(q(element, '[data-id="redo"]').disabled).toBe(true);
  });

  describe("settled: nothing under way, so the host may read the week again", () => {
    it("is false while the typing box is open", async () => {
      const { element } = await render(jest.fn());
      await press(
        grid(element).shadowRoot.querySelector('[data-cell="0-1"]'),
        "Enter"
      );
      expect(q(element, '[data-id="slot-editor"]')).not.toBeNull();
      expect(element.settled).toBe(false);
      await press(q(element, '[data-id="slot-input"]'), "Escape");
      expect(element.settled).toBe(true);
    });

    it("is false while an edit is saving", async () => {
      let answer;
      const saveRuns = jest.fn().mockReturnValue(
        new Promise((resolve) => {
          answer = resolve;
        })
      );
      const { element } = await render(saveRuns);
      await placeSwim(element);
      expect(element.busy).toBe(true);
      expect(element.settled).toBe(false);
      answer(saved(WITH_SWIM, ["1,2,"]));
      await flush();
      expect(element.settled).toBe(true);
    });
  });

  describe("focus goes back to the cell", () => {
    /** The cell with keyboard focus in the grid, or null. */
    const focusedCell = (element) => {
      const on = grid(element).shadowRoot.activeElement;
      return on ? on.dataset.cell : null;
    };
    const theirs = [
      ...WITH_SWIM.slice(0, 1),
      { kind: "A", id: "a3", name: "Soccer", gone: false }
    ];
    const asked = async () => {
      const saveRuns = jest
        .fn()
        .mockResolvedValueOnce(saved(theirs, ["1,2,"], [0]))
        .mockResolvedValue(saved(WITH_SWIM, ["1,2,"]));
      const made = await render(saveRuns);
      await placeSwim(made.element);
      expect(q(made.element, '[data-id="conflict"]')).not.toBeNull();
      // The question has focus, so a cell having it later is the editor's doing.
      expect(focusedCell(made.element)).toBeNull();
      return made;
    };

    it("after Keep theirs", async () => {
      const { element } = await asked();
      q(element, '[data-id="keep-theirs"]').click();
      await flush();
      expect(focusedCell(element)).toBe("0-1");
    });

    it("after Use yours", async () => {
      const { element } = await asked();
      q(element, '[data-id="use-yours"]').click();
      await flush();
      expect(focusedCell(element)).toBe("0-1");
    });

    it("after Escape on the question, which keeps theirs", async () => {
      const { element } = await asked();
      await press(q(element, '[data-id="conflict"]'), "Escape");
      expect(q(element, '[data-id="conflict"]')).toBeNull();
      expect(cellText(element, "0-1")).toBe("Soccer");
      expect(focusedCell(element)).toBe("0-1");
    });

    it("after Escape closes the typing box", async () => {
      const { element } = await render(jest.fn());
      await press(
        grid(element).shadowRoot.querySelector('[data-cell="0-1"]'),
        "Enter"
      );
      const input = q(element, '[data-id="slot-input"]');
      expect(element.shadowRoot.activeElement).toBe(input);
      expect(focusedCell(element)).toBeNull();
      await press(input, "Escape");
      expect(q(element, '[data-id="slot-editor"]')).toBeNull();
      expect(focusedCell(element)).toBe("0-1");
    });
  });
});

describe("the rail's room", () => {
  const read = (file) =>
    require("fs").readFileSync(
      require("path").join(__dirname, "../..", file),
      "utf8"
    );
  const bar = () => read("scheduleBar/scheduleBar.css");
  // Jest draws no layout, so this can only hold the rule in place: measured in a real browser by
  // cloudflare/app/test/bar-walk.test.ts. Greg 2026-12-25: "no two lines".
  it("is one line, folding when its parts don't fit (c/barFit), never wrapping", () => {
    expect(bar()).not.toMatch(/flex-wrap/);
    expect(read("weekEditor/weekEditor.js")).toContain("this.barFit.watch(");
    expect(read("schedules/schedules.js")).toContain("this.barFit.watch(");
  });

  // Greg 2026-12-25: "all of the schedule bars needs to be synced".
  it("is one bar for every schedule, none with a layout of its own", () => {
    for (const bundle of ["weekEditor", "schedules"]) {
      const css = read(`${bundle}/${bundle}.css`);
      expect(css).toContain('@import "c/scheduleBar";');
      expect(css).not.toMatch(/\n\.(rail|bar)\s*{/);
    }
  });

  // The days keep their width while the bunk or the activity shows, and a message has its place
  // with or without one, so nothing on the bar moves with either.
  it("holds the days' place whichever view shows, and keeps a message's place", () => {
    const css = bar();
    expect(css.match(/\.bar-choice_held\s*{[^}]*}/)[0]).toMatch(
      /visibility: hidden;/
    );
    expect(css.match(/\.bar-messages\s*{[^}]*}/)[0]).toMatch(
      /flex: 0 1 12rem;/
    );
  });

  // A long special day's name on its day's pill pushed Week 2's rail 320px past a phone's edge
  // (UI pass, 2026-11-10): it takes only the width left beside the days, and ends in "…".
  it("a special day's name on a day pill takes no room of its own", () => {
    const name = read("weekEditor/weekEditor.css").match(
      /\.pill-special\s*{[^}]*}/
    )[0];
    expect(name).toMatch(/flex: 1 1 0;/);
    expect(name).toMatch(/text-overflow: ellipsis;/);
  });

  // A long special day's name was held to the time column's width, one word per line (UI pass,
  // 2026-11-10): it takes the row's room, the notes moving under it when the row runs out.
  it("a replaced day's line gives the special day's name the row's room", () => {
    const css = require("fs").readFileSync(
      require("path").join(__dirname, "../weekEditor.css"),
      "utf8"
    );
    const name = css.match(/\.special-name\s*{[^}]*}/)[0];
    expect(name).toMatch(/flex: 0 1 auto;/);
    expect(name).not.toMatch(/[^-]width: var\(--scheduler-head-w\)/);
    expect(css.match(/\.special-line\s*{[^}]*}/)[0]).toMatch(
      /flex-wrap: wrap;/
    );
  });

  it("keeps the grid's screen-reader words inside what scrolls, not widening the page", () => {
    const css = require("fs").readFileSync(
      require("path").join(__dirname, "../../scheduleGrid/scheduleGrid.css"),
      "utf8"
    );
    expect(css.match(/\.frame-scroll\s*{[^}]*}/)[0]).toMatch(
      /position: relative;/
    );
  });

  it("on a phone anchors the rail's menus itself, so they open under it", () => {
    const phone = bar().split("@media (max-width: 40em)")[1];
    expect(phone).toMatch(/\.bar\s*{[^}]*position: relative;/);
    expect(phone).toMatch(/--scheduler-pop-host: static;/);
  });
});
