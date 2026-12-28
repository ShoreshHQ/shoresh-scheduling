/**
 * Apply to other weeks (WEEK-6.2, ADR 0025 choice 5): the preview week by week, one call per
 * week, then the apply. Synthetic camp only.
 */
import { createElement } from "lwc";
import ApplyWeeks from "c/applyWeeks";
import previewApply from "@salesforce/apex/WeekApplyController.previewApply";
import applyToWeek from "@salesforce/apex/WeekApplyController.applyToWeek";
import { buildTerms } from "c/terms";
import { savesTold } from "test-support/saves-told";
import { flush } from "test-support/flush";

const WEEKS = [
  { value: "w2", label: "Week 2" },
  { value: "w3", label: "Week 3" },
  { value: "w4", label: "Week 4" }
];
const outcome = (weekId, more = {}) => ({
  weekId,
  seen: `seen-${weekId}`,
  cellsChanging: 12,
  keptLocked: [],
  handEditsReplaced: [],
  leftOut: [],
  notPlaced: [],
  published: false,
  ...more
});

async function render() {
  const element = createElement("c-apply-weeks", {
    is: ApplyWeeks
  });
  element.sourceId = "s1";
  element.sourceName = "Week 1";
  element.seenRevisions = "rev1";
  element.weeks = WEEKS;
  element.terms = buildTerms([]);
  document.body.appendChild(element);
  await flush();
  return element;
}

const q = (element, selector) => element.shadowRoot.querySelector(selector);
const row = (element, week) => q(element, `li[data-week="${week}"]`);
const said = (element, week) =>
  row(element, week).querySelector('[data-id="said"]').textContent;
const lines = (element, week, id) =>
  [...row(element, week).querySelectorAll(`[data-id="${id}"]`)].map((line) =>
    line.textContent.trim()
  );

