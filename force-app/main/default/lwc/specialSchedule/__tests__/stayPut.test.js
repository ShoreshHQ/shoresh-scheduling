// CORE-6.40: another special schedule, asked for from outside (the menu, Roots, a week's special
// day), opens only once what was made on this one has been answered; what goes wrong meanwhile is
// said naming the one it was made on, and stays said. Synthetic data only.
import { createElement } from "lwc";
import SpecialSchedule from "c/specialSchedule";
import openPlan from "@salesforce/apex/SpecialScheduleController.openPlan";
import saveCells from "@salesforce/apex/SpecialScheduleController.saveCells";
import changeFrame from "@salesforce/apex/SpecialScheduleController.changeFrame";
import addActivity from "@salesforce/apex/SpecialScheduleController.addActivity";
import importPlan from "@salesforce/apex/SpecialScheduleController.importPlan";
import { buildTerms } from "c/terms";
import { nsRecord } from "test-support/namespace";
import { flush } from "test-support/flush";

const RELAY = {
  id: "a1",
  name: "Relay races",
  length: 1,
  minPerWeek: 0,
  maxPerWeek: 0,
  notFor: []
};
const ref = (id, name, kind) => ({ id, name, kind, gone: false });

/** A special day: Cedar and Birch across, Opening and Lunch down. rows: "2" is Relay races, "3" Tug of war. */
function plan(itemId, name, rows = [",", ","], revision = 1) {
  return {
    itemId,
    kind: "SpecialDay",
    name,
    notes: null,
    revision,
    problem: null,
    hasEntries: false,
    schedule: {
      schedule: { id: itemId, name },
      days: [
        {
          dateValue: "2000-01-03",
          problem: null,
          blocks: [
            {
              id: "b1",
              name: "Opening",
              startTime: "09:00",
              endTime: "09:45",
              gone: false
            },
            {
              id: "b2",
              name: "Lunch",
              startTime: "11:30",
              endTime: "12:20",
              gone: false
            }
          ],
          groups: [ref("g1", "Cedar"), ref("g2", "Birch")],
          items: [
            ref("f1", "Lunch", "F"),
            ref("a1", "Relay races", "A"),
            ref("a2", "Tug of war", "A")
          ],
          rows,
          locks: []
        }
      ]
    },
    activities: [RELAY]
  };
}
const war = (rows, revision) => plan("sd1", "Color War", rows, revision);
const gala = () => plan("sd2", "Gala");
const savedWar = (rows, conflicts = []) => ({
  conflicts,
  revision: "2",
  schedule: war(rows).schedule
});
const frameOf = (over) => ({
  renamed: [],
  removed: [],
  added: [],
  stationsRemoved: [],
  stationsAdded: [],
  ...over
});
const imported = (over) => ({
  plan: null,
  added: [],
  notGroups: [],
  replaced: [],
  placed: 1,
  asks: false,
  frame: frameOf(),
  ...over
});

function later() {
  const held = {};
  held.promise = new Promise((resolve, reject) => {
    Object.assign(held, { answer: resolve, fail: reject });
  });
  return held;
}

async function render() {
  openPlan.mockResolvedValue(war());
  const element = createElement("c-special-schedule", { is: SpecialSchedule });
  element.terms = buildTerms([
    { term: "TimeBlock", singular: "Period", plural: "Periods", isCustom: true }
  ]);
  element.setup = nsRecord({ activities: [], locations: [] });
  const heard = { changed: 0, left: [] };
  element.addEventListener("changed", () => (heard.changed += 1));
  element.addEventListener("leftproblem", (e) =>
    heard.left.push(e.detail.message)
  );
  document.body.appendChild(element);
  element.itemId = "sd1";
  await flush();
  openPlan.mockClear();
  return { element, heard };
}
const q = (element, selector) => element.shadowRoot.querySelector(selector);
const inEditor = (element, selector) =>
  q(element, '[data-id="week-editor"]').shadowRoot.querySelector(selector);
const cell = (element, key) =>
  inEditor(element, '[data-id="edit-grid"]').shadowRoot.querySelector(
    `[data-cell="${key}"]`
  );
const cellText = (element, key) =>
  cell(element, key).querySelector(".cell-name").textContent;
const name = (element) =>
  q(element, '[data-id="plan-name"]').textContent.trim();
const error = (element) => {
  const said = q(element, '[data-id="error"]');
  return said ? said.textContent.trim() : null;
};
const announced = (element) =>
  q(element, '[data-id="announce"]').textContent.trim();
