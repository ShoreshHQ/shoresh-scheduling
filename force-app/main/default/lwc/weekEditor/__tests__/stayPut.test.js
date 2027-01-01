// CORE-6.40, the second guard: the screens hold their pickers while the editor is at work, but if
// another schedule is shown in spite of that, nothing begun on the first is done to the second, and
// what became of it is said naming the first. Synthetic data only.
import { createElement } from "lwc";
import WeekEditor from "c/weekEditor";
import addToManualBuild from "@salesforce/apex/ManualBuildController.addActivity";
import { buildTerms } from "c/terms";
import { nsRecord } from "test-support/namespace";
import { flush } from "test-support/flush";
import { WITH_SOCCER, WITH_SWIM, draft, schedule } from "./data/draftFixture";

const SWIM_ROWS = ["1,2,", "1,,"];
const ARCHERY = {
  id: "a9",
  name: "Archery",
  length: 1,
  notFor: [],
  minPerWeek: 0,
  maxPerWeek: null,
  created: true
};

function later() {
  const held = {};
  held.promise = new Promise((resolve, reject) => {
    Object.assign(held, { answer: resolve, fail: reject });
  });
  return held;
}
const saved = (items, rows, conflicts = []) => ({
  status: "saved",
  conflicts,
  schedule: schedule(items, rows)
});

async function render(props, week = draft()) {
  const element = createElement("c-week-editor", { is: WeekEditor });
  Object.assign(element, {
    terms: buildTerms([]),
    setup: nsRecord({ activities: [], locations: [] }),
    weekName: "Week 1",
    programName: "Main",
    saveRuns: jest.fn(() => new Promise(() => {})),
    ...props
  });
  const heard = { errors: [], reloads: 0, held: [] };
  element.addEventListener("leftproblem", (e) =>
    heard.errors.push(e.detail.message)
  );
  element.addEventListener("reload", () => (heard.reloads += 1));
  element.addEventListener("statechange", (e) =>
    heard.held.push(e.detail.held)
  );
  document.body.appendChild(element);
  element.show(week, true);
  await flush();
  return { element, heard };
}
const q = (element, selector) => element.shadowRoot.querySelector(selector);
const cell = (element, key) =>
  q(element, '[data-id="edit-grid"]').shadowRoot.querySelector(
    `[data-cell="${key}"]`
  );
const cellText = (element, key) =>
  cell(element, key).querySelector(".cell-name").textContent;
