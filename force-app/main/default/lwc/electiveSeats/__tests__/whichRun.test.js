// The seats on screen, and every button that acts on them, are the week's that is named there: while
// another week, schedule or version is read, and when it can't be (ELECT-5.11, ELECT-5.12).
import { createElement } from "lwc";
import ElectiveSeats from "c/electiveSeats";
import seatsSetup from "@salesforce/apex/ElectiveSeatsController.seatsSetup";
import openRun from "@salesforce/apex/ElectiveSeatsController.openRun";
import changeSeat from "@salesforce/apex/ElectiveSeatsController.changeSeat";
import assignSeats from "@salesforce/apex/ElectiveSeatsController.assignSeats";
import finalizeRun from "@salesforce/apex/ElectiveSeatsController.finalizeRun";
import startNewVersion from "@salesforce/apex/ElectiveSeatsController.startNewVersion";
import clearPicture from "@salesforce/apex/ElectiveSeatsController.clearPicture";
import clearElectives from "@salesforce/apex/ElectiveSeatsController.clearElectives";
import { buildTerms } from "c/terms";
import { nsRecord } from "test-support/namespace";
import { savesTold } from "test-support/saves-told";
import { flush } from "test-support/flush";
import { assignedView, runView } from "./data/run";

const schedule = (Id, Week__c) => ({
  Id,
  Week__c,
  Program__c: "p1",
  Status__c: "Draft",
  Origin__c: "Manual"
});
const SETUP = {
  season: { Id: "se1", Name: "Summer 2027", Camp__c: "ca1" },
  weeks: [
    { Id: "w1", Name: "Week 1" },
    { Id: "w2", Name: "Week 2" }
  ],
  programs: [{ program: { Id: "p1", Name: "Main" }, divisions: [] }],
  schedules: [schedule("s1", "w1"), schedule("s2", "w2")],
  electives: {
    sets: [{ Id: "e1", Name: "Chugim" }],
    offerings: [],
    linkedChoices: []
  },
  labels: []
};
const ONE = runView().run;
const TWO = {
  ...ONE,
  id: "r2",
  name: "Chugim · Week 2",
  weekId: "w2",
  scheduleId: "s2"
};
const WEEK_TWO = runView({ run: TWO });
const WEEK_TWO_ASSIGNED = assignedView({ run: TWO });
/** Week 1's draft, made from its final seats. */
const FINAL_ONE = { ...ONE, id: "r0", status: "Final" };

const $ = (element, selector) => element.shadowRoot.querySelector(selector);
/** The week named, its seats, the green button's word, what can be done, and what is said. */
const look = (element) => ({
  week: $(element, 'c-rail-picker[data-id="week"]')?.value,
  cells: element.shadowRoot.querySelectorAll("button[data-cell]").length,
  green: $(element, '[data-id="primary"]')?.label ?? null,
  acts: [
    "finalize",
    "assign-again",
    "clear-open",
    "edit-menu",
    "new-version",
    "download",
    "download-print"
  ].filter((id) => $(element, `[data-id="${id}"]`)),
  error: $(element, '[data-id="error"]')?.textContent ?? null
});
const WEEK_ONE_SHOWN = {
  week: "w1",
  cells: 6,
  green: "Finalize",
  acts: ["finalize", "assign-again", "clear-open", "edit-menu"],
  error: null
};
const NOTHING_SHOWN = {
  week: "w2",
  cells: 0,
  green: null,
  acts: [],
  error: null
};
const held = (mock) => {
  const answer = {};
  mock.mockReturnValueOnce(
    new Promise((resolve, reject) => Object.assign(answer, { resolve, reject }))
  );
  return answer;
};
async function start({
  runs = [ONE, TWO],
  opening = { weekId: "w1", setId: "e1" }
} = {}) {
  if (!seatsSetup.getMockImplementation()) {
    seatsSetup.mockResolvedValue({ runs });
  }
  openRun.mockResolvedValue(assignedView());
  const element = createElement("c-elective-seats", { is: ElectiveSeats });
  element.terms = buildTerms([]);
  element.opening = opening;
  element.setup = nsRecord(SETUP);
  document.body.appendChild(element);
  await flush();
  return element;
}
/** The season read again, as coming to the screen does. */
async function readAgain(element, setup = SETUP) {
  element.setup = nsRecord({ ...setup });
  await flush();
}
const opened = () => openRun.mock.calls.map(([{ runId }]) => runId);
async function pickWeekTwo(element) {
  $(element, 'c-rail-picker[data-id="week"]').dispatchEvent(
    new CustomEvent("change", { detail: { value: "w2" } })
  );
  await flush();
}
async function choose(element, id, value) {
  $(element, `c-rail-pop[data-id="${id}"]`).dispatchEvent(
    new CustomEvent("select", { detail: { value } })
  );
  await flush();
}

/** The next look at a save that goes on in the background. */
async function nextLook() {
  jest.advanceTimersByTime(3000);
  await flush();
}
const FINAL = { ...ONE, status: "Final" };
const IN_PARTS = { save: { done: 1, total: 9 } };

afterEach(() => {
  jest.useRealTimers();
  while (document.body.firstChild)
    document.body.removeChild(document.body.firstChild);
  jest.resetAllMocks();
});

