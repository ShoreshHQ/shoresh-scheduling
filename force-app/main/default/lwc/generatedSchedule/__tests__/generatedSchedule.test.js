import { createElement } from "lwc";
import GeneratedSchedule from "c/generatedSchedule";
import { DONE_UNSHOWN } from "c/errors";
import {
  placedText,
  whyWords,
  expectCleanGrid,
  find,
  findAll,
  whyLines,
  editorRoot,
  whyButton,
  openVersions
} from "test-support/week-editor";
import getInputs from "@salesforce/apex/GeneratedScheduleController.getInputs";
import saveWeekOnServer from "@salesforce/apex/GeneratedScheduleController.saveWeek";
import readAccepted from "@salesforce/apex/WeekAccepts.accepted";
import keepAccepted from "@salesforce/apex/WeekAccepts.accept";
import getSetupChanges from "@salesforce/apex/SetupMatchController.getSetupChanges";
import { buildTerms } from "c/terms";
import { nsRecord } from "test-support/namespace";
import { MODE, generateWeek } from "c/engine";
import { buildForAgent, loadWeek } from "c/generatedWeek";
import { menuForAgent } from "../buildMenu";
import { NAMESPACE_PREFIX } from "c/schema";
import {
  BIG,
  FLAGPOLE,
  PROGRAM,
  SCHEDULE,
  SMALL,
  WEEK,
  WEEK_2,
  camp,
  keeping
} from "./data/camp";
import { passesOn, savesTold } from "test-support/saves-told";
import { flush, until } from "test-support/flush";

