// Elective seats, the screen (electives slice E7; repo ADR 0018 choices 28 to 37): the start, both
// views, the pop-out for one elective at a time (c/electiveTime), Assign seats, Finalize and its refusal,
// Final and Out of date, Start a new version, the counter's problems, and axe. Names are made up.
import { createElement } from "lwc";
import ElectiveSeats from "c/electiveSeats";
import seatsSetup from "@salesforce/apex/ElectiveSeatsController.seatsSetup";
import openRun from "@salesforce/apex/ElectiveSeatsController.openRun";
import assignSeats from "@salesforce/apex/ElectiveSeatsController.assignSeats";
import changeSeat from "@salesforce/apex/ElectiveSeatsController.changeSeat";
import finalizeRun from "@salesforce/apex/ElectiveSeatsController.finalizeRun";
import startNewVersion from "@salesforce/apex/ElectiveSeatsController.startNewVersion";
import { buildTerms } from "c/terms";
import { nsRecord } from "test-support/namespace";
import { MONDAY, TUESDAY, assignedView, runView, seat } from "./data/run";
import { flush } from "test-support/flush";

const SETUP = {
  season: { Id: "se1", Name: "Summer 2027", Camp__c: "ca1" },
  weeks: [
    { Id: "w1", Name: "Week 1" },
    { Id: "w2", Name: "Week 2" }
  ],
  programs: [{ program: { Id: "p1", Name: "Main" }, divisions: [] }],
  schedules: [
    {
      Id: "s1",
      Program__c: "p1",
      Week__c: "w1",
      Status__c: "Draft",
      Origin__c: "Manual"
    }
  ],
  electives: {
    sets: [{ Id: "e1", Name: "Chugim" }],
    offerings: [],
    linkedChoices: []
  },
  labels: []
};
const RUN_INFO = runView().run;
const SITUATION = { runs: [RUN_INFO] };

const $ = (element, selector) => element.shadowRoot.querySelector(selector);
const $$ = (element, selector) => [
  ...element.shadowRoot.querySelectorAll(selector)
];
function text(node) {
  return node ? node.textContent.replace(/\s+/g, " ").trim() : null;
}

async function render({
  situation = SITUATION,
  view = runView(),
  setup = SETUP,
  words = [],
  opening = null
} = {}) {
  seatsSetup.mockResolvedValue(situation);
  openRun.mockResolvedValue(view);
  const element = createElement("c-elective-seats", {
    is: ElectiveSeats
  });
  element.terms = buildTerms([
    { term: "Group", singular: "Bunk", plural: "Bunks", isCustom: true },
    {
      term: "ElectiveSet",
      singular: "Elective set",
      plural: "Elective sets",
      isCustom: false
    },
    ...words
  ]);
  element.opening = opening;
  element.setup = nsRecord(setup);
  document.body.appendChild(element);
  await flush();
  return element;
}

/** Five reads in a row fail (FAILED_READS), three seconds apart. */
async function fiveFailedReads(left = 5) {
  if (!left) return;
  jest.advanceTimersByTime(3000);
  await flush();
  await fiveFailedReads(left - 1);
}

/** A row of the green button's menu, or of Build, chosen. */
async function choose(element, id, value) {
  $(element, `c-rail-pop[data-id="${id}"]`).dispatchEvent(
    new CustomEvent("select", { detail: { value } })
  );
  await flush();
}
const finalize = (element) => choose(element, "primary", "finalize");
/** The green button's word: its own, or its menu's. */
const green = (element) => {
  const now = $(element, '[data-id="primary"]');
  return now.label || text(now);
};
const why = (element) => $(element, 'c-rail-sub[data-id="why"]');

/** The pop-out, opened from a cell of the board: what is in it. */
const ARCHERY_MONDAY = "2027-07-05|b1|d1|o1";
const popOut = (element) => $(element, "c-elective-time");
const within = (element, selector) => [
  ...popOut(element).shadowRoot.querySelectorAll(selector)
];
async function openCell(element, cell = ARCHERY_MONDAY) {
  $(element, `button[data-cell="${cell}"]`).click();
  await flush();
}
const lockOf = (element, camper) =>
  within(element, `[data-id="lock"][data-camper="${camper}"]`)[0];
const nameOf = (element, camper) =>
  within(element, `[data-id="name"][data-camper="${camper}"]`)[0];
async function moveTo(element, camper, offering) {
  nameOf(element, camper).click();
  await flush();
  within(element, "c-asked-for")[0].dispatchEvent(new CustomEvent("move"));
  await flush();
  within(element, `[data-id="tile"][data-to="${offering}"]`)[0].click();
  await flush();
}

afterEach(() => {
  while (document.body.firstChild)
    document.body.removeChild(document.body.firstChild);
  jest.clearAllMocks();
});