async function press(target, key) {
  target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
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
/** Week 2 opens over the one shown, without asking the editor. */
async function forceWeekTwo(element) {
  const week = draft(WITH_SWIM, SWIM_ROWS);
  week.schedule = { ...week.schedule, schedule: { id: "d2" } };
  element.clear();
  element.weekName = "Week 2";
  element.show(week, true);
  await flush();
}
/** Soccer, outdoors, on Monday with Gym games as its rain plan. */
function rainyWeek() {
  const gym = { kind: "A", id: "a4", name: "Gym games", gone: false };
  const week = draft([...WITH_SOCCER, gym], ["1,2,", "1,,"]);
  const records = nsRecord({
    activities: [
      {
        Id: "a3",
        Name: "Soccer",
        Outdoor__c: true,
        RainPlan__c: "a4",
        NoGroupLimit__c: true
      },
      { Id: "a4", Name: "Gym games", NoGroupLimit__c: true }
    ]
  });
  return {
    ...week,
    activityRecords: records.activities,
    locationRecords: [],
    groupRecords: [],
    fixedActivityRecords: [],
    recurringActivityRecords: [],
    otherPrograms: []
  };
}
const spoken = (heard) => heard.errors;
async function clearWeek(element) {
  element.runClear({
    kind: "clear",
    dates: ["2026-06-29", "2026-06-30"],
    name: "Week 1",
    inWeek: true
  });
  await flush();
  q(element, "c-ask").dispatchEvent(
    new CustomEvent("answer", { detail: { yes: true } })
  );
  await flush();
}

describe("CORE-6.40: work begun on one schedule never lands on another", () => {
  afterEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
  });

  it("a Clear whose safety copy comes back late clears nothing, and says so", async () => {
    const copy = later();
    const { element, heard } = await render(
      { rainyWith: () => copy.promise },
      draft(WITH_SWIM, SWIM_ROWS)
    );
    await clearWeek(element);
    await forceWeekTwo(element);
    copy.answer("v1");
    await flush();
    expect(element.saveRuns).not.toHaveBeenCalled();
    expect(cellText(element, "0-1")).toBe("Swim");
    expect(spoken(heard)).toEqual([
      "In Week 1: Week 1 wasn't cleared: that schedule was no longer open."
    ]);
  });

  it("a rainy day whose safety copy comes back late changes nothing, and says so", async () => {
    const copy = later();
    const { element, heard } = await render(
      { rainyWith: () => copy.promise },
      rainyWeek()
    );
    q(element, '[data-id="rainy-day"]').click();
    await flush();
    q(element, '[data-id="rainy-day-2026-06-29"]').click();
    await flush();
    await forceWeekTwo(element);
    copy.answer("v1");
    await flush();
    expect(element.saveRuns).not.toHaveBeenCalled();
    expect(spoken(heard)).toEqual([
      "In Week 1: The rainy Monday wasn't applied: that schedule was no longer open."
    ]);
  });

  it.each([
    ["shown", true],
    ["still being read", false]
  ])(
    "an activity added late is not placed on the next week (%s), and is not told as unsure",
    async (when, shown) => {
      const adding = later();
      const { element, heard } = await render({
        addActivityWith: () => adding.promise
      });
      await typeIn(element, "0-1", "Archery");
      if (shown) {
        await forceWeekTwo(element);
      } else {
        element.clear();
      }
      adding.answer(ARCHERY);
      await flush();
      expect(element.saveRuns).not.toHaveBeenCalled();
      expect(spoken(heard)).toEqual([
        'In Week 1: "Archery" is on Activities but wasn\'t placed: that schedule was no longer open.'
      ]);
    }
  );

  /** Archery added and placed on Week 1, both answered. */
  async function withArchery(props) {
    const all = [...WITH_SWIM, { kind: "A", ...ARCHERY, gone: false }];
    const saveRuns = jest.fn(() =>
      Promise.resolve(saved(all, ["1,3,", "1,,"]))
    );
    const { element, heard } = await render({
      saveRuns,
      addActivityWith: () => Promise.resolve(ARCHERY),
      ...props
    });
    await typeIn(element, "0-1", "Archery");
    await flush();
    expect(cellText(element, "0-1")).toBe("Archery");
    return { element, heard, saveRuns };
  }

  it("the activity an Undo takes off is this week's, and not said as the next week's", async () => {
    const removing = later();
    const removeActivityWith = jest.fn(() => removing.promise);
    const { element } = await withArchery({ removeActivityWith });
    q(element, '[data-id="undo"]').click();
    await flush();
    expect(removeActivityWith).toHaveBeenCalledWith({
      scheduleId: "d1",
      activityId: "a9"
    });
    await forceWeekTwo(element);
    removing.answer(true);
    await flush();
    expect(q(element, '[data-id="notice"]').textContent).toBe(
      'In Week 1: "Archery" taken off Activities.'
    );
  });

  it("a Redo that adds the activity again late places nothing on the next week, and says so", async () => {
    const again = later();
    const addActivityWith = jest
      .fn()
      .mockResolvedValueOnce(ARCHERY)
      .mockReturnValueOnce(again.promise);
    const { element, heard, saveRuns } = await withArchery({
      addActivityWith,
      removeActivityWith: () => Promise.resolve(true)
    });
    q(element, '[data-id="undo"]').click();
    await flush();
    q(element, '[data-id="redo"]').click();
    await flush();
    expect(addActivityWith).toHaveBeenCalledTimes(2);
    const sends = saveRuns.mock.calls.length;
    await forceWeekTwo(element);
    again.answer({ ...ARCHERY, id: "a10" });
    await flush();
    expect(saveRuns).toHaveBeenCalledTimes(sends);
    expect(spoken(heard)).toEqual([
      'In Week 1: "Archery" was added again but not placed: that schedule was no longer open.'
    ]);
  });

  it("a special day taken off late is said as the first week's", async () => {
    const taking = later();
    const week = draft();
    const day = {
      dateValue: "2026-06-30",
      day: "Tuesday",
      specialDayId: "sd1",
      name: "Visiting Day",
      notes: "",
      plan: { ...week.schedule.days[1], problem: null }
    };
    const { element, heard } = await render(
      { takeOffWith: () => taking.promise },
      { ...week, specials: { days: [day] } }
    );
    q(element, '[data-id="day-pills"]').querySelectorAll("button")[1].click();
    await flush();
    q(element, '[data-id="take-off-special"]').click();
    await flush();
    await forceWeekTwo(element);
    taking.fail({ body: { message: "No access." } });
    await flush();
    expect(spoken(heard)).toEqual([
      "In Week 1: Visiting Day wasn't taken off Tuesday. No access."
    ]);
  });

  it("an event set up late is said as the first week's", async () => {
    const setting = later();
    const noted = { kind: "S", id: "", name: "Color War", gone: false };
    const { element } = await render(
      { setUpWith: () => setting.promise },
      draft([WITH_SWIM[0], noted], ["1,2,", "1,,"])
    );
    q(element, '[data-id="edit-grid"]').dispatchEvent(
      new CustomEvent("cellfocus", { detail: { key: "0-1" } })
    );
    await flush();
    q(element, '[data-id="set-up"]').click();
    await flush();
    await forceWeekTwo(element);
    setting.answer('"Color War" is set up as a special event.');
    await flush();
    expect(q(element, '[data-id="notice"]').textContent).toBe(
      'In Week 1: "Color War" is set up as a special event.'
    );
  });

  it("a late failure names its week, and draws and drops nothing on the next", async () => {
    const save = later();
    const { element, heard } = await render({ saveRuns: () => save.promise });
    await typeIn(element, "0-2", "soccer");
    await forceWeekTwo(element);
    save.fail({ body: { message: "Locked." } });
    await flush();
    expect(cellText(element, "0-1")).toBe("Swim");
    expect(spoken(heard)).toHaveLength(1);
    expect(spoken(heard)[0]).toMatch(/^In Week 1: Your change wasn't saved: /);
    expect(heard.reloads).toBe(0);
  });

  it("a late conflict is said as not made", async () => {
    const save = later();
    const { element, heard } = await render({ saveRuns: () => save.promise });
    await typeIn(element, "0-1", "swim");
    await forceWeekTwo(element);
    save.answer(saved(WITH_SOCCER, SWIM_ROWS, [0]));
    await flush();
    expect(q(element, '[data-id="conflict"]')).toBeNull();
    expect(spoken(heard)).toEqual([
      "In Week 1: Your change wasn't made. Someone else changed it first, and theirs was kept."
    ]);
  });

  it("edits never sent are counted and said, not sent to the next week", async () => {
    const save = later();
    const saveRuns = jest.fn(() => save.promise);
    const { element, heard } = await render({ saveRuns });
    await typeIn(element, "0-1", "swim");
    await typeIn(element, "0-2", "soccer");
    await forceWeekTwo(element);
    save.answer(saved(WITH_SWIM, SWIM_ROWS));
    await flush();
    expect(saveRuns).toHaveBeenCalledTimes(1);
    expect(spoken(heard)).toEqual([
      "In Week 1: 1 change wasn't sent. Make it again if it is still needed."
    ]);
  });

  it("back on its own week before the save ended: the week is asked for again", async () => {
    const save = later();
    const { element, heard } = await render({ saveRuns: () => save.promise });
    await typeIn(element, "0-1", "swim");
    await forceWeekTwo(element);
    element.clear();
    element.weekName = "Week 1";
    element.show(draft(), true);
    await flush();
    save.answer(saved(WITH_SWIM, SWIM_ROWS));
    await flush();
    expect(heard.reloads).toBe(1);
  });
});

