/**
 * Publish and Unpublish on the Generated Schedule screen (ADR 0010 "Publish"), as on Manual Build
 * (ADR 0008 part 5): a clean first publish goes at once; otherwise the box shows what changes and
 * what is still to do; Unpublish asks first; a week changed or published since publishes nothing.
 * Publish waits for builds, reads, hand edits and Lock, and they wait for it. One test per
 * connection, each failing if that connection is taken away. Synthetic data only.
 */
import { createElement } from "lwc";
import GeneratedSchedule from "c/generatedSchedule";
import { editorRoot, find, lockRows } from "test-support/week-editor";
import getInputs from "@salesforce/apex/GeneratedScheduleController.getInputs";
import saveWeekOnServer from "@salesforce/apex/GeneratedScheduleController.saveWeek";
import setLocksOnServer from "@salesforce/apex/GeneratedScheduleController.setLocks";
import saveSlots from "@salesforce/apex/GeneratedScheduleController.saveSlots";
import previewPublish from "@salesforce/apex/GeneratedScheduleController.previewPublish";
import publish from "@salesforce/apex/GeneratedScheduleController.publish";
import unpublish from "@salesforce/apex/GeneratedScheduleController.unpublish";
import { buildTerms } from "c/terms";
import { nsRecord } from "test-support/namespace";
import {
  PROGRAM,
  SCHEDULE,
  SMALL,
  WEEK,
  WEEK_2,
  camp,
  keeping
} from "./data/camp";
import { flush, until } from "test-support/flush";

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
const PUBLISHED_ID = "a0S000000000009AAA";
const PUBLISHED = {
  id: PUBLISHED_ID,
  publishedAt: "2026-10-18T14:04:00.000Z",
  publishedBy: "Pat",
  origin: "Generated",
  changedSince: false
};

const slow = () => {
  const held = {};
  held.promise = new Promise((resolve) => {
    held.answer = resolve;
  });
  return held;
};

/** A saved week of SMALL with Swim in Bunk 1's Period 1 both days: some cells still Open. */
function openWeek({ published = null } = {}) {
  const inputs = camp({ ...SMALL, scheduleId: SCHEDULE });
  const swim = {
    kind: "A",
    id: inputs.activities[0].Id,
    name: "Swim",
    gone: false
  };
  inputs.days = inputs.days.map((day) => ({
    ...day,
    items: [...day.items, swim],
    rows: ["1,2,,", "1,,,"]
  }));
  inputs.published = published;
  return inputs;
}

/**
 * A finished week: one bunk, one day, Flag then Period 1 holding Swim (no weekly minimum), so
 * nothing is Open and the Why list is empty. maxSwim 0 puts Swim over its weekly limit (listed).
 */
function cleanWeek({ published = null, maxSwim = 5 } = {}) {
  const inputs = camp({
    bunks: [{ name: "Bunk 1" }],
    days: 1,
    blocks: [
      { name: "Flag", start: "08:30", end: "09:00" },
      { name: "Period 1", start: "09:00", end: "10:00" }
    ],
    activities: [{ name: "Swim", min: 0, max: maxSwim, atOnce: 1 }],
    scheduleId: SCHEDULE
  });
  inputs.days = inputs.days.map((day) => ({
    ...day,
    items: [
      ...day.items,
      { kind: "A", id: inputs.activities[0].Id, name: "Swim", gone: false }
    ],
    rows: ["1,2"]
  }));
  inputs.published = published;
  return inputs;
}

/** The season read again with only Week 2 in it: the screen moves on to Week 2. */
async function showWeek2(element, inputs) {
  getInputs.mockResolvedValue(inputs);
  element.setup = { ...SETUP, weeks: [{ Id: WEEK_2, Name: "Week 2" }] };
  await flush();
}

function preview({
  published = null,
  changes = [],
  revisions = REVISION
} = {}) {
  return {
    revisions,
    published,
    changes,
    changeCount: changes.length,
    moreLines: 0
  };
}