describe("the start", () => {
  it("opens the latest run of the week and set, with Assign seats as the main button", async () => {
    const element = await render();
    expect(seatsSetup).toHaveBeenCalledWith({ seasonId: "se1" });
    expect(openRun).toHaveBeenCalledWith({ runId: "r1" });
    expect($(element, 'c-rail-picker[data-id="week"]').value).toBe("w1");
    // One set: its name, with nothing to choose.
    expect($(element, 'c-rail-picker[data-id="set"]')).toBeNull();
    expect(text($(element, '[data-id="set-name"]'))).toBe("Chugim");
    // One schedule this week: nothing asked.
    expect($(element, 'c-rail-picker[data-id="schedule"]')).toBeNull();
    expect(green(element)).toBe("Assign Seats");
    // No seats yet: no one to place, no Assign Again.
    expect($(element, '[data-id="placed"]')).toBeNull();
    expect($(element, '[data-id="assign-again"]')).toBeNull();
    expect(text($(element, '[data-id="bring-in"]'))).toBe("Import Choices");
    // Import Choices is in the rail's Build menu, a menu item, not a button of its own.
    expect(
      $(
        element,
        'c-rail-pop[data-id="build-menu"] [data-id="bring-in"]'
      ).getAttribute("role")
    ).toBe("menuitem");
    await expect(element).toBeAccessible();
  });

  it("opens on the run Roots' hand is about: its set and week (repo ADR 0020 choice 10)", async () => {
    const element = await render();
    expect(element.openWeek("w2", "e1")).toBe(true);
    await flush();
    expect($(element, 'c-rail-picker[data-id="week"]').value).toBe("w2");
    // A week it doesn't know leaves it where it is.
    expect(element.openWeek("nope", "e1")).toBe(true);
    await flush();
    expect($(element, 'c-rail-picker[data-id="week"]').value).toBe("w2");
  });

  it("drawn fresh from Roots' hand, starts on the week it was opened on, not the latest run's", async () => {
    const element = await render({
      opening: { weekId: "w2", setId: "e2" },
      setup: {
        ...SETUP,
        electives: {
          ...SETUP.electives,
          sets: [...SETUP.electives.sets, { Id: "e2", Name: "Hobbies" }]
        }
      }
    });
    expect($(element, 'c-rail-picker[data-id="week"]').value).toBe("w2");
    // Two sets: one is chosen from the list.
    expect($(element, '[data-id="set-name"]')).toBeNull();
    const set = $(element, 'c-rail-picker[data-id="set"]');
    expect(set.value).toBe("e2");
    expect(set.options.map(({ label }) => label)).toEqual([
      "Chugim",
      "Hobbies"
    ]);
  });

  describe("the run Roots' hand counted (repo ADR 0020 choice 10)", () => {
    // Week 1 has two schedules; on s1, run A is committed and the later run B not (Final); on s2,
    // run C is the latest of all.
    const TWO = {
      ...SETUP,
      schedules: [
        ...SETUP.schedules,
        {
          Id: "s2",
          Program__c: "p1",
          Week__c: "w1",
          Status__c: "Draft",
          Origin__c: "Generated"
        }
      ]
    };
    const A = { ...RUN_INFO, id: "rA", scheduleId: "s1", status: "Committed" };
    const B = { ...RUN_INFO, id: "rB", scheduleId: "s1", status: "Final" };
    const C = { ...RUN_INFO, id: "rC", scheduleId: "s2", status: "Final" };
    const situation = { runs: [A, B, C] };
    const shown = (element) =>
      $(element, 'c-rail-picker[data-id="schedule"]').value;
    const opened = () => openRun.mock.calls.map((c) => c[0].runId);

    it("on its own, opens the latest run's schedule, its committed run first", async () => {
      const element = await render({ setup: TWO, situation });
      expect(shown(element)).toBe("s2");
      expect(opened()).toEqual(["rC"]);
      // On s1, the committed run, not the later one.
      openRun.mockClear();
      $(element, 'c-rail-picker[data-id="schedule"]').dispatchEvent(
        new CustomEvent("change", { detail: { value: "s1" } })
      );
      await flush();
      expect(opened()).toEqual(["rA"]);
    });

    it("ELECT-5.11: a slow read of a run already left that fails says nothing over the run now shown", async () => {
      const element = await render({ setup: TWO, situation });
      let failSlow;
      openRun.mockReturnValueOnce(
        new Promise((_, fail) => {
          failSlow = fail;
        })
      );
      const picker = () => $(element, 'c-rail-picker[data-id="schedule"]');
      picker().dispatchEvent(
        new CustomEvent("change", { detail: { value: "s1" } })
      );
      await flush();
      picker().dispatchEvent(
        new CustomEvent("change", { detail: { value: "s2" } })
      );
      await flush();
      expect(shown(element)).toBe("s2");
      failSlow(new Error("timed out"));
      await flush();
      expect($(element, '[data-id="error"]')).toBeNull();
    });

    it("ELECT-5.11: a slow failed read of a run left for a schedule with no run says nothing", async () => {
      const element = await render({ setup: TWO, situation: { runs: [A] } });
      const pick = (value) =>
        $(element, 'c-rail-picker[data-id="schedule"]').dispatchEvent(
          new CustomEvent("change", { detail: { value } })
        );
      pick("s2");
      await flush();
      let failSlow;
      openRun.mockReturnValueOnce(
        new Promise((_, fail) => {
          failSlow = fail;
        })
      );
      pick("s1");
      await flush();
      pick("s2");
      await flush();
      failSlow(new Error("timed out"));
      await flush();
      expect($(element, '[data-id="error"]')).toBeNull();
    });

    it("drawn fresh, opens on the exact run asked for", async () => {
      const element = await render({
        setup: TWO,
        situation,
        opening: { weekId: "w1", setId: "e1", scheduleId: "s1", runId: "rB" }
      });
      expect(shown(element)).toBe("s1");
      expect(opened()).toEqual(["rB"]);
    });

    it("already open, moves to the exact run asked for", async () => {
      const element = await render({ setup: TWO, situation });
      openRun.mockClear();
      expect(element.openWeek("w1", "e1", "s1", "rA")).toBe(true);
      await flush();
      expect(shown(element)).toBe("s1");
      expect(opened()).toEqual(["rA"]);
    });

    it("when that run is gone, opens the set and week as before", async () => {
      const element = await render({
        setup: TWO,
        situation,
        opening: { weekId: "w1", setId: "e1", scheduleId: "s1", runId: "gone" }
      });
      expect(shown(element)).toBe("s2");
      expect(opened()).toEqual(["rC"]);
    });
  });

  it("asks Schedule when the week has two schedules, its picker named", async () => {
    const element = await render({
      setup: {
        ...SETUP,
        schedules: [
          ...SETUP.schedules,
          {
            Id: "s2",
            Program__c: "p1",
            Week__c: "w1",
            Status__c: "Draft",
            Origin__c: "Generated"
          }
        ]
      }
    });
    const picker = $(element, 'c-rail-picker[data-id="schedule"]');
    expect(picker.label).toBe("Schedule");
    expect(picker.options.map((o) => o.label)).toEqual([
      "Manual Build",
      "Generated Schedule"
    ]);
    expect(picker.value).toBe("s1");
    // Its choice stops at about 8em (the rail keeps to one row at 1440): the whole name is on
    // the button's hover and read out. Never on the picker itself, where the hover name would
    // show over the open menu's rows.
    expect(picker.classList.contains("schedule-picker")).toBe(true);
    expect(picker.title).toBe("");
    const pop = picker.shadowRoot.querySelector("c-rail-pop");
    const word = pop.shadowRoot.querySelector('[data-id="button"]');
    expect(word.getAttribute("aria-label")).toBe("Manual Build");
    expect(word.title).toBe("Manual Build");
    expect(pop.shadowRoot.querySelector('[data-id="pop"]').title).toBe("");
  });

  // Word walk W6: Week 1's choices may be on its other schedule, so the one shown is named.
  it("with two schedules, says which one has no choices yet", async () => {
    const element = await render({
      situation: { runs: [] },
      setup: {
        ...SETUP,
        schedules: [
          ...SETUP.schedules,
          {
            Id: "s2",
            Program__c: "p1",
            Week__c: "w1",
            Status__c: "Draft",
            Origin__c: "Generated"
          }
        ]
      }
    });
    expect($(element, '[data-id="no-run"]').title).toBe(
      "No choices imported for Chugim on Week 1's Manual Build yet."
    );
  });

  // ELECT-6.5
  it("ELECT-6.5: the schedule picked to assign against is never remembered: drawn fresh, it starts as on a first visit and asks again, and nothing is written", async () => {
    const twoSchedules = {
      ...SETUP,
      schedules: [
        ...SETUP.schedules,
        {
          Id: "s2",
          Program__c: "p1",
          Week__c: "w1",
          Status__c: "Draft",
          Origin__c: "Generated"
        }
      ]
    };
    const stored = jest.spyOn(Storage.prototype, "setItem");
    const picker = (element) => $(element, 'c-rail-picker[data-id="schedule"]');
    const noRun = (element) => $(element, '[data-id="no-run"]').title;
    try {
      // A first visit: the set is on both of Week 1's schedules, so it asks, starting on the first.
      let element = await render({
        setup: twoSchedules,
        situation: { runs: [] }
      });
      expect(picker(element).value).toBe("s1");
      const firstVisit = noRun(element);
      expect(firstVisit).toBe(
        "No choices imported for Chugim on Week 1's Manual Build yet."
      );
      // The director picks the second.
      picker(element).dispatchEvent(
        new CustomEvent("change", { detail: { value: "s2" } })
      );
      await flush();
      expect(picker(element).value).toBe("s2");
      expect(noRun(element)).toBe(
        "No choices imported for Chugim on Week 1's Generated Schedule yet."
      );
      // Closed and drawn fresh, as a page reload draws it: the pick is not brought back.
      document.body.removeChild(element);
      element = await render({
        setup: twoSchedules,
        situation: { runs: [] }
      });
      expect(picker(element).label).toBe("Schedule");
      expect(picker(element).options.map((o) => o.value)).toEqual(["s1", "s2"]);
      expect(picker(element).value).toBe("s1");
      expect(noRun(element)).toBe(firstVisit);
      // Nothing written anywhere: no browser storage, and only reads went to Salesforce.
      expect(stored).not.toHaveBeenCalled();
      expect(window.localStorage.length).toBe(0);
      expect(window.sessionStorage.length).toBe(0);
      // Every Apex method the screen imports, read from its source so one added later is
      // covered too: only Seats setup's two reads (one a visit) were called. A method this file
      // doesn't mock fails here, as it isn't a Jest mock.
      const source = ["electiveSeats.js", "whichRun.js"]
        .map((file) =>
          require("fs").readFileSync(
            require("path").join(__dirname, "..", file),
            "utf8"
          )
        )
        .join("\n");
      const imported = [
        ...source.matchAll(/from "(@salesforce\/apex\/[^"]+)"/g)
      ].map((m) => m[1]);
      expect(imported).toContain(
        "@salesforce/apex/ElectiveSeatsController.seatsSetup"
      );
      const calls = Object.fromEntries(
        imported.map((name) => [name, require(name).default.mock.calls])
      );
      expect(calls).toEqual(
        Object.fromEntries(
          imported.map((name) => [
            name,
            name.endsWith(".seatsSetup")
              ? [[{ seasonId: "se1" }], [{ seasonId: "se1" }]]
              : []
          ])
        )
      );
    } finally {
      stored.mockRestore();
    }
  });

  it("says when no choices are in yet, and when there is no elective set", async () => {
    let element = await render({ situation: { runs: [] } });
    expect($(element, '[data-id="no-run"]').title).toBe(
      "No choices imported for Chugim in Week 1 yet."
    );
    expect($(element, '[data-id="primary"]')).toBeNull();
    document.body.removeChild(element);
    element = await render({
      situation: { runs: [] },
      setup: { ...SETUP, electives: { sets: [] } }
    });
    expect($(element, '[data-id="no-sets"]').title).toBe(
      "No elective sets yet. Make one on Electives first."
    );
  });

  // ELECT-4.9
  it.each([
    ["before", runView({ times: [] })],
    [
      "after Assign seats, with no one seated",
      assignedView({ times: [], seats: [] })
    ]
  ])(
    "says when the set isn't on the week's schedule (%s), with no Assign seats or Finalize",
    async (_when, view) => {
      // The walk-through's camp: choices brought in against a week whose schedule has no Chugim
      // cell. Assign seats used to say "0 of 0 placed" and offer Finalize, seating nobody.
      const element = await render({ view });
      expect($(element, '[data-id="no-times"]').title).toBe(
        "Chugim isn't on Week 1's Manual Build yet."
      );
      expect($(element, '[data-id="primary"]')).toBeNull();
      expect($(element, '[data-id="assign-again"]')).toBeNull();
      expect($(element, '[data-id="by-offering"]')).toBeNull();
    }
  );

  it("still opens another version when the set isn't on the schedule", async () => {
    const other = { ...RUN_INFO, id: "r0", status: "Final" };
    const element = await render({
      situation: { runs: [other, RUN_INFO] },
      view: runView({ times: [] })
    });
    expect(green(element)).toBe("Versions");
    expect($(element, '[data-id="finalize"]')).toBeNull();
    expect($$(element, '[data-id="versions"] .run-row')).toHaveLength(2);
  });

  it("keeps seats on the board when the set left the schedule after they were assigned", async () => {
    const element = await render({ view: assignedView({ times: [] }) });
    expect($(element, '[data-id="no-times"]')).toBeNull();
    expect($(element, '[data-id="by-offering"]')).not.toBeNull();
  });

  it("says electives in the camp's word: Chug seats, Chugim (wiki decision 66)", async () => {
    const words = [
      { term: "Elective", singular: "Chug", plural: "Chugim", isCustom: true }
    ];
    let element = await render({
      situation: { runs: [] },
      setup: { ...SETUP, electives: { sets: [] } },
      words
    });
    expect(text($(element, "[data-heading]"))).toBe("Chug Seats");
    expect($(element, '[data-id="no-sets"]').title).toBe(
      // CORE-1.34: the set follows the camp's Elective word.
      "No Chugim yet. Make one on Chugim first."
    );
    document.body.removeChild(element);
    seatsSetup.mockRejectedValue({ body: { message: "Gone." } });
    element = createElement("c-elective-seats", {
      is: ElectiveSeats
    });
    element.terms = buildTerms(words);
    element.setup = nsRecord(SETUP);
    document.body.appendChild(element);
    await flush();
    expect(text(element.shadowRoot.firstChild.parentNode)).toContain(
      "Couldn't open Chug Seats."
    );
  });

  it("Bring in choices opens that screen, for the set, week and schedule on screen", async () => {
    const element = await render();
    const go = jest.fn();
    element.addEventListener("navigate", go);
    $(element, '[data-id="bring-in"]').click();
    const detail = go.mock.calls[0][0].detail;
    expect(detail.screen).toBe("bringInChoices");
    expect(detail.choices).toEqual({
      setId: "e1",
      weekId: $(element, '[data-id="week"]').value,
      scheduleId: expect.any(String)
    });
    expect(detail.choices.weekId).toBeTruthy();
    expect(detail.choices.setId).toBeTruthy();
  });
});