it("ELECT-5.12: Week 1's seats, and every button for them, go as Week 2 is picked, before it is read", async () => {
  const element = await start();
  expect(look(element)).toEqual(WEEK_ONE_SHOWN);
  const weekTwo = held(openRun);
  const picker = $(element, 'c-rail-picker[data-id="week"]');
  await pickWeekTwo(element);
  expect(look(element)).toEqual(NOTHING_SHOWN);
  // The picker they chose from stays, and nothing moves the cursor off it.
  expect($(element, 'c-rail-picker[data-id="week"]')).toBe(picker);
  weekTwo.resolve(assignedView({ run: TWO }));
  await flush();
  expect(look(element)).toEqual({ ...WEEK_ONE_SHOWN, week: "w2" });
  finalizeRun.mockRejectedValue({ body: { message: "No." } });
  await choose(element, "primary", "finalize");
  expect(finalizeRun).toHaveBeenCalledWith({ runId: "r2", revision: 2 });
});

it("ELECT-5.11, ELECT-5.12: they stay off when Week 2 can't be read, which is said", async () => {
  const element = await start();
  openRun.mockRejectedValue({ body: { message: "No." } });
  await pickWeekTwo(element);
  expect(look(element)).toEqual({
    ...NOTHING_SHOWN,
    error: "Couldn't open these elective seats. No."
  });
});

it("ELECT-5.12: Undo's keys change nothing of Week 1 while Week 2 is read", async () => {
  const element = await start();
  changeSeat.mockResolvedValue(assignedView({ revision: 3 }));
  $(element, "button[data-cell]").click();
  await flush();
  $(element, "c-elective-time").dispatchEvent(
    new CustomEvent("lock", { detail: { camperId: "c1", locked: true } })
  );
  await flush();
  expect(changeSeat).toHaveBeenCalledTimes(1);
  held(openRun);
  await pickWeekTwo(element);
  $(element, '[data-id="seats"]').dispatchEvent(
    new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true })
  );
  await flush();
  expect(changeSeat).toHaveBeenCalledTimes(1);
});

it("a stopped save of final seats offers no Assign Again: they can't be assigned", async () => {
  openRun.mockResolvedValueOnce(
    assignedView({
      run: { ...ONE, status: "Final" },
      save: { done: 6, total: 8, problem: "It broke." }
    })
  );
  const element = await start();
  expect(look(element).error).toBe("Saving stopped after 6 of 8. It broke.");
  expect($(element, '[data-id="error-action"]')).toBeNull();
});

it("ELECT-5.12: Clear, open on Week 1, closes when Week 2 is opened, so it never clears a week not named", async () => {
  const element = await start();
  clearPicture.mockResolvedValue({ stamp: "s", weeks: [] });
  await choose(element, "build-menu", "clear");
  expect($(element, '[data-id="clear-go"]')).not.toBeNull();
  held(openRun);
  element.openWeek("w2", "e1");
  await flush();
  expect($(element, '[data-id="clear-go"]')).toBeNull();
  expect(look(element)).toEqual(NOTHING_SHOWN);
});

