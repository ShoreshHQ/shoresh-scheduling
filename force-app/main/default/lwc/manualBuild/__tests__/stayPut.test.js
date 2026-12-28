// CORE-6.40: no week is left on Manual Build while anything made on it is still on its way or asked
// about. The week and program wait (keeping the cursor, and saying why), and let go however it
// ends. The second guard, for a week changed in spite of that, is c/weekEditor's own
// (../../weekEditor/__tests__/stayPut.test.js). Synthetic data only.
import { createElement } from "lwc";
import ManualBuild from "c/manualBuild";
import getDraft from "@salesforce/apex/ManualBuildController.getDraft";
import saveSlots from "@salesforce/apex/ManualBuildController.saveSlots";
import addActivity from "@salesforce/apex/ManualBuildController.addActivity";
import restoreVersion from "@salesforce/apex/ManualBuildController.restoreVersion";
import keepManualWeek from "@salesforce/apex/RainyDayController.keepManualWeek";
import { buildTerms } from "c/terms";
import { nsRecord } from "test-support/namespace";
import { find } from "test-support/week-editor";
import { flush } from "test-support/flush";
import {
  WITH_SOCCER,
  WITH_SWIM,
  draft,
  schedule
} from "../../weekEditor/__tests__/data/draftFixture";

const SETUP = {
  season: { Id: "se1", Name: "Summer 2026" },
  weeks: [
    { Id: "w1", Name: "Week 1" },
    { Id: "w2", Name: "Week 2" }
  ],
  programs: [
    { program: { Id: "p1", Name: "Main" } },
    { program: { Id: "p2", Name: "Teen" } }
  ],
  activities: [],
  locations: []
};
const WHY = "One moment: a change is still being saved.";
const SWIM_ROWS = ["1,2,", "1,,"];

/** The Teen week or Week 2: the same days, another schedule. */
function other(id, items, rows) {
  const week = draft(items, rows);
  week.schedule = { ...week.schedule, schedule: { id } };
  return week;
}
function later() {
  const held = {};
  held.promise = new Promise((resolve, reject) => {
    Object.assign(held, { answer: resolve, fail: reject });
  });
  return held;
}
const answer = (items, rows, conflicts = []) => ({
  conflicts,
  schedule: schedule(items, rows)
});

async function render(week = draft()) {
  getDraft.mockResolvedValueOnce(week);
  const element = createElement("c-manual-build", { is: ManualBuild });
  element.terms = buildTerms([]);
  element.setup = nsRecord(SETUP);
  document.body.appendChild(element);
  await flush();
  return element;
}
const q = (element, selector) => find(element, selector);
const cell = (element, key) =>
  q(element, '[data-id="edit-grid"]').shadowRoot.querySelector(
    `[data-cell="${key}"]`
  );
const cellText = (element, key) =>
  cell(element, key).querySelector(".cell-name").textContent;
async function press(target, key) {
  target.dispatchEvent(
    new KeyboardEvent("keydown", { key, bubbles: true, composed: true })
  );
  await flush();
}
async function typeIn(element, key, text) {
  await press(cell(element, key), "Enter");
  const input = q(element, '[data-id="slot-input"]');
  input.value = text;
  input.dispatchEvent(new CustomEvent("input"));
  await flush();
  await press(input, "Enter");
}
const picker = (element, id) => q(element, `[data-id="${id}"]`);
/** The word of a picker, which opens its choices. */
const word = (element, id) =>
  picker(element, id)
    .shadowRoot.querySelector('[data-id="choose"]')
    .shadowRoot.querySelector('[data-id="button"]');
async function pick(element, id, value) {
  picker(element, id).dispatchEvent(
    new CustomEvent("change", { detail: { value } })
  );
  await flush();
}
const sentTo = () => saveSlots.mock.calls.map(([call]) => call.scheduleId);
const error = (element) => {
  const said = q(element, '[data-id="build-error"]');
  return said ? said.textContent.trim() : null;
};