describe("By offering", () => {
  it("draws each offering's count at each time, the dots, and Dropped with what it had", async () => {
    const element = await render({
      view: assignedView({
        dropped: JSON.stringify([{ t: `${MONDAY}|b1|d1`, a: "a3", h: 2, m: 3 }])
      })
    });
    expect($$(element, ".time-head").map(text)).toEqual([
      "Mon 12:30",
      "Tue 12:30"
    ]);
    expect($$(element, ".offer-name").map(text)).toEqual([
      "Archery",
      "Drama",
      "Pottery"
    ]);
    const archery = $(element, 'button[data-cell="2027-07-05|b1|d1|o1"]');
    expect(text(archery)).toBe("2 of 2");
    expect(archery.getAttribute("aria-label")).toBe(
      "Archery, Monday 12:30: 2 of 2"
    );
    expect(archery.querySelectorAll(".dot_on")).toHaveLength(2);
    const dropped = $(element, 'button[data-cell="2027-07-05|b1|d1|o3"]');
    expect(text(dropped)).toBe("Dropped had 2 of 3");
    expect(dropped.querySelector(".scheduler-look-mark")).not.toBeNull();
    await expect(element).toBeAccessible();
  });

  // DIV-1.5
  it("a name in the pop-out opens the panel By Camper opens, naming two bunks of one name with their divisions", async () => {
    const view = assignedView();
    view.groups = view.groups.map((g) => {
      return g.id === "g2"
        ? { ...g, name: "Aspen", divisionId: "d2", divisionName: "Seniors" }
        : g;
    });
    const element = await render({ view });
    await openCell(element, "2027-07-06|b1|d1|o1");
    const name = nameOf(element, "c1");
    name.click();
    await flush();
    const panel = within(element, "c-asked-for")[0];
    const lines = [...panel.shadowRoot.querySelectorAll('[data-id="bunk"]')];
    expect(lines.map(text)).toEqual(["Aspen (Juniors)"]);
    expect(popOut(element).shadowRoot.activeElement === panel).toBe(true);
    await expect(element).toBeAccessible();
    // Escape: the panel alone closes, the cursor back on the name.
    panel.shadowRoot.querySelector('[data-id="panel"]').dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        composed: true
      })
    );
    await flush();
    expect(within(element, "c-asked-for")).toEqual([]);
    expect(
      popOut(element).shadowRoot.activeElement === nameOf(element, "c1")
    ).toBe(true);
  });

  it("a camper's panel opened while a save goes on stays open when it is done", async () => {
    const element = await render({ view: assignedView() });
    await openCell(element);
    let answer;
    changeSeat.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      })
    );
    lockOf(element, "c2").click();
    await flush();
    nameOf(element, "c1").click();
    await flush();
    answer(assignedView({ revision: 3 }));
    await flush();
    expect(within(element, "c-asked-for")).toHaveLength(1);
  });

  // API-4.3: a camper withdrawn in the camp's other system is not in the run's next answer.
  it("a camper withdrawn, their panel opened there while a save goes on: the panel goes, and the time stays to work in", async () => {
    const element = await render({ view: assignedView() });
    await openCell(element);
    let answer;
    changeSeat.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      })
    );
    lockOf(element, "c2").click();
    await flush();
    nameOf(element, "c1").click();
    await flush();
    expect(within(element, "c-asked-for")).toHaveLength(1);
    const { campers, seats } = assignedView();
    answer(
      assignedView({
        revision: 3,
        campers: campers.filter(({ id }) => id !== "c1"),
        seats: seats.filter(({ camperId }) => camperId !== "c1")
      })
    );
    await flush();
    expect(within(element, "c-asked-for")).toEqual([]);
    expect(nameOf(element, "c1")).toBeUndefined();
    expect(nameOf(element, "c2")).toBeDefined();
    // Back in the camp's other system: there again, their panel closed until it is asked for.
    changeSeat.mockResolvedValue(assignedView({ revision: 4 }));
    lockOf(element, "c2").click();
    await flush();
    expect(nameOf(element, "c1")).toBeDefined();
    expect(within(element, "c-asked-for")).toEqual([]);
  });

  it("an elective along the bottom opens at Tuesday's time from Tuesday's cell", async () => {
    const element = await render({ view: assignedView() });
    await openCell(element, "2027-07-06|b1|d1|o1");
    within(element, '[data-id="tile"][data-to="o2"]')[0].click();
    await flush();
    expect(text(within(element, '[data-id="heading"]')[0])).toBe(
      "Drama · Tue 12:30"
    );
  });

  it("an elective along the bottom opens at the same time, and Close goes to its cell", async () => {
    const element = await render({ view: assignedView() });
    await openCell(element);
    within(element, '[data-id="tile"][data-to="o2"]')[0].click();
    await flush();
    const heading = within(element, '[data-id="heading"]')[0];
    expect(text(heading)).toBe("Drama · Mon 12:30");
    expect(popOut(element).shadowRoot.activeElement === heading).toBe(true);
    expect(changeSeat).not.toHaveBeenCalled();
    within(element, '[data-id="close"]')[0].click();
    await flush();
    expect(
      element.shadowRoot.activeElement ===
        $(element, 'button[data-cell="2027-07-05|b1|d1|o2"]')
    ).toBe(true);
  });

  it("ELECT-6.8: a cell opens over the screen, the cursor on its heading, and Close goes back to it", async () => {
    const element = await render({ view: assignedView() });
    await openCell(element);
    const heading = within(element, '[data-id="heading"]')[0];
    expect(text(heading)).toBe("Archery · Mon 12:30");
    expect(popOut(element).shadowRoot.activeElement === heading).toBe(true);
    await expect(element).toBeAccessible();
    within(element, '[data-id="close"]')[0].click();
    await flush();
    expect(popOut(element)).toBeNull();
    expect(
      element.shadowRoot.activeElement ===
        $(element, `button[data-cell="${ARCHERY_MONDAY}"]`)
    ).toBe(true);
  });

  it("the padlock locks a seat as it is, and the cursor stays on it", async () => {
    const element = await render({ view: assignedView() });
    await openCell(element);
    changeSeat.mockResolvedValue(assignedView({ revision: 3 }));
    lockOf(element, "c1").click();
    await flush();
    expect(JSON.parse(changeSeat.mock.calls[0][0].request)).toEqual({
      runId: "r1",
      revision: 2,
      camperId: "c1",
      day: MONDAY,
      blockId: "b1",
      locked: true
    });
    // Said in the pop-out, and not behind it as well; nor again once it is closed.
    expect(within(element, '[data-id="status"]').map(text)).toEqual([
      "Locked Maya Fernwood."
    ]);
    expect(text($(element, '[data-id="status"]'))).toBe("");
    const { dataset } = popOut(element).shadowRoot.activeElement;
    expect([dataset.id, dataset.camper]).toEqual(["lock", "c1"]);
    popOut(element).dispatchEvent(new CustomEvent("close"));
    await flush();
    expect(text($(element, '[data-id="status"]'))).toBe("");
  });

  it("a camper picked, then another elective: moved there by hand, locked", async () => {
    const element = await render({ view: assignedView() });
    await openCell(element);
    changeSeat.mockResolvedValue(assignedView({ revision: 3 }));
    await moveTo(element, "c1", "o2");
    expect(JSON.parse(changeSeat.mock.calls[0][0].request)).toEqual({
      runId: "r1",
      revision: 2,
      camperId: "c1",
      day: MONDAY,
      blockId: "b1",
      offeringId: "o2"
    });
    expect(within(element, '[data-id="status"]').map(text)).toEqual([
      "Moved Maya Fernwood to Drama, locked."
    ]);
  });

  it("a refused change is said in the pop-out, once, and nothing else changes", async () => {
    const element = await render({ view: assignedView() });
    await openCell(element);
    changeSeat.mockRejectedValue({
      body: {
        message:
          "These seats have changed since you opened them. Reload the page to see them."
      }
    });
    lockOf(element, "c2").click();
    await flush();
    expect(within(element, '[data-id="error"]').map(text)).toEqual([
      "That seat wasn't changed. These seats have changed since you opened them. Reload the page to see them."
    ]);
    expect($(element, '[data-id="error"]')).toBeNull();
    expect(lockOf(element, "c2").getAttribute("aria-pressed")).toBe("true");
  });

  describe("a refused change keeps the cursor on what asked, never the page", () => {
    const refuse = () =>
      changeSeat.mockRejectedValue({
        body: {
          message: "These seats have changed since you opened them."
        }
      });

    it("the padlock, and a move: on that camper", async () => {
      const element = await render({ view: assignedView() });
      await openCell(element);
      refuse();
      lockOf(element, "c2").click();
      await flush();
      const on = () => popOut(element).shadowRoot.activeElement.dataset.camper;
      expect(on()).toBe("c2");
      await moveTo(element, "c1", "o2");
      expect(changeSeat).toHaveBeenCalledTimes(2);
      expect(on()).toBe("c1");
    });

    it("Unlock on a lock that no longer applies", async () => {
      const base = assignedView().seats.filter((s) => s.day === MONDAY);
      const c3 = seat("x9", "c3", TUESDAY, "o4", { locked: true });
      const c4 = seat("x10", "c4", TUESDAY, "o4", { locked: true });
      const element = await render({
        view: assignedView({ seats: [...base, c3, c4] })
      });
      refuse();
      $$(element, '[data-id="stray"] button')[1].click();
      await flush();
      expect(
        element.shadowRoot.activeElement ===
          $(element, '[data-id="stray"] button[data-seat="x10"]')
      ).toBe(true);
    });
  });

  it("Unlock on a lock that no longer applies keeps the cursor: the next notice, then the main button", async () => {
    const base = assignedView().seats.filter((s) => s.day === MONDAY);
    // Ceramics is not confirmed: both locks no longer apply.
    const c3 = seat("x9", "c3", TUESDAY, "o4", { locked: true });
    const c4 = seat("x10", "c4", TUESDAY, "o4", { locked: true });
    const element = await render({
      view: assignedView({ seats: [...base, c3, c4] })
    });
    expect($$(element, '[data-id="stray"]')).toHaveLength(2);
    changeSeat.mockResolvedValue(
      assignedView({ revision: 3, seats: [...base, c4] })
    );
    $(element, '[data-id="stray"] button').click();
    await flush();
    expect($$(element, '[data-id="stray"]')).toHaveLength(1);
    expect(
      element.shadowRoot.activeElement ===
        $(element, '[data-id="stray"] button')
    ).toBe(true);
    changeSeat.mockResolvedValue(assignedView({ revision: 4, seats: base }));
    $(element, '[data-id="stray"] button').click();
    await flush();
    expect($(element, '[data-id="stray"]')).toBeNull();
    expect(
      element.shadowRoot.activeElement === $(element, '[data-id="primary"]')
    ).toBe(true);
  });
});

