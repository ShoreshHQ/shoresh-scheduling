import { createElement } from "lwc";
import ManualBuild from "c/manualBuild";
import getDraft from "@salesforce/apex/ManualBuildController.getDraft";
import startBlankWeek from "@salesforce/apex/ManualBuildController.startBlankWeek";
import saveSlots from "@salesforce/apex/ManualBuildController.saveSlots";
import addActivity from "@salesforce/apex/ManualBuildController.addActivity";
import removeAddedActivity from "@salesforce/apex/AddedActivityController.removeFromManualBuild";
import { buildTerms } from "c/terms";
import { savesTold } from "test-support/saves-told";
import { nsRecord } from "test-support/namespace";
import {
  editorRoot,
  find,
  findAll,
  focusedCellKey
} from "test-support/week-editor";
import {
  WITH_SOCCER,
  WITH_SWIM,
  draft,
  schedule
} from "../../weekEditor/__tests__/data/draftFixture";
import { useYoursSendsWhatWasShown } from "../../weekEditor/__tests__/data/shownIsSent";
import { flush } from "test-support/flush";

const SETUP = {
  season: { Id: "se1", Name: "Summer 2026" },
  weeks: [{ Id: "w1", Name: "Week 1" }],
  programs: [{ program: { Id: "p1", Name: "Main" } }],
  activities: [],
  locations: []
};
// Everything building needs (desktop readiness.js), so Start a blank week is offered.
const READY = {
  ...SETUP,
  programs: [
    {
      program: { Id: "p1", Name: "Main", Monday__c: true },
      divisions: [
        { division: { Id: "d1", Name: "Juniors" }, groups: [{ Id: "g1" }] }
      ],
      timeBlocks: [{ Id: "t1", Name: "Period 1" }]
    }
  ],
  activities: [{ Id: "a1", Name: "Swim" }]
};
const LABELS = [
  { term: "Group", singular: "Bunk", plural: "Bunks", isCustom: true }
];

function later() {
  let answer;
  const promise = new Promise((resolve) => {
    answer = resolve;
  });
  return { promise, answer };
}

async function render(setup = SETUP) {
  const element = createElement("c-manual-build", {
    is: ManualBuild
  });
  element.terms = buildTerms(LABELS);
  element.setup = nsRecord(setup);
  document.body.appendChild(element);
  await flush();
  return element;
}

const q = (element, selector) => find(element, selector);
const qa = (element, selector) => findAll(element, selector);
const grid = (element) => q(element, '[data-id="edit-grid"]');
const cell = (element, key) =>
  grid(element).shadowRoot.querySelector(`[data-cell="${key}"]`);
const cellText = (element, key) =>
  cell(element, key).querySelector(".cell-name").textContent;

async function press(target, key) {
  target.dispatchEvent(
    new KeyboardEvent("keydown", { key, bubbles: true, composed: true })
  );
  await flush();
}

async function type(element, text) {
  const input = q(element, '[data-id="slot-input"]');
  input.value = text;
  input.dispatchEvent(new CustomEvent("input"));
  await flush();
  return input;
}

const optionLabels = (element) =>
  qa(element, '[role="option"] .option-label').map((o) => o.textContent.trim());

/** What the server answers after an edit: the draft as it now is. */
const answer = (items, rows, conflicts = []) => ({
  conflicts,
  schedule: schedule(items, rows)
});

