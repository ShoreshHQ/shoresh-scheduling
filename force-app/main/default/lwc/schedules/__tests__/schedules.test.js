import { createElement } from "lwc";
import Schedules from "c/schedules";
import getVersions from "@salesforce/apex/SchedulesController.getSavedSchedules";
import openSchedule from "@salesforce/apex/SchedulesController.openSchedule";
import renameSchedule from "@salesforce/apex/SchedulesController.renameSchedule";
import { buildTerms } from "c/terms";
import { loadStyle } from "lightning/platformResourceLoader";
import { downloadWorkbook } from "c/download";
import { nsRecord } from "test-support/namespace";
import {
  LABELS,
  opened
} from "../../scheduleViews/__tests__/data/scheduleFixture";
import { flush } from "test-support/flush";
import { drawnDots } from "test-support/week-editor";

jest.mock("c/download", () => ({
  ...jest.requireActual("c/download"),
  downloadWorkbook: jest.fn(() => Promise.resolve())
}));

const SETUP = {
  season: { Id: "se1", Name: "Summer 2026" },
  weeks: [
    { Id: "w1", Name: "Week 1" },
    { Id: "w2", Name: "Week 2" }
  ],
  programs: [{ program: { Id: "p1", Name: "Main" } }],
  activities: [{ Id: "a1", Name: "Swim", Location__c: "l1" }],
  locations: [{ Id: "l1", Name: "Pool" }]
};

// Newest first, as the server sends them.
const VERSIONS = [
  {
    id: "s3",
    name: "Before my changes",
    origin: "Manual",
    reason: "SavedByHand",
    savedAt: "2026-10-16T16:00:00.000Z"
  },
  {
    id: "s2",
    name: "Imported again",
    origin: "Imported",
    reason: "Imported",
    savedAt: "2026-10-16T15:00:00.000Z"
  },
  {
    id: "s1",
    name: "Imported from sample-week.xlsx",
    origin: "Imported",
    reason: "Imported",
    savedAt: "2026-10-16T14:00:00.000Z"
  }
];

/** The server's answer for whichever version is asked for. */
const answerFor = ({ scheduleId }) => {
  const version = VERSIONS.find((v) => v.id === scheduleId);
  const view = opened();
  return Promise.resolve({
    ...view,
    schedule: { ...view.schedule, ...version }
  });
};

/** A server call that answers only when the test says so. */
function later() {
  let answer;
  let fail;
  const promise = new Promise((resolve, reject) => {
    answer = resolve;
    fail = reject;
  });
  return { promise, answer, fail };
}

async function render(setup = SETUP) {
  const element = createElement("c-schedules", {
    is: Schedules
  });
  element.terms = buildTerms(LABELS);
  element.setup = nsRecord(setup);
  document.body.appendChild(element);
  await flush();
  return element;
}

const q = (element, selector) => element.shadowRoot.querySelector(selector);

/** The Excel or Print menu (c-print-menu), inside c-schedule-out. */
function menuOf(element, id) {
  const out = q(element, '[data-id="out"]');
  return out ? out.shadowRoot.querySelector(`[data-id="${id}"]`) : null;
}
/** Chooses from the Excel or Print menu, as a director's click does. */
function choose(element, id, detail = { kind: "week" }) {
  menuOf(element, id).dispatchEvent(new CustomEvent("choose", { detail }));
}
/** The printout while it is on the page, else null. */
function printoutOf(element) {
  const out = q(element, '[data-id="out"]');
  return out ? out.shadowRoot.querySelector("c-schedule-print") : null;
}
const qa = (element, selector) => [
  ...element.shadowRoot.querySelectorAll(selector)
];