describe("c-apply-weeks (WEEK-6.2)", () => {
  beforeEach(() => {
    previewApply.mockImplementation(({ weekId }) =>
      Promise.resolve(outcome(weekId))
    );
    applyToWeek.mockImplementation(({ weekId }) =>
      Promise.resolve(outcome(weekId, { applied: true }))
    );
  });
  afterEach(() => {
    jest.clearAllMocks();
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
  });

  it("WEEK-6.2: shows each week first, one call per week, and changes nothing until Apply", async () => {
    const element = await render();
    expect(previewApply.mock.calls.map(([args]) => args)).toEqual(
      WEEKS.map((week) => ({
        scheduleId: "s1",
        weekId: week.value,
        seenRevisions: "rev1"
      }))
    );
    expect(said(element, "w2")).toBe("12 cells change");
    expect(q(element, '[data-id="yes"]').textContent.trim()).toBe(
      "Apply to 3 weeks"
    );
    expect(q(element, '[data-id="progress"]').textContent).toContain(
      "Versions"
    );
    expect(applyToWeek).not.toHaveBeenCalled();
  });

  it("WEEK-6.2: while it reads, Apply waits and it says how far it has got", async () => {
    let answer;
    previewApply.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        })
    );
    const element = await render();
    expect(q(element, '[data-id="progress"]').textContent).toBe("1 of 3");
    expect(q(element, '[data-id="yes"]').disabled).toBe(true);
    answer(outcome("w2"));
    await flush();
    expect(q(element, '[data-id="yes"]').disabled).toBe(false);
  });

  it("WEEK-6.2: the cells changed by hand it would replace are counted and named before the yes", async () => {
    previewApply.mockImplementationOnce(({ weekId }) =>
      Promise.resolve(
        outcome(weekId, {
          handEditsReplaced: [
            "Swim · Bunk 3 · Day 3 · Period 2",
            "Cleared by hand · Bunk 4 · Day 1 · Lunch"
          ]
        })
      )
    );
    const element = await render();
    expect(said(element, "w2")).toBe("12 cells change, 2 changed by hand");
    expect(lines(element, "w2", "by-hand")).toEqual([
      "Swim · Bunk 3 · Day 3 · Period 2",
      "Cleared by hand · Bunk 4 · Day 1 · Lunch"
    ]);
    expect(said(element, "w3")).toBe("12 cells change");
    expect(lines(element, "w3", "by-hand")).toEqual([]);
    expect(applyToWeek).not.toHaveBeenCalled();
  });

  it("WEEK-6.2: each locked cell kept and each thing that can't go is listed under its week", async () => {
    previewApply.mockImplementationOnce(({ weekId }) =>
      Promise.resolve(
        outcome(weekId, {
          keptLocked: ["Swim · Bunk 3 · Day 3 · Period 2"],
          leftOut: ["Day 6: that week has no such day"]
        })
      )
    );
    const element = await render();
    expect(lines(element, "w2", "kept")).toEqual([
      expect.stringContaining("Swim · Bunk 3 · Day 3 · Period 2")
    ]);
    expect(lines(element, "w2", "cant-go")).toEqual([
      "Day 6: that week has no such day"
    ]);
    expect(lines(element, "w3", "kept")).toEqual([]);
  });

  it("WEEK-6.2: a line that repeats shows once with how many times, each row keyed apart", async () => {
    previewApply.mockImplementationOnce(({ weekId }) =>
      Promise.resolve(
        outcome(weekId, {
          leftOut: [
            "Swim · Bunk 3 · Day 1: Soccer is there",
            "Swim · Bunk 3 · Day 1: Soccer is there",
            "Day 6: that week has no such day"
          ]
        })
      )
    );
    const element = await render();
    expect(lines(element, "w2", "cant-go")).toEqual([
      "Swim · Bunk 3 · Day 1: Soccer is there ×2",
      "Day 6: that week has no such day"
    ]);
  });

  it("WEEK-6.2: a published week says its published schedule stays", async () => {
    previewApply.mockImplementationOnce(({ weekId }) =>
      Promise.resolve(outcome(weekId, { published: true }))
    );
    const element = await render();
    expect(
      row(element, "w2").querySelector('[data-id="published"]').textContent
    ).toContain("stays as it is");
    expect(
      row(element, "w3").querySelector('[data-id="published"]')
    ).toBeNull();
  });

  it("WEEK-6.2: applies only the weeks left ticked, one call each, with what each preview saw", async () => {
    const element = await render();
    const box = row(element, "w3").querySelector("input");
    box.checked = false;
    box.dispatchEvent(new CustomEvent("change"));
    await flush();
    expect(q(element, '[data-id="yes"]').textContent.trim()).toBe(
      "Apply to 2 weeks"
    );
    q(element, '[data-id="yes"]').click();
    await flush();
    expect(applyToWeek.mock.calls.map(([args]) => args)).toEqual([
      { scheduleId: "s1", weekId: "w2", seen: "seen-w2" },
      { scheduleId: "s1", weekId: "w4", seen: "seen-w4" }
    ]);
    expect(said(element, "w2")).toBe("12 cells changed");
    expect(said(element, "w3")).toBe("Not changed");
    expect(q(element, '[data-id="close"]')).not.toBeNull();
  });

  it("WEEK-6.2: a week with no change or a day that can't be read isn't offered", async () => {
    previewApply
      .mockImplementationOnce(({ weekId }) =>
        Promise.resolve(outcome(weekId, { cellsChanging: 0 }))
      )
      .mockImplementationOnce(({ weekId }) =>
        Promise.resolve(
          outcome(weekId, {
            cellsChanging: 0,
            problem: "A day could not be read."
          })
        )
      );
    const element = await render();
    expect(said(element, "w2")).toBe("No change");
    expect(said(element, "w3")).toBe("A day could not be read.");
    for (const week of ["w2", "w3"]) {
      const box = row(element, week).querySelector("input");
      expect(box.disabled).toBe(true);
      expect(box.checked).toBe(false);
    }
    expect(q(element, '[data-id="yes"]').textContent.trim()).toBe(
      "Apply to 1 week"
    );
  });

  it("WEEK-6.2: a week someone saved since is said on its row; the others still go", async () => {
    applyToWeek.mockImplementationOnce(({ weekId }) =>
      Promise.resolve(outcome(weekId, { changedSince: true }))
    );
    const element = await render();
    q(element, '[data-id="yes"]').click();
    await flush();
    expect(said(element, "w2")).toContain("Someone else changed");
    expect(said(element, "w3")).toBe("12 cells changed");
  });

  it("WEEK-6.2: a week refused says why on its row; the others still go", async () => {
    applyToWeek.mockImplementationOnce(() =>
      Promise.reject({ body: { message: "Week 2 is published." } })
    );
    const element = await render();
    q(element, '[data-id="yes"]').click();
    await flush();
    expect(said(element, "w2")).toBe("Week 2 is published.");
    expect(said(element, "w3")).toBe("12 cells changed");
  });

  it("CORE-6.39: the weeks being changed are told to the page: every one goes on, and those that weren't changed are said with the rest", async () => {
    const element = await render();
    const told = savesTold(element);
    let answer;
    applyToWeek.mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          answer = reject;
        })
    );
    q(element, '[data-id="yes"]').click();
    await flush();
    expect(told).toHaveLength(1);
    element.remove();
    answer({ body: { message: "Week 2 is published." } });
    await told[0].save;
    expect(applyToWeek).toHaveBeenCalledTimes(3);
    expect(told[0].isShown()).toBe(false);
    expect(told[0].refused()).toBe(
      "Week 2: Week 2 is published. Week 3: 12 cells changed. Week 4: 12 cells changed."
    );
  });

  it("CORE-6.39: weeks that were all changed are said as done", async () => {
    const element = await render();
    const told = savesTold(element);
    q(element, '[data-id="yes"]').click();
    await flush();
    // One for each week it changes.
    expect(told[0].work).toHaveLength(3);
    expect(told[0].refused()).toBeNull();
    expect(told[0].done()).toBe("Applied to Week 2, Week 3, Week 4.");
  });

  // Architecture review 2026-11-30 (#3): with no answer the row said "Try again." while the week
  // may have changed.
  it("CORE-6.25: a week with no answer says on its row Shoresh can't tell whether it changed; the others still go", async () => {
    applyToWeek.mockImplementationOnce(() =>
      Promise.reject(new Error("no words of ours"))
    );
    const element = await render();
    q(element, '[data-id="yes"]').click();
    await flush();
    expect(said(element, "w2")).toMatch(
      /^Shoresh can't tell whether Week 2 was changed\. Open Week 2 to see whether it went through before applying again\. For support: [A-Z0-9]{3}-[A-Z0-9]{3}\.$/
    );
    expect(said(element, "w3")).toBe("12 cells changed");
  });

  it("WEEK-6.2: the week on screen saved since it was read: stops, says so, nothing applied", async () => {
    previewApply.mockImplementationOnce(() =>
      Promise.resolve({ changedSince: true })
    );
    const element = await render();
    const closed = jest.fn();
    element.addEventListener("close", closed);
    expect(previewApply).toHaveBeenCalledTimes(1);
    expect(q(element, '[data-id="source-changed"]')).not.toBeNull();
    q(element, '[data-id="close"]').click();
    expect(closed.mock.calls[0][0].detail).toEqual({ sourceChanged: true });
    expect(applyToWeek).not.toHaveBeenCalled();
  });

  it("Cancel and Escape close with nothing applied; focus starts on Cancel", async () => {
    const element = await render();
    const closed = jest.fn();
    element.addEventListener("close", closed);
    expect(element.shadowRoot.activeElement).toBe(q(element, '[data-id="no"]'));
    q(element, '[data-id="no"]').click();
    q(element, '[data-id="apply"]').dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", cancelable: true })
    );
    expect(closed).toHaveBeenCalledTimes(2);
    expect(applyToWeek).not.toHaveBeenCalled();
  });

  it("Tab stays inside the question", async () => {
    const element = await render();
    q(element, '[data-id="yes"]').focus();
    q(element, '[data-id="apply"]').dispatchEvent(
      new KeyboardEvent("keydown", { key: "Tab", cancelable: true })
    );
    expect(element.shadowRoot.activeElement).toBe(
      q(element, '[data-id="lines"]')
    );
  });
});

