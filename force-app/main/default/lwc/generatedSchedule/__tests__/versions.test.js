/**
 * Versions on the Generated Schedule screen (ADR 0010 "Choices (Versions)"), as on Manual Build
 * (ADR 0008 part 4b): the week's versions in the shared list, Save version, Restore (the week read
 * again with the version's locks and option, Undo started over), rename, and delete (never for a
 * copy ever published). Versions wait for builds, reads, hand edits, Lock and Publish, and they
 * wait for Versions. One test per connection, each failing if that connection is taken away.
 * Synthetic data only.
 */
import { createElement } from "lwc";
import GeneratedSchedule from "c/generatedSchedule";
import {
  editorRoot,
  find,
  lockRows,
  openVersions,
  versionsOf
} from "test-support/week-editor";
import getInputs from "@salesforce/apex/GeneratedScheduleController.getInputs";
import saveWeekOnServer from "@salesforce/apex/GeneratedScheduleController.saveWeek";
import setLocksOnServer from "@salesforce/apex/GeneratedScheduleController.setLocks";
import saveSlots from "@salesforce/apex/GeneratedScheduleController.saveSlots";
import previewPublish from "@salesforce/apex/GeneratedScheduleController.previewPublish";
import publish from "@salesforce/apex/GeneratedScheduleController.publish";
import unpublish from "@salesforce/apex/GeneratedScheduleController.unpublish";
import saveVersion from "@salesforce/apex/GeneratedScheduleController.saveVersion";
import restoreVersion from "@salesforce/apex/GeneratedScheduleController.restoreVersion";
import undoBuild from "@salesforce/apex/GeneratedUndoController.undoBuild";
import restoreVersionAsNew from "@salesforce/apex/GeneratedScheduleController.restoreVersionAsNew";
import deleteVersion from "@salesforce/apex/GeneratedScheduleController.deleteVersion";
import getVersions from "@salesforce/apex/SchedulesController.getVersions";
import renameSchedule from "@salesforce/apex/SchedulesController.renameSchedule";
import getWeekSources from "@salesforce/apex/WeekApplyController.getWeekSources";
import { buildTerms } from "c/terms";
import { nsRecord } from "test-support/namespace";
import { FIELD } from "c/schema";
import { PROGRAM, SCHEDULE, WEEK, camp, keeping } from "./data/camp";
import { flush, until } from "test-support/flush";

const apex = () => ({ default: jest.fn() });
jest.mock(
  "@salesforce/apex/GeneratedScheduleController.getInputs",
  () => apex(),
  { virtual: true }
);
jest.mock(
  "@salesforce/apex/GeneratedScheduleController.saveWeek",
  () => apex(),
  { virtual: true }
);
jest.mock(
  "@salesforce/apex/GeneratedScheduleController.setLocks",
  () => apex(),
  { virtual: true }
);
jest.mock(
  "@salesforce/apex/GeneratedScheduleController.saveSlots",
  () => apex(),
  { virtual: true }
);
jest.mock(
  "@salesforce/apex/GeneratedScheduleController.previewPublish",
  () => apex(),
  { virtual: true }
);
jest.mock(
  "@salesforce/apex/GeneratedScheduleController.publish",
  () => apex(),
  { virtual: true }
);
jest.mock(
  "@salesforce/apex/GeneratedScheduleController.unpublish",
  () => apex(),
  { virtual: true }
);
jest.mock(
  "@salesforce/apex/GeneratedScheduleController.saveVersion",
  () => apex(),
  { virtual: true }
);
jest.mock(
  "@salesforce/apex/GeneratedScheduleController.restoreVersion",
  () => apex(),
  { virtual: true }
);
jest.mock("@salesforce/apex/GeneratedUndoController.undoBuild", () => apex(), {
  virtual: true
});
jest.mock(
  "@salesforce/apex/GeneratedScheduleController.restoreVersionAsNew",
  () => apex(),
  { virtual: true }
);
jest.mock(
  "@salesforce/apex/GeneratedScheduleController.deleteVersion",
  () => apex(),
  { virtual: true }
);
jest.mock("@salesforce/apex/SchedulesController.getVersions", () => apex(), {
  virtual: true
});
jest.mock("@salesforce/apex/SchedulesController.renameSchedule", () => apex(), {
  virtual: true
});
jest.mock("@salesforce/apex/WeekApplyController.getWeekSources", () => apex(), {
  virtual: true
});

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

const REVISION = "2026-06-29:1";
const RESTORED_AT = "2026-06-29:4";
const MINE = "a0S000000000021AAA";
const HISTORY = "a0S000000000022AAA";
const VERSIONS = [
  {
    id: MINE,
    name: "Before the trip",
    origin: "Generated",
    reason: "SavedByHand",
    savedAt: "2026-10-18T13:00:00.000Z",
    publishedAt: null,
    namedByPublish: false
  },
  {
    id: HISTORY,
    name: "Published Oct 18, 10:04 AM",
    origin: "Manual",
    reason: null,
    savedAt: "2026-10-18T14:04:00.000Z",
    publishedAt: "2026-10-18T14:04:00.000Z",
    namedByPublish: true
  }
];

const slow = () => {
  const held = {};
  held.promise = new Promise((resolve) => {
    held.answer = resolve;
  });
  return held;
};

/**
 * One bunk, one day, Flag then Period 1 holding Swim: a generated week. locked: Period 1 locked
 * (as a restored version may bring it). option and revision as the server would send them.
 */
function week({ locked = false, option = 1, revision = REVISION } = {}) {
  const inputs = camp({
    bunks: [{ name: "Bunk 1" }],
    days: 1,
    blocks: [
      { name: "Flag", start: "08:30", end: "09:00" },
      { name: "Period 1", start: "09:00", end: "10:00" }
    ],
    activities: [{ name: "Swim", min: 0, max: 5, atOnce: 1 }],
    scheduleId: SCHEDULE,
    option
  });
  inputs.revision = revision;
  inputs.days = inputs.days.map((day) => ({
    ...day,
    items: [
      ...day.items,
      { kind: "A", id: inputs.activities[0].Id, name: "Swim", gone: false }
    ],
    rows: ["1,2"],
    locks: locked ? [",1"] : undefined
  }));
  return inputs;
}