async function press(target, key) {
  target.dispatchEvent(
    new KeyboardEvent("keydown", { key, bubbles: true, composed: true })
  );
  await flush();
}
async function typeIn(element, key, text = "relay") {
  await press(cell(element, key), "Enter");
  const input = inEditor(element, '[data-id="slot-input"]');
  input.value = text;
  input.dispatchEvent(new CustomEvent("input"));
  await flush();
  await press(input, "Enter");
}
/** Gala is asked for from outside. */
async function askForGala(element) {
  openPlan.mockResolvedValue(gala());
  element.itemId = "sd2";
  await flush();
}
/** The first schedule is still on screen, and the next one not read. */
function expectStillWar(element) {
  expect(name(element)).toBe("Color War");
  expect(openPlan).not.toHaveBeenCalled();
  expect(announced(element)).toBe("Opening…");
}
function expectGala(element) {
  expect(name(element)).toBe("Gala");
  expect(openPlan).toHaveBeenCalledTimes(1);
  expect(openPlan).toHaveBeenCalledWith({ itemId: "sd2" });
  expect(cellText(element, "0-0")).toBe("Open");
}
async function chooseFile(element, text) {
  const input = q(element, '[data-id="import-file"]');
  Object.defineProperty(input, "files", {
    value: [{ name: "Teams.csv", text }],
    configurable: true
  });
  input.dispatchEvent(new CustomEvent("change"));
  await flush();
}
const CSV = "Time,Cedar\n9:00-9:45,Relay races";