describe("By camper", () => {
  it("lists each bunk's campers with their offering and how it ranked, then No Bunk, marked", async () => {
    const element = await render({ view: assignedView() });
    $(element, 'button[data-view="camper"]').click();
    await flush();
    expect(
      $(element, 'button[data-view="camper"]').getAttribute("aria-pressed")
    ).toBe("true");
    expect(
      $$(element, ".section-head").map((h) => [
        text(h.querySelector('span[aria-hidden="true"]')),
        text(h.querySelector(".section-count"))
      ])
    ).toEqual([
      ["Aspen", "2"],
      ["Willow", "1"],
      ["No Bunk", "1"]
    ]);
    // Read as one name with its unit, never "Aspen2" (word walk 2026-11-12).
    expect(
      $$(element, ".section-head").map((h) =>
        text(h.querySelector(".slds-assistive-text"))
      )
    ).toEqual([
      "Aspen, 2 campers",
      "Willow, 1 camper",
      "No Bunk, 1 camper, needs a look"
    ]);
    const rows = $$(element, ".camper-row");
    expect(text(rows[0].querySelector(".camper-name"))).toBe("Ari Brookfield");
    const ari = [...rows[0].querySelectorAll("td")];
    expect(ari.map(text)).toEqual(["Archery", "Pottery · 2nd"]);
    // His Monday seat is locked: the padlock in the cell's bottom-right.
    expect(ari[0].querySelector(".cell-lock c-lock").label).toBe("Locked");
    expect(ari[1].querySelector(".cell-lock")).toBeNull();
    // Bea has no seat on Tuesday: an empty slot with the corner.
    const bea = [...rows[3].querySelectorAll("td")];
    expect(bea[1].querySelector(".empty-slot")).not.toBeNull();
    expect(bea[1].querySelector(".scheduler-look-mark")).not.toBeNull();
    // The dot carries no words beside it; they are on hover (word walk W3).
    expect(bea[1].querySelector(".scheduler-look-mark").title).toBe(
      "No seat yet"
    );
    expect(
      $(element, '[data-id="no-bunk"]').querySelector(".scheduler-look-mark")
        .title
    ).toBe("Needs a look");
    await expect(element).toBeAccessible();
  });

  it("a parent's comment is in the panel their camper's name opens, and nowhere before it", async () => {
    const element = await render({ view: assignedView() });
    $(element, 'button[data-view="camper"]').click();
    await flush();
    const { comment, id } = assignedView().campers.find((c) => c.comment);
    expect($(element, '[data-id="by-camper"]').textContent).not.toContain(
      comment
    );
    $(element, `[data-asks="${id}"]`).click();
    await flush();
    const panel = $(element, '[data-id="asked"]').shadowRoot;
    expect(text(panel.querySelector('[data-id="comment"]'))).toBe(
      `From the sheet: ${comment}`
    );
  });
});

describe("a camper's name, and what they asked for (ELECT-6.7)", () => {
  const names = (element) => $$(element, ".name-button");
  const panelOf = (element) => $(element, '[data-id="asked"]');
  const inside = (element, selector) =>
    panelOf(element).shadowRoot.querySelector(selector);
  const rowsOf = (element) =>
    [...panelOf(element).shadowRoot.querySelectorAll(".row")].map(text);
  async function press(button) {
    button.click();
    await flush();
  }
  async function byCamper(view = assignedView()) {
    const element = await render({ view });
    await press($(element, 'button[data-view="camper"]'));
    return element;
  }

  it("opens from the name in By camper, holds the cursor, and gives it back on Escape", async () => {
    const element = await byCamper();
    const [ari] = names(element);
    expect(text(ari)).toBe("Ari Brookfield");
    expect(ari.getAttribute("aria-expanded")).toBe("false");
    await press(ari);
    expect(names(element)[0].getAttribute("aria-expanded")).toBe("true");
    expect(rowsOf(element)).toEqual([
      "1stArchery, got it, Monday 12:30Mon 12:30",
      "2ndPottery, got it, Tuesday 12:30Tue 12:30"
    ]);
    const panel = inside(element, '[data-id="panel"]');
    expect(panel.getAttribute("aria-label")).toBe("Ari Brookfield");
    expect(element.shadowRoot.activeElement === panelOf(element)).toBe(true);
    await expect(element).toBeAccessible();
    panel.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
    );
    await flush();
    expect(panelOf(element)).toBeNull();
    expect(element.shadowRoot.activeElement === names(element)[0]).toBe(true);
  });

  it("closes on its name again, on another name, and with a press anywhere else", async () => {
    const element = await byCamper();
    await press(names(element)[0]);
    await press(names(element)[0]);
    expect(panelOf(element)).toBeNull();
    await press(names(element)[0]);
    await press(names(element)[1]);
    expect($$(element, '[data-id="asked"]').map((p) => p.name)).toEqual([
      "Maya Fernwood"
    ]);
    await press(inside(element, ".row"));
    expect(panelOf(element)).not.toBeNull();
    await press(document.body);
    expect(panelOf(element)).toBeNull();
  });

  it.each([
    ["", "No choices"],
    ["not a list", "Choices couldn't be read"]
  ])("says in one line when the saved choices are %j", async (saved, line) => {
    const view = assignedView();
    view.campers[1].choices = saved;
    const element = await byCamper(view);
    await press(names(element)[0]);
    expect(text(inside(element, '[data-id="line"]'))).toBe(line);
    expect(rowsOf(element)).toEqual([]);
    await expect(element).toBeAccessible();
  });
});

describe("the bar", () => {
  const partsOf = (element) => [...$(element, ".bar").children];
  it.each([
    ["before seats", () => runView()],
    ["a draft", () => assignedView()],
    ["final", () => assignedView({ run: { ...RUN_INFO, status: "Final" } })]
  ])(
    "%s: the week first, the green button last, and one line before each part between",
    async (_when, view) => {
      const element = await render({ view: view() });
      const parts = partsOf(element);
      expect(parts[0].querySelector('[data-id="week"]')).not.toBeNull();
      const last = parts[parts.length - 1];
      expect(last.querySelector('[data-id="primary"]')).not.toBeNull();
      expect(parts[parts.length - 2].className).toBe("bar-messages");
      const lines = (part) =>
        part.querySelectorAll(".scheduler-rail-line").length;
      expect([parts[0], last].map(lines)).toEqual([0, 0]);
      expect(new Set(parts.slice(1, -2).map(lines))).toEqual(new Set([1]));
      await expect(element).toBeAccessible();
    }
  );

  it("keeps the green button's widest room whatever it says, unseen and unread", async () => {
    const rooms = (element) =>
      $$(element, ".primary-room > .scheduler-steady-room").map((one) => [
        text(one),
        one.getAttribute("aria-hidden")
      ]);
    const before = rooms(await render());
    const after = rooms(await render({ view: assignedView() }));
    expect(before).toEqual([
      ["Assign Seats", "true"],
      ["Finalize", "true"],
      ["Final", "true"]
    ]);
    expect(after).toEqual(before);
  });

  it("the folded view list shows the same views, and picks one", async () => {
    const element = await render({ view: assignedView() });
    const picker = $(element, 'c-rail-picker[data-id="view-picker"]');
    // Without "By", so a phone has room for which week it is.
    expect(picker.options.map(({ label }) => `By ${label}`)).toEqual(
      $$(element, "button[data-view]").map(text)
    );
    picker.dispatchEvent(
      new CustomEvent("change", { detail: { value: "camper" } })
    );
    await flush();
    expect($(element, '[data-id="by-camper"]')).not.toBeNull();
    expect(picker.value).toBe("camper");
  });
});