describe("a Clear that is being sent", () => {
  const week = (weekId, name) => ({
    ...{ weekId, name, runs: 1, campers: 3, campersOnlyHere: 3 },
    ...{ choices: 3, seats: 3, lastFinalized: "2027-07-09", working: [] }
  });
  const clearHeading = (element) => $(element, '[data-id="clear-heading"]');
  /** Week 1's Clear, pressed and not answered yet. */
  async function clearing(before = () => {}) {
    const element = await start();
    await before(element);
    clearPicture.mockResolvedValue({
      ...{ stamp: "s", campers: 6 },
      weeks: [week("w1", "Week 1"), week("w2", "Week 2")]
    });
    await choose(element, "build-menu", "clear");
    $(element, 'button[data-scope="w1"]').click();
    await flush();
    const answer = held(clearElectives);
    $(element, '[data-id="clear-go"]').click();
    await flush();
    expect(clearElectives).toHaveBeenCalledTimes(1);
    return { element, answer };
  }

  it("CORE-6.25: refused after Cancel, it is said on the seats screen", async () => {
    const { element, answer } = await clearing();
    $(element, '[data-id="clear-cancel"]').click();
    await flush();
    expect(clearHeading(element)).toBeNull();
    answer.reject({ body: { message: "Something changed." } });
    await flush();
    expect(clearHeading(element)).toBeNull();
    expect(look(element).error).toBe("Nothing was cleared. Something changed.");
    // Clear, opened again, starts anew.
    await choose(element, "build-menu", "clear");
    expect($(element, '[data-id="clear-error"]')).toBeNull();
  });

  it("CORE-6.25: with no answer after Cancel, it says it can't tell whether they were cleared", async () => {
    const { element, answer } = await clearing();
    $(element, '[data-id="clear-cancel"]').click();
    await flush();
    jest.spyOn(console, "error").mockImplementation(() => {});
    answer.reject({ body: { message: "Disconnected or Canceled" } });
    await flush();
    console.error.mockRestore();
    expect(look(element).error).toMatch(
      /^Shoresh can't tell whether these seats were cleared\./
    );
  });

  it("a message in another's place takes that one's Assign Again with it", async () => {
    finalizeRun.mockRejectedValueOnce({
      body: { message: "Schedule changed. Assign Again first." }
    });
    const { element, answer } = await clearing((screen) =>
      choose(screen, "primary", "finalize")
    );
    $(element, '[data-id="clear-cancel"]').click();
    await flush();
    expect($(element, '[data-id="error-action"]')).not.toBeNull();
    answer.reject({ body: { message: "Something changed." } });
    await flush();
    expect(look(element).error).toBe("Nothing was cleared. Something changed.");
    expect($(element, '[data-id="error-action"]')).toBeNull();
  });

  const isOnHeading = ({ shadowRoot }) =>
    !!shadowRoot.activeElement?.hasAttribute("data-heading");

  it("Cancel takes the cursor to the heading, as the menus are held; done, one on a seat that went goes there too", async () => {
    const { element, answer } = await clearing();
    $(element, '[data-id="clear-cancel"]').click();
    await flush();
    expect(isOnHeading(element)).toBe(true);
    $(element, "button[data-cell]").focus();
    expect(isOnHeading(element)).toBe(false);
    seatsSetup.mockResolvedValue({ runs: [TWO] });
    answer.resolve({ campers: 3 });
    await flush();
    await flush();
    expect(look(element).cells).toBe(0);
    expect(isOnHeading(element)).toBe(true);
  });

  it("ELECT-5.12: Roots opens Week 2 meanwhile: the screen shows it, and says there how Week 1's Clear ended", async () => {
    const { element, answer } = await clearing();
    openRun.mockResolvedValue(WEEK_TWO_ASSIGNED);
    element.openWeek("w2", "e1");
    await flush();
    expect(look(element).week).toBe("w2");
    expect(clearHeading(element)).toBeNull();
    answer.reject({ body: { message: "Something changed." } });
    await flush();
    expect(look(element)).toMatchObject({
      week: "w2",
      cells: 6,
      error: "Week 1: Nothing was cleared. Something changed."
    });
  });

  it("ELECT-5.12: done while Week 2 is open, Week 2's seats stay, and it is said by Week 1's name", async () => {
    const { element, answer } = await clearing();
    openRun.mockResolvedValue(WEEK_TWO_ASSIGNED);
    element.openWeek("w2", "e1");
    await flush();
    const shown = look(element);
    expect(shown).toMatchObject({ week: "w2", cells: 6 });
    const cell = $(element, "button[data-cell]");
    cell.focus();
    seatsSetup.mockResolvedValue({ runs: [TWO] });
    answer.resolve({ campers: 3 });
    await flush();
    await flush();
    expect(look(element)).toEqual(shown);
    expect(element.shadowRoot.activeElement === cell).toBe(true);
    expect($(element, '[data-id="status"]').textContent).toBe(
      "Week 1: Cleared these seats and 3 campers."
    );
  });

  it("Week 1, deleted in another tab while its Clear is open, stops nothing", async () => {
    const { element, answer } = await clearing();
    held(seatsSetup);
    element.setup = nsRecord({
      ...{ ...SETUP, weeks: SETUP.weeks.slice(1) },
      schedules: SETUP.schedules.slice(1)
    });
    await flush();
    expect(clearHeading(element)).not.toBeNull();
    answer.reject({ body: { message: "Something changed." } });
    await flush();
    expect($(element, '[data-id="clear-error"]').textContent).toBe(
      "Nothing was cleared. Something changed."
    );
  });

  describe("a large one, going on in the background", () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());
    const GOING = { done: 0, total: 9000 };
    // The progress is the week's own (ELECT-5.17), as the season's summary too.
    const picture = (save, weeks = [week("w1", "Week 1")]) => ({
      ...{ stamp: "t", campers: 3, ...(save && { save }) },
      weeks: weeks.map((one) => {
        return save && one.weekId === "w1" ? { ...one, save } : one;
      })
    });
    const STOPPED = picture({
      ...{ ...GOING, done: 4500, problem: "Try again in a moment." }
    });
    const WHY = "Clearing stopped after 4,500 of 9,000. Try again in a moment.";
    const status = (element) => $(element, '[data-id="status"]').textContent;
    const tick = async () => {
      jest.advanceTimersByTime(3000);
      await flush();
      await flush();
    };
    const cancels = async (element) => {
      $(element, '[data-id="clear-cancel"]').click();
      await flush();
      await flush();
    };
    const opensWeekTwo = async (element, view = WEEK_TWO_ASSIGNED) => {
      openRun.mockResolvedValue(view);
      element.openWeek("w2", "e1");
      await flush();
      await flush();
    };
    /** Week 1's, answered as going on; its seats, read again, are held by it. */
    async function goingOn() {
      const { element, answer } = await clearing();
      openRun.mockResolvedValue(assignedView({ save: GOING }));
      clearPicture.mockResolvedValue(picture({ ...GOING, done: 4500 }));
      answer.resolve({ campers: 3, picture: picture(GOING) });
      await flush();
      return element;
    }
    /** The next read of it finds it so. */
    async function ends(element, isDone) {
      // Done, its campers are gone too: how many went is counted from what is left.
      clearPicture.mockResolvedValue(
        isDone ? { ...picture(null, []), campers: 0 } : STOPPED
      );
      seatsSetup.mockResolvedValue({ runs: isDone ? [TWO] : [ONE, TWO] });
      await tick();
    }

    it.each([true, false])(
      "left by Cancel, its seats wait for it, and how it ended is said once (done: %s)",
      async (isDone) => {
        const element = await goingOn();
        await cancels(element);
        expect(clearHeading(element)).toBeNull();
        // Read again: what is on screen is being cleared, and any save of it would be refused.
        expect($(element, '[data-id="primary"]')).toMatchObject({
          ...{ label: "Saving 0 of 9,000", disabled: true }
        });
        expect(isOnHeading(element)).toBe(true);
        await tick();
        expect(look(element)).toMatchObject({
          ...{ green: "Saving 4,500 of 9,000", error: null }
        });
        openRun.mockResolvedValue(
          assignedView({ run: { ...ONE, status: "Final" }, save: STOPPED.save })
        );
        const cell = $(element, "button[data-cell]");
        cell.focus();
        await ends(element, isDone);
        expect(look(element)).toMatchObject(
          isDone
            ? { cells: 0, error: null }
            : { cells: 6, error: WHY, green: "Final" }
        );
        expect(status(element)).toBe(
          isDone ? "Cleared these seats and 3 campers." : ""
        );
        // The seat it was on was taken off to be read again.
        expect(isOnHeading(element)).toBe(true);
        const reads = clearPicture.mock.calls.length;
        await tick();
        expect(clearPicture).toHaveBeenCalledTimes(reads);
      }
    );

    it.each([true, false])(
      "ELECT-5.12: left for Week 2, that week is free at once and stays as it is, and how it ended is said by Week 1's name (done: %s)",
      async (isDone) => {
        const element = await goingOn();
        await opensWeekTwo(element);
        const shown = look(element);
        expect(shown).toMatchObject({
          week: "w2",
          cells: 6,
          green: "Finalize"
        });
        expect($(element, '[data-id="primary"]').disabled).toBeFalsy();
        // An elective opened there stays open.
        $(element, "button[data-cell]").click();
        await tick();
        await ends(element, isDone);
        expect(look(element)).toEqual(shown);
        // Said in the open elective, as anything is while one is open.
        expect($(element, "c-elective-time")).toMatchObject(
          isDone
            ? {
                said: "Week 1: Cleared these seats and 3 campers.",
                error: null
              }
            : { said: "", error: `Week 1: ${WHY}` }
        );
        // Done, its seats are no longer among the season's.
        openRun.mockClear();
        element.openWeek("w1", "e1");
        await flush();
        expect(opened()).toEqual(isDone ? [] : ["r1"]);
      }
    );

    it("left before it is answered, it is followed all the same", async () => {
      const { element, answer } = await clearing();
      await cancels(element);
      answer.resolve({ campers: 3, picture: picture(GOING) });
      await flush();
      await ends(element, false);
      expect(look(element).error).toBe(WHY);
    });

    it("Week 1 opened again meanwhile waits for it, and Week 2's own save shows only its own count", async () => {
      const element = await goingOn();
      await opensWeekTwo(
        element,
        assignedView({ run: TWO, save: { done: 7, total: 12000 } })
      );
      expect(look(element).green).toBe("Saving 7 of 12,000");
      await tick();
      expect(look(element).green).toBe("Saving 7 of 12,000");
      openRun.mockResolvedValue(assignedView({ save: GOING }));
      element.openWeek("w1", "e1");
      await flush();
      await tick();
      expect($(element, '[data-id="primary"]')).toMatchObject({
        ...{ label: "Saving 4,500 of 9,000", disabled: true }
      });
    });

    it("Clear opened again on Week 2 stays open, drawn again, and says there how Week 1's ended", async () => {
      const element = await goingOn();
      await opensWeekTwo(element);
      await choose(element, "build-menu", "clear");
      expect($(element, '[data-id="clear-go"]').textContent.trim()).toBe(
        "Clear"
      );
      const again = clearPicture.mock.calls.length;
      clearPicture.mockResolvedValueOnce(STOPPED);
      clearPicture.mockResolvedValue(picture(null));
      await tick();
      expect(clearPicture).toHaveBeenCalledTimes(again + 2);
      expect($(element, '[data-id="clear-error"]').textContent).toBe(
        `Week 1: ${WHY}`
      );
    });

    it("the screen closed, it is read no more", async () => {
      const element = await goingOn();
      await cancels(element);
      document.body.removeChild(element);
      const reads = clearPicture.mock.calls.length;
      await tick();
      await tick();
      expect(clearPicture).toHaveBeenCalledTimes(reads);
    });

    it("CORE-6.25: lost track of after Cancel, it says it can't tell, and its seats wait no more", async () => {
      jest.spyOn(console, "error").mockImplementation(() => {});
      const element = await goingOn();
      await cancels(element);
      clearPicture.mockRejectedValue({
        body: { message: "Disconnected or Canceled" }
      });
      await tick();
      await tick();
      await tick();
      await tick();
      expect(look(element).error).toBeNull();
      await tick();
      console.error.mockRestore();
      expect(look(element).error).toMatch(/^Shoresh can't tell whether/);
      expect($(element, '[data-id="primary"]').disabled).toBeFalsy();
    });

    it("stopped after Cancel, it is still said when what is left can't be read", async () => {
      jest.spyOn(console, "error").mockImplementation(() => {});
      const element = await goingOn();
      await cancels(element);
      clearPicture.mockResolvedValue(STOPPED);
      seatsSetup.mockRejectedValue({ body: { message: "No." } });
      await tick();
      console.error.mockRestore();
      expect(look(element).error).toBe(WHY);
    });
  });

  it("ELECT-5.12: failed while Week 2 says something of its own, both are said, and Week 2's button stays", async () => {
    const { element, answer } = await clearing();
    openRun.mockResolvedValue(
      assignedView({
        run: TWO,
        save: { done: 6, total: 8, problem: "It broke." }
      })
    );
    element.openWeek("w2", "e1");
    await flush();
    answer.reject({ body: { message: "Something changed." } });
    await flush();
    expect(look(element).error).toBe(
      "Saving stopped after 6 of 8. It broke. Week 1: Nothing was cleared. Something changed."
    );
    expect($(element, '[data-id="error-action"]')).not.toBeNull();
  });

  it("a picture that couldn't be read, asked for by a Clear since closed, says nothing on this one", async () => {
    const element = await start();
    const first = held(clearPicture);
    await choose(element, "build-menu", "clear");
    $(element, '[data-id="clear-cancel"]').click();
    await flush();
    clearPicture.mockResolvedValue({ stamp: "new", campers: 3, weeks: [] });
    await choose(element, "build-menu", "clear");
    first.reject({ body: { message: "Gone." } });
    await flush();
    expect($(element, '[data-id="clear-error"]')).toBeNull();
  });

  it.each([
    ["refused", "reject", { body: { message: "Something changed." } }],
    ["done", "resolve", { campers: 3 }]
  ])(
    "setup taken away meanwhile: %s, it still says how it ended, and nothing stays held",
    async (_, how, what) => {
      const { element, answer } = await clearing();
      $(element, '[data-id="clear-cancel"]').click();
      await flush();
      element.setup = null;
      await flush();
      answer[how](what);
      await flush();
      await flush();
      const { textContent: status } = $(element, '[data-id="status"]');
      expect([look(element).error, status]).toEqual(
        how === "reject"
          ? ["Week 1: Nothing was cleared. Something changed.", ""]
          : [null, "Week 1: Cleared these seats and 3 campers."]
      );
      element.setup = nsRecord(SETUP);
      await flush();
      await flush();
      clearPicture.mockResolvedValue({ stamp: "u", weeks: [] });
      await choose(element, "build-menu", "clear");
      expect(clearHeading(element)).not.toBeNull();
    }
  );

  it("Week 1, deleted in another tab before Clear is pressed, is still the one asked about", async () => {
    const element = await start();
    clearPicture.mockResolvedValue({
      ...{ stamp: "s", campers: 3, weeks: [week("w1", "Week 1")] }
    });
    await choose(element, "build-menu", "clear");
    $(element, 'button[data-scope="w1"]').click();
    held(seatsSetup);
    element.setup = nsRecord({
      ...{ ...SETUP, weeks: SETUP.weeks.slice(1) },
      schedules: SETUP.schedules.slice(1)
    });
    await flush();
    clearElectives.mockRejectedValueOnce({
      body: { message: "Something changed." }
    });
    $(element, '[data-id="clear-go"]').click();
    await flush();
    const [[{ request }]] = clearElectives.mock.calls;
    expect(JSON.parse(request)).toMatchObject({ weekId: "w1", stamp: "s" });
    expect($(element, '[data-id="clear-error"]').textContent).toBe(
      "Nothing was cleared. Something changed."
    );
  });

  it("another season's picture, asked for by a Clear since closed, never takes this one's place", async () => {
    const element = await start();
    const first = held(clearPicture);
    await choose(element, "build-menu", "clear");
    $(element, '[data-id="clear-cancel"]').click();
    await flush();
    clearPicture.mockResolvedValue({
      ...{ stamp: "new", campers: 3, weeks: [week("w1", "Week 1")] }
    });
    await choose(element, "build-menu", "clear");
    first.resolve({ stamp: "old", campers: 0, weeks: [] });
    await flush();
    clearElectives.mockResolvedValue({ campers: 3 });
    $(element, '[data-id="clear-go"]').click();
    await flush();
    const [[{ request }]] = clearElectives.mock.calls;
    expect(JSON.parse(request).stamp).toBe("new");
  });
});

