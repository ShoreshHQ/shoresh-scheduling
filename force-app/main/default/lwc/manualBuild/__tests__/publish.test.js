import { createElement } from "lwc";
import ManualBuild from "c/manualBuild";
import getDraft from "@salesforce/apex/ManualBuildController.getDraft";
import saveSlots from "@salesforce/apex/ManualBuildController.saveSlots";
import previewPublish from "@salesforce/apex/ManualBuildController.previewPublish";
import publish from "@salesforce/apex/ManualBuildController.publish";
import unpublish from "@salesforce/apex/ManualBuildController.unpublish";
import restoreVersion from "@salesforce/apex/ManualBuildController.restoreVersion";
import getVersions from "@salesforce/apex/SchedulesController.getVersions";
import { buildTerms } from "c/terms";
import { nsRecord } from "test-support/namespace";
import { find, versionsOf, editorRoot } from "test-support/week-editor";
import {
  WITH_SOCCER,
  WITH_SWIM,
  day,
  draft
} from "../../weekEditor/__tests__/data/draftFixture";
import { flush } from "test-support/flush";

// Publish on Manual Build (Greg, Manual Build round 1 #1 and round 2 #4): the server previews,
// the screen asks when there is something to show (what changes, what is still to do), and
// publishes the week the preview showed. Synthetic camp: draftFixture.

const apex = () => ({ default: jest.fn() });
jest.mock("@salesforce/apex/ManualBuildController.getDraft", () => apex(), {
  virtual: true
});
jest.mock(
  "@salesforce/apex/ManualBuildController.startBlankWeek",
  () => apex(),
  {
    virtual: true
  }
);
jest.mock("@salesforce/apex/ManualBuildController.saveSlots", () => apex(), {
  virtual: true
});
jest.mock("@salesforce/apex/ManualBuildController.addActivity", () => apex(), {
  virtual: true
});
jest.mock("@salesforce/apex/ManualBuildController.saveVersion", () => apex(), {
  virtual: true
});
jest.mock(
  "@salesforce/apex/ManualBuildController.restoreVersion",
  () => apex(),
  {
    virtual: true
  }
);
jest.mock(
  "@salesforce/apex/ManualBuildController.deleteVersion",
  () => apex(),
  {
    virtual: true
  }
);
jest.mock(
  "@salesforce/apex/ManualBuildController.getWeekSources",
  () => apex(),
  {
    virtual: true
  }
);
jest.mock(
  "@salesforce/apex/ManualBuildController.startFromWeek",
  () => apex(),
  {
    virtual: true
  }
);
jest.mock(
  "@salesforce/apex/ManualBuildController.previewPublish",
  () => apex(),
  {
    virtual: true
  }
);
jest.mock("@salesforce/apex/ManualBuildController.publish", () => apex(), {
  virtual: true
});
jest.mock("@salesforce/apex/ManualBuildController.unpublish", () => apex(), {
  virtual: true
});
jest.mock("@salesforce/apex/SchedulesController.getVersions", () => apex(), {
  virtual: true
});
jest.mock("@salesforce/apex/SchedulesController.renameSchedule", () => apex(), {
  virtual: true
});

const SETUP = {
  season: { Id: "se1", Name: "Summer 2026" },
  weeks: [
    { Id: "w1", Name: "Week 1" },
    { Id: "w2", Name: "Week 2" }
  ],
  programs: [
    {
      program: { Id: "p1", Name: "Main", Monday__c: true },
      divisions: [
        { division: { Id: "d1", Name: "Juniors" }, groups: [{ Id: "g1" }] }
      ],
      timeBlocks: [{ Id: "t1", Name: "Period 1" }]
    }
  ],
  activities: [{ Id: "a1", Name: "Swim" }],
  locations: []
};
const LABELS = [
  { term: "Group", singular: "Bunk", plural: "Bunks", isCustom: true }
];

// A finished week: every cell filled, no activity with a weekly target, nothing dotted.
const CRAFTS = {
  id: "a8",
  name: "Crafts",
  length: 1,
  notFor: [],
  minPerWeek: 0,
  maxPerWeek: null
};
const ARCHERY = { ...CRAFTS, id: "a9", name: "Archery" };
const FINISHED_ITEMS = [
  { kind: "F", id: "f1", name: "Flagpole", gone: false },
  { kind: "A", id: "a8", name: "Crafts", gone: false },
  { kind: "A", id: "a9", name: "Archery", gone: false }
];
// The week's revisions as the screen read it; a preview of the same week sends the same.
const REV = "2026-06-29:1,2026-06-30:1";
/** A week as the screen reads it, with its revisions. */
function read(start) {
  return { ...start, schedule: { ...start.schedule, revisions: REV } };
}
function finished(published = null) {
  const base = draft();
  return {
    ...base,
    activities: [CRAFTS, ARCHERY],
    published,
    schedule: {
      ...base.schedule,
      revisions: REV,
      days: [
        day("2026-06-29", FINISHED_ITEMS, ["1,2,3", "1,3,"]),
        day("2026-06-30", FINISHED_ITEMS, ["1,3,2", "1,2,"])
      ]
    }
  };
}
const PUBLISHED = {
  id: "pub1",
  publishedAt: "2026-10-18T10:00:00.000Z",
  publishedBy: "Pat Director",
  origin: "Manual",
  changedSince: false
};
const FIRST_PREVIEW = {
  revisions: REV,
  published: null,
  changes: [],
  changeCount: 0
};
const DONE = {
  published: PUBLISHED,
  draftChanged: false,
  publishedChanged: false,
  unchanged: false
};

async function render(first) {
  getDraft.mockResolvedValue(first);
  getVersions.mockResolvedValue([]);
  const element = createElement("c-manual-build", {
    is: ManualBuild
  });
  element.terms = buildTerms(LABELS);
  element.setup = nsRecord(SETUP);
  document.body.appendChild(element);
  await flush();
  return element;
}

const q = (element, selector) => find(element, selector);
/** The green Publish menu: where focus goes back to (Publish and Unpublish are its rows). */
const publishMenu = (element) => q(element, '[data-id="publish-menu"]');
const pending = () => {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
};
async function clickPublish(element) {
  q(element, '[data-id="publish"]').click();
  await flush();
}
const ask = (element) => q(element, '[data-id="publish-ask"]');
async function answer(element, yes) {
  ask(element).dispatchEvent(new CustomEvent("answer", { detail: { yes } }));
  await flush();
}
const notice = (element) => q(element, '[data-id="notice"]').textContent;
async function clearSwim(element) {
  q(element, '[data-id="edit-grid"]')
    .shadowRoot.querySelector('[data-cell="0-1"]')
    .dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Delete",
        bubbles: true,
        composed: true
      })
    );
  await flush();
}