// WEEK-6.20 (Greg 2026-12-05): Generated Schedule's Copy from another week is this same preview
// and apply the other way round: the week on screen is the one week it goes onto, and the source
// is chosen from the program's other weeks' schedules and versions.
describe("c-apply-weeks: Copy from another week (WEEK-6.20)", () => {
  const SOURCES = [
    { value: "g2", label: "Week 2 · Generated Schedule" },
    { value: "p2", label: "Week 2 · Published schedule" },
    { value: "v2", label: "Week 2 · Before the trip (version)" }
  ];

  async function renderCopy(sourceId = null) {
    const element = createElement("c-apply-weeks", {
      is: ApplyWeeks
    });
    element.sourceId = sourceId;
    element.heading = "Copy From Another Week";
    element.sources = SOURCES;
    element.weeks = [{ value: "w3", label: "Week 3" }];
    element.terms = buildTerms([]);
    document.body.appendChild(element);
    await flush();
    return element;
  }
  const choose = async (element, value) => {
    const from = q(element, '[data-id="from"]');
    from.value = value;
    from.dispatchEvent(new CustomEvent("change"));
    await flush();
  };

  beforeEach(() => {
    previewApply.mockImplementation(({ weekId }) =>
      Promise.resolve(outcome(weekId))
    );
    applyToWeek.mockImplementation(({ weekId }) =>
      Promise.resolve(outcome(weekId, { applied: true }))
    );
  });
  afterEach(() => {
    jest.clearAllMocks();
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
  });

  it("WEEK-6.20: nothing is read until a source is chosen; then this week's preview, and nothing changes until Copy", async () => {
    const element = await renderCopy();
    expect(q(element, "h2").textContent).toBe("Copy From Another Week");
    expect(previewApply).not.toHaveBeenCalled();
    expect(element.shadowRoot.activeElement).toBe(
      q(element, '[data-id="from"]')
    );
    expect(
      [...q(element, '[data-id="from"]').querySelectorAll("option")].map(
        (option) => option.textContent.trim()
      )
    ).toEqual(["", ...SOURCES.map((source) => source.label)]);
    expect(q(element, '[data-id="yes"]').disabled).toBe(true);
    expect(q(element, '[data-id="yes"]').textContent.trim()).toBe(
      "Copy to Week 3"
    );
    // One week: nothing to tick.
    expect(row(element, "w3").querySelector("input")).toBeNull();
    await choose(element, "p2");
    // The source isn't on screen: no revisions; the apply holds to both weeks as read here.
    expect(previewApply.mock.calls.map(([args]) => args)).toEqual([
      { scheduleId: "p2", weekId: "w3", seenRevisions: null }
    ]);
    expect(said(element, "w3")).toBe("12 cells change");
    expect(q(element, '[data-id="progress"]').textContent).toBe(
      "What it has now goes to Versions first"
    );
    expect(applyToWeek).not.toHaveBeenCalled();
    q(element, '[data-id="yes"]').click();
    await flush();
    expect(applyToWeek.mock.calls.map(([args]) => args)).toEqual([
      { scheduleId: "p2", weekId: "w3", seen: "seen-w3" }
    ]);
    expect(said(element, "w3")).toBe("12 cells changed");
    expect(q(element, '[data-id="from"]').disabled).toBe(true);
    const closed = jest.fn();
    element.addEventListener("close", closed);
    q(element, '[data-id="close"]').click();
    expect(closed.mock.calls[0][0].detail).toEqual({ changed: true });
  });

  it("WEEK-6.20: opened on a source, it reads that one; choosing another reads it again and a late answer for the first is dropped", async () => {
    let answerFirst;
    previewApply.mockImplementationOnce(
      ({ weekId }) =>
        new Promise((resolve) => {
          answerFirst = () => resolve(outcome(weekId, { cellsChanging: 3 }));
        })
    );
    const element = await renderCopy("g2");
    expect(element.shadowRoot.activeElement).toBe(q(element, '[data-id="no"]'));
    expect(previewApply.mock.calls[0][0].scheduleId).toBe("g2");
    await choose(element, "v2");
    expect(previewApply.mock.calls[1][0].scheduleId).toBe("v2");
    answerFirst();
    await flush();
    expect(said(element, "w3")).toBe("12 cells change");
    q(element, '[data-id="yes"]').click();
    await flush();
    expect(applyToWeek.mock.calls[0][0].scheduleId).toBe("v2");
  });

  it("WEEK-6.20: locks kept and what can't go are listed; a week with no schedule yet has nothing to keep first", async () => {
    previewApply.mockImplementation(({ weekId }) =>
      Promise.resolve(
        outcome(weekId, {
          startsDraft: true,
          keptLocked: ["Swim · Bunk 1 · Monday · Period 2"],
          leftOut: ["Archery · Bunk 4 · Tuesday: not running this week"]
        })
      )
    );
    const element = await renderCopy("g2");
    expect(lines(element, "w3", "kept")).toEqual([
      "Swim · Bunk 1 · Monday · Period 2"
    ]);
    expect(lines(element, "w3", "cant-go")).toEqual([
      "Archery · Bunk 4 · Tuesday: not running this week"
    ]);
    expect(q(element, '[data-id="progress"]').textContent).toBe("");
  });

  it("WEEK-6.20: a copy refused because a week changed, or with no answer, asks the screen to read the week again", async () => {
    applyToWeek.mockImplementationOnce(() =>
      Promise.resolve({ changedSince: true })
    );
    const element = await renderCopy("g2");
    q(element, '[data-id="yes"]').click();
    await flush();
    expect(said(element, "w3")).toBe(
      "Someone else changed one of these weeks; nothing was changed."
    );
    const closed = jest.fn();
    element.addEventListener("close", closed);
    q(element, '[data-id="close"]').click();
    expect(closed.mock.calls[0][0].detail).toEqual({ changed: true });
    document.body.removeChild(element);
    applyToWeek.mockImplementationOnce(() => Promise.reject(new Error("gone")));
    const again = await renderCopy("g2");
    q(again, '[data-id="yes"]').click();
    await flush();
    const closedAgain = jest.fn();
    again.addEventListener("close", closedAgain);
    q(again, '[data-id="close"]').click();
    expect(closedAgain.mock.calls[0][0].detail).toEqual({ changed: true });
  });

  it("WEEK-6.20: Cancel closes with nothing copied", async () => {
    const element = await renderCopy("g2");
    const closed = jest.fn();
    element.addEventListener("close", closed);
    q(element, '[data-id="no"]').click();
    expect(closed.mock.calls[0][0].detail).toEqual({ changed: false });
    expect(applyToWeek).not.toHaveBeenCalled();
  });
});