const SETUP = nsRecord({
  season: { Id: "a0Z000000000001AAA", Name: "Summer 2026" },
  weeks: [
    { Id: WEEK, Name: "Week 1" },
    { Id: WEEK_2, Name: "Week 2" }
  ],
  // Everything building needs (desktop readiness.js), so Generate is offered.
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
const LABELS = [
  { term: "Group", singular: "Bunk", plural: "Bunks", isCustom: true }
];
const terms = buildTerms(LABELS);

const CONFLICT_SENTENCE =
  "Someone else changed this schedule since you opened it. Open it again to see their changes.";

const q = (element, selector) => find(element, selector);
/** What the quiet line leaves out of: which week, that it is kept, and that why it was built so is not. */
const leftUnsaid = (element) => {
  const said = q(element, '[data-id="notice"]').textContent;
  return ["Week 1", "was saved", "without the reasons", "built"].filter(
    (fact) => !said.includes(fact)
  );
};

/** The screen's element with focus (slotted into the editor, it is still the screen's own). */
const focused = (element) => element.shadowRoot.activeElement;

/** Until the screen has stopped building (the build runs in pieces, between timers). */
const settle = (element) => until(() => !q(element, '[data-id="busy"]'));

function savedAnswer(n = 1) {
  return {
    conflict: false,
    scheduleId: SCHEDULE,
    revision: `2026-06-29:${n}|2026-06-30:${n}`,
    versionId: null
  };
}

async function render(inputs = camp(SMALL), setup = SETUP) {
  getInputs.mockResolvedValue(inputs);
  const element = createElement("c-generated-schedule", {
    is: GeneratedSchedule
  });
  element.terms = terms;
  element.setup = setup;
  document.body.appendChild(element);
  await flush();
  return element;
}

/** What the engine builds from this camp, as the screen asks it. */
async function built(inputs, extra) {
  const loaded = await loadWeek(PROGRAM, WEEK);
  getInputs.mockResolvedValue(inputs);
  return generateWeek({ ...loaded.input, terms, ...extra });
}

const qa = (element, selector) => findAll(element, selector);
const action = (element, name) => q(element, `[data-id="build-${name}"]`);
const grid = (element) => q(element, '[data-id="edit-grid"]');
const cells = (element) => [
  ...grid(element).shadowRoot.querySelectorAll("[data-cell]")
];
const checks = (element) => q(element, "c-week-checks");
const buildMenu = (element) => q(element, '[data-id="build-menu"]');
const optionOf = (row) => row.dataset.id.slice("build-Option:".length);
/** The options in the Build menu: each one's number, and the one checked. */
const optionValues = (element) =>
  qa(element, '[data-id^="build-Option:"]').map(optionOf);
const optionShown = (element) => {
  const row = qa(element, '[data-id^="build-Option:"]').find(
    (r) => r.getAttribute("aria-checked") === "true"
  );
  return row ? optionOf(row) : null;
};
const chooseOption = (element, value) =>
  q(element, `[data-id="build-Option:${value}"]`).click();
/** The counter's dropdown, opened: its rows (c-week-checks). */
async function openCounter(element) {
  const word = whyButton(element);
  if (word.getAttribute("aria-expanded") !== "true") {
    buildMenu(element).shadowRoot.querySelector('[data-id="button"]').click();
    await flush();
    word.click();
    await flush();
  }
}
const sent = (call = 0) => saveWeekOnServer.mock.calls[call][0].request;

async function generate(element) {
  saveWeekOnServer.mockImplementationOnce(keeping(savedAnswer()));
  q(element, '[data-id="generate"]').click();
  await settle(element);
}

describe("c-generated-schedule", () => {
  afterEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
    jest.resetAllMocks();
  });

  // Greg 2026-12-25: Roots is in the side menu.
  it("has no way back to Roots on its bar", async () => {
    const element = await render();
    expect(q(element, "c-roots-back")).toBeNull();
  });

  it("offers Generate a schedule for a week not generated yet, and nothing else", async () => {
    const element = await render();
    expect(getInputs).toHaveBeenCalledWith({
      programId: PROGRAM,
      weekId: WEEK
    });
    expect(q(element, '[data-id="start"]').textContent).toContain(
      "Let Shoresh Propose One"
    );
    expect(q(element, '[data-id="generate"]').textContent.trim()).toBe(
      "Generate a Schedule"
    );
    expect(action(element, "Rebuild")).toBeNull();
    expect(grid(element)).toBeNull();
    expect(saveWeekOnServer).not.toHaveBeenCalled();
    await expect(element).toBeAccessible();
  });

  it("building waits for the basics: the desktop's sentence, its links and Set up …, no Generate", async () => {
    const element = await render(camp(SMALL), { ...SETUP, activities: [] });
    const box = q(element, '[data-id="still-needed-box"]');
    expect(box.querySelector('[data-id="still-needed"]').textContent).toBe(
      "One thing still needed before you can build the schedule: Activities."
    );
    expect(q(element, '[data-id="generate"]')).toBeNull();
    const setUp = q(element, '[data-id="set-up-first"]');
    expect(setUp.label).toMatch(/^Set up activities$/i);
    const navigate = jest.fn();
    element.addEventListener("navigate", navigate);
    setUp.click();
    box.querySelector("a").click();
    expect(navigate.mock.calls.map((c) => c[0].detail.screen)).toEqual([
      "activities",
      "activities"
    ]);
  });

  it("a week already generated opens even with basics missing since", async () => {
    const element = await render(camp({ ...SMALL, scheduleId: SCHEDULE }), {
      ...SETUP,
      activities: []
    });
    expect(q(element, '[data-id="still-needed-box"]')).toBeNull();
    expect(grid(element)).not.toBeNull();
  });

  it("lists a blank week's fixed activities that couldn't be placed", async () => {
    const element = await render(
      camp({
        ...SMALL,
        // Two bunks can share a name: both are listed.
        notPlaced: ["Rest · Bunk 1 · Monday", "Rest · Bunk 1 · Monday"]
      })
    );
    const lines = q(element, '[data-id="not-placed"]').querySelectorAll("li");
    expect([...lines].map((li) => li.textContent)).toEqual([
      "Rest · Bunk 1 · Monday",
      "Rest · Bunk 1 · Monday"
    ]);
  });

  it("names what a special day it shows had no room for", async () => {
    const line = "Sack race · Bunk 1 · Tuesday · Relays";
    const loaded = camp({ ...SMALL });
    loaded.specials = { days: [], notPlaced: [line] };
    const element = await render(loaded);
    const lines = q(element, '[data-id="not-placed"]').querySelectorAll("li");
    expect([...lines].map((li) => li.textContent)).toEqual([line]);
  });

  describe("the same layout as Manual Build", () => {
    const slotOf = (element, selector) => q(element, selector).assignedSlot;

    it("the week picker sits in the editor's toolbar before and after Generate, so it never moves", async () => {
      const element = await render();
      const before = q(element, '[data-id="week"]');
      expect(before.assignedSlot.name).toBe("pickers");
      // No toolbar of the screen's own above the editor.
      expect(element.shadowRoot.querySelector(".toolbar")).toBeNull();
      expect(slotOf(element, '[data-id="start"]').name).toBe("outcome");
      await generate(element);
      const after = q(element, '[data-id="week"]');
      expect(after).toBe(before);
      expect(after.assignedSlot.name).toBe("pickers");
    });

    it("Build holds the build's own rows; Publish, with Versions in it, ends the bar", async () => {
      const element = await render();
      await generate(element);
      expect(action(element, "StartOver").parentElement).toBe(
        buildMenu(element)
      );
      expect(q(element, '[data-id="publish-menu"]').assignedSlot.name).toBe(
        "end"
      );
      expect(element.shadowRoot.querySelector("c-versions")).toBeNull();
      expect(await openVersions(element)).not.toBeNull();
    });

    it("another week not generated yet: the last week's grid goes, the pickers stay put", async () => {
      const element = await render(camp({ ...SMALL, scheduleId: SCHEDULE }));
      expect(grid(element)).not.toBeNull();
      getInputs.mockResolvedValue(camp(SMALL));
      const picker = q(element, '[data-id="week"]');
      picker.dispatchEvent(
        new CustomEvent("change", { detail: { value: WEEK_2 } })
      );
      await flush();
      expect(grid(element)).toBeNull();
      expect(action(element, "Rebuild")).toBeNull();
      expect(q(element, '[data-id="start"]')).not.toBeNull();
      expect(q(element, '[data-id="week"]')).toBe(picker);
      await expect(element).toBeAccessible();
    });
  });

  it("Generate builds the week with option 1 and saves the whole week, then shows it", async () => {
    const inputs = camp(SMALL);
    const element = await render(inputs);
    await generate(element);

    const expected = await built(inputs, { option: 1, mode: MODE.FULL });
    expect(saveWeekOnServer).toHaveBeenCalledTimes(1);
    const request = sent();
    expect(request.action).toBe("Generate");
    expect(request.option).toBe(1);
    expect(request.scheduleId).toBeNull();
    expect(request.programId).toBe(PROGRAM);
    expect(request.weekId).toBe(WEEK);
    expect(request.days.map((d) => d.rows)).toEqual(
      expected.days.map((d) => d.rows)
    );
    // Shown: the grid, the actions, and how much is placed, said.
    expect(q(element, '[data-id="start"]')).toBeNull();
    expect(grid(element)).not.toBeNull();
    expect(action(element, "Rebuild")).not.toBeNull();
    expect(q(element, '[data-id="announce"]').textContent).toContain(
      `${expected.cells.filled} of ${expected.cells.total} placed.`
    );
  });

  // API-1.19
  it("anAgentsBuildIsTheScreensGenerateAndRebuild: the connector's build sends what Generate, then Rebuild, sends", async () => {
    const asSent = (r) => ({
      revision: r.revision,
      option: r.option,
      days: r.days,
      engine_notes: r.engineNotes
    });
    // getInputs names its program and week, as the server sends them.
    const ids = { programId: PROGRAM, weekId: WEEK };
    const inputs = { ...camp(SMALL), ...ids };
    const agent = buildForAgent({ inputs, setup: SETUP, labels: LABELS });
    const element = await render(inputs);
    await generate(element);
    expect(agent.ok).toBe(true);
    expect(agent.save).toEqual(asSent(sent(0)));

    const builtOnce = {
      ...camp({ ...SMALL, scheduleId: SCHEDULE, option: 1 }),
      ...ids
    };
    getInputs.mockResolvedValue(builtOnce);
    const again = await render(builtOnce);
    saveWeekOnServer.mockImplementationOnce(keeping(savedAnswer(2)));
    action(again, "Rebuild").click();
    await settle(again);
    expect(sent(1).action).toBe("Rebuild");
    expect(
      buildForAgent({ inputs: builtOnce, setup: SETUP, labels: LABELS }).save
    ).toEqual(asSent(sent(1)));
  });

  // API-1.127, API-1.128, API-1.129, API-1.130
  describe("the Build menu for an agent sends what the screen's own buttons send", () => {
    const ids = { programId: PROGRAM, weekId: WEEK };
    const asSent = (r) => ({
      action: r.action,
      revision: r.revision,
      option: r.option,
      days: r.days,
      engine_notes: r.engineNotes
    });
    const read = (inputs) => ({ inputs, setup: SETUP, labels: LABELS });
    const menu = (inputs, how) =>
      menuForAgent(read(inputs), { week: "Week 1", ...how });

    /** The week built once, on an option, as it opens after a reload. */
    function builtWeek(option = 1) {
      return { ...camp({ ...SMALL, scheduleId: SCHEDULE, option }), ...ids };
    }
    async function opened(inputs) {
      getInputs.mockResolvedValue(inputs);
      const element = await render(inputs);
      saveWeekOnServer.mockImplementationOnce(keeping(savedAnswer(2)));
      return element;
    }

    // API-1.127
    it("tryAnotherIsTheScreensTryAnother: the next option, and the count it says", async () => {
      const inputs = builtWeek();
      const element = await opened(inputs);
      action(element, "TryAnother").click();
      await settle(element);
      const agent = menu(inputs, { action: "TryAnother" });
      expect(agent.save).toEqual(asSent(sent(0)));
      expect(agent.save.option).toBe(2);
      expect(q(element, '[data-id="announce"]').textContent).toContain(
        agent.said
      );
    });

    // API-1.128
    it("anOptionBroughtBackIsTheScreensOption: an earlier one, nothing on the one it's on, refused above it", async () => {
      const inputs = builtWeek(2);
      const element = await opened(inputs);
      chooseOption(element, "1");
      await settle(element);
      const agent = menu(inputs, { action: "BringBack", option: 1 });
      expect(agent.save).toEqual(asSent(sent(0)));
      // The command line sends it as typed.
      expect(menu(inputs, { action: "BringBack", option: "1" }).save).toEqual(
        agent.save
      );
      expect(menu(inputs, { action: "BringBack", option: 2 })).toEqual({
        ok: true,
        unchanged: "Week 1 is already on Option 2."
      });
      for (const option of [0, 3, 1.5, "x"]) {
        expect(menu(inputs, { action: "BringBack", option })).toEqual({
          ok: false,
          error: `Option ${option} hasn't been tried for Week 1, which is on Option 2.`
        });
      }
      // Without a number it is refused, never Try another.
      expect(menu(inputs, { action: "BringBack" })).toEqual({
        ok: false,
        error: "No option was named."
      });
    });

    // API-1.129
    it("fillingIsTheScreensFillTheOpenCells: refused where its button is off", async () => {
      const inputs = builtWeek();
      const element = await opened(inputs);
      action(element, "FillOpen").click();
      await settle(element);
      const agent = menu(inputs, { action: "FillOpen" });
      expect(agent.save).toEqual(asSent(sent(0)));

      // The week it filled has nothing open, so the button is off and the agent is refused.
      const full = {
        ...inputs,
        days: inputs.days.map((day, i) => ({
          ...day,
          items: sent(0).days[i].items,
          rows: sent(0).days[i].rows
        }))
      };
      const fullScreen = await render(full);
      expect(action(fullScreen, "FillOpen").disabled).toBe(true);
      expect(menu(full, { action: "FillOpen" })).toEqual({
        ok: false,
        error: "Week 1 has no open cells to fill."
      });

      // Every cell left empty was cleared by hand, which no build fills: refused the same.
      const cleared = {
        ...inputs,
        days: inputs.days.map((day) => ({
          ...day,
          locks: day.rows.map((row) =>
            row
              .split(",")
              .map((cell) => (cell === "" ? "2" : ""))
              .join(",")
          )
        }))
      };
      const clearedScreen = await render(cleared);
      expect(action(clearedScreen, "FillOpen").disabled).toBe(true);
      expect(menu(cleared, { action: "FillOpen" })).toEqual({
        ok: false,
        error: "Week 1 has no open cells to fill."
      });
    });

    // API-1.130, LOCK-5.1
    it("startingOverIsTheScreensStartOver: nothing built, and the same count", async () => {
      const inputs = builtWeek(2);
      const element = await opened(inputs);
      action(element, "StartOver").click();
      await settle(element);
      const agent = menu(inputs, { action: "StartOver" });
      expect(agent.save).toEqual(asSent(sent(0)));
      expect(agent.save.option).toBe(2);
      expect(q(element, '[data-id="announce"]').textContent).toContain(
        agent.said
      );
    });

    // API-1.127
    it("aWeekNeverBuiltHasNoBuildMenu, nor one with no days", () => {
      const inputs = { ...camp(SMALL), ...ids };
      const noDays = { ...builtWeek(), days: [] };
      for (const asked of [
        "TryAnother",
        "BringBack",
        "FillOpen",
        "StartOver"
      ]) {
        expect(menu(inputs, { action: asked })).toEqual({
          ok: false,
          error: "Week 1 hasn't been built yet."
        });
        expect(menu(noDays, { action: asked, option: 1 })).toEqual({
          ok: false,
          error: "Week 1 has no days its program runs."
        });
      }
    });
  });

  // GEN-10.11, GEN-10.14
  describe("10.11: the next Rebuild reads the notes the server kept, as a reload and an agent do", () => {
    const ids = { programId: PROGRAM, weekId: WEEK };

    /** The week as getInputs answers it after the first save, with the notes the server kept. */
    function reloaded(spec, kept) {
      const inputs = {
        ...camp({ ...spec, scheduleId: SCHEDULE, option: 1 }),
        ...ids
      };
      const days = sent(0).days;
      inputs.days = inputs.days.map((day, i) => ({
        ...day,
        items: days[i].items.map((it) => ({ ...it, gone: false })),
        rows: days[i].rows
      }));
      inputs.revision = savedAnswer().revision;
      if (kept) {
        inputs.engine = { notes: kept };
      }
      return inputs;
    }

    /** Generate, the server answering with the notes it kept; then Rebuild on the same screen. */
    async function generateThenRebuild(spec, keep) {
      const element = await render({ ...camp(spec), ...ids });
      saveWeekOnServer.mockImplementationOnce(
        keeping(keep ? savedAnswer() : { ...savedAnswer(), engineNotes: null })
      );
      q(element, '[data-id="generate"]').click();
      await settle(element);
      saveWeekOnServer.mockImplementationOnce(keeping(savedAnswer(2)));
      action(element, "Rebuild").click();
      await settle(element);
      return element;
    }

    const asSent = (r) => ({
      revision: r.revision,
      option: r.option,
      days: r.days,
      engine_notes: r.engineNotes
    });

    it("notes the server kept: the screen's Rebuild is the agent's", async () => {
      await generateThenRebuild(SMALL, true);
      const inputs = reloaded(SMALL, sent(0).engineNotes);
      expect(
        buildForAgent({ inputs, setup: SETUP, labels: LABELS }).save
      ).toEqual(asSent(sent(1)));
    });

    it("notes the server dropped: the screen's Rebuild is the agent's, which reads none", async () => {
      await generateThenRebuild(SMALL, false);
      const inputs = reloaded(SMALL, null);
      expect(
        buildForAgent({ inputs, setup: SETUP, labels: LABELS }).save
      ).toEqual(asSent(sent(1)));
    });

    it("CORE-6.44: a rebuild kept whose read again has none of the notes sent says so, as a saved one does", async () => {
      const spec = {
        ...SMALL,
        activities: [{ name: "Hike", min: 0, max: 5, atOnce: 2, length: 2 }]
      };
      const blankAtOnce = (inputs) => {
        const atOnce = Object.keys(inputs.activities[0]).find((k) =>
          /GroupsAtOnce__c$/.test(k)
        );
        inputs.activities = inputs.activities.map((a) => ({
          ...a,
          [atOnce]: null
        }));
        return inputs;
      };
      const element = await render(blankAtOnce({ ...camp(spec), ...ids }));
      saveWeekOnServer.mockImplementationOnce(keeping(savedAnswer()));
      q(element, '[data-id="generate"]').click();
      await settle(element);
      saveWeekOnServer.mockRejectedValueOnce({
        doneUnshown: true,
        cause: { body: { message: "Disconnected or Canceled" } },
        answer: { versionId: "v9" }
      });
      getInputs.mockResolvedValueOnce(blankAtOnce(reloaded(spec, null)));
      action(element, "Rebuild").click();
      await settle(element);
      await until(() =>
        q(element, '[data-id="notice"]').textContent.includes(
          "without the reasons"
        )
      );
      expect(leftUnsaid(element)).toEqual([]);
    });

    it("notes the server dropped: the Why list is the one a reload shows, and the quiet line says so", async () => {
      // Hike's groups at once is blank: a note only the engine makes.
      const spec = {
        ...SMALL,
        activities: [{ name: "Hike", min: 0, max: 5, atOnce: 2, length: 2 }]
      };
      const blankAtOnce = (inputs) => {
        const atOnce = Object.keys(inputs.activities[0]).find((k) =>
          /GroupsAtOnce__c$/.test(k)
        );
        inputs.activities = inputs.activities.map((a) => ({
          ...a,
          [atOnce]: null
        }));
        return inputs;
      };
      const element = await render(blankAtOnce({ ...camp(spec), ...ids }));
      saveWeekOnServer.mockImplementationOnce(
        keeping({ ...savedAnswer(), engineNotes: null })
      );
      q(element, '[data-id="generate"]').click();
      await settle(element);
      const why = (el) =>
        ["open", "notes"].map((k) => checks(el).measure[k].map((l) => l.text));
      const shown = why(element);
      const again = await render(blankAtOnce(reloaded(spec, null)));
      expect(why(again)).toEqual(shown);
      await until(() =>
        q(element, '[data-id="notice"]').textContent.includes(
          "without the reasons"
        )
      );
      expect(leftUnsaid(element)).toEqual([]);
    });
  });

  // API-1.20
  it("theConnectorRunsTheSameEngine: Connector's copy of the engine builds the same week in Node", () => {
    const { spawnSync } = require("child_process");
    const path = require("path");
    const resource = path.resolve(
      __dirname,
      "../../../staticresources/Connector"
    );
    const read = {
      inputs: { ...camp(SMALL), programId: PROGRAM, weekId: WEEK },
      setup: SETUP,
      labels: LABELS
    };
    const node = spawnSync(
      "node",
      [
        "--input-type=module",
        "-e",
        `globalThis.PACKAGE_NAMESPACE = ${JSON.stringify(NAMESPACE_PREFIX.replace(/__$/, ""))};
         const { buildForAgent } = await import(${JSON.stringify(path.join(resource, "engine.generatedWeek.build.mjs"))});
         let text = ""; for await (const c of process.stdin) text += c;
         process.stdout.write(JSON.stringify(buildForAgent(JSON.parse(text))));`
      ],
      { input: JSON.stringify(read), encoding: "utf8", maxBuffer: 1 << 26 }
    );
    expect(node.stderr).toBe("");
    expect(JSON.parse(node.stdout)).toEqual(
      JSON.parse(JSON.stringify(buildForAgent(read)))
    );
  });

  // API-1.30, API-1.31
  it("anAgentReadsTheCountersOwnChecks: the shipped connector lists what the counter shows, accepted lines left out, and keeps an Accept as the counter keeps it", async () => {
    const { spawnSync } = require("child_process");
    const path = require("path");
    const resource = path.resolve(
      __dirname,
      "../../../staticresources/Connector"
    );
    // Swim owed three times in two days (under its goal); Hike at most once, so its second day is
    // over (a max of 0 would never be placed at all, LOCK-4.12).
    const inputs = {
      ...camp({
        ...SMALL,
        scheduleId: SCHEDULE,
        activities: [
          { name: "Swim", min: 3, max: 3, atOnce: 2 },
          { name: "Hike", min: 0, max: 1, atOnce: 2 },
          { name: "Art", min: 3, max: 3, atOnce: 2 }
        ]
      }),
      programId: PROGRAM,
      weekId: WEEK
    };
    // Built once (the week opened is the one saved), so it has things to look at.
    const first = await render({ ...inputs, scheduleId: null });
    await generate(first);
    const days = sent().days;
    inputs.days = inputs.days.map((day, i) => ({
      ...day,
      items: days[i].items.map((it) => ({ ...it, gone: false })),
      rows: days[i].rows,
      // Bunk 1's first cell on Monday locked, as the server sends a lock.
      locks: i === 0 ? ["1,,,", ""] : []
    }));
    // What the engine said about the week it built, kept with it.
    inputs.engine = { notes: sent().engineNotes };
    document.body.removeChild(first);
    const measured = await render(inputs);
    const m = checks(measured).measure;
    expect(m.under.rows.length).toBeGreaterThan(1);
    expect(m.look.length).toBeGreaterThan(0);
    // Someone accepted Swim's under row; setup changed one placement since.
    const swim = m.under.rows[0];
    const accepted = JSON.stringify([
      {
        k: `under|${swim.id}|${swim.placed}|${swim.goal}`,
        s: `under|${swim.id}`,
        n: swim.goal - swim.placed
      }
    ]);
    const placed = m.look[0];
    const setupChanges = {
      changes: [{ key: "x" }],
      dots: [
        {
          key: `${placed.dateValue}|${placed.groupId}|${placed.blockId}`,
          words: "Setup changed: its place"
        }
      ]
    };
    readAccepted.mockResolvedValue(accepted);
    getSetupChanges.mockResolvedValue(setupChanges);
    getInputs.mockResolvedValue(inputs);
    document.body.removeChild(measured);
    const element = await render(inputs);
    await flush();
    await openCounter(element);
    const root = checks(element).shadowRoot;
    const words = (selector) =>
      [...root.querySelectorAll(selector)].map((n) =>
        (n.getAttribute("aria-label") || n.textContent)
          .replace(/\s+/g, " ")
          .trim()
      );
    const screen = {
      open: words('[data-id="open"] + ul .look-row'),
      under: words('[data-id="under"] + ul button[data-activity]'),
      over: words('[data-id="over"] + ul button[data-activity]'),
      look: words('[data-id="look"] + ul .look-row'),
      notes: words('[data-id="notes"] + ul .note')
    };
    expect(words('[data-id="look"] + ul .look-row').at(0)).toBe(
      "Changed since: setup"
    );
    expect(screen.look.join()).toContain("Setup changed: its place");
    expect(screen.under).not.toContain(
      `${swim.name}: ${swim.placed} of ${swim.goal}`
    );

    const seen = [];
    const read = JSON.stringify({
      inputs,
      setup: SETUP,
      labels: LABELS,
      setup_changes: setupChanges,
      accepted
    });
    // The shipped connector, run in Node as Claude runs it, answered by "Salesforce" here.
    const connector = (name, input) => {
      const answers = [
        `HTTP/1.1 200\n\n${read}`,
        'HTTP/1.1 200\n\n{"message":"Accepted."}'
      ];
      const node = spawnSync(
        "node",
        [
          "-e",
          `const { call } = require(${JSON.stringify(path.join(resource, "client.js"))});
           let text = ""; process.stdin.on("data", (c) => (text += c)).on("end", () => {
             const { name, input, answers } = JSON.parse(text);
             const sent = [];
             const run = async (args, stdin) => { sent.push({ args, stdin }); return answers.shift(); };
             // The camp's namespace, as Salesforce says it (connect/camp.js).
           const camp = async () => ({ namespace: ${JSON.stringify(NAMESPACE_PREFIX.replace(/__$/, ""))}, version: null });
           call(name, input, { run, camp }).then((a) => process.stdout.write(JSON.stringify({ answer: a, sent })));
           });`
        ],
        {
          input: JSON.stringify({ name, input, answers }),
          encoding: "utf8",
          maxBuffer: 1 << 26
        }
      );
      expect(node.stderr).toBe("");
      const out = JSON.parse(node.stdout);
      seen.push(...out.sent);
      return out.answer;
    };
    const read1 = connector("read_week_checks", { week: "Week 1" });
    expect(read1.ok).toBe(true);
    const agent = JSON.parse(read1.text);
    const lines = (list) => (list || []).map((l) => l.line);
    expect({
      open: lines(agent.open),
      under: lines(agent.under && agent.under.lines),
      over: lines(agent.over && agent.over.lines),
      look: lines(agent.to_look_at),
      notes: lines(agent.notes)
    }).toEqual(screen);
    // The counter's number and its words, drawn side by side.
    expect(agent.placed.replace(" ", "")).toBe(placedText(element));
    // Every cell filled: the screen leaves out "0 still needed"; the agent's number is 0.
    const stillNeeded = root.querySelector('[data-id="still-needed"] b');
    expect(agent.still_needed).toBe(
      stillNeeded ? Number(stillNeeded.textContent) : 0
    );
    // The counter's numbers and words are drawn side by side: compared without the spaces.
    const bare = (text) => (text || "").replace(/\s+/g, "");
    expect(agent.priorities.map(bare)).toEqual(
      [...root.querySelectorAll('[data-id^="priority-"]')].map((n) =>
        bare(n.textContent)
      )
    );
    expect(agent.priorities.length).toBeGreaterThan(0);
    const spread = root.querySelector('[data-id="spread"]');
    expect(bare(agent.spread)).toBe(spread ? bare(spread.textContent) : "");
    expect(agent.under.count).toBe(
      Number(root.querySelector('[data-id="under"] b').textContent)
    );

    // Accept: the line the counter would keep, through the counter's own save.
    const next = checks(element).shadowRoot.querySelector(
      '[data-id="under"] + ul .accept'
    );
    const said = screen.under[0];
    const answer = connector("accept_line", {
      week: "Week 1",
      line: said
    });
    next.click();
    await flush();
    expect(answer.ok).toBe(true);
    // The connector says what the screen says, through the editor's one live region.
    expect(answer.text).toBe(
      q(element, '[data-id="announce"]').textContent.trim()
    );
    const posted = JSON.parse(seen[seen.length - 1].stdin);
    expect(seen[seen.length - 1].args[3]).toBe(
      `/services/apexrest/${NAMESPACE_PREFIX.replace(/__$/, "/")}v1/accept_line`
    );
    expect(JSON.stringify(posted.line)).toBe(
      keepAccepted.mock.calls[0][0].line
    );
  });

  it("shows a saved Generated week as saved, with not-at-camp cells hatched and Flagpole kept", async () => {
    const element = await render();
    await generate(element);
    const texts = cells(element).map(
      (c) => c.querySelector(".cell-name").textContent
    );
    // Flagpole for every bunk, each bunk's own cell (a hand edit may move or cover one: Greg,
    // 2026-10-26), with the set-time lock.
    const flagpole = cells(element).filter(
      (c) => c.querySelector(".cell-name").textContent === "Flagpole"
    );
    expect(flagpole).toHaveLength(2);
    expect(flagpole[0].getAttribute("aria-colspan")).toBeNull();
    expect(flagpole[0].querySelector(".set-lock svg")).not.toBeNull();
    // Bunk 2 is at camp mornings only: its afternoon cell is hatched.
    expect(texts).toContain("Not at camp");
    const away = cells(element).find((c) => c.className.includes("cell_away"));
    expect(away).toBeTruthy();
    await expect(element).toBeAccessible();
  });

  it("CORE-6.39: a week being saved is told to the page, with what to say if this screen goes", async () => {
    const element = await render(camp(SMALL));
    const told = savesTold(element);
    saveWeekOnServer.mockReturnValueOnce(new Promise(() => {}));
    q(element, '[data-id="generate"]').click();
    await until(() => saveWeekOnServer.mock.calls.length > 0);
    const [save] = told;
    expect(save.done({ status: "saved" })).toBe("Week 1 generated.");
    expect(save.refused({ status: "saved" })).toBeNull();
    expect(
      save.refused({
        status: "conflict",
        message: "Someone else changed this week. Open it again to see it."
      })
    ).toBe("Week 1 wasn't generated. Someone else changed this week.");
    expect(
      save.refused({
        status: "refused",
        error: { body: { message: "Offline." } }
      })
    ).toBe("Week 1 wasn't generated. Offline.");
  });

  it("CORE-6.39: an Accept being kept in Week Checks is heard through the week editor and this screen", async () => {
    const element = await render(camp(SMALL));
    await generate(element);
    await openCounter(element);
    expect(passesOn(element, checks(element))).toBe(true);
  });

  it("CORE-6.39: a week still being built as its screen goes isn't saved, and the page is told", async () => {
    const element = await render(camp(BIG));
    const told = savesTold(element);
    q(element, '[data-id="generate"]').click();
    await flush();
    expect(told).toEqual([]);
    element.remove();
    expect(told.map((save) => save.refused())).toEqual([
      "Week 1 wasn't generated. You left this week before it was done."
    ]);
    await flush();
    expect(saveWeekOnServer).not.toHaveBeenCalled();
  });

  it("builds a big week in pieces, showing its progress, with the actions held until it is saved", async () => {
    const inputs = camp(BIG);
    const element = await render(inputs);
    let answer;
    saveWeekOnServer.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      })
    );
    q(element, '[data-id="generate"]').click();
    await flush();
    const busy = q(element, '[data-id="busy"]');
    expect(busy.textContent).toContain("Generating…");
    const bar = busy.querySelector('[role="progressbar"]');
    expect(bar.getAttribute("aria-valuemin")).toBe("0");
    expect(bar.getAttribute("aria-valuemax")).toBe("100");
    expect(q(element, '[data-id="generate"]').disabled).toBe(true);

    // The page gets the browser back between pieces, and the bar moves on.
    const seen = new Set();
    await until(() => {
      const now = q(element, '[role="progressbar"]');
      if (now) {
        seen.add(Number(now.getAttribute("aria-valuenow")));
      }
      return saveWeekOnServer.mock.calls.length > 0;
    });
    expect(seen.size).toBeGreaterThan(1);
    expect(Math.max(...seen)).toBeGreaterThan(0);
    // Still busy until the server has the week.
    expect(q(element, '[data-id="busy"]')).not.toBeNull();
    answer(savedAnswer());
    await settle(element);
    expect(q(element, '[data-id="busy"]')).toBeNull();
    // The week sent is the one built at once.
    const expected = await built(inputs, { option: 1, mode: MODE.FULL });
    expect(sent().days.map((d) => d.rows)).toEqual(
      expected.days.map((d) => d.rows)
    );
  }, 60000); // a big camp built twice (on screen, then at once): slow CI runners need longer

  describe("while it builds, what it is doing in camp words", () => {
    // Words a camp director should never see on the line.
    const MACHINERY =
      /search|budget|step \d|algorithm|repair|constraint|slot|engine|undefined|null/i;

    it("shows one line in the setup's names and the camp's words, never machinery", async () => {
      const element = await render(camp(BIG));
      saveWeekOnServer.mockImplementation(keeping(savedAnswer()));
      q(element, '[data-id="generate"]').click();
      await flush();
      const line = () => q(element, '[data-id="busy-now"]');
      const seen = new Set();
      let live;
      await until(() => {
        if (line() && line().textContent.trim()) {
          seen.add(line().textContent.trim());
          live = line().getAttribute("aria-live");
        }
        return saveWeekOnServer.mock.calls.length > 0;
      });
      expect(seen.size).toBeGreaterThan(0);
      for (const text of seen) {
        expect(text).not.toMatch(MACHINERY);
      }
      // Named as the camp names them: its bunks, periods, activities and days.
      expect(
        [...seen].some((text) =>
          /Bunk \d+|Period \d+|Activity \d+|Monday|Tuesday|Wednesday|Thursday|Friday/.test(
            text
          )
        )
      ).toBe(true);
      // The line is not a live region (it changes too often); the bar keeps its label.
      expect(live).toBeNull();
      await settle(element);
      await expect(element).toBeAccessible();
    }, 60000); // a big camp's whole build: slow CI runners need longer

    it("says the line aloud at most every five seconds, not at every change", async () => {
      // A clock that moves on 40 ms each time it is read.
      let clock = 0;
      const now = jest.spyOn(Date, "now").mockImplementation(() => {
        clock += 40;
        return clock;
      });
      try {
        const element = await render(camp(BIG));
        saveWeekOnServer.mockImplementation(keeping(savedAnswer()));
        const editor = q(element, '[data-id="week-editor"]');
        const said = [];
        const announce = editor.announce.bind(editor);
        editor.announce = (text) => {
          said.push({ text, at: clock });
          announce(text);
        };
        q(element, '[data-id="generate"]').click();
        await until(() => saveWeekOnServer.mock.calls.length > 0);
        const lines = new Set();
        await until(() => {
          const line = q(element, '[data-id="busy-now"]');
          if (line && line.textContent.trim()) {
            lines.add(line.textContent.trim());
          }
          return !q(element, '[data-id="busy"]');
        });
        // What was said while building: "Generating…" first, then progress lines.
        const progress = said.filter(
          (s) =>
            s.text !== "Generating…" && !/^Generated| placed\.$/.test(s.text)
        );
        expect(progress.length).toBeGreaterThan(0);
        expect(progress.length).toBeLessThan(clock / 5000 + 2);
        for (let i = 1; i < progress.length; i++) {
          expect(progress[i].at - progress[i - 1].at).toBeGreaterThanOrEqual(
            5000
          );
        }
        // A line is said once, never again while it stays the same.
        for (let i = 1; i < progress.length; i++) {
          expect(progress[i].text).not.toBe(progress[i - 1].text);
        }
      } finally {
        now.mockRestore();
      }
    }, 60000); // a big camp's whole build: slow CI runners need longer

    it("Cancel stops the build: nothing is saved, the week is as it was, and it says so", async () => {
      const element = await render(camp(BIG));
      q(element, '[data-id="generate"]').click();
      await flush();
      const stop = q(element, '[data-id="stop-build"]');
      expect(stop.textContent.trim()).toBe("Cancel");
      // The test's stand-in for Salesforce's button can't hold focus: see that it is asked to.
      const generateButton = q(element, '[data-id="generate"]');
      generateButton.focus = jest.fn();
      stop.click();
      await settle(element);
      expect(saveWeekOnServer).not.toHaveBeenCalled();
      expect(q(element, '[data-id="announce"]').textContent).toContain(
        "Stopped. Week 1 wasn't changed."
      );
      // Shown too, on the editor's quiet line.
      expect(q(element, '[data-id="notice"]').textContent).toBe(
        "Stopped. Week 1 wasn't changed."
      );
      // Not generated, so Generate is offered again, and has focus.
      expect(generateButton.disabled).toBe(false);
      await until(() => generateButton.focus.mock.calls.length > 0);
    });

    it("moves focus from Cancel as soon as the week is built, not after the save", async () => {
      const element = await render(camp(BIG));
      let answer;
      saveWeekOnServer.mockReturnValueOnce(
        new Promise((resolve) => {
          answer = resolve;
        })
      );
      q(element, '[data-id="generate"]').click();
      await flush();
      q(element, '[data-id="stop-build"]').focus();
      expect(focused(element)).toBe(q(element, '[data-id="stop-build"]'));
      await until(() => saveWeekOnServer.mock.calls.length > 0);
      // Still saving: focus is on the progress, not lost with Cancel.
      await until(() => focused(element) === q(element, '[data-id="busy"]'));
      answer(savedAnswer());
      await settle(element);
    });

    it("offers no Cancel once the week is built and being saved", async () => {
      const element = await render(camp(BIG));
      let answer;
      saveWeekOnServer.mockReturnValueOnce(
        new Promise((resolve) => {
          answer = resolve;
        })
      );
      q(element, '[data-id="generate"]').click();
      await until(() => saveWeekOnServer.mock.calls.length > 0);
      await flush();
      expect(q(element, '[data-id="busy"]')).not.toBeNull();
      expect(q(element, '[data-id="stop-build"]')).toBeNull();
      expect(q(element, '[data-id="busy-now"]').textContent.trim()).toBe("");
      answer(savedAnswer());
      await settle(element);
    });

    it("keeps the bar still under reduced motion, and the line never moves", () => {
      const css = require("fs").readFileSync(
        require("path").join(__dirname, "../generatedSchedule.css"),
        "utf8"
      );
      const reduced = css
        .split("@media (prefers-reduced-motion: reduce)")
        .slice(1)
        .join("");
      expect(reduced).toMatch(/\.progress-fill\s*{\s*transition: none;/);
      expect(reduced).toMatch(
        /\.progress_moving \.progress-fill\s*{[^}]*animation: none;/
      );
      const lineRule = css.match(/\.busy-now\s*{[^}]*}/)[0];
      expect(lineRule).not.toMatch(/animation|transition/);
    });
  });

  // GEN-10.12 (Greg 2026-11-12): Rebuild never loses the schedule it replaces, so it asks nothing.
  it("Rebuild goes at once, with no question, and builds the same option again", async () => {
    const element = await render();
    await generate(element);
    saveWeekOnServer.mockImplementationOnce(keeping(savedAnswer(2)));
    action(element, "Rebuild").click();
    await flush();
    expect(q(element, '[data-id="confirm"]')).toBeNull();
    await settle(element);
    expect(sent(1).action).toBe("Rebuild");
    expect(sent(1).option).toBe(1);
    // The next save goes from what this one was saved at.
    expect(sent(1).revision).toBe("2026-06-29:1|2026-06-30:1");
    expect(sent(1).scheduleId).toBe(SCHEDULE);
  });

  it("Try another builds the next option, and Option brings an earlier one back exactly", async () => {
    const inputs = camp(SMALL);
    const element = await render(inputs);
    await generate(element);
    const first = sent(0).days.map((d) => d.rows);

    saveWeekOnServer.mockImplementationOnce(keeping(savedAnswer(2)));
    action(element, "TryAnother").click();
    await settle(element);
    expect(sent(1).action).toBe("TryAnother");
    expect(sent(1).option).toBe(2);
    expect(editorRoot(element).activeElement).toBe(buildMenu(element));
    const second = await built(inputs, { option: 2, mode: MODE.FULL });
    expect(sent(1).days.map((d) => d.rows)).toEqual(
      second.days.map((d) => d.rows)
    );

    // Build lists the options tried, the one shown checked ("Option 2").
    expect(optionShown(element)).toBe("2");
    expect(optionValues(element)).toEqual(["1", "2"]);
    expect(q(element, '[data-id="build-Option:2"]').textContent.trim()).toBe(
      "Option 2"
    );
    expect(q(element, '[data-id="build-Option:2"]').getAttribute("role")).toBe(
      "menuitemradio"
    );
    saveWeekOnServer.mockImplementationOnce(keeping(savedAnswer(3)));
    chooseOption(element, "1");
    await settle(element);
    expect(sent(2).action).toBe("TryAnother");
    expect(sent(2).option).toBe(1);
    expect(sent(2).days.map((d) => d.rows)).toEqual(first);
    // Option 2 can still be brought back.
    expect(optionValues(element)).toEqual(["1", "2"]);
  });

  it("Fill the open cells builds in fill mode and is held while nothing is Open", async () => {
    const inputs = camp(SMALL);
    const element = await render(inputs);
    await generate(element);
    // The small week fills every cell.
    // Every cell filled: nothing to look at, so no Why row.
    expect(whyWords(element)).toBeNull();
    expect(action(element, "FillOpen").disabled).toBe(true);

    // Start over leaves cells Open; then Fill the open cells fills them, in fill mode.
    saveWeekOnServer.mockImplementationOnce(keeping(savedAnswer(2)));
    action(element, "StartOver").click();
    await settle(element);
    expect(action(element, "FillOpen").disabled).toBe(false);
    // The cleared cells have no reason: counted in "still needed", not listed one by one.
    expect(checks(element).measure.open).toEqual([]);
    expect(checks(element).measure.stillNeeded).toBe(10);
    saveWeekOnServer.mockImplementationOnce(keeping(savedAnswer(3)));
    action(element, "FillOpen").click();
    await settle(element);
    expect(sent(2).action).toBe("FillOpen");
    expect(sent(2).option).toBe(1);
    const cleared = sent(1).days;
    const loaded = await loadWeek(PROGRAM, WEEK);
    const expected = generateWeek({
      ...loaded.input,
      days: loaded.input.days.map((day, i) => ({
        ...day,
        items: cleared[i].items,
        rows: cleared[i].rows
      })),
      terms,
      option: 1,
      mode: MODE.FILL_OPEN
    });
    expect(sent(2).days.map((d) => d.rows)).toEqual(
      expected.days.map((d) => d.rows)
    );
  });

  it("Start over asks nothing: it clears every activity at once and keeps Flagpole", async () => {
    const element = await render();
    await generate(element);
    saveWeekOnServer.mockImplementationOnce(keeping(savedAnswer(2)));
    action(element, "StartOver").click();
    await flush();
    expect(q(element, '[data-id="confirm"]')).toBeNull();
    await settle(element);
    const request = sent(1);
    expect(request.action).toBe("StartOver");
    request.days.forEach((day) => {
      expect(day.items).toEqual([
        { kind: "F", id: FLAGPOLE, name: "Flagpole" }
      ]);
      day.rows.forEach((row) => expect(row).toBe("1,,,"));
    });
    // Bunk 1's three periods and Bunk 2's two morning ones, on two days.
    expect(placedText(element)).toBe("0of 10 placed");
  });

  it("someone else's save first: says so, writes nothing over it, and Reload shows theirs", async () => {
    const element = await render();
    saveWeekOnServer.mockResolvedValueOnce({
      conflict: true,
      message: CONFLICT_SENTENCE
    });
    q(element, '[data-id="generate"]').click();
    await settle(element);
    const box = q(element, '[data-id="conflict"]');
    expect(box.getAttribute("role")).toBe("alert");
    // The statement only: the Reload button is the way to act on it.
    expect(box.querySelector("span").textContent).toBe(
      "Someone else changed this schedule since you opened it."
    );
    expect(box.textContent).not.toContain("Open it again");
    expect(element.shadowRoot.activeElement).toBe(
      q(element, '[data-id="reload"]')
    );
    // Nothing shown as saved, and nothing can be built over it until it is reloaded.
    expect(grid(element)).toBeNull();
    expect(saveWeekOnServer).toHaveBeenCalledTimes(1);

    getInputs.mockResolvedValue(camp({ ...SMALL, scheduleId: SCHEDULE }));
    q(element, '[data-id="reload"]').click();
    await flush();
    expect(getInputs).toHaveBeenCalledTimes(2);
    expect(q(element, '[data-id="conflict"]')).toBeNull();
    expect(grid(element)).not.toBeNull();
    expect(saveWeekOnServer).toHaveBeenCalledTimes(1);
  });

  it("a refused save says why and keeps the week as it was", async () => {
    const element = await render();
    await generate(element);
    const before = cells(element).map((c) => c.textContent);
    saveWeekOnServer.mockRejectedValueOnce({
      body: { message: "Flagpole stays where it is set up." }
    });
    action(element, "TryAnother").click();
    await settle(element);
    // What didn't happen first, then Shoresh's own reason.
    expect(q(element, '[data-id="build-error"]').textContent.trim()).toBe(
      "Option 2 wasn't saved. Flagpole stays where it is set up."
    );
    expect(cells(element).map((c) => c.textContent)).toEqual(before);
    expect(optionShown(element)).toBe("1");
  });

  it("CORE-6.25: Salesforce's own text never reaches the director, and with no words of Shoresh's it can't tell whether the week was rebuilt", async () => {
    const element = await render();
    await generate(element);
    saveWeekOnServer.mockRejectedValueOnce({
      body: {
        message:
          "Insert failed. First exception on row 0; first error: FIELD_CUSTOM_VALIDATION_EXCEPTION"
      }
    });
    jest.spyOn(console, "error").mockImplementation(() => {});
    action(element, "Rebuild").click();
    await settle(element);
    expect(q(element, '[data-id="build-error"]').textContent.trim()).toMatch(
      /^Shoresh can't tell whether Week 1 was rebuilt\. Reload the page to see whether it went through before trying again\. For support: [A-Z0-9]{3}-[A-Z0-9]{3}\.$/
    );
    console.error.mockRestore();
  });

  it("CORE-6.44: a rebuild done but not shown never says it wasn't rebuilt; read again once, the Done line stays when that fails too", async () => {
    const element = await render();
    await generate(element);
    saveWeekOnServer.mockRejectedValueOnce({
      body: {
        message: DONE_UNSHOWN,
        exceptionType: "System.AuraHandledException"
      }
    });
    const reads = getInputs.mock.calls.length;
    getInputs.mockRejectedValueOnce({
      body: { message: "Disconnected or Canceled" }
    });
    jest.spyOn(console, "error").mockImplementation(() => {});
    action(element, "Rebuild").click();
    await settle(element);
    console.error.mockRestore();
    expect(getInputs.mock.calls.length).toBe(reads + 1);
    expect(q(element, '[data-id="build-error"]').textContent.trim()).toMatch(
      /^Done, but the screen couldn't show it yet\. Reload the page\./
    );
  });

  it("CORE-6.44: a rebuild done but not shown, read again, puts the cursor where a rebuilt one does", async () => {
    const element = await render();
    await generate(element);
    saveWeekOnServer.mockRejectedValueOnce({
      body: {
        message: DONE_UNSHOWN,
        exceptionType: "System.AuraHandledException"
      }
    });
    action(element, "Rebuild").click();
    await settle(element);
    expect(editorRoot(element).activeElement).toBe(buildMenu(element));
  });

  it("CORE-6.44: a rebuild done but not shown tells the other screens, and reads the versions, as a done one does", async () => {
    const element = await render();
    await generate(element);
    const told = [];
    element.addEventListener("scheduleschanged", (e) => told.push(e.detail));
    saveWeekOnServer.mockRejectedValueOnce({
      body: {
        message: DONE_UNSHOWN,
        exceptionType: "System.AuraHandledException"
      }
    });
    action(element, "Rebuild").click();
    await settle(element);
    expect(told).toHaveLength(1);
  });

  it("CORE-6.44: a rebuild kept with the save's own answer, read again, is a rebuilt one: said, and the other screens told", async () => {
    const element = await render();
    await generate(element);
    const told = [];
    element.addEventListener("scheduleschanged", (e) => told.push(e.detail));
    saveWeekOnServer.mockRejectedValueOnce({
      doneUnshown: true,
      cause: { body: { message: "Disconnected or Canceled" } },
      answer: { conflict: false, scheduleId: SCHEDULE, versionId: "v9" }
    });
    action(element, "Rebuild").click();
    await settle(element);
    expect(told).toHaveLength(1);
    expect(q(element, '[data-id="build-error"]')).toBeNull();
    expect(q(element, '[data-id="announce"]').textContent).toMatch(/placed/);
  });

  it("CORE-6.44: a rebuild kept with only its version in the answer offers Undo, the rest taken from the read again", async () => {
    const element = await render();
    await generate(element);
    saveWeekOnServer.mockRejectedValueOnce({
      doneUnshown: true,
      cause: { body: { message: "Disconnected or Canceled" } },
      answer: { versionId: "v9" }
    });
    action(element, "Rebuild").click();
    await settle(element);
    expect(q(element, '[data-id="build-error"]')).toBeNull();
    expect(q(element, '[data-id="started-over"]').textContent).toContain(
      "Rebuilt Week 1"
    );
  });

  /** The week as a read finds it, at this revision. */
  const readAt = (revision) => ({
    ...camp({ ...SMALL, scheduleId: SCHEDULE }),
    revision
  });

  [
    ["Rebuild", "Rebuilt Week 1"],
    ["StartOver", "Started Week 1 over"]
  ].forEach(([name, line]) => {
    it(`CORE-6.44: a ${name} kept, read again as it was saved, offers Undo of that revision`, async () => {
      const element = await render();
      await generate(element);
      getInputs.mockResolvedValue(readAt("as-saved"));
      saveWeekOnServer.mockRejectedValueOnce({
        doneUnshown: true,
        cause: { body: { message: "Disconnected or Canceled" } },
        answer: {
          scheduleId: SCHEDULE,
          revision: "as-saved",
          versionId: "v9"
        }
      });
      action(element, name).click();
      await settle(element);
      expect(q(element, '[data-id="build-error"]')).toBeNull();
      expect(q(element, '[data-id="started-over"]').textContent).toContain(
        line
      );
    });

    // Someone else wrote between the save and the read again: Undo would lay the old week over it.
    it(`CORE-6.44: a ${name} kept and then written over offers no Undo, and goes on from the week read again`, async () => {
      const element = await render();
      await generate(element);
      getInputs.mockResolvedValue(readAt("theirs"));
      saveWeekOnServer.mockRejectedValueOnce({
        doneUnshown: true,
        cause: { body: { message: "Disconnected or Canceled" } },
        answer: { scheduleId: SCHEDULE, revision: "mine", versionId: "v9" }
      });
      action(element, name).click();
      await settle(element);
      expect(q(element, '[data-id="build-error"]')).toBeNull();
      expect(q(element, '[data-id="started-over"]')).toBeNull();
      saveWeekOnServer.mockImplementationOnce(keeping(savedAnswer(2)));
      action(element, "TryAnother").click();
      await settle(element);
      expect(sent(2).revision).toBe("theirs");
    });
  });

  ["Rebuild", "TryAnother", "StartOver"].forEach((name) =>
    it(`CORE-6.43: a ${name} with no answer puts the cursor back on the Build menu, after the week is read again`, async () => {
      const element = await render();
      await generate(element);
      saveWeekOnServer.mockRejectedValueOnce({
        body: { message: "Disconnected or Canceled" }
      });
      getInputs.mockResolvedValue(readAt("as-was"));
      const reads = getInputs.mock.calls.length;
      jest.spyOn(console, "error").mockImplementation(() => {});
      // A browser drops the cursor from a menu held while its work runs; jsdom keeps it there.
      const away = document.createElement("button");
      document.body.appendChild(away);
      away.focus();
      document.body.removeChild(away);
      expect(editorRoot(element).activeElement).toBeNull();
      action(element, name).click();
      await settle(element);
      await flush();
      console.error.mockRestore();
      expect(getInputs.mock.calls.length).toBe(reads + 1);
      expect(editorRoot(element).activeElement).toBe(buildMenu(element));
    })
  );

  it("CORE-6.44: a Try another kept with a version in its answer offers no Undo: only Rebuild and Start over do", async () => {
    const element = await render();
    await generate(element);
    saveWeekOnServer.mockRejectedValueOnce({
      doneUnshown: true,
      cause: { body: { message: "Disconnected or Canceled" } },
      answer: { scheduleId: SCHEDULE, revision: "r2", versionId: "v9" }
    });
    action(element, "TryAnother").click();
    await settle(element);
    expect(q(element, '[data-id="build-error"]')).toBeNull();
    expect(q(element, '[data-id="started-over"]')).toBeNull();
  });

  it("CORE-6.44: a rebuild kept with no answer of its own keeps the Done line, so no Undo is taken as offered", async () => {
    const element = await render();
    await generate(element);
    saveWeekOnServer.mockRejectedValueOnce({
      doneUnshown: true,
      cause: { body: { message: "Disconnected or Canceled" } }
    });
    action(element, "Rebuild").click();
    await settle(element);
    expect(q(element, '[data-id="build-error"]').textContent.trim()).toMatch(
      /^Done, but the screen couldn't show it yet\. Reload the page\./
    );
  });

  it("CORE-6.25: a rebuild Salesforce's limit stopped says it wasn't rebuilt", async () => {
    const element = await render();
    await generate(element);
    saveWeekOnServer.mockRejectedValueOnce({
      body: {
        exceptionType: "System.LimitException",
        message: "Apex CPU time limit exceeded"
      }
    });
    jest.spyOn(console, "error").mockImplementation(() => {});
    action(element, "Rebuild").click();
    await settle(element);
    expect(q(element, '[data-id="build-error"]').textContent.trim()).toMatch(
      /^Week 1 wasn't rebuilt\. This camp is bigger than Salesforce/
    );
    console.error.mockRestore();
  });

  it("a week that can't be opened says which, in camp words", async () => {
    getInputs.mockRejectedValue({
      body: { message: "Script-thrown exception" }
    });
    jest.spyOn(console, "error").mockImplementation(() => {});
    const element = createElement("c-generated-schedule", {
      is: GeneratedSchedule
    });
    element.terms = terms;
    element.setup = SETUP;
    document.body.appendChild(element);
    await flush();
    expect(q(element, '[data-id="build-error"]').textContent.trim()).toMatch(
      /^Week 1 couldn't be opened\. Try again\. For support: [A-Z0-9]{3}-[A-Z0-9]{3}\.$/
    );
    console.error.mockRestore();
  });

  it("a build is said when it ends, from the screen's one live region", async () => {
    const element = await render();
    await generate(element);
    saveWeekOnServer.mockImplementationOnce(keeping(savedAnswer(2)));
    action(element, "TryAnother").click();
    await settle(element);
    await flush();
    expect(q(element, '[data-id="announce"]').textContent).toMatch(
      /^\s*Option 2\. \d+ of \d+ placed\.\s*$/
    );
    // One polite region on the screen: the editor's (Versions says things through it).
    expect(element.shadowRoot.querySelectorAll("[aria-live]")).toHaveLength(0);
    expect(findAll(element, "[aria-live]")).toHaveLength(1);
    const versions = await openVersions(element);
    expect(versions.shadowRoot.querySelector("[aria-live]")).toBeNull();
  });

  it("a week the engine can't build says so and saves nothing", async () => {
    const element = await render(camp({ ...SMALL, activities: [] }));
    q(element, '[data-id="generate"]').click();
    await settle(element);
    expect(q(element, '[data-id="build-error"]').textContent).toContain(
      "No activities are set up yet."
    );
    expect(saveWeekOnServer).not.toHaveBeenCalled();
  });

  it("a week that is gone from setup stops a build under way: nothing is saved for it", async () => {
    const element = await render(camp(BIG));
    q(element, '[data-id="generate"]').click();
    await flush();
    expect(q(element, '[data-id="busy"]')).not.toBeNull();
    // The season is read again without Week 1 (someone deleted it).
    getInputs.mockResolvedValue(camp(SMALL));
    element.setup = { ...SETUP, weeks: [{ Id: WEEK_2, Name: "Week 2" }] };
    let turns = 0;
    await until(() => turns++ >= 20);
    expect(saveWeekOnServer).not.toHaveBeenCalled();
    expect(q(element, '[data-id="busy"]')).toBeNull();
    expect(getInputs).toHaveBeenLastCalledWith({
      programId: PROGRAM,
      weekId: WEEK_2
    });
  });

  it("the season read again mid-build: the build finishes and saves, then the week is read again", async () => {
    const element = await render(camp(BIG));
    saveWeekOnServer.mockImplementationOnce(keeping(savedAnswer()));
    q(element, '[data-id="generate"]').click();
    await flush();
    getInputs.mockClear();
    getInputs.mockResolvedValue(camp({ ...BIG, scheduleId: SCHEDULE }));
    element.setup = { ...SETUP };
    await flush();
    // Still building; the read waits for it.
    expect(q(element, '[data-id="busy"]')).not.toBeNull();
    expect(getInputs).not.toHaveBeenCalled();
    await settle(element);
    expect(saveWeekOnServer).toHaveBeenCalledTimes(1);
    expect(getInputs).toHaveBeenCalledTimes(1);
  });

  // WEEK-6.16
  it("kept behind another screen, it reads its week on window focus only once shown again", async () => {
    const element = await render();
    await generate(element);
    const reads = getInputs.mock.calls.length;
    element.offScreen = true;
    window.dispatchEvent(new CustomEvent("focus"));
    window.dispatchEvent(new CustomEvent("focus"));
    await flush();
    expect(getInputs).toHaveBeenCalledTimes(reads);
    element.offScreen = false;
    await flush();
    expect(getInputs).toHaveBeenCalledTimes(reads + 1);
    // Shown and hidden again with no focus between: nothing to catch up on.
    element.offScreen = true;
    await flush();
    element.offScreen = false;
    await flush();
    expect(getInputs).toHaveBeenCalledTimes(reads + 1);
    window.dispatchEvent(new CustomEvent("focus"));
    await flush();
    expect(getInputs).toHaveBeenCalledTimes(reads + 2);
  });

  it("while a read of the week is out, nothing can be built over it", async () => {
    const element = await render();
    await generate(element);
    // Coming back to the window starts a read of the week (someone saved option 2)...
    let answerRead;
    getInputs.mockReturnValueOnce(
      new Promise((resolve) => {
        answerRead = resolve;
      })
    );
    window.dispatchEvent(new CustomEvent("focus"));
    await flush();
    // ...and a second focus while it is out asks for nothing more.
    window.dispatchEvent(new CustomEvent("focus"));
    await flush();
    expect(getInputs).toHaveBeenCalledTimes(2);
    ["Rebuild", "TryAnother", "StartOver"].forEach((name) =>
      expect(action(element, name).disabled).toBe(true)
    );
    expect(q(element, '[data-id^="build-Option:"]').disabled).toBe(true);
    answerRead(camp({ ...SMALL, scheduleId: SCHEDULE, option: 2 }));
    await flush();
    expect(action(element, "TryAnother").disabled).toBe(false);
    expect(optionShown(element)).toBe("2");
    // The next save goes from the week just read.
    saveWeekOnServer.mockImplementationOnce(keeping(savedAnswer(3)));
    action(element, "TryAnother").click();
    await settle(element);
    expect(sent(1).revision).toBe("2026-06-29:1");
    expect(sent(1).option).toBe(3);
  });

  it("an option that wasn't saved isn't shown or offered", async () => {
    const element = await render();
    await generate(element);
    saveWeekOnServer.mockRejectedValueOnce({
      body: { message: "Flagpole stays where it is set up." }
    });
    action(element, "TryAnother").click();
    await settle(element);
    expect(optionShown(element)).toBe("1");
    expect(optionValues(element)).toEqual(["1"]);

    // Try another saved (option 2), then picking 1 again is refused: Option goes back to 2.
    saveWeekOnServer.mockImplementationOnce(keeping(savedAnswer(2)));
    action(element, "TryAnother").click();
    await settle(element);
    saveWeekOnServer.mockRejectedValueOnce({
      body: { message: "Flagpole stays where it is set up." }
    });
    chooseOption(element, "1");
    await settle(element);
    expect(sent(3).option).toBe(1);
    expect(optionShown(element)).toBe("2");
  });

  it("a bunk away this week keeps its row: hatched, not counted to fill, not Open", async () => {
    // A saved week, nothing placed yet; Bunk 2 was marked away after the draft was made, so the
    // server sends its row but not the bunk.
    const inputs = camp({ ...SMALL, scheduleId: SCHEDULE });
    inputs.groups = inputs.groups.slice(0, 1);
    const element = await render(inputs);
    // Placed: only Bunk 1's six cells (three periods on two days) are to fill.
    expect(placedText(element)).toBe("0of 6 placed");
    // Every Bunk 2 cell but Flagpole (fixed, it stays) is hatched, Not at camp (the second
    // column).
    const bunk2 = cells(element).filter(
      (c) =>
        c.dataset.cell.startsWith("1-") &&
        !c.className.includes("cell_set-time")
    );
    expect(bunk2.length).toBeGreaterThan(0);
    bunk2.forEach((c) => {
      expect(c.className).toContain("cell_away");
      expect(c.querySelector(".cell-name").textContent).toBe("Not at camp");
    });
  });

  // CORE-6.2, GEN-9.7
  it("a gap no activity fits stays Open, with the engine's reason in the Why list", async () => {
    // Every activity takes two blocks; Period 3 (afternoon) is a one-block gap for Bunk 1.
    const inputs = camp({
      ...SMALL,
      activities: [{ name: "Hike", min: 0, max: 5, atOnce: 2, length: 2 }]
    });
    const element = await render(inputs);
    await generate(element);
    const open = cells(element).filter((c) =>
      c.className.includes("cell_open")
    );
    expect(open.length).toBeGreaterThan(0);
    // Nothing on the grid (wiki engine care plan Q18): each Open cell is a line, in its words.
    expectCleanGrid(element);
    expect(checks(element).measure.open.map((l) => l.text)).toEqual([
      "Bunk 1 · Monday · Period 3: No activity fits here",
      "Bunk 1 · Tuesday · Period 3: No activity fits here"
    ]);
    // Placed counts them as not filled.
    expect(placedText(element)).not.toMatch(/^(\d+)of \1 placed$/);
  });

  it("the engine's notes with no cell are in the Why list for the week it just built", async () => {
    const inputs = camp({
      ...SMALL,
      activities: [{ name: "Swim", min: 0, max: 5, atOnce: 2 }]
    });
    const atOnce = Object.keys(inputs.activities[0]).find((k) =>
      /GroupsAtOnce__c$/.test(k)
    );
    inputs.activities = inputs.activities.map((a) => ({
      ...a,
      [atOnce]: null
    }));
    const element = await render(inputs);
    await generate(element);
    expect(checks(element).measure.notes.map((l) => l.text)).toEqual([
      "Swim: Bunks at once is blank, so it counts as 1"
    ]);
  });

  // GEN-10.13, GEN-10.14 (Greg 2026-11-12): Rebuild builds fresh, as Generate builds the week on
  // its option, so with nothing changed it saves the same week, and says nothing about keeping.
  it("Rebuild builds the week as Generate did on its option, with no line about what it kept", async () => {
    const inputs = camp(SMALL);
    const element = await render(inputs);
    await generate(element);
    const first = sent(0).days.map((d) => d.rows);
    const notes = checks(element).measure.notes.map((l) => l.text);
    saveWeekOnServer.mockImplementationOnce(keeping(savedAnswer(2)));
    action(element, "Rebuild").click();
    await settle(element);
    expect(sent(1).action).toBe("Rebuild");
    expect(sent(1).option).toBe(sent(0).option);
    expect(sent(1).days.map((d) => d.rows)).toEqual(first);
    expect(checks(element).measure.notes.map((l) => l.text)).toEqual(notes);
  });

  // GEN-9.7
  it("the engine's reasons and notes are kept with the week: opened again, the Why list says the same", async () => {
    // Every activity takes two blocks (Period 3 is a gap none fits) and Hike's groups at once is
    // blank (a note with no cell).
    const spec = {
      ...SMALL,
      activities: [{ name: "Hike", min: 0, max: 5, atOnce: 2, length: 2 }]
    };
    const blankAtOnce = (inputs) => {
      const atOnce = Object.keys(inputs.activities[0]).find((k) =>
        /GroupsAtOnce__c$/.test(k)
      );
      inputs.activities = inputs.activities.map((a) => ({
        ...a,
        [atOnce]: null
      }));
      return inputs;
    };
    const element = await render(blankAtOnce(camp(spec)));
    await generate(element);
    const open = checks(element).measure.open.map((l) => l.text);
    const notes = checks(element).measure.notes.map((l) => l.text);
    expect(open).toContain("Bunk 1 · Monday · Period 3: No activity fits here");
    expect(notes).toEqual(["Hike: Bunks at once is blank, so it counts as 1"]);
    // Kept as codes and Ids, never sentences.
    const kept = sent().engineNotes;
    expect(typeof kept).toBe("string");
    expect(kept).not.toContain("No activity fits");

    // The same week opened later (another day, the draft and what was kept with it).
    const days = sent().days;
    const saved = blankAtOnce(camp({ ...spec, scheduleId: SCHEDULE }));
    saved.days = saved.days.map((day, i) => ({
      ...day,
      items: days[i].items.map((it) => ({ ...it, gone: false })),
      rows: days[i].rows
    }));
    saved.engine = { notes: kept };
    document.body.removeChild(element);
    const again = await render(saved);
    expect(checks(again).measure.open.map((l) => l.text)).toEqual(open);
    expect(checks(again).measure.notes.map((l) => l.text)).toEqual(notes);
  });

  // GEN-10.15: never shown as they are, and never dropped without a word.
  it("notes kept in a shape this screen doesn't know are never shown, and that is said", async () => {
    const saved = camp({ ...SMALL, scheduleId: SCHEDULE });
    saved.engine = { notes: '{"v":99,"open":[["<b>raw</b>"]]}' };
    const element = await render(saved);
    expect(checks(element).measure.notes.map((l) => l.text)).toEqual([
      "This week's reasons for how it was built couldn't be read."
    ]);
  });

  it("lists a cell that bends a rule, never on the grid, worked out again on load", async () => {
    // One activity with a weekly max of 1: never blank goes over the limit on the second day
    // (it never doubles up in a day: once a day is a limit, Greg 2026-10-25; a max of 0 is never
    // gone over, LOCK-4.12).
    const inputs = camp({
      ...SMALL,
      activities: [{ name: "Swim", min: 0, max: 1, atOnce: 2 }]
    });
    const element = await render(inputs);
    await generate(element);
    expectCleanGrid(element);
    const look = checks(element).measure.look.map((l) => l.text);
    expect(look.length).toBeGreaterThan(0);
    expect(look.some((w) => w.includes("Over its weekly limit"))).toBe(true);

    // The same week opened later lists the same.
    const days = sent().days;
    const saved = camp({
      ...SMALL,
      activities: [{ name: "Swim", min: 0, max: 1, atOnce: 2 }],
      scheduleId: SCHEDULE
    });
    saved.days = saved.days.map((day, i) => ({
      ...day,
      items: days[i].items.map((it) => ({ ...it, gone: false })),
      rows: days[i].rows
    }));
    document.body.removeChild(element);
    const again = await render(saved);
    expect(checks(again).measure.look.map((l) => l.text)).toEqual(look);
  });

  it("the counter's under row shows that activity; a line to look at takes the director to that bunk", async () => {
    // Swim owed three times in two days, at most once a day: under its goal.
    const inputs = camp({
      ...SMALL,
      activities: [
        { name: "Swim", min: 3, max: 3, atOnce: 2 },
        { name: "Art", min: 0, max: 5, atOnce: 2 }
      ]
    });
    const element = await render(inputs);
    await generate(element);
    await openCounter(element);
    const swim = checks(element).shadowRoot.querySelector(
      "button[data-activity]"
    );
    expect(swim.textContent.replace(/\s+/g, " ").trim()).toMatch(
      /^Swim \d+ short · \d+ Bunks?$/
    );
    swim.click();
    await flush();
    expect(
      q(element, '[data-view="activity"]').getAttribute("aria-pressed")
    ).toBe("true");
    expect(q(element, ".drill-name").textContent).toBe("Swim");
  });

  it("an activity closed this week is never counted under: the counter measures what the checks check", async () => {
    // Swim (three a week) is closed this week; Art has no goal or limit. Nothing is under or over.
    const inputs = camp({
      ...SMALL,
      activities: [
        { name: "Swim", min: 3, max: 3, atOnce: 2 },
        { name: "Art", min: 0, max: null, atOnce: 2 }
      ]
    });
    const swimId = inputs.activities[0].Id;
    inputs.weekExceptions = [
      nsRecord({ Id: "a0X000000000001AAA", Week__c: WEEK, Activity__c: swimId })
    ];
    const element = await render(inputs);
    await generate(element);
    await openCounter(element);
    const root = checks(element).shadowRoot;
    expect(root.querySelector(`button[data-activity="${swimId}"]`)).toBeNull();
    expect(root.querySelector('[data-id="under"]')).toBeNull();
    // What it couldn't fill is listed as Open, in the engine's words; nothing else is.
    expect(whyLines(element)).toEqual([
      "Bunk 1 · Monday · Period 2: Everything for Bunk 1 is taken then",
      "Bunk 1 · Monday · Period 3: Everything for Bunk 1 is taken then",
      "Bunk 2 · Monday · Period 2: Everything for Bunk 2 is taken then",
      "Bunk 1 · Tuesday · Period 2: Everything for Bunk 1 is taken then",
      "Bunk 1 · Tuesday · Period 3: Everything for Bunk 1 is taken then",
      "Bunk 2 · Tuesday · Period 2: Everything for Bunk 2 is taken then"
    ]);
  });

  it("cells can be reached from the keyboard and changed by hand, never through a whole-week save", async () => {
    const element = await render();
    await generate(element);
    const frame = grid(element).shadowRoot.querySelector(
      '[data-id="schedule-grid"]'
    );
    expect(frame.getAttribute("role")).toBe("grid");
    const all = cells(element);
    expect(all.filter((c) => c.getAttribute("tabindex") === "0")).toHaveLength(
      1
    );
    // An activity can be changed by hand (the editor's grid), and so can Flagpole (Greg,
    // 2026-10-26), but only as a hand edit, never through a whole-week save.
    const swim = all.find(
      (c) => c.querySelector(".cell-name").textContent === "Swim"
    );
    expect(swim.getAttribute("aria-readonly")).toBeNull();
    const flagpole = all.find(
      (c) => c.querySelector(".cell-name").textContent === "Flagpole"
    );
    expect(flagpole.getAttribute("aria-readonly")).toBeNull();
    const before = sent().days;
    flagpole.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Delete", bubbles: true })
    );
    await flush();
    expect(saveWeekOnServer).toHaveBeenCalledTimes(1);
    expect(sent().days).toBe(before);
  });

  it("names every program's week in the camp's own words", async () => {
    const element = await render();
    expect(q(element, '[data-id="week"]').label).toBe("Week");
    await generate(element);
    expect(
      qa(element, ".view-button").map((b) => b.textContent.trim())
    ).toEqual(["Daily", "Bunk", "Activity"]);
    // The quiet line under the grid names the hatch (a bunk away part of the day).
    expect(
      q(element, '[data-id="edit-grid"]').shadowRoot.querySelector(
        '[data-id="legend"]'
      ).textContent
    ).toContain("not at camp");
  });

  describe("a short build, and Start over", () => {
    it("shows a moving bar with no number for a build too short to report, and its own words for Start over", async () => {
      const element = await render();
      let answer;
      saveWeekOnServer.mockReturnValueOnce(
        new Promise((resolve) => {
          answer = resolve;
        })
      );
      q(element, '[data-id="generate"]').click();
      await until(() => saveWeekOnServer.mock.calls.length > 0);
      const bar = q(element, '[role="progressbar"]');
      expect(bar.className).toContain("progress_moving");
      expect(bar.getAttribute("aria-valuenow")).toBeNull();
      answer(savedAnswer());
      await settle(element);

      saveWeekOnServer.mockReturnValueOnce(
        new Promise((resolve) => {
          answer = resolve;
        })
      );
      action(element, "StartOver").click();
      await flush();
      expect(q(element, '[data-id="busy"]').textContent).toContain(
        "Starting over…"
      );
      expect(q(element, '[data-id="busy"]').textContent).not.toContain(
        "Generating"
      );
      // Start over builds nothing: nothing to stop.
      expect(q(element, '[data-id="stop-build"]')).toBeNull();
      expect(q(element, '[data-id="announce"]').textContent).toContain(
        "Starting over…"
      );
      answer(savedAnswer(2));
      await settle(element);
    });

    it("a long build's bar reaches 100 before the save", async () => {
      const element = await render(camp(BIG));
      let answer;
      saveWeekOnServer.mockReturnValueOnce(
        new Promise((resolve) => {
          answer = resolve;
        })
      );
      q(element, '[data-id="generate"]').click();
      await until(() => saveWeekOnServer.mock.calls.length > 0);
      expect(
        q(element, '[role="progressbar"]').getAttribute("aria-valuenow")
      ).toBe("100");
      answer(savedAnswer());
      await settle(element);
    });
  });

  describe("conflicts stay until the director answers them", () => {
    it("the season read again mid-build, then a conflict: the box stays, with focus on Reload", async () => {
      const element = await render(camp(BIG));
      saveWeekOnServer.mockResolvedValueOnce({
        conflict: true,
        message: CONFLICT_SENTENCE
      });
      q(element, '[data-id="generate"]').click();
      await flush();
      element.setup = { ...SETUP };
      await settle(element);
      expect(q(element, '[data-id="conflict"]')).not.toBeNull();
      expect(element.shadowRoot.activeElement).toBe(
        q(element, '[data-id="reload"]')
      );
      // No read was made behind the box.
      expect(getInputs).toHaveBeenCalledTimes(1);
    });

    it("the season read again while the box shows: the box stays", async () => {
      const element = await render();
      saveWeekOnServer.mockResolvedValueOnce({
        conflict: true,
        message: CONFLICT_SENTENCE
      });
      q(element, '[data-id="generate"]').click();
      await settle(element);
      element.setup = { ...SETUP };
      await flush();
      window.dispatchEvent(new CustomEvent("focus"));
      await flush();
      expect(q(element, '[data-id="conflict"]')).not.toBeNull();
      expect(getInputs).toHaveBeenCalledTimes(1);
    });

    it("the conflict is read out once, by its alert box", async () => {
      const element = await render();
      saveWeekOnServer.mockResolvedValueOnce({
        conflict: true,
        message: CONFLICT_SENTENCE
      });
      q(element, '[data-id="generate"]').click();
      await settle(element);
      expect(q(element, '[data-id="announce"]').textContent).not.toContain(
        "Someone else"
      );
    });

    it("an already generated week: every action waits for Reload", async () => {
      const element = await render();
      await generate(element);
      saveWeekOnServer.mockResolvedValueOnce({
        conflict: true,
        message: CONFLICT_SENTENCE
      });
      action(element, "TryAnother").click();
      await settle(element);
      ["Rebuild", "TryAnother", "StartOver"].forEach((name) =>
        expect(action(element, name).disabled).toBe(true)
      );
    });

    it("Reload holds the actions until the week is read, then puts focus on Build", async () => {
      const element = await render();
      await generate(element);
      saveWeekOnServer.mockResolvedValueOnce({
        conflict: true,
        message: CONFLICT_SENTENCE
      });
      action(element, "TryAnother").click();
      await settle(element);
      let answerRead;
      getInputs.mockReturnValueOnce(
        new Promise((resolve) => {
          answerRead = resolve;
        })
      );
      q(element, '[data-id="reload"]').click();
      await flush();
      expect(q(element, '[data-id="conflict"]')).toBeNull();
      expect(action(element, "TryAnother").disabled).toBe(true);
      answerRead(camp({ ...SMALL, scheduleId: SCHEDULE, option: 3 }));
      await flush();
      expect(action(element, "TryAnother").disabled).toBe(false);
      expect(editorRoot(element).activeElement).toBe(buildMenu(element));
      expect(q(element, '[data-id="announce"]').textContent).toContain(
        "Week 1 as saved now."
      );
      // Every option up to the one saved can be brought back.
      expect(optionValues(element)).toEqual(["1", "2", "3"]);
    });
  });

  describe("reads and builds that overlap", () => {
    it("a read that failed, then one that works: its error goes", async () => {
      const element = await render();
      await generate(element);
      getInputs.mockRejectedValueOnce({
        body: { message: "Network went away." }
      });
      window.dispatchEvent(new CustomEvent("focus"));
      await flush();
      expect(q(element, '[data-id="build-error"]').textContent).toContain(
        "Network went away."
      );
      getInputs.mockResolvedValueOnce(camp({ ...SMALL, scheduleId: SCHEDULE }));
      window.dispatchEvent(new CustomEvent("focus"));
      await flush();
      expect(q(element, '[data-id="build-error"]')).toBeNull();
    });

    it("a refused save's sentence stays when the week is read again after it", async () => {
      const element = await render();
      await generate(element);
      // The page reads the season the first Generate asked for: the screen's own, no read.
      element.setup = { ...SETUP };
      await flush();
      // The save is held, so the season is read again while Try another is still under way.
      let refuse;
      saveWeekOnServer.mockReturnValueOnce(
        new Promise((resolve, reject) => {
          refuse = reject;
        })
      );
      action(element, "TryAnother").click();
      await until(() => saveWeekOnServer.mock.calls.length === 2);
      const reads = getInputs.mock.calls.length;
      getInputs.mockResolvedValueOnce(camp({ ...SMALL, scheduleId: SCHEDULE }));
      element.setup = { ...SETUP };
      await flush();
      // The week is read once the build is over, not over it.
      expect(getInputs).toHaveBeenCalledTimes(reads);
      refuse({ body: { message: "Flagpole stays where it is set up." } });
      await settle(element);
      await flush();
      expect(getInputs).toHaveBeenCalledTimes(reads + 1);
      expect(q(element, '[data-id="build-error"]').textContent).toContain(
        "Flagpole stays where it is set up."
      );
    });

    it("a read that failed, then a refused save: the save's sentence outlasts the next read", async () => {
      const element = await render();
      await generate(element);
      getInputs.mockRejectedValueOnce({
        body: { message: "Network went away." }
      });
      window.dispatchEvent(new CustomEvent("focus"));
      await flush();
      saveWeekOnServer.mockRejectedValueOnce({
        body: { message: "Flagpole stays where it is set up." }
      });
      action(element, "TryAnother").click();
      await settle(element);
      getInputs.mockResolvedValueOnce(camp({ ...SMALL, scheduleId: SCHEDULE }));
      window.dispatchEvent(new CustomEvent("focus"));
      await flush();
      expect(q(element, '[data-id="build-error"]').textContent).toContain(
        "Flagpole stays where it is set up."
      );
    });

    it("another season chosen mid-build: the build stops and nothing is saved", async () => {
      const element = await render(camp(BIG));
      q(element, '[data-id="generate"]').click();
      await flush();
      // The page clears setup first while it reads the new season.
      element.setup = null;
      let turns = 0;
      await until(() => turns++ >= 20);
      expect(saveWeekOnServer).not.toHaveBeenCalled();
      expect(q(element, '[data-id="busy"]')).toBeNull();
    });

    it("coming back to the window mid-build doesn't stop it or read over it", async () => {
      const element = await render(camp(BIG));
      saveWeekOnServer.mockImplementationOnce(keeping(savedAnswer()));
      q(element, '[data-id="generate"]').click();
      await flush();
      window.dispatchEvent(new CustomEvent("focus"));
      await settle(element);
      expect(saveWeekOnServer).toHaveBeenCalledTimes(1);
      expect(getInputs).toHaveBeenCalledTimes(1);
      expect(grid(element)).not.toBeNull();
    });

    it("leaving the page mid-save: the answer changes nothing", async () => {
      const element = await render();
      let answer;
      saveWeekOnServer.mockReturnValueOnce(
        new Promise((resolve) => {
          answer = resolve;
        })
      );
      q(element, '[data-id="generate"]').click();
      await until(() => saveWeekOnServer.mock.calls.length > 0);
      document.body.removeChild(element);
      answer(savedAnswer());
      await flush();
      document.body.appendChild(element);
      await flush();
      expect(q(element, '[data-id="generate"]')).not.toBeNull();
      expect(grid(element)).toBeNull();
    });

    it("a second click while building builds once", async () => {
      const element = await render(camp(BIG));
      saveWeekOnServer.mockImplementation(keeping(savedAnswer()));
      q(element, '[data-id="generate"]').click();
      q(element, '[data-id="generate"]').click();
      await settle(element);
      expect(saveWeekOnServer).toHaveBeenCalledTimes(1);
    });

    it("the week picker waits while building", async () => {
      const element = await render(camp(BIG));
      saveWeekOnServer.mockImplementationOnce(keeping(savedAnswer()));
      q(element, '[data-id="generate"]').click();
      await flush();
      expect(q(element, '[data-id="week"]').disabled).toBe(true);
      await settle(element);
      expect(q(element, '[data-id="week"]').disabled).toBe(false);
    });

    it("opens on the week the Schedules doorway names, as the week picker would (wiki decision 61)", async () => {
      const element = await render();
      getInputs.mockClear();
      expect(element.openWeek(WEEK_2)).toBe(true);
      await flush();
      expect(q(element, '[data-id="week"]').value).toBe(WEEK_2);
      expect(getInputs).toHaveBeenLastCalledWith({
        programId: PROGRAM,
        weekId: WEEK_2
      });
      // The week already shown: nothing read again. A week not in the season: nothing changes.
      getInputs.mockClear();
      expect(element.openWeek(WEEK_2)).toBe(true);
      expect(element.openWeek("a0W00000000000XAAA")).toBe(false);
      await flush();
      expect(getInputs).not.toHaveBeenCalled();
      expect(q(element, '[data-id="week"]').value).toBe(WEEK_2);
    });

    it("while building, the doorway leaves the week shown, as the waiting picker does", async () => {
      const element = await render(camp(BIG));
      const told = [];
      element.addEventListener("weekstate", (e) => told.push(e.detail));
      saveWeekOnServer.mockImplementationOnce(keeping(savedAnswer()));
      q(element, '[data-id="generate"]').click();
      await flush();
      // The page hears the picker waits, so the doorway holds this screen's other weeks.
      expect(told[told.length - 1]).toMatchObject({
        weekId: WEEK,
        locked: true
      });
      expect(element.openWeek(WEEK_2)).toBe(false);
      expect(q(element, '[data-id="week"]').value).toBe(WEEK);
      await settle(element);
      expect(saveWeekOnServer).toHaveBeenCalledTimes(1);
      expect(told[told.length - 1]).toMatchObject({
        weekId: WEEK,
        locked: false
      });
    });
  });

  describe("focus and keys", () => {
    it("a line about the second block of a two-block cell takes focus to that cell", async () => {
      // Saved: both bunks hike Monday Periods 1-2, one bunk at a time: each cell overlaps.
      const inputs = camp({
        ...SMALL,
        scheduleId: SCHEDULE,
        activities: [{ name: "Hike", min: 0, max: 5, atOnce: 1, length: 2 }]
      });
      const hike = {
        kind: "A",
        id: inputs.activities[0].Id,
        name: "Hike",
        gone: false
      };
      inputs.days[0] = {
        ...inputs.days[0],
        items: [...inputs.days[0].items, hike],
        rows: ["1,2,^,", "1,2,^,"]
      };
      const element = await render(inputs);
      await openCounter(element);
      const line = [
        ...checks(element).shadowRoot.querySelectorAll(".look-row")
      ].find((b) =>
        b.textContent.trim().startsWith("Bunk 2 · Monday · Period 2")
      );
      expect(line).toBeTruthy();
      line.click();
      await flush();
      // Group View, Bunk 2: Monday's Hike cell starts in Period 1 (row 1).
      expect(grid(element).shadowRoot.activeElement.dataset.cell).toBe("0-1");
    });

    it("after the first Generate, focus is on Build; after one the engine can't build, on Generate", async () => {
      const element = await render();
      await generate(element);
      expect(editorRoot(element).activeElement).toBe(buildMenu(element));

      document.body.removeChild(element);
      const none = await render(camp({ ...SMALL, activities: [] }));
      // The test's stand-in for Salesforce's button can't hold focus: see that it is asked to.
      const button = q(none, '[data-id="generate"]');
      button.focus = jest.fn();
      button.click();
      await settle(none);
      expect(button.focus).toHaveBeenCalled();
    });
  });
});