it("ELECT-5.12: seats just cleared stay gone when a read of them sent before is answered after", async () => {
  const element = await start({ runs: [ONE] });
  const week = {
    weekId: "w1",
    name: "Week 1",
    runs: 1,
    campers: 3,
    campersOnlyHere: 3,
    choices: 3,
    seats: 3
  };
  clearPicture.mockResolvedValue({ stamp: "s", campers: 3, weeks: [week] });
  await choose(element, "build-menu", "clear");
  const older = held(openRun);
  await readAgain(element);
  clearElectives.mockResolvedValue({ campers: 3 });
  held(seatsSetup);
  $(element, '[data-id="clear-go"]').click();
  await flush();
  expect(clearElectives).toHaveBeenCalledTimes(1);
  older.resolve(assignedView());
  await flush();
  expect(look(element)).toMatchObject({ cells: 0, acts: [], error: null });
});

it("ELECT-5.12: the same seats read again stay on screen meanwhile, and when they can't be", async () => {
  const element = await start();
  const again = held(openRun);
  await readAgain(element);
  expect(look(element)).toEqual(WEEK_ONE_SHOWN);
  again.reject({ body: { message: "No." } });
  await flush();
  expect(look(element)).toEqual({
    ...WEEK_ONE_SHOWN,
    error: "Couldn't open these elective seats. No."
  });
});