describe("c-manual-build: Publish", () => {
  afterEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
    jest.clearAllMocks();
  });

  it("offers Publish once a week is open, and not before", async () => {
    const element = await render(null);
    expect(q(element, '[data-id="publish"]')).toBeNull();
    element.remove();
    const open = await render(finished());
    expect(q(open, '[data-id="publish"]').textContent.trim()).toBe("Publish");
    // Not published yet: no line saying when.
    expect(q(open, '[data-id="published"]')).toBeNull();
  });

  it("publishes a finished week's first publish at once, and says when and by whom", async () => {
    const element = await render(finished());
    previewPublish.mockResolvedValue(FIRST_PREVIEW);
    publish.mockResolvedValue(DONE);
    await clickPublish(element);
    expect(previewPublish).toHaveBeenCalledWith({ scheduleId: "d1" });
    expect(ask(element)).toBeNull();
    expect(publish).toHaveBeenCalledWith({
      scheduleId: "d1",
      seenRevisions: REV,
      seenPublishedId: null
    });
    expect(notice(element)).toBe("Published Week 1.");
    const line = q(element, '[data-id="published"]');
    expect(line.textContent).toContain("Published");
    expect(line.textContent).toContain("by Pat Director");
    expect(q(element, '[data-id="changed-since"]')).toBeNull();
    expect(q(element, '[data-id="publish"]').disabled).toBe(false);
  });

  it("the line beside Publish has a space between Published and the date", async () => {
    const element = await render(finished(PUBLISHED));
    const date = q(element, '[data-id="published"]').querySelector(
      "lightning-formatted-date-time"
    );
    expect(date.value).toBe(PUBLISHED.publishedAt);
    expect(date.previousSibling.textContent).toBe(
      "Published from Manual Build "
    );
    expect(date.nextSibling.textContent).toBe(" by Pat Director");
  });

  it("the line names the screen the week was published from (Greg, 2026-10-19)", async () => {
    const element = await render(
      finished({ ...PUBLISHED, origin: "Generated", changedSince: true })
    );
    const line = q(element, '[data-id="published"]');
    expect(
      line.querySelector("lightning-formatted-date-time").previousSibling
        .textContent
    ).toBe("Published from Generated Schedule ");
    // Changed since: the "needs a look" dot, its words for screen readers and on hover or focus.
    expect(line.querySelector('[data-id="changed-since"]').label).toBe(
      "Changed since"
    );
  });

  it("a week with no days holds Publish", async () => {
    const start = finished();
    start.schedule.days = [];
    const element = await render(start);
    expect(q(element, '[data-id="publish"]').disabled).toBe(true);
  });

  it("asks first when the week still has Open cells, naming them; Cancel publishes nothing", async () => {
    const element = await render(read(draft(WITH_SWIM, ["1,2,", "1,,"])));
    previewPublish.mockResolvedValue(FIRST_PREVIEW);
    await clickPublish(element);
    expect(ask(element).heading).toBe("Publish Week 1?");
    expect(ask(element).confirmLabel).toBe("Publish");
    expect(ask(element).lines).toContain("1 of 6 placed");
    // Publish waits for the answer.
    expect(q(element, '[data-id="publish"]').disabled).toBe(true);
    await answer(element, false);
    expect(publish).not.toHaveBeenCalled();
    expect(ask(element)).toBeNull();
    expect(q(element, '[data-id="publish"]').disabled).toBe(false);
  });

  // PUB-6.4
  it("names what is short under its count; choosing it publishes nothing and shows that activity", async () => {
    // Soccer twice a week: Bunk 1 has it once, Bunk 2 not at all.
    const element = await render(
      read({
        ...draft(WITH_SOCCER, ["1,2,", "1,,"]),
        activityRecords: nsRecord([
          {
            Id: "a3",
            Name: "Soccer",
            Length__c: 1,
            TimesPerWeekMin__c: 2,
            TimesPerWeekMax__c: 3
          }
        ])
      })
    );
    previewPublish.mockResolvedValue(FIRST_PREVIEW);
    await clickPublish(element);
    const { lines } = ask(element);
    const short = lines.find((line) => line.go && line.go.activityId);
    expect(short).toEqual({
      text: "Soccer: 3 short · 2 Bunks",
      go: { activityId: "a3" },
      sub: true
    });
    // Under its count.
    expect(lines[lines.indexOf(short) - 1]).toBe("3 short");
    ask(element).dispatchEvent(
      new CustomEvent("answer", { detail: { yes: false, go: short.go } })
    );
    await flush();
    expect(publish).not.toHaveBeenCalled();
    expect(ask(element)).toBeNull();
    expect(
      q(element, '[data-view="activity"]').getAttribute("aria-pressed")
    ).toBe("true");
  });

  it("publishing again lists what changes, and sends the published schedule the preview showed", async () => {
    const element = await render(
      finished({ ...PUBLISHED, changedSince: true })
    );
    expect(q(element, '[data-id="changed-since"]')).not.toBeNull();
    previewPublish.mockResolvedValue({
      revisions: REV,
      published: PUBLISHED,
      changes: ["Bunk 1 · Monday · Period 2: Swim → Crafts"],
      changeCount: 1
    });
    publish.mockResolvedValue({
      ...DONE,
      published: { ...PUBLISHED, id: "pub2" }
    });
    await clickPublish(element);
    expect(ask(element).heading).toBe("Publish Week 1 again?");
    expect(ask(element).lines).toEqual([
      "This replaces the published schedule. 1 cell changes:",
      "Bunk 1 · Monday · Period 2: Swim → Crafts"
    ]);
    expect(publish).not.toHaveBeenCalled();
    await answer(element, true);
    expect(publish).toHaveBeenCalledWith({
      scheduleId: "d1",
      seenRevisions: REV,
      seenPublishedId: "pub1"
    });
    expect(notice(element)).toBe("Published Week 1.");
    expect(q(element, '[data-id="changed-since"]')).toBeNull();
  });

  it("a week already published as it is says so and publishes nothing", async () => {
    // Marked changed since (an edit, then its undo): the server finds nothing changed.
    const element = await render(
      finished({ ...PUBLISHED, changedSince: true })
    );
    expect(q(element, '[data-id="changed-since"]')).not.toBeNull();
    previewPublish.mockResolvedValue({
      revisions: REV,
      published: PUBLISHED,
      changes: [],
      changeCount: 0
    });
    await clickPublish(element);
    expect(ask(element)).toBeNull();
    expect(publish).not.toHaveBeenCalled();
    expect(notice(element)).toBe("Week 1 is already published as it is.");
    expect(q(element, '[data-id="changed-since"]')).toBeNull();
  });

  it("refused because someone changed the week since: says nothing was published and reads it again", async () => {
    const element = await render(finished());
    previewPublish.mockResolvedValue(FIRST_PREVIEW);
    publish.mockResolvedValue({
      published: null,
      draftChanged: true,
      publishedChanged: false,
      unchanged: false
    });
    expect(getDraft).toHaveBeenCalledTimes(1);
    await clickPublish(element);
    expect(notice(element)).toBe(
      "Someone else changed this week since, so nothing was published."
    );
    expect(getDraft).toHaveBeenCalledTimes(2);
    expect(q(element, '[data-id="published"]')).toBeNull();
  });

  it("waits while an edit saves, and an edit marks the week changed since it was published", async () => {
    const element = await render({
      ...draft(WITH_SWIM, ["1,2,", "1,,"]),
      published: PUBLISHED
    });
    expect(q(element, '[data-id="changed-since"]')).toBeNull();
    const save = pending();
    saveSlots.mockReturnValue(save.promise);
    await clearSwim(element);
    expect(q(element, '[data-id="publish"]').disabled).toBe(true);
    expect(q(element, '[data-id="changed-since"]')).not.toBeNull();
    save.resolve({
      conflicts: [],
      schedule: draft(WITH_SWIM, ["1,,", "1,,"]).schedule
    });
    await flush();
    expect(q(element, '[data-id="publish"]').disabled).toBe(false);
  });

  it("edits and Versions wait while a publish is on its way, and its answer is shown", async () => {
    const element = await render(finished());
    const preview = pending();
    previewPublish.mockReturnValue(preview.promise);
    await clickPublish(element);
    expect(versionsOf(element).busy).toBe(true);
    await clearSwim(element);
    expect(saveSlots).not.toHaveBeenCalled();
    expect(notice(element)).toBe(
      "One moment: the week is being saved or restored."
    );
    const sent = pending();
    publish.mockReturnValue(sent.promise);
    preview.resolve(FIRST_PREVIEW);
    await flush();
    // Still waiting while the publish itself is on its way.
    await clearSwim(element);
    expect(saveSlots).not.toHaveBeenCalled();
    sent.resolve(DONE);
    await flush();
    expect(notice(element)).toBe("Published Week 1.");
    expect(q(element, '[data-id="published"]')).not.toBeNull();
    expect(versionsOf(element).busy).toBe(false);
  });

  it("Clear day, Copy day to… and Clear week wait while a publish is on its way", async () => {
    const element = await render(finished());
    const waiting = () =>
      ["clear-day", "copy-day", "clear-week"].map(
        (id) => q(element, `[data-id="${id}"]`).disabled
      );
    expect(waiting()).toEqual([false, false, false]);
    const preview = pending();
    previewPublish.mockReturnValue(preview.promise);
    await clickPublish(element);
    expect(waiting()).toEqual([true, true, true]);
    const sent = pending();
    publish.mockReturnValue(sent.promise);
    preview.resolve(FIRST_PREVIEW);
    await flush();
    expect(waiting()).toEqual([true, true, true]);
    sent.resolve(DONE);
    await flush();
    expect(waiting()).toEqual([false, false, false]);
  });

  it("a tool refused while a publish is on its way says nothing was done and offers no Undo", async () => {
    saveSlots.mockResolvedValue({
      conflicts: [],
      schedule: finished().schedule
    });
    const element = await render(finished());
    // An earlier edit, saved: Undo would take it back.
    await clearSwim(element);
    expect(saveSlots).toHaveBeenCalledTimes(1);
    const preview = pending();
    previewPublish.mockReturnValue(preview.promise);
    await clickPublish(element);
    // A tool run all the same (a click that got past the waiting button).
    q(element, '[data-id="week-editor"]').runTool({
      kind: "clear",
      dates: ["2026-06-29", "2026-06-30"],
      name: "Week 1",
      inWeek: true
    });
    await flush();
    expect(saveSlots).toHaveBeenCalledTimes(1);
    expect(q(element, '[data-id="tool-notice"]')).toBeNull();
    expect(notice(element)).toBe(
      "One moment: the week is being saved or restored."
    );
    publish.mockResolvedValue(DONE);
    preview.resolve(FIRST_PREVIEW);
    await flush();
    // Undo still takes back the earlier edit, one step: no step was added for the tool.
    q(element, '[data-id="undo"]').click();
    await flush();
    expect(saveSlots).toHaveBeenCalledTimes(2);
    expect(q(element, '[data-id="undo"]').disabled).toBe(true);
  });

  it("a refusal during a publish is shown after edits were held back", async () => {
    const element = await render(finished());
    previewPublish.mockResolvedValue(FIRST_PREVIEW);
    const sent = pending();
    publish.mockReturnValue(sent.promise);
    await clickPublish(element);
    await clearSwim(element);
    sent.resolve({
      published: null,
      draftChanged: true,
      publishedChanged: false,
      unchanged: false
    });
    await flush();
    expect(notice(element)).toBe(
      "Someone else changed this week since, so nothing was published."
    );
    expect(getDraft).toHaveBeenCalledTimes(2);
  });

  it("the week and program can't change, and coming back to the window doesn't reload, while publishing", async () => {
    const element = await render(finished());
    const preview = pending();
    previewPublish.mockReturnValue(preview.promise);
    await clickPublish(element);
    expect(q(element, '[data-id="week"]').disabled).toBe(true);
    window.dispatchEvent(new CustomEvent("focus"));
    await flush();
    expect(getDraft).toHaveBeenCalledTimes(1);
    preview.resolve({
      revisions: REV,
      published: PUBLISHED,
      changes: ["Bunk 1 · Monday · Period 2: Swim → Crafts"],
      changeCount: 1
    });
    await flush();
    // Still publishing while the question is open.
    expect(q(element, '[data-id="week"]').disabled).toBe(true);
    window.dispatchEvent(new CustomEvent("focus"));
    await flush();
    expect(getDraft).toHaveBeenCalledTimes(1);
    await answer(element, false);
    expect(q(element, '[data-id="week"]').disabled).toBe(false);
  });

  async function chooseWeek2(element, next) {
    getDraft.mockResolvedValue(next);
    // Even if a change got past the locked picker, an answer for Week 1 isn't shown on Week 2.
    q(element, '[data-id="week"]').dispatchEvent(
      new CustomEvent("change", { detail: { value: "w2" } })
    );
    await flush();
  }

  it("a publish answered after another week is shown isn't shown on that week", async () => {
    const element = await render(finished());
    previewPublish.mockResolvedValue(FIRST_PREVIEW);
    const sent = pending();
    publish.mockReturnValue(sent.promise);
    await clickPublish(element);
    await chooseWeek2(element, finished());
    sent.resolve(DONE);
    await flush();
    // Week 2 was never published: no line saying it was.
    expect(q(element, '[data-id="published"]')).toBeNull();
  });

  // WEEK-6.7: a publish or unpublish is told to the page (which reads the season again for the
  // other screens), also one answered once another week is shown, for the week it was for; the
  // season read it asked for doesn't read this screen's own week again.
  it("WEEK-6.7: a publish is told to the page, and the season read it asks for doesn't read the week again here", async () => {
    const element = await render(finished());
    const heard = [];
    element.addEventListener("scheduleschanged", (e) => heard.push(e.detail));
    previewPublish.mockResolvedValue(FIRST_PREVIEW);
    publish.mockResolvedValue(DONE);
    await clickPublish(element);
    expect(heard).toEqual([{ weekId: "w1", programId: "p1", season: true }]);
    getDraft.mockClear();
    getVersions.mockClear();
    element.setup = nsRecord(SETUP);
    await flush();
    expect(getDraft).not.toHaveBeenCalled();
    expect(getVersions).not.toHaveBeenCalled();
    // The next season read (setup changed elsewhere) reads the week as usual.
    element.setup = nsRecord(SETUP);
    await flush();
    expect(getDraft).toHaveBeenCalledTimes(1);
  });

  it("WEEK-6.7: setup saved on another screen while a publish is on its way reads the week once it is over", async () => {
    const element = await render(finished());
    const preview = pending();
    previewPublish.mockReturnValue(preview.promise);
    publish.mockResolvedValue(DONE);
    await clickPublish(element);
    getDraft.mockClear();
    element.setup = nsRecord({ ...SETUP });
    await flush();
    expect(getDraft).not.toHaveBeenCalled();
    preview.resolve(FIRST_PREVIEW);
    await flush();
    expect(publish).toHaveBeenCalledTimes(1);
    expect(getDraft).toHaveBeenCalledTimes(1);
  });

  // WEEK-6.16
  it("a focus missed while hidden, shown again while a publish is on its way, reads the week once it is over", async () => {
    const element = await render(finished());
    const preview = pending();
    previewPublish.mockReturnValue(preview.promise);
    publish.mockResolvedValue(DONE);
    element.offScreen = true;
    window.dispatchEvent(new CustomEvent("focus"));
    await flush();
    await clickPublish(element);
    getDraft.mockClear();
    element.offScreen = false;
    await flush();
    expect(getDraft).not.toHaveBeenCalled();
    preview.resolve(FIRST_PREVIEW);
    await flush();
    expect(publish).toHaveBeenCalledTimes(1);
    expect(getDraft).toHaveBeenCalledTimes(1);
  });

  it("WEEK-6.7: a publish answered after another week is shown is still told, for the week published; a refused one is not", async () => {
    const element = await render(finished());
    const heard = [];
    element.addEventListener("scheduleschanged", (e) => heard.push(e.detail));
    previewPublish.mockResolvedValue(FIRST_PREVIEW);
    const sent = pending();
    publish.mockReturnValue(sent.promise);
    await clickPublish(element);
    await chooseWeek2(element, finished());
    sent.resolve(DONE);
    await flush();
    expect(heard).toEqual([{ weekId: "w1", programId: "p1", season: true }]);
    // Refused: nothing changed, so no one is told.
    const refused = pending();
    publish.mockReturnValue(refused.promise);
    await clickPublish(element);
    getDraft.mockResolvedValue(finished());
    q(element, '[data-id="week"]').dispatchEvent(
      new CustomEvent("change", { detail: { value: "w1" } })
    );
    await flush();
    refused.resolve({ ...DONE, draftChanged: true });
    await flush();
    expect(heard).toHaveLength(1);
  });

  it("WEEK-6.7: an unpublish answered after another week is shown is still told, for the week it was for", async () => {
    const element = await render(finished(PUBLISHED));
    const heard = [];
    element.addEventListener("scheduleschanged", (e) => heard.push(e.detail));
    const sent = pending();
    unpublish.mockReturnValue(sent.promise);
    q(element, '[data-id="unpublish"]').click();
    await flush();
    q(element, '[data-id="unpublish-ask"]').dispatchEvent(
      new CustomEvent("answer", { detail: { yes: true } })
    );
    await flush();
    await chooseWeek2(element, finished());
    sent.resolve({ published: null, publishedChanged: false });
    await flush();
    expect(heard).toEqual([{ weekId: "w1", programId: "p1", season: true }]);
  });

  it("after a Restore, the toolbar says whether the week matches what was published", async () => {
    const element = await render(finished(PUBLISHED));
    getVersions.mockResolvedValue([
      { id: "v1", name: "Before the trip", createdDate: "2026-10-17T10:00:00Z" }
    ]);
    // Opening the week read its versions before this list was set: read it again.
    window.dispatchEvent(new CustomEvent("focus"));
    await flush();
    expect(q(element, '[data-id="changed-since"]')).toBeNull();
    restoreVersion.mockResolvedValue({
      ...finished({ ...PUBLISHED, changedSince: true }),
      changedSince: false
    });
    versionsOf(element).dispatchEvent(
      new CustomEvent("open", { detail: { id: "v1" } })
    );
    await flush();
    expect(restoreVersion).toHaveBeenCalled();
    expect(q(element, '[data-id="changed-since"]')).not.toBeNull();
  });

  it("focus goes back to Publish when the question closes", async () => {
    const element = await render(read(draft(WITH_SWIM, ["1,2,", "1,,"])));
    previewPublish.mockResolvedValue(FIRST_PREVIEW);
    await clickPublish(element);
    expect(ask(element)).not.toBeNull();
    await answer(element, false);
    expect(element.shadowRoot.activeElement).toBe(publishMenu(element));
    publish.mockResolvedValue(DONE);
    await clickPublish(element);
    await answer(element, true);
    expect(notice(element)).toBe("Published Week 1.");
    expect(element.shadowRoot.activeElement).toBe(publishMenu(element));
  });

  /** The green word itself (the button in the menu's own shadow), and whether its menu is shut. */
  const theWord = (element) =>
    publishMenu(element)
      .shadowRoot.querySelector('[data-id="menu"]')
      .shadowRoot.querySelector('[data-id="button"]');
  const wordHasFocus = (element) => {
    const menu =
      publishMenu(element).shadowRoot.querySelector('[data-id="menu"]');
    return (
      element.shadowRoot.activeElement === publishMenu(element) &&
      publishMenu(element).shadowRoot.activeElement === menu &&
      menu.shadowRoot.activeElement === theWord(element)
    );
  };

  it("the menu opened by hand and Publish chosen: Cancel puts focus on the Publish word, the menu shut", async () => {
    const element = await render(read(draft(WITH_SWIM, ["1,2,", "1,,"])));
    previewPublish.mockResolvedValue(FIRST_PREVIEW);
    theWord(element).click();
    await flush();
    expect(theWord(element).getAttribute("aria-expanded")).toBe("true");
    await clickPublish(element);
    expect(ask(element)).not.toBeNull();
    await answer(element, false);
    expect(wordHasFocus(element)).toBe(true);
    expect(theWord(element).getAttribute("aria-expanded")).toBe("false");
  });

  it("the menu opened by hand and Publish refused (someone else saved): focus lands on the Publish word, the menu shut", async () => {
    const element = await render(finished());
    previewPublish.mockResolvedValue({
      ...FIRST_PREVIEW,
      revisions: "2026-06-29:2,2026-06-30:1"
    });
    theWord(element).click();
    await flush();
    await clickPublish(element);
    expect(ask(element)).toBeNull();
    expect(wordHasFocus(element)).toBe(true);
    expect(theWord(element).getAttribute("aria-expanded")).toBe("false");
  });

  it("a week someone else saved since the screen read it is shown first, not published", async () => {
    const element = await render(finished());
    // The server's week is newer than the one on screen.
    previewPublish.mockResolvedValue({
      ...FIRST_PREVIEW,
      revisions: "2026-06-29:2,2026-06-30:1"
    });
    await clickPublish(element);
    expect(publish).not.toHaveBeenCalled();
    expect(ask(element)).toBeNull();
    expect(notice(element)).toBe(
      "Someone else changed this week since, so nothing was published."
    );
    // The week is read again, for the director to see.
    expect(getDraft).toHaveBeenCalledTimes(2);
    expect(q(element, '[data-id="publish"]').disabled).toBe(false);
  });

  it("publishing again lists the schedule it replaced in Versions straight away", async () => {
    const element = await render(
      finished({ ...PUBLISHED, changedSince: true })
    );
    expect(versionsOf(element).versions).toEqual([]);
    previewPublish.mockResolvedValue({
      revisions: REV,
      published: PUBLISHED,
      changes: ["Bunk 1 · Monday · Period 2: Swim → Crafts"],
      changeCount: 1
    });
    publish.mockResolvedValue({
      ...DONE,
      published: { ...PUBLISHED, id: "pub2" }
    });
    const replaced = {
      id: "pub1",
      name: "Published Oct 18, 10:00 AM",
      createdDate: "2026-10-18T10:00:00Z"
    };
    getVersions.mockResolvedValue([replaced]);
    await clickPublish(element);
    await answer(element, true);
    expect(notice(element)).toBe("Published Week 1.");
    expect(versionsOf(element).versions).toEqual([replaced]);
  });

  /** Someone else cleared Bunk 1's first activity on Monday: one cell Open. */
  function theirs(published = null) {
    const week = finished(published);
    week.schedule.days[0] = day("2026-06-29", FINISHED_ITEMS, ["1,,3", "1,3,"]);
    return week;
  }
  const cellText = (element, key) =>
    q(element, '[data-id="edit-grid"]')
      .shadowRoot.querySelector(`[data-cell="${key}"]`)
      .querySelector(".cell-name").textContent;

  it("Publish waits while the week is read again, so its question is about the week as it is", async () => {
    const element = await render(finished());
    const reload = pending();
    getDraft.mockReturnValueOnce(reload.promise);
    // Coming back to the window reads the week again.
    window.dispatchEvent(new CustomEvent("focus"));
    await flush();
    expect(getDraft).toHaveBeenCalledTimes(2);
    expect(q(element, '[data-id="publish"]').disabled).toBe(true);
    previewPublish.mockResolvedValue(FIRST_PREVIEW);
    publish.mockResolvedValue(DONE);
    await clickPublish(element);
    expect(previewPublish).not.toHaveBeenCalled();
    // The week as it is: someone else left a cell Open.
    reload.resolve(theirs());
    await flush();
    expect(cellText(element, "0-1")).toBe("Open");
    expect(q(element, '[data-id="publish"]').disabled).toBe(false);
    await clickPublish(element);
    // A first publish of a finished week would go at once; this one asks about the Open cell.
    expect(publish).not.toHaveBeenCalled();
    expect(ask(element).lines.join(" ")).toMatch(/\d+ of \d+ placed/);
    await answer(element, false);
  });

  it("Publish waits while a failed save reads the week again", async () => {
    const element = await render(finished());
    expect(cellText(element, "0-1")).toBe("Crafts");
    saveSlots.mockRejectedValue({ body: { message: "Not saved." } });
    const reload = pending();
    getDraft.mockReturnValueOnce(reload.promise);
    await clearSwim(element);
    expect(getDraft).toHaveBeenCalledTimes(2);
    expect(q(element, '[data-id="publish"]').disabled).toBe(true);
    // What is saved: Crafts, as before the save that failed.
    reload.resolve(finished());
    await flush();
    expect(cellText(element, "0-1")).toBe("Crafts");
    expect(q(element, '[data-id="publish"]').disabled).toBe(false);
  });

  it("a reload that starts while the question is open is dropped while publishing, then read again", async () => {
    const element = await render(
      finished({ ...PUBLISHED, changedSince: true })
    );
    previewPublish.mockResolvedValue({
      revisions: REV,
      published: PUBLISHED,
      changes: ["Bunk 1 · Monday · Period 2: Swim → Crafts"],
      changeCount: 1
    });
    await clickPublish(element);
    expect(ask(element)).not.toBeNull();
    // The editor reads the week again (a save that failed) while the question is open.
    const reload = pending();
    getDraft.mockReturnValueOnce(reload.promise);
    q(element, '[data-id="week-editor"]').dispatchEvent(
      new CustomEvent("reload")
    );
    await flush();
    expect(getDraft).toHaveBeenCalledTimes(2);
    const sent = pending();
    publish.mockReturnValue(sent.promise);
    await answer(element, true);
    // Read before this publish: its answer isn't shown while the publish is on its way.
    reload.resolve(theirs(PUBLISHED));
    await flush();
    expect(cellText(element, "0-1")).toBe("Crafts");
    // Once published, the week is read again: what the reload was for is shown then.
    getDraft.mockResolvedValue(theirs({ ...PUBLISHED, id: "pub2" }));
    sent.resolve({ ...DONE, published: { ...PUBLISHED, id: "pub2" } });
    await flush();
    expect(getDraft).toHaveBeenCalledTimes(3);
    expect(cellText(element, "0-1")).toBe("Open");
    expect(q(element, '[data-id="published"]')).not.toBeNull();
  });

  it("a refused publish after a dropped reload reads the week once, not twice", async () => {
    const element = await render(
      finished({ ...PUBLISHED, changedSince: true })
    );
    previewPublish.mockResolvedValue({
      revisions: REV,
      published: PUBLISHED,
      changes: ["Bunk 1 · Monday · Period 2: Swim → Crafts"],
      changeCount: 1
    });
    await clickPublish(element);
    const reload = pending();
    getDraft.mockReturnValueOnce(reload.promise);
    q(element, '[data-id="week-editor"]').dispatchEvent(
      new CustomEvent("reload")
    );
    await flush();
    expect(getDraft).toHaveBeenCalledTimes(2);
    publish.mockResolvedValue({
      published: null,
      draftChanged: true,
      publishedChanged: false,
      unchanged: false
    });
    getDraft.mockResolvedValue(theirs(PUBLISHED));
    await answer(element, true);
    expect(notice(element)).toBe(
      "Someone else changed this week since, so nothing was published."
    );
    // The refusal reads the week again; the dropped reload needs no read of its own.
    expect(getDraft).toHaveBeenCalledTimes(3);
    reload.resolve(finished());
    await flush();
    expect(getDraft).toHaveBeenCalledTimes(3);
    expect(cellText(element, "0-1")).toBe("Open");
  });

  it("an open Publish box goes when the season read again leaves no week to show", async () => {
    const element = await render(
      finished({ ...PUBLISHED, changedSince: true })
    );
    previewPublish.mockResolvedValue({
      revisions: REV,
      published: PUBLISHED,
      changes: ["Bunk 1 · Monday · Period 2: Swim → Crafts"],
      changeCount: 1
    });
    await clickPublish(element);
    expect(ask(element)).not.toBeNull();
    element.setup = nsRecord({ ...SETUP, weeks: [] });
    await flush();
    expect(ask(element)).toBeNull();
    expect(publish).not.toHaveBeenCalled();
  });

  it("focus goes back to Publish when it finishes without asking: published, already published, or failed", async () => {
    const element = await render(finished());
    const publishButton = () => q(element, '[data-id="publish"]');
    previewPublish.mockResolvedValue(FIRST_PREVIEW);
    publish.mockResolvedValue(DONE);
    await clickPublish(element);
    expect(notice(element)).toBe("Published Week 1.");
    expect(element.shadowRoot.activeElement).toBe(publishMenu(element));
    publishButton().blur();
    // Focus coming back read the week again (jsdom's window focus): done before the next click.
    await flush();
    previewPublish.mockResolvedValue({
      revisions: REV,
      published: PUBLISHED,
      changes: [],
      changeCount: 0
    });
    await clickPublish(element);
    expect(notice(element)).toBe("Week 1 is already published as it is.");
    expect(element.shadowRoot.activeElement).toBe(publishMenu(element));
    publishButton().blur();
    await flush();
    previewPublish.mockRejectedValue({ body: { message: "No access." } });
    await clickPublish(element);
    expect(q(element, '[data-id="build-error"]')).not.toBeNull();
    expect(element.shadowRoot.activeElement).toBe(publishMenu(element));
  });

  it("focus goes back to Publish once a refused publish has read the week again", async () => {
    const element = await render(finished());
    const publishButton = () => q(element, '[data-id="publish"]');
    previewPublish.mockResolvedValue(FIRST_PREVIEW);
    publish.mockResolvedValue({
      published: null,
      draftChanged: true,
      publishedChanged: false,
      unchanged: false
    });
    const reload = pending();
    getDraft.mockReturnValueOnce(reload.promise);
    await clickPublish(element);
    expect(notice(element)).toBe(
      "Someone else changed this week since, so nothing was published."
    );
    // Still disabled while the week is read again: focus can't land yet.
    expect(publishButton().disabled).toBe(true);
    reload.resolve(finished());
    await flush();
    expect(publishButton().disabled).toBe(false);
    expect(element.shadowRoot.activeElement).toBe(publishMenu(element));
  });

  it("focus stays where the director put it while the week was read again", async () => {
    const element = await render(finished());
    const publishButton = () => q(element, '[data-id="publish"]');
    publishButton().focus();
    const reload = pending();
    getDraft.mockReturnValueOnce(reload.promise);
    window.dispatchEvent(new CustomEvent("focus"));
    await flush();
    expect(publishButton().disabled).toBe(true);
    const edit = q(element, '[data-id="edit-menu"]');
    edit.focus();
    expect(editorRoot(element).activeElement).toBe(edit);
    reload.resolve(finished());
    await flush();
    expect(publishButton().disabled).toBe(false);
    expect(editorRoot(element).activeElement).toBe(edit);
  });

  it("focus stays where the director put it while a refused publish read the week again", async () => {
    const element = await render(finished());
    const publishButton = () => q(element, '[data-id="publish"]');
    previewPublish.mockResolvedValue(FIRST_PREVIEW);
    publish.mockResolvedValue({
      published: null,
      draftChanged: true,
      publishedChanged: false,
      unchanged: false
    });
    const reload = pending();
    getDraft.mockReturnValueOnce(reload.promise);
    await clickPublish(element);
    expect(publishButton().disabled).toBe(true);
    // Something outside Manual Build (the page's own header, say).
    const elsewhere = document.createElement("input");
    document.body.appendChild(elsewhere);
    elsewhere.focus();
    reload.resolve(finished());
    await flush();
    expect(publishButton().disabled).toBe(false);
    expect(document.activeElement).toBe(elsewhere);
  });

  it("focus on Publish comes back after the week is read again on returning to the window", async () => {
    const element = await render(finished());
    const publishButton = () => q(element, '[data-id="publish"]');
    publishButton().focus();
    expect(element.shadowRoot.activeElement).toBe(publishMenu(element));
    const reload = pending();
    getDraft.mockReturnValueOnce(reload.promise);
    window.dispatchEvent(new CustomEvent("focus"));
    await flush();
    expect(publishButton().disabled).toBe(true);
    // A browser moves focus off a button that becomes disabled (to the page); jsdom doesn't, so
    // focus goes to the page here the way it can in jsdom: its element is taken away.
    const elsewhere = document.createElement("input");
    document.body.appendChild(elsewhere);
    elsewhere.focus();
    elsewhere.remove();
    expect(element.shadowRoot.activeElement).toBeNull();
    reload.resolve(finished());
    await flush();
    expect(publishButton().disabled).toBe(false);
    expect(element.shadowRoot.activeElement).toBe(publishMenu(element));
  });
});

