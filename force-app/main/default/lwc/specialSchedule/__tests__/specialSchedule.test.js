// The schedule inside a special day or event (ADR 0014 choices 14 to 17), opened from its details:
// the plan in the week editor as one named day, filled by typing in a cell, its time blocks and an
// event's stations changed under the grid, Clear, Import and Download. Made-up camp.
import { createElement } from "lwc";
import SpecialSchedule from "c/specialSchedule";
import openPlan from "@salesforce/apex/SpecialScheduleController.openPlan";
import saveCells from "@salesforce/apex/SpecialScheduleController.saveCells";
import changeFrame from "@salesforce/apex/SpecialScheduleController.changeFrame";
import importPlan from "@salesforce/apex/SpecialScheduleController.importPlan";
import { downloadWorkbook } from "c/download";
import { buildTerms } from "c/terms";
import { nsRecord } from "test-support/namespace";
import { flush } from "test-support/flush";
import { drawnDots } from "test-support/week-editor";

jest.mock("c/download", () => ({
  downloadWorkbook: jest.fn(() => Promise.resolve()),
  fileNameOf: (title) => `${title}.xlsx`
}));

const LABELS = [
  { term: "Group", singular: "Bunk", plural: "Bunks", isCustom: true },
  { term: "TimeBlock", singular: "Period", plural: "Periods", isCustom: true }
];

const block = (id, name, startTime, endTime) => ({
  id,
  name,
  startTime,
  endTime,
  gone: false
});
const ref = (id, name, kind) => ({ id, name, kind, gone: false });

/** A special day's plan: Cedar and Birch across, Opening and Lunch down, Lunch fixed. */
function dayPlan(rows = [",1", ",1"], extra = {}) {
  return {
    itemId: "sd1",
    kind: "SpecialDay",
    name: "Color War",
    notes: "Teams announced at breakfast.",
    revision: 1,
    problem: null,
    hasEntries: true,
    schedule: {
      schedule: { id: "sd1", name: "Color War" },
      days: [
        {
          dateValue: "2000-01-03",
          problem: null,
          blocks: [
            block("b1", "Opening", "09:00", "09:45"),
            block("b2", "Lunch", "11:30", "12:20")
          ],
          groups: [ref("g1", "Cedar"), ref("g2", "Birch")],
          items: [ref("f1", "Lunch", "F"), ref("a1", "Relay races", "A")],
          rows,
          locks: []
        }
      ]
    },
    activities: [
      {
        id: "a1",
        name: "Relay races",
        length: 1,
        minPerWeek: 0,
        maxPerWeek: 0,
        notFor: []
      }
    ],
    ...extra
  };
}

/** An event with nothing yet. */
function emptyEvent() {
  return {
    itemId: "ev1",
    kind: "SpecialEvent",
    name: "Sports Day",
    notes: null,
    revision: null,
    problem: null,
    hasEntries: false,
    schedule: {
      schedule: { id: "ev1", name: "Sports Day" },
      days: [
        {
          dateValue: "2000-01-03",
          problem: null,
          blocks: [],
          groups: [],
          items: [],
          rows: [],
          locks: []
        }
      ]
    },
    activities: []
  };
}

async function render(plan) {
  openPlan.mockResolvedValue(plan);
  const element = createElement("c-special-schedule", {
    is: SpecialSchedule
  });
  element.terms = buildTerms(LABELS);
  element.setup = nsRecord({ activities: [], locations: [] });
  const heard = { close: [], changed: 0 };
  element.addEventListener("close", (e) => heard.close.push(e.detail));
  element.addEventListener("changed", () => (heard.changed += 1));
  document.body.appendChild(element);
  element.itemId = plan.itemId;
  await flush();
  return { element, heard };
}

/** A server call that answers (or fails) only when the test says so. */
function later() {
  let answer;
  let fail;
  const promise = new Promise((resolve, reject) => {
    answer = resolve;
    fail = reject;
  });
  return { promise, answer, fail };
}

const q = (element, selector) => element.shadowRoot.querySelector(selector);
const editor = (element) => q(element, '[data-id="week-editor"]');

/** The short note in the bar and the lines under the grid, as read. */
const importSaid = (element) => ({
  note: q(element, '[data-id="import-note"]').textContent.trim(),
  lines: [
    ...element.shadowRoot.querySelectorAll('[data-id="import-lines"] li')
  ].map((li) => li.textContent.trim())
});

const inEditor = (element, selector) =>
  editor(element).shadowRoot.querySelector(selector);
// Import and Clear are rows of the bar's Edit menu.
const importRow = (element) =>
  inEditor(element, '[data-id="edit-menu"] [data-id="import"]');
const grid = (element) => inEditor(element, '[data-id="edit-grid"]');
const cell = (element, key) =>
  grid(element).shadowRoot.querySelector(`[data-cell="${key}"]`);

async function press(target, key) {
  target.dispatchEvent(
    new KeyboardEvent("keydown", { key, bubbles: true, composed: true })
  );
  await flush();
}