describe("CORE-6.40: leaving when asked", () => {
  afterEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
  });

  it("an open question keeps theirs, says its cell, and sends the edit behind it", async () => {
    const first = later();
    const second = later();
    const saveRuns = jest
      .fn()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const { element, heard } = await render({ saveRuns });
    await typeIn(element, "0-1", "swim");
    await typeIn(element, "0-2", "soccer");
    first.answer(saved(WITH_SOCCER, SWIM_ROWS, [0]));
    await flush();
    expect(q(element, '[data-id="conflict"]')).not.toBeNull();
    element.leave();
    await flush();
    expect(q(element, '[data-id="conflict"]')).toBeNull();
    expect(saveRuns).toHaveBeenCalledTimes(2);
    expect(element.held).toBe(true);
    second.answer(saved(WITH_SOCCER, SWIM_ROWS));
    await flush();
    expect(element.held).toBe(false);
    // Said before it let go, and not taken away by the save after it.
    expect(heard.errors[heard.errors.length - 1]).toMatch(
      /^In Week 1: Your change to .*Period 2.* wasn't made\. Someone else changed it first, and theirs was kept\.$/
    );
  });

  it("asked back before it was left, a question is asked again as ever", async () => {
    const save = later();
    const { element } = await render({ saveRuns: () => save.promise });
    await typeIn(element, "0-1", "swim");
    element.leave();
    element.stay();
    save.answer(saved(WITH_SOCCER, SWIM_ROWS, [0]));
    await flush();
    expect(q(element, '[data-id="conflict"]')).not.toBeNull();
    expect(element.held).toBe(true);
  });

  it.each([
    ["an activity being taken off by Undo", "undo"],
    ["an activity being added again by Redo", "redo"]
  ])("is held for %s, and let go when that fails", async (what, step) => {
    const wait = later();
    const all = [...WITH_SWIM, { kind: "A", ...ARCHERY, gone: false }];
    const undoing = step === "undo";
    const { element, heard } = await render({
      saveRuns: () => Promise.resolve(saved(all, ["1,3,", "1,,"])),
      addActivityWith: jest
        .fn()
        .mockResolvedValueOnce(ARCHERY)
        .mockReturnValueOnce(wait.promise),
      removeActivityWith: () => (undoing ? wait.promise : Promise.resolve(true))
    });
    await typeIn(element, "0-1", "Archery");
    q(element, '[data-id="undo"]').click();
    await flush();
    q(element, `[data-id="${step}"]`).click();
    await flush();
    expect(element.held).toBe(true);
    expect(heard.held[heard.held.length - 1]).toBe(true);
    wait.fail({ body: { message: "No access." } });
    await flush();
    expect(element.held).toBe(false);
    expect(heard.held[heard.held.length - 1]).toBe(false);
  });

  it.each([
    ["Use Yours", "use-yours", false],
    ["Use Yours on a Clear", "use-yours", true],
    ["Keep Theirs on a Clear, its rest still made", "keep-theirs", true]
  ])(
    "%s is held from the question to the end of its save",
    async (what, answer, tool) => {
      // 2 is Swim and 3 Soccer: someone else changes one cell of the Monday that is cleared.
      const both = [...WITH_SWIM, WITH_SOCCER[1]];
      const second = later();
      const saveRuns = jest
        .fn()
        .mockResolvedValueOnce(
          tool
            ? saved(both, ["1,2,", "1,3,"], [0])
            : saved(WITH_SOCCER, SWIM_ROWS, [0])
        )
        .mockReturnValueOnce(second.promise);
      const { element, heard } = await render(
        { saveRuns, rainyWith: () => Promise.resolve("v1") },
        tool ? draft(both, ["1,2,", "1,2,"]) : draft()
      );
      if (tool) {
        element.runClear({
          kind: "clear",
          dates: ["2026-06-29"],
          name: "Monday",
          inWeek: true
        });
        await flush();
        q(element, "c-ask").dispatchEvent(
          new CustomEvent("answer", { detail: { yes: true } })
        );
        await flush();
      } else {
        await typeIn(element, "0-1", "swim");
      }
      expect(q(element, '[data-id="conflict"]')).not.toBeNull();
      heard.held.length = 0;
      q(element, `[data-id="${answer}"]`).click();
      await flush();
      expect(saveRuns).toHaveBeenCalledTimes(2);
      expect(heard.held.length).toBeGreaterThan(0);
      expect(heard.held).not.toContain(false);
      second.answer(saved(WITH_SOCCER, ["1,,", "1,,"]));
      await flush();
      expect(heard.held[heard.held.length - 1]).toBe(false);
    }
  );
});