describe("CORE-6.40: another special schedule opens once this one is settled", () => {
  beforeEach(() => {
    jest.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
    jest.resetAllMocks();
    jest.restoreAllMocks();
  });

  it("every edit queued is saved to the one it was made on, then the other opens", async () => {
    const { element } = await render();
    const first = later();
    const second = later();
    saveCells
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    await typeIn(element, "0-0");
    await typeIn(element, "1-0");
    await askForGala(element);
    expectStillWar(element);
    first.answer(savedWar(["2,", ","]));
    await flush();
    expectStillWar(element);
    second.answer(savedWar(["2,", "2,"]));
    await flush();
    expect(saveCells.mock.calls.map(([call]) => call.itemId)).toEqual([
      "sd1",
      "sd1"
    ]);
    expectGala(element);
    expect(error(element)).toBeNull();
    expect(element.shadowRoot.activeElement).toBe(q(element, "[data-heading]"));
  });

  it("a save that fails is said naming its schedule, and stays through the next one's first save", async () => {
    const { element } = await render();
    const save = later();
    saveCells.mockReturnValueOnce(save.promise);
    await typeIn(element, "0-0");
    await askForGala(element);
    save.fail({ body: { message: "Locked." } });
    await flush();
    expectGala(element);
    const said = /^In Color War: Your change wasn't saved: .*Locked\./;
    expect(error(element)).toMatch(said);
    saveCells.mockResolvedValue({
      conflicts: [],
      revision: "2",
      schedule: plan("sd2", "Gala", ["2,", ","]).schedule
    });
    await typeIn(element, "0-0");
    expect(saveCells.mock.calls[1][0].itemId).toBe("sd2");
    expect(cellText(element, "0-0")).toBe("Relay races");
    expect(error(element)).toMatch(said);
  });

  it("a question left open keeps theirs, saying its schedule and cell, and sends the edit behind it", async () => {
    const { element } = await render();
    const first = later();
    const second = later();
    saveCells
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    await typeIn(element, "0-0");
    await typeIn(element, "1-0");
    first.answer(savedWar(["3,", ","], [0]));
    await flush();
    expect(inEditor(element, '[data-id="conflict"]')).not.toBeNull();
    await askForGala(element);
    expectStillWar(element);
    expect(saveCells).toHaveBeenCalledTimes(2);
    second.answer(savedWar(["3,", "2,"]));
    await flush();
    expectGala(element);
    expect(error(element)).toMatch(
      /^In Color War: Your change to .*Cedar.*Opening.* wasn't made\. Someone else changed it first, and theirs was kept\.$/
    );
  });

  it("a question alone lets the other open at once, and is still said", async () => {
    const { element } = await render();
    saveCells.mockResolvedValueOnce(savedWar(["3,", ","], [0]));
    await typeIn(element, "0-0");
    await askForGala(element);
    expectGala(element);
    expect(error(element)).toMatch(/^In Color War: Your change to /);
  });

  it("a conflict answered while it is being left is said too", async () => {
    const { element } = await render();
    const save = later();
    saveCells.mockReturnValueOnce(save.promise);
    await typeIn(element, "0-0");
    await askForGala(element);
    save.answer(savedWar(["3,", ","], [0]));
    await flush();
    expectGala(element);
    expect(error(element)).toMatch(/^In Color War: Your change to /);
  });

  it("an activity being added is placed on the one it was typed in", async () => {
    const { element } = await render();
    const adding = later();
    addActivity.mockReturnValueOnce(adding.promise);
    saveCells.mockResolvedValue(savedWar(["2,", ","]));
    await typeIn(element, "0-0", "Archery");
    expect(addActivity).toHaveBeenCalledWith({
      itemId: "sd1",
      name: "Archery"
    });
    await askForGala(element);
    expectStillWar(element);
    adding.answer({ ...RELAY, id: "a9", name: "Archery" });
    await flush();
    expect(saveCells.mock.calls.map(([call]) => call.itemId)).toEqual(["sd1"]);
    expectGala(element);
  });

  it("asked back before it was let go, it never left", async () => {
    const { element } = await render();
    const save = later();
    saveCells.mockReturnValueOnce(save.promise);
    await typeIn(element, "0-0");
    await askForGala(element);
    element.itemId = "sd1";
    save.answer(savedWar(["2,", ","]));
    await flush();
    expect(openPlan).not.toHaveBeenCalled();
    expect(name(element)).toBe("Color War");
    expect(cellText(element, "0-0")).toBe("Relay races");
  });

  it.each([
    ["refused", { body: { message: "Two periods overlap." } }],
    ["unanswered", new Error("timed out")]
  ])("a period change %s is said naming its schedule", async (how, reason) => {
    const { element } = await render();
    const change = later();
    changeFrame.mockReturnValueOnce(change.promise);
    q(element, '[data-id="add-block"]').click();
    await flush();
    q(element, '[data-id="form-save"]').click();
    await flush();
    await askForGala(element);
    expectStillWar(element);
    change.fail(reason);
    await flush();
    expectGala(element);
    expect(error(element)).toMatch(/^In Color War: /);
    expect(q(element, '[data-id="frame-form"]')).toBeNull();
  });

  it("a period change saved is the first one's, and the cursor stays with the next", async () => {
    const { element, heard } = await render();
    const change = later();
    changeFrame.mockReturnValueOnce(change.promise);
    q(element, '[data-id="add-block"]').click();
    await flush();
    q(element, '[data-id="form-save"]').click();
    await flush();
    await askForGala(element);
    change.answer(war([",", ","], 2));
    await flush();
    expectGala(element);
    expect(heard.changed).toBe(1);
    expect(error(element)).toBeNull();
    expect(element.shadowRoot.activeElement).toBe(q(element, "[data-heading]"));
  });

  it("a question about a period goes with its schedule, and does nothing to the next", async () => {
    const { element } = await render();
    saveCells.mockResolvedValue(savedWar(["2,", ","]));
    await typeIn(element, "0-0");
    inEditor(element, '[data-id="clear-schedule"]').click();
    await flush();
    expect(q(element, '[data-id="ask"]')).not.toBeNull();
    await askForGala(element);
    expectGala(element);
    expect(q(element, '[data-id="ask"]')).toBeNull();
    expect(changeFrame).not.toHaveBeenCalled();
  });

  it("an import that saved puts nothing on the next schedule but what it left out, named", async () => {
    const { element, heard } = await render();
    const sending = later();
    importPlan.mockReturnValueOnce(sending.promise);
    await chooseFile(element, () => Promise.resolve(CSV));
    expect(importPlan.mock.calls[0][0].itemId).toBe("sd1");
    await askForGala(element);
    expectStillWar(element);
    sending.answer(imported({ notGroups: ["Maple"] }));
    await flush();
    expectGala(element);
    expect(q(element, '[data-id="import-note"]')).toBeNull();
    expect(q(element, '[data-id="import-lines"]')).toBeNull();
    expect(heard.changed).toBe(1);
    expect(error(element)).toMatch(
      /^In Color War: Imported Teams\.csv: 1 cell placed\. Left out, .*Maple\.$/
    );
  });

  it("a file still being read is not sent, and that is said", async () => {
    const { element } = await render();
    const reading = later();
    await chooseFile(element, () => reading.promise);
    await askForGala(element);
    reading.answer(CSV);
    await flush();
    expect(importPlan).not.toHaveBeenCalled();
    expectGala(element);
    expect(error(element)).toBe(
      "In Color War: Teams.csv wasn't imported: its schedule was left first."
    );
  });

  describe("an import's question is not answered for them: not imported, and said", () => {
    const asks = imported({
      asks: true,
      placed: 0,
      frame: frameOf({ removed: ["Lunch"] })
    });
    const said =
      "In Color War: Teams.csv wasn't imported: its schedule was left first.";

    it("open already", async () => {
      const { element } = await render();
      importPlan.mockResolvedValueOnce(asks);
      await chooseFile(element, () => Promise.resolve(CSV));
      expect(q(element, '[data-id="ask"]')).not.toBeNull();
      await askForGala(element);
      expectGala(element);
      expect(q(element, '[data-id="ask"]')).toBeNull();
      expect(error(element)).toBe(said);
    });

    it("come back meanwhile", async () => {
      const { element } = await render();
      const sending = later();
      importPlan.mockReturnValueOnce(sending.promise);
      await chooseFile(element, () => Promise.resolve(CSV));
      await askForGala(element);
      sending.answer(asks);
      await flush();
      expectGala(element);
      expect(q(element, '[data-id="ask"]')).toBeNull();
      expect(error(element)).toBe(said);
    });
  });

  it("while it is read, the one before is off the screen and Opening… is said; a failed read leaves it off", async () => {
    const { element } = await render();
    const reading = later();
    openPlan.mockReturnValueOnce(reading.promise);
    element.itemId = "sd2";
    await flush();
    expect(announced(element)).toBe("Opening…");
    expect(name(element)).toBe("");
    expect(inEditor(element, '[data-id="edit-grid"]')).toBeNull();
    expect(q(element, '[data-id="add-block"]').disabled).toBe(true);
    reading.fail({ body: { message: "Offline." } });
    await flush();
    expect(error(element)).toMatch(/^This schedule couldn't be opened\./);
    expect(inEditor(element, '[data-id="edit-grid"]')).toBeNull();
  });

  it("only the last one asked for shows, whichever is read first, and an older failure says nothing", async () => {
    const { element } = await render();
    const older = later();
    openPlan.mockReturnValueOnce(older.promise);
    element.itemId = "ev1";
    await flush();
    openPlan.mockResolvedValue(gala());
    element.itemId = "sd2";
    await flush();
    older.fail({ body: { message: "Offline." } });
    await flush();
    expect(name(element)).toBe("Gala");
    expect(error(element)).toBeNull();
  });

  it("an edit made while the schedule is read again after a failed save stays shown", async () => {
    const { element } = await render();
    const again = later();
    const save = later();
    saveCells
      .mockRejectedValueOnce({ body: { message: "Locked." } })
      .mockReturnValueOnce(save.promise);
    openPlan.mockReturnValueOnce(again.promise);
    await typeIn(element, "0-0");
    expect(error(element)).toContain("Locked.");
    await typeIn(element, "1-0");
    again.answer(war());
    await flush();
    save.answer(savedWar([",", "2,"]));
    await flush();
    expect(cellText(element, "1-0")).toBe("Relay races");
    expect(cellText(element, "0-0")).toBe("Open");
  });

  it("a failed save is still said once the schedule has been read again", async () => {
    const { element } = await render();
    saveCells.mockRejectedValueOnce({ body: { message: "Locked." } });
    await typeIn(element, "0-0");
    expect(openPlan).toHaveBeenCalledTimes(1);
    expect(cellText(element, "0-0")).toBe("Open");
    expect(error(element)).toContain("Locked.");
  });

  it("off the page, what was queued is still sent; a cell's and a period's failure are told to the page", async () => {
    const { element, heard } = await render();
    const first = later();
    const second = later();
    saveCells
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    await typeIn(element, "0-0");
    await typeIn(element, "1-0");
    document.body.removeChild(element);
    first.answer(savedWar(["2,", ","]));
    await flush();
    expect(saveCells).toHaveBeenCalledTimes(2);
    second.fail({ body: { message: "Locked." } });
    await flush();
    expect(heard.left).toHaveLength(1);
    expect(heard.left[0]).toMatch(
      /^In Color War: Your change wasn't saved: .*Locked\./
    );
    expect(openPlan).not.toHaveBeenCalled();
  });

  it("off the page, a file that needed an answer is told to the page as not imported", async () => {
    const { element, heard } = await render();
    const sending = later();
    importPlan.mockReturnValueOnce(sending.promise);
    await chooseFile(element, () => Promise.resolve(CSV));
    document.body.removeChild(element);
    sending.answer(imported({ asks: true, placed: 0 }));
    await flush();
    expect(heard.left).toEqual([
      "In Color War: Teams.csv wasn't imported: its schedule was left first."
    ]);
  });

  it("off the page, a period change that fails is told to the page", async () => {
    const { element, heard } = await render();
    const change = later();
    changeFrame.mockReturnValueOnce(change.promise);
    q(element, '[data-id="add-block"]').click();
    await flush();
    q(element, '[data-id="form-save"]').click();
    await flush();
    document.body.removeChild(element);
    change.fail({ body: { message: "Two periods overlap." } });
    await flush();
    expect(heard.left).toEqual([
      "In Color War: That wasn't saved. Two periods overlap."
    ]);
  });
});