it("ELECT-5.11: another version that can't be read leaves the Versions menu, to go back or try again", async () => {
  const element = await start({ runs: [FINAL_ONE, ONE] });
  const menu = $(element, '[data-id="primary"]');
  openRun.mockRejectedValue({ body: { message: "No." } });
  await choose(element, "primary", "r0");
  expect(look(element)).toEqual({
    week: "w1",
    cells: 0,
    green: "Versions",
    acts: [],
    error: "Couldn't open these elective seats. No."
  });
  // The same button, so the cursor on it stays, named for what it holds.
  expect($(element, '[data-id="primary"]')).toBe(menu);
  expect(menu.alternativeText).toBe("Versions");
  openRun.mockClear();
  await choose(element, "primary", "r0");
  openRun.mockResolvedValue(assignedView());
  await choose(element, "primary", "r1");
  expect(opened()).toEqual(["r0", "r1"]);
  expect(look(element)).toEqual(WEEK_ONE_SHOWN);
});

const failsOnce = (mock, message) =>
  mock.mockRejectedValueOnce({ body: { message } });
const NOT_OPENED = "Couldn't open these elective seats. No.";
/** On Week 2's seats, which couldn't be read again. */
async function weekTwoNotReadAgain() {
  const element = await start({ opening: { weekId: "w2", setId: "e1" } });
  openRun.mockImplementation(({ runId }) =>
    Promise.resolve(assignedView(runId === "r2" ? { run: TWO } : {}))
  );
  await readAgain(element);
  const cell = $(element, "button[data-cell]");
  cell.focus();
  failsOnce(openRun, "No.");
  await readAgain(element);
  expect(look(element).error).toBe(NOT_OPENED);
  expect($(element, "button[data-cell]")).toBe(cell);
  return { element, cell };
}
/** Another tab deletes Week 2 with its seats, and the season is read again. */
async function weekTwoDeleted(element) {
  seatsSetup.mockResolvedValue({ runs: [ONE] });
  await readAgain(element, { ...SETUP, weeks: SETUP.weeks.slice(0, 1) });
}
/** The cursor on a button of the message (a real one takes it; the stand-in needs telling). */
function cursorOn(element, id) {
  const button = $(element, `[data-id="${id}"]`);
  button.tabIndex = 0;
  button.focus();
  expect(element.shadowRoot.activeElement).toBe(button);
}