// The online app's door answers so when the add was kept and couldn't be read back (CORE-6.25):
// the activity is there, and its answer is what a read add answers.
const addedUnshown = () =>
  Promise.reject({
    doneUnshown: true,
    cause: new Error("The read failed."),
    answer: ARCHERY
  });

describe("CORE-6.25: an add done but not read back is placed all the same", () => {
  afterEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
    jest.resetAllMocks();
  });

  it("Manual Build's add: placed in the cell, and Undo takes it off", async () => {
    addToManualBuild.mockImplementation(addedUnshown);
    const all = [...WITH_SWIM, { kind: "A", ...ARCHERY, gone: false }];
    const saveRuns = jest.fn(() =>
      Promise.resolve(saved(all, ["1,3,", "1,,"]))
    );
    const removeActivityWith = jest.fn(() => Promise.resolve(true));
    const { element } = await render({ saveRuns, removeActivityWith });
    await typeIn(element, "0-1", "Archery");
    await flush();
    expect(saveRuns).toHaveBeenCalledTimes(1);
    expect(cellText(element, "0-1")).toBe("Archery");
    q(element, '[data-id="undo"]').click();
    await flush();
    expect(removeActivityWith).toHaveBeenCalledWith({
      scheduleId: "d1",
      activityId: "a9"
    });
  });
});