async function render(inputs = openWeek()) {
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
/** The green Publish menu: where focus goes back to (Publish and Unpublish are its rows). */
const publishMenu = (element) => q(element, '[data-id="publish-menu"]');
const publishButton = (element) => q(element, '[data-id="publish"]');
const unpublishButton = (element) => q(element, '[data-id="unpublish"]');
const publishedLine = (element) => q(element, '[data-id="published"]');
const ask = (element) => q(element, '[data-id="publish-ask"]');
const unpublishAsk = (element) => q(element, '[data-id="unpublish-ask"]');
const action = (element, name) => q(element, `[data-id="build-${name}"]`);
const notice = (element) => {
  const line = editorRoot(element).querySelector('[data-id="notice"]');
  return line ? line.textContent : null;
};
const grid = (element) => q(element, '[data-id="edit-grid"]');
const cellAt = (element, key) =>
  grid(element).shadowRoot.querySelector(`[data-cell="${key}"]`);

async function answer(target, yes) {
  target.dispatchEvent(new CustomEvent("answer", { detail: { yes } }));
  await flush();
}
async function press(target, key) {
  target.dispatchEvent(
    new KeyboardEvent("keydown", { key, bubbles: true, composed: true })
  );
  await flush();
}
/**
 * A browser drops focus to the page from a button that is disabled; jsdom keeps it there (and
 * won't blur a disabled button), so focus is moved off and its holder removed.
 */
function dropFocus() {
  const away = document.createElement("button");
  document.body.appendChild(away);
  away.focus();
  document.body.removeChild(away);
}
async function clickPublish(element) {
  publishButton(element).click();
  await flush();
}

describe("Publish on the Generated Schedule screen", () => {
  afterEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
    jest.resetAllMocks();
  });

  it("sits last on the rail, the one filled control, with no Unpublish while nothing is published", async () => {
    const element = await render();
    const button = publishButton(element);
    expect(button).not.toBeNull();
    expect(publishMenu(element).assignedSlot.name).toBe("end");
    expect(publishMenu(element).label).toBe("Publish");
    expect(unpublishButton(element)).toBeNull();
    expect(publishedLine(element)).toBeNull();
  });

  it("a finished week's first publish goes at once, then says when it was published", async () => {
    const element = await render(cleanWeek());
    previewPublish.mockResolvedValue(preview());
    publish.mockResolvedValue({
      published: PUBLISHED,
      draftChanged: false,
      publishedChanged: false,
      unchanged: false
    });
    await clickPublish(element);
    expect(previewPublish).toHaveBeenCalledWith({ scheduleId: SCHEDULE });
    expect(ask(element)).toBeNull();
    expect(publish).toHaveBeenCalledWith({
      scheduleId: SCHEDULE,
      seenRevisions: REVISION,
      seenPublishedId: null
    });
    expect(notice(element)).toBe("Published Week 1.");
    // It names the screen it was published from (Greg, 2026-10-19).
    expect(publishedLine(element).textContent).toContain(
      "Published from Generated Schedule "
    );
    expect(publishedLine(element).textContent).toContain(" by Pat");
    expect(q(element, '[data-id="changed-since"]')).toBeNull();
    expect(unpublishButton(element)).not.toBeNull();
  });

  it("a first publish with Open cells asks first, naming them; Cancel publishes nothing", async () => {
    const element = await render(openWeek());
    previewPublish.mockResolvedValue(preview());
    await clickPublish(element);
    expect(ask(element).heading).toBe("Publish Week 1?");
    expect(ask(element).lines.join(" ")).toMatch(/\d+ of \d+ placed/);
    // The counters' words (decision 3): never the old Open counter's.
    expect(ask(element).lines.join(" ")).not.toMatch(/Open/);
    expect(ask(element).confirmLabel).toBe("Publish");
    expect(publish).not.toHaveBeenCalled();
    await answer(ask(element), false);
    expect(ask(element)).toBeNull();
    expect(publish).not.toHaveBeenCalled();
    expect(publishButton(element).disabled).toBe(false);
  });

  // LOCK-4.6: a cell cleared by hand is the person's choice, as one locked empty is.
  it("a cell cleared by hand is asked about exactly as one locked empty: not at all in a full week, and not named beside Open ones", async () => {
    const askedWith = async (inputs, mark) => {
      publish.mockClear();
      publish.mockResolvedValue({ published: PUBLISHED });
      previewPublish.mockResolvedValue(preview());
      const [bunk1, ...others] = inputs.days[0].rows;
      // Period 1, after Flag.
      const marks = bunk1.split(",").fill("").with(1, mark).join(",");
      inputs.days[0].locks = [marks, ...others.map(() => "")];
      const element = await render(inputs);
      await clickPublish(element);
      return {
        lines: ask(element)?.lines ?? null,
        published: publish.mock.calls.length
      };
    };
    // Flag, then Period 1 left empty: nothing else is to fill.
    const full = () => {
      const inputs = cleanWeek();
      inputs.days = inputs.days.map((day) => ({ ...day, rows: ["1,"] }));
      return inputs;
    };
    const locked = await askedWith(full(), "1");
    expect(locked).toEqual({ lines: null, published: 1 });
    expect(await askedWith(full(), "2")).toEqual(locked);
    const some = () => {
      const inputs = openWeek();
      inputs.days = inputs.days.map((day) => ({
        ...day,
        rows: ["1,,,", "1,,,"]
      }));
      return inputs;
    };
    const beside = await askedWith(some(), "1");
    expect(beside.lines).not.toBeNull();
    expect(await askedWith(some(), "2")).toEqual(beside);
  });

  // PUB-6.4
  it("what the Why list shows is still to do: the box counts its rows and names each", async () => {
    const element = await render(cleanWeek({ maxSwim: 0 }));
    previewPublish.mockResolvedValue(preview());
    await clickPublish(element);
    // Swim's over row and its session past the limit, in the counter's words, each under its
    // count and going to the activity or the cell.
    const { lines } = ask(element);
    expect(lines.filter((line) => typeof line === "string")).toEqual([
      "1 over",
      "1 to look at"
    ]);
    expect(lines[1]).toMatchObject({
      text: "Swim: 1 over · 1 Bunk",
      go: { activityId: expect.any(String) },
      sub: true
    });
    expect(lines[3]).toMatchObject({
      text: "Bunk 1 · Monday · Period 1 · Swim: Over its weekly limit",
      go: { line: expect.objectContaining({ groupId: expect.any(String) }) },
      sub: true
    });
    publish.mockResolvedValue({ published: PUBLISHED });
    await answer(ask(element), true);
    expect(publish).toHaveBeenCalledTimes(1);
  });

  it("publishing again lists what changes, then replaces the published schedule", async () => {
    const element = await render(
      cleanWeek({ published: { ...PUBLISHED, changedSince: true } })
    );
    expect(q(element, '[data-id="changed-since"]')).not.toBeNull();
    // Greg's pick (2026-11-12): one "Changed since", with what changed.
    expect(publishMenu(element).name).toBe(
      "Publish · Changed since: cells edited"
    );
    previewPublish.mockResolvedValue(
      preview({
        published: PUBLISHED,
        changes: ["Bunk 1 · Monday · Period 1: Art → Swim"]
      })
    );
    publish.mockResolvedValue({
      published: { ...PUBLISHED, id: "a0S000000000010AAA" }
    });
    await clickPublish(element);
    expect(ask(element).heading).toBe("Publish Week 1 again?");
    expect(ask(element).lines).toEqual([
      "This replaces the published schedule. 1 cell changes:",
      "Bunk 1 · Monday · Period 1: Art → Swim"
    ]);
    await answer(ask(element), true);
    expect(publish).toHaveBeenCalledWith({
      scheduleId: SCHEDULE,
      seenRevisions: REVISION,
      seenPublishedId: PUBLISHED_ID
    });
    expect(q(element, '[data-id="changed-since"]')).toBeNull();
  });

  it("a week already published as it is publishes nothing and says so", async () => {
    const element = await render(cleanWeek({ published: PUBLISHED }));
    previewPublish.mockResolvedValue(preview({ published: PUBLISHED }));
    await clickPublish(element);
    expect(publish).not.toHaveBeenCalled();
    expect(ask(element)).toBeNull();
    expect(notice(element)).toBe("Week 1 is already published as it is.");
  });

  it("a week someone else saved since it was read publishes nothing, says so and reads it again", async () => {
    const element = await render(cleanWeek());
    previewPublish.mockResolvedValue(preview({ revisions: "2026-06-29:2" }));
    getInputs.mockClear();
    await clickPublish(element);
    expect(publish).not.toHaveBeenCalled();
    expect(notice(element)).toBe(
      "Someone else changed this week since, so nothing was published."
    );
    expect(getInputs).toHaveBeenCalledTimes(1);
  });

  it("a refused publish shows the server's reason", async () => {
    const element = await render(cleanWeek());
    previewPublish.mockRejectedValue({
      body: {
        message: "There is nothing to publish yet, so nothing was published."
      }
    });
    await clickPublish(element);
    expect(q(element, '[data-id="build-error"]').textContent).toContain(
      "Week 1 was not published."
    );
    expect(publishButton(element).disabled).toBe(false);
  });

  it("Unpublish asks first, then leaves the week with nothing published", async () => {
    const element = await render(cleanWeek({ published: PUBLISHED }));
    unpublishButton(element).click();
    await flush();
    expect(unpublishAsk(element).heading).toBe("Unpublish Week 1?");
    expect(unpublishAsk(element).lines).toEqual([
      "Nothing will be published for this week."
    ]);
    // Builds wait while the question is open.
    expect(action(element, "Rebuild").disabled).toBe(true);
    unpublish.mockResolvedValue({ publishedChanged: false });
    await answer(unpublishAsk(element), true);
    expect(unpublish).toHaveBeenCalledWith({
      scheduleId: SCHEDULE,
      seenPublishedId: PUBLISHED_ID
    });
    expect(unpublishButton(element)).toBeNull();
    expect(publishedLine(element)).toBeNull();
    expect(notice(element)).toBe("Unpublished Week 1.");
    expect(action(element, "Rebuild").disabled).toBe(false);
  });

  // ELECT-2.12, CORE-6.1
  it("unpublishing says which elective seats stayed on what was published", async () => {
    const element = await render(cleanWeek({ published: PUBLISHED }));
    const seatsLeft =
      "Published seats for Chugim come back when you publish again.";
    unpublish.mockResolvedValue({ publishedChanged: false, seatsLeft });
    unpublishButton(element).click();
    await flush();
    await answer(unpublishAsk(element), true);
    expect(notice(element)).toBe(`Unpublished Week 1. ${seatsLeft}`);
  });

  it("Unpublish's Cancel changes nothing", async () => {
    const element = await render(cleanWeek({ published: PUBLISHED }));
    unpublishButton(element).click();
    await flush();
    await answer(unpublishAsk(element), false);
    expect(unpublish).not.toHaveBeenCalled();
    expect(unpublishButton(element)).not.toBeNull();
  });

  it("an Unpublish after someone else published or unpublished does nothing, says so and reads the week again", async () => {
    const element = await render(cleanWeek({ published: PUBLISHED }));
    unpublish.mockResolvedValue({ publishedChanged: true });
    unpublishButton(element).click();
    await flush();
    getInputs.mockClear();
    // Read again, the week has nothing published (someone else unpublished it).
    getInputs.mockResolvedValue(cleanWeek());
    await answer(unpublishAsk(element), true);
    expect(notice(element)).toBe(
      "Someone else published or unpublished this week since, so nothing was unpublished."
    );
    expect(getInputs).toHaveBeenCalledTimes(1);
    // The line follows the week as read, not the one shown before.
    expect(publishedLine(element)).toBeNull();
    expect(unpublishButton(element)).toBeNull();
  });

  it("builds, Lock, edits and the week picker wait while a publish is on its way", async () => {
    const element = await render(cleanWeek());
    const held = slow();
    previewPublish.mockReturnValue(held.promise);
    publishButton(element).click();
    await flush();
    expect(action(element, "Rebuild").disabled).toBe(true);
    expect(action(element, "TryAnother").disabled).toBe(true);
    expect(action(element, "StartOver").disabled).toBe(true);
    expect(lockRows(element).every((row) => row.disabled)).toBe(true);
    expect(q(element, '[data-id="week"]').disabled).toBe(true);
    expect(publishButton(element).disabled).toBe(true);
    // A hand edit waits too: nothing is sent.
    await press(cellAt(element, "0-1"), "Delete");
    expect(saveSlots).not.toHaveBeenCalled();
    publish.mockResolvedValue({ published: PUBLISHED });
    held.answer(preview());
    await flush();
    expect(action(element, "Rebuild").disabled).toBe(false);
    expect(q(element, '[data-id="week"]').disabled).toBe(false);
  });

  it("a tool refused while a publish is on its way says nothing was done and offers no Undo", async () => {
    // The week as saved after the earlier edit: Bunk 1's Monday Period 1 Open, Tuesday as it was.
    const after = openWeek();
    saveSlots.mockResolvedValue({
      conflicts: [],
      revision: "2026-06-29:2|2026-06-30:1",
      schedule: {
        schedule: { id: SCHEDULE },
        days: after.days.map((day, d) => ({
          ...day,
          rows: d === 0 ? ["1,,,", "1,,,"] : day.rows,
          locks: []
        }))
      }
    });
    const element = await render(openWeek());
    // An earlier edit, saved: Undo would take it back.
    await press(cellAt(element, "0-1"), "Delete");
    expect(saveSlots).toHaveBeenCalledTimes(1);
    const held = slow();
    previewPublish.mockReturnValue(held.promise);
    await clickPublish(element);
    // A tool run all the same (as in Manual Build's host test: a click that got past the wait),
    // on Tuesday, which still has Swim to clear.
    q(element, '[data-id="week-editor"]').runTool({
      kind: "clear",
      dates: [after.days[1].dateValue],
      name: "Tuesday"
    });
    await flush();
    expect(saveSlots).toHaveBeenCalledTimes(1);
    expect(q(element, '[data-id="tool-notice"]')).toBeNull();
    expect(notice(element)).toBe(
      "One moment: the week is being saved or restored."
    );
    publish.mockResolvedValue({ published: PUBLISHED });
    held.answer(preview());
    await flush();
    // Undo still takes back the earlier edit, one step: no step was added for the tool.
    q(element, '[data-id="undo"]').click();
    await flush();
    expect(saveSlots).toHaveBeenCalledTimes(2);
    expect(q(element, '[data-id="undo"]').disabled).toBe(true);
  });

  it("Publish waits while a build is on its way", async () => {
    const element = await render(cleanWeek());
    saveWeekOnServer.mockReturnValue(new Promise(() => {}));
    action(element, "TryAnother").click();
    await until(() => saveWeekOnServer.mock.calls.length > 0);
    expect(publishButton(element).disabled).toBe(true);
  });

  it("Publish waits while a hand edit saves", async () => {
    const element = await render(cleanWeek());
    saveSlots.mockReturnValue(new Promise(() => {}));
    await press(cellAt(element, "0-1"), "Delete");
    expect(saveSlots).toHaveBeenCalledTimes(1);
    expect(publishButton(element).disabled).toBe(true);
  });

  it("Publish waits while a Lock saves", async () => {
    const element = await render(cleanWeek());
    setLocksOnServer.mockReturnValue(new Promise(() => {}));
    lockRows(element)
      .find((row) => row.textContent.trim().startsWith("Lock "))
      .click();
    await flush();
    expect(setLocksOnServer).toHaveBeenCalledTimes(1);
    expect(publishButton(element).disabled).toBe(true);
  });

  it("Publish waits while the week is read again", async () => {
    const element = await render(cleanWeek());
    getInputs.mockReturnValue(new Promise(() => {}));
    window.dispatchEvent(new CustomEvent("focus"));
    await flush();
    expect(getInputs).toHaveBeenCalledTimes(2);
    expect(publishButton(element).disabled).toBe(true);
  });

  it("Unpublish waits while a build, a hand edit, a Lock or a read of the week is on its way", async () => {
    // A build.
    let element = await render(cleanWeek({ published: PUBLISHED }));
    saveWeekOnServer.mockReturnValue(new Promise(() => {}));
    action(element, "TryAnother").click();
    await until(() => saveWeekOnServer.mock.calls.length > 0);
    expect(unpublishButton(element).disabled).toBe(true);
    // The button is held, and so is what it does: no question is asked.
    unpublishButton(element).dispatchEvent(new CustomEvent("click"));
    await flush();
    expect(unpublishAsk(element)).toBeNull();
    document.body.removeChild(element);

    // A hand edit.
    element = await render(cleanWeek({ published: PUBLISHED }));
    saveSlots.mockReturnValue(new Promise(() => {}));
    await press(cellAt(element, "0-1"), "Delete");
    expect(saveSlots).toHaveBeenCalledTimes(1);
    expect(unpublishButton(element).disabled).toBe(true);
    document.body.removeChild(element);

    // A Lock.
    element = await render(cleanWeek({ published: PUBLISHED }));
    setLocksOnServer.mockReturnValue(new Promise(() => {}));
    lockRows(element)
      .find((row) => row.textContent.trim().startsWith("Lock "))
      .click();
    await flush();
    expect(setLocksOnServer).toHaveBeenCalledTimes(1);
    expect(unpublishButton(element).disabled).toBe(true);
    document.body.removeChild(element);

    // A read of the week, coming back to the window.
    element = await render(cleanWeek({ published: PUBLISHED }));
    getInputs.mockReturnValue(new Promise(() => {}));
    window.dispatchEvent(new CustomEvent("focus"));
    await flush();
    expect(unpublishButton(element).disabled).toBe(true);
  });

  it("Unpublish does nothing while it is held, even if its click arrives", async () => {
    const element = await render(cleanWeek({ published: PUBLISHED }));
    getInputs.mockReturnValue(new Promise(() => {}));
    window.dispatchEvent(new CustomEvent("focus"));
    await flush();
    // A disabled button gets no click from a person; the handler must still refuse one.
    const button = unpublishButton(element);
    button.disabled = false;
    button.click();
    await flush();
    expect(unpublishAsk(element)).toBeNull();
  });

  it("a failed Unpublish says the week was not unpublished", async () => {
    const element = await render(cleanWeek({ published: PUBLISHED }));
    unpublish.mockRejectedValue({ body: { message: "Something went wrong." } });
    unpublishButton(element).click();
    await flush();
    await answer(unpublishAsk(element), true);
    expect(q(element, '[data-id="build-error"]').textContent).toContain(
      "Week 1 was not unpublished."
    );
    expect(unpublishButton(element).disabled).toBe(false);
  });

  it("focus goes back to Publish after the week is read again on coming back to the window", async () => {
    const element = await render(cleanWeek({ published: PUBLISHED }));
    publishButton(element).focus();
    expect(element.shadowRoot.activeElement).toBe(publishMenu(element));
    const held = slow();
    getInputs.mockReturnValue(held.promise);
    window.dispatchEvent(new CustomEvent("focus"));
    await flush();
    expect(publishButton(element).disabled).toBe(true);
    dropFocus();
    expect(element.shadowRoot.activeElement).toBeNull();
    held.answer(cleanWeek({ published: PUBLISHED }));
    await flush();
    expect(publishButton(element).disabled).toBe(false);
    expect(element.shadowRoot.activeElement).toBe(publishMenu(element));
  });

  it("focus goes back to Published after the week is read again on coming back to the window", async () => {
    const element = await render(cleanWeek({ published: PUBLISHED }));
    unpublishButton(element).focus();
    const held = slow();
    getInputs.mockReturnValue(held.promise);
    window.dispatchEvent(new CustomEvent("focus"));
    await flush();
    expect(unpublishButton(element).disabled).toBe(true);
    dropFocus();
    expect(element.shadowRoot.activeElement).toBeNull();
    held.answer(cleanWeek({ published: PUBLISHED }));
    await flush();
    // Unpublish is in Published's dropdown, closed: focus goes to Published.
    expect(element.shadowRoot.activeElement).toBe(publishMenu(element));
  });

  it("a hand edit marks the week changed since it was published, at once", async () => {
    const element = await render(cleanWeek({ published: PUBLISHED }));
    expect(q(element, '[data-id="changed-since"]')).toBeNull();
    saveSlots.mockReturnValue(new Promise(() => {}));
    await press(cellAt(element, "0-1"), "Delete");
    expect(q(element, '[data-id="changed-since"]')).not.toBeNull();
  });

  it("after a build, the published line follows the server's answer: a Rebuild that changed nothing isn't changed since", async () => {
    const element = await render(
      cleanWeek({ published: { ...PUBLISHED, changedSince: true } })
    );
    saveWeekOnServer.mockImplementation(
      keeping({
        conflict: false,
        scheduleId: SCHEDULE,
        revision: "2026-06-29:2",
        versionId: null,
        locks: [],
        published: PUBLISHED
      })
    );
    action(element, "TryAnother").click();
    await until(() => saveWeekOnServer.mock.calls.length > 0);
    await flush();
    expect(q(element, '[data-id="changed-since"]')).toBeNull();
    expect(publishedLine(element)).not.toBeNull();
  });

  it("focus goes back to Publish once the publish is over (it fell while Publish was held)", async () => {
    const element = await render(cleanWeek());
    const held = slow();
    previewPublish.mockReturnValue(held.promise);
    publish.mockResolvedValue({ published: PUBLISHED });
    // A browser drops focus from a button that is disabled, so it is on the page meanwhile.
    await clickPublish(element);
    expect(publishButton(element).disabled).toBe(true);
    expect(element.shadowRoot.activeElement).toBeNull();
    held.answer(preview());
    await flush();
    expect(element.shadowRoot.activeElement).toBe(publishMenu(element));
  });

  it("focus goes back to Publish once Unpublish is gone", async () => {
    const element = await render(cleanWeek({ published: PUBLISHED }));
    unpublish.mockResolvedValue({ publishedChanged: false });
    unpublishButton(element).click();
    await flush();
    await answer(unpublishAsk(element), true);
    await flush();
    expect(element.shadowRoot.activeElement).toBe(publishMenu(element));
  });

  it("a week already published as it is is no longer changed since", async () => {
    // As after a hand edit that was undone: the published copy matches the week again.
    const element = await render(
      cleanWeek({ published: { ...PUBLISHED, changedSince: true } })
    );
    expect(q(element, '[data-id="changed-since"]')).not.toBeNull();
    previewPublish.mockResolvedValue(preview({ published: PUBLISHED }));
    await clickPublish(element);
    expect(notice(element)).toBe("Week 1 is already published as it is.");
    expect(q(element, '[data-id="changed-since"]')).toBeNull();
    expect(publishedLine(element)).not.toBeNull();
  });

  it("while the Publish box is open, builds, Lock and the pickers wait, and the week isn't read again until it is answered", async () => {
    const element = await render(openWeek());
    previewPublish.mockResolvedValue(preview());
    await clickPublish(element);
    expect(ask(element)).not.toBeNull();
    expect(action(element, "Rebuild").disabled).toBe(true);
    expect(lockRows(element).every((row) => row.disabled)).toBe(true);
    expect(q(element, '[data-id="week"]').disabled).toBe(true);
    getInputs.mockClear();
    // The season read again, and coming back to the window.
    element.setup = { ...SETUP };
    window.dispatchEvent(new CustomEvent("focus"));
    await flush();
    expect(getInputs).not.toHaveBeenCalled();
    await answer(ask(element), false);
    expect(getInputs).toHaveBeenCalledTimes(1);
    expect(action(element, "Rebuild").disabled).toBe(false);
  });

  it("the season read again while a publish is on its way waits for it, then reads the week", async () => {
    const element = await render(cleanWeek());
    const held = slow();
    previewPublish.mockReturnValue(held.promise);
    publish.mockResolvedValue({ published: PUBLISHED });
    await clickPublish(element);
    getInputs.mockClear();
    element.setup = { ...SETUP };
    await flush();
    expect(getInputs).not.toHaveBeenCalled();
    held.answer(preview());
    await flush();
    expect(publish).toHaveBeenCalledTimes(1);
    expect(getInputs).toHaveBeenCalledTimes(1);
  });

  it("coming back to the window while a publish is on its way doesn't read the week", async () => {
    const element = await render(cleanWeek());
    const held = slow();
    previewPublish.mockReturnValue(held.promise);
    publish.mockResolvedValue({ published: PUBLISHED });
    await clickPublish(element);
    getInputs.mockClear();
    window.dispatchEvent(new CustomEvent("focus"));
    await flush();
    expect(getInputs).not.toHaveBeenCalled();
    held.answer(preview());
    await flush();
    expect(getInputs).not.toHaveBeenCalled();
  });

  it("hand edits all saved during a publish don't read the week until it is over", async () => {
    const element = await render(cleanWeek());
    const held = slow();
    previewPublish.mockReturnValue(held.promise);
    publish.mockResolvedValue({ published: PUBLISHED });
    await clickPublish(element);
    getInputs.mockClear();
    // The season was read again (a read is owed), then the editor says its saves are done.
    element.setup = { ...SETUP };
    q(element, '[data-id="week-editor"]').dispatchEvent(
      new CustomEvent("editstate", {
        detail: { busy: false, queueEmpty: true }
      })
    );
    await flush();
    expect(getInputs).not.toHaveBeenCalled();
    held.answer(preview());
    await flush();
    expect(getInputs).toHaveBeenCalledTimes(1);
  });

  it("focus stays where the director put it while Publish was held", async () => {
    const element = await render(cleanWeek());
    const held = slow();
    previewPublish.mockReturnValue(held.promise);
    publish.mockResolvedValue({ published: PUBLISHED });
    await clickPublish(element);
    const elsewhere = document.createElement("button");
    document.body.appendChild(elsewhere);
    elsewhere.focus();
    held.answer(preview());
    await flush();
    expect(document.activeElement).toBe(elsewhere);
  });

  it("focus stays where the director moved it on the rail while Publish was held", async () => {
    const element = await render(cleanWeek());
    const held = slow();
    previewPublish.mockReturnValue(held.promise);
    publish.mockResolvedValue({ published: PUBLISHED });
    await clickPublish(element);
    // Inside the screen this time: a keyboard user tabbed on to Edit (the week picker
    // is held while publishing).
    const edit = q(element, '[data-id="edit-menu"]');
    edit.focus();
    expect(editorRoot(element).activeElement).toBe(edit);
    const back = jest.spyOn(publishButton(element), "focus");
    held.answer(preview());
    await flush();
    expect(back).not.toHaveBeenCalled();
    expect(editorRoot(element).activeElement).toBe(edit);
  });

  // A publish or unpublish whose answer comes back once another week is shown: it was for the
  // week it was asked from, so the week shown now keeps its own published line and words.
  it("a publish still under way when another week is shown leaves that week as it is", async () => {
    const element = await render(cleanWeek());
    const held = slow();
    previewPublish.mockResolvedValue(preview());
    publish.mockReturnValue(held.promise);
    await clickPublish(element);
    expect(publish).toHaveBeenCalledTimes(1);
    await showWeek2(element, cleanWeek());
    expect(publishedLine(element)).toBeNull();
    held.answer({ published: PUBLISHED, unchanged: false });
    await flush();
    // Week 2 was not published: no line, no "Published", and its Publish is free.
    expect(publishedLine(element)).toBeNull();
    expect(notice(element) || "").not.toContain("Published");
    expect(publishButton(element).disabled).toBe(false);
  });

  // WEEK-6.7: a publish is told to the page (which reads the season again for the other
  // screens), also one that answers once another week is shown; the season read it asked for
  // doesn't read this screen's own week again.
  it("WEEK-6.7: a publish is told to the page, and the season read it asks for doesn't read the week again here", async () => {
    const element = await render(cleanWeek());
    const heard = [];
    element.addEventListener("scheduleschanged", (e) => heard.push(e.detail));
    previewPublish.mockResolvedValue(preview());
    publish.mockResolvedValue({ published: PUBLISHED, unchanged: false });
    await clickPublish(element);
    expect(heard).toEqual([{ weekId: WEEK, programId: PROGRAM, season: true }]);
    const reads = getInputs.mock.calls.length;
    element.setup = { ...SETUP };
    await flush();
    expect(getInputs.mock.calls.length).toBe(reads);
    // The next season read (setup changed elsewhere) reads the week as usual.
    element.setup = { ...SETUP };
    await flush();
    expect(getInputs.mock.calls.length).toBe(reads + 1);
  });

  it("WEEK-6.7: a publish or unpublish that answers once another week is shown is still told, for the week it was for", async () => {
    const element = await render(cleanWeek());
    const heard = [];
    element.addEventListener("scheduleschanged", (e) => heard.push(e.detail));
    const held = slow();
    previewPublish.mockResolvedValue(preview());
    publish.mockReturnValue(held.promise);
    await clickPublish(element);
    await showWeek2(element, cleanWeek({ published: PUBLISHED }));
    held.answer({ published: PUBLISHED, unchanged: false });
    await flush();
    expect(heard).toEqual([{ weekId: WEEK, programId: PROGRAM, season: true }]);
    // Unpublished on Week 2, answered once Week 1 is shown again.
    const unheld = slow();
    unpublish.mockReturnValue(unheld.promise);
    unpublishButton(element).click();
    await flush();
    await answer(unpublishAsk(element), true);
    getInputs.mockResolvedValue(cleanWeek());
    element.setup = SETUP;
    await flush();
    unheld.answer({ publishedChanged: false });
    await flush();
    expect(heard[heard.length - 1]).toEqual({
      weekId: WEEK_2,
      programId: PROGRAM,
      season: true
    });
  });

  it("WEEK-6.7: a refused publish answered once another week is shown tells no one", async () => {
    const element = await render(cleanWeek());
    const heard = [];
    element.addEventListener("scheduleschanged", (e) => heard.push(e.detail));
    const held = slow();
    previewPublish.mockResolvedValue(preview());
    publish.mockReturnValue(held.promise);
    await clickPublish(element);
    await showWeek2(element, cleanWeek());
    held.answer({ draftChanged: true });
    await flush();
    expect(heard).toEqual([]);
  });

  it("WEEK-6.7: a build saved once another week is shown is still told, for the week it built", async () => {
    const element = await render(cleanWeek());
    const heard = [];
    element.addEventListener("scheduleschanged", (e) => heard.push(e.detail));
    const held = slow();
    saveWeekOnServer.mockImplementationOnce(({ request }) =>
      held.promise.then(() => ({
        engineNotes: request.engineNotes,
        conflict: false,
        scheduleId: SCHEDULE,
        revision: "2026-06-29:2",
        versionId: "a0S000000000026AAA",
        locks: []
      }))
    );
    action(element, "Rebuild").click();
    await until(() => saveWeekOnServer.mock.calls.length > 0);
    await showWeek2(element, cleanWeek());
    held.answer();
    await flush();
    expect(heard).toEqual([
      { weekId: WEEK, programId: PROGRAM, season: false }
    ]);
  });

  it("the pickers are free again when the week asked from leaves the season while its publish is on its way", async () => {
    const element = await render(cleanWeek());
    const held = slow();
    previewPublish.mockReturnValue(held.promise);
    await clickPublish(element);
    // The season read again with no weeks in it, and a second program: no week is shown, and
    // the program picker is there to choose with.
    element.setup = {
      ...SETUP,
      weeks: [],
      programs: [
        ...SETUP.programs,
        {
          ...SETUP.programs[0],
          program: { Id: "a0P000000000002AAA", Name: "Day" }
        }
      ]
    };
    await flush();
    held.answer(preview());
    await flush();
    expect(q(element, '[data-id="program"]').disabled).toBe(false);
  });

  it("a publish over for the last week leaves a publish asked from the week shown on its way", async () => {
    const element = await render(cleanWeek());
    const held1 = slow();
    previewPublish.mockReturnValueOnce(held1.promise);
    await clickPublish(element);
    await showWeek2(element, cleanWeek());
    // Week 2's own publish, its preview still out.
    const held2 = slow();
    previewPublish.mockReturnValueOnce(held2.promise);
    await clickPublish(element);
    expect(previewPublish).toHaveBeenCalledTimes(2);
    expect(publishButton(element).disabled).toBe(true);
    // Week 1's preview answers last: Week 2's publish is still on its way.
    held1.answer(preview());
    await flush();
    expect(publishButton(element).disabled).toBe(true);
    expect(q(element, '[data-id="week"]').disabled).toBe(true);
    expect(action(element, "Rebuild").disabled).toBe(true);
    publish.mockResolvedValue({ published: PUBLISHED, unchanged: false });
    held2.answer(preview());
    await flush();
    expect(notice(element)).toBe("Published Week 2.");
    expect(publishButton(element).disabled).toBe(false);
  });

  it("an unpublish still under way when another week is shown leaves that week's published line", async () => {
    const element = await render(cleanWeek({ published: PUBLISHED }));
    const held = slow();
    unpublish.mockReturnValue(held.promise);
    unpublishButton(element).click();
    await flush();
    await answer(unpublishAsk(element), true);
    expect(unpublish).toHaveBeenCalledTimes(1);
    const week2Published = {
      ...PUBLISHED,
      id: "a0S000000000019AAA",
      publishedBy: "Sam"
    };
    await showWeek2(element, cleanWeek({ published: week2Published }));
    expect(publishedLine(element).textContent).toContain(" by Sam");
    held.answer({ publishedChanged: false });
    await flush();
    // Week 2 is still published: its line and Unpublish stay, and nothing says "Unpublished".
    expect(publishedLine(element).textContent).toContain(" by Sam");
    expect(unpublishButton(element)).not.toBeNull();
    expect(notice(element) || "").not.toContain("Unpublished");
  });

  // The box counts what the counters count now, the lines the director accepted aside (as on
  // Manual Build), not the week's checks alone.
  it("an open Publish box goes when another week is shown", async () => {
    const element = await render(openWeek());
    previewPublish.mockResolvedValue(preview());
    await clickPublish(element);
    expect(ask(element).heading).toBe("Publish Week 1?");
    await showWeek2(element, cleanWeek());
    expect(ask(element)).toBeNull();
    expect(publish).not.toHaveBeenCalled();
  });

  it("an open Unpublish box goes when another week is shown", async () => {
    const element = await render(cleanWeek({ published: PUBLISHED }));
    unpublishButton(element).click();
    await flush();
    expect(unpublishAsk(element).heading).toBe("Unpublish Week 1?");
    await showWeek2(element, cleanWeek({ published: PUBLISHED }));
    expect(unpublishAsk(element)).toBeNull();
    expect(unpublish).not.toHaveBeenCalled();
  });

  it("a refused publish after a dropped reload reads the week once, not twice", async () => {
    const element = await render(openWeek());
    previewPublish.mockResolvedValue(preview());
    await clickPublish(element);
    expect(ask(element)).not.toBeNull();
    // The editor reads the week again (a save that failed) while the question is open.
    const reload = slow();
    getInputs.mockClear();
    getInputs.mockReturnValueOnce(reload.promise);
    q(element, '[data-id="week-editor"]').dispatchEvent(
      new CustomEvent("reload")
    );
    await flush();
    expect(getInputs).toHaveBeenCalledTimes(1);
    publish.mockResolvedValue({ draftChanged: true, publishedChanged: false });
    getInputs.mockResolvedValue(openWeek());
    await answer(ask(element), true);
    expect(notice(element)).toBe(
      "Someone else changed this week since, so nothing was published."
    );
    // The refusal reads the week again; the dropped reload needs no read of its own.
    await until(() => !publishButton(element).disabled);
    expect(getInputs).toHaveBeenCalledTimes(2);
    reload.answer(openWeek({ published: PUBLISHED }));
    await flush();
    expect(getInputs).toHaveBeenCalledTimes(2);
    // The dropped read's answer is not shown.
    expect(publishedLine(element)).toBeNull();
  });

  it("a refused unpublish after a dropped reload reads the week once, not twice", async () => {
    const element = await render(cleanWeek({ published: PUBLISHED }));
    unpublishButton(element).click();
    await flush();
    const reload = slow();
    getInputs.mockClear();
    getInputs.mockReturnValueOnce(reload.promise);
    q(element, '[data-id="week-editor"]').dispatchEvent(
      new CustomEvent("reload")
    );
    await flush();
    expect(getInputs).toHaveBeenCalledTimes(1);
    unpublish.mockResolvedValue({ publishedChanged: true });
    getInputs.mockResolvedValue(cleanWeek());
    await answer(unpublishAsk(element), true);
    expect(notice(element)).toBe(
      "Someone else published or unpublished this week since, so nothing was unpublished."
    );
    await until(() => !publishButton(element).disabled);
    expect(getInputs).toHaveBeenCalledTimes(2);
    reload.answer(cleanWeek({ published: PUBLISHED }));
    await flush();
    expect(getInputs).toHaveBeenCalledTimes(2);
    expect(publishedLine(element)).toBeNull();
  });

  it("an open Publish box goes when the season read again leaves no week to show", async () => {
    const element = await render(openWeek());
    previewPublish.mockResolvedValue(preview());
    await clickPublish(element);
    expect(ask(element)).not.toBeNull();
    element.setup = { ...SETUP, weeks: [] };
    await flush();
    expect(ask(element)).toBeNull();
  });

  it("an open Unpublish box goes when the season read again leaves no week to show", async () => {
    const element = await render(cleanWeek({ published: PUBLISHED }));
    unpublishButton(element).click();
    await flush();
    expect(unpublishAsk(element)).not.toBeNull();
    element.setup = { ...SETUP, weeks: [] };
    await flush();
    expect(unpublishAsk(element)).toBeNull();
  });

  ["Rebuild", "StartOver"].forEach((name) =>
    it(`CORE-6.44: a ${name} kept and not shown takes the published line from the week read again`, async () => {
      const element = await render(cleanWeek({ published: PUBLISHED }));
      // Someone else published meanwhile: only the read again holds that. The answer's own copy
      // is the older one.
      getInputs.mockResolvedValue(
        cleanWeek({
          published: { ...PUBLISHED, publishedBy: "Sam", changedSince: true }
        })
      );
      saveWeekOnServer.mockRejectedValueOnce({
        doneUnshown: true,
        cause: { body: { message: "Disconnected or Canceled" } },
        answer: { versionId: "v9", published: PUBLISHED }
      });
      action(element, name).click();
      await until(() => q(element, '[data-id="started-over"]'));
      expect(publishedLine(element).textContent).toContain(" by Sam");
    })
  );
});