it("ELECT-5.11: seats that couldn't be read again and were deleted since say nothing over the ones opened instead", async () => {
  const { element } = await weekTwoNotReadAgain();
  const weekOne = held(openRun);
  await weekTwoDeleted(element);
  // Gone at once: Week 1 is what is named now, though it is still being read.
  expect(look(element)).toMatchObject({ week: "w1", cells: 0, error: null });
  weekOne.resolve(assignedView());
  await flush();
  expect(look(element)).toEqual(WEEK_ONE_SHOWN);
});

it("ELECT-5.11: the season that couldn't be read says so only until it is", async () => {
  seatsSetup.mockResolvedValue({ runs: [ONE, TWO] });
  failsOnce(seatsSetup, "No.");
  const element = await start();
  expect(look(element).error).toBe("Couldn't open Elective Seats. No.");
  await readAgain(element);
  expect(look(element)).toEqual(WEEK_ONE_SHOWN);
});

it("ELECT-5.11: the same seats read again keep what is said of them until they are read, so it isn't said twice", async () => {
  const { element } = await weekTwoNotReadAgain();
  const said = $(element, '[data-id="error"]');
  const again = held(openRun);
  await readAgain(element);
  expect(look(element).error).toBe(NOT_OPENED);
  again.reject({ body: { message: "No." } });
  await flush();
  expect($(element, '[data-id="error"]')).toBe(said);
  expect(look(element).error).toBe(NOT_OPENED);
  await readAgain(element);
  expect(look(element)).toMatchObject({ week: "w2", cells: 6, error: null });
});

it("a message that goes by itself takes the cursor on its Close back to where it was", async () => {
  const { element, cell } = await weekTwoNotReadAgain();
  cursorOn(element, "error-close");
  await readAgain(element);
  expect(look(element).error).toBeNull();
  expect(element.shadowRoot.activeElement).toBe(cell);
});

it("a message that goes with the seats it was about takes the cursor on its Close to the heading", async () => {
  const { element } = await weekTwoNotReadAgain();
  cursorOn(element, "error-close");
  await weekTwoDeleted(element);
  expect(look(element)).toEqual(WEEK_ONE_SHOWN);
  expect(element.shadowRoot.activeElement).toBe($(element, "[data-heading]"));
});

it("ELECT-5.12: a read that fails takes the message before with its Assign Again, and the cursor there goes to Close", async () => {
  const element = await start();
  finalizeRun.mockRejectedValue({
    body: { message: "Schedule changed. Assign Again first." }
  });
  await choose(element, "primary", "finalize");
  cursorOn(element, "error-action");
  $(element, '[data-id="error-close"]').tabIndex = 0;
  failsOnce(openRun, "No.");
  await readAgain(element);
  expect(look(element).error).toBe(NOT_OPENED);
  expect($(element, '[data-id="error-action"]')).toBeNull();
  expect(element.shadowRoot.activeElement).toBe(
    $(element, '[data-id="error-close"]')
  );
});

it("ELECT-5.12: seats deleted in another tab take Assign Again with them, and the cursor there goes to Close", async () => {
  const element = await start({ opening: { weekId: "w2", setId: "e1" } });
  openRun.mockResolvedValue(assignedView({ run: TWO }));
  await readAgain(element);
  finalizeRun.mockRejectedValue({
    body: { message: "Schedule changed. Assign Again first." }
  });
  await choose(element, "primary", "finalize");
  const { error } = look(element);
  cursorOn(element, "error-action");
  $(element, '[data-id="error-close"]').tabIndex = 0;
  openRun.mockResolvedValue(assignedView());
  await weekTwoDeleted(element);
  expect(look(element)).toEqual({ ...WEEK_ONE_SHOWN, error });
  expect($(element, '[data-id="error-action"]')).toBeNull();
  expect(element.shadowRoot.activeElement).toBe(
    $(element, '[data-id="error-close"]')
  );
});