async function render(inputs = week(), setup = SETUP) {
  getInputs.mockResolvedValue(inputs);
  getVersions.mockResolvedValue(VERSIONS);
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
const versions = (element) => versionsOf(element);
const action = (element, name) => q(element, `[data-id="build-${name}"]`);
const publishButton = (element) => q(element, '[data-id="publish"]');
const notice = (element) => {
  const line = editorRoot(element).querySelector('[data-id="notice"]');
  return line ? line.textContent : null;
};
const grid = (element) => q(element, '[data-id="edit-grid"]');
const cellAt = (element, key) =>
  grid(element).shadowRoot.querySelector(`[data-cell="${key}"]`);
const lockAt = (element, key) => {
  const words = cellAt(element, key).querySelector(
    '.cell-lock [data-id="lock-words"]'
  );
  return words ? words.textContent : null;
};
async function press(target, key) {
  target.dispatchEvent(
    new KeyboardEvent("keydown", { key, bubbles: true, composed: true })
  );
  await flush();
}
async function fire(element, name, detail) {
  versions(element).dispatchEvent(new CustomEvent(name, { detail }));
  await flush();
}
const restore = (element, id = MINE) => fire(element, "open", { id });
/** The open list's own shadow (openList first). */
const listRoot = (element) => q(element, "c-versions").shadowRoot;
/** The list's own rows, as drawn in the shared component. */
const rows = (element) =>
  [...listRoot(element).querySelectorAll(".version")].map((row) =>
    row.textContent.replace(/\s+/g, " ").trim()
  );
async function openList(element) {
  return openVersions(element);
}

const PUBLISHED = {
  id: "a0S000000000009AAA",
  publishedAt: "2026-10-18T14:04:00.000Z",
  publishedBy: "Pat",
  origin: "Generated"
};

/** Swim cleared from Period 1 by hand and saved: a step Undo could take back. */
async function undoStep(element) {
  const cleared = week();
  saveSlots.mockResolvedValue({
    conflicts: [],
    revision: "2026-06-29:2",
    schedule: {
      schedule: { id: SCHEDULE },
      days: cleared.days.map((day) => ({ ...day, rows: ["1,"], locks: [] }))
    }
  });
  await press(cellAt(element, "0-1"), "Delete");
  await until(() => saveSlots.mock.calls.length > 0);
  await flush();
  expect(q(element, '[data-id="undo"]').disabled).toBe(false);
}

describe("Versions on the Generated Schedule screen", () => {
  // WEEK-6.19 (Greg 2026-12-05): Generated Schedule's Apply to other weeks is offered in a
  // season with named days too, matched by weekday; with no other week there is nothing to offer.
  it("WEEK-6.19: a named-days season offers Apply to other weeks here, once it has another week", async () => {
    const alone = await render();
    await openList(alone);
    expect(listRoot(alone).querySelector('[data-id="apply-weeks"]')).toBeNull();
    document.body.removeChild(alone);
    const element = await render(week(), {
      ...SETUP,
      weeks: [...SETUP.weeks, { Id: "a0K000000000002AAA", Name: "Week 2" }]
    });
    await openList(element);
    expect(
      listRoot(element)
        .querySelector('[data-id="apply-weeks"]')
        .textContent.trim()
    ).toBe("Apply to other weeks");
  });

  it("WEEK-6.2: a numbered-days season offers it on the Generated draft; builds wait while it is open", async () => {
    const element = await render(week(), {
      ...SETUP,
      weeks: [...SETUP.weeks, { Id: "a0K000000000002AAA", Name: "Week 2" }],
      season: { ...SETUP.season, [FIELD.Season.NumberedDays]: true }
    });
    await openList(element);
    const apply = listRoot(element).querySelector('[data-id="apply-weeks"]');
    expect(apply.textContent.trim()).toBe("Apply to other weeks");
    apply.click();
    await flush();
    const question = q(element, "c-apply-weeks");
    expect(question.sourceId).toBe(SCHEDULE);
    expect(question.seenRevisions).toBe(REVISION);
    expect(question.weeks).toEqual([
      { label: "Week 2", value: "a0K000000000002AAA" }
    ]);
    expect(versions(element).busy).toBe(true);
    question.dispatchEvent(
      new CustomEvent("close", { detail: { sourceChanged: false } })
    );
    await flush();
    expect(q(element, "c-apply-weeks")).toBeNull();
    expect(versions(element).busy).toBe(false);
  });

  // WEEK-6.20 (Greg 2026-12-05): a week made the same as another week of the program, its
  // Generated Schedule, published schedule or a version, by the same apply (WeekApply) as Apply
  // to other weeks with this week as the one it goes onto.
  describe("WEEK-6.20: Copy from another week", () => {
    const WEEK_2 = "a0K000000000002AAA";
    const TWO_WEEKS = {
      ...SETUP,
      weeks: [...SETUP.weeks, { Id: WEEK_2, Name: "Week 2" }]
    };
    const SOURCES = [
      {
        id: "a0S000000000031AAA",
        weekName: "Week 2",
        name: "Generated Schedule",
        isVersion: false,
        isPublished: false
      },
      {
        id: "a0S000000000032AAA",
        weekName: "Week 2",
        name: "Published Jun 22, 9:00 AM",
        isVersion: false,
        isPublished: true
      },
      {
        id: "a0S000000000033AAA",
        weekName: "Week 2",
        name: "Before the trip",
        isVersion: true,
        isPublished: false,
        namedByPublish: true
      }
    ];
    const LABELS = [
      { value: "a0S000000000031AAA", label: "Week 2 · Generated Schedule" },
      { value: "a0S000000000032AAA", label: "Week 2 · Published schedule" },
      {
        value: "a0S000000000033AAA",
        label: "Week 2 · Before the trip (version)"
      }
    ];
    const notGenerated = () => {
      const inputs = week();
      inputs.scheduleId = null;
      inputs.revision = "";
      return inputs;
    };
    const dialog = (element) => q(element, '[data-id="copy-weeks"]');

    it("WEEK-6.20: Versions offers it once there is another week; it lists the sources again and opens on the week shown, nothing chosen", async () => {
      getWeekSources.mockResolvedValue(SOURCES);
      const element = await render(week(), TWO_WEEKS);
      expect(getWeekSources).not.toHaveBeenCalled();
      await openList(element);
      const copy = listRoot(element).querySelector('[data-id="copy-weeks"]');
      expect(copy.textContent.trim()).toBe("Copy from another week");
      copy.click();
      await flush();
      expect(getWeekSources).toHaveBeenCalledWith({
        programId: PROGRAM,
        weekId: WEEK
      });
      const open = dialog(element);
      expect(open.heading).toBe("Copy from another week");
      expect(open.sourceId).toBeNull();
      expect(open.sources).toEqual(LABELS);
      expect(open.weeks).toEqual([{ value: WEEK, label: "Week 1" }]);
      // Builds and Versions wait while it is open.
      expect(versions(element).busy).toBe(true);
      open.dispatchEvent(
        new CustomEvent("close", { detail: { changed: false } })
      );
      await flush();
      expect(dialog(element)).toBeNull();
      expect(versions(element).busy).toBe(false);
      expect(getInputs).toHaveBeenCalledTimes(1);
    });

    it("WEEK-6.20: with no other week Versions doesn't offer it; sources that can't be listed are said and nothing opens", async () => {
      const alone = await render();
      await openList(alone);
      expect(
        listRoot(alone).querySelector('[data-id="copy-weeks"]')
      ).toBeNull();
      document.body.removeChild(alone);
      getWeekSources.mockRejectedValue({ body: { message: "No access" } });
      const element = await render(week(), TWO_WEEKS);
      await openList(element);
      listRoot(element).querySelector('[data-id="copy-weeks"]').click();
      await flush();
      expect(dialog(element)).toBeNull();
      expect(element.shadowRoot.textContent).toContain(
        "Other weeks couldn't be listed."
      );
    });

    it("WEEK-6.20: with nothing to copy from, Versions' Copy says so and opens nothing", async () => {
      getWeekSources.mockResolvedValue([]);
      const element = await render(week(), TWO_WEEKS);
      await openList(element);
      listRoot(element).querySelector('[data-id="copy-weeks"]').click();
      await flush();
      expect(dialog(element)).toBeNull();
      expect(notice(element)).toBe("There is nothing to copy yet.");
    });

    it("a problem solved in the editor leaves another one that has come since", async () => {
      const element = await render();
      const editor = q(element, '[data-id="week-editor"]');
      const say = async (detail) => {
        editor.dispatchEvent(new CustomEvent("errorchange", { detail }));
        await flush();
      };
      const shown = () => q(element, '[data-id="build-error"]')?.textContent;
      await say({ message: "Week 1 wasn't downloaded." });
      await say({ message: "Swim wasn't placed." });
      await say({ message: null, was: "Week 1 wasn't downloaded." });
      expect(shown()).toContain("Swim wasn't placed.");
      await say({ message: null, was: "Swim wasn't placed." });
      expect(shown()).toBeUndefined();
    });

    it("WEEK-6.20: Copy tried again takes away what stopped it last time, so its answer shows", async () => {
      getWeekSources.mockRejectedValueOnce({ body: { message: "No access" } });
      getWeekSources.mockResolvedValue([]);
      const element = await render(week(), TWO_WEEKS);
      const copy = async () => {
        await openList(element);
        listRoot(element).querySelector('[data-id="copy-weeks"]').click();
        await flush();
      };
      await copy();
      expect(q(element, '[data-id="build-error"]').textContent).toContain(
        "Other weeks couldn't be listed."
      );
      await copy();
      expect(q(element, '[data-id="build-error"]')).toBeNull();
      expect(notice(element)).toBe("There is nothing to copy yet.");
      expect(q(element, '[data-id="notice"]').hasAttribute("data-behind")).toBe(
        false
      );
    });

    it("WEEK-6.20: a week not generated yet offers Start from another week beside Generate, and the copy opens on the one chosen", async () => {
      getWeekSources.mockResolvedValue(SOURCES);
      const element = await render(notGenerated(), TWO_WEEKS);
      expect(getWeekSources).toHaveBeenCalledWith({
        programId: PROGRAM,
        weekId: WEEK
      });
      const menu = q(element, '[data-id="start-from"]');
      expect(q(element, '[data-id="start"]').contains(menu)).toBe(true);
      expect(menu.label).toBe("Start from another week");
      const items = [...menu.querySelectorAll("lightning-menu-item")].map(
        (item) => ({ value: item.value, label: item.label })
      );
      expect(items).toEqual(LABELS);
      menu.dispatchEvent(
        new CustomEvent("select", { detail: { value: LABELS[1].value } })
      );
      await flush();
      const open = dialog(element);
      expect(open.heading).toBe("Start from another week");
      expect(open.sourceId).toBe(LABELS[1].value);
      expect(open.weeks).toEqual([{ value: WEEK, label: "Week 1" }]);
    });

    it("WEEK-6.20: a week whose sources can't be listed still offers Generate and says why", async () => {
      getWeekSources.mockRejectedValue({ body: { message: "No access" } });
      const element = await render(notGenerated(), TWO_WEEKS);
      expect(q(element, '[data-id="generate"]')).not.toBeNull();
      expect(q(element, '[data-id="start-from"]')).toBeNull();
      expect(q(element, '[data-id="start-from-error"]').textContent).toContain(
        "Other weeks couldn't be listed."
      );
    });

    it("WEEK-6.20, WEEK-6.7: a copy made reads the week again, shows it as a new week and tells the other screens", async () => {
      getWeekSources.mockResolvedValue(SOURCES);
      const element = await render(notGenerated(), TWO_WEEKS);
      const heard = [];
      element.addEventListener("scheduleschanged", (e) => heard.push(e.detail));
      q(element, '[data-id="start-from"]').dispatchEvent(
        new CustomEvent("select", { detail: { value: LABELS[0].value } })
      );
      await flush();
      getInputs.mockResolvedValue(
        week({ locked: true, revision: RESTORED_AT })
      );
      dialog(element).dispatchEvent(
        new CustomEvent("close", { detail: { changed: true } })
      );
      await flush();
      expect(dialog(element)).toBeNull();
      expect(getInputs).toHaveBeenCalledTimes(2);
      expect(q(element, '[data-id="start"]')).toBeNull();
      expect(lockAt(element, "0-1")).toBe("Locked");
      expect(heard).toEqual([
        { weekId: WEEK, programId: PROGRAM, season: true }
      ]);
      await until(
        () =>
          editorRoot(element).activeElement ===
          q(element, '[data-id="build-menu"]')
      );
      expect(editorRoot(element).activeElement).toBe(
        q(element, '[data-id="build-menu"]')
      );
    });
  });

  afterEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
    jest.resetAllMocks();
  });

  it("is in the Publish menu, listing the week's versions, with Restore", async () => {
    const element = await render();
    const list = await openVersions(element);
    expect(list.restore).toBe(true);
    expect(getVersions).toHaveBeenCalledWith({
      programId: PROGRAM,
      weekId: WEEK
    });
    expect(list.versions).toEqual(VERSIONS);
  });

  it("a copy once published shows as Published and has no delete; a plain version has one", async () => {
    const element = await render();
    await openList(element);
    const [mine, history] = rows(element);
    expect(mine).toContain("Delete");
    expect(history).toContain("Published Oct 18, 10:04 AM");
    expect(history).not.toContain("Delete");
    expect(history).toContain("Rename");
    expect(history).toContain("Restore");
  });

  /** The week as it is before it is generated: no Generated Schedule yet. */
  const notGenerated = () => {
    const inputs = week();
    inputs.scheduleId = null;
    inputs.revision = "";
    return inputs;
  };

  it("a week not generated yet lists its versions under Let the app propose one (decision 9)", async () => {
    const element = await render(notGenerated());
    expect(getVersions).toHaveBeenCalledWith({
      programId: PROGRAM,
      weekId: WEEK
    });
    const list = versions(element);
    expect(list).not.toBeNull();
    expect(q(element, '[data-id="start"]').contains(list)).toBe(true);
    expect(list.restore).toBe(true);
    // Word walk W6: with no grid the zone doesn't clip the list open in it.
    const below = q(element, "c-week-editor").shadowRoot.querySelector(
      '[data-id="below"]'
    );
    expect(below.className).toContain("below_plain");
    await openList(element);
    // Restore and rename; nothing to save as a version, and no week to delete one from.
    const [mine] = rows(element);
    expect(mine).toContain("Restore");
    expect(mine).toContain("Rename");
    expect(mine).not.toContain("Delete");
    expect(
      list.shadowRoot.querySelector('[data-id="save-version"]')
    ).toBeNull();
  });

  it("…and none when it has no versions, as on the desktop", async () => {
    getInputs.mockResolvedValue(notGenerated());
    const element = createElement("c-generated-schedule", {
      is: GeneratedSchedule
    });
    getVersions.mockResolvedValue([]);
    element.terms = terms;
    element.setup = SETUP;
    document.body.appendChild(element);
    await flush();
    expect(getVersions).toHaveBeenCalled();
    expect(versions(element)).toBeNull();
    expect(q(element, '[data-id="start"]')).not.toBeNull();
  });

  it("Restore on a week not generated yet makes it the week's Generated Schedule and shows it", async () => {
    const element = await render(notGenerated());
    restoreVersionAsNew.mockResolvedValue([]);
    getInputs.mockResolvedValue(week({ locked: true, revision: RESTORED_AT }));
    await restore(element);
    await flush();
    expect(restoreVersionAsNew).toHaveBeenCalledWith({
      programId: PROGRAM,
      weekId: WEEK,
      versionId: MINE
    });
    expect(restoreVersion).not.toHaveBeenCalled();
    expect(getInputs).toHaveBeenCalledTimes(2);
    expect(q(element, '[data-id="start"]')).toBeNull();
    expect(lockAt(element, "0-1")).toBe("Locked");
    expect(versions(element).openId).toBe(MINE);
    expect(notice(element)).toBe("Restored Before the trip.");
    // The list and its button went with the start: focus goes to the Build menu (Rebuild),
    // as after Generate.
    await until(
      () =>
        editorRoot(element).activeElement ===
        q(element, '[data-id="build-menu"]')
    );
    expect(editorRoot(element).activeElement).toBe(
      q(element, '[data-id="build-menu"]')
    );
  });

  it("…the list there waits while its Restore is on its way", async () => {
    const element = await render(notGenerated());
    expect(versions(element).busy).toBe(false);
    restoreVersionAsNew.mockReturnValue(new Promise(() => {}));
    await restore(element);
    expect(versions(element).busy).toBe(true);
  });

  it("…and renames a version there", async () => {
    const element = await render(notGenerated());
    renameSchedule.mockResolvedValue(undefined);
    getVersions.mockClear();
    const onDone = jest.fn();
    await fire(element, "rename", { id: MINE, name: "Trip week", onDone });
    expect(renameSchedule).toHaveBeenCalledWith({
      scheduleId: MINE,
      name: "Trip week"
    });
    expect(onDone).toHaveBeenCalledWith(true);
    expect(getVersions).toHaveBeenCalledTimes(1);
  });

  it("…refused when the week was generated meanwhile: nothing changed, Reload offered", async () => {
    const element = await render(notGenerated());
    restoreVersionAsNew.mockResolvedValue(null);
    await restore(element);
    expect(getInputs).toHaveBeenCalledTimes(1);
    expect(q(element, '[data-id="restore-refused"]').textContent).toContain(
      "nothing was restored."
    );
  });

  it("Save version keeps the week under the name, reads the list again and says so", async () => {
    const element = await render();
    saveVersion.mockResolvedValue("a0S000000000023AAA");
    getVersions.mockClear();
    const onDone = jest.fn();
    await fire(element, "save", { name: "Rainy Monday", onDone });
    expect(saveVersion).toHaveBeenCalledWith({
      scheduleId: SCHEDULE,
      name: "Rainy Monday"
    });
    expect(getVersions).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledWith(true);
    expect(notice(element)).toBe("Saved Rainy Monday.");
  });

  it("Restore sends the revision the week was read at, then shows the week read again with its locks and option", async () => {
    const element = await render(week());
    expect(lockAt(element, "0-1")).toBeNull();
    restoreVersion.mockResolvedValue([]);
    getInputs.mockResolvedValue(
      week({ locked: true, option: 3, revision: RESTORED_AT })
    );
    await restore(element);
    expect(restoreVersion).toHaveBeenCalledWith({
      scheduleId: SCHEDULE,
      versionId: MINE,
      seenRevisions: REVISION
    });
    expect(getInputs).toHaveBeenCalledTimes(2);
    // The version's lock comes with it, and its option.
    expect(lockAt(element, "0-1")).toBe("Locked");
    expect(
      q(element, '[data-id="build-Option:3"]').getAttribute("aria-checked")
    ).toBe("true");
    expect(versions(element).openId).toBe(MINE);
    expect(notice(element)).toBe("Restored Before the trip.");
  });

  it("CORE-6.1: Restore lists what the version's joined cells had no room for, until the week is saved", async () => {
    const element = await render(week());
    expect(q(element, '[data-id="not-placed"]')).toBeNull();
    restoreVersion.mockResolvedValue(["Art · Bunk 3 · Monday · Morning"]);
    getInputs.mockResolvedValue(week({ revision: RESTORED_AT }));
    await restore(element);
    const list = q(element, '[data-id="not-placed"]');
    expect(list.getAttribute("role")).toBe("status");
    expect(
      [...list.querySelectorAll("li")].map((li) => li.textContent)
    ).toEqual(["Art · Bunk 3 · Monday · Morning"]);
    expect(q(element, '[data-id="not-placed-words"]').textContent).toBe(
      "Not placed: the cell was taken"
    );
    expect(list.querySelector("c-dot")).toBeNull();
    expect(notice(element)).toBe("Restored Before the trip.");
    const cleared = week();
    saveSlots.mockResolvedValue({
      conflicts: [],
      revision: "2026-06-29:9",
      schedule: { schedule: { id: SCHEDULE }, days: cleared.days }
    });
    await press(cellAt(element, "0-1"), "Delete");
    await until(() => saveSlots.mock.calls.length > 0);
    await flush();
    expect(q(element, '[data-id="not-placed"]')).toBeNull();
  });

  it("CORE-6.1: a week restored before the days were joined lists it when it is opened", async () => {
    const element = await render({
      ...week(),
      notPlaced: ["Art · Bunk 3 · Monday · Morning"]
    });
    expect(q(element, '[data-id="not-placed"]').textContent).toContain(
      "Art · Bunk 3 · Monday · Morning"
    );
  });

  it("Restore starts Undo over: its steps were made on the week it replaced", async () => {
    const element = await render(week());
    // Swim cleared from Period 1: saved, nothing locked (an Open cell isn't).
    const cleared = week();
    saveSlots.mockResolvedValue({
      conflicts: [],
      revision: "2026-06-29:2",
      schedule: {
        schedule: { id: SCHEDULE },
        days: cleared.days.map((day) => ({ ...day, rows: ["1,"], locks: [] }))
      }
    });
    await press(cellAt(element, "0-1"), "Delete");
    await until(() => saveSlots.mock.calls.length > 0);
    await flush();
    expect(q(element, '[data-id="undo"]').disabled).toBe(false);
    restoreVersion.mockResolvedValue([]);
    getInputs.mockResolvedValue(week({ revision: RESTORED_AT }));
    await restore(element);
    expect(q(element, '[data-id="undo"]').disabled).toBe(true);
  });

  it("a Rebuild after Restore is built on the restored week's revision", async () => {
    const element = await render(week());
    restoreVersion.mockResolvedValue([]);
    getInputs.mockResolvedValue(week({ locked: true, revision: RESTORED_AT }));
    await restore(element);
    saveWeekOnServer.mockReturnValue(new Promise(() => {}));
    action(element, "TryAnother").click();
    await until(() => saveWeekOnServer.mock.calls.length > 0);
    const request = saveWeekOnServer.mock.calls[0][0].request;
    expect(request.revision).toBe(RESTORED_AT);
  });

  it("a Restore refused because someone else saved the week changes nothing and offers Reload", async () => {
    const element = await render(week());
    restoreVersion.mockResolvedValue(null);
    await restore(element);
    expect(getInputs).toHaveBeenCalledTimes(1);
    // The quiet line Manual Build shows for it (not the conflict box), an alert: read out there.
    expect(q(element, '[data-id="conflict"]')).toBeNull();
    const line = q(element, '[data-id="restore-refused"]');
    expect(line.textContent).toContain(
      "Someone else changed this week since you opened it, so nothing was restored."
    );
    await flush();
    expect(line.getAttribute("role")).toBe("alert");
    expect(q(element, '[data-id="announce"]').textContent).not.toContain(
      "nothing was restored."
    );
    expect(element.shadowRoot.activeElement).toBe(
      q(element, '[data-id="reload"]')
    );
    // Its Reload is the only way on: a newer message never takes its place.
    q(element, '[data-id="week-editor"]').setNotice("Copied Flagpole.");
    await flush();
    expect(line.hasAttribute("data-behind")).toBe(false);
    expect(q(element, '[data-id="notice"]').hasAttribute("data-behind")).toBe(
      true
    );
    expect(versions(element).openId).toBeFalsy();
    // Builds and Versions wait until Reload shows the week as it is now.
    expect(action(element, "Rebuild").disabled).toBe(true);
    expect(versions(element).busy).toBe(true);
    getInputs.mockResolvedValue(week({ revision: "2026-06-29:2" }));
    q(element, '[data-id="reload"]').click();
    await flush();
    expect(getInputs).toHaveBeenCalledTimes(2);
    expect(action(element, "Rebuild").disabled).toBe(false);
  });

  it("the restored version is on screen now until the week is saved again", async () => {
    const element = await render(week());
    restoreVersion.mockResolvedValue([]);
    getInputs.mockResolvedValue(week({ revision: RESTORED_AT }));
    await restore(element);
    expect(versions(element).openId).toBe(MINE);
    // Coming back to the window with the week as restored: still on screen.
    window.dispatchEvent(new CustomEvent("focus"));
    await flush();
    expect(versions(element).openId).toBe(MINE);
    // Someone saved it since: no longer.
    getInputs.mockResolvedValue(week({ revision: "2026-06-29:5" }));
    window.dispatchEvent(new CustomEvent("focus"));
    await flush();
    expect(versions(element).openId).toBeFalsy();
  });

  it("…and a hand edit makes it no longer the version on screen at once", async () => {
    const element = await render(week());
    restoreVersion.mockResolvedValue([]);
    getInputs.mockResolvedValue(week({ revision: RESTORED_AT }));
    await restore(element);
    saveSlots.mockReturnValue(new Promise(() => {}));
    await press(cellAt(element, "0-1"), "Delete");
    expect(versions(element).openId).toBeFalsy();
  });

  it("while a Restore runs, builds, Lock, Publish, the pickers and hand edits wait", async () => {
    const element = await render(week());
    const held = slow();
    restoreVersion.mockReturnValue(held.promise);
    await restore(element);
    expect(action(element, "Rebuild").disabled).toBe(true);
    expect(action(element, "TryAnother").disabled).toBe(true);
    expect(action(element, "StartOver").disabled).toBe(true);
    expect(lockRows(element).every((row) => row.disabled)).toBe(true);
    expect(publishButton(element).disabled).toBe(true);
    expect(q(element, '[data-id="week"]').disabled).toBe(true);
    expect(versions(element).busy).toBe(true);
    await press(cellAt(element, "0-1"), "Delete");
    expect(saveSlots).not.toHaveBeenCalled();
    expect(notice(element)).toBe(
      "One moment: the week is being saved or restored."
    );
    getInputs.mockResolvedValue(week({ revision: RESTORED_AT }));
    held.answer([]);
    await flush();
    expect(action(element, "Rebuild").disabled).toBe(false);
    expect(publishButton(element).disabled).toBe(false);
    expect(q(element, '[data-id="week"]').disabled).toBe(false);
  });

  it("coming back to the window during a Restore doesn't read the week", async () => {
    const element = await render(week());
    const held = slow();
    restoreVersion.mockReturnValue(held.promise);
    await restore(element);
    window.dispatchEvent(new CustomEvent("focus"));
    await flush();
    expect(getInputs).toHaveBeenCalledTimes(1);
    getInputs.mockResolvedValue(week({ revision: RESTORED_AT }));
    held.answer([]);
    await flush();
    expect(getInputs).toHaveBeenCalledTimes(2);
  });

  it("the season read again during a Restore waits for it, then reads the week", async () => {
    const element = await render(week());
    const held = slow();
    restoreVersion.mockReturnValue(held.promise);
    await restore(element);
    element.setup = { ...SETUP };
    await flush();
    expect(getInputs).toHaveBeenCalledTimes(1);
    getInputs.mockResolvedValue(week({ revision: RESTORED_AT }));
    held.answer(null);
    await flush();
    // Refused (a conflict): the box stays until Reload, so nothing is read yet.
    expect(getInputs).toHaveBeenCalledTimes(1);
  });

  it("the season read again during a Save version reads the week once it is saved", async () => {
    const element = await render(week());
    const held = slow();
    saveVersion.mockReturnValue(held.promise);
    await fire(element, "save", { name: "Mine", onDone: () => {} });
    element.setup = { ...SETUP };
    await flush();
    expect(getInputs).toHaveBeenCalledTimes(1);
    held.answer("a0S000000000023AAA");
    await flush();
    expect(getInputs).toHaveBeenCalledTimes(2);
  });

  it("a week that can't be read just after a Restore is read again once the Restore is over", async () => {
    const element = await render(week());
    restoreVersion.mockResolvedValue([]);
    getInputs
      .mockRejectedValueOnce({ body: { message: "Timed out." } })
      .mockResolvedValue(week({ locked: true, revision: RESTORED_AT }));
    await restore(element);
    await flush();
    expect(getInputs).toHaveBeenCalledTimes(3);
    expect(lockAt(element, "0-1")).toBe("Locked");
  });

  it("…and then it is shown as the restored week: Undo started over, on screen now, said so", async () => {
    const element = await render(week());
    await undoStep(element);
    restoreVersion.mockResolvedValue([]);
    getInputs
      .mockRejectedValueOnce({ body: { message: "Timed out." } })
      .mockResolvedValue(week({ revision: RESTORED_AT }));
    await restore(element);
    await flush();
    expect(getInputs).toHaveBeenCalledTimes(3);
    expect(q(element, '[data-id="undo"]').disabled).toBe(true);
    expect(versions(element).openId).toBe(MINE);
    expect(notice(element)).toBe("Restored Before the trip.");
    // The read that failed was read again: its error doesn't stay up beside the restored week.
    expect(q(element, '[data-id="build-error"]')).toBeNull();
  });

  it("…once only: a later read of the week is shown as any read is (Undo kept)", async () => {
    const element = await render(week());
    restoreVersion.mockResolvedValue([]);
    getInputs
      .mockRejectedValueOnce({ body: { message: "Timed out." } })
      .mockResolvedValue(week({ revision: RESTORED_AT }));
    await restore(element);
    await flush();
    expect(getInputs).toHaveBeenCalledTimes(3);
    await undoStep(element);
    // Coming back to the window reads the week again: not a Restore, so Undo stays.
    getInputs.mockResolvedValue(week({ revision: "2026-06-29:2" }));
    window.dispatchEvent(new CustomEvent("focus"));
    await flush();
    expect(getInputs).toHaveBeenCalledTimes(4);
    expect(q(element, '[data-id="undo"]').disabled).toBe(false);
  });

  it("…but if the week still can't be read, the error stays", async () => {
    const element = await render(week());
    restoreVersion.mockResolvedValue([]);
    getInputs.mockRejectedValue({ body: { message: "Timed out." } });
    await restore(element);
    await flush();
    expect(getInputs).toHaveBeenCalledTimes(3);
    expect(q(element, '[data-id="build-error"]').textContent).toContain(
      "Timed out."
    );
  });

  it("a Restore's read answering after the screen moved on to another week shows nothing there", async () => {
    const element = await render(week());
    restoreVersion.mockResolvedValue([]);
    const reading = slow();
    getInputs.mockReturnValueOnce(reading.promise);
    await restore(element);
    getInputs.mockResolvedValue(week());
    element.setup = {
      ...SETUP,
      weeks: [{ Id: "a0K000000000002AAA", Name: "Week 2" }]
    };
    await flush();
    expect(getInputs).toHaveBeenCalledTimes(3);
    // Week 1 as restored (with its lock) is never put on Week 2's screen.
    reading.answer(week({ locked: true, revision: RESTORED_AT }));
    await flush();
    expect(lockAt(element, "0-1")).toBeNull();
    expect(versions(element).openId).toBeFalsy();
    expect(notice(element) || "").not.toContain("Restored");
  });

  it("the season read again while a Restore reads the week reads it once more after", async () => {
    const element = await render(week());
    await undoStep(element);
    restoreVersion.mockResolvedValue([]);
    const reading = slow();
    getInputs.mockReturnValueOnce(reading.promise);
    await restore(element);
    expect(getInputs).toHaveBeenCalledTimes(2);
    element.setup = { ...SETUP };
    await flush();
    expect(getInputs).toHaveBeenCalledTimes(2);
    getInputs.mockResolvedValue(week({ locked: true, revision: RESTORED_AT }));
    reading.answer(week({ revision: RESTORED_AT }));
    await flush();
    // The week shown is the one read after the season was: never one asked for before it.
    expect(getInputs).toHaveBeenCalledTimes(3);
    expect(lockAt(element, "0-1")).toBe("Locked");
    expect(q(element, '[data-id="undo"]').disabled).toBe(true);
    expect(versions(element).openId).toBe(MINE);
  });

  it("a Restore's read failing after the screen moved on to another week reads nothing more", async () => {
    const element = await render(week());
    restoreVersion.mockResolvedValue([]);
    const reading = slow();
    getInputs.mockReturnValueOnce(reading.promise);
    await restore(element);
    getInputs.mockResolvedValue(week());
    element.setup = {
      ...SETUP,
      weeks: [{ Id: "a0K000000000002AAA", Name: "Week 2" }]
    };
    await flush();
    expect(getInputs).toHaveBeenCalledTimes(3);
    reading.answer(Promise.reject({ body: { message: "Timed out." } }));
    await flush();
    expect(getInputs).toHaveBeenCalledTimes(3);
  });

  it("a refused Restore takes focus to Reload", async () => {
    const element = await render(week());
    restoreVersion.mockResolvedValue(null);
    await restore(element);
    expect(element.shadowRoot.activeElement).toBe(
      q(element, '[data-id="reload"]')
    );
  });

  it("after a Restore, the published line and the counts are the restored week's", async () => {
    const inputs = week();
    inputs.published = { ...PUBLISHED, changedSince: false };
    const element = await render(inputs);
    expect(q(element, '[data-id="changed-since"]')).toBeNull();
    const before = q(element, "c-week-checks").resetKey;
    restoreVersion.mockResolvedValue([]);
    const restored = week({ revision: RESTORED_AT });
    restored.published = { ...PUBLISHED, changedSince: true };
    getInputs.mockResolvedValue(restored);
    await restore(element);
    expect(q(element, '[data-id="changed-since"]')).not.toBeNull();
    // The counts start over (nothing lit from the week it replaced).
    expect(q(element, "c-week-checks").resetKey).toBeGreaterThan(before);
  });

  it("hand edits all saved during a Save version don't read the week until it is over", async () => {
    const element = await render(week());
    const held = slow();
    saveVersion.mockReturnValue(held.promise);
    await fire(element, "save", { name: "Mine", onDone: () => {} });
    element.setup = { ...SETUP };
    q(element, '[data-id="week-editor"]').dispatchEvent(
      new CustomEvent("editstate", {
        detail: { busy: false, queueEmpty: true }
      })
    );
    await flush();
    expect(getInputs).toHaveBeenCalledTimes(1);
    held.answer("a0S000000000023AAA");
    await flush();
    expect(getInputs).toHaveBeenCalledTimes(2);
  });

  it("a read of the week answering after a Restore started can't put back the old week", async () => {
    const element = await render(week());
    const reading = slow();
    getInputs.mockReturnValue(reading.promise);
    window.dispatchEvent(new CustomEvent("focus"));
    await flush();
    // Versions wait while the week is read: nothing is restored then.
    expect(versions(element).busy).toBe(true);
    await restore(element);
    expect(restoreVersion).not.toHaveBeenCalled();
    reading.answer(week());
    await flush();
    expect(versions(element).busy).toBe(false);
  });

  describe("Start over acts at once, with Undo (Greg's decision 2, 2026-10-20)", () => {
    const KEPT = "a0S000000000025AAA";
    const STARTED_AT = "2026-06-29:2";
    const startedLine = (element) => q(element, '[data-id="started-over"]');
    const undoButton = (element) => q(element, '[data-id="start-over-undo"]');

    /** Start over saved: Period 1 emptied, a version kept first. */
    async function startOver(element) {
      const cleared = week();
      saveWeekOnServer.mockImplementationOnce(
        keeping({
          conflict: false,
          scheduleId: SCHEDULE,
          revision: STARTED_AT,
          versionId: KEPT,
          locks: []
        })
      );
      action(element, "StartOver").click();
      await until(() => !q(element, '[data-id="busy"]'));
      return cleared;
    }

    it("clears the week without a question, then offers Undo on a quiet line", async () => {
      const element = await render(week({ locked: true }));
      await startOver(element);
      expect(q(element, '[data-id="confirm"]')).toBeNull();
      expect(saveWeekOnServer.mock.calls[0][0].request.action).toBe(
        "StartOver"
      );
      expect(cellAt(element, "0-1").className).toContain("cell_open");
      expect(startedLine(element).textContent).toContain("Started Week 1 over");
      expect(undoButton(element).getAttribute("aria-label")).toBe(
        "Undo Started Week 1 over"
      );
      // Its Undo is the next stop, as after Clear week on Manual Build; and it is said.
      expect(element.shadowRoot.activeElement).toBe(undoButton(element));
      expect(q(element, '[data-id="announce"]').textContent).toContain(
        "Started Week 1 over."
      );
    });

    describe.each([
      ["Rebuild", "Rebuilt Week 1"],
      ["StartOver", "Started Week 1 over"]
    ])("after %s", (pressed, label) => {
      const undoRow = (element) =>
        editorRoot(element).querySelector('[data-id="undo"]');
      const pressKey = async (target, key, extra = {}) => {
        target.dispatchEvent(
          new KeyboardEvent("keydown", {
            key,
            bubbles: true,
            composed: true,
            cancelable: true,
            ...extra
          })
        );
        await flush();
      };
      async function built() {
        const inputs = week({ locked: true });
        const element = await render(inputs);
        saveWeekOnServer.mockImplementationOnce(
          keeping({
            conflict: false,
            scheduleId: SCHEDULE,
            revision: STARTED_AT,
            versionId: KEPT,
            locks: [
              {
                dateValue: inputs.days[0].dateValue,
                groupId: inputs.groups[0].Id,
                blockId: inputs.timeBlocks[1].Id
              }
            ]
          })
        );
        expect(undoRow(element).disabled).toBe(true);
        action(element, pressed).click();
        await until(() => !q(element, '[data-id="busy"]'));
        undoBuild.mockResolvedValue([]);
        getInputs.mockResolvedValue(week({ locked: true, revision: "x:3" }));
        return element;
      }
      async function undone(element) {
        await until(() => !versions(element).busy);
        expect(undoBuild).toHaveBeenCalledTimes(1);
        expect(undoBuild).toHaveBeenCalledWith({
          scheduleId: SCHEDULE,
          versionId: KEPT,
          seenRevisions: STARTED_AT
        });
        expect(notice(element)).toBe(`Undone: ${label}.`);
        expect(undoRow(element).disabled).toBe(true);
        expect(editorRoot(element).activeElement).toBe(
          q(element, '[data-id="edit-menu"]')
        );
      }

      it("what pressing a locked cell says is seen, and Edit's Undo still takes it back", async () => {
        const element = await built();
        // Its Undo has focus and keeps its place until the person goes to the cell.
        cellAt(element, "0-1").focus();
        await pressKey(cellAt(element, "0-1"), "Enter");
        const line = editorRoot(element).querySelector('[data-id="notice"]');
        expect(line.textContent).toMatch(/^Locked: Bunk 1 /);
        expect(line.hasAttribute("data-behind")).toBe(false);
        expect(startedLine(element).hasAttribute("data-behind")).toBe(true);
        expect(undoRow(element).title).toBe(`Undo: ${label}`);
        undoRow(element).click();
        await undone(element);
      });

      it("the keyboard's Undo takes it back too", async () => {
        const element = await built();
        expect(undoRow(element).disabled).toBe(false);
        await pressKey(cellAt(element, "0-1"), "z", { ctrlKey: true });
        await undone(element);
      });
    });

    /** A Rebuild just made, which Edit's Undo offers to take back. */
    async function rebuilt() {
      const element = await render(week());
      saveWeekOnServer.mockImplementationOnce(
        keeping({
          conflict: false,
          scheduleId: SCHEDULE,
          revision: STARTED_AT,
          versionId: KEPT,
          locks: []
        })
      );
      action(element, "Rebuild").click();
      await until(() => !q(element, '[data-id="busy"]'));
      const undo = () => editorRoot(element).querySelector('[data-id="undo"]');
      expect(undo().title).toBe("Undo: Rebuilt Week 1");
      return { element, undo };
    }

    it("after a Rebuild and a saved hand edit, Undo takes back the edit and then nothing: the Rebuild stays", async () => {
      const { element, undo } = await rebuilt();
      const saves = (revision, row) =>
        saveSlots.mockResolvedValueOnce({
          conflicts: [],
          revision,
          schedule: {
            schedule: { id: SCHEDULE },
            days: week().days.map((day) => ({ ...day, rows: [row], locks: [] }))
          }
        });
      const settled = async (count) => {
        await until(() => saveSlots.mock.calls.length === count);
        await until(() => q(element, '[data-id="week-editor"]').settled);
        await flush();
      };
      saves("2026-06-29:3", "1,");
      await press(cellAt(element, "0-1"), "Delete");
      await settled(1);
      expect(undo().title).toMatch(/Swim|Cleared/);
      saves("2026-06-29:4", "1,2");
      undo().click();
      await settled(2);
      expect(cellAt(element, "0-1").textContent).toContain("Swim");
      expect(undo().disabled).toBe(true);
      undo().click();
      await flush();
      expect(undoBuild).not.toHaveBeenCalled();
      expect(saveSlots).toHaveBeenCalledTimes(2);
    });

    it("after a Rebuild and a Lock, Undo is off: it never takes the Lock with the Rebuild", async () => {
      const { element, undo } = await rebuilt();
      setLocksOnServer.mockResolvedValue({
        conflict: false,
        revision: "2026-06-29:3",
        schedule: {
          schedule: { id: SCHEDULE },
          days: week({ locked: true }).days
        }
      });
      lockRows(element)
        .find((row) => row.textContent.trim().startsWith("Lock "))
        .click();
      await until(() => lockAt(element, "0-1") === "Locked");
      expect(undo().disabled).toBe(true);
      expect(startedLine(element)).toBeNull();
    });

    // GEN-10.12 (Greg 2026-11-12): Rebuild keeps the schedule it replaces as a version, with Undo.
    it("Rebuild goes at once and offers Undo, which brings back the schedule it kept", async () => {
      const element = await render(week({ locked: true }));
      saveWeekOnServer.mockImplementationOnce(
        keeping({
          conflict: false,
          scheduleId: SCHEDULE,
          revision: STARTED_AT,
          versionId: KEPT,
          locks: []
        })
      );
      action(element, "Rebuild").click();
      await until(() => !q(element, '[data-id="busy"]'));
      expect(q(element, '[data-id="confirm"]')).toBeNull();
      expect(startedLine(element).textContent).toContain("Rebuilt Week 1");
      expect(undoButton(element).getAttribute("aria-label")).toBe(
        "Undo Rebuilt Week 1"
      );
      expect(element.shadowRoot.activeElement).toBe(undoButton(element));
      undoBuild.mockResolvedValue([]);
      getInputs.mockResolvedValue(week({ locked: true, revision: "x:3" }));
      undoButton(element).click();
      await until(() => !versions(element).busy);
      expect(undoBuild).toHaveBeenCalledWith({
        scheduleId: SCHEDULE,
        versionId: KEPT,
        seenRevisions: STARTED_AT
      });
      expect(notice(element)).toBe("Undone: Rebuilt Week 1.");
    });

    it("Undo brings back the version Start over kept, locks and all, and says so", async () => {
      const element = await render(week({ locked: true }));
      await startOver(element);
      undoBuild.mockResolvedValue([]);
      getInputs.mockResolvedValue(week({ locked: true, revision: "x:3" }));
      undoButton(element).click();
      await until(() => !versions(element).busy);
      expect(undoBuild).toHaveBeenCalledWith({
        scheduleId: SCHEDULE,
        versionId: KEPT,
        seenRevisions: STARTED_AT
      });
      expect(lockAt(element, "0-1")).toBe("Locked");
      expect(notice(element)).toBe("Undone: Started Week 1 over.");
      // The line goes with the week it was about; focus goes to Edit, where Undo is.
      expect(startedLine(element)).toBeNull();
      expect(editorRoot(element).activeElement).toBe(
        q(element, '[data-id="edit-menu"]')
      );
    });

    it("CORE-6.1: Undo lists what the version it brings back had no room for", async () => {
      const element = await render(week({ locked: true }));
      await startOver(element);
      undoBuild.mockResolvedValue(["Art · Bunk 3 · Monday · Morning"]);
      getInputs.mockResolvedValue(week({ locked: true, revision: "x:3" }));
      undoButton(element).click();
      await until(() => !versions(element).busy);
      expect(q(element, '[data-id="not-placed"]').textContent).toContain(
        "Art · Bunk 3 · Monday · Morning"
      );
    });

    // Word walk W4: a new message replaces the old one on the message row.
    it("Start over after an Undo shows only its own line, not the Undone line beside it", async () => {
      const element = await render(week({ locked: true }));
      await startOver(element);
      undoBuild.mockResolvedValue([]);
      getInputs.mockResolvedValue(week({ locked: true, revision: "x:3" }));
      undoButton(element).click();
      await until(() => !versions(element).busy);
      expect(notice(element)).toBe("Undone: Started Week 1 over.");
      await startOver(element);
      expect(startedLine(element).textContent).toContain("Started Week 1 over");
      expect(notice(element)).toBeNull();
    });

    // Word walk W4: status lines clear when the screen changes.
    it("leaving the screen empties its message row", async () => {
      const element = await render(week({ locked: true }));
      await startOver(element);
      undoBuild.mockResolvedValue([]);
      getInputs.mockResolvedValue(week({ locked: true, revision: "x:3" }));
      undoButton(element).click();
      await until(() => !versions(element).busy);
      await startOver(element);
      expect(startedLine(element)).not.toBeNull();
      element.leave();
      await flush();
      expect(startedLine(element)).toBeNull();
      expect(notice(element)).toBeNull();
    });

    it("Undo refused because someone else saved since changes nothing and offers Reload", async () => {
      const element = await render(week());
      await startOver(element);
      undoBuild.mockResolvedValue(null);
      undoButton(element).click();
      await flush();
      expect(q(element, '[data-id="restore-refused"]')).not.toBeNull();
      expect(startedLine(element)).toBeNull();
    });

    it("the Undo line goes once the week is saved again", async () => {
      const element = await render(week());
      await startOver(element);
      saveWeekOnServer.mockImplementationOnce(
        keeping({
          conflict: false,
          scheduleId: SCHEDULE,
          revision: "2026-06-29:3",
          versionId: null,
          locks: []
        })
      );
      action(element, "FillOpen").click();
      await until(() => !q(element, '[data-id="busy"]'));
      expect(startedLine(element)).toBeNull();
    });

    it("no Undo when the server kept no version", async () => {
      const element = await render(week());
      saveWeekOnServer.mockImplementationOnce(
        keeping({
          conflict: false,
          scheduleId: SCHEDULE,
          revision: STARTED_AT,
          versionId: null,
          locks: []
        })
      );
      action(element, "StartOver").click();
      await until(() => !q(element, '[data-id="busy"]'));
      expect(startedLine(element)).toBeNull();
    });
  });

  it("a build reads the list again (Rebuild keeps a version first)", async () => {
    const element = await render(week());
    getVersions.mockClear();
    saveWeekOnServer.mockImplementation(
      keeping({
        conflict: false,
        scheduleId: SCHEDULE,
        revision: "2026-06-29:2",
        versionId: "a0S000000000024AAA",
        locks: []
      })
    );
    action(element, "TryAnother").click();
    await until(() => getVersions.mock.calls.length > 0);
    expect(getVersions).toHaveBeenCalledTimes(1);
  });

  it("publishing reads the list again (a replaced copy is a version now)", async () => {
    const element = await render(week());
    getVersions.mockClear();
    previewPublish.mockResolvedValue({
      revisions: REVISION,
      published: null,
      changes: [],
      changeCount: 0,
      moreLines: 0
    });
    publish.mockResolvedValue({
      published: {
        id: "a0S000000000009AAA",
        publishedAt: "2026-10-18T14:04:00.000Z",
        publishedBy: "Pat",
        origin: "Generated"
      }
    });
    publishButton(element).click();
    await flush();
    expect(publish).toHaveBeenCalledTimes(1);
    expect(getVersions).toHaveBeenCalledTimes(1);
  });

  it("unpublishing reads the list again (the copy is kept there, marked Published)", async () => {
    const inputs = week();
    inputs.published = {
      id: "a0S000000000009AAA",
      publishedAt: "2026-10-18T14:04:00.000Z",
      publishedBy: "Pat",
      origin: "Generated",
      changedSince: false
    };
    const element = await render(inputs);
    getVersions.mockClear();
    unpublish.mockResolvedValue({ publishedChanged: false });
    q(element, '[data-id="unpublish"]').click();
    await flush();
    q(element, '[data-id="unpublish-ask"]').dispatchEvent(
      new CustomEvent("answer", { detail: { yes: true } })
    );
    await flush();
    expect(unpublish).toHaveBeenCalledTimes(1);
    expect(getVersions).toHaveBeenCalledTimes(1);
  });

  it("Versions wait while a build, a hand edit, a Lock or a publish is on its way", async () => {
    // A build.
    let element = await render(week());
    saveWeekOnServer.mockReturnValue(new Promise(() => {}));
    action(element, "TryAnother").click();
    await until(() => saveWeekOnServer.mock.calls.length > 0);
    expect(versions(element).busy).toBe(true);
    await restore(element);
    expect(restoreVersion).not.toHaveBeenCalled();
    document.body.removeChild(element);
    // A hand edit.
    element = await render(week());
    saveSlots.mockReturnValue(new Promise(() => {}));
    await press(cellAt(element, "0-1"), "Delete");
    expect(versions(element).busy).toBe(true);
    document.body.removeChild(element);
    // A Lock.
    element = await render(week());
    setLocksOnServer.mockReturnValue(new Promise(() => {}));
    lockRows(element)
      .find((row) => row.textContent.trim().startsWith("Lock "))
      .click();
    await flush();
    expect(versions(element).busy).toBe(true);
    document.body.removeChild(element);
    // A publish.
    element = await render(week());
    previewPublish.mockReturnValue(new Promise(() => {}));
    publishButton(element).click();
    await flush();
    expect(versions(element).busy).toBe(true);
    await fire(element, "delete", { id: MINE });
    expect(deleteVersion).not.toHaveBeenCalled();
  });

  it("delete takes the version away from this week's Generated Schedule and says so", async () => {
    const element = await render();
    deleteVersion.mockResolvedValue(undefined);
    getVersions.mockClear();
    getVersions.mockResolvedValue([VERSIONS[1]]);
    await fire(element, "delete", { id: MINE });
    expect(deleteVersion).toHaveBeenCalledWith({
      scheduleId: SCHEDULE,
      versionId: MINE
    });
    expect(getVersions).toHaveBeenCalledTimes(1);
    expect(versions(element).versions).toEqual([VERSIONS[1]]);
    expect(notice(element)).toBe("Deleted Before the trip.");
  });

  it("after a delete, focus goes to the next version once the list without it is back", async () => {
    const element = await render();
    deleteVersion.mockResolvedValue(undefined);
    const list = slow();
    getVersions.mockReturnValueOnce(list.promise);
    await openList(element);
    const panel = listRoot(element);
    const del = panel.querySelector('[data-action="delete"]');
    del.click();
    await flush();
    del.click();
    await flush();
    // Deleted on the server, the list not back yet: still busy, so focus waits for it.
    expect(deleteVersion).toHaveBeenCalled();
    expect(versions(element).busy).toBe(true);
    list.answer([VERSIONS[1]]);
    await flush();
    const restoreNext = panel.querySelector('[data-action="open"]');
    expect(restoreNext.getAttribute("aria-label")).toBe(
      "Restore Published Oct 18, 10:04 AM"
    );
    expect(panel.activeElement).toBe(restoreNext);
  });

  it("rename renames the version and reads the list again", async () => {
    const element = await render();
    renameSchedule.mockResolvedValue(undefined);
    getVersions.mockClear();
    const onDone = jest.fn();
    await fire(element, "rename", {
      id: HISTORY,
      name: "First publish",
      onDone
    });
    expect(renameSchedule).toHaveBeenCalledWith({
      scheduleId: HISTORY,
      name: "First publish"
    });
    expect(onDone).toHaveBeenCalledWith(true);
    expect(getVersions).toHaveBeenCalledTimes(1);
  });

  it("another week shows none of this week's versions, and nothing as on screen now", async () => {
    const element = await render(week());
    restoreVersion.mockResolvedValue([]);
    getInputs.mockResolvedValue(week({ revision: RESTORED_AT }));
    await restore(element);
    expect(versions(element).openId).toBe(MINE);
    // Week 2, saved at the same revision text, while its own list is still on its way.
    getVersions.mockReturnValue(new Promise(() => {}));
    element.setup = {
      ...SETUP,
      weeks: [{ Id: "a0K000000000002AAA", Name: "Week 2" }]
    };
    await flush();
    expect(versions(element).versions).toEqual([]);
    expect(versions(element).openId).toBeFalsy();
  });

  it("a list read for the week before is not shown for this one", async () => {
    const late = slow();
    getInputs.mockResolvedValue(week());
    getVersions.mockReturnValueOnce(late.promise).mockResolvedValue([]);
    const element = createElement("c-generated-schedule", {
      is: GeneratedSchedule
    });
    element.terms = terms;
    element.setup = SETUP;
    document.body.appendChild(element);
    await flush();
    // The season read again with another week: the screen moves on to it, and its list is empty.
    element.setup = {
      ...SETUP,
      weeks: [{ Id: "a0K000000000002AAA", Name: "Week 2" }]
    };
    await flush();
    expect(getVersions).toHaveBeenLastCalledWith({
      programId: PROGRAM,
      weekId: "a0K000000000002AAA"
    });
    late.answer(VERSIONS);
    await flush();
    expect(versions(element).versions).toEqual([]);
  });

  // WEEK-6.7: a change made here is told to the page, which tells the other screens; one made
  // elsewhere is read here without a reload.
  describe("WEEK-6.7: a change on one screen shows on the others", () => {
    it("WEEK-6.7: a Rebuild tells the page its week's versions changed (the one it kept)", async () => {
      const element = await render(week());
      const heard = [];
      element.addEventListener("scheduleschanged", (e) => heard.push(e.detail));
      saveWeekOnServer.mockImplementationOnce(
        keeping({
          conflict: false,
          scheduleId: SCHEDULE,
          revision: "2026-06-29:2",
          versionId: "a0S000000000026AAA",
          locks: []
        })
      );
      action(element, "Rebuild").click();
      await until(() => !q(element, '[data-id="busy"]'));
      expect(heard).toEqual([
        { weekId: WEEK, programId: PROGRAM, season: false }
      ]);
    });

    it("WEEK-6.7: a version renamed on another screen is read again here, for this week only", async () => {
      const element = await render(week());
      getVersions.mockClear();
      element.readVersions({
        weekId: "a0W000000000099AAA",
        programId: PROGRAM
      });
      await flush();
      expect(getVersions).not.toHaveBeenCalled();
      getVersions.mockResolvedValue([{ ...VERSIONS[0], name: "Trip week" }]);
      element.readVersions({ weekId: WEEK, programId: PROGRAM });
      await flush();
      expect(getVersions).toHaveBeenCalledWith({
        programId: PROGRAM,
        weekId: WEEK
      });
      expect(versions(element).versions[0].name).toBe("Trip week");
    });
  });
});