describe("c-schedules", () => {
  afterEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
    jest.clearAllMocks();
  });

  it("CORE-6.1: lists what an old import's days and special days had no room for, and nothing otherwise", async () => {
    getVersions.mockResolvedValue(VERSIONS);
    openSchedule.mockImplementation(answerFor);
    expect(q(await render(), '[data-id="not-placed"]')).toBeNull();
    openSchedule.mockImplementation(async (asked) => ({
      ...(await answerFor(asked)),
      notPlaced: ["Art · Bunk 3 · Monday · Morning"],
      specials: {
        days: [],
        events: [],
        // Two of its groups can share a name: both are listed.
        notPlaced: [
          "Relay · Bunk 3 · Tuesday · Opening",
          "Relay · Bunk 3 · Tuesday · Opening"
        ]
      }
    }));
    const element = await render();
    const list = q(element, '[data-id="not-placed"]');
    expect(list.getAttribute("role")).toBe("status");
    expect(
      [...list.querySelectorAll("li")].map((li) => li.textContent)
    ).toEqual([
      "Art · Bunk 3 · Monday · Morning",
      "Relay · Bunk 3 · Tuesday · Opening",
      "Relay · Bunk 3 · Tuesday · Opening"
    ]);
    expect(q(element, '[data-id="not-placed-words"]').textContent).toBe(
      "Not placed: the cell was taken"
    );
    // The Saved versions screen draws no dot either (Greg, 2026-12-26).
    expect(element.shadowRoot.querySelector("c-dot")).toBeNull();
    expect(drawnDots(element)).toEqual({ inPublish: 0, outsidePublish: [] });
  });

  // Greg 2026-12-25: Roots is in the side menu.
  it("has no way back to Roots on its bar", async () => {
    getVersions.mockResolvedValue(VERSIONS);
    openSchedule.mockImplementation(answerFor);
    const element = await render();
    expect(q(element, "c-roots-back")).toBeNull();
  });

  it("lists the first week's versions and opens the newest by itself", async () => {
    getVersions.mockResolvedValue(VERSIONS);
    openSchedule.mockImplementation(answerFor);
    const element = await render();
    expect(getVersions).toHaveBeenCalledWith({ programId: "p1", weekId: "w1" });
    expect(q(element, "c-versions").versions).toEqual(VERSIONS);
    expect(q(element, '[data-id="program"]')).toBeNull(); // one program: no picker
    expect(openSchedule).toHaveBeenCalledTimes(1);
    expect(openSchedule).toHaveBeenCalledWith({ scheduleId: "s3" });
    // Versions names the version on screen (the mock-up's "Published ▾").
    expect(q(element, "c-versions").label).toBe("Before my changes");
    expect(q(element, "c-versions").openId).toBe("s3");
    expect(q(element, '[data-id="nothing-open"]')).toBeNull();
    await expect(element).toBeAccessible();
  });

  it("is laid out as Manual Build: the rail, one hairline, the grid's zone", async () => {
    getVersions.mockResolvedValue(VERSIONS);
    openSchedule.mockImplementation(answerFor);
    const element = await render();
    const top = [...q(element, '[data-id="schedules"]').children];
    expect(top[0].dataset.id).toBe("rail");
    expect(top[1].classList.contains("scheduler-hairline")).toBe(true);
    expect(top[2].querySelector('[data-id="daily-grid"]')).not.toBeNull();
    const rail = top[0];
    // The bar's order: the week, the days, the views, Versions, then Excel and Print at the end.
    expect(
      [
        ...rail.querySelectorAll(
          '[data-id="week"], [data-id="day-pills"], .view-button, c-versions, .bar-messages, [data-id="out"]'
        )
      ].map(
        (el) =>
          (el.dataset.view && el.textContent.trim()) ||
          el.dataset.id ||
          el.className ||
          el.tagName.toLowerCase()
      )
    ).toEqual([
      "week",
      "day-pills",
      "Daily",
      "Bunk",
      "Activity",
      "c-versions",
      "bar-messages",
      "out"
    ]);
    const week = q(element, '[data-id="week"]');
    expect(week.arrows).toBe(false);
    expect(week.value).toBe("w1");
    expect(menuOf(element, "print").primary).toBe(true);
    expect(menuOf(element, "export").primary).toBe(false);
    // No strip above the grid: the version's name is on Versions.
    expect(q(element, '[data-id="viewing"]')).toBeNull();
    await expect(element).toBeAccessible();
  });

  // PUB-6.6: what the menus offer comes from the week, whichever view is on screen; an empty
  // week still prints its days (UI pass item 23: never a blank page for an activity).
  it("offers the same choices in every view, leaving out activities when none is placed", async () => {
    getVersions.mockResolvedValue(VERSIONS);
    openSchedule.mockImplementation(() => {
      const view = opened();
      return Promise.resolve({
        ...view,
        days: view.days.map((day) => ({
          ...day,
          rows: day.rows.map((row) => row.replace(/[^,]/g, ""))
        }))
      });
    });
    const element = await render();
    const kinds = () => menuOf(element, "print").choices.map((c) => c.kind);
    expect(kinds()).toEqual(["week", "day", "group"]);
    q(element, '[data-view="activity"]').click();
    await flush();
    expect(kinds()).toEqual(["week", "day", "group"]);
  });

  it("never says nothing is saved or open while the newest version is loading", async () => {
    const list = later();
    const version = later();
    getVersions.mockReturnValue(list.promise);
    openSchedule.mockReturnValue(version.promise);
    const element = await render();
    expect(q(element, '[data-id="nothing-open"]')).toBeNull();
    list.answer(VERSIONS);
    await flush();
    expect(q(element, '[data-id="nothing-open"]')).toBeNull();
    expect(q(element, "c-versions").label).toBeNull();
    version.answer(await answerFor({ scheduleId: "s3" }));
    await flush();
    expect(q(element, "c-versions").label).toBe("Before my changes");
    expect(q(element, '[data-id="nothing-open"]')).toBeNull();
  });

  it("a week's list that arrives after another week was chosen opens nothing", async () => {
    const weekOne = later();
    getVersions.mockReturnValueOnce(weekOne.promise);
    openSchedule.mockImplementation(answerFor);
    const element = await render();
    getVersions.mockResolvedValueOnce([]);
    q(element, '[data-id="week"]').dispatchEvent(
      new CustomEvent("change", { detail: { value: "w2" } })
    );
    await flush();
    weekOne.answer(VERSIONS);
    await flush();
    expect(openSchedule).not.toHaveBeenCalled();
    expect(q(element, "c-versions").versions).toEqual([]);
    expect(q(element, '[data-id="nothing-open"]').title).toContain(
      "Nothing saved for Week 2 yet"
    );
  });

  it("choosing another program opens that program's newest version", async () => {
    const twoPrograms = {
      ...SETUP,
      programs: [
        { program: { Id: "p1", Name: "Main" } },
        { program: { Id: "p2", Name: "Teens" } }
      ]
    };
    getVersions.mockResolvedValueOnce([]);
    openSchedule.mockImplementation(answerFor);
    const element = await render(twoPrograms);
    expect(q(element, '[data-id="program"]')).not.toBeNull();
    getVersions.mockResolvedValueOnce([VERSIONS[1], VERSIONS[2]]);
    q(element, '[data-id="program"]').dispatchEvent(
      new CustomEvent("change", { detail: { value: "p2" } })
    );
    await flush();
    expect(getVersions).toHaveBeenLastCalledWith({
      programId: "p2",
      weekId: "w1"
    });
    expect(openSchedule).toHaveBeenCalledWith({ scheduleId: "s2" });
    expect(q(element, "c-versions").openId).toBe("s2");
  });

  it("says when a week has nothing saved yet", async () => {
    getVersions.mockResolvedValue([]);
    const element = await render();
    expect(q(element, '[data-id="nothing-open"]').title).toContain(
      "Nothing saved for Week 1 yet"
    );
    expect(openSchedule).not.toHaveBeenCalled();
  });

  it("asks for weeks first when there are none", async () => {
    const element = await render({ ...SETUP, weeks: [] });
    expect(getVersions).not.toHaveBeenCalled();
    expect(q(element, '[data-id="nothing-open"]').title).toContain(
      "No weeks yet"
    );
  });

  it("opens a version in Daily View, then Group View and Activity View", async () => {
    getVersions.mockResolvedValue(VERSIONS);
    openSchedule.mockImplementation(answerFor);
    const element = await render();
    expect(q(element, "c-versions").openId).toBe("s3");
    q(element, "c-versions").dispatchEvent(
      new CustomEvent("open", { detail: { id: "s2" } })
    );
    await flush();
    expect(openSchedule).toHaveBeenLastCalledWith({ scheduleId: "s2" });
    expect(q(element, "c-versions").label).toBe("Imported again");
    expect(q(element, "c-versions").openId).toBe("s2");
    expect(
      qa(element, ".view-button").map((b) => b.textContent.trim())
    ).toEqual(["Daily", "Bunk", "Activity"]);
    // The chosen view is raised and said.
    expect(
      qa(element, ".view-button").map((b) => [
        b.getAttribute("aria-pressed"),
        b.classList.contains("scheduler-raised")
      ])
    ).toEqual([
      ["true", true],
      ["false", false],
      ["false", false]
    ]);
    // Daily View: Monday first, a column per bunk.
    const daily = q(element, '[data-id="daily-grid"]');
    expect(daily.grid.columns.map((c) => c.label)).toEqual([
      "Bunk 1",
      "Bunk 2"
    ]);
    expect(daily.corner).toBe("Time Block");
    await expect(element).toBeAccessible();
    // The days as the rail shows them ("Mon"), named in full; the chosen one said and raised.
    expect(
      qa(element, '[data-id="day-pills"] button').map((b) => [
        b.textContent.trim(),
        b.getAttribute("aria-label")
      ])
    ).toEqual([
      ["Mon", "Mon, Jun 29"],
      ["Tue", "Tue, Jun 30"],
      ["Wed", "Wed, Jul 1"]
    ]);
    expect(
      qa(element, '[data-id="day-pills"] button').map((b) => b.title)
    ).toEqual(["Monday, Jun 29", "Tuesday, Jun 30", "Wednesday, Jul 1"]);
    // WCAG 2.5.3: each name begins with the words on its pill.
    for (const pill of qa(element, '[data-id="day-pills"] button')) {
      expect(
        pill.getAttribute("aria-label").startsWith(pill.textContent.trim())
      ).toBe(true);
    }
    expect(
      qa(element, '[data-id="day-pills"] button').map((b) =>
        b.getAttribute("aria-pressed")
      )
    ).toEqual(["true", "false", "false"]);
    // Wednesday could not be read: it says so instead of a grid.
    qa(element, '[data-id="day-pills"] button')[2].click();
    await flush();
    expect(
      qa(element, '[data-id="day-pills"] button')[2].getAttribute(
        "aria-pressed"
      )
    ).toBe("true");
    expect(q(element, '[data-id="daily-grid"]')).toBeNull();
    expect(element.shadowRoot.textContent).toContain(
      "This day could not be read"
    );

    // Group View: the bunk is chosen in the days' place, which the days still hold open.
    q(element, '[data-view="group"]').click();
    await flush();
    expect(q(element, '[data-id="day-pills"]').className).toContain(
      "bar-choice_held"
    );
    const picker = q(element, '.bar-choice [data-id="group-picker"]');
    expect(picker.arrows).toBe(false);
    expect(picker.label).toBe("Bunk");
    expect(picker.options.map((o) => o.label)).toEqual(["Bunk 1", "Bunk 2"]);
    expect(picker.value).toBe(picker.options[0].value);
    picker.dispatchEvent(
      new CustomEvent("change", { detail: { value: picker.options[1].value } })
    );
    await flush();
    expect(q(element, '[data-id="group-picker"]').value).toBe(
      picker.options[1].value
    );
    const group = q(element, '[data-id="group-grid"]');
    expect(group.label).toBe("Bunk 2");
    expect(group.grid.cells.find((c) => c.key === "0-0").text).toBe("Chugim");

    // Activity View: every activity's card first, and the rail's choice says so.
    q(element, '[data-view="activity"]').click();
    await flush();
    const activities = q(element, '.bar-choice [data-id="activity-picker"]');
    expect(activities.value).toBe("all");
    expect(activities.options[0].label).toBe("All Activities");
    expect(activities.options.map((o) => o.label)).toContain("Swim");
    const cards = qa(element, '[data-id="activity-cards"] button');
    expect(cards[0].textContent).toContain("Swim");
    expect(cards[0].textContent).toContain("Pool");
    cards[0].click();
    await flush();
    expect(q(element, '[data-id="activity-grid"]').grid.columns).toHaveLength(
      3
    );
    expect(q(element, '[data-id="activity-grid"]').label).toBe("Swim");
    // The cursor follows onto the rail's choice, which now names the activity.
    expect(q(element, '[data-id="activity-picker"]').value).toBe("a1");
    expect(element.shadowRoot.activeElement).toBe(
      q(element, '[data-id="activity-picker"]')
    );
    await expect(element).toBeAccessible();
    // All Activities on the rail goes back to the cards.
    q(element, '[data-id="activity-picker"]').dispatchEvent(
      new CustomEvent("change", { detail: { value: "all" } })
    );
    await flush();
    expect(q(element, '[data-id="activity-cards"]')).not.toBeNull();
    expect(q(element, '[data-id="activity-grid"]')).toBeNull();
    await expect(element).toBeAccessible();
  });

  it("a deleted bunk says (removed) in Group View's choice, as on Generated Schedule", async () => {
    getVersions.mockResolvedValue(VERSIONS);
    openSchedule.mockImplementation((args) =>
      answerFor(args).then((view) => ({
        ...view,
        days: view.days.map((day) => ({
          ...day,
          groups: day.groups.map((grp) => ({
            ...grp,
            gone: grp.id === "g2"
          }))
        }))
      }))
    );
    const element = await render();
    q(element, '[data-view="group"]').click();
    await flush();
    expect(
      q(element, '[data-id="group-picker"]').options.map((o) => o.label)
    ).toEqual(["Bunk 1", "Bunk 2 (removed)"]);
    await expect(element).toBeAccessible();
  });

  it("another week opens its own newest version, or says it has none", async () => {
    getVersions.mockResolvedValueOnce(VERSIONS);
    openSchedule.mockImplementation(answerFor);
    const element = await render();
    getVersions.mockResolvedValueOnce([]);
    q(element, '[data-id="week"]').dispatchEvent(
      new CustomEvent("change", { detail: { value: "w2" } })
    );
    await flush();
    expect(getVersions).toHaveBeenLastCalledWith({
      programId: "p1",
      weekId: "w2"
    });
    expect(q(element, "c-versions").label).toBeNull();
    expect(q(element, '[data-id="day-pills"]')).toBeNull();
    expect(q(element, '[data-id="nothing-open"]').title).toContain(
      "Nothing saved for Week 2 yet"
    );
    getVersions.mockResolvedValueOnce(VERSIONS);
    q(element, '[data-id="week"]').dispatchEvent(
      new CustomEvent("change", { detail: { value: "w1" } })
    );
    await flush();
    expect(openSchedule).toHaveBeenCalledTimes(2);
    expect(q(element, "c-versions").label).toBe("Before my changes");
  });

  it("does not reload when the page hands the same setup again", async () => {
    getVersions.mockResolvedValue(VERSIONS);
    openSchedule.mockImplementation(answerFor);
    const element = await render();
    element.setup = nsRecord({ ...SETUP });
    await flush();
    expect(getVersions).toHaveBeenCalledTimes(1);
    expect(q(element, "c-versions").label).toBe("Before my changes");
  });

  // Word walk W4: a refusal floats over the screen, never moving it, and Close puts it away.
  it("a refusal floats over the grid and Close puts it away", async () => {
    getVersions.mockResolvedValueOnce(VERSIONS);
    const element = await render();
    getVersions.mockRejectedValueOnce({ body: { message: "Lost access." } });
    q(element, '[data-id="week"]').dispatchEvent(
      new CustomEvent("change", { detail: { value: "w2" } })
    );
    await flush();
    const line = q(element, '[data-id="schedules-error"]');
    expect(line.parentElement.className).toBe("scheduler-refusal_float");
    q(element, '[data-id="schedules-error-close"]').click();
    await flush();
    expect(q(element, '[data-id="schedules-error"]')).toBeNull();
  });

  it("a failed load shows no stale list, and choosing the week again retries", async () => {
    getVersions.mockResolvedValueOnce(VERSIONS);
    const element = await render();
    getVersions.mockRejectedValueOnce({ body: { message: "Lost access." } });
    q(element, '[data-id="week"]').dispatchEvent(
      new CustomEvent("change", { detail: { value: "w2" } })
    );
    await flush();
    expect(q(element, '[data-id="schedules-error"]').textContent).toContain(
      "Lost access."
    );
    expect(q(element, "c-versions").versions).toEqual([]);
    expect(q(element, "c-versions").label).toBeNull();
    getVersions.mockResolvedValueOnce([]);
    q(element, '[data-id="week"]').dispatchEvent(
      new CustomEvent("change", { detail: { value: "w2" } })
    );
    await flush();
    expect(getVersions).toHaveBeenCalledTimes(3);
  });

  it("a version that finishes loading after another week was chosen is not shown", async () => {
    getVersions.mockResolvedValue(VERSIONS);
    let answer;
    openSchedule.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      })
    );
    const element = await render();
    // The newest version is still loading when another week is chosen.
    getVersions.mockResolvedValue([]);
    q(element, '[data-id="week"]').dispatchEvent(
      new CustomEvent("change", { detail: { value: "w2" } })
    );
    await flush();
    answer(opened());
    await flush();
    expect(q(element, "c-versions").label).toBeNull();
    expect(q(element, '[data-id="daily-grid"]')).toBeNull();
  });

  // CORE-6.39
  it("CORE-6.39: an older version's read that fails after a newer one opened fine shows no refusal over it", async () => {
    getVersions.mockResolvedValue(VERSIONS);
    openSchedule.mockImplementation(answerFor);
    const element = await render();
    const older = later();
    openSchedule.mockReturnValueOnce(older.promise);
    q(element, "c-versions").dispatchEvent(
      new CustomEvent("open", { detail: { id: "s2" } })
    );
    await flush();
    openSchedule.mockImplementationOnce(answerFor);
    q(element, "c-versions").dispatchEvent(
      new CustomEvent("open", { detail: { id: "s1" } })
    );
    await flush();
    expect(q(element, "c-versions").openId).toBe("s1");
    older.fail({ body: { message: "Lost access." } });
    await flush();
    expect(q(element, "c-versions").openId).toBe("s1");
    expect(q(element, '[data-id="schedules-error"]')).toBeNull();
  });

  it("CORE-6.39: a week's list that fails after another week's list was read shows no refusal over it", async () => {
    const weekOne = later();
    getVersions.mockReturnValueOnce(weekOne.promise);
    openSchedule.mockImplementation(answerFor);
    const element = await render();
    getVersions.mockResolvedValueOnce(VERSIONS);
    q(element, '[data-id="week"]').dispatchEvent(
      new CustomEvent("change", { detail: { value: "w2" } })
    );
    await flush();
    expect(q(element, "c-versions").label).toBe("Before my changes");
    weekOne.fail({ body: { message: "Lost access." } });
    await flush();
    expect(q(element, "c-versions").label).toBe("Before my changes");
    expect(q(element, '[data-id="schedules-error"]')).toBeNull();
  });

  // CORE-6.39: each read is its own, also when the same week is chosen again (Week 1, 2, 1).
  const pickWeek = async (element, value) => {
    q(element, '[data-id="week"]').dispatchEvent(
      new CustomEvent("change", { detail: { value } })
    );
    await flush();
  };

  it("CORE-6.39: Week 1, then 2, then 1: the first Week 1 read failing late shows no refusal over the last", async () => {
    const first = later();
    getVersions.mockReturnValueOnce(first.promise);
    openSchedule.mockImplementation(answerFor);
    const element = await render();
    getVersions.mockResolvedValue(VERSIONS);
    await pickWeek(element, "w2");
    await pickWeek(element, "w1");
    expect(q(element, "c-versions").label).toBe("Before my changes");
    first.fail({ body: { message: "Lost access." } });
    await flush();
    expect(q(element, "c-versions").label).toBe("Before my changes");
    expect(q(element, '[data-id="schedules-error"]')).toBeNull();
  });

  it("CORE-6.39: Week 1, then 2, then 1: the first Week 1 list answering late never replaces the last", async () => {
    const first = later();
    getVersions.mockReturnValueOnce(first.promise);
    openSchedule.mockImplementation(answerFor);
    const element = await render();
    getVersions.mockResolvedValue(VERSIONS);
    await pickWeek(element, "w2");
    await pickWeek(element, "w1");
    first.answer([]);
    await flush();
    expect(q(element, "c-versions").versions).toEqual(VERSIONS);
    expect(q(element, "c-versions").label).toBe("Before my changes");
  });

  it.each(["answers", "fails"])(
    "CORE-6.39: a list read again that %s after the week was left and chosen again changes nothing",
    async (how) => {
      getVersions.mockResolvedValue(VERSIONS);
      openSchedule.mockImplementation(answerFor);
      const element = await render();
      const again = later();
      getVersions.mockReturnValueOnce(again.promise);
      element.readAgain({ weekId: "w1", programId: "p1" });
      await flush();
      await pickWeek(element, "w2");
      await pickWeek(element, "w1");
      expect(q(element, "c-versions").versions).toEqual(VERSIONS);
      if (how === "answers") {
        again.answer([]);
      } else {
        again.fail({ body: { message: "Lost access." } });
      }
      await flush();
      expect(q(element, "c-versions").versions).toEqual(VERSIONS);
      expect(q(element, "c-versions").label).toBe("Before my changes");
      expect(q(element, '[data-id="schedules-error"]')).toBeNull();
    }
  );

  it("CORE-6.39: a rename saved after another week was chosen tells the pages of the week it was for", async () => {
    getVersions.mockResolvedValue(VERSIONS);
    openSchedule.mockImplementation(answerFor);
    const saving = later();
    renameSchedule.mockReturnValueOnce(saving.promise);
    const element = await render();
    const told = [];
    element.addEventListener("scheduleschanged", (e) => told.push(e.detail));
    q(element, "c-versions").dispatchEvent(
      new CustomEvent("rename", {
        detail: { id: "s3", name: "Last summer", onDone: jest.fn() }
      })
    );
    await flush();
    await pickWeek(element, "w2");
    saving.answer();
    await flush();
    expect(told).toEqual([{ weekId: "w1", programId: "p1", season: false }]);
  });

  it("CORE-6.39: a version still opening when the last week goes is not shown", async () => {
    getVersions.mockResolvedValue(VERSIONS);
    const opening = later();
    openSchedule.mockReturnValueOnce(opening.promise);
    const element = await render();
    element.setup = nsRecord({ ...SETUP, weeks: [] });
    await flush();
    opening.answer(await answerFor({ scheduleId: "s3" }));
    await flush();
    expect(q(element, '[data-id="daily-grid"]')).toBeNull();
  });

  it("CORE-6.39: a rename on its way is told to the page, with what to say if this screen goes", async () => {
    getVersions.mockResolvedValue(VERSIONS);
    openSchedule.mockImplementation(answerFor);
    renameSchedule.mockReturnValueOnce(new Promise(() => {}));
    const element = await render();
    const told = [];
    element.addEventListener("saving", (e) => told.push(e.detail));
    q(element, "c-versions").dispatchEvent(
      new CustomEvent("rename", {
        detail: { id: "s3", name: "Last summer", onDone: jest.fn() }
      })
    );
    await flush();
    expect(told).toHaveLength(1);
    expect(told[0].done()).toBe("Renamed.");
    expect(told[0].failed({ body: { message: "Offline." } })).toContain(
      "Offline."
    );
  });

  it("renames a version, on screen and in the list", async () => {
    getVersions.mockResolvedValue(VERSIONS);
    openSchedule.mockImplementation(answerFor);
    renameSchedule.mockResolvedValue();
    const element = await render();
    const onDone = jest.fn();
    q(element, "c-versions").dispatchEvent(
      new CustomEvent("rename", {
        detail: { id: "s3", name: "Last summer", onDone }
      })
    );
    await flush();
    expect(renameSchedule).toHaveBeenCalledWith({
      scheduleId: "s3",
      name: "Last summer"
    });
    expect(onDone).toHaveBeenCalledWith(true);
    expect(q(element, "c-versions").versions[0].name).toBe("Last summer");
    expect(q(element, "c-versions").label).toBe("Last summer");
  });

  it("shows a refused rename and keeps the old name", async () => {
    getVersions.mockResolvedValue(VERSIONS);
    renameSchedule.mockRejectedValue({
      body: { message: "Give the version a name." }
    });
    const element = await render();
    const onDone = jest.fn();
    q(element, "c-versions").dispatchEvent(
      new CustomEvent("rename", { detail: { id: "s3", name: " ", onDone } })
    );
    await flush();
    expect(onDone).toHaveBeenCalledWith(false);
    // Said as Manual Build and Generated Schedule say it: the version by its name.
    expect(
      q(element, '[data-id="schedules-error"]').textContent.trim()
    ).toMatch(/^Before my changes wasn't renamed\. Give the version a name\./);
    expect(q(element, "c-versions").versions[0].name).toBe("Before my changes");
  });
  it("CORE-6.25: a rename with no answer says Shoresh can't tell whether it was done", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    try {
      getVersions.mockResolvedValue(VERSIONS);
      renameSchedule.mockRejectedValue({
        body: { message: "Disconnected or Canceled" }
      });
      const element = await render();
      q(element, "c-versions").dispatchEvent(
        new CustomEvent("rename", {
          detail: { id: "s3", name: "Last summer", onDone: jest.fn() }
        })
      );
      await flush();
      expect(
        q(element, '[data-id="schedules-error"]').textContent.trim()
      ).toMatch(/^Shoresh can't tell whether Before my changes was renamed\./);
    } finally {
      console.error.mockRestore();
    }
  });
  describe("Excel and Print", () => {
    beforeEach(() => {
      window.print = jest.fn();
    });
    afterEach(() => {
      delete window.print;
    });

    it("are at the bar's right end once a version is open", async () => {
      getVersions.mockResolvedValue(VERSIONS);
      openSchedule.mockImplementation(answerFor);
      const element = await render();
      const group = q(element, '[aria-label="Excel and Print"]');
      expect(group.getAttribute("role")).toBe("group");
      expect(menuOf(element, "export").label).toBe("Excel");
      expect(menuOf(element, "print").label).toBe("Print");
      await expect(element).toBeAccessible();
    });

    it("are not there while nothing is open", async () => {
      getVersions.mockResolvedValue([]);
      const element = await render();
      expect(menuOf(element, "export")).toBeNull();
      expect(menuOf(element, "print")).toBeNull();
    });

    it("downloads the whole week of the version on screen: a sheet per day, then the flat ones", async () => {
      getVersions.mockResolvedValue(VERSIONS);
      openSchedule.mockImplementation(answerFor);
      const element = await render();
      choose(element, "export");
      await flush();
      expect(downloadWorkbook).toHaveBeenCalledTimes(1);
      const [, sheets, fileName] = downloadWorkbook.mock.calls[0];
      expect(sheets.map((x) => x.name)).toEqual([
        "Monday",
        "Tuesday",
        "Wednesday",
        "All Bunks",
        "All Activities"
      ]);
      expect(fileName).toBe("Week 1 - Before my changes.xlsx");
    });

    // PUB-6.10
    it("downloads one choice: every bunk's week, named for it", async () => {
      getVersions.mockResolvedValue(VERSIONS);
      openSchedule.mockImplementation(answerFor);
      const element = await render();
      choose(element, "export", { kind: "group", key: "*" });
      await flush();
      const [, sheets, fileName] = downloadWorkbook.mock.calls[0];
      expect(sheets.map((x) => x.name)).toEqual(["Bunk 1", "Bunk 2"]);
      expect(fileName).toBe("Week 1 - Before my changes - Every Bunk.xlsx");
    });

    it("says a download that failed, and why only in Shoresh's words", async () => {
      getVersions.mockResolvedValue(VERSIONS);
      openSchedule.mockImplementation(answerFor);
      downloadWorkbook.mockRejectedValueOnce(new Error("XLSX is not defined"));
      const element = await render();
      choose(element, "export");
      await flush();
      expect(q(element, '[data-id="schedules-error"]').textContent).toMatch(
        /^The schedule wasn't downloaded\. Try again\. For support: [A-Z0-9]{3}-[A-Z0-9]{3}\.$/
      );
    });

    it("prints the whole week a page per day, and takes the printout away after", async () => {
      getVersions.mockResolvedValue(VERSIONS);
      openSchedule.mockImplementation(answerFor);
      const element = await render();
      expect(printoutOf(element)).toBeNull();
      let pagesWhilePrinting;
      window.print = jest.fn(() => {
        pagesWhilePrinting = printoutOf(element).pages;
      });
      choose(element, "print");
      await flush();
      expect(loadStyle).toHaveBeenCalledTimes(1);
      expect(loadStyle.mock.calls[0][1]).toContain("Print");
      expect(window.print).toHaveBeenCalledTimes(1);
      expect(pagesWhilePrinting.map((p) => p.title)).toEqual([
        "Monday, Jun 29",
        "Tuesday, Jun 30",
        "Wednesday, Jul 1"
      ]);
      const printout = printoutOf(element);
      expect(printout.week).toBe("Week 1");
      expect(printout.version).toBe("Before my changes");
      window.dispatchEvent(new CustomEvent("afterprint"));
      await flush();
      expect(printoutOf(element)).toBeNull();

      // Printing again doesn't load the style again.
      choose(element, "print");
      await flush();
      expect(loadStyle).toHaveBeenCalledTimes(1);
      expect(window.print).toHaveBeenCalledTimes(2);
    });

    // PUB-6.8
    it("prints every bunk a page each, whatever the view on screen", async () => {
      getVersions.mockResolvedValue(VERSIONS);
      openSchedule.mockImplementation(answerFor);
      const element = await render();
      let titles;
      window.print = jest.fn(() => {
        titles = printoutOf(element).pages.map((p) => p.title);
      });
      choose(element, "print", { kind: "group", key: "*" });
      await flush();
      expect(titles).toEqual(["Bunk 1", "Bunk 2"]);
    });

    it("still prints when the print style can't be loaded", async () => {
      getVersions.mockResolvedValue(VERSIONS);
      openSchedule.mockImplementation(answerFor);
      loadStyle.mockRejectedValueOnce(new Error("blocked"));
      const element = await render();
      choose(element, "print");
      await flush();
      expect(window.print).toHaveBeenCalledTimes(1);
    });

    // While under way the menu stays usable (never disabled, which would drop the cursor to the
    // top of the page) and a second choice does nothing.
    it("prints once while printing, the menu still usable", async () => {
      getVersions.mockResolvedValue(VERSIONS);
      openSchedule.mockImplementation(answerFor);
      const element = await render();
      let whilePrinting;
      window.print = jest.fn(() => {
        const menu = menuOf(element, "print");
        whilePrinting = { disabled: menu.disabled, busy: menu.busy };
        choose(element, "print");
      });
      choose(element, "print");
      await flush();
      expect(whilePrinting).toEqual({ disabled: false, busy: true });
      expect(window.print).toHaveBeenCalledTimes(1);
      window.dispatchEvent(new CustomEvent("afterprint"));
      await flush();
      expect(menuOf(element, "print").busy).toBe(false);
    });

    it("makes one file while the file is made, the menu still usable", async () => {
      getVersions.mockResolvedValue(VERSIONS);
      openSchedule.mockImplementation(answerFor);
      let finish;
      downloadWorkbook.mockImplementationOnce(
        () => new Promise((resolve) => (finish = resolve))
      );
      const element = await render();
      choose(element, "export");
      await flush();
      const menu = menuOf(element, "export");
      expect(menu.disabled).toBe(false);
      expect(menu.busy).toBe(true);
      choose(element, "export");
      await flush();
      expect(downloadWorkbook).toHaveBeenCalledTimes(1);
      finish();
      await flush();
      expect(menu.busy).toBe(false);
    });

    it("can't export or print a version with no days", async () => {
      getVersions.mockResolvedValue(VERSIONS);
      openSchedule.mockImplementation(({ scheduleId }) =>
        answerFor({ scheduleId }).then((v) => ({ ...v, days: [] }))
      );
      const element = await render();
      expect(q(element, '[data-id="no-days"]')).not.toBeNull();
      expect(menuOf(element, "export").disabled).toBe(true);
      expect(menuOf(element, "print").disabled).toBe(true);
    });
  });

  // WEEK-6.7: a version changed on another screen shows here without a reload; a rename made
  // here is told to the page, for the other screens' Versions lists.
  describe("WEEK-6.7: a change on one screen shows on the others", () => {
    it("WEEK-6.7: a rename here is told to the page; a refused one is not", async () => {
      getVersions.mockResolvedValue(VERSIONS);
      openSchedule.mockImplementation(answerFor);
      const element = await render();
      const heard = [];
      element.addEventListener("scheduleschanged", (e) => heard.push(e.detail));
      const rename = async (name) => {
        q(element, "c-versions").dispatchEvent(
          new CustomEvent("rename", {
            detail: { id: "s3", name, onDone: jest.fn() }
          })
        );
        await flush();
      };
      renameSchedule.mockRejectedValueOnce({ body: { message: "No." } });
      await rename(" ");
      expect(heard).toEqual([]);
      renameSchedule.mockResolvedValue();
      await rename("Last summer");
      expect(heard).toEqual([{ weekId: "w1", programId: "p1", season: false }]);
    });

    it("WEEK-6.7: a version kept on another screen for this week is listed, the one open staying open", async () => {
      getVersions.mockResolvedValue(VERSIONS);
      openSchedule.mockImplementation(answerFor);
      const element = await render();
      // Another week's change isn't this one's.
      getVersions.mockClear();
      element.readAgain({ weekId: "w2", programId: "p1" });
      await flush();
      expect(getVersions).not.toHaveBeenCalled();
      const kept = {
        id: "s4",
        name: "Before Rebuild",
        origin: "Generated",
        reason: "BeforeRebuild",
        savedAt: "2026-10-16T17:00:00.000Z"
      };
      getVersions.mockResolvedValue([kept, ...VERSIONS]);
      element.readAgain({ weekId: "w1", programId: "p1" });
      await flush();
      const list = q(element, "c-versions");
      expect(list.versions.map((v) => v.id)).toEqual(["s4", "s3", "s2", "s1"]);
      expect(list.label).toBe("Before my changes");
    });

    it("WEEK-6.7: the version open stays on screen while the list is read again, and is read again only if it changed or went", async () => {
      getVersions.mockResolvedValue(VERSIONS);
      openSchedule.mockImplementation(answerFor);
      const element = await render();
      const list = () => q(element, "c-versions");
      expect(list().label).toBe("Before my changes");
      // Still there as it was: never blanked, not read again.
      openSchedule.mockClear();
      const reading = later();
      getVersions.mockReturnValueOnce(reading.promise);
      element.readAgain({ weekId: "w1", programId: "p1" });
      await flush();
      expect(list().label).toBe("Before my changes");
      expect(list().versions).toHaveLength(3);
      reading.answer(VERSIONS);
      await flush();
      expect(openSchedule).not.toHaveBeenCalled();
      expect(list().label).toBe("Before my changes");
      // Renamed on another screen: read again, under its new name.
      const renamed = { ...VERSIONS[0], name: "Trip week" };
      getVersions.mockResolvedValue([renamed, ...VERSIONS.slice(1)]);
      openSchedule.mockImplementation(({ scheduleId }) =>
        answerFor({ scheduleId }).then((view) => ({
          ...view,
          schedule: { ...view.schedule, name: "Trip week" }
        }))
      );
      element.readAgain({ weekId: "w1", programId: "p1" });
      await flush();
      expect(openSchedule).toHaveBeenCalledWith({ scheduleId: "s3" });
      expect(list().label).toBe("Trip week");
      // Deleted on another screen: the newest left opens.
      openSchedule.mockClear();
      openSchedule.mockImplementation(answerFor);
      getVersions.mockResolvedValue(VERSIONS.slice(1));
      element.readAgain({ weekId: "w1", programId: "p1" });
      await flush();
      expect(openSchedule).toHaveBeenCalledWith({ scheduleId: "s2" });
      expect(list().label).toBe("Imported again");
    });

    it("WEEK-6.7: a change told while a read is on its way is read once it is done", async () => {
      getVersions.mockResolvedValue(VERSIONS);
      openSchedule.mockImplementation(answerFor);
      const element = await render();
      const opening = later();
      openSchedule.mockReturnValueOnce(opening.promise);
      q(element, "c-versions").dispatchEvent(
        new CustomEvent("open", { detail: { id: "s2" } })
      );
      await flush();
      getVersions.mockClear();
      element.readAgain({ weekId: "w1", programId: "p1" });
      await flush();
      expect(getVersions).not.toHaveBeenCalled();
      opening.answer(await answerFor({ scheduleId: "s2" }));
      await flush();
      expect(getVersions).toHaveBeenCalledTimes(1);
    });
  });
});