it("ELECT-5.11: what is said of a save that failed stays when the season is read again", async () => {
  const element = await start();
  // Said of a read first, then of the save: only the last is on screen.
  failsOnce(openRun, "No.");
  await readAgain(element);
  finalizeRun.mockRejectedValue({ body: { message: "Not now." } });
  await choose(element, "primary", "finalize");
  const { error } = look(element);
  expect(error).toContain("Not now.");
  await readAgain(element);
  expect(look(element)).toEqual({ ...WEEK_ONE_SHOWN, error });
});

it("ELECT-5.11: an older read of the season's runs that fails late says nothing", async () => {
  const element = await start();
  const older = held(seatsSetup);
  await readAgain(element);
  await readAgain(element);
  older.reject({ body: { message: "No." } });
  await flush();
  expect(look(element)).toEqual(WEEK_ONE_SHOWN);
});

it("ELECT-5.11: a week picked while the season's runs are read again still gets its new seats", async () => {
  const element = await start({ runs: [ONE] });
  const runs = held(seatsSetup);
  await readAgain(element);
  await pickWeekTwo(element);
  openRun.mockClear();
  openRun.mockResolvedValue(WEEK_TWO);
  runs.resolve({ runs: [ONE, TWO] });
  await flush();
  expect(opened()).toEqual(["r2"]);
  expect(look(element)).toMatchObject({ week: "w2", cells: 6 });
});

it("ELECT-5.11: a run opened from Roots before the season's runs are read is the one shown", async () => {
  const runs = held(seatsSetup);
  const element = await start({ opening: null });
  element.openWeek("w1", "e1", "s1", "r0");
  await flush();
  runs.resolve({ runs: [FINAL_ONE, ONE, TWO] });
  await flush();
  expect(opened()).toEqual(["r0"]);
  expect(look(element)).toMatchObject({ week: "w1", cells: 6 });
});

it("ELECT-5.12: the season read again leaves the person on the schedule they picked, not the one they came for", async () => {
  const setup = {
    ...SETUP,
    schedules: [...SETUP.schedules, schedule("s3", "w1")]
  };
  const element = await start({
    runs: [ONE],
    opening: { weekId: "w1", setId: "e1", scheduleId: "s1", runId: "r1" }
  });
  await readAgain(element, setup);
  const picker = () => $(element, 'c-rail-picker[data-id="schedule"]');
  picker().dispatchEvent(
    new CustomEvent("change", { detail: { value: "s3" } })
  );
  await flush();
  await readAgain(element, setup);
  expect(picker().value).toBe("s3");
  expect(look(element).cells).toBe(0);
});

it("ELECT-5.12: Change Seats while the season's runs are read again stays on its new draft", async () => {
  const final = { ...ONE, status: "Final" };
  const draft = { ...ONE, id: "r3", newVersionOf: "r1" };
  const element = await start({ runs: [final] });
  const older = held(seatsSetup);
  await readAgain(element);
  startNewVersion.mockResolvedValue(assignedView({ run: draft }));
  openRun.mockResolvedValue(assignedView({ run: draft }));
  seatsSetup.mockResolvedValue({ runs: [final, draft] });
  openRun.mockClear();
  await choose(element, "primary", "new");
  older.resolve({ runs: [final] });
  await flush();
  expect(opened()).toEqual(["r3"]);
  expect(look(element)).toEqual(WEEK_ONE_SHOWN);
});

it.each([
  ["answers", "resolve", assignedView({ run: { ...ONE, status: "Final" } })],
  ["fails", "reject", { body: { message: "No." } }]
])(
  "ELECT-5.12: the new draft stays when an earlier read of the final seats %s after it",
  async (_, how, answer) => {
    const final = { ...ONE, status: "Final" };
    const draft = { ...ONE, id: "r3", newVersionOf: "r1" };
    const element = await start({ runs: [final] });
    const older = held(openRun);
    await readAgain(element);
    startNewVersion.mockResolvedValue(assignedView({ run: draft }));
    seatsSetup.mockResolvedValue({ runs: [final, draft] });
    await choose(element, "primary", "new");
    older[how](answer);
    await flush();
    expect(look(element)).toEqual(WEEK_ONE_SHOWN);
  }
);

it.each([
  [
    "Assign",
    assignSeats,
    ["build-menu", "assign-again"],
    assignedView(IN_PARTS),
    assignedView({ revision: 7 })
  ],
  [
    "Finalize",
    finalizeRun,
    ["primary", "finalize"],
    assignedView({ run: FINAL, ...IN_PARTS }),
    assignedView({ run: FINAL })
  ]
])(
  "ELECT-5.12: the end of a large %s, seen once Week 2 is open, never puts Week 1's seats there",
  async (_, saves, button, started, ended) => {
    const element = await start();
    jest.useFakeTimers();
    saves.mockResolvedValue(started);
    await choose(element, ...button);
    const last = held(openRun);
    await nextLook();
    openRun.mockResolvedValue(assignedView({ run: TWO, revision: 5 }));
    element.openWeek("w2", "e1");
    await flush();
    last.resolve(ended);
    await flush();
    expect(look(element)).toEqual({ ...WEEK_ONE_SHOWN, week: "w2" });
    finalizeRun.mockReset().mockRejectedValue({ body: { message: "No." } });
    await choose(element, "primary", "finalize");
    expect(finalizeRun.mock.calls).toEqual([[{ runId: "r2", revision: 5 }]]);
  }
);