describe("Assign seats", () => {
  it("works the seats out here and sends them; it then says how it went", async () => {
    const element = await render();
    assignSeats.mockResolvedValue(assignedView());
    $(element, '[data-id="primary"]').click();
    await flush();
    const sent = JSON.parse(assignSeats.mock.calls[0][0].request);
    expect(sent.runId).toBe("r1");
    expect(sent.revision).toBe(1);
    expect(sent.seats.length).toBeGreaterThan(0);
    sent.seats.forEach((s) =>
      expect(["o1", "o2", "o3"]).toContain(s.offeringId)
    );
    expect(text($(element, '[data-id="status"]'))).toBe("3 of 4 placed.");
    // Now: who has no seat, Assign Again, and Finalize.
    expect($$(element, '[data-list="not-placed"] button')).toHaveLength(1);
    expect(text($(element, '[data-id="assign-again"]'))).toBe("Assign Again");
    expect(
      $(
        element,
        'c-rail-pop[data-id="build-menu"] [data-id="assign-again"]'
      ).getAttribute("role")
    ).toBe("menuitem");
    expect(green(element)).toBe("Finalize");
    // The main button was held while saving: the cursor is back on it, not lost.
    expect(
      element.shadowRoot.activeElement === $(element, '[data-id="primary"]')
    ).toBe(true);
  });

  it("a large camp's seats are saved in the background: the main button counts up, then the board shows them (ADR 0018 choice 59)", async () => {
    const element = await render();
    jest.useFakeTimers();
    try {
      assignSeats.mockResolvedValue(
        runView({ save: { done: 0, total: 12000 } })
      );
      openRun
        .mockResolvedValueOnce(runView({ save: { done: 9000, total: 12000 } }))
        .mockResolvedValueOnce(assignedView());
      const primary = () => $(element, '[data-id="primary"]');
      primary().click();
      await flush();
      expect(text(primary())).toBe("Saving 0 of 12,000");
      expect(primary().disabled).toBe(true);
      jest.advanceTimersByTime(3000);
      await flush();
      expect(text(primary())).toBe("Saving 9,000 of 12,000");
      expect($(element, '[data-id="assign-again"]')).toBeNull();
      jest.advanceTimersByTime(3000);
      await flush();
      expect(text($(element, '[data-id="status"]'))).toBe("3 of 4 placed.");
      expect(green(element)).toBe("Finalize");
      expect(primary().disabled).toBe(false);
    } finally {
      jest.useRealTimers();
    }
  });

  it("a save in the background that stopped says how far it got and why, with Assign again", async () => {
    const element = await render();
    jest.useFakeTimers();
    try {
      assignSeats.mockResolvedValue(runView({ save: { done: 0, total: 8 } }));
      openRun.mockResolvedValueOnce(
        runView({
          save: {
            done: 6,
            total: 8,
            problem: "That was removed. Reload the page."
          }
        })
      );
      $(element, '[data-id="primary"]').click();
      await flush();
      jest.advanceTimersByTime(3000);
      await flush();
      expect(text($(element, '[data-id="error"]'))).toBe(
        "Saving stopped after 6 of 8. That was removed. Reload the page."
      );
      expect(text($(element, '[data-id="error-action"]'))).toBe("Assign Again");
    } finally {
      jest.useRealTimers();
    }
  });

  it("ELECT-5.11: a stopped save keeps saying why when the menu then can't be read again", async () => {
    const element = await render();
    jest.useFakeTimers();
    try {
      assignSeats.mockResolvedValue(runView({ save: { done: 0, total: 8 } }));
      openRun.mockResolvedValueOnce(
        runView({
          save: {
            done: 6,
            total: 8,
            problem: "That was removed. Reload the page."
          }
        })
      );
      seatsSetup.mockRejectedValue(new Error("timed out"));
      $(element, '[data-id="primary"]').click();
      await flush();
      jest.advanceTimersByTime(3000);
      await flush();
      expect(text($(element, '[data-id="error"]'))).toBe(
        "Saving stopped after 6 of 8. That was removed. Reload the page."
      );
      expect(text($(element, '[data-id="error-action"]'))).toBe("Assign Again");
    } finally {
      jest.useRealTimers();
    }
  });

  it("ELECT-5.11: an Assign left for another week says nothing there when its menu can't be read again", async () => {
    const element = await render();
    jest.useFakeTimers();
    try {
      assignSeats.mockResolvedValue(runView({ save: { done: 0, total: 8 } }));
      $(element, '[data-id="primary"]').click();
      await flush();
      seatsSetup.mockRejectedValue(new Error("timed out"));
      element.openWeek("w2", "e1");
      await flush();
      jest.advanceTimersByTime(3000);
      await flush();
      expect($(element, '[data-id="error"]')).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it("ELECT-5.11: after Assign, a menu that can't be read again is said, with a support code", async () => {
    const element = await render();
    jest.spyOn(console, "error").mockImplementation(() => {});
    assignSeats.mockResolvedValue(assignedView());
    seatsSetup.mockRejectedValue(new Error("timed out"));
    $(element, '[data-id="primary"]').click();
    await flush();
    expect(text($(element, '[data-id="status"]'))).toBe("3 of 4 placed.");
    expect(text($(element, '[data-id="error"]'))).toMatch(
      /^Done, but the screen couldn't show it yet\. Reload the page\. For support: /
    );
    console.error.mockRestore();
  });

  it("opened while a large save goes on, its buttons wait and it says how far it got", async () => {
    jest.useFakeTimers();
    try {
      const element = await render({
        view: runView({ save: { done: 4500, total: 12000 } })
      });
      const primary = $(element, '[data-id="primary"]');
      expect(text(primary)).toBe("Saving 4,500 of 12,000");
      expect(primary.disabled).toBe(true);
    } finally {
      jest.useRealTimers();
    }
  });

  it("a read that fails once while following says nothing and keeps following", async () => {
    const element = await render();
    jest.useFakeTimers();
    try {
      assignSeats.mockResolvedValue(
        runView({ save: { done: 0, total: 12000 } })
      );
      openRun
        .mockRejectedValueOnce({
          body: { message: "Disconnected or Canceled" }
        })
        .mockResolvedValueOnce(assignedView());
      $(element, '[data-id="primary"]').click();
      await flush();
      jest.advanceTimersByTime(3000);
      await flush();
      expect($(element, '[data-id="error"]')).toBeNull();
      expect(text($(element, '[data-id="primary"]'))).toBe(
        "Saving 0 of 12,000"
      );
      jest.advanceTimersByTime(3000);
      await flush();
      expect(text($(element, '[data-id="status"]'))).toBe("3 of 4 placed.");
    } finally {
      jest.useRealTimers();
    }
  });

  it("opened mid-save, a save that then stops says why", async () => {
    jest.useFakeTimers();
    try {
      const element = await render({
        view: runView({ save: { done: 4500, total: 12000 } })
      });
      openRun.mockResolvedValueOnce(
        runView({
          save: {
            done: 4500,
            total: 12000,
            problem: "Salesforce stopped it before the end."
          }
        })
      );
      jest.advanceTimersByTime(3000);
      await flush();
      expect(text($(element, '[data-id="error"]'))).toBe(
        "Saving stopped after 4,500 of 12,000. Salesforce stopped it before the end."
      );
      expect($(element, '[data-id="primary"]').disabled).toBe(false);
    } finally {
      jest.useRealTimers();
    }
  });

  it("Assign again, from the Build menu, puts the cursor back on the menu once saved", async () => {
    const element = await render({ view: assignedView() });
    assignSeats.mockResolvedValue(assignedView({ revision: 3 }));
    $(element, '[data-id="assign-again"]').click();
    await flush();
    expect(assignSeats).toHaveBeenCalled();
    expect(
      element.shadowRoot.activeElement === $(element, '[data-id="build-menu"]')
    ).toBe(true);
  });

  it("the Build menu holds Import Choices, Assign Again and Clear, opened and chosen by keys", async () => {
    const element = await render({ view: assignedView() });
    assignSeats.mockResolvedValue(assignedView({ revision: 3 }));
    const menu = $(element, 'c-rail-pop[data-id="build-menu"]');
    expect(menu.label).toBe("Build");
    const rows = $$(element, '[data-id="build-menu"] > [role="menuitem"]');
    expect(rows.map((r) => r.dataset.id)).toEqual([
      "bring-in",
      "assign-again",
      "clear-open"
    ]);
    const word = menu.shadowRoot.querySelector('[data-id="button"]');
    word.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true })
    );
    await flush();
    expect(word.getAttribute("aria-expanded")).toBe("true");
    rows[1].click();
    await flush();
    expect(assignSeats).toHaveBeenCalled();
    expect(word.getAttribute("aria-expanded")).toBe("false");
    expect(element.shadowRoot.activeElement === menu).toBe(true);
  });

  it("assigns even when an offering's seats aren't filled in", async () => {
    const view = runView();
    view.offerings = view.offerings.map((o) => ({
      ...o,
      seats: o.id === "o1" ? null : o.seats
    }));
    const element = await render({ view });
    $(element, '[data-id="primary"]').click();
    await flush();
    expect(assignSeats).toHaveBeenCalled();
    expect($(element, '[data-id="error"]')).toBeNull();
  });

  it("Why, in the Build menu, says what else needs a look", async () => {
    const element = await render({ view: assignedView() });
    expect($(element, 'c-rail-pop[data-id="build-menu"]').mark).toBe(true);
    expect(why(element).mark).toBe(true);
    expect(
      [...why(element).querySelectorAll(".scheduler-pop-head")].map(text)
    ).toEqual(["1 kept below minimum", "3 not their first choice", "Also"]);
  });

  it("Not Placed: each camper once, by name alone, opening the pop-out on them", async () => {
    const element = await render({
      view: assignedView({
        seats: assignedView().seats.filter(({ camperId }) => camperId !== "c4")
      })
    });
    const rows = $$(element, '[data-list="not-placed"] button');
    expect(rows.map((row) => [...row.children].map(text))).toEqual([
      ["Bea Stonebridge"]
    ]);
    rows[0].click();
    await flush();
    expect(text(within(element, '[data-id="heading"]')[0])).toBe(
      "Drama · Mon 12:30"
    );
    expect(within(element, '[data-group="none"] .name').map(text)).toEqual([
      "Bea Stonebridge"
    ]);
    // By its camper, not the element: a wrong one is then said, not printed whole.
    expect(popOut(element).shadowRoot.activeElement.dataset.camper).toBe("c4");
    // Closed, the cursor is on the board's cell, not on the menu's row for it.
    within(element, '[data-id="close"]')[0].click();
    await flush();
    expect(
      element.shadowRoot.activeElement ===
        $(element, 'button[data-cell="2027-07-05|b1|d1|o2"]')
    ).toBe(true);
  });

  it("Not Placed goes by name, whatever the order they came in", async () => {
    const view = assignedView({ seats: [] });
    const turned = { ...view, campers: [...view.campers].reverse() };
    const names = async (shown) => {
      const element = await render({ view: shown });
      return $$(element, '[data-list="not-placed"] button').map(text);
    };
    const one = await names(view);
    expect(one.length).toBeGreaterThan(2);
    expect(one).toEqual([...one].sort());
    expect(await names(turned)).toEqual(one);
  });

  it("Build says first how many are placed, and opens who isn't", async () => {
    const element = await render({
      view: assignedView({
        seats: assignedView().seats.filter(({ camperId }) => camperId !== "c4")
      })
    });
    const [first] = $(element, 'c-rail-pop[data-id="build-menu"]').children;
    expect(first.dataset.id).toBe("placed");
    expect(first.label).toBe("3 of 4 placed");
    expect(text(first.querySelector(".scheduler-pop-head"))).toBe("Not Placed");
  });

  it("everyone placed is said there too, with nothing to open", async () => {
    const view = assignedView();
    view.campers = view.campers.filter(({ id }) => id !== "c4");
    view.seats = view.seats.filter(({ camperId }) => camperId !== "c4");
    const element = await render({ view });
    const [first] = $(element, 'c-rail-pop[data-id="build-menu"]').children;
    expect(first.dataset.id).toBe("all-placed");
    expect(text(first)).toBe("3 of 3 placed");
    expect($(element, '[data-id="placed"]')).toBeNull();
  });

  it("nobody left out and nothing to look at: Build has no mark", async () => {
    const element = await render();
    expect($(element, '[data-id="all-placed"]')).toBeNull();
    expect($(element, 'c-rail-pop[data-id="build-menu"]').mark).toBe(false);
    expect($(element, '[data-id="placed"]')).toBeNull();
  });
});