describe("c-manual-build", () => {
  afterEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
    jest.clearAllMocks();
  });

  // Greg 2026-12-25: Roots is in the side menu.
  it("has no way back to Roots on its bar", async () => {
    getDraft.mockResolvedValue(null);
    const element = await render(READY);
    expect(q(element, "c-roots-back")).toBeNull();
  });

  it("a week not started offers Start a blank week, which opens it", async () => {
    getDraft.mockResolvedValue(null);
    startBlankWeek.mockResolvedValue(draft());
    const element = await render(READY);
    expect(getDraft).toHaveBeenCalledWith({ programId: "p1", weekId: "w1" });
    expect(grid(element)).toBeNull();
    const start = q(element, '[data-id="start-week"]');
    expect(start.label).toBe("Start a Blank Week");
    start.click();
    await flush();
    expect(startBlankWeek).toHaveBeenCalledWith({
      programId: "p1",
      weekId: "w1"
    });
    expect(grid(element).editable).toBe(true);
    expect(cellText(element, "0-0")).toBe("Flagpole");
    expect(cellText(element, "0-1")).toBe("Open");
    await expect(element).toBeAccessible();
  });

  it("CORE-6.39: a start on its way is told to the page, with what to say if this screen goes", async () => {
    getDraft.mockResolvedValue(null);
    startBlankWeek.mockReturnValue(later().promise);
    const element = await render(READY);
    const told = savesTold(element);
    q(element, '[data-id="start-week"]').click();
    await flush();
    const [start] = told;
    expect(start.done(draft())).toBe("Started Week 1.");
    expect(start.refused(draft())).toBeNull();
    // No week came back: never said as started.
    expect(start.refused(null)).toBe("Week 1 not started.");
    expect(start.failed({ body: { message: "Offline." } })).toBe(
      "Week 1 not started. Offline."
    );
    expect(start.refused({ ...draft(), startedBySomeoneElse: true })).toBe(
      "Week 1 not started. Someone else started it."
    );
  });

  // The button goes once the week is started; focus fell to the page in a real browser
  // (real-browser check, 2026-10-20, WCAG 2.4.3). It goes to the new week's first cell.
  it("after Start a blank week, focus goes to the new week's first cell", async () => {
    getDraft.mockResolvedValue(null);
    startBlankWeek.mockResolvedValue(draft());
    const element = await render(READY);
    const start = q(element, '[data-id="start-week"]');
    start.click();
    await flush();
    expect(q(element, '[data-id="start-week"]')).toBeNull();
    expect(focusedCellKey(element)).toBe("0-0");
  });

  // The read after no answer finds the week started, so Start is gone from under the cursor.
  it("CORE-6.43: a Start with no answer whose read again finds the week started puts focus on its first cell", async () => {
    getDraft.mockResolvedValue(null);
    startBlankWeek.mockRejectedValueOnce({
      body: { message: "Disconnected or Canceled" }
    });
    const element = await render(READY);
    getDraft.mockResolvedValue(draft());
    jest.spyOn(console, "error").mockImplementation(() => {});
    q(element, '[data-id="start-week"]').click();
    await flush();
    await flush();
    console.error.mockRestore();
    expect(q(element, '[data-id="start-week"]')).toBeNull();
    expect(focusedCellKey(element)).toBe("0-0");
  });

  it("after a start, focus the director put somewhere else stays there", async () => {
    getDraft.mockResolvedValue(null);
    const started = later();
    startBlankWeek.mockReturnValue(started.promise);
    const element = await render(READY);
    q(element, '[data-id="start-week"]').click();
    await flush();
    const elsewhere = document.createElement("button");
    document.body.appendChild(elsewhere);
    elsewhere.focus();
    started.answer(draft());
    await flush();
    expect(document.activeElement).toBe(elsewhere);
    expect(focusedCellKey(element)).toBeNull();
  });

  it("waits for the basics: everything still needed in one sentence, each a link", async () => {
    getDraft.mockResolvedValue(null);
    const element = await render({
      ...SETUP,
      programs: [{ program: { Id: "p1", Name: "Main" } }]
    });
    expect(q(element, '[data-id="start-week"]')).toBeNull();
    const needed = q(element, '[data-id="still-needed"]');
    expect(needed.textContent).toBe(
      "5 things still needed before you can build the schedule: Divisions, Bunks, Days, Time blocks and Activities."
    );
    const handler = jest.fn();
    element.addEventListener("navigate", handler);
    const links = [...needed.querySelectorAll("a")];
    expect(links.map((a) => [a.textContent, a.dataset.screen])).toEqual([
      ["Divisions", "divisions"],
      ["Bunks", "groups"],
      ["Days", "programs"],
      ["Time blocks", "timeBlocks"],
      ["Activities", "activities"]
    ]);
    await expect(element).toBeAccessible();
    links[2].click();
    expect(handler.mock.calls[0][0].detail).toEqual({ screen: "programs" });
  });

  it("offers the desktop's main action, Set up the first thing missing", async () => {
    getDraft.mockResolvedValue(null);
    const element = await render({ ...READY, activities: [] });
    const handler = jest.fn();
    element.addEventListener("navigate", handler);
    const button = q(element, '[data-id="set-up-first"]');
    expect(button.label).toBe("Set Up Activities");
    button.click();
    expect(handler.mock.calls[0][0].detail).toEqual({ screen: "activities" });
  });

  it("a link to a screen doesn't also follow its # address", async () => {
    getDraft.mockResolvedValue(null);
    const element = await render({ ...READY, activities: [] });
    const link = q(element, '[data-id="still-needed"] a');
    const click = new MouseEvent("click", { bubbles: true, cancelable: true });
    link.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
  });

  it("a week already started opens even with basics missing since", async () => {
    getDraft.mockResolvedValue(draft());
    const element = await render({ ...READY, activities: [] });
    expect(q(element, '[data-id="still-needed"]')).toBeNull();
    expect(grid(element)).not.toBeNull();
  });

  it("one thing missing reads as one thing", async () => {
    getDraft.mockResolvedValue(null);
    const element = await render({ ...READY, activities: [] });
    expect(q(element, '[data-id="still-needed"]').textContent).toBe(
      "One thing still needed before you can build the schedule: Activities."
    );
  });

  it("with no weeks or programs, says so instead of a week to choose", async () => {
    const element = await render({ ...READY, weeks: [], programs: [] });
    expect(getDraft).not.toHaveBeenCalled();
    expect(q(element, '[data-id="still-needed"]').textContent).toBe(
      "2 things still needed before you can build the schedule: Weeks and Programs."
    );
  });

  it("CORE-6.44: a Start done but not shown reads the week again and opens it; Start is not left to press into someone else's week", async () => {
    getDraft.mockResolvedValue(null);
    startBlankWeek.mockRejectedValueOnce({
      body: {
        message: "Done, but the screen couldn't show it yet. Reload the page.",
        exceptionType: "System.AuraHandledException"
      }
    });
    const element = await render(READY);
    getDraft.mockResolvedValue(draft());
    q(element, '[data-id="start-week"]').click();
    await flush();
    await flush();
    expect(getDraft).toHaveBeenCalledTimes(2);
    expect(q(element, '[data-id="start-week"]')).toBeNull();
    expect(grid(element).editable).toBe(true);
    expect(element.shadowRoot.textContent).not.toMatch(
      /not started|Someone else started/
    );
  });

  it("CORE-6.44: a Start done but not shown whose read fails too keeps the Done line and no Start", async () => {
    getDraft.mockResolvedValue(null);
    startBlankWeek.mockRejectedValueOnce({
      body: {
        message: "Done, but the screen couldn't show it yet. Reload the page.",
        exceptionType: "System.AuraHandledException"
      }
    });
    const element = await render(READY);
    getDraft.mockRejectedValue({
      body: { message: "Disconnected or Canceled" }
    });
    jest.spyOn(console, "error").mockImplementation(() => {});
    q(element, '[data-id="start-week"]').click();
    await flush();
    await flush();
    console.error.mockRestore();
    expect(element.shadowRoot.textContent).toMatch(
      /Done, but the screen couldn't show it yet\. Reload the page\./
    );
    expect(element.shadowRoot.textContent).not.toMatch(/not started/);
    expect(q(element, '[data-id="start-week"]')).toBeNull();
  });

  it("CORE-6.44: a Start done but not shown, read again, says it started", async () => {
    getDraft.mockResolvedValue(null);
    startBlankWeek.mockRejectedValueOnce({
      body: {
        message: "Done, but the screen couldn't show it yet. Reload the page.",
        exceptionType: "System.AuraHandledException"
      }
    });
    const element = await render(READY);
    getDraft.mockResolvedValue(draft());
    q(element, '[data-id="start-week"]').click();
    await flush();
    await flush();
    expect(q(element, '[data-id="announce"]').textContent).toContain(
      "Started Week 1."
    );
  });

  it("CORE-6.44: a Start done but not shown whose read fails after the week shown changes says nothing over that week", async () => {
    const twoWeeks = {
      ...READY,
      weeks: [
        { Id: "w1", Name: "Week 1" },
        { Id: "w2", Name: "Week 2" }
      ]
    };
    getDraft.mockResolvedValue(null);
    startBlankWeek.mockRejectedValueOnce({
      body: {
        message: "Done, but the screen couldn't show it yet. Reload the page.",
        exceptionType: "System.AuraHandledException"
      }
    });
    const element = await render(twoWeeks);
    let failRead;
    getDraft.mockImplementationOnce(
      () =>
        new Promise((resolve, reject) => {
          failRead = reject;
        })
    );
    q(element, '[data-id="start-week"]').click();
    await flush();
    getDraft.mockResolvedValue(null);
    // The picker is held while the start is on its way; another season's setup still moves it.
    element.setup = nsRecord({
      ...READY,
      weeks: [{ Id: "w2", Name: "Week 2" }]
    });
    await flush();
    jest.spyOn(console, "error").mockImplementation(() => {});
    failRead({ body: { message: "Disconnected or Canceled" } });
    await flush();
    console.error.mockRestore();
    expect(element.shadowRoot.textContent).not.toMatch(/Done, but/);
  });

  it("CORE-6.44: a Start done but not shown whose read comes back after the week shown changes says nothing of it, and leaves the cursor be", async () => {
    const twoWeeks = {
      ...READY,
      weeks: [
        { Id: "w1", Name: "Week 1" },
        { Id: "w2", Name: "Week 2" }
      ]
    };
    getDraft.mockResolvedValue(null);
    startBlankWeek.mockRejectedValueOnce({
      body: {
        message: "Done, but the screen couldn't show it yet. Reload the page.",
        exceptionType: "System.AuraHandledException"
      }
    });
    const element = await render(twoWeeks);
    let answerRead;
    getDraft.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answerRead = resolve;
        })
    );
    q(element, '[data-id="start-week"]').click();
    await flush();
    getDraft.mockResolvedValue(null);
    element.setup = nsRecord({
      ...READY,
      weeks: [{ Id: "w2", Name: "Week 2" }]
    });
    await flush();
    answerRead(draft());
    await flush();
    await flush();
    expect(element.shadowRoot.textContent).not.toMatch(/Started Week 1/);
    expect(q(element, '[data-id="announce"]').textContent).not.toMatch(
      /Started Week 1/
    );
  });

  it("Start a blank week names any fixed or recurring activity whose slot was taken", async () => {
    getDraft.mockResolvedValue(null);
    startBlankWeek.mockResolvedValue({
      ...draft(),
      notPlaced: ["Rest · Bunk 2 · Monday", "Rest · Bunk 2 · Monday"]
    });
    const element = await render(READY);
    q(element, '[data-id="start-week"]').click();
    await flush();
    const note = q(element, '[data-id="not-placed"]');
    expect(note.textContent).toContain("Rest · Bunk 2 · Monday");
    // Two bunks can share a name: both are listed.
    expect(note.querySelectorAll("li")).toHaveLength(2);
    // Said in plain words, with no dot (Greg, 2026-12-26).
    expect(note.querySelector("c-dot")).toBeNull();
    expect(note.querySelector('[data-id="not-placed-words"]').textContent).toBe(
      "Not placed: the cell was taken"
    );
  });

  it("names what a special day it shows had no room for", async () => {
    const line = "Sack race · Bunk 1 · Tuesday · Relays";
    getDraft.mockResolvedValue({
      ...draft(),
      specials: { days: [], notPlaced: [line] }
    });
    const element = await render(READY);
    const lines = q(element, '[data-id="not-placed"]').querySelectorAll("li");
    expect([...lines].map((li) => li.textContent)).toEqual([line]);
  });

  it("is a keyboard grid with one cell in the tab order; arrows move between cells", async () => {
    getDraft.mockResolvedValue(draft());
    const element = await render();
    const frame = grid(element).shadowRoot.querySelector('[role="grid"]');
    expect(frame).not.toBeNull();
    expect(cell(element, "0-0").getAttribute("tabindex")).toBe("0");
    expect(cell(element, "0-1").getAttribute("tabindex")).toBe("-1");
    await press(cell(element, "0-0"), "ArrowDown");
    expect(cell(element, "0-1").getAttribute("tabindex")).toBe("0");
    await press(cell(element, "0-1"), "ArrowRight");
    expect(cell(element, "1-1").getAttribute("tabindex")).toBe("0");
  });

  it("Enter, typing, and Enter place an activity at its full length; it saves at once", async () => {
    getDraft.mockResolvedValue(draft());
    const saved = later();
    saveSlots.mockReturnValue(saved.promise);
    const element = await render();
    await press(cell(element, "0-1"), "Enter");
    expect(
      q(element, '[data-id="slot-editor"]').getAttribute("aria-label")
    ).toBe("Bunk 1 · Monday · Period 2");
    const input = await type(element, "boa");
    expect(optionLabels(element)).toEqual([
      "Boating",
      'Add "boa" to activities'
    ]);
    await press(input, "Enter");
    expect(saveSlots).toHaveBeenCalledWith({
      scheduleId: "d1",
      edits: [
        {
          runs: [
            {
              day: "2026-06-29",
              groupId: "g1",
              firstBlockId: "t2",
              before: ["", ""],
              after: ["A:a2", "^A:a2"],
              blockIds: ["t2", "t3"]
            }
          ]
        }
      ]
    });
    // Shown before the server answers, and the editor is gone.
    expect(q(element, '[data-id="slot-editor"]')).toBeNull();
    expect(cellText(element, "0-1")).toBe("Boating");
    expect(cell(element, "0-1").getAttribute("aria-rowspan")).toBe("2");
    saved.answer(
      answer(
        [...WITH_SOCCER.slice(0, 1), { kind: "A", id: "a2", name: "Boating" }],
        ["1,2,^", "1,,"]
      )
    );
    await flush();
    expect(q(element, '[data-id="announce"]').textContent).toContain(
      "Placed Boating · Bunk 1 · Monday · Period 2"
    );
  });

  it("double-click opens the same editor", async () => {
    getDraft.mockResolvedValue(draft());
    const element = await render();
    cell(element, "1-1").dispatchEvent(
      new CustomEvent("dblclick", { bubbles: true, composed: true })
    );
    await flush();
    expect(
      q(element, '[data-id="slot-editor"]').getAttribute("aria-label")
    ).toBe("Bunk 2 · Monday · Period 2");
  });

  it("an activity not set up for the bunk is offered last, its words plain beside it, with no dot", async () => {
    getDraft.mockResolvedValue(draft());
    const element = await render();
    await press(cell(element, "1-1"), "Enter");
    expect(optionLabels(element)).toEqual(["Boating", "Soccer", "Swim"]);
    expect(qa(element, '[role="option"] c-dot')).toHaveLength(0);
    const tags = qa(element, '[role="option"] [data-id="option-tag"]');
    expect(tags.map((t) => t.textContent)).toEqual(["Not set up for Bunk 2"]);
  });

  it("screen readers hear an option's words in the option itself", async () => {
    getDraft.mockResolvedValue(draft());
    const element = await render();
    await press(cell(element, "1-1"), "Enter");
    await type(element, "sw");
    const option = q(element, '[role="option"]');
    expect(option.textContent).toContain("Not set up for Bunk 2");
  });

  it("Delete clears a placed slot; Open is offered when typing into a filled one", async () => {
    getDraft.mockResolvedValue(draft(WITH_SOCCER, ["1,2,", "1,,"]));
    saveSlots.mockResolvedValue(
      answer(WITH_SOCCER.slice(0, 1), ["1,,", "1,,"])
    );
    const element = await render();
    await press(cell(element, "0-1"), "Enter");
    expect(optionLabels(element)[0]).toBe("Open");
    await press(q(element, '[data-id="slot-input"]'), "Escape");
    expect(q(element, '[data-id="slot-editor"]')).toBeNull();
    await press(cell(element, "0-1"), "Delete");
    expect(saveSlots.mock.calls[0][0].edits[0].runs[0]).toEqual({
      day: "2026-06-29",
      groupId: "g1",
      firstBlockId: "t2",
      before: ["A:a3"],
      after: [""],
      blockIds: ["t2"]
    });
    expect(cellText(element, "0-1")).toBe("Open");
  });

  it("a fixed activity and a slot where a bunk isn't at camp change by hand (Greg, 2026-10-26)", async () => {
    getDraft.mockResolvedValue(draft());
    saveSlots.mockResolvedValue(answer(WITH_SWIM, ["2,,", "1,,"]));
    const element = await render();
    expect(cellText(element, "1-2")).toBe("Not at camp");
    // Swim typed over Flagpole: the director knows it can happen; the Why list reminds them.
    await press(cell(element, "0-0"), "Enter");
    await press(await type(element, "swim"), "Enter");
    expect(saveSlots.mock.calls[0][0].edits[0].runs[0]).toMatchObject({
      groupId: "g1",
      firstBlockId: "t1",
      before: ["F:f1"],
      after: ["A:a1"]
    });
    // Soccer typed where Bunk 2 is not at camp.
    saveSlots.mockResolvedValue(answer(WITH_SOCCER, ["1,,", "1,,2"]));
    await press(cell(element, "1-2"), "Enter");
    await press(await type(element, "soccer"), "Enter");
    expect(saveSlots.mock.calls[1][0].edits[0].runs[0]).toMatchObject({
      groupId: "g2",
      firstBlockId: "t3",
      before: [""],
      after: ["A:a3"]
    });
  });

  it("a new name adds it to activities, then places it", async () => {
    getDraft.mockResolvedValue(draft());
    addActivity.mockResolvedValue({
      id: "a7",
      name: "Archery",
      length: 1,
      notFor: []
    });
    saveSlots.mockResolvedValue(
      answer(
        [...WITH_SOCCER.slice(0, 1), { kind: "A", id: "a7", name: "Archery" }],
        ["1,2,", "1,,"]
      )
    );
    const element = await render();
    await press(cell(element, "0-1"), "Enter");
    const input = await type(element, "  Archery ");
    expect(optionLabels(element)).toEqual(['Add "Archery" to activities']);
    await press(input, "Enter");
    expect(addActivity).toHaveBeenCalledWith({
      scheduleId: "d1",
      name: "Archery"
    });
    expect(saveSlots.mock.calls[0][0].edits[0].runs[0].after).toEqual(["A:a7"]);
    expect(cellText(element, "0-1")).toBe("Archery");
  });

  // LOCK-4.11
  it("a name no activity has offers the closest ones first, so Enter places one the season has", async () => {
    getDraft.mockResolvedValue(draft());
    saveSlots.mockResolvedValue(answer(WITH_SWIM, ["1,2,", "1,,"]));
    const element = await render();
    await press(cell(element, "0-1"), "Enter");
    const input = await type(element, "swsw");
    expect(optionLabels(element)).toEqual(["Swim", 'Add "swsw" to activities']);
    await press(input, "Enter");
    expect(addActivity).not.toHaveBeenCalled();
    expect(saveSlots.mock.calls[0][0].edits[0].runs[0].after).toEqual(["A:a1"]);
  });

  // LOCK-5.5, LOCK-6.3
  it("Undo of a new name takes it off activities again, Redo adds it back, and the page hears each", async () => {
    getDraft.mockResolvedValue(draft());
    addActivity
      .mockResolvedValueOnce({
        id: "a7",
        name: "Zoo trip",
        length: 1,
        notFor: [],
        created: true
      })
      .mockResolvedValueOnce({
        id: "a8",
        name: "Zoo trip",
        length: 1,
        notFor: [],
        created: true
      });
    removeAddedActivity.mockResolvedValue(true);
    const zoo = (id) => [
      ...WITH_SOCCER.slice(0, 1),
      { kind: "A", id, name: "Zoo trip" }
    ];
    saveSlots
      .mockResolvedValueOnce(answer(zoo("a7"), ["1,2,", "1,,"]))
      .mockResolvedValueOnce(answer(WITH_SOCCER.slice(0, 1), ["1,,", "1,,"]))
      .mockResolvedValueOnce(answer(zoo("a8"), ["1,2,", "1,,"]));
    const element = await render();
    const heard = jest.fn();
    element.addEventListener("seasonchanged", heard);
    await press(cell(element, "0-1"), "Enter");
    await press(await type(element, "Zoo trip"), "Enter");
    expect(heard).toHaveBeenCalledTimes(1);
    q(element, '[data-id="undo"]').click();
    await flush();
    expect(removeAddedActivity).toHaveBeenCalledWith({
      scheduleId: "d1",
      activityId: "a7"
    });
    expect(heard).toHaveBeenCalledTimes(2);
    expect(q(element, '[data-id="notice"]').textContent).toContain(
      '"Zoo trip" taken off Activities.'
    );
    q(element, '[data-id="redo"]').click();
    await flush();
    // Added again by its name, and the redone cell names the new one.
    expect(addActivity).toHaveBeenLastCalledWith({
      scheduleId: "d1",
      name: "Zoo trip"
    });
    expect(saveSlots.mock.calls[2][0].edits[0].runs[0].after).toEqual(["A:a8"]);
    expect(heard).toHaveBeenCalledTimes(3);
  });

  // LOCK-5.5
  it("Undo of a new name still takes it off when a change is made while the Undo saves", async () => {
    getDraft.mockResolvedValue(draft());
    addActivity.mockResolvedValue({
      id: "a7",
      name: "Zoo trip",
      length: 1,
      notFor: [],
      created: true
    });
    removeAddedActivity.mockResolvedValue(true);
    let undoSaved;
    saveSlots
      .mockResolvedValueOnce(
        answer(
          [
            ...WITH_SOCCER.slice(0, 1),
            { kind: "A", id: "a7", name: "Zoo trip" }
          ],
          ["1,2,", "1,,"]
        )
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            undoSaved = () =>
              resolve(answer(WITH_SOCCER.slice(0, 1), ["1,,", "1,,"]));
          })
      )
      .mockResolvedValueOnce(answer(WITH_SOCCER.slice(0, 1), ["1,,", ",,"]));
    const element = await render();
    await press(cell(element, "0-1"), "Enter");
    await press(await type(element, "Zoo trip"), "Enter");
    q(element, '[data-id="undo"]').click();
    await flush();
    // A new change before the Undo is saved: Redo is gone, and the step with it.
    await press(cell(element, "1-0"), "Delete");
    expect(q(element, '[data-id="redo"]').disabled).toBe(true);
    undoSaved();
    await flush();
    await flush();
    expect(removeAddedActivity).toHaveBeenCalledWith({
      scheduleId: "d1",
      activityId: "a7"
    });
    expect(q(element, '[data-id="notice"]').textContent).toContain(
      '"Zoo trip" taken off Activities.'
    );
  });

  // LOCK-5.5
  it("Undo leaves an activity on activities while something else still uses it", async () => {
    getDraft.mockResolvedValue(draft());
    addActivity.mockResolvedValue({
      id: "a7",
      name: "Zoo trip",
      length: 1,
      notFor: [],
      created: true
    });
    removeAddedActivity.mockResolvedValue(false);
    saveSlots
      .mockResolvedValueOnce(
        answer(
          [
            ...WITH_SOCCER.slice(0, 1),
            { kind: "A", id: "a7", name: "Zoo trip" }
          ],
          ["1,2,", "1,,"]
        )
      )
      .mockResolvedValueOnce(answer(WITH_SOCCER.slice(0, 1), ["1,,", "1,,"]));
    const element = await render();
    await press(cell(element, "0-1"), "Enter");
    await press(await type(element, "Zoo trip"), "Enter");
    q(element, '[data-id="undo"]').click();
    await flush();
    expect(removeAddedActivity).toHaveBeenCalledTimes(1);
    const notice = q(element, '[data-id="notice"]');
    expect(notice ? notice.textContent : "").not.toContain("taken off");
    // Typing it again finds it: it is still one of the activities.
    await press(cell(element, "0-1"), "Enter");
    await type(element, "zoo");
    expect(optionLabels(element)).toContain("Zoo trip");
  });

  // LOCK-5.5
  it("Undo never takes off an activity the add found by its name instead of making it", async () => {
    getDraft.mockResolvedValue(draft());
    // Someone else made Archery since this week was read: the add finds theirs.
    addActivity.mockResolvedValue({
      id: "a7",
      name: "Archery",
      length: 1,
      notFor: [],
      created: false
    });
    const archery = [
      ...WITH_SOCCER.slice(0, 1),
      { kind: "A", id: "a7", name: "Archery" }
    ];
    saveSlots
      .mockResolvedValueOnce(answer(archery, ["1,2,", "1,,"]))
      .mockResolvedValueOnce(answer(WITH_SOCCER.slice(0, 1), ["1,,", "1,,"]));
    const element = await render();
    await press(cell(element, "0-1"), "Enter");
    await press(await type(element, "Archery"), "Enter");
    q(element, '[data-id="undo"]').click();
    await flush();
    expect(saveSlots).toHaveBeenCalledTimes(2);
    expect(removeAddedActivity).not.toHaveBeenCalled();
  });

  // LOCK-5.5
  it("Undo and Redo wait while an Undo's activity is still being taken off", async () => {
    getDraft.mockResolvedValue(draft());
    addActivity.mockResolvedValue({
      id: "a7",
      name: "Zoo trip",
      length: 1,
      notFor: [],
      created: true
    });
    const removing = later();
    removeAddedActivity.mockReturnValue(removing.promise);
    saveSlots
      .mockResolvedValueOnce(
        answer(
          [
            ...WITH_SOCCER.slice(0, 1),
            { kind: "A", id: "a7", name: "Zoo trip" }
          ],
          ["1,2,", "1,,"]
        )
      )
      .mockResolvedValueOnce(answer(WITH_SOCCER.slice(0, 1), ["1,,", "1,,"]));
    const element = await render();
    await press(cell(element, "0-1"), "Enter");
    await press(await type(element, "Zoo trip"), "Enter");
    q(element, '[data-id="undo"]').click();
    await flush();
    expect(q(element, '[data-id="redo"]').disabled).toBe(true);
    q(element, '[data-id="redo"]').click();
    await flush();
    // Nothing redone while it is unknown whether Zoo trip goes.
    expect(saveSlots).toHaveBeenCalledTimes(2);
    removing.answer(true);
    await flush();
    expect(q(element, '[data-id="redo"]').disabled).toBe(false);
  });

  it("a slot someone else changed asks keep theirs or use yours; Use yours saves over theirs", async () => {
    getDraft.mockResolvedValue(draft());
    // Someone put Soccer in Bunk 1's Period 2 before this Swim reached the server.
    saveSlots.mockResolvedValueOnce(answer(WITH_SOCCER, ["1,2,", "1,,"], [0]));
    saveSlots.mockResolvedValueOnce(answer(WITH_SWIM, ["1,2,", "1,,"]));
    const element = await render();
    await press(cell(element, "0-1"), "Enter");
    await press(await type(element, "swim"), "Enter");
    const dialog = q(element, '[data-id="conflict"]');
    expect(dialog).not.toBeNull();
    expect(dialog.textContent).toContain("Bunk 1 · Monday · Period 2");
    expect(q(element, '[data-id="theirs"]').textContent).toBe("Soccer");
    expect(q(element, '[data-id="yours"]').textContent).toBe("Swim");
    // Theirs shows on the grid meanwhile: nothing was overwritten.
    expect(cellText(element, "0-1")).toBe("Soccer");
    // Use yours sends exactly what the question listed.
    await useYoursSendsWhatWasShown(element, saveSlots, schedule(), flush);
    expect(saveSlots.mock.calls[1][0].edits[0].runs[0]).toEqual({
      day: "2026-06-29",
      groupId: "g1",
      firstBlockId: "t2",
      before: ["A:a3"],
      after: ["A:a1"],
      blockIds: ["t2"]
    });
    expect(q(element, '[data-id="conflict"]')).toBeNull();
    expect(cellText(element, "0-1")).toBe("Swim");
  });

  it("Keep theirs saves nothing more", async () => {
    getDraft.mockResolvedValue(draft());
    saveSlots.mockResolvedValueOnce(answer(WITH_SOCCER, ["1,2,", "1,,"], [0]));
    const element = await render();
    await press(cell(element, "0-1"), "Enter");
    await press(await type(element, "swim"), "Enter");
    q(element, '[data-id="keep-theirs"]').click();
    await flush();
    expect(saveSlots).toHaveBeenCalledTimes(1);
    expect(q(element, '[data-id="conflict"]')).toBeNull();
    expect(cellText(element, "0-1")).toBe("Soccer");
  });

  it("edits made while one is saving are sent in order, each after the last", async () => {
    getDraft.mockResolvedValue(draft());
    const first = later();
    saveSlots.mockReturnValueOnce(first.promise);
    saveSlots.mockResolvedValueOnce(
      answer(
        [...WITH_SOCCER, { kind: "A", id: "a1", name: "Swim" }],
        ["1,3,", "1,2,"]
      )
    );
    const element = await render();
    await press(cell(element, "0-1"), "Enter");
    await press(await type(element, "swim"), "Enter");
    await press(cell(element, "1-1"), "Enter");
    await press(await type(element, "soccer"), "Enter");
    expect(saveSlots).toHaveBeenCalledTimes(1);
    expect(cellText(element, "1-1")).toBe("Soccer");
    first.answer(answer(WITH_SWIM, ["1,2,", "1,,"]));
    await flush();
    expect(saveSlots).toHaveBeenCalledTimes(2);
    expect(saveSlots.mock.calls[1][0].edits[0].runs[0].groupId).toBe("g2");
    expect(cellText(element, "0-1")).toBe("Swim");
    expect(cellText(element, "1-1")).toBe("Soccer");
  });

  it("CORE-6.25: a hand edit with no answer says Shoresh can't tell whether it was saved, and reads the week again", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    try {
      getDraft.mockResolvedValue(draft());
      saveSlots.mockRejectedValue({
        body: { message: "Disconnected or Canceled" }
      });
      const element = await render();
      await press(cell(element, "0-1"), "Enter");
      await press(await type(element, "swim"), "Enter");
      expect(q(element, '[data-id="build-error"]').textContent).toMatch(
        /^Shoresh can't tell whether placing Swim for Bunk 1, Monday, Period 2 was saved\. The week is read again: check it before making the change again\. For support: [A-Z0-9]{3}-[A-Z0-9]{3}\.$/
      );
      expect(getDraft).toHaveBeenCalledTimes(2);
    } finally {
      console.error.mockRestore();
    }
  });

  it("a refused save says why and reloads the week", async () => {
    getDraft.mockResolvedValue(draft());
    saveSlots.mockRejectedValue({
      body: { message: "Shoresh couldn't tell why. Try again." }
    });
    const element = await render();
    await press(cell(element, "0-1"), "Enter");
    await press(await type(element, "swim"), "Enter");
    // What wasn't saved, then why (desktop error shape).
    expect(q(element, '[data-id="build-error"]').textContent).toMatch(
      /^Your change wasn't saved: Placed Swim · .*\. Shoresh couldn't tell why\. Try again\.$/
    );
    expect(getDraft).toHaveBeenCalledTimes(2);
    expect(cellText(element, "0-1")).toBe("Open");
  });

  it("while keep-theirs-or-yours is open, later edits wait for the answer", async () => {
    getDraft.mockResolvedValue(draft());
    saveSlots.mockResolvedValueOnce(answer(WITH_SOCCER, ["1,2,", "1,,"], [0]));
    saveSlots.mockResolvedValueOnce(answer(WITH_SOCCER, ["1,2,", "1,2,"]));
    const element = await render();
    await press(cell(element, "0-1"), "Enter");
    await press(await type(element, "swim"), "Enter");
    expect(q(element, '[data-id="conflict"]')).not.toBeNull();
    await press(cell(element, "1-1"), "Enter");
    await press(await type(element, "soccer"), "Enter");
    // Bunk 2's edit shows, but is not sent while the question is open.
    expect(saveSlots).toHaveBeenCalledTimes(1);
    expect(cellText(element, "1-1")).toBe("Soccer");
    q(element, '[data-id="keep-theirs"]').click();
    await flush();
    expect(saveSlots).toHaveBeenCalledTimes(2);
    expect(saveSlots.mock.calls[1][0].edits[0].runs[0].groupId).toBe("g2");
  });

  it("Use yours over a longer activity of theirs replaces all of it", async () => {
    const boating = [
      { kind: "F", id: "f1", name: "Flagpole", gone: false },
      { kind: "A", id: "a2", name: "Boating", gone: false }
    ];
    getDraft.mockResolvedValue(draft());
    saveSlots.mockResolvedValueOnce(answer(boating, ["1,2,^", "1,,"], [0]));
    saveSlots.mockResolvedValueOnce(answer(WITH_SWIM, ["1,2,", "1,,"]));
    const element = await render();
    await press(cell(element, "0-1"), "Enter");
    await press(await type(element, "swim"), "Enter");
    expect(q(element, '[data-id="theirs"]').textContent).toBe("Boating");
    // Use yours sends exactly what the question listed.
    await useYoursSendsWhatWasShown(element, saveSlots, schedule(), flush);
    expect(saveSlots.mock.calls[1][0].edits[0].runs[0]).toEqual({
      day: "2026-06-29",
      groupId: "g1",
      firstBlockId: "t2",
      before: ["A:a2", "^A:a2"],
      after: ["A:a1", ""],
      blockIds: ["t2", "t3"]
    });
  });

  // WEEK-6.16
  it("kept behind another screen, it reads its week on window focus only once shown again", async () => {
    getDraft.mockResolvedValue(draft());
    const element = await render();
    const reads = getDraft.mock.calls.length;
    element.offScreen = true;
    window.dispatchEvent(new CustomEvent("focus"));
    window.dispatchEvent(new CustomEvent("focus"));
    await flush();
    expect(getDraft).toHaveBeenCalledTimes(reads);
    element.offScreen = false;
    await flush();
    expect(getDraft).toHaveBeenCalledTimes(reads + 1);
    // Shown and hidden again with no focus between: nothing to catch up on.
    element.offScreen = true;
    await flush();
    element.offScreen = false;
    await flush();
    expect(getDraft).toHaveBeenCalledTimes(reads + 1);
    window.dispatchEvent(new CustomEvent("focus"));
    await flush();
    expect(getDraft).toHaveBeenCalledTimes(reads + 2);
  });

  it("a reload that started before an edit doesn't replace it when it answers", async () => {
    getDraft.mockResolvedValueOnce(draft());
    const element = await render();
    const stale = later();
    getDraft.mockReturnValueOnce(stale.promise);
    window.dispatchEvent(new CustomEvent("focus"));
    await flush();
    saveSlots.mockResolvedValue(answer(WITH_SWIM, ["1,2,", "1,,"]));
    await press(cell(element, "0-1"), "Enter");
    await press(await type(element, "swim"), "Enter");
    expect(cellText(element, "0-1")).toBe("Swim");
    stale.answer(draft());
    await flush();
    expect(cellText(element, "0-1")).toBe("Swim");
  });

  it("Use yours over theirs that starts earlier keeps your cell and replaces all of theirs", async () => {
    // Someone put two-block Boating in Bunk 1's Period 2 and Lunch; I typed Swim into Lunch.
    const boating = [
      { kind: "F", id: "f1", name: "Flagpole", gone: false },
      { kind: "A", id: "a2", name: "Boating", gone: false }
    ];
    getDraft.mockResolvedValue(draft());
    saveSlots.mockResolvedValueOnce(answer(boating, ["1,2,^", "1,,"], [0]));
    saveSlots.mockResolvedValueOnce(answer(WITH_SWIM, ["1,,2", "1,,"]));
    const element = await render();
    await press(cell(element, "0-2"), "Enter");
    await press(await type(element, "swim"), "Enter");
    expect(q(element, '[data-id="conflict"]').textContent).toContain(
      "Bunk 1 · Monday · Lunch"
    );
    expect(q(element, '[data-id="theirs"]').textContent).toBe("Boating");
    // Use yours sends exactly what the question listed.
    await useYoursSendsWhatWasShown(element, saveSlots, schedule(), flush);
    expect(saveSlots.mock.calls[1][0].edits[0].runs[0]).toEqual({
      day: "2026-06-29",
      groupId: "g1",
      firstBlockId: "t2",
      before: ["A:a2", "^A:a2"],
      after: ["", "A:a1"],
      blockIds: ["t2", "t3"]
    });
  });

  it("Use yours where theirs is in your second block keeps your full length", async () => {
    // I typed two-block Boating into Period 2; someone had put Soccer in Lunch meanwhile.
    getDraft.mockResolvedValue(draft());
    saveSlots.mockResolvedValueOnce(answer(WITH_SOCCER, ["1,,2", "1,,"], [0]));
    saveSlots.mockResolvedValueOnce(
      answer(
        [WITH_SOCCER[0], { kind: "A", id: "a2", name: "Boating" }],
        ["1,2,^", "1,,"]
      )
    );
    const element = await render();
    await press(cell(element, "0-1"), "Enter");
    await press(await type(element, "boat"), "Enter");
    // The slot that changed is Lunch, and theirs there is Soccer (not "Open").
    expect(q(element, '[data-id="conflict"]').textContent).toContain(
      "Bunk 1 · Monday · Lunch"
    );
    expect(q(element, '[data-id="theirs"]').textContent).toBe("Soccer");
    expect(q(element, '[data-id="yours"]').textContent).toBe("Boating");
    // Use yours sends exactly what the question listed.
    await useYoursSendsWhatWasShown(element, saveSlots, schedule(), flush);
    expect(saveSlots.mock.calls[1][0].edits[0].runs[0]).toEqual({
      day: "2026-06-29",
      groupId: "g1",
      firstBlockId: "t2",
      before: ["", "A:a3"],
      after: ["A:a2", "^A:a2"],
      blockIds: ["t2", "t3"]
    });
  });

  it("Use yours goes before the edits that waited, worked out on the server's week", async () => {
    getDraft.mockResolvedValue(draft());
    saveSlots.mockResolvedValueOnce(answer(WITH_SOCCER, ["1,2,", "1,,"], [0]));
    saveSlots.mockResolvedValue(answer(WITH_SWIM, ["1,2,", "1,,"]));
    const element = await render();
    await press(cell(element, "0-1"), "Enter");
    await press(await type(element, "swim"), "Enter");
    // While the question is open: Soccer for Bunk 2, waiting.
    await press(cell(element, "1-1"), "Enter");
    await press(await type(element, "soccer"), "Enter");
    // Use yours sends exactly what the question listed.
    await useYoursSendsWhatWasShown(element, saveSlots, schedule(), flush);
    expect(saveSlots.mock.calls[1][0].edits[0].runs[0]).toEqual({
      day: "2026-06-29",
      groupId: "g1",
      firstBlockId: "t2",
      before: ["A:a3"],
      after: ["A:a1"],
      blockIds: ["t2"]
    });
    expect(saveSlots.mock.calls[2][0].edits[0].runs[0].groupId).toBe("g2");
  });

  it("something where a bunk isn't at camp can be changed like any cell", async () => {
    getDraft.mockResolvedValue(draft(WITH_SOCCER, ["1,,", "1,,2"]));
    const element = await render();
    await press(cell(element, "1-2"), "Enter");
    await type(element, "sw");
    expect(optionLabels(element)).toEqual(["Swim", 'Add "sw" to activities']);
  });

  it("when someone made the activity longer, the question names the cell that changed", async () => {
    getDraft.mockResolvedValue(draft(WITH_SWIM, ["1,2,", "1,,"]));
    // I clear the one-block Swim I see; someone had made it run on into Lunch.
    saveSlots.mockResolvedValueOnce(answer(WITH_SWIM, ["1,2,^", "1,,"], [0]));
    const element = await render();
    await press(cell(element, "0-1"), "Delete");
    expect(q(element, '[data-id="conflict"]').textContent).toContain(
      "Bunk 1 · Monday · Lunch"
    );
    expect(q(element, '[data-id="theirs"]').textContent).toBe("Swim");
    expect(q(element, '[data-id="announce"]').textContent).toBe(
      "Bunk 1 · Monday · Lunch changed since you opened it."
    );
  });

  it("a cell the day no longer has is named, not asked about, and the rest still save", async () => {
    getDraft.mockResolvedValue(draft());
    // Lunch was taken out of the program's day while I typed two-block Boating into Period 2.
    const shorter = schedule(WITH_SOCCER, ["1,2", "1,"]);
    shorter.days[0] = {
      ...shorter.days[0],
      blocks: shorter.days[0].blocks.slice(0, 2)
    };
    saveSlots.mockResolvedValueOnce({ conflicts: [0], schedule: shorter });
    const rest = later();
    saveSlots.mockReturnValueOnce(rest.promise);
    const element = await render();
    await press(cell(element, "0-1"), "Enter");
    await press(await type(element, "boat"), "Enter");
    expect(q(element, '[data-id="conflict"]')).toBeNull();
    expect(q(element, '[data-id="notice"]').textContent).toBe(
      "Bunk 1 · Monday · Lunch isn't in the week any more."
    );
    expect(q(element, '[data-id="announce"]').textContent).toBe(
      "Bunk 1 · Monday · Lunch isn't in the week any more."
    );
    // The next change still saves.
    await press(cell(element, "1-1"), "Enter");
    await press(await type(element, "soccer"), "Enter");
    expect(saveSlots).toHaveBeenCalledTimes(2);
    expect(saveSlots.mock.calls[1][0].edits[0].runs[0].groupId).toBe("g2");
    // Once the rest have saved, the line goes.
    rest.answer(answer(WITH_SOCCER, ["1,2", "1,2"]));
    await flush();
    expect(q(element, '[data-id="notice"]')).toBeNull();
  });

  it("when theirs already matches yours there is nothing to ask", async () => {
    getDraft.mockResolvedValue(draft());
    saveSlots.mockResolvedValueOnce(answer(WITH_SWIM, ["1,2,", "1,,"], [0]));
    const element = await render();
    await press(cell(element, "0-1"), "Enter");
    await press(await type(element, "swim"), "Enter");
    expect(q(element, '[data-id="conflict"]')).toBeNull();
    expect(saveSlots).toHaveBeenCalledTimes(1);
    expect(q(element, '[data-id="notice"]').textContent).toBe("Already done.");
    // LOCK-5.2: nothing of this edit was saved, so no Undo takes the other person's change out.
    expect(q(element, '[data-id="undo"]').disabled).toBe(true);
  });

  it("an activity that starts where the bunk is at camp offers the full list", async () => {
    // Boating starts in Period 2 (at camp) and carries on into Lunch (away): the start decides.
    getDraft.mockResolvedValue(
      draft(
        [WITH_SOCCER[0], { kind: "A", id: "a2", name: "Boating", gone: false }],
        ["1,,", "1,2,^"]
      )
    );
    const element = await render();
    await press(cell(element, "1-1"), "Enter");
    expect(optionLabels(element)).toEqual([
      "Open",
      "Boating",
      "Soccer",
      "Swim"
    ]);
  });

  it("an activity that starts where a bunk isn't at camp offers the full list too", async () => {
    const start = draft(
      [WITH_SOCCER[0], { kind: "A", id: "a2", name: "Boating", gone: false }],
      ["1,,", "1,2,^"]
    );
    getDraft.mockResolvedValue({
      ...start,
      away: [{ groupId: "g2", blockIds: ["t2"] }]
    });
    const element = await render();
    await press(cell(element, "1-1"), "Enter");
    expect(optionLabels(element)).toEqual([
      "Open",
      "Boating",
      "Soccer",
      "Swim"
    ]);
  });

  it("adding an activity again takes away what stopped it last time", async () => {
    getDraft.mockResolvedValue(draft());
    addActivity.mockRejectedValueOnce({ body: { message: "No access." } });
    addActivity.mockReturnValue(new Promise(() => {}));
    const element = await render();
    const add = async () => {
      await press(cell(element, "0-1"), "Enter");
      await press(await type(element, "Archery"), "Enter");
    };
    await add();
    expect(q(element, '[data-id="build-error"]').textContent).toContain(
      '"Archery" not added.'
    );
    await add();
    expect(q(element, '[data-id="build-error"]')).toBeNull();
  });

  it("an error goes away once a save works", async () => {
    getDraft.mockResolvedValue(draft());
    addActivity.mockRejectedValueOnce({
      body: { message: "Keep the name to 80 characters or fewer." }
    });
    saveSlots.mockResolvedValue(answer(WITH_SWIM, ["1,2,", "1,,"]));
    const element = await render();
    await press(cell(element, "0-1"), "Enter");
    await press(await type(element, "x".repeat(81)), "Enter");
    expect(q(element, '[data-id="build-error"]')).not.toBeNull();
    await press(cell(element, "0-1"), "Enter");
    await press(await type(element, "swim"), "Enter");
    expect(q(element, '[data-id="build-error"]')).toBeNull();
  });

  it("no slot is read-only: a fixed activity and a time a bunk isn't at camp change by hand", async () => {
    getDraft.mockResolvedValue(draft());
    const element = await render();
    expect(cell(element, "0-0").getAttribute("aria-readonly")).toBeNull();
    expect(cell(element, "1-2").getAttribute("aria-readonly")).toBeNull();
    expect(cell(element, "0-1").getAttribute("aria-readonly")).toBeNull();
  });

  it("Tab stays on the question's two buttons", async () => {
    getDraft.mockResolvedValue(draft());
    saveSlots.mockResolvedValueOnce(answer(WITH_SOCCER, ["1,2,", "1,,"], [0]));
    const element = await render();
    await press(cell(element, "0-1"), "Enter");
    await press(await type(element, "swim"), "Enter");
    const keep = q(element, '[data-id="keep-theirs"]');
    expect(editorRoot(element).activeElement).toBe(keep);
    await press(keep, "Tab");
    expect(editorRoot(element).activeElement).toBe(
      q(element, '[data-id="use-yours"]')
    );
    await press(q(element, '[data-id="use-yours"]'), "Tab");
    expect(editorRoot(element).activeElement).toBe(keep);
  });

  // Coming back to the window reads the week again, unless the editor has something under way
  // (the host asks the editor: weekEditor.settled). Each test also shows the read happens once
  // the thing is over, so "no read" is not just a window that never reads.
  describe("coming back to the window", () => {
    const comeBack = async () => {
      getDraft.mockClear();
      window.dispatchEvent(new CustomEvent("focus"));
      await flush();
    };

    it("reads the week again when nothing is under way", async () => {
      getDraft.mockResolvedValue(draft());
      await render();
      await comeBack();
      expect(getDraft).toHaveBeenCalledTimes(1);
    });

    it("waits while the typing box is open, and reads once it is closed", async () => {
      getDraft.mockResolvedValue(draft());
      const element = await render();
      await press(cell(element, "0-1"), "Enter");
      expect(q(element, '[data-id="slot-editor"]')).not.toBeNull();
      await comeBack();
      expect(getDraft).not.toHaveBeenCalled();
      await press(await type(element, "swim"), "Escape");
      expect(q(element, '[data-id="slot-editor"]')).toBeNull();
      await comeBack();
      expect(getDraft).toHaveBeenCalledTimes(1);
    });

    it("waits while an edit is saving, and reads once it has saved", async () => {
      getDraft.mockResolvedValue(draft());
      const element = await render();
      const saving = later();
      saveSlots.mockReturnValue(saving.promise);
      await press(cell(element, "0-1"), "Enter");
      await press(await type(element, "swim"), "Enter");
      await comeBack();
      expect(getDraft).not.toHaveBeenCalled();
      saving.answer(answer(WITH_SWIM, ["1,2,", "1,,"]));
      await flush();
      await comeBack();
      expect(getDraft).toHaveBeenCalledTimes(1);
    });

    it("waits while the keep-theirs-or-use-yours question is open, and reads once it is answered", async () => {
      getDraft.mockResolvedValue(draft());
      saveSlots.mockResolvedValueOnce(
        answer(WITH_SOCCER, ["1,2,", "1,,"], [0])
      );
      const element = await render();
      await press(cell(element, "0-1"), "Enter");
      await press(await type(element, "swim"), "Enter");
      expect(q(element, '[data-id="conflict"]')).not.toBeNull();
      await comeBack();
      expect(getDraft).not.toHaveBeenCalled();
      q(element, '[data-id="keep-theirs"]').click();
      await flush();
      await comeBack();
      expect(getDraft).toHaveBeenCalledTimes(1);
    });
  });

  it("choosing another week lets go of the old week's Undo, typing box and notice", async () => {
    const twoWeeks = {
      ...SETUP,
      weeks: [
        { Id: "w1", Name: "Week 1" },
        { Id: "w2", Name: "Week 2" }
      ]
    };
    getDraft.mockResolvedValue(draft());
    saveSlots.mockResolvedValue(answer(WITH_SWIM, ["1,2,", "1,,"]));
    const element = await render(twoWeeks);
    await press(cell(element, "0-1"), "Enter");
    await press(await type(element, "swim"), "Enter");
    expect(q(element, '[data-id="undo"]').disabled).toBe(false);
    // A box left open on the old week, too.
    await press(cell(element, "0-2"), "Enter");
    expect(q(element, '[data-id="slot-editor"]')).not.toBeNull();
    q(element, '[data-id="week"]').dispatchEvent(
      new CustomEvent("change", { detail: { value: "w2" } })
    );
    await flush();
    expect(q(element, '[data-id="slot-editor"]')).toBeNull();
    expect(q(element, '[data-id="undo"]').disabled).toBe(true);
    expect(q(element, '[data-id="redo"]').disabled).toBe(true);
    // Coming back to the first week starts clean as well.
    q(element, '[data-id="week"]').dispatchEvent(
      new CustomEvent("change", { detail: { value: "w1" } })
    );
    await flush();
    expect(q(element, '[data-id="undo"]').disabled).toBe(true);
  });

  it("opens on the week the Schedules doorway names, as the week picker would (wiki decision 61)", async () => {
    const twoWeeks = {
      ...SETUP,
      weeks: [
        { Id: "w1", Name: "Week 1" },
        { Id: "w2", Name: "Week 2" }
      ]
    };
    getDraft.mockResolvedValue(draft());
    const element = await render(twoWeeks);
    getDraft.mockClear();
    expect(element.openWeek("w2")).toBe(true);
    await flush();
    expect(q(element, '[data-id="week"]').value).toBe("w2");
    expect(getDraft).toHaveBeenCalledTimes(1);
    expect(getDraft.mock.calls[0][0].weekId).toBe("w2");
    // The week already shown: nothing read again. A week not in the season: nothing changes.
    expect(element.openWeek("w2")).toBe(true);
    expect(element.openWeek("w9")).toBe(false);
    await flush();
    expect(getDraft).toHaveBeenCalledTimes(1);
    expect(q(element, '[data-id="week"]').value).toBe("w2");
  });

  // WEEK-6.3: a reload back on the program and week this screen was on.
  it("a reload opens it back on its program and week", async () => {
    const twoPrograms = {
      ...READY,
      programs: [
        ...READY.programs,
        { ...READY.programs[0], program: { Id: "p2", Name: "Teens" } }
      ],
      weeks: [
        { Id: "w1", Name: "Week 1" },
        { Id: "w2", Name: "Week 2" }
      ]
    };
    getDraft.mockResolvedValue(draft());
    const element = await render(twoPrograms);
    getDraft.mockClear();
    expect(element.openPlace({ programId: "p2", weekId: "w2" })).toBe(true);
    await flush();
    expect(getDraft).toHaveBeenCalledTimes(1);
    expect(getDraft).toHaveBeenCalledWith({ programId: "p2", weekId: "w2" });
    // A program that is gone: the week still opens, on the program shown.
    getDraft.mockClear();
    expect(element.openPlace({ programId: "gone", weekId: "w1" })).toBe(true);
    await flush();
    expect(getDraft).toHaveBeenCalledWith({ programId: "p2", weekId: "w1" });
  });

  it("while a start is on its way, the doorway leaves the week shown and the page hears the picker waits", async () => {
    getDraft.mockResolvedValue(null);
    const started = later();
    startBlankWeek.mockReturnValue(started.promise);
    const element = createElement("c-manual-build", {
      is: ManualBuild
    });
    const told = [];
    element.addEventListener("weekstate", (e) => told.push(e.detail));
    element.terms = buildTerms(LABELS);
    element.setup = nsRecord({
      ...READY,
      weeks: [
        { Id: "w1", Name: "Week 1" },
        { Id: "w2", Name: "Week 2" }
      ]
    });
    document.body.appendChild(element);
    await flush();
    expect(told[told.length - 1]).toMatchObject({
      weekId: "w1",
      locked: false
    });
    q(element, '[data-id="start-week"]').click();
    await flush();
    expect(told[told.length - 1]).toMatchObject({ weekId: "w1", locked: true });
    getDraft.mockClear();
    expect(element.openWeek("w2")).toBe(false);
    // The week shown is still the one to open: nothing waits for it.
    expect(element.openWeek("w1")).toBe(true);
    await flush();
    expect(getDraft).not.toHaveBeenCalled();
    expect(q(element, '[data-id="week"]').value).toBe("w1");
    started.answer(draft());
    await flush();
    expect(told[told.length - 1]).toMatchObject({
      weekId: "w1",
      locked: false
    });
    // Told once per change, not at every redraw.
    expect(told).toHaveLength(3);
  });

  it("Group View edits one bunk's week the same way", async () => {
    getDraft.mockResolvedValue(draft());
    saveSlots.mockResolvedValue(answer(WITH_SOCCER, ["1,2,", "1,,"]));
    const element = await render();
    q(element, '[data-view="group"]').click();
    await flush();
    // Columns are days: Tuesday's Period 2 for Bunk 1.
    await press(cell(element, "1-1"), "Enter");
    expect(
      q(element, '[data-id="slot-editor"]').getAttribute("aria-label")
    ).toBe("Bunk 1 · Tuesday · Period 2");
    await press(await type(element, "socc"), "Enter");
    expect(saveSlots.mock.calls[0][0].edits[0].runs[0].day).toBe("2026-06-30");
  });
});