it("ELECT-5.12: the end of a save found under way never puts Week 1's seats on a Week 2 that can't be read", async () => {
  const element = await start();
  jest.useFakeTimers();
  openRun.mockResolvedValueOnce(assignedView(IN_PARTS));
  await readAgain(element);
  const last = held(openRun);
  await nextLook();
  openRun.mockRejectedValue({ body: { message: "No." } });
  element.openWeek("w2", "e1");
  await flush();
  last.resolve(assignedView({ revision: 7 }));
  await flush();
  expect(look(element)).toEqual({
    ...NOTHING_SHOWN,
    error: "Couldn't open these elective seats. No."
  });
});

it("ELECT-5.11: a read sent during a large Finalize that fails after its end says nothing over its seats", async () => {
  const element = await start();
  jest.useFakeTimers();
  finalizeRun.mockResolvedValue(assignedView({ run: FINAL, ...IN_PARTS }));
  await choose(element, "primary", "finalize");
  const older = held(openRun);
  await readAgain(element);
  openRun.mockResolvedValue(assignedView({ run: FINAL }));
  await nextLook();
  older.reject({ body: { message: "No." } });
  await flush();
  expect(look(element)).toMatchObject({ cells: 6, error: null });
});

it("ELECT-5.12: what is said about Week 1 while Week 2 is read is outside the busy part, so it is heard", async () => {
  const element = await start();
  const out = held(finalizeRun);
  await choose(element, "primary", "finalize");
  held(openRun);
  element.openWeek("w2", "e1");
  await flush();
  out.reject({ body: { message: "No." } });
  await flush();
  expect($(element, '[role="alert"]').textContent).toContain(
    "Chugim · Week 1: Not finalized."
  );
  expect($(element, '[aria-busy="true"]')).not.toBeNull();
  expect($(element, '[aria-busy="true"] [role="alert"]')).toBeNull();
});

it("the cursor stays on the board's cell as a message comes and goes, and on the week's picker while that week is read", async () => {
  const element = await start();
  const cell = $(element, "button[data-cell]");
  const picker = $(element, 'c-rail-picker[data-id="week"]');
  const focused = () => element.shadowRoot.activeElement;
  cell.focus();
  expect(focused()).toBe(cell);

  // The same seats read again: they stay, with what is said of the read that failed.
  const again = held(openRun);
  await readAgain(element);
  expect(focused()).toBe(cell);
  again.reject({ body: { message: "No." } });
  await flush();
  expect($(element, '[role="alert"]')).not.toBeNull();
  expect(focused()).toBe(cell);
  $(element, '[data-id="error-close"]').click();
  await flush();
  expect($(element, '[role="alert"]')).toBeNull();
  expect(focused()).toBe(cell);

  // Another week takes the board away; the picker it was chosen from stays, and keeps the cursor.
  picker.tabIndex = 0;
  picker.focus();
  const weekTwo = held(openRun);
  await pickWeekTwo(element);
  expect($(element, "button[data-cell]")).toBeNull();
  expect(focused()).toBe(picker);
  weekTwo.reject({ body: { message: "No." } });
  await flush();
  expect($(element, '[role="alert"]')).not.toBeNull();
  expect(focused()).toBe(picker);
});

it("ELECT-5.12: the work area says it is busy only while another week is read", async () => {
  const element = await start();
  const busy = () => $(element, '[data-id="work"]').getAttribute("aria-busy");
  expect(busy()).toBe("false");
  const weekTwo = held(openRun);
  await pickWeekTwo(element);
  expect(busy()).toBe("true");
  weekTwo.reject({ body: { message: "No." } });
  await flush();
  expect(busy()).toBe("false");
});

it.each([
  [
    "Assign",
    assignSeats,
    ["build-menu", "assign-again"],
    /: Seats weren't assigned\. Offline\.$/
  ],
  [
    "Finalize",
    finalizeRun,
    ["primary", "finalize"],
    /: Not finalized\. Offline\.$/
  ]
])(
  "CORE-6.39: %s on its way is told to the page, with what to say if this screen goes",
  async (_, saves, button, notDone) => {
    const element = await start();
    const told = savesTold(element);
    saves.mockReturnValueOnce(new Promise(() => {}));
    await choose(element, ...button);
    expect(told).toHaveLength(1);
    expect(told[0].failed({ body: { message: "Offline." } })).toMatch(notDone);
    expect(told[0].done(assignedView(IN_PARTS))).toMatch(
      /: still being saved\.$/
    );
  }
);

it("CORE-6.39: a seat changed is told to the page, with what to say if this screen goes", async () => {
  const element = await start();
  const told = savesTold(element);
  changeSeat.mockReturnValueOnce(new Promise(() => {}));
  $(element, "button[data-cell]").click();
  await flush();
  $(element, "c-elective-time").dispatchEvent(
    new CustomEvent("lock", { detail: { camperId: "c1", locked: true } })
  );
  await flush();
  expect(told[0].failed({ body: { message: "Offline." } })).toMatch(
    /: That Seats? wasn't changed\. Offline\.$/i
  );
});