// ELECT-2.10
it("Why says how many campers' choices couldn't be read, and leads to the first of them", async () => {
  const view = assignedView();
  view.campers = view.campers.map((c) => {
    return c.id === "c3" ? { ...c, choices: '{"n":"Archery"}' } : c;
  });
  const element = await render({ view });
  expect(why(element).mark).toBe(true);
  const row = why(element).querySelector('[data-key="x|unreadable"]');
  expect(text(row)).toContain("Choices couldn't be read");
  expect(text(row)).toContain("1");
  row.click();
  await flush();
  expect(
    $(element, 'button[data-view="camper"]').getAttribute("aria-pressed")
  ).toBe("true");
  expect(
    element.shadowRoot.activeElement === $(element, '[data-camper-row="c3"]')
  ).toBe(true);
});

describe("Finalize, Final, and a new version", () => {
  it("finalizes; the run then reads Final with when and by whom, and Download is in its menu", async () => {
    const element = await render({ view: assignedView() });
    finalizeRun.mockResolvedValue(
      assignedView({
        revision: 3,
        run: {
          ...RUN_INFO,
          status: "Final",
          finalizedAt: "2027-10-14T15:00:00.000Z",
          finalizedBy: "Greg Feitel"
        }
      })
    );
    await finalize(element);
    expect(finalizeRun).toHaveBeenCalledWith({ runId: "r1", revision: 2 });
    expect(green(element)).toBe("Final");
    expect($(element, 'c-rail-pop[data-id="primary"]').alternativeText).toBe(
      "Chugim · Week 1: Final · Oct 14 · Greg"
    );
    expect($(element, '[data-id="finalize"]')).toBeNull();
    expect($(element, '[data-id="download"]')).not.toBeNull();
    expect($(element, '[data-id="assign-again"]')).toBeNull();
    expect($(element, '[data-id="bring-in"]')).toBeNull();
    // The green button was held while saving: the cursor is back on it, not lost.
    expect(
      element.shadowRoot.activeElement === $(element, '[data-id="primary"]')
    ).toBe(true);
    // A final run's campers can be read, not changed.
    await openCell(element);
    expect(within(element, '[data-id="lock"]')).toEqual([]);
    expect(within(element, '[draggable="true"]')).toEqual([]);
    within(element, '[data-id="name"]')[0].click();
    await flush();
    expect(within(element, "c-asked-for")[0].canMove).toBe(false);
  });

  // WEEK-6.7: Finalize keeps the week as a version; the page tells the screens that list them.
  it("WEEK-6.7: a Finalize tells the page its week's versions changed", async () => {
    const element = await render({ view: assignedView() });
    const heard = [];
    element.addEventListener("scheduleschanged", (e) => heard.push(e.detail));
    finalizeRun.mockResolvedValue(
      assignedView({ revision: 3, run: { ...RUN_INFO, status: "Final" } })
    );
    await finalize(element);
    expect(heard).toEqual([{ weekId: "w1", programId: "p1", season: false }]);
  });

  it("a refused Finalize says why, with Assign again in place", async () => {
    const element = await render({
      view: assignedView({ scheduleChanged: true })
    });
    // What changed is the menu's first line, and in its name.
    const menu = $(element, 'c-rail-pop[data-id="primary"]');
    expect(menu.mark).toBe(true);
    expect(menu.alternativeText).toBe(
      "Finalize, Chugim · Week 1: Draft · Changed since, Schedule changed since seats were assigned"
    );
    expect(text($(element, '[data-id="state-note"]'))).toBe(
      "Schedule changed since seats were assigned"
    );
    finalizeRun.mockRejectedValue({
      body: { message: "Schedule changed. Assign Again first." }
    });
    await finalize(element);
    expect(text($(element, '[data-id="error"]'))).toBe(
      "Not finalized. Schedule changed. Assign Again first."
    );
    expect(text($(element, '[data-id="error-action"]'))).toBe("Assign Again");
    // Refused: the cursor is back on Finalize.
    expect(
      element.shadowRoot.activeElement === $(element, '[data-id="primary"]')
    ).toBe(true);
    assignSeats.mockResolvedValue(assignedView({ revision: 3 }));
    $(element, '[data-id="error-action"]').click();
    await flush();
    expect(assignSeats).toHaveBeenCalled();
    // The button went with the message: the cursor is on the main button, not lost.
    expect($(element, '[data-id="error-action"]')).toBeNull();
    expect(
      element.shadowRoot.activeElement === $(element, '[data-id="primary"]')
    ).toBe(true);
  });

  it("final seats whose schedule changed read Changed since, and offer Change seats (Greg's picks, 2026-11-12)", async () => {
    const final = assignedView({
      scheduleChanged: true,
      run: {
        ...RUN_INFO,
        status: "Final",
        finalizedAt: "2027-10-14T15:00:00.000Z",
        finalizedBy: "Greg Feitel"
      }
    });
    const element = await render({
      situation: { runs: [final.run] },
      view: final
    });
    const state = $(element, 'c-rail-pop[data-id="primary"]');
    expect([state.label, state.mark]).toEqual(["Final", true]);
    expect(text(state.querySelector('[data-id="state-note"]'))).toBe(
      "Schedule changed since it was finalized"
    );
    expect(state.alternativeText).toBe(
      "Final, Chugim · Week 1: Changed since, Schedule changed since it was finalized"
    );
    expect(text(state.querySelector('[data-id="new-version"]'))).toBe(
      "Change Seats"
    );
    const copy = runView({
      run: { ...RUN_INFO, id: "r2", newVersionOf: "r1" },
      revision: 1
    });
    startNewVersion.mockResolvedValue(copy);
    seatsSetup.mockResolvedValue({ runs: [final.run, copy.run] });
    state.dispatchEvent(
      new CustomEvent("select", { detail: { value: "new" } })
    );
    await flush();
    expect(startNewVersion).toHaveBeenCalledWith({ runId: "r1" });
    expect(text($(element, '[data-id="status"]'))).toBe(
      "A new draft of these seats, with the choices, locks and moves made by hand."
    );
    expect(green(element)).toBe("Assign Seats");
    // The green button was held while saving: the cursor is back on it.
    expect(
      element.shadowRoot.activeElement === $(element, '[data-id="primary"]')
    ).toBe(true);
  });

  it("ELECT-5.11: says when the run's menu couldn't be read again after a save, with a support code", async () => {
    const final = assignedView({
      run: { ...RUN_INFO, status: "Final", finalizedBy: "Greg Feitel" }
    });
    const element = await render({
      situation: { runs: [final.run] },
      view: final
    });
    jest.spyOn(console, "error").mockImplementation(() => {});
    startNewVersion.mockResolvedValue(
      runView({
        run: { ...RUN_INFO, id: "r2", newVersionOf: "r1" },
        revision: 1
      })
    );
    seatsSetup.mockRejectedValue(new Error("timed out"));
    $(element, 'c-rail-pop[data-id="primary"]').dispatchEvent(
      new CustomEvent("select", { detail: { value: "new" } })
    );
    await flush();
    expect(startNewVersion).toHaveBeenCalled();
    expect(text($(element, '[data-id="error"]'))).toMatch(
      /^Done, but the screen couldn't show it yet\. Reload the page\. For support: [A-Z0-9]{3}-[A-Z0-9]{3}\.$/
    );
    console.error.mockRestore();
  });
});