describe("c-manual-build: Unpublish", () => {
  afterEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
    jest.clearAllMocks();
  });

  const unpublishButton = (element) => q(element, '[data-id="unpublish"]');
  const unpublishAsk = (element) => q(element, '[data-id="unpublish-ask"]');
  async function clickUnpublish(element) {
    unpublishButton(element).click();
    await flush();
  }
  async function answerUnpublish(element, yes) {
    unpublishAsk(element).dispatchEvent(
      new CustomEvent("answer", { detail: { yes } })
    );
    await flush();
  }
  const UNPUBLISHED = {
    published: null,
    draftChanged: false,
    publishedChanged: false,
    unchanged: false
  };

  it("is offered beside Publish only while the week has a published schedule", async () => {
    const element = await render(finished());
    expect(unpublishButton(element)).toBeNull();
    element.remove();
    const published = await render(finished(PUBLISHED));
    expect(unpublishButton(published).textContent.trim()).toBe("Unpublish");
    // In the Publish menu, right after Publish; the button's own word says the week is out.
    expect(unpublishButton(published).previousElementSibling).toBe(
      q(published, '[data-id="publish"]')
    );
    expect(publishMenu(published).label).toBe("Published");
  });

  it("asks first, with Cancel focused; Cancel unpublishes nothing and focus goes back", async () => {
    const element = await render(finished(PUBLISHED));
    await clickUnpublish(element);
    const asked = unpublishAsk(element);
    expect(asked.heading).toBe("Unpublish Week 1?");
    expect(asked.lines).toEqual(["Nothing will be published for this week."]);
    expect(asked.confirmLabel).toBe("Unpublish");
    expect(asked.shadowRoot.activeElement).toBe(
      asked.shadowRoot.querySelector('[data-id="no"]')
    );
    // Publish, Unpublish and Versions wait for the answer.
    expect(q(element, '[data-id="publish"]').disabled).toBe(true);
    expect(unpublishButton(element).disabled).toBe(true);
    expect(versionsOf(element).busy).toBe(true);
    await answerUnpublish(element, false);
    expect(unpublish).not.toHaveBeenCalled();
    expect(unpublishAsk(element)).toBeNull();
    expect(q(element, '[data-id="published"]')).not.toBeNull();
    expect(unpublishButton(element).disabled).toBe(false);
    // Unpublish sits in Published's dropdown, closed by now: focus goes back to Published.
    expect(element.shadowRoot.activeElement).toBe(publishMenu(element));
  });

  it("unpublishes the published schedule shown, and lists it in Versions straight away", async () => {
    const element = await render(finished(PUBLISHED));
    unpublish.mockResolvedValue(UNPUBLISHED);
    const kept = {
      id: "pub1",
      name: "Published Oct 18, 10:00 AM",
      publishedAt: PUBLISHED.publishedAt
    };
    getVersions.mockResolvedValue([kept]);
    await clickUnpublish(element);
    await answerUnpublish(element, true);
    expect(unpublish).toHaveBeenCalledWith({
      scheduleId: "d1",
      seenPublishedId: "pub1"
    });
    expect(notice(element)).toBe("Unpublished Week 1.");
    // Nothing published now: no line saying when, no Unpublish; Publish is there.
    expect(q(element, '[data-id="published"]')).toBeNull();
    expect(unpublishButton(element)).toBeNull();
    expect(versionsOf(element).versions).toEqual([kept]);
    expect(q(element, '[data-id="publish"]').disabled).toBe(false);
    expect(element.shadowRoot.activeElement).toBe(publishMenu(element));
  });

  // ELECT-2.12, CORE-6.1
  it("unpublishing says which elective seats stayed on what was published", async () => {
    const element = await render(finished(PUBLISHED));
    const seatsLeft =
      "Published seats for Chugim come back when you publish again.";
    unpublish.mockResolvedValue({ ...UNPUBLISHED, seatsLeft });
    await clickUnpublish(element);
    await answerUnpublish(element, true);
    expect(notice(element)).toBe(`Unpublished Week 1. ${seatsLeft}`);
  });

  it("publishing after unpublishing is a first publish: it goes at once", async () => {
    const element = await render(finished(PUBLISHED));
    unpublish.mockResolvedValue(UNPUBLISHED);
    await clickUnpublish(element);
    await answerUnpublish(element, true);
    previewPublish.mockResolvedValue(FIRST_PREVIEW);
    publish.mockResolvedValue({
      ...DONE,
      published: { ...PUBLISHED, id: "pub2" }
    });
    await clickPublish(element);
    expect(ask(element)).toBeNull();
    expect(publish).toHaveBeenCalledWith({
      scheduleId: "d1",
      seenRevisions: REV,
      seenPublishedId: null
    });
    expect(notice(element)).toBe("Published Week 1.");
    expect(unpublishButton(element)).not.toBeNull();
  });

  it("refused because the week was published or unpublished since: says nothing was unpublished and reads it again", async () => {
    const element = await render(finished(PUBLISHED));
    unpublish.mockResolvedValue({ ...UNPUBLISHED, publishedChanged: true });
    getDraft.mockResolvedValue(
      finished({ ...PUBLISHED, id: "pub2", publishedBy: "Sam Counselor" })
    );
    await clickUnpublish(element);
    await answerUnpublish(element, true);
    expect(notice(element)).toBe(
      "Someone else published or unpublished this week since, so nothing was unpublished."
    );
    expect(getDraft).toHaveBeenCalledTimes(2);
    // What the server says now is shown.
    expect(q(element, '[data-id="published"]').textContent).toContain(
      "by Sam Counselor"
    );
  });

  it("focus goes back to Published once a refused unpublish has read the week again", async () => {
    const element = await render(finished(PUBLISHED));
    unpublish.mockResolvedValue({ ...UNPUBLISHED, publishedChanged: true });
    const reload = pending();
    getDraft.mockReturnValueOnce(reload.promise);
    await clickUnpublish(element);
    await answerUnpublish(element, true);
    expect(unpublishButton(element).disabled).toBe(true);
    reload.resolve(finished({ ...PUBLISHED, id: "pub2" }));
    await flush();
    expect(unpublishButton(element).disabled).toBe(false);
    expect(element.shadowRoot.activeElement).toBe(publishMenu(element));
  });

  it("Unpublish waits while the week is read again", async () => {
    const element = await render(finished(PUBLISHED));
    const reload = pending();
    getDraft.mockReturnValueOnce(reload.promise);
    window.dispatchEvent(new CustomEvent("focus"));
    await flush();
    expect(getDraft).toHaveBeenCalledTimes(2);
    expect(unpublishButton(element).disabled).toBe(true);
    await clickUnpublish(element);
    expect(unpublishAsk(element)).toBeNull();
    // Someone else unpublished it meanwhile: nothing to unpublish.
    reload.resolve(finished());
    await flush();
    expect(unpublishButton(element)).toBeNull();
    expect(q(element, '[data-id="publish"]').disabled).toBe(false);
  });

  it("a reload that starts while its question is open is dropped while unpublishing, then read again", async () => {
    const element = await render(finished(PUBLISHED));
    await clickUnpublish(element);
    const reload = pending();
    getDraft.mockReturnValueOnce(reload.promise);
    q(element, '[data-id="week-editor"]').dispatchEvent(
      new CustomEvent("reload")
    );
    await flush();
    expect(getDraft).toHaveBeenCalledTimes(2);
    const sent = pending();
    unpublish.mockReturnValue(sent.promise);
    await answerUnpublish(element, true);
    const cellName = (key) =>
      q(element, '[data-id="edit-grid"]')
        .shadowRoot.querySelector(`[data-cell="${key}"]`)
        .querySelector(".cell-name").textContent;
    // Read before this unpublish (someone else had cleared a cell): not shown while it is out.
    const theirs = finished(PUBLISHED);
    theirs.schedule.days[0] = day("2026-06-29", FINISHED_ITEMS, [
      "1,,3",
      "1,3,"
    ]);
    reload.resolve(theirs);
    await flush();
    expect(cellName("0-1")).toBe("Crafts");
    // Once unpublished, the week is read again: their change is shown, nothing published.
    getDraft.mockResolvedValue({ ...theirs, published: null });
    sent.resolve(UNPUBLISHED);
    await flush();
    expect(getDraft).toHaveBeenCalledTimes(3);
    expect(cellName("0-1")).toBe("Open");
    expect(unpublishButton(element)).toBeNull();
    expect(q(element, '[data-id="published"]')).toBeNull();
  });

  it("a refused unpublish after a dropped reload reads the week once, not twice", async () => {
    const element = await render(finished(PUBLISHED));
    await clickUnpublish(element);
    const reload = pending();
    getDraft.mockReturnValueOnce(reload.promise);
    q(element, '[data-id="week-editor"]').dispatchEvent(
      new CustomEvent("reload")
    );
    await flush();
    expect(getDraft).toHaveBeenCalledTimes(2);
    unpublish.mockResolvedValue({ ...UNPUBLISHED, publishedChanged: true });
    getDraft.mockResolvedValue(finished({ ...PUBLISHED, id: "pub2" }));
    await answerUnpublish(element, true);
    expect(notice(element)).toBe(
      "Someone else published or unpublished this week since, so nothing was unpublished."
    );
    // The refusal reads the week again; the dropped reload needs no read of its own.
    expect(getDraft).toHaveBeenCalledTimes(3);
    reload.resolve(finished(PUBLISHED));
    await flush();
    expect(getDraft).toHaveBeenCalledTimes(3);
  });

  it("an open Unpublish box goes when the season read again leaves no week to show", async () => {
    const element = await render(finished(PUBLISHED));
    await clickUnpublish(element);
    expect(q(element, '[data-id="unpublish-ask"]')).not.toBeNull();
    element.setup = nsRecord({ ...SETUP, weeks: [] });
    await flush();
    expect(q(element, '[data-id="unpublish-ask"]')).toBeNull();
    expect(unpublish).not.toHaveBeenCalled();
  });

  it("the day and week tools wait while an unpublish is on its way, in Group View too", async () => {
    const element = await render(finished(PUBLISHED));
    q(element, '[data-view="group"]').click();
    await flush();
    const waiting = () =>
      ["clear-group-day", "clear-week"].map(
        (id) => q(element, `[data-id="${id}"]`).disabled
      );
    expect(waiting()).toEqual([false, false]);
    const sent = pending();
    unpublish.mockReturnValue(sent.promise);
    await clickUnpublish(element);
    await answerUnpublish(element, true);
    expect(waiting()).toEqual([true, true]);
    sent.resolve(UNPUBLISHED);
    await flush();
    expect(waiting()).toEqual([false, false]);
  });
});