describe("c-special-schedule", () => {
  afterEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
    jest.clearAllMocks();
  });

  // CORE-6.39
  it("CORE-6.39: while another schedule is read, the one before comes off with its actions, and stays off if the read fails", async () => {
    const { element } = await render(dayPlan());
    expect(q(element, '[data-id="download"]').disabled).toBe(false);
    let fail;
    openPlan.mockReturnValueOnce(
      new Promise((resolve, reject) => {
        fail = reject;
      })
    );
    element.itemId = "ev1";
    await flush();
    expect(q(element, '[data-id="plan-name"]').textContent.trim()).toBe("");
    expect(q(element, '[data-id="download"]').disabled).toBe(true);
    expect(q(element, '[data-id="add-block"]').disabled).toBe(true);
    fail({ body: { message: "Offline." } });
    await flush();
    expect(q(element, '[data-id="plan-name"]').textContent.trim()).toBe("");
    expect(q(element, '[data-id="download"]').disabled).toBe(true);
    expect(q(element, '[data-id="add-block"]').disabled).toBe(true);
    expect(q(element, "[data-id=error]").textContent).toContain("Offline.");
  });

  it("CORE-6.39: an older schedule's read answering late never replaces the newer one", async () => {
    const { element } = await render(dayPlan());
    const older = later();
    openPlan.mockReturnValueOnce(older.promise);
    element.itemId = "ev1";
    await flush();
    openPlan.mockResolvedValueOnce({
      ...dayPlan(),
      itemId: "sd2",
      name: "Gala"
    });
    element.itemId = "sd2";
    await flush();
    older.answer(emptyEvent());
    await flush();
    expect(q(element, '[data-id="plan-name"]').textContent.trim()).toBe("Gala");
  });

  it("CORE-6.39: an older schedule's read failing late shows no refusal over the newer one", async () => {
    const { element } = await render(dayPlan());
    const older = later();
    openPlan.mockReturnValueOnce(older.promise);
    element.itemId = "ev1";
    await flush();
    openPlan.mockResolvedValueOnce({
      ...dayPlan(),
      itemId: "sd2",
      name: "Gala"
    });
    element.itemId = "sd2";
    await flush();
    older.fail({ body: { message: "Offline." } });
    await flush();
    expect(q(element, '[data-id="plan-name"]').textContent.trim()).toBe("Gala");
    expect(q(element, "[data-id=error]")).toBeNull();
  });

  it("CORE-6.39: a save's answer for the schedule before is not put on the one now open", async () => {
    const { element } = await render(dayPlan());
    let answer;
    saveCells.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      })
    );
    await press(cell(element, "0-0"), "Enter");
    const input = inEditor(element, '[data-id="slot-input"]');
    input.value = "relay";
    input.dispatchEvent(new CustomEvent("input"));
    await flush();
    await press(input, "Enter");
    await flush();
    expect(saveCells).toHaveBeenCalledTimes(1);
    openPlan.mockResolvedValueOnce({
      ...dayPlan(),
      itemId: "sd2",
      name: "Gala"
    });
    element.itemId = "sd2";
    await flush();
    const stale = dayPlan().schedule;
    stale.days[0].problem = "Not readable.";
    answer({ conflicts: [], revision: "9", schedule: stale });
    await flush();
    expect(q(element, '[data-id="plan-name"]').textContent.trim()).toBe("Gala");
    expect(q(element, '[data-id="download"]').disabled).toBe(false);
  });

  it("CORE-6.39: a form, a list and a question open on the schedule left are gone with it, and Save and Yes send nothing for the next", async () => {
    const { element } = await render(dayPlan());
    q(element, '[data-id="add-block"]').click();
    q(element, '[data-id="edit-blocks"]').click();
    editor(element).dispatchEvent(
      new CustomEvent("editselect", { detail: { value: "clear" } })
    );
    await flush();
    expect(q(element, '[data-id="frame-form"]')).not.toBeNull();
    expect(q(element, '[data-id="blocks"]')).not.toBeNull();
    expect(q(element, '[data-id="ask"]')).not.toBeNull();
    const next = later();
    openPlan.mockReturnValueOnce(next.promise);
    element.itemId = "sd2";
    await flush();
    expect(q(element, '[data-id="frame-form"]')).toBeNull();
    expect(q(element, '[data-id="blocks"]')).toBeNull();
    expect(q(element, '[data-id="ask"]')).toBeNull();
    next.answer({ ...dayPlan(), itemId: "sd2", name: "Gala" });
    await flush();
    expect(q(element, '[data-id="frame-form"]')).toBeNull();
    expect(q(element, '[data-id="ask"]')).toBeNull();
    expect(changeFrame).not.toHaveBeenCalled();
  });

  it("CORE-6.39: a failed read of the next schedule puts the cursor on the heading", async () => {
    const { element } = await render(dayPlan());
    openPlan.mockRejectedValueOnce({ body: { message: "Offline." } });
    element.itemId = "sd2";
    await flush();
    expect(q(element, '[data-id="error"]')).not.toBeNull();
    expect(element.shadowRoot.activeElement).toBe(q(element, "[data-heading]"));
  });

  /** The Saved mark's words, as shown. */
  const savedWords = (element) =>
    q(element, '[data-id="saved"]').shadowRoot.textContent.trim();

  it("CORE-6.39: a period saved for the schedule left behind marks nothing Saved on the next, moves no cursor, and still tells the list", async () => {
    const { element, heard } = await render(dayPlan());
    q(element, '[data-id="add-block"]').click();
    await flush();
    const input = q(element, '[data-id="form-name"]');
    input.value = "Relays";
    input.dispatchEvent(new CustomEvent("change"));
    const saving = later();
    changeFrame.mockReturnValueOnce(saving.promise);
    q(element, '[data-id="form-save"]').click();
    await flush();
    openPlan.mockResolvedValueOnce({
      ...dayPlan(),
      itemId: "sd2",
      name: "Gala"
    });
    element.itemId = "sd2";
    await flush();
    const before = heard.changed;
    saving.answer(dayPlan());
    await flush();
    expect(savedWords(element)).toBe("");
    expect(element.shadowRoot.activeElement).toBe(q(element, "[data-heading]"));
    expect(q(element, '[data-id="plan-name"]').textContent.trim()).toBe("Gala");
    expect(heard.changed).toBe(before + 1);
  });

  it("CORE-6.39: a period that failed to save for the schedule left behind is still told, naming it", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    try {
      const { element } = await render(dayPlan());
      q(element, '[data-id="add-block"]').click();
      await flush();
      const saving = later();
      changeFrame.mockReturnValueOnce(saving.promise);
      q(element, '[data-id="form-save"]').click();
      await flush();
      openPlan.mockResolvedValueOnce({
        ...dayPlan(),
        itemId: "sd2",
        name: "Gala"
      });
      element.itemId = "sd2";
      await flush();
      saving.fail({ body: { message: "Disconnected or Canceled" } });
      await flush();
      expect(q(element, '[data-id="error"]').textContent).toContain(
        "the change to Color War was saved"
      );
      expect(savedWords(element)).toBe("");
    } finally {
      console.error.mockRestore();
    }
  });

  it("CORE-6.39: a cell saved or failed for the schedule left behind is not Saved on the next, and does not read it again; its failure is told naming it", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    try {
      const typeCell = async (element) => {
        await press(cell(element, "0-0"), "Enter");
        const input = inEditor(element, '[data-id="slot-input"]');
        input.value = "relay";
        input.dispatchEvent(new CustomEvent("input"));
        await flush();
        await press(input, "Enter");
        await flush();
      };
      const run = async (settle) => {
        const { element } = await render(dayPlan());
        const saving = later();
        saveCells.mockReturnValueOnce(saving.promise);
        await typeCell(element);
        openPlan.mockClear();
        openPlan.mockResolvedValueOnce({
          ...dayPlan(),
          itemId: "sd2",
          name: "Gala"
        });
        element.itemId = "sd2";
        await flush();
        openPlan.mockClear();
        settle(saving);
        await flush();
        await flush();
        return element;
      };
      const ok = await run((saving) =>
        saving.answer({
          conflicts: [],
          revision: "2",
          schedule: dayPlan(["2,1", ",1"]).schedule
        })
      );
      expect(savedWords(ok)).toBe("");
      expect(q(ok, '[data-id="error"]')).toBeNull();
      expect(openPlan).not.toHaveBeenCalled();
      const failed = await run((saving) =>
        saving.fail({ body: { message: "Disconnected or Canceled" } })
      );
      expect(q(failed, '[data-id="error"]').textContent).toContain("Color War");
      expect(openPlan).not.toHaveBeenCalled();
    } finally {
      console.error.mockRestore();
    }
  });

  // The queue of edits belongs to the schedule they were made on (CORE-6.39).
  const sentTo = () =>
    saveCells.mock.calls.map(([c]) => [
      c.itemId,
      c.edits.map((e) => e.runs.map((r) => r.groupId))
    ]);
  const typeIn = async (element, key, text) => {
    await press(cell(element, key), "Enter");
    const input = inEditor(element, '[data-id="slot-input"]');
    input.value = text;
    input.dispatchEvent(new CustomEvent("input"));
    await flush();
    await press(input, "Enter");
    await flush();
  };
  const galaPlan = () => ({
    ...dayPlan([",", ","]),
    itemId: "sd2",
    name: "Gala"
  });
  const cellWords = (element) =>
    [...grid(element).shadowRoot.querySelectorAll("[data-cell]")]
      .map((c) => c.textContent.trim())
      .join("|");
  const savedPlan = () => ({
    conflicts: [],
    revision: "2",
    schedule: dayPlan(["2,1", ",1"]).schedule
  });

  it.each(["before", "after"])(
    "CORE-6.39: two edits made on one schedule are both sent to it when another is opened first (answer %s the next is read)",
    async (when) => {
      const { element } = await render(dayPlan());
      const first = later();
      saveCells.mockReturnValueOnce(first.promise);
      saveCells.mockResolvedValue(savedPlan());
      await typeIn(element, "0-0", "relay");
      await typeIn(element, "1-0", "relay");
      const next = later();
      openPlan.mockReturnValueOnce(next.promise);
      element.itemId = "sd2";
      await flush();
      if (when === "after") {
        next.answer(galaPlan());
        await flush();
      }
      first.answer(savedPlan());
      await flush();
      await flush();
      expect(sentTo().map(([id]) => id)).toEqual(["sd1", "sd1"]);
      expect(sentTo().map(([, runs]) => runs[0][0])).toEqual(["g1", "g2"]);
      if (when === "before") {
        next.answer(galaPlan());
        await flush();
      }
      expect(q(element, '[data-id="plan-name"]').textContent.trim()).toBe(
        "Gala"
      );
      expect(cellWords(element)).toBe("Open|Open|Open|Open");
    }
  );

  it("CORE-6.39: an edit saved after another schedule opened draws nothing on it, and the next edit there goes to it", async () => {
    const { element } = await render(dayPlan());
    const first = later();
    saveCells.mockReturnValueOnce(first.promise);
    await typeIn(element, "0-0", "relay");
    openPlan.mockResolvedValueOnce(galaPlan());
    element.itemId = "sd2";
    await flush();
    first.answer(savedPlan());
    await flush();
    expect(q(element, '[data-id="plan-name"]').textContent.trim()).toBe("Gala");
    expect(cellWords(element)).toBe("Open|Open|Open|Open");
    saveCells.mockResolvedValue({
      ...savedPlan(),
      schedule: galaPlan().schedule
    });
    await typeIn(element, "0-1", "relay");
    expect(sentTo().map(([id]) => id)).toEqual(["sd1", "sd2"]);
  });

  it("CORE-6.39: a save that fails for the schedule left behind is told, naming it", async () => {
    const { element } = await render(dayPlan());
    const first = later();
    saveCells.mockReturnValueOnce(first.promise);
    await typeIn(element, "0-0", "relay");
    openPlan.mockResolvedValueOnce(galaPlan());
    element.itemId = "sd2";
    await flush();
    first.fail({ body: { message: "Locked." } });
    await flush();
    expect(q(element, "[data-id=error]").textContent).toMatch(
      /^Your change wasn't saved: .*Color War.*Locked\./
    );
    expect(cellWords(element)).toBe("Open|Open|Open|Open");
  });

  it("CORE-6.39: a save that fails on the schedule still open is told, and stays told after it is read again", async () => {
    const { element } = await render(dayPlan());
    saveCells.mockRejectedValueOnce({ body: { message: "Locked." } });
    await typeIn(element, "0-0", "relay");
    await flush();
    expect(openPlan).toHaveBeenCalledTimes(2);
    expect(q(element, "[data-id=error]").textContent).toContain("Locked.");
  });

  it("CORE-6.39: a period saved for the schedule left behind refreshes the list's counts, one that failed names its schedule", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    try {
      const open = async () => {
        const { element, heard } = await render(dayPlan());
        q(element, '[data-id="add-block"]').click();
        await flush();
        const saving = later();
        changeFrame.mockReturnValueOnce(saving.promise);
        q(element, '[data-id="form-save"]').click();
        await flush();
        openPlan.mockResolvedValueOnce(galaPlan());
        element.itemId = "sd2";
        await flush();
        return { element, heard, saving };
      };
      const ok = await open();
      const before = ok.heard.changed;
      ok.saving.answer(dayPlan());
      await flush();
      expect(ok.heard.changed).toBe(before + 1);
      const bad = await open();
      bad.saving.fail(new Error("timed out"));
      await flush();
      expect(q(bad.element, "[data-id=error]").textContent).toContain(
        "the change to Color War was saved"
      );
    } finally {
      console.error.mockRestore();
    }
  });

  it("CORE-6.39: a download that fails after another schedule opened names the schedule it was for", async () => {
    const { element } = await render(dayPlan());
    const making = later();
    downloadWorkbook.mockReturnValueOnce(making.promise);
    q(element, '[data-id="download"]').click();
    await flush();
    openPlan.mockResolvedValueOnce(galaPlan());
    element.itemId = "sd2";
    await flush();
    making.fail(new Error("XLSX is not defined"));
    await flush();
    expect(q(element, "[data-id=error]").textContent).toContain(
      "Color War wasn't downloaded."
    );
  });

  it("CORE-6.39: a Clear asked on one schedule is not answered on the next", async () => {
    const { element } = await render(dayPlan());
    editor(element).dispatchEvent(
      new CustomEvent("editselect", { detail: { value: "clear" } })
    );
    await flush();
    const ask = q(element, '[data-id="ask"]');
    expect(ask.heading).toBe("Clear Color War?");
    openPlan.mockResolvedValueOnce(galaPlan());
    element.itemId = "sd2";
    await flush();
    ask.dispatchEvent(new CustomEvent("answer", { detail: { yes: true } }));
    await flush();
    expect(changeFrame).not.toHaveBeenCalled();
    expect(q(element, '[data-id="ask"]')).toBeNull();
  });

  it("CORE-6.39: a file chosen for one schedule goes into that one only, even when another opens before it is answered", async () => {
    const { element } = await render(dayPlan([",", ","]));
    const answering = later();
    importPlan.mockReturnValueOnce(answering.promise);
    await chooseFile(element, "Color War.csv", "Time,Cedar\n9:00-9:45,Relay");
    expect(importPlan.mock.calls[0][0].itemId).toBe("sd1");
    openPlan.mockResolvedValueOnce(galaPlan());
    element.itemId = "sd2";
    await flush();
    answering.answer({
      plan: dayPlan([",", ","]),
      added: [],
      notGroups: [],
      placed: 1,
      replaced: []
    });
    await flush();
    expect(importPlan).toHaveBeenCalledTimes(1);
    expect(q(element, '[data-id="plan-name"]').textContent.trim()).toBe("Gala");
    expect(q(element, '[data-id="import-note"]')).toBeNull();
  });

  it("CORE-6.39: a failed change to the periods names the schedule it was for, and a good one tells the list", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    try {
      const { element, heard } = await render(dayPlan());
      const saving = later();
      changeFrame.mockReturnValueOnce(saving.promise);
      q(element, '[data-id="add-block"]').click();
      await flush();
      q(element, '[data-id="form-save"]').click();
      await flush();
      openPlan.mockResolvedValueOnce(galaPlan());
      element.itemId = "sd2";
      await flush();
      saving.fail(new Error("timed out"));
      await flush();
      const said = q(element, "[data-id=error]").textContent;
      expect(said).toContain("the change to Color War was saved");
      expect(said).not.toContain("Gala");
      expect(heard.changed).toBe(0);
    } finally {
      console.error.mockRestore();
    }
  });

  // SPECIAL-1.1
  it("opens a special day: its name on the rail, the bunks across, its own periods down", async () => {
    const { element } = await render(dayPlan());
    expect(openPlan).toHaveBeenCalledWith({ itemId: "sd1" });
    const heading = q(element, "[data-heading]");
    expect(heading.textContent.trim()).toBe("Color War");
    expect(element.shadowRoot.activeElement).toBe(heading);
    expect(editor(element).planName).toBe("Color War");
    // One day: no view buttons, no day pills, no drawer.
    expect(inEditor(element, '[data-view="day"]')).toBeNull();
    expect(inEditor(element, '[data-id="day-pills"]')).toBeNull();
    expect(inEditor(element, "c-build-palette")).toBeNull();
    expect(cell(element, "0-0").textContent).toContain("Open");
    expect(cell(element, "0-1").textContent).toContain("Lunch");
    expect(q(element, '[data-id="notes"]').textContent).toContain(
      "Teams announced at breakfast."
    );
    // A special day's columns are the camp's bunks: no + Station.
    expect(q(element, '[data-id="add-block"]').textContent.trim()).toBe(
      "+ Period"
    );
    expect(q(element, '[data-id="add-station"]')).toBeNull();
    await expect(element).toBeAccessible();
  });

  it("CORE-6.1: lists what a day saved with a bunk twice had no room for, and nothing otherwise", async () => {
    const { element: plain } = await render(dayPlan());
    expect(q(plain, '[data-id="not-placed"]')).toBeNull();
    const plan = dayPlan();
    const { element } = await render({
      ...plan,
      schedule: {
        ...plan.schedule,
        notPlaced: ["Art · Cedar · Opening", "Art · Cedar · Opening"]
      }
    });
    const list = q(element, '[data-id="not-placed"]');
    expect(list.getAttribute("role")).toBe("status");
    // Two groups can share a name: both are listed.
    expect(
      [...list.querySelectorAll("li")].map((li) => li.textContent)
    ).toEqual(["Art · Cedar · Opening", "Art · Cedar · Opening"]);
    // Its words are plain text first, with no dot (Greg, 2026-12-26).
    expect(q(element, '[data-id="not-placed-words"]').textContent).toBe(
      "Not placed: the cell was taken"
    );
    expect(drawnDots(element).outsidePublish).toEqual([]);
    await expect(element).toBeAccessible();
  });

  it("a name typed into a cell is saved as Manual Build saves it", async () => {
    const { element, heard } = await render(dayPlan());
    saveCells.mockResolvedValue({
      conflicts: [],
      revision: "2",
      schedule: dayPlan(["2,1", ",1"]).schedule
    });
    await press(cell(element, "0-0"), "Enter");
    const input = inEditor(element, '[data-id="slot-input"]');
    input.value = "relay";
    input.dispatchEvent(new CustomEvent("input"));
    await flush();
    await press(input, "Enter");
    await flush();
    expect(saveCells).toHaveBeenCalledTimes(1);
    const { itemId, edits } = saveCells.mock.calls[0][0];
    expect(itemId).toBe("sd1");
    expect(edits[0].runs[0]).toMatchObject({
      day: "2000-01-03",
      groupId: "g1",
      firstBlockId: "b1",
      before: [""],
      after: ["A:a1"],
      blockIds: ["b1"]
    });
    expect(heard.changed).toBe(1);
    // Lines name the plan, never a weekday.
    expect(inEditor(element, '[data-id="announce"]').textContent).not.toMatch(
      /Monday/
    );
  });

  /** The season's Chugim, with two confirmed offerings. */
  const withChugim = () =>
    nsRecord({
      activities: [],
      locations: [],
      electives: {
        sets: [{ Id: "es1", Name: "Chugim" }],
        offerings: [
          { Id: "o1", ElectiveSet__c: "es1", Activity__c: "a7" },
          { Id: "o2", ElectiveSet__c: "es1", Activity__c: "a8" }
        ]
      }
    });

  async function typeInto(element, key, text) {
    await press(cell(element, key), "Enter");
    const input = inEditor(element, '[data-id="slot-input"]');
    input.value = text;
    input.dispatchEvent(new CustomEvent("input"));
    await flush();
    return input;
  }

  const optionLabels = (element) =>
    [...editor(element).shadowRoot.querySelectorAll("[data-option]")].map(
      (option) => option.textContent.trim()
    );

  // SPECIAL-1.3
  it("a special day's cell takes an elective set typed into it, saved as Manual Build saves one", async () => {
    const { element } = await render(dayPlan());
    element.setup = withChugim();
    await flush();
    const saved = dayPlan(["3,1", ",1"]).schedule;
    saved.days[0].items.push(ref("es1", "Chugim", "E"));
    saveCells.mockResolvedValue({
      conflicts: [],
      revision: "2",
      schedule: saved
    });
    const input = await typeInto(element, "0-0", "chu");
    expect(optionLabels(element)[0]).toBe("Chugim (2)");
    await press(input, "Enter");
    await flush();
    expect(saveCells).toHaveBeenCalledTimes(1);
    expect(saveCells.mock.calls[0][0].edits[0].runs[0]).toMatchObject({
      groupId: "g1",
      firstBlockId: "b1",
      before: [""],
      after: ["E:es1"]
    });
    // Drawn as the set, with its count, as on Manual Build.
    expect(cell(element, "0-0").textContent).toContain("Chugim (2)");
  });

  // SPECIAL-1.3
  it("an event's cell offers no elective set: its columns are stations", async () => {
    const plan = dayPlan();
    plan.kind = "SpecialEvent";
    const { element } = await render(plan);
    element.setup = withChugim();
    await flush();
    await typeInto(element, "0-0", "chu");
    expect(optionLabels(element).some((label) => /Chugim/.test(label))).toBe(
      false
    );
  });

  it("an event with nothing yet says what to add; + Period adds one with its times", async () => {
    const { element } = await render(emptyEvent());
    expect(q(element, '[data-id="empty"]').title).toBe(
      // Word walk W4: names what is missing, never instructs.
      "No Periods or stations yet"
    );
    expect(grid(element)).toBeNull();
    const withBlock = emptyEvent();
    withBlock.revision = 1;
    withBlock.schedule.days[0].blocks = [
      block("b1", "Relays", "09:50", "11:20")
    ];
    changeFrame.mockResolvedValue(withBlock);
    q(element, '[data-id="add-block"]').click();
    await flush();
    expect(
      q(element, '[data-id="frame-form"]').getAttribute("aria-label")
    ).toBe("New Period");
    const set = (id, value) => {
      const input = q(element, `[data-id="${id}"]`);
      input.value = value;
      input.dispatchEvent(new CustomEvent("change"));
    };
    set("form-name", "Relays");
    set("form-start", "09:50:00.000");
    set("form-end", "11:20:00.000");
    q(element, '[data-id="form-save"]').click();
    await flush();
    expect(changeFrame).toHaveBeenCalledWith({
      itemId: "ev1",
      revision: null,
      change: {
        action: "addBlock",
        targetId: null,
        name: "Relays",
        startTime: "09:50:00.000",
        endTime: "11:20:00.000"
      }
    });
    expect(q(element, '[data-id="frame-form"]')).toBeNull();
    expect(q(element, '[data-id="announce"]').textContent).toBe("Relays added");
    expect(q(element, '[data-id="empty"]').title).toBe("No stations yet");
    expect(element.shadowRoot.activeElement).toBe(
      q(element, '[data-id="add-block"]')
    );
  });

  // Word walk W6: an overlapping time block and a second station of the same name are marked.
  it("marks a period that overlaps another, and stations with the same name", async () => {
    const plan = dayPlan([",", ",", ","], {
      kind: "SpecialEvent",
      itemId: "ev1",
      name: "Sports Day",
      notes: null
    });
    const day = plan.schedule.days[0];
    day.blocks = [
      block("b1", "Opening", "09:00", "09:45"),
      block("b2", "Warm-up", "09:30", "10:00"),
      block("b3", "Lunch", "11:30", "12:20")
    ];
    day.groups = [ref("g1", "Stage"), ref("g2", "stage "), ref("g3", "Field")];
    day.rows = [",,", ",,", ",,"];
    const { element } = await render(plan);
    q(element, '[data-id="edit-blocks"]').click();
    q(element, '[data-id="edit-stations"]').click();
    await flush();
    const marked = (selector, attr) =>
      [...element.shadowRoot.querySelectorAll(selector)]
        .filter((li) =>
          li.querySelector("[data-id=overlaps], [data-id=same-name]")
        )
        .map((li) => li.dataset[attr]);
    expect(marked("li[data-block]", "block")).toEqual(["b1", "b2"]);
    expect(marked("li[data-station]", "station")).toEqual(["g1", "g2"]);
    // Said in plain words beside the name, with no dot.
    expect(drawnDots(element).outsidePublish).toEqual([]);
    expect(
      element.shadowRoot.querySelector("[data-id=overlaps]").textContent
    ).toBe("Overlaps another Period");
    expect(
      element.shadowRoot.querySelector("[data-id=same-name]").textContent
    ).toBe("Same name as another");
  });

  it("taking out a period with something in it asks first", async () => {
    const { element } = await render(dayPlan());
    q(element, '[data-id="edit-blocks"]').click();
    await flush();
    const remove = q(element, '[data-action="removeBlock"][data-target="b2"]');
    expect(remove.getAttribute("aria-label")).toBe("Remove Lunch");
    remove.click();
    await flush();
    const ask = q(element, '[data-id="ask"]');
    expect(ask.heading).toBe("Remove Lunch?");
    expect(ask.lines).toEqual([
      "2 cells in it go with it. This can't be undone."
    ]);
    changeFrame.mockResolvedValue(dayPlan());
    ask.dispatchEvent(new CustomEvent("answer", { detail: { yes: true } }));
    await flush();
    expect(changeFrame.mock.calls[0][0].change).toEqual({
      action: "removeBlock",
      targetId: "b2"
    });
  });

  it("Clear schedule asks first, then empties every cell", async () => {
    const { element } = await render(dayPlan());
    const clear = inEditor(element, '[data-id="clear-schedule"]');
    expect(clear.disabled).toBe(false);
    editor(element).dispatchEvent(
      new CustomEvent("editselect", { detail: { value: "clear" } })
    );
    await flush();
    const ask = q(element, '[data-id="ask"]');
    expect(ask.heading).toBe("Clear Color War?");
    expect(ask.confirmLabel).toBe("Clear");
    changeFrame.mockResolvedValue(dayPlan([",", ","]));
    ask.dispatchEvent(new CustomEvent("answer", { detail: { yes: true } }));
    await flush();
    expect(changeFrame.mock.calls[0][0]).toEqual({
      itemId: "sd1",
      revision: 1,
      change: { action: "clear", targetId: null }
    });
  });

  it("CORE-6.25: a Clear schedule with no answer says Shoresh can't tell whether it was done", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    try {
      const { element } = await render(dayPlan());
      editor(element).dispatchEvent(
        new CustomEvent("editselect", { detail: { value: "clear" } })
      );
      await flush();
      changeFrame.mockRejectedValue({
        body: { message: "Disconnected or Canceled" }
      });
      q(element, '[data-id="ask"]').dispatchEvent(
        new CustomEvent("answer", { detail: { yes: true } })
      );
      await flush();
      expect(q(element, '[data-id="error"]').textContent.trim()).toMatch(
        /^Shoresh can't tell whether the change to Color War was saved\. Reload the page to see whether it went through before trying again\. For support: [A-Z0-9]{3}-[A-Z0-9]{3}\.$/
      );
    } finally {
      console.error.mockRestore();
    }
  });

  it("Import over entries is refused, as on the desktop; Download saves the grid", async () => {
    const { element } = await render(dayPlan(["2,1", ",1"]));
    importRow(element).click();
    await flush();
    expect(q(element, '[data-id="error"]').textContent.trim()).toBe(
      "Color War already has entries. Clear it first if you want to replace it with an import, or add to it by hand."
    );
    // Word walk W4: on the message row, so the grid never moves.
    expect(q(element, '[data-id="error"]').getAttribute("slot")).toBe("status");
    q(element, '[data-id="download"]').click();
    await flush();
    const [, sheets, fileName] = downloadWorkbook.mock.calls[0];
    expect(fileName).toBe("Color War.xlsx");
    expect(sheets[0].name).toBe("Color War");
    expect(sheets[0].rows[0]).toEqual(["Period", "Cedar", "Birch"]);
    expect(sheets[0].rows[2]).toEqual([
      "Lunch (11:30 AM – 12:20 PM)",
      "Lunch",
      "Lunch"
    ]);
  });

  it("a damaged row reads as Open, as every screen reads it: Import isn't refused over it", async () => {
    const { element } = await render(dayPlan(["9,x", "^,"]));
    importRow(element).click();
    await flush();
    expect(q(element, '[data-id="error"]')).toBeNull();
  });

  it("Download tried again takes away what stopped it last time", async () => {
    const { element } = await render(dayPlan());
    downloadWorkbook.mockRejectedValueOnce(new Error("XLSX is not defined"));
    q(element, '[data-id="download"]').click();
    await flush();
    expect(q(element, '[data-id="error"]').textContent).toContain(
      "wasn't downloaded."
    );
    q(element, '[data-id="download"]').click();
    await flush();
    expect(q(element, '[data-id="error"]')).toBeNull();
  });

  it("ELECT-6.3: Download lists an elective set's offerings, as every Excel download does", async () => {
    const plan = dayPlan(["3,", ",1"]);
    plan.schedule.days[0].items.push(ref("es1", "Chugim", "E"));
    const { element } = await render(plan);
    element.setup = nsRecord({
      activities: [
        { Id: "a7", Name: "Archery" },
        { Id: "a8", Name: "Drama" }
      ],
      locations: [],
      electives: {
        offerings: [
          { Id: "o1", ElectiveSet__c: "es1", Activity__c: "a7" },
          { Id: "o2", ElectiveSet__c: "es1", Activity__c: "a8" }
        ]
      }
    });
    await flush();
    q(element, '[data-id="download"]').click();
    await flush();
    const [, sheets] = downloadWorkbook.mock.calls.at(-1);
    expect(sheets[0].rows[1].slice(0, 2)).toEqual([
      "Opening (9:00 AM – 9:45 AM)",
      "Chugim (Archery, Drama)"
    ]);
  });

  // INGEST-1.4
  it("refuses a file over 10 MB before reading it, imports nothing, and reads the next file chosen", async () => {
    const { element } = await render(dayPlan());
    const text = jest.fn(() =>
      Promise.resolve("Time,Cedar\n9:00-9:45,Relay races")
    );
    const input = q(element, '[data-id="import-file"]');
    Object.defineProperty(input, "files", {
      value: [{ name: "Color War.csv", size: 10 * 1024 * 1024 + 1, text }],
      configurable: true
    });
    input.dispatchEvent(new CustomEvent("change"));
    await flush();
    expect(q(element, '[data-id="error"]').textContent.trim()).toBe(
      "That file is too large to import (over 10 MB). Nothing was imported."
    );
    expect(text).not.toHaveBeenCalled();
    expect(importPlan).not.toHaveBeenCalled();

    importPlan.mockResolvedValue({
      plan: dayPlan(["2,", ","]),
      added: [],
      notGroups: [],
      replaced: [],
      placed: 1,
      asks: false,
      frame: {
        renamed: [],
        removed: [],
        added: [],
        stationsRemoved: [],
        stationsAdded: []
      }
    });
    openPlan.mockResolvedValue(dayPlan(["2,", ","]));
    Object.defineProperty(input, "files", {
      value: [{ name: "Color War.csv", text }],
      configurable: true
    });
    input.dispatchEvent(new CustomEvent("change"));
    await flush();
    expect(q(element, '[data-id="error"]')).toBeNull();
    expect(importPlan).toHaveBeenCalledTimes(1);
  });

  // Review of #641: an import that was done, whose schedule couldn't be read again, said "This
  // schedule couldn't be opened. Try again."
  it("CORE-6.25: an import that was done, whose schedule can't be read again, says it was done", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    try {
      const { element } = await render(dayPlan());
      importRow(element).click();
      await flush();
      importPlan.mockResolvedValue({
        plan: dayPlan(["2,", ","]),
        added: [],
        notGroups: [],
        replaced: [],
        placed: 1,
        asks: false,
        frame: {
          renamed: [],
          removed: [],
          added: [],
          stationsRemoved: [],
          stationsAdded: []
        }
      });
      openPlan.mockRejectedValue({
        body: { message: "Disconnected or Canceled" }
      });
      const input = q(element, '[data-id="import-file"]');
      Object.defineProperty(input, "files", {
        value: [
          {
            name: "Color War.csv",
            text: () => Promise.resolve("Time,Cedar\n9:00-9:45,Relay races")
          }
        ],
        configurable: true
      });
      input.dispatchEvent(new CustomEvent("change"));
      await flush();
      expect(q(element, '[data-id="error"]').textContent.trim()).toMatch(
        /^Done, but the screen couldn't show it yet\. Reload the page\. For support: [A-Z0-9]{3}-[A-Z0-9]{3}\.$/
      );
    } finally {
      console.error.mockRestore();
    }
  });

  it("a special day holding only what it started with is imported into, and says what the file replaced", async () => {
    const { element } = await render(dayPlan());
    importRow(element).click();
    await flush();
    expect(q(element, '[data-id="error"]')).toBeNull();
    importPlan.mockResolvedValue({
      plan: dayPlan(["2,", ","]),
      added: [],
      notGroups: [],
      replaced: ["Lunch"],
      placed: 1,
      asks: false,
      frame: {
        renamed: [{ was: "Opening", now: "9:00 AM – 9:45 AM" }],
        removed: ["Lunch"],
        added: [],
        stationsRemoved: [],
        stationsAdded: []
      }
    });
    openPlan.mockResolvedValue(dayPlan(["2,", ","]));
    const input = q(element, '[data-id="import-file"]');
    Object.defineProperty(input, "files", {
      value: [
        {
          name: "Color War.csv",
          text: () => Promise.resolve("Time,Cedar\n9:00-9:45,Relay races")
        }
      ],
      configurable: true
    });
    input.dispatchEvent(new CustomEvent("change"));
    await flush();
    expect(importPlan).toHaveBeenCalledTimes(1);
    expect(importPlan.mock.calls[0][0].imported.replaceEdited).toBe(false);
    const { note, lines } = importSaid(element);
    expect(note).toBe("Imported: 1 cell placed");
    // Every change to the frame is named where what it replaced is.
    expect(lines).toEqual([
      "From Color War.csv.",
      "Replaced by the file: Lunch.",
      "Periods renamed by the file: Opening to 9:00 AM – 9:45 AM.",
      "Periods removed by the file: Lunch."
    ]);
  });

  // Greg, 2026-11-12: a message never moves the screen. That a file was imported is in the bar's
  // message place, short enough to stand whole, in view on a long day without scrolling; what it
  // added is whole under the grid with what had no room.
  it("an import says it was done in the bar's message place, short, and what it added under the grid", async () => {
    const { element } = await render(dayPlan([",", ","]));
    importPlan.mockResolvedValue({
      plan: dayPlan([",", ","]),
      added: ["Relays"],
      notGroups: [],
      placed: 2,
      replaced: []
    });
    await chooseFile(element, "Sports Day.csv", "Time,Cedar\n9:00-9:45,Relays");
    const note = q(element, '[data-id="import-note"]');
    expect(note).not.toBeNull();
    expect(note.tagName.toLowerCase()).toBe("c-bar-note");
    expect(note.getAttribute("slot")).toBe("status");
    expect(note.parentElement).toBe(editor(element));
    expect(note.textContent.trim()).toBe("Imported: 2 cells placed");
    expect(
      element.shadowRoot.querySelector(
        '[slot="outcome"] [data-id="import-note"]'
      )
    ).toBeNull();
    // What it added is under the grid, whole, after the editor and not in its slots.
    const added = q(element, '[data-id="import-lines"]');
    expect(added.textContent).toContain("From Sports Day.csv.");
    expect(added.textContent).toContain("Added to activities: Relays.");
    expect(editor(element).contains(added)).toBe(false);
    expect(
      editor(element).compareDocumentPosition(added) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it("an import that added nothing still names its file under the grid", async () => {
    const { element } = await render(dayPlan([",", ","]));
    importPlan.mockResolvedValue({
      plan: dayPlan([",", ","]),
      added: [],
      notGroups: [],
      placed: 1,
      replaced: []
    });
    await chooseFile(element, "Sports Day.csv", "Time,Cedar\n9:00-9:45,Relays");
    expect(q(element, '[data-id="import-note"]').textContent.trim()).toBe(
      "Imported: 1 cell placed"
    );
    expect(importSaid(element).lines).toEqual(["From Sports Day.csv."]);
  });

  it("the bar's own line says what was left out and what was not placed, and it is spoken", async () => {
    const { element } = await render(dayPlan([",", ","]));
    const plan = dayPlan([",", ","]);
    importPlan.mockResolvedValue({
      plan,
      added: [],
      notGroups: ["Red", "Blue"],
      placed: 4,
      replaced: []
    });
    openPlan.mockResolvedValue({
      ...plan,
      schedule: { ...plan.schedule, notPlaced: ["Art · Cedar · Opening"] }
    });
    await chooseFile(element, "Sports Day.csv", "Time,Cedar\n9:00-9:45,Relays");
    const note = importSaid(element).note;
    expect(note).toBe("Imported: 4 cells placed · 2 left out · 1 not placed");
    await flush();
    expect(q(element, '[data-id="announce"]').textContent).toContain(note);
    // The lists under the grid are the same ones the counts come from.
    expect(importSaid(element).lines.join(" ")).toContain("Red, Blue");
    expect(
      q(element, '[data-id="not-placed"]').querySelectorAll("li")
    ).toHaveLength(1);
  });

  it("the bar's line is just the placed cells when nothing was left out or not placed", async () => {
    const { element } = await render(dayPlan([",", ","]));
    importPlan.mockResolvedValue({
      plan: dayPlan([",", ","]),
      added: [],
      notGroups: [],
      placed: 4,
      replaced: []
    });
    await chooseFile(element, "Sports Day.csv", "Time,Cedar\n9:00-9:45,Relays");
    expect(importSaid(element).note).toBe("Imported: 4 cells placed");
  });

  it("a refused file's message is in the bar's message place too", async () => {
    const { element } = await render(dayPlan([",", ","]));
    importPlan.mockRejectedValue(new Error("refused"));
    await chooseFile(element, "Sports Day.csv", "Time,Cedar\n9:00-9:45,Relays");
    const refusal = q(element, '[data-id="error"]');
    expect(refusal).not.toBeNull();
    expect(refusal.getAttribute("slot")).toBe("status");
    expect(refusal.parentElement).toBe(editor(element));
  });

  /** Chooses a file for Import, as the director does. */
  async function chooseFile(element, name, text) {
    const input = q(element, '[data-id="import-file"]');
    Object.defineProperty(input, "files", {
      value: [{ name, text: () => Promise.resolve(text) }],
      configurable: true
    });
    input.dispatchEvent(new CustomEvent("change"));
    await flush();
  }

  const ASKS = {
    asks: true,
    plan: null,
    added: [],
    notGroups: [],
    replaced: [],
    placed: 0,
    frame: {
      renamed: [{ was: "Relays", now: "Stations" }],
      removed: [],
      added: [],
      stationsRemoved: ["Gold"],
      stationsAdded: ["Green"]
    }
  };

  it("an import that would replace time blocks or stations the director changed asks first, and goes ahead on yes", async () => {
    const plan = dayPlan([",", ","], {
      kind: "SpecialEvent",
      itemId: "ev1",
      name: "Sports Day",
      revision: 4
    });
    const { element } = await render(plan);
    importPlan.mockResolvedValueOnce(ASKS).mockResolvedValueOnce({
      ...ASKS,
      asks: false,
      plan,
      placed: 1
    });
    await chooseFile(element, "Sports Day.csv", "Time,Blue\n9:00-9:45,Relay");
    const ask = q(element, '[data-id="ask"]');
    expect(ask.heading).toBe("Replace the Periods and stations in Sports Day?");
    expect(ask.lines).toEqual([
      "Periods renamed: Relays to Stations.",
      "Stations removed: Gold.",
      "Stations added: Green.",
      "This can't be undone."
    ]);
    expect(ask.confirmLabel).toBe("Import");
    expect(q(element, '[data-id="import-note"]')).toBeNull();

    ask.dispatchEvent(new CustomEvent("answer", { detail: { yes: true } }));
    await flush();
    expect(importPlan).toHaveBeenCalledTimes(2);
    const [first, second] = importPlan.mock.calls.map((call) => call[0]);
    expect(second).toEqual({
      ...first,
      imported: { ...first.imported, replaceEdited: true }
    });
    expect(second.revision).toBe(4);
    const { note, lines } = importSaid(element);
    expect(note).toBe("Imported: 1 cell placed");
    expect(lines).toEqual([
      "From Sports Day.csv.",
      "Periods renamed by the file: Relays to Stations.",
      "Stations removed by the file: Gold.",
      "Stations added by the file: Green."
    ]);
  });

  it("no to replacing what the director changed imports nothing", async () => {
    const { element } = await render(dayPlan([",", ","]));
    importPlan.mockResolvedValueOnce(ASKS);
    await chooseFile(element, "Sports Day.csv", "Time,Cedar\n9:00-9:45,Relay");
    const ask = q(element, '[data-id="ask"]');
    expect(ask.heading).toBe("Replace the Periods in Color War?");
    ask.dispatchEvent(new CustomEvent("answer", { detail: { yes: false } }));
    await flush();
    expect(importPlan).toHaveBeenCalledTimes(1);
    expect(q(element, '[data-id="ask"]')).toBeNull();
    expect(q(element, '[data-id="import-note"]')).toBeNull();
    expect(editor(element).shadowRoot.activeElement).toBe(
      inEditor(element, '[data-id="edit-menu"]')
    );
  });

  /** A special day whose saved schedule can't be read. */
  const unreadablePlan = () => {
    const plan = dayPlan([], { problem: "what was saved for it is damaged" });
    plan.schedule.days[0] = {
      ...plan.schedule.days[0],
      problem: "what was saved for it is damaged",
      blocks: [],
      groups: [],
      items: [],
      rows: []
    };
    return plan;
  };

  // SPECIAL-6.4
  it("Clear over a schedule that can't be read asks, saying so, and clears it only on yes", async () => {
    const { element } = await render(unreadablePlan());
    // The grid can't be shown, so Clear is beside what says so.
    const clear = q(element, '[data-id="clear-unreadable"]');
    expect(clear.disabled).toBe(false);
    const asked = async () => {
      clear.click();
      await flush();
      return q(element, '[data-id="ask"]');
    };
    let ask = await asked();
    expect(ask.heading).toBe("Clear Color War?");
    expect(ask.lines).toEqual([
      "Its schedule can't be read: what was saved for it is damaged.",
      "Clearing removes it and starts it over empty.",
      "This can't be undone."
    ]);
    ask.dispatchEvent(new CustomEvent("answer", { detail: { yes: false } }));
    await flush();
    expect(changeFrame).not.toHaveBeenCalled();
    // Focus is back on Clear schedule, which sits outside the notice read out as an alert.
    expect(element.shadowRoot.activeElement).toBe(clear);
    expect(q(element, '[data-id="problem"]').contains(clear)).toBe(false);

    ask = await asked();
    changeFrame.mockResolvedValue(dayPlan([",", ","]));
    ask.dispatchEvent(new CustomEvent("answer", { detail: { yes: true } }));
    await flush();
    expect(changeFrame.mock.calls[0][0]).toEqual({
      itemId: "sd1",
      revision: 1,
      change: {
        action: "clear",
        targetId: null,
        unreadableSeen: "what was saved for it is damaged"
      }
    });
  });

  // SPECIAL-6.4
  it("an import over a schedule that can't be read asks, saying so, and replaces it only on yes", async () => {
    const { element } = await render(unreadablePlan());
    // No grid, so no Edit menu: Import is beside what says so.
    expect(importRow(element)).toBeNull();
    expect(q(element, '[data-id="import-unreadable"]').disabled).toBe(false);
    const UNREADABLE = {
      ...ASKS,
      frame: null,
      unreadable: "what was saved for it is damaged"
    };
    importPlan.mockResolvedValueOnce(UNREADABLE).mockResolvedValueOnce({
      ...UNREADABLE,
      asks: false,
      unreadable: null,
      plan: dayPlan([",", ","]),
      placed: 1
    });
    await chooseFile(element, "Color War.csv", "Time,Cedar\n9:00-9:45,Relay");
    const ask = q(element, '[data-id="ask"]');
    expect(ask.heading).toBe("Replace Color War's schedule?");
    expect(ask.lines).toEqual([
      "It can't be read: what was saved for it is damaged.",
      "Importing replaces it with the file's.",
      "This can't be undone."
    ]);
    expect(importPlan.mock.calls[0][0].imported.unreadableSeen).toBeUndefined();
    ask.dispatchEvent(new CustomEvent("answer", { detail: { yes: true } }));
    await flush();
    const [first, second] = importPlan.mock.calls.map((call) => call[0]);
    expect(second).toEqual({
      ...first,
      imported: {
        ...first.imported,
        replaceEdited: false,
        unreadableSeen: "what was saved for it is damaged"
      }
    });
  });

  // SPECIAL-6.4
  it("no to replacing a schedule that can't be read imports nothing", async () => {
    const { element } = await render(unreadablePlan());
    importPlan.mockResolvedValueOnce({
      ...ASKS,
      frame: null,
      unreadable: "what was saved for it is damaged"
    });
    await chooseFile(element, "Color War.csv", "Time,Cedar\n9:00-9:45,Relay");
    q(element, '[data-id="ask"]').dispatchEvent(
      new CustomEvent("answer", { detail: { yes: false } })
    );
    await flush();
    expect(importPlan).toHaveBeenCalledTimes(1);
    expect(q(element, '[data-id="import-note"]')).toBeNull();
  });

  it("an event's schedule is imported from a file, and what it did is said", async () => {
    const { element } = await render(emptyEvent());
    const done = dayPlan([",", ","]);
    importPlan.mockResolvedValue({
      plan: done,
      added: ["Opening ceremony"],
      notGroups: [],
      placed: 3
    });
    openPlan.mockResolvedValue(done);
    const input = q(element, '[data-id="import-file"]');
    const file = {
      name: "Sports Day.csv",
      text: () =>
        Promise.resolve(
          "Time,Blue,Gold\n9:00-9:45,Opening ceremony,Opening ceremony\nPeriod 2,Swim,Swim"
        )
    };
    Object.defineProperty(input, "files", { value: [file] });
    input.dispatchEvent(new CustomEvent("change"));
    await flush();
    const sent = importPlan.mock.calls[0][0];
    expect(sent.itemId).toBe("ev1");
    expect(sent.imported.blocks).toEqual([
      { name: "", startTime: "09:00", endTime: "09:45" }
    ]);
    expect(sent.imported.columns).toEqual([
      { name: "Blue", cells: ["Opening ceremony"] },
      { name: "Gold", cells: ["Opening ceremony"] }
    ]);
    const { note, lines } = importSaid(element);
    expect(note).toBe("Imported: 3 cells placed · 1 left out");
    expect(lines).toEqual([
      "From Sports Day.csv.",
      "Added to activities: Opening ceremony.",
      "Left out, no times: Period 2."
    ]);
  });

  it("INGEST-2.7: a line read as no schedule's is said as left out", async () => {
    const { element } = await render(emptyEvent());
    const done = dayPlan([",", ","]);
    importPlan.mockResolvedValue({
      plan: done,
      added: [],
      notGroups: [],
      placed: 2
    });
    openPlan.mockResolvedValue(done);
    const input = q(element, '[data-id="import-file"]');
    const file = {
      name: "Sports Day.csv",
      text: () =>
        Promise.resolve(
          "DRAFT v3\nSports Day\nTime,Blue,Gold\n9:00-9:45,Swim,Swim\n* Bring water"
        )
    };
    Object.defineProperty(input, "files", { value: [file] });
    input.dispatchEvent(new CustomEvent("change"));
    await flush();
    expect(importSaid(element).lines).toContain(
      "Left out: “* Bring water”, “DRAFT v3”."
    );
  });

  it("a file with its times across the top is imported; one with times on both sides is refused", async () => {
    const { element } = await render(emptyEvent());
    const done = dayPlan([",", ","]);
    importPlan.mockResolvedValue({
      plan: done,
      added: [],
      notGroups: [],
      placed: 3
    });
    openPlan.mockResolvedValue(emptyEvent());
    const input = q(element, '[data-id="import-file"]');
    const choose = async (name, text) => {
      Object.defineProperty(input, "files", {
        value: [{ name, text: () => Promise.resolve(text) }],
        configurable: true
      });
      input.dispatchEvent(new CustomEvent("change"));
      await flush();
    };
    await choose(
      "Color War.csv",
      "Team,9:00-9:45,9:50-10:30\nBlue,Opening,Relay\nGold,Opening,Swim"
    );
    const sent = importPlan.mock.calls[0][0];
    expect(sent.imported.blocks).toEqual([
      { name: "", startTime: "09:00", endTime: "09:45" },
      { name: "", startTime: "09:50", endTime: "10:30" }
    ]);
    expect(sent.imported.columns).toEqual([
      { name: "Blue", cells: ["Opening", "Relay"] },
      { name: "Gold", cells: ["Opening", "Swim"] }
    ]);
    await choose(
      "Both.csv",
      "Time,9:00-9:45,9:50-10:30\n9:00-9:45,Opening,Relay\n9:50-10:30,Swim,Art"
    );
    expect(importPlan).toHaveBeenCalledTimes(1);
    expect(q(element, '[data-id="error"]').textContent.trim()).toBe(
      "Couldn't tell which side of Both.csv is the schedule's times. Check that the file has a clear time column or time row, and try again."
    );
  });

  it("removing an event's only station leaves focus on + Station", async () => {
    const plan = dayPlan([","], {
      kind: "SpecialEvent",
      itemId: "ev1",
      name: "Sports Day",
      notes: null
    });
    plan.schedule.days[0].groups = [ref("g1", "Cedar")];
    plan.schedule.days[0].rows = ["", ""];
    const { element } = await render(plan);
    q(element, '[data-id="edit-stations"]').click();
    await flush();
    const gone = dayPlan([], {
      kind: "SpecialEvent",
      itemId: "ev1",
      name: "Sports Day",
      notes: null,
      revision: 2
    });
    gone.schedule.days[0].groups = [];
    gone.schedule.days[0].rows = ["", ""];
    changeFrame.mockResolvedValue(gone);
    q(element, '[data-action="removeStation"][data-target="g1"]').click();
    await flush();
    expect(changeFrame.mock.calls[0][0].change).toEqual({
      action: "removeStation",
      targetId: "g1"
    });
    expect(q(element, '[data-id="edit-stations"]')).toBeNull();
    expect(element.shadowRoot.activeElement).toBe(
      q(element, '[data-id="add-station"]')
    );
  });

  it("an event's stations are added, renamed and moved under the grid", async () => {
    const plan = dayPlan([",", ","], {
      kind: "SpecialEvent",
      itemId: "ev1",
      name: "Sports Day",
      notes: null
    });
    const { element } = await render(plan);
    expect(q(element, '[data-id="add-station"]')).not.toBeNull();
    q(element, '[data-id="edit-stations"]').click();
    await flush();
    const right = q(
      element,
      '[data-action="moveStation"][data-target="g1"][data-direction="1"]'
    );
    expect(right.getAttribute("aria-label")).toBe("Move Cedar Right");
    changeFrame.mockResolvedValue(plan);
    right.click();
    await flush();
    expect(changeFrame.mock.calls[0][0].change).toEqual({
      action: "moveStation",
      targetId: "g1",
      direction: 1
    });
    expect(q(element, '[data-id="announce"]').textContent).toBe("Cedar moved");
  });

  it("moving an item to the end keeps focus on that item's other move button", async () => {
    const plan = dayPlan([",", ","], {
      kind: "SpecialEvent",
      itemId: "ev1",
      name: "Sports Day",
      notes: null
    });
    const { element } = await render(plan);
    q(element, '[data-id="edit-stations"]').click();
    await flush();
    const moved = dayPlan([",", ","], {
      kind: "SpecialEvent",
      itemId: "ev1",
      name: "Sports Day",
      notes: null,
      revision: 2
    });
    moved.schedule.days[0].groups = [ref("g2", "Birch"), ref("g1", "Cedar")];
    changeFrame.mockResolvedValue(moved);
    q(
      element,
      '[data-action="moveStation"][data-target="g1"][data-direction="1"]'
    ).click();
    await flush();
    const right = q(
      element,
      '[data-action="moveStation"][data-target="g1"][data-direction="1"]'
    );
    expect(right.disabled).toBe(true);
    expect(element.shadowRoot.activeElement).toBe(
      q(
        element,
        '[data-action="moveStation"][data-target="g1"][data-direction="-1"]'
      )
    );
  });

  it("a second move while the first saves waits instead of sending an old revision", async () => {
    const plan = dayPlan();
    const { element } = await render(plan);
    q(element, '[data-id="edit-blocks"]').click();
    await flush();
    let finish;
    changeFrame.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    const moveButton = () =>
      q(
        element,
        '[data-action="moveBlock"][data-target="b1"][data-direction="1"]'
      );
    moveButton().click();
    await flush();
    expect(moveButton().disabled).toBe(true);
    // A click that still lands (it was on its way) changes nothing.
    element.shadowRoot
      .querySelectorAll('[data-action="moveBlock"]')
      .forEach((b) => b.dispatchEvent(new CustomEvent("click")));
    await flush();
    expect(changeFrame).toHaveBeenCalledTimes(1);
    finish({ ...plan, revision: 2 });
    await flush();
    expect(q(element, '[data-id="error"]')).toBeNull();
    expect(moveButton().disabled).toBe(false);
  });

  it("back goes to Special events", async () => {
    const { element, heard } = await render(dayPlan());
    q(element, '[data-id="back"]').click();
    expect(heard.close).toEqual([{ itemId: "sd1" }]);
  });
});