// A camper's long name ran out of its cell into the next, and offerings' names went one word a
// line, in the grid's narrow time column (UI pass, 2026-11-10, seen in Chrome at 1440).
// Architecture review 2026-11-30 (#3): with no answer, or a background save the screen lost
// track of, these said "not done" while the save may have gone through (or was still going).
describe("CORE-6.25: a save with no answer says it can't tell whether it was done", () => {
  const cantTell = (whether) =>
    new RegExp(
      `^Shoresh can't tell whether ${whether}\\. Reload the page to see whether it went through before trying again\\. For support: [A-Z0-9]{3}-[A-Z0-9]{3}\\.$`
    );
  const ASSIGN = cantTell("Assign seats for Chugim · Week 1 was done");
  const dropped = { body: { message: "Disconnected or Canceled" } };
  beforeEach(() => jest.spyOn(console, "error").mockImplementation(() => {}));
  afterEach(() => console.error.mockRestore());

  it("Assign seats sent with no answer", async () => {
    const element = await render();
    assignSeats.mockRejectedValue(dropped);
    $(element, '[data-id="primary"]').click();
    await flush();
    expect(text($(element, '[data-id="error"]'))).toMatch(ASSIGN);
  });

  it("a large Assign going on in the background, then five reads in a row fail", async () => {
    jest.useFakeTimers();
    try {
      const element = await render();
      assignSeats.mockResolvedValue(
        assignedView({ save: { done: 0, total: 8 } })
      );
      openRun.mockRejectedValue(dropped);
      $(element, '[data-id="primary"]').click();
      await flush();
      await fiveFailedReads();
      const said = text($(element, '[data-id="error"]'));
      expect(said).toMatch(ASSIGN);
      expect(said).not.toMatch(/weren't assigned/);
    } finally {
      jest.useRealTimers();
    }
  });

  it("Finalize and a seat changed by hand, sent with no answer", async () => {
    const element = await render({ view: assignedView() });
    finalizeRun.mockRejectedValue(dropped);
    await finalize(element);
    expect(text($(element, '[data-id="error"]'))).toMatch(
      cantTell("Chugim · Week 1 was finalized")
    );
    expect($(element, '[data-id="error-action"]')).toBeNull();
    $(element, '[data-id="error-close"]').click();
    await openCell(element);
    changeSeat.mockRejectedValue(dropped);
    lockOf(element, "c2").click();
    await flush();
    expect(text(within(element, '[data-id="error"]')[0])).toMatch(
      cantTell("the change to Chugim · Week 1 was saved")
    );
  });
});

describe("c-elective-seats: the names' column", () => {
  it("is wide enough for a name, and a long one breaks inside it", () => {
    const css = require("fs").readFileSync(
      require("path").join(__dirname, "../electiveSeats.css"),
      "utf8"
    );
    expect(css).toMatch(
      /\.corner,\s*\.offer-head,\s*\.camper-head\s*{\s*width: max\(var\(--scheduler-head-w\), min\(12rem, 30%\)\);/
    );
    expect(css).toMatch(
      /\.offer-head,\s*\.camper-row th\s*{[^}]*overflow-wrap: anywhere;/
    );
    // The board's rows are as tall as what they hold (Greg, 2026-12-25).
    expect(css).toMatch(/\.offer-table td\s*{[^}]*height: 1px;/);
  });
});

describe("ELECT-5.12: a save's answer stays with the week it was made on", () => {
  /** An answer held back until the test gives it. */
  function heldAnswer(mock) {
    let give;
    mock.mockReturnValue(
      new Promise((resolve) => {
        give = resolve;
      })
    );
    return (view) => give(view);
  }
  /** What is on screen: Week 2 with no seats of its own shows nothing of Week 1's run. */
  function shown(element) {
    return {
      week: $(element, 'c-rail-picker[data-id="week"]').value,
      why: !!why(element),
      seatCells: $$(element, "button[data-cell]").length,
      status: text($(element, '[data-id="status"]')) || ""
    };
  }
  const WEEK_TWO_ONLY = {
    week: "w2",
    why: false,
    seatCells: 0,
    status: ""
  };

  it("ELECT-5.12: an Assign answered after Roots opened another week leaves that week's screen alone", async () => {
    const element = await render();
    const answer = heldAnswer(assignSeats);
    $(element, '[data-id="primary"]').click();
    await flush();
    element.openWeek("w2", "e1");
    await flush();
    answer(assignedView());
    await flush();
    expect(shown(element)).toEqual(WEEK_TWO_ONLY);
  });

  it("ELECT-5.12: a Finalize answered after Roots opened another week can't put Week 1's seats under Week 2", async () => {
    const element = await render({ view: assignedView() });
    const answer = heldAnswer(finalizeRun);
    await finalize(element);
    element.openWeek("w2", "e1");
    await flush();
    answer(
      assignedView({ revision: 3, run: { ...RUN_INFO, status: "Final" } })
    );
    await flush();
    expect(shown(element)).toEqual(WEEK_TWO_ONLY);
  });

  it("ELECT-5.12: a seat changed by hand, answered after Roots opened another week, leaves that week's screen alone", async () => {
    const element = await render({ view: assignedView() });
    await openCell(element);
    const answer = heldAnswer(changeSeat);
    lockOf(element, "c1").click();
    await flush();
    element.openWeek("w2", "e1");
    await flush();
    answer(assignedView({ revision: 3 }));
    await flush();
    expect(shown(element)).toEqual(WEEK_TWO_ONLY);
  });

  it("ELECT-5.12: Start a new version answered after Roots opened another week stays on that week", async () => {
    const final = assignedView({ run: { ...RUN_INFO, status: "Final" } });
    const element = await render({
      situation: { runs: [final.run] },
      view: final
    });
    const answer = heldAnswer(startNewVersion);
    $(element, 'c-rail-pop[data-id="primary"]').dispatchEvent(
      new CustomEvent("select", { detail: { value: "new" } })
    );
    await flush();
    element.openWeek("w2", "e1");
    await flush();
    answer(
      runView({
        run: { ...RUN_INFO, id: "r2", newVersionOf: "r1" },
        revision: 1
      })
    );
    await flush();
    expect(shown(element)).toEqual(WEEK_TWO_ONLY);
  });

  /** Camp Willow Bend with Week 2 seats of its own: Chugim on Week 2's schedule, run r2. */
  const WEEK_TWO_RUN = {
    ...RUN_INFO,
    id: "r2",
    name: "Chugim · Week 2",
    weekId: "w2",
    scheduleId: "s2"
  };
  const SETUP_TWO_WEEKS = {
    ...SETUP,
    schedules: [
      ...SETUP.schedules,
      {
        Id: "s2",
        Program__c: "p1",
        Week__c: "w2",
        Status__c: "Draft",
        Origin__c: "Manual"
      }
    ]
  };
  /** Both weeks' runs; Week 2's read as weekTwo. */
  async function renderTwoWeeks(
    weekOne,
    weekTwo = runView({ run: WEEK_TWO_RUN })
  ) {
    const element = await render({
      setup: SETUP_TWO_WEEKS,
      situation: { runs: [weekOne.run, WEEK_TWO_RUN] },
      view: weekOne,
      opening: { weekId: "w1", setId: "e1" }
    });
    expect($(element, 'c-rail-picker[data-id="week"]').value).toBe("w1");
    openRun.mockImplementation(({ runId }) =>
      Promise.resolve(runId === "r2" ? weekTwo : weekOne)
    );
    return element;
  }

  it("ELECT-4.13: whom Assign moved is Week 1's alone, and there again on coming back to it", async () => {
    const weekOne = assignedView({ closedOfferingIds: ["o1"] });
    weekOne.times = weekOne.times.map((time) => ({
      ...time,
      offeringIds: ["o2", "o3"]
    }));
    const weekTwo = assignedView({ run: WEEK_TWO_RUN });
    const element = await renderTwoWeeks(weekOne, weekTwo);
    let after;
    assignSeats.mockImplementation(({ request }) => {
      const seats = JSON.parse(request).seats.map((one, n) => ({
        ...one,
        id: `n${n}`,
        locked: false
      }));
      after = { ...weekOne, revision: 3, seats };
      return Promise.resolve(after);
    });
    const moved = () =>
      $$(element, '[data-list="moved"] button').map((row) => text(row));
    $(element, 'c-rail-pop[data-id="build-menu"]').dispatchEvent(
      new CustomEvent("select", { detail: { value: "assign-again" } })
    );
    await flush();
    await flush();
    const were = ["Ari Brookfield", "Eli Marblecrest", "Maya Fernwood"];
    expect(moved()).toEqual(were);
    openRun.mockImplementation(({ runId }) =>
      Promise.resolve(runId === "r2" ? weekTwo : after)
    );
    element.openWeek("w2", "e1");
    await flush();
    expect($(element, 'c-rail-picker[data-id="week"]').value).toBe("w2");
    expect(moved()).toEqual([]);
    element.openWeek("w1", "e1");
    await flush();
    expect(moved()).toEqual(were);
  });

  it("ELECT-5.12: Week 1's refused Finalize, answered on Week 2, offers no Assign again there and names its seats", async () => {
    const element = await render({ view: assignedView() });
    let refuse;
    finalizeRun.mockReturnValue(
      new Promise((resolve, reject) => {
        refuse = reject;
      })
    );
    await finalize(element);
    element.openWeek("w2", "e1");
    await flush();
    refuse({ body: { message: "Schedule changed. Assign Again first." } });
    await flush();
    expect($(element, '[data-id="error-action"]')).toBeNull();
    expect(text($(element, '[data-id="error"]'))).toBe(
      "Chugim · Week 1: Not finalized. Schedule changed. Assign Again first."
    );
    expect(assignSeats).not.toHaveBeenCalled();
  });

  it("ELECT-5.12: Week 1's failed Assign, answered on Week 2, never replaces what Week 2 already says", async () => {
    const element = await renderTwoWeeks(runView());
    let refuse;
    assignSeats.mockReturnValue(
      new Promise((resolve, reject) => {
        refuse = reject;
      })
    );
    $(element, '[data-id="primary"]').click();
    await flush();
    jest.spyOn(console, "error").mockImplementation(() => {});
    openRun.mockImplementation(() =>
      Promise.reject({ body: { message: "That was removed." } })
    );
    element.openWeek("w2", "e1");
    await flush();
    const weekTwoSays = text($(element, '[data-id="error"]'));
    expect(weekTwoSays).toMatch(/^Couldn't open these elective seats\./);
    refuse({ body: { message: "Salesforce is busy." } });
    await flush();
    expect(text($(element, '[data-id="error"]'))).toBe(weekTwoSays);
    expect($(element, '[data-id="error-action"]')).toBeNull();
    console.error.mockRestore();
  });

  it("ELECT-5.12: Week 1's failed Assign, answered on Week 2 with nothing said there, is said naming Week 1's seats", async () => {
    const element = await render();
    let refuse;
    assignSeats.mockReturnValue(
      new Promise((resolve, reject) => {
        refuse = reject;
      })
    );
    $(element, '[data-id="primary"]').click();
    await flush();
    element.openWeek("w2", "e1");
    await flush();
    refuse({ body: { message: "Salesforce is busy." } });
    await flush();
    expect(text($(element, '[data-id="error"]'))).toMatch(
      /^Chugim · Week 1: Seats weren't assigned\. Salesforce is busy\./
    );
  });

  it("ELECT-5.12, WEEK-6.7: Week 1's Finalize, done after Roots opened Week 2, still tells the page Week 1's versions changed and reads the run menu again", async () => {
    const element = await render({ view: assignedView() });
    const heard = [];
    element.addEventListener("scheduleschanged", (e) => heard.push(e.detail));
    const answer = heldAnswer(finalizeRun);
    await finalize(element);
    element.openWeek("w2", "e1");
    await flush();
    seatsSetup.mockClear();
    answer(
      assignedView({ revision: 3, run: { ...RUN_INFO, status: "Final" } })
    );
    await flush();
    expect(heard).toEqual([{ weekId: "w1", programId: "p1", season: false }]);
    expect(seatsSetup).toHaveBeenCalledWith({ seasonId: "se1" });
    expect(shown(element)).toEqual(WEEK_TWO_ONLY);
  });

  it("ELECT-5.12: an answer for Week 1 after Roots opened Week 2 moves no cursor there", async () => {
    const element = await renderTwoWeeks(assignedView());
    const answer = heldAnswer(finalizeRun);
    await finalize(element);
    element.openWeek("w2", "e1");
    await flush();
    // Which control has the cursor, by its name on the page.
    const focused = () => {
      const now = element.shadowRoot.activeElement;
      return now ? now.dataset.id || now.tagName : null;
    };
    const before = focused();
    answer(
      assignedView({ revision: 3, run: { ...RUN_INFO, status: "Final" } })
    );
    await flush();
    expect(focused()).toBe(before);
    expect(green(element)).toBe("Assign Seats");
  });

  it("ELECT-5.12: an Assign answered once Week 1 is back on screen (Week 1, 2, then 1) is shown", async () => {
    const element = await render();
    const answer = heldAnswer(assignSeats);
    $(element, '[data-id="primary"]').click();
    await flush();
    element.openWeek("w2", "e1");
    await flush();
    element.openWeek("w1", "e1");
    await flush();
    answer(assignedView());
    await flush();
    expect(text($(element, '[data-id="status"]'))).toBe("3 of 4 placed.");
    expect(why(element)).not.toBeNull();
  });

  it("ELECT-5.8, ELECT-5.12: Week 2's save in the background, opened while Week 1's Assign was out, is followed once that is answered", async () => {
    jest.useFakeTimers();
    try {
      const element = await renderTwoWeeks(
        runView(),
        runView({ run: WEEK_TWO_RUN, save: { done: 2, total: 8 } })
      );
      const answer = heldAnswer(assignSeats);
      $(element, '[data-id="primary"]').click();
      await flush();
      element.openWeek("w2", "e1");
      await flush();
      answer(assignedView());
      await flush();
      const primary = $(element, '[data-id="primary"]');
      expect(text(primary)).toBe("Saving 2 of 8");
      expect(primary.disabled).toBe(true);
    } finally {
      jest.useRealTimers();
    }
  });

  it("ELECT-5.12: a message put away on Week 2 takes its Assign again with it, so Week 1's later failure offers none", async () => {
    const element = await renderTwoWeeks(
      runView(),
      runView({
        run: WEEK_TWO_RUN,
        save: {
          done: 6,
          total: 8,
          problem: "That was removed. Reload the page."
        }
      })
    );
    let refuse;
    assignSeats.mockReturnValue(
      new Promise((resolve, reject) => {
        refuse = reject;
      })
    );
    $(element, '[data-id="primary"]').click();
    await flush();
    element.openWeek("w2", "e1");
    await flush();
    expect(text($(element, '[data-id="error-action"]'))).toBe("Assign Again");
    $(element, '[data-id="error-close"]').click();
    await flush();
    refuse({ body: { message: "Salesforce is busy." } });
    await flush();
    expect(text($(element, '[data-id="error"]'))).toMatch(
      /^Chugim · Week 1: Seats weren't assigned\./
    );
    expect($(element, '[data-id="error-action"]')).toBeNull();
  });

  it("ELECT-5.9, ELECT-5.12: a large Finalize still saving when answered on Week 2 tells Versions nothing until it is done, and once Week 1 shows it done, does", async () => {
    jest.useFakeTimers();
    try {
      const final = { ...RUN_INFO, status: "Final" };
      const element = await renderTwoWeeks(assignedView());
      const heard = [];
      element.addEventListener("scheduleschanged", (e) => heard.push(e.detail));
      const answer = heldAnswer(finalizeRun);
      await finalize(element);
      element.openWeek("w2", "e1");
      await flush();
      answer(
        assignedView({ revision: 3, run: final, save: { done: 0, total: 8 } })
      );
      await flush();
      expect(heard).toEqual([]);
      openRun.mockImplementation(({ runId }) =>
        Promise.resolve(
          runId === "r2"
            ? runView({ run: WEEK_TWO_RUN })
            : assignedView({
                revision: 3,
                run: final,
                save: { done: 4, total: 8 }
              })
        )
      );
      element.openWeek("w1", "e1");
      await flush();
      expect(heard).toEqual([]);
      openRun.mockImplementation(() =>
        Promise.resolve(assignedView({ revision: 4, run: final }))
      );
      jest.advanceTimersByTime(3000);
      await flush();
      expect(heard).toEqual([{ weekId: "w1", programId: "p1", season: false }]);
    } finally {
      jest.useRealTimers();
    }
  });

  it("ELECT-5.12: Week 1's own read, sent before the Assign's answer and arriving after it (Week 1, 2, then 1), doesn't put the older seats back", async () => {
    const element = await render();
    const answer = heldAnswer(assignSeats);
    $(element, '[data-id="primary"]').click();
    await flush();
    element.openWeek("w2", "e1");
    await flush();
    const read = heldAnswer(openRun);
    element.openWeek("w1", "e1");
    await flush();
    answer(assignedView());
    await flush();
    read(runView());
    await flush();
    expect(text($(element, '[data-id="status"]'))).toBe("3 of 4 placed.");
    expect(why(element)).not.toBeNull();
  });

  it("ELECT-5.11, ELECT-5.12: Week 2's save in the background, followed once Week 1's Assign is answered, says when it can't be read", async () => {
    jest.useFakeTimers();
    jest.spyOn(console, "error").mockImplementation(() => {});
    try {
      const element = await renderTwoWeeks(
        runView(),
        runView({ run: WEEK_TWO_RUN, save: { done: 2, total: 8 } })
      );
      const answer = heldAnswer(assignSeats);
      $(element, '[data-id="primary"]').click();
      await flush();
      element.openWeek("w2", "e1");
      await flush();
      openRun.mockImplementation(() =>
        Promise.reject({ body: { message: "Disconnected or Canceled" } })
      );
      answer(assignedView());
      await flush();
      // Five reads in a row fail (FAILED_READS), three seconds apart.
      jest.advanceTimersByTime(3000);
      await flush();
      jest.advanceTimersByTime(3000);
      await flush();
      jest.advanceTimersByTime(3000);
      await flush();
      jest.advanceTimersByTime(3000);
      await flush();
      jest.advanceTimersByTime(3000);
      await flush();
      expect(text($(element, '[data-id="error"]'))).toMatch(
        /^Couldn't open these elective seats\./
      );
    } finally {
      console.error.mockRestore();
      jest.useRealTimers();
    }
  });
});

describe("Moved: whom Assign moved because their elective closed (ELECT-4.13)", () => {
  // Archery closes: Maya and Ari are in it on Monday, Maya and Eli on Tuesday.
  const closed = (more = {}) => {
    const view = assignedView({ closedOfferingIds: ["o1"], ...more });
    view.times = view.times.map((time) => ({
      ...time,
      offeringIds: ["o2", "o3"]
    }));
    return view;
  };
  /** The same without Bea, who has no seat on Tuesday. */
  const withoutBea = () => {
    const { campers, seats } = assignedView();
    return closed({
      campers: campers.filter(({ id }) => id !== "c4"),
      seats: seats.filter(({ camperId }) => camperId !== "c4")
    });
  };
  const rowsOf = (element, list) =>
    $$(element, `[data-id="placed"] [data-list="${list}"] button`);
  const pressAssign = async (element) => {
    $(element, 'c-rail-pop[data-id="build-menu"]').dispatchEvent(
      new CustomEvent("select", { detail: { value: "assign-again" } })
    );
    await flush();
    await flush();
  };
  /** Assign, answered as the server does: the seats sent are the seats there are, less one camper's. */
  async function assignAgain(element, view, without = null) {
    assignSeats.mockImplementation(({ request }) => {
      const seats = JSON.parse(request)
        .seats.filter(({ camperId }) => camperId !== without)
        .map((one, n) => ({ ...one, id: `n${n}`, locked: false }));
      return Promise.resolve({ ...view, revision: view.revision + 1, seats });
    });
    await pressAssign(element);
  }

  it("each once, by name alone, opening where they are now; until the next Assign", async () => {
    const view = closed();
    const element = await render({ view });
    expect(rowsOf(element, "moved")).toHaveLength(0);
    await assignAgain(element, view);
    const rows = rowsOf(element, "moved");
    expect(rows.map((row) => [...row.children].map(text))).toEqual([
      ["Ari Brookfield"],
      ["Eli Marblecrest"],
      ["Maya Fernwood"]
    ]);
    rows[2].click();
    await flush();
    const on = popOut(element).shadowRoot.activeElement;
    expect(on.dataset.camper).toBe("c1");
    expect(on.closest("[data-group]").dataset.group).toBe("here");
    within(element, '[data-id="close"]')[0].click();
    await flush();
    expect(rowsOf(element, "moved")).toHaveLength(3);
    // Nobody is in anything closed any more, so the next Assign moves nobody for that.
    await assignAgain(element, { ...view, revision: 3 });
    expect(rowsOf(element, "moved")).toHaveLength(0);
  });

  it("seated nowhere, a camper is Not Placed and not Moved; the row's dot is for them", async () => {
    const view = withoutBea();
    const element = await render({ view });
    await assignAgain(element, view, "c2");
    expect(rowsOf(element, "not-placed").map(text)).toEqual(["Ari Brookfield"]);
    expect(rowsOf(element, "moved").map(text)).toEqual([
      "Eli Marblecrest",
      "Maya Fernwood"
    ]);
    expect($(element, '[data-id="placed"]').mark).toBe(true);
  });

  it("everyone placed and some moved: the row opens to them, with no dot", async () => {
    const view = withoutBea();
    const element = await render({ view });
    await assignAgain(element, view);
    const row = $(element, '[data-id="placed"]');
    expect([row.label, row.mark]).toEqual(["3 of 3 placed", false]);
    expect(rowsOf(element, "moved")).toHaveLength(3);
    expect(rowsOf(element, "not-placed")).toHaveLength(0);
  });

  it("nothing closed: nobody was moved", async () => {
    const view = assignedView();
    const element = await render({ view });
    await assignAgain(element, view);
    expect(rowsOf(element, "not-placed")).toHaveLength(1);
    expect(rowsOf(element, "moved")).toHaveLength(0);
  });

  it("an Assign refused moved nobody", async () => {
    const element = await render({ view: closed() });
    assignSeats.mockRejectedValue({ body: { message: "No." } });
    await pressAssign(element);
    expect($(element, '[data-id="error"]')).not.toBeNull();
    expect(rowsOf(element, "moved")).toHaveLength(0);
  });
});