async function expectWaits(element, id, reason) {
  const button = word(element, id);
  expect(picker(element, id).disabled).toBe(true);
  expect(button.disabled).toBe(false);
  expect(button.getAttribute("aria-disabled")).toBe("true");
  const why = button.getRootNode().querySelector('[data-id="held"]');
  expect(why.textContent).toBe(reason);
  expect(button.getAttribute("aria-describedby")).toBe(why.id);
  button.focus();
  expect(button.getRootNode().activeElement).toBe(button);
  button.click();
  await flush();
  expect(button.getAttribute("aria-expanded")).toBe("false");
}
/** Both pickers wait: focus stays, the reason is read out, nothing opens and no pick counts. */
async function expectHeld(element, reason = WHY) {
  const reads = getDraft.mock.calls.length;
  await expectWaits(element, "week", reason);
  await expectWaits(element, "program", reason);
  await pick(element, "week", "w2");
  await pick(element, "program", "p2");
  expect(getDraft).toHaveBeenCalledTimes(reads);
}
function expectFree(element) {
  for (const id of ["week", "program"]) {
    expect(picker(element, id).disabled).toBe(false);
    expect(word(element, id).hasAttribute("aria-disabled")).toBe(false);
  }
}

describe("CORE-6.40: a week on Manual Build is not left while work on it is on its way", () => {
  afterEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
    jest.resetAllMocks();
  });

  it("an edit saving holds the week and program, and lets go once saved", async () => {
    const element = await render();
    const save = later();
    saveSlots.mockReturnValueOnce(save.promise);
    await typeIn(element, "0-1", "swim");
    await expectHeld(element);
    save.answer(answer(WITH_SWIM, SWIM_ROWS));
    await flush();
    expectFree(element);
    expect(cellText(element, "0-1")).toBe("Swim");
  });

  it.each([
    ["refused", { body: { message: "Locked." } }],
    ["timed out", new Error("The request timed out.")]
  ])("a save that %s lets go too, and says so", async (how, reason) => {
    const element = await render();
    const save = later();
    saveSlots.mockReturnValueOnce(save.promise);
    getDraft.mockResolvedValue(draft());
    await typeIn(element, "0-1", "swim");
    expect(picker(element, "week").disabled).toBe(true);
    save.fail(reason);
    await flush();
    expectFree(element);
    expect(error(element)).not.toBeNull();
  });

  it("every edit waiting behind the one saving goes to its own week before another opens", async () => {
    const element = await render();
    const first = later();
    const second = later();
    saveSlots
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    await typeIn(element, "0-1", "swim");
    await typeIn(element, "0-2", "soccer");
    first.answer(answer(WITH_SWIM, SWIM_ROWS));
    await flush();
    await expectHeld(element);
    second.answer(answer(WITH_SWIM, SWIM_ROWS));
    await flush();
    expect(sentTo()).toEqual(["d1", "d1"]);
    getDraft.mockResolvedValue(other("d2"));
    await pick(element, "week", "w2");
    expect(cellText(element, "0-1")).toBe("Open");
  });

  it('"Keep theirs or use yours" holds them until it is answered, with the edit behind it', async () => {
    const element = await render();
    const first = later();
    saveSlots
      .mockReturnValueOnce(first.promise)
      .mockResolvedValue(answer(WITH_SOCCER, SWIM_ROWS));
    await typeIn(element, "0-1", "swim");
    await typeIn(element, "0-2", "soccer");
    first.answer(answer(WITH_SOCCER, SWIM_ROWS, [0]));
    await flush();
    expect(q(element, '[data-id="conflict"]')).not.toBeNull();
    await expectHeld(element, "First choose Keep Theirs or Use Yours.");
    q(element, '[data-id="keep-theirs"]').click();
    await flush();
    expect(sentTo()).toEqual(["d1", "d1"]);
    expectFree(element);
  });

  it('"Add an activity" holds them from the add to the placing', async () => {
    const element = await render();
    const adding = later();
    const save = later();
    addActivity.mockReturnValueOnce(adding.promise);
    saveSlots.mockReturnValueOnce(save.promise);
    await typeIn(element, "0-1", "Archery");
    expect(addActivity).toHaveBeenCalledTimes(1);
    await expectHeld(element);
    adding.answer({
      id: "a9",
      name: "Archery",
      length: 1,
      notFor: [],
      minPerWeek: 0,
      maxPerWeek: null,
      created: true
    });
    await flush();
    expect(sentTo()).toEqual(["d1"]);
    await expectHeld(element);
    save.fail({ body: { message: "Locked." } });
    await flush();
    expectFree(element);
  });

  it("an add that is refused lets go", async () => {
    const element = await render();
    addActivity.mockRejectedValue({ body: { message: "The name is taken." } });
    await typeIn(element, "0-1", "Archery");
    expectFree(element);
    expect(error(element)).toContain('"Archery" not added.');
  });

  it("a Clear holds them while its safety copy is kept, and clears the week it was asked on", async () => {
    const element = await render(draft(WITH_SWIM, SWIM_ROWS));
    const copy = later();
    keepManualWeek.mockReturnValueOnce(copy.promise);
    saveSlots.mockReturnValue(new Promise(() => {}));
    element.shadowRoot
      .querySelector("c-week-editor")
      .dispatchEvent(
        new CustomEvent("editselect", { detail: { value: "clear-week" } })
      );
    await flush();
    q(element, "c-ask").dispatchEvent(
      new CustomEvent("answer", { detail: { yes: true } })
    );
    await flush();
    expect(keepManualWeek).toHaveBeenCalledTimes(1);
    await expectHeld(element);
    copy.answer("v1");
    await flush();
    expect(sentTo()).toEqual(["d1"]);
  });

  it("a safety copy that fails lets go, and nothing is cleared", async () => {
    const element = await render(draft(WITH_SWIM, SWIM_ROWS));
    keepManualWeek.mockRejectedValue({ body: { message: "Offline." } });
    element.shadowRoot
      .querySelector("c-week-editor")
      .dispatchEvent(
        new CustomEvent("editselect", { detail: { value: "clear-week" } })
      );
    await flush();
    q(element, "c-ask").dispatchEvent(
      new CustomEvent("answer", { detail: { yes: true } })
    );
    await flush();
    expectFree(element);
    expect(saveSlots).not.toHaveBeenCalled();
    expect(error(element)).toContain("could not be cleared.");
  });

  it("a slow read holds nothing", async () => {
    const element = await render();
    getDraft.mockReturnValue(new Promise(() => {}));
    await pick(element, "week", "w2");
    expect(picker(element, "week").value).toBe("w2");
    expectFree(element);
  });

  it("off the page, what was queued is still sent, and a later failure is told to the page", async () => {
    const element = await render();
    const told = [];
    element.addEventListener("leftproblem", (e) => told.push(e.detail.message));
    const first = later();
    const second = later();
    saveSlots
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    await typeIn(element, "0-1", "swim");
    await typeIn(element, "0-2", "soccer");
    document.body.removeChild(element);
    first.answer(answer(WITH_SWIM, SWIM_ROWS));
    await flush();
    expect(sentTo()).toEqual(["d1", "d1"]);
    expect(told).toEqual([]);
    second.fail({ body: { message: "Locked." } });
    await flush();
    expect(told).toHaveLength(1);
    expect(told[0]).toMatch(/^In Main, Week 1: Your change wasn't saved: /);
    expect(told[0]).toContain("Locked.");
  });

  it("off the page, someone else's change is kept and that is told to the page", async () => {
    const element = await render();
    const told = [];
    element.addEventListener("leftproblem", (e) => told.push(e.detail.message));
    const save = later();
    saveSlots.mockReturnValueOnce(save.promise);
    await typeIn(element, "0-1", "swim");
    document.body.removeChild(element);
    save.answer(answer(WITH_SOCCER, SWIM_ROWS, [0]));
    await flush();
    expect(told).toHaveLength(1);
    expect(told[0]).toMatch(
      /^In Main, Week 1: Your change to .* wasn't made\./
    );
  });

  it("a version isn't restored under a Clear keeping its safety copy: the Clear goes to the week it was asked on", async () => {
    const element = await render(draft(WITH_SWIM, SWIM_ROWS));
    const copy = later();
    keepManualWeek.mockReturnValueOnce(copy.promise);
    saveSlots.mockReturnValue(new Promise(() => {}));
    restoreVersion.mockResolvedValue(draft(WITH_SOCCER, SWIM_ROWS));
    element.shadowRoot
      .querySelector("c-week-editor")
      .dispatchEvent(
        new CustomEvent("editselect", { detail: { value: "clear-week" } })
      );
    await flush();
    q(element, "c-ask").dispatchEvent(
      new CustomEvent("answer", { detail: { yes: true } })
    );
    await flush();
    const menu = q(element, '[data-id="publish-menu"]');
    menu.dispatchEvent(
      new CustomEvent("open", { detail: { id: "v9", name: "Good one" } })
    );
    await flush();
    expect(restoreVersion).not.toHaveBeenCalled();
    expect(menu.held).toBe(true);
    copy.answer("v1");
    await flush();
    expect(sentTo()).toEqual(["d1"]);
  });

  it("Clear and Rainy Day wait while an activity is being added", async () => {
    const element = await render(draft(WITH_SWIM, SWIM_ROWS));
    addActivity.mockReturnValueOnce(new Promise(() => {}));
    const row = (id) => q(element, `[data-id="${id}"]`);
    expect(row("clear-week").disabled).toBe(false);
    expect(row("rainy-day").disabled).toBe(false);
    await typeIn(element, "0-2", "Archery");
    expect(row("clear-week").disabled).toBe(true);
    expect(row("clear-day").disabled).toBe(true);
    expect(row("rainy-day").disabled).toBe(true);
  });

  it("a waiting picker pressed says why, by click and by key", async () => {
    const element = await render();
    saveSlots.mockReturnValue(new Promise(() => {}));
    await typeIn(element, "0-1", "swim");
    const live = () => q(element, '[data-id="announce"]').textContent.trim();
    for (const act of [
      (button) => button.click(),
      (button) =>
        button.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown" }))
    ]) {
      element.shadowRoot.querySelector("c-week-editor").announce("Placed.");
      act(word(element, "week"));
    }
    await flush();
    expect(live()).toBe(WHY);
  });

  it("the week deleted in Setup with edits queued: the edit never sent and the one that failed are both said", async () => {
    const element = await render();
    const told = [];
    element.addEventListener("leftproblem", (e) => told.push(e.detail.message));
    const save = later();
    saveSlots.mockReturnValueOnce(save.promise);
    await typeIn(element, "0-1", "swim");
    await typeIn(element, "0-2", "soccer");
    getDraft.mockResolvedValue(other("d2"));
    element.setup = nsRecord({ ...SETUP, weeks: [SETUP.weeks[1]] });
    await flush();
    save.fail({ body: { message: "This week was deleted." } });
    await flush();
    expect(sentTo()).toEqual(["d1"]);
    expect(told).toHaveLength(2);
    expect(told[0]).toBe(
      "In Main, Week 1: 1 change wasn't sent. Make it again if it is still needed."
    );
    expect(told[1]).toMatch(
      /^In Main, Week 1: Your change wasn't saved: .*This week was deleted\./
    );
    expect(error(element)).toBeNull();
    expectFree(element);
  });
});
