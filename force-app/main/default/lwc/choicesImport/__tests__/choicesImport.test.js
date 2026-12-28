// Bring in choices, the screen (electives slice E6; docs/adr/0017): the start, the three cards,
// the refusal, a final run, and the save. Names are made up (docs/samples/choices/names.json).
import { createElement } from "lwc";
import ChoicesImport from "c/choicesImport";
import choicesSetup from "@salesforce/apex/ChoicesImportController.choicesSetup";
import checkChoices from "@salesforce/apex/ChoicesImportController.checkChoices";
import bringInChoices from "@salesforce/apex/ChoicesImportController.bringInChoices";
import { buildTerms } from "c/terms";
import { nsRecord } from "test-support/namespace";
import { flush } from "test-support/flush";
import { countDaysFrom } from "c/dayNames";

const SETUP = {
  season: { Id: "se1", Name: "Summer 2027", Camp__c: "ca1" },
  weeks: [
    { Id: "w1", Name: "Week 1" },
    { Id: "w2", Name: "Week 2" }
  ],
  programs: [
    {
      program: { Id: "p1", Name: "Main" },
      timeBlocks: [],
      divisions: [
        {
          division: { Id: "d1", Name: "Juniors" },
          groups: [
            { Id: "g1", Name: "Aspen" },
            { Id: "g2", Name: "Willow" },
            { Id: "g3", Name: "Oak" }
          ]
        }
      ]
    }
  ],
  activities: [
    { Id: "a1", Name: "Archery" },
    { Id: "a2", Name: "Drama" },
    { Id: "a3", Name: "Pottery" }
  ],
  schedules: [
    {
      Id: "c1",
      Program__c: "p1",
      Week__c: "w1",
      Status__c: "Draft",
      Origin__c: "Manual"
    },
    {
      Id: "c9",
      Program__c: "p1",
      Week__c: "w1",
      Status__c: "Version",
      Origin__c: "Manual"
    }
  ],
  labels: []
};
const SITUATION = {
  sets: [{ id: "e1", name: "Chugim", activityIds: ["a1", "a2"] }],
  runs: [],
  answers: []
};
const SHEET = [
  "Camper ID,Child's name,Cabin,Chug choice 1,Chug choice 2,Comments",
  "1001,Maya Fernwood,Aspen,Archery,Drama,",
  "1002,Eli Marblecrest,Aspen,Pottery Wheel,Archery,Prefers mornings",
  '1036,Ruby Pebblestone,Pine,"Archery, Drama, Pottery",,'
].join("\n");
const SAME_NAME = [
  "Name,Cabin,#1,#2",
  "Noa Oakhollow,Willow,Drama,Pottery",
  "Noa Oakhollow,Oak,Archery,Drama"
].join("\n");
const CHECK = {
  runId: null,
  runName: null,
  runRevision: null,
  isFinal: false,
  known: 0,
  added: 3,
  handChanged: [],
  differs: [],
  renamed: [],
  notOnSheet: 0
};

function file(name, text) {
  const bytes = Buffer.from(text, "utf8");
  return {
    name,
    text: () => Promise.resolve(text),
    arrayBuffer: () =>
      Promise.resolve(
        bytes.buffer.slice(
          bytes.byteOffset,
          bytes.byteOffset + bytes.byteLength
        )
      )
  };
}

const $ = (element, selector) => element.shadowRoot.querySelector(selector);
const $$ = (element, selector) => [
  ...element.shadowRoot.querySelectorAll(selector)
];

async function render(situation = SITUATION, setup = SETUP) {
  choicesSetup.mockResolvedValue(situation);
  const element = createElement("c-choices-import", {
    is: ChoicesImport
  });
  element.terms = buildTerms([
    { term: "Group", singular: "Bunk", plural: "Bunks", isCustom: true },
    {
      term: "ElectiveSet",
      singular: "Elective set",
      plural: "Elective sets",
      isCustom: false
    }
  ]);
  element.setup = nsRecord(setup);
  document.body.appendChild(element);
  await flush();
  return element;
}

async function choose(element, name, text) {
  const input = $(element, 'input[data-id="file"]');
  Object.defineProperty(input, "files", {
    value: [file(name, text)],
    configurable: true
  });
  input.dispatchEvent(new CustomEvent("change"));
  await flush();
}

async function click(element, selector) {
  $(element, selector).click();
  await flush();
}

describe("c-choices-import", () => {
  beforeEach(() => {
    checkChoices.mockResolvedValue(CHECK);
    bringInChoices.mockResolvedValue({
      runId: "r1",
      runName: "Chugim · Week 1",
      campers: 3,
      added: 3,
      handKept: 0,
      activitiesAdded: 0
    });
  });

  afterEach(() => {
    while (document.body.firstChild)
      document.body.removeChild(document.body.firstChild);
    jest.clearAllMocks();
  });

  it("starts from the elective set and week, with the file to drop, and asks nothing about the schedule when there is one", async () => {
    const element = await render();
    expect(choicesSetup).toHaveBeenCalledWith({ seasonId: "se1" });
    expect($(element, '[data-id="set"]').value).toBe("e1");
    expect($(element, '[data-id="week"]').value).toBe("w1");
    expect($(element, '[data-id="schedule"]')).toBeNull();
    expect($(element, '[data-id="drop"]').textContent).toContain(
      "Drop the choices sheet here"
    );
    await expect(element).toBeAccessible();
  });

  // CORE-6.39
  it("CORE-6.39: a read for the season left that fails after the next season's read worked shows no refusal over it", async () => {
    const element = await render();
    let fail;
    choicesSetup.mockReturnValueOnce(
      new Promise((resolve, reject) => {
        fail = reject;
      })
    );
    element.setup = nsRecord({
      ...SETUP,
      season: { ...SETUP.season, Id: "se2" }
    });
    await flush();
    choicesSetup.mockResolvedValueOnce(SITUATION);
    element.setup = nsRecord({
      ...SETUP,
      season: { ...SETUP.season, Id: "se3" }
    });
    await flush();
    fail({ body: { message: "Offline." } });
    await flush();
    expect($(element, '[data-id="set"]').value).toBe("e1");
    expect($(element, '[data-id="error"]')).toBeNull();
  });

  it("CORE-6.39: an older answer for a season never replaces a newer one for the same season", async () => {
    const element = await render();
    const season = (Id) =>
      nsRecord({ ...SETUP, season: { ...SETUP.season, Id } });
    // Season 2, then back to season 1: that read is slow. Season 2 and season 1 once more: fast.
    choicesSetup.mockResolvedValueOnce(SITUATION);
    element.setup = season("se2");
    await flush();
    let older;
    choicesSetup.mockReturnValueOnce(
      new Promise((resolve) => {
        older = resolve;
      })
    );
    element.setup = season("se1");
    await flush();
    choicesSetup.mockResolvedValueOnce(SITUATION);
    element.setup = season("se2");
    await flush();
    choicesSetup.mockResolvedValueOnce(SITUATION);
    element.setup = season("se1");
    await flush();
    expect($(element, '[data-id="set"]').value).toBe("e1");
    older({
      ...SITUATION,
      sets: [{ id: "eOld", name: "Old", activityIds: [] }]
    });
    await flush();
    expect($(element, '[data-id="set"]').value).toBe("e1");
  });

  const otherSeason = () =>
    nsRecord({ ...SETUP, season: { ...SETUP.season, Id: "se2" } });

  it("CORE-6.39: while another season is read, the last one's sets and drop place are off, and nothing can be dropped on them", async () => {
    const element = await render();
    expect($(element, '[data-id="drop"]')).not.toBeNull();
    choicesSetup.mockReturnValueOnce(new Promise(() => {}));
    element.setup = otherSeason();
    await flush();
    expect($(element, '[data-id="drop"]')).toBeNull();
    expect($(element, '[data-id="set"]')).toBeNull();
  });

  it("CORE-6.39: a file being read when another season opens is not taken into it", async () => {
    const element = await render();
    let finish;
    const slowFile = {
      ...file("chugim-week1.csv", SHEET),
      arrayBuffer: () =>
        new Promise((resolve) => {
          finish = () => resolve(new ArrayBuffer(4));
        })
    };
    const input = $(element, 'input[data-id="file"]');
    Object.defineProperty(input, "files", {
      value: [slowFile],
      configurable: true
    });
    input.dispatchEvent(new CustomEvent("change"));
    await flush();
    choicesSetup.mockResolvedValueOnce(SITUATION);
    element.setup = otherSeason();
    await flush();
    finish();
    await flush();
    expect($(element, '[data-card="1"]')).toBeNull();
    expect($(element, '[data-id="drop"]')).not.toBeNull();
  });

  it("CORE-6.39: a count asked for before another season opened is not shown in it", async () => {
    const element = await render();
    await choose(element, "chugim-week1.csv", SHEET);
    await click(element, '[data-id="primary"]');
    await click(element, '[data-settle="potterywheel"] [data-answer="leave"]');
    let answer;
    checkChoices.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      })
    );
    await click(element, '[data-id="primary"]');
    choicesSetup.mockResolvedValueOnce(SITUATION);
    element.setup = otherSeason();
    await flush();
    answer(CHECK);
    await flush();
    expect($(element, '[data-card="3"]')).toBeNull();
    expect($(element, '[data-id="drop"]')).not.toBeNull();
  });

  // A sheet whose two campers of one name each ask "which camper?", taken to card 3.
  const TWO_ASKED = {
    ...CHECK,
    added: 0,
    whichCamper: [0, 1].map((index) => ({
      index,
      row: index + 2,
      choices: [{ id: "c7", label: "Noa Oakhollow, Willow" }]
    }))
  };
  async function countingAgain() {
    checkChoices.mockResolvedValue(TWO_ASKED);
    const element = await render();
    await choose(element, "same.csv", SAME_NAME);
    await click(element, '[data-id="primary"]');
    await click(element, '[data-apart="apart-0"] [data-answer="different"]');
    await click(element, '[data-id="primary"]');
    let answer;
    let fail;
    checkChoices.mockReturnValueOnce(
      new Promise((resolve, reject) => {
        answer = resolve;
        fail = reject;
      })
    );
    $(element, "[data-which] lightning-combobox").dispatchEvent(
      new CustomEvent("change", { detail: { value: "c7" } })
    );
    await flush();
    return { element, answer, fail };
  }

  it("CORE-6.39: a count asked again that fails after another season opened shows no refusal over it", async () => {
    const { element, fail } = await countingAgain();
    choicesSetup.mockResolvedValueOnce(SITUATION);
    element.setup = otherSeason();
    await flush();
    fail({ body: { message: "Offline." } });
    await flush();
    expect($(element, '[data-id="error"]')).toBeNull();
    // The next season's file is counted and can be imported.
    checkChoices.mockResolvedValue(CHECK);
    await choose(element, "chugim-week1.csv", SHEET);
    await click(element, '[data-id="primary"]');
    await click(element, '[data-settle="potterywheel"] [data-answer="leave"]');
    await click(element, '[data-id="primary"]');
    expect($(element, '[data-id="primary"]').disabled).toBe(false);
  });

  it("CORE-6.39: a count asked again never replaces the one asked for after going back", async () => {
    const { element, answer } = await countingAgain();
    checkChoices.mockResolvedValue({ ...CHECK, added: 0, known: 2 });
    await click(element, '[data-id="back"]');
    await click(element, '[data-id="forward"]');
    const count = () => $(element, '[data-line="count"]').textContent;
    expect(count()).toContain("2 already here");
    answer({ ...CHECK, known: 1, added: 1 });
    await flush();
    expect(count()).toContain("2 already here");
  });

  describe("CORE-6.39: an import answered after another season opened", () => {
    async function importing() {
      const element = await render();
      await choose(element, "chugim-week1.csv", SHEET);
      await click(element, '[data-id="primary"]');
      await click(
        element,
        '[data-settle="potterywheel"] [data-answer="leave"]'
      );
      await click(element, '[data-id="primary"]');
      let answer;
      let fail;
      bringInChoices.mockReturnValueOnce(
        new Promise((resolve, reject) => {
          answer = resolve;
          fail = reject;
        })
      );
      const told = [];
      element.addEventListener("saving", (event) => told.push(event.detail));
      await click(element, '[data-id="primary"]');
      choicesSetup.mockResolvedValue(SITUATION);
      element.setup = otherSeason();
      await flush();
      return { element, answer, fail, told };
    }

    it("done: its summary isn't put on the next season", async () => {
      const { element, answer, told } = await importing();
      // The page holds its pickers for it, and says it if this screen goes.
      expect(told).toHaveLength(1);
      expect(told[0].done({ campers: 3, added: 3 })).toContain("3");
      answer({ runId: "r1", runName: "x", campers: 3, added: 3 });
      await flush();
      expect($(element, '[data-id="done"]')).toBeNull();
      expect($(element, '[data-id="drop"]')).not.toBeNull();
    });

    it("refused: told, with the next season's start as it was", async () => {
      const { element, fail } = await importing();
      fail({ body: { message: "Offline." } });
      await flush();
      expect($(element, '[data-id="error"]').textContent).toContain(
        "Nothing was imported. Offline."
      );
      expect($(element, '[data-id="drop"]')).not.toBeNull();
    });
  });

  it("opened from Elective seats, starts on its set, week and schedule (slice E11)", async () => {
    choicesSetup.mockResolvedValue({
      ...SITUATION,
      sets: [
        { id: "e1", name: "Chugim", activityIds: ["a1", "a2"] },
        { id: "e2", name: "Bechirot", activityIds: ["a3"] }
      ]
    });
    const element = createElement("c-choices-import", {
      is: ChoicesImport
    });
    element.terms = buildTerms([]);
    element.setup = nsRecord({
      ...SETUP,
      schedules: [
        ...SETUP.schedules,
        {
          Id: "c2",
          Program__c: "p1",
          Week__c: "w2",
          Status__c: "Draft",
          Origin__c: "Manual"
        }
      ]
    });
    element.opening = { setId: "e2", weekId: "w2", scheduleId: "c2" };
    document.body.appendChild(element);
    await flush();
    expect($(element, '[data-id="set"]').value).toBe("e2");
    expect($(element, '[data-id="week"]').value).toBe("w2");
    // Week 2 has its own schedule, so the sheet can be dropped there.
    expect($(element, '[data-id="drop"]')).not.toBeNull();
  });

  // ELECT-2.5 (Greg 2026-11-12): with no current schedule, the one thing to do.
  it("says when there are no elective sets, or no schedule that week", async () => {
    const none = await render({ sets: [], runs: [], answers: [] });
    expect($(none, '[data-id="no-sets"]').title).toBe("No elective sets yet");
    document.body.removeChild(none);
    const element = await render();
    const week = $(element, '[data-id="week"]');
    week.dispatchEvent(new CustomEvent("change", { detail: { value: "w2" } }));
    await flush();
    expect($(element, '[data-id="no-schedule"]').title).toBe(
      "Build Week 2 first."
    );
    expect($(element, '[data-id="drop"]')).toBeNull();
  });

  // WEEK-6.7: a schedule started on another screen while this one shows a week without one.
  it("WEEK-6.7: a week's schedule started elsewhere is offered once the season is read again", async () => {
    const element = await render();
    const week = $(element, '[data-id="week"]');
    week.dispatchEvent(new CustomEvent("change", { detail: { value: "w2" } }));
    await flush();
    expect($(element, '[data-id="no-schedule"]')).not.toBeNull();
    element.setup = nsRecord({
      ...SETUP,
      schedules: [
        ...SETUP.schedules,
        {
          Id: "c2",
          Program__c: "p1",
          Week__c: "w2",
          Status__c: "Draft",
          Origin__c: "Manual"
        }
      ]
    });
    await flush();
    expect($(element, '[data-id="no-schedule"]')).toBeNull();
    expect($(element, '[data-id="drop"]')).not.toBeNull();
  });

  // ELECT-2.5 (Greg 2026-11-12): a saved version, last year's imported one included, is never the
  // week's schedule: it is not offered, and the screen says to restore it or build the week.
  it("never takes choices against a saved version, last year's imported one included", async () => {
    choicesSetup.mockResolvedValue(SITUATION);
    const element = createElement("c-choices-import", {
      is: ChoicesImport
    });
    element.terms = buildTerms([]);
    element.setup = nsRecord({
      ...SETUP,
      schedules: [
        ...SETUP.schedules,
        {
          Id: "v2",
          Program__c: "p1",
          Week__c: "w2",
          Status__c: "Version",
          Origin__c: "Imported"
        }
      ]
    });
    element.opening = { setId: "e1", weekId: "w2", scheduleId: "v2" };
    document.body.appendChild(element);
    await flush();
    expect($(element, '[data-id="week"]').value).toBe("w2");
    expect($(element, '[data-id="no-schedule"]').title).toBe(
      "Restore a saved version or build Week 2 first."
    );
    expect($(element, '[data-id="drop"]')).toBeNull();
  });

  // ELECT-2.5: opened on one program's schedule, another program's saved version of the week
  // doesn't send the director to restore one: this program's week has none.
  it("with two programs, only the opened program's saved version is offered to restore", async () => {
    choicesSetup.mockResolvedValue(SITUATION);
    const element = createElement("c-choices-import", {
      is: ChoicesImport
    });
    element.terms = buildTerms([]);
    element.setup = nsRecord({
      ...SETUP,
      programs: [
        ...SETUP.programs,
        { program: { Id: "p2", Name: "Teens" }, timeBlocks: [], divisions: [] }
      ],
      schedules: [
        ...SETUP.schedules,
        {
          Id: "v2",
          Program__c: "p2",
          Week__c: "w2",
          Status__c: "Version",
          Origin__c: "Manual"
        }
      ]
    });
    element.opening = { setId: "e1", weekId: "w2", scheduleId: "c1" };
    document.body.appendChild(element);
    await flush();
    expect($(element, '[data-id="no-schedule"]').title).toBe(
      "Build Week 2 first."
    );
  });

  it("card 1 draws the sheet with its reading and reads two campers back; card 2 settles names; card 3 counts and brings in", async () => {
    const element = await render();
    await choose(element, "chugim-week1.csv", SHEET);

    // 1 of 3
    expect($(element, '[data-id="step"]').textContent).toBe("1 of 3");
    expect($(element, '[data-id="file-name"]').textContent).toBe(
      "chugim-week1.csv"
    );
    expect($(element, '[data-id="shape"]').textContent).toContain(
      "One ranked list"
    );
    expect($$(element, "[data-tag]").map((s) => s.textContent)).toEqual([
      "Camper #",
      "Name",
      "Bunk",
      "1st",
      "2nd",
      "Comment"
    ]);
    const readbacks = $$(element, "[data-readback]");
    expect(readbacks).toHaveLength(2);
    expect(readbacks[0].textContent).toContain("Maya Fernwood");
    expect(readbacks[1].textContent).toContain("One of their choices:");
    expect($(element, '[data-id="primary"]').textContent.trim()).toBe(
      "That's right"
    );
    expect(element.shadowRoot.activeElement).toBe(
      $(element, '[data-card="1"]')
    );
    await expect(element).toBeAccessible();

    // 2 of 3
    await click(element, '[data-id="primary"]');
    expect($(element, '[data-id="step"]').textContent).toBe("2 of 3");
    const row = $(element, '[data-settle="potterywheel"]');
    expect(row.textContent).toContain("Pottery Wheel");
    // Started from Shoresh's proposal, so Next is never held back (UX pass 2026-11-10: it was
    // disabled until every name was answered, none pre-selected).
    // Marked for a look until the director picks an answer.
    expect(row.querySelector(".corner")).not.toBeNull();
    // CORE-6.12: headed Needs a look, its count what is left to settle.
    expect(
      $(element, '[data-section="settle"] .section-head').textContent
    ).toContain("Needs a Look");
    expect($(element, '[data-id="settle-count"]').textContent).toBe("1");
    expect($(element, '[data-id="primary"]').disabled).toBe(false);
    const proposal = row.querySelector('[data-answer="proposal"]');
    expect(proposal.textContent.trim()).toBe("Same As Pottery");
    expect(proposal.getAttribute("aria-pressed")).toBe("true");
    // Pressed by the director, it is theirs: remembered for the camp (below).
    proposal.click();
    await flush();
    expect(
      $(
        element,
        '[data-settle="potterywheel"] [data-answer="proposal"]'
      ).getAttribute("aria-pressed")
    ).toBe("true");
    expect($(element, '[data-settle="potterywheel"] .corner')).toBeNull();
    // Settled: the count drops to nothing, never "0".
    expect($(element, '[data-id="settle-count"]').textContent).toBe("");
    // CORE-6.12: one Needs a look on the card, for what needs an answer. How a list in one cell
    // was read has nothing to answer: plain information under its own heading, with no count.
    const heads = $$(element, ".section-head").map((h) => h.textContent.trim());
    expect(heads.filter((h) => h.startsWith("Needs a Look"))).toHaveLength(1);
    const check = $(element, '[data-section="check"]');
    expect(check.querySelector(".section-head").textContent.trim()).toBe(
      "How It Was Read"
    );
    expect(check.querySelector(".scheduler-num")).toBeNull();
    expect(check.querySelector(".scheduler-look-mark")).toBeNull();
    expect(check.textContent).toContain("Read as choices in no order");
    expect($(element, '[data-id="primary"]').disabled).toBe(false);
    expect($(element, '[data-section="not-read"]').textContent).toContain(
      "Pine isn't one of your Bunks: not imported"
    );
    expect($(element, '[data-section="kept"]').textContent).toContain(
      "Prefers mornings"
    );
    await expect(element).toBeAccessible();

    // 3 of 3. Ruby Pebblestone's Pine isn't one of the bunks: she isn't sent (word walk W6).
    checkChoices.mockResolvedValueOnce({ ...CHECK, added: 2 });
    await click(element, '[data-id="primary"]');
    expect(checkChoices).toHaveBeenCalledTimes(1);
    const sent = JSON.parse(checkChoices.mock.calls[0][0].request);
    expect(sent).toMatchObject({
      seasonId: "se1",
      electiveSetId: "e1",
      weekId: "w1",
      scheduleId: "c1",
      fileName: "chugim-week1.csv",
      runRevision: null,
      remember: { "choiceName|potterywheel": "same|Pottery" }
    });
    expect(sent.campers.map((c) => [c.name, c.groupId, c.comment])).toEqual([
      ["Maya Fernwood", "g1", null],
      ["Eli Marblecrest", "g1", "Prefers mornings"]
    ]);
    expect(sent.campers[1].choices[0]).toEqual({
      n: "Pottery Wheel",
      a: "a3",
      r: 1,
      k: "ranked"
    });
    expect($(element, '[data-line="count"]').textContent).toContain(
      "2 campers: 2 new"
    );
    expect($(element, '[data-line="offered-a3"]').textContent).toContain(
      "Pottery isn't offered in Chugim"
    );
    expect($(element, '[data-id="primary"]').textContent.trim()).toBe("Import");
    await expect(element).toBeAccessible();

    await click(element, '[data-id="primary"]');
    expect(bringInChoices).toHaveBeenCalledTimes(1);
    expect(JSON.parse(bringInChoices.mock.calls[0][0].request)).toEqual(sent);
    expect($(element, '[data-id="done"]').textContent).toBe(
      'Imported 3 campers to "Chugim · Week 1".'
    );
    expect($(element, '[data-id="status"]').textContent).toContain(
      "Imported 3 campers"
    );
    expect(choicesSetup).toHaveBeenCalledTimes(2);
  });

  // ELECT-2.11
  it("reads a sheet's Day 1 as this camp's first day, whatever season was read before", async () => {
    // A camp running Sunday to Thursday: its Day 1 is Sunday.
    const sundayCamp = {
      ...SETUP,
      programs: SETUP.programs.map((entry) => ({
        ...entry,
        program: {
          ...entry.program,
          Sunday__c: true,
          Monday__c: true,
          Tuesday__c: true,
          Wednesday__c: true,
          Thursday__c: true
        }
      }))
    };
    const element = await render(SITUATION, sundayCamp);
    // Another season, read since in this tab (or by the connector for another camp), starts on
    // Monday.
    countDaysFrom(1);
    await choose(
      element,
      "days.csv",
      [
        "Name,Cabin,Day,Period,Rank,Activity",
        "Maya Fernwood,Aspen,Day 1,Period 1,1,Archery"
      ].join("\n")
    );
    // 1 of 3, then 2 of 3 (nothing to settle), then 3 of 3 checks the import.
    await click(element, '[data-id="primary"]');
    await click(element, '[data-id="primary"]');
    await click(element, '[data-id="primary"]');
    expect(checkChoices).toHaveBeenCalledTimes(1);
    const sent = JSON.parse(checkChoices.mock.calls[0][0].request);
    expect(sent.campers[0].choices[0]).toMatchObject({
      n: "Archery",
      d: "Sunday",
      p: "Period 1"
    });
  });

  // MEMO-6.1
  it("Leave out and Add are answers too; a remembered answer shows as answered and marked", async () => {
    const element = await render({
      ...SITUATION,
      answers: [
        {
          key: "choiceName|potterywheel",
          answer: "leave",
          byYou: false,
          byName: null,
          answeredOn: "2026-07-03"
        }
      ]
    });
    await choose(element, "chugim-week1.csv", SHEET);
    await click(element, '[data-id="primary"]');
    const row = $(element, '[data-settle="potterywheel"]');
    expect(
      row.querySelector('[data-answer="leave"]').getAttribute("aria-pressed")
    ).toBe("true");
    expect(row.querySelector('[data-id="remembered"]').textContent).toBe(
      "Answered as before · a former user, Jul 3"
    );
    // A person who speaks the words on a button presses it (WCAG 2.5.3).
    for (const button of row.querySelectorAll("button[aria-label]")) {
      expect(button.getAttribute("aria-label")).toContain(
        button.textContent.trim()
      );
    }
    expect(
      row.querySelector('[data-answer="add"]').getAttribute("aria-label")
    ).toBe("Add As an Activity: Pottery Wheel");
    await click(element, '[data-settle="potterywheel"] [data-answer="add"]');
    await click(element, '[data-id="primary"]');
    const sent = JSON.parse(checkChoices.mock.calls[0][0].request);
    expect(sent.addActivities).toEqual(["Pottery Wheel"]);
    expect(sent.campers[1].choices[0]).toEqual({
      n: "Pottery Wheel",
      add: "Pottery Wheel",
      r: 1,
      k: "ranked"
    });
  });

  it("an activity added while bringing in is read again by the page, so the next sheet doesn't ask about it", async () => {
    bringInChoices.mockResolvedValue({
      runId: "r1",
      runName: "Chugim · Week 1",
      campers: 3,
      added: 3,
      handKept: 0,
      activitiesAdded: 1
    });
    const element = await render();
    const seasonChanged = jest.fn();
    element.addEventListener("seasonchanged", seasonChanged);
    await choose(element, "chugim-week1.csv", SHEET);
    await click(element, '[data-id="primary"]');
    await click(element, '[data-settle="potterywheel"] [data-answer="add"]');
    await click(element, '[data-id="primary"]');
    expect(seasonChanged).not.toHaveBeenCalled();
    await click(element, '[data-id="primary"]');
    expect(seasonChanged).toHaveBeenCalledTimes(1);

    // Camp Setup reads the season again and hands down the new activity.
    element.setup = nsRecord({
      ...SETUP,
      activities: [...SETUP.activities, { Id: "a4", Name: "Pottery Wheel" }]
    });
    await flush();
    expect($(element, '[data-id="done"]')).not.toBeNull();
    await click(element, '[data-id="another"]');
    await choose(element, "chugim-week2.csv", SHEET);
    await click(element, '[data-id="primary"]');
    expect($(element, '[data-settle="potterywheel"]')).toBeNull();
  });

  it("a name left as Shoresh started it goes on to Bring in, and isn't remembered as the director's", async () => {
    const element = await render();
    await choose(element, "chugim-week1.csv", SHEET);
    await click(element, '[data-id="primary"]');
    // 2 of 3, nothing clicked: Next goes on.
    await click(element, '[data-id="primary"]');
    const sent = JSON.parse(checkChoices.mock.calls[0][0].request);
    expect(sent.campers[1].choices[0]).toMatchObject({ a: "a3" });
    expect(sent.remember).toEqual({});
  });

  // UX pass 2026-11-10: once brought in, the only button was "Choose Another File"; the seats
  // are the next step, so they are the main button, opening on this set, week and run.
  it("once brought in, Elective seats → is the next step, on this set, week and run", async () => {
    bringInChoices.mockResolvedValue({
      runId: "r1",
      runName: "Chugim · Week 1",
      campers: 3,
      added: 3,
      handKept: 0,
      activitiesAdded: 0
    });
    const element = await render();
    const navigate = jest.fn();
    element.addEventListener("navigate", navigate);
    await choose(element, "chugim-week1.csv", SHEET);
    await click(element, '[data-id="primary"]');
    await click(element, '[data-settle="potterywheel"] [data-answer="add"]');
    await click(element, '[data-id="primary"]');
    await click(element, '[data-id="primary"]');
    const next = $(element, '[data-id="to-seats"]');
    expect(next.textContent.trim()).toBe("Elective Seats →");
    expect(next.className).toContain("scheduler-item_primary");
    expect($(element, '[data-id="another"]').className).not.toContain(
      "scheduler-item_primary"
    );
    await click(element, '[data-id="to-seats"]');
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate.mock.calls[0][0].detail).toMatchObject({
      screen: "electiveSeats",
      runId: "r1"
    });
    const { weekId, setId, scheduleId } = navigate.mock.calls[0][0].detail;
    expect([weekId, setId, scheduleId].every(Boolean)).toBe(true);
  });

  it("refuses a sheet with two campers it can't tell apart, naming the rows and bunks, with no Bring in", async () => {
    const element = await render();
    await choose(element, "same.csv", SAME_NAME);
    await click(element, '[data-id="primary"]');
    const apart = $(element, '[data-section="apart"]');
    expect(apart.textContent).toContain("Noa Oakhollow");
    expect(apart.textContent).toContain("Rows 2, 3");
    expect(apart.textContent).toContain("No camper number. Willow and Oak.");
    await click(element, '[data-id="primary"]');
    expect($(element, '[data-id="refusal"]').textContent).toContain(
      "This sheet can't be imported yet"
    );
    expect($(element, '[data-id="primary"]')).toBeNull();
    expect(checkChoices).not.toHaveBeenCalled();
    await expect(element).toBeAccessible();
  });

  // ELECT-2.7 (Greg 2026-11-21): two campers may share a name; the director says so, and which.
  it("brings in two campers with one name once the director says they are different, asking which camper each is", async () => {
    const asking = {
      ...CHECK,
      added: 0,
      whichCamper: [
        {
          index: 0,
          row: 2,
          choices: [
            { id: "c7", label: "Noa Oakhollow, Willow" },
            { id: "c8", label: "Noa Oakhollow, Oak" }
          ]
        },
        {
          index: 1,
          row: 3,
          choices: [
            { id: "c7", label: "Noa Oakhollow, Willow" },
            { id: "c8", label: "Noa Oakhollow, Oak" }
          ]
        }
      ]
    };
    checkChoices.mockResolvedValue(asking);
    const element = await render();
    await choose(element, "same.csv", SAME_NAME);
    await click(element, '[data-id="primary"]');
    const different = $(
      element,
      '[data-apart="apart-0"] [data-answer="different"]'
    );
    expect(different.getAttribute("aria-pressed")).toBe("false");
    await click(element, '[data-apart="apart-0"] [data-answer="different"]');
    expect(
      $(
        element,
        '[data-apart="apart-0"] [data-answer="different"]'
      ).getAttribute("aria-pressed")
    ).toBe("true");
    await click(element, '[data-id="primary"]');
    expect($(element, '[data-id="refusal"]')).toBeNull();
    // Each Noa is its own camper, asked without the answers so each question stays to change.
    const checked = JSON.parse(checkChoices.mock.calls[0][0].request);
    expect(checked.campers.map((c) => [c.name, c.apart, c.groupId])).toEqual([
      ["Noa Oakhollow", true, "g2"],
      ["Noa Oakhollow", true, "g3"]
    ]);
    const which = $$(element, "[data-which] lightning-combobox");
    expect(which.map((c) => c.options.map((o) => o.label))).toEqual([
      ["Noa Oakhollow, Willow", "Noa Oakhollow, Oak", "A new camper"],
      ["Noa Oakhollow, Willow", "Noa Oakhollow, Oak", "A new camper"]
    ]);
    // Import waits for both answers.
    expect($(element, '[data-id="primary"]')).toBeNull();
    which[0].dispatchEvent(
      new CustomEvent("change", { detail: { value: "c7" } })
    );
    await flush();
    expect($(element, '[data-id="primary"]')).toBeNull();
    // Each answer counts again with it, as the server says it.
    checkChoices.mockResolvedValue({ ...asking, added: 1, known: 1 });
    which[1].dispatchEvent(
      new CustomEvent("change", { detail: { value: "new" } })
    );
    await flush();
    const recount = JSON.parse(checkChoices.mock.calls.at(-1)[0].request);
    expect(recount.campers.map((c) => [c.camperId, c.newCamper])).toEqual([
      ["c7", undefined],
      [undefined, true]
    ]);
    expect($(element, '[data-line="count"]').textContent).toContain(
      "2 campers: 1 new, 1 already here"
    );
    await click(element, '[data-id="primary"]');
    const saved = JSON.parse(bringInChoices.mock.calls[0][0].request);
    expect(saved.campers.map((c) => [c.camperId, c.newCamper])).toEqual([
      ["c7", undefined],
      [undefined, true]
    ]);
    await expect(element).toBeAccessible();
  });

  it("keeps only the latest count when two answers are given quickly, and Import waits for it", async () => {
    const question = (index) => ({
      index,
      row: index + 2,
      choices: [
        { id: "c7", label: "Noa Oakhollow, Willow" },
        { id: "c8", label: "Noa Oakhollow, Oak" }
      ]
    });
    const asking = {
      ...CHECK,
      added: 0,
      whichCamper: [question(0), question(1)]
    };
    checkChoices.mockResolvedValue(asking);
    const element = await render();
    await choose(element, "same.csv", SAME_NAME);
    await click(element, '[data-id="primary"]');
    await click(element, '[data-apart="apart-0"] [data-answer="different"]');
    await click(element, '[data-id="primary"]');
    let answerSlow;
    checkChoices
      .mockReturnValueOnce(new Promise((done) => (answerSlow = done)))
      .mockResolvedValueOnce({ ...asking, known: 2 });
    const which = $$(element, "[data-which] lightning-combobox");
    which[0].dispatchEvent(
      new CustomEvent("change", { detail: { value: "c7" } })
    );
    which[1].dispatchEvent(
      new CustomEvent("change", { detail: { value: "c8" } })
    );
    await flush();
    expect($(element, '[data-line="count"]').textContent).toContain(
      "2 campers: 2 already here"
    );
    // The first answer's count comes back last: it is not kept.
    answerSlow({ ...asking, known: 1, added: 1 });
    await flush();
    expect($(element, '[data-line="count"]').textContent).toContain(
      "2 campers: 2 already here"
    );
    expect($(element, '[data-id="primary"]').disabled).toBe(false);
  });

  it("ELECT-2.7: a recount that fails takes the old count and Import away, and answering again counts again", async () => {
    const question = (index) => ({
      index,
      row: index + 2,
      choices: [
        { id: "c7", label: "Noa Oakhollow, Willow" },
        { id: "c8", label: "Noa Oakhollow, Oak" }
      ]
    });
    const asking = {
      ...CHECK,
      added: 0,
      whichCamper: [question(0), question(1)]
    };
    checkChoices.mockResolvedValue(asking);
    const element = await render();
    await choose(element, "same.csv", SAME_NAME);
    await click(element, '[data-id="primary"]');
    await click(element, '[data-apart="apart-0"] [data-answer="different"]');
    await click(element, '[data-id="primary"]');
    const which = $$(element, "[data-which] lightning-combobox");
    which[0].dispatchEvent(
      new CustomEvent("change", { detail: { value: "c7" } })
    );
    await flush();
    jest.spyOn(console, "error").mockImplementation(() => {});
    checkChoices.mockRejectedValueOnce(new Error("timed out"));
    which[1].dispatchEvent(
      new CustomEvent("change", { detail: { value: "new" } })
    );
    await flush();
    expect($(element, '[data-id="error"]').textContent).toMatch(
      /^Couldn't count what this sheet imports\. Try again\. For support: /
    );
    // Never the count from before the answer, and nothing to press that would import another.
    expect($(element, '[data-line="count"]')).toBeNull();
    expect($(element, '[data-id="primary"]')).toBeNull();
    // Counting again from card 2 that fails too still shows no count from before.
    checkChoices.mockRejectedValueOnce(new Error("timed out"));
    await click(element, '[data-id="back"]');
    await click(element, '[data-id="primary"]');
    expect($(element, '[data-line="count"]')).toBeNull();
    expect($(element, '[data-id="primary"]')).toBeNull();
    // Card 3 counted again: the questions are back, with the answers given.
    checkChoices.mockResolvedValueOnce(asking);
    await click(element, '[data-id="back"]');
    await click(element, '[data-id="primary"]');
    checkChoices.mockRejectedValueOnce(new Error("timed out"));
    $$(element, "[data-which] lightning-combobox")[1].dispatchEvent(
      new CustomEvent("change", { detail: { value: "new" } })
    );
    await flush();
    expect($(element, '[data-line="count"]')).toBeNull();
    // The questions stay, with the answers given: answering again counts again.
    const still = $$(element, "[data-which] lightning-combobox");
    expect(still.map((c) => c.value)).toEqual(["c7", "new"]);
    checkChoices.mockResolvedValue({ ...asking, added: 1, known: 1 });
    still[1].dispatchEvent(
      new CustomEvent("change", { detail: { value: "new" } })
    );
    await flush();
    const recount = JSON.parse(checkChoices.mock.calls.at(-1)[0].request);
    expect(recount.campers.map((c) => [c.camperId, c.newCamper])).toEqual([
      ["c7", undefined],
      [undefined, true]
    ]);
    expect($(element, '[data-line="count"]').textContent).toContain(
      "2 campers: 1 new, 1 already here"
    );
    expect($(element, '[data-id="primary"]').disabled).toBe(false);
    // The failure's message went with it.
    expect($(element, '[data-id="error"]')).toBeNull();
    console.error.mockRestore();
  });

  it("says a final run takes no new choices, with no Bring in", async () => {
    // As the server sends it: no run to bring into (runId null), the final one's name.
    checkChoices.mockResolvedValue({
      ...CHECK,
      isFinal: true,
      runName: "Chugim · Week 1"
    });
    const element = await render();
    await choose(element, "chugim-week1.csv", SHEET);
    await click(element, '[data-id="primary"]');
    await click(element, '[data-settle="potterywheel"] [data-answer="leave"]');
    await click(element, '[data-id="primary"]');
    expect($(element, '[data-id="final"]').textContent).toContain(
      '"Chugim · Week 1" is final, so it can\'t take new choices.'
    );
    expect($(element, '[data-id="primary"]')).toBeNull();
  });

  it("Cancel brings in nothing and goes back to the file, with the cursor on Choose a file", async () => {
    const element = await render();
    await choose(element, "chugim-week1.csv", SHEET);
    await click(element, '[data-id="cancel"]');
    expect($(element, '[data-id="drop"]')).not.toBeNull();
    expect(element.shadowRoot.activeElement).toBe(
      $(element, '[data-id="choose"]')
    );
    expect($(element, '[data-id="status"]').textContent).toContain(
      "Nothing was imported."
    );
    expect(bringInChoices).not.toHaveBeenCalled();
  });

  // INGEST-1.5
  it("takes a .tsv and a .txt, as the desktop's choice sheets do, and reads them as the .csv", async () => {
    const element = await render();
    expect($(element, 'input[data-id="file"]').accept).toBe(
      ".xlsx,.xlsm,.xls,.csv,.tsv,.txt"
    );
    // Only the button is "Choose a File" to a screen reader (word walk 2026-11-12).
    expect(
      $(element, 'input[data-id="file"]').getAttribute("aria-hidden")
    ).toBe("true");
    // The same sheet, tab-separated: the packed cell keeps its commas.
    const tabbed = SHEET.split("\n")
      .map((line) =>
        line.replace(/"[^"]*"|,/g, (m) => (m === "," ? "\t" : m.slice(1, -1)))
      )
      .join("\n");
    await choose(element, "chugim-week1.tsv", tabbed);
    expect($(element, '[data-id="error"]')).toBeNull();
    expect($(element, '[data-id="step"]').textContent).toBe("1 of 3");
    const fromTxt = await render();
    await choose(fromTxt, "chugim-week1.txt", tabbed);
    expect($(fromTxt, '[data-id="error"]')).toBeNull();
    expect($(fromTxt, '[data-id="step"]').textContent).toBe("1 of 3");
    expect($(fromTxt, '[data-id="file-name"]').textContent).toBe(
      "chugim-week1.txt"
    );
  });

  it("says why a file isn't read, and brings nothing in", async () => {
    const element = await render();
    await choose(element, "notes.pdf", "hello");
    expect($(element, '[data-id="error"]').textContent).toContain(
      "Shoresh reads Excel (.xlsx, .xls), CSV, TSV and text (.txt) files"
    );
    await choose(element, "empty.csv", "Name,Notes\nMaya Fernwood,hi");
    expect($(element, '[data-id="error"]').textContent).toContain(
      "no campers with choices found"
    );
    // The button waited while the file was read: the cursor is back on it (WCAG 2.4.3).
    expect(element.shadowRoot.activeElement).toBe(
      $(element, '[data-id="choose"]')
    );
    // Closing it leaves the cursor there, never at the heading (WCAG 2.4.3).
    $(element, '[data-id="error-close"]').focus();
    $(element, '[data-id="error-close"]').click();
    await flush();
    expect(element.shadowRoot.activeElement).toBe(
      $(element, '[data-id="choose"]')
    );
  });

  it.each([
    ["notes.pdf", "hello"],
    ["empty.csv", "Name,Notes"]
  ])(
    "closing a dropped file's refusal goes to Choose a file, though the cursor was on the heading: %s",
    async (name, text) => {
      const element = await render();
      $(element, "[data-heading]").focus();
      const drop = new CustomEvent("drop", { cancelable: true });
      drop.dataTransfer = { files: [file(name, text)] };
      $(element, '[data-id="drop"]').dispatchEvent(drop);
      await flush();
      expect($(element, '[data-id="error"]').textContent).toContain(name);
      $(element, '[data-id="error-close"]').focus();
      $(element, '[data-id="error-close"]').click();
      await flush();
      expect($(element, '[data-id="error"]')).toBeNull();
      expect(element.shadowRoot.activeElement.dataset.id).toBe("choose");
    }
  );

  // INGEST-1.4
  it("refuses a file over 10 MB before reading it, brings nothing in, and reads the next file chosen", async () => {
    const element = await render();
    const big = { ...file("big.csv", SHEET), size: 10 * 1024 * 1024 + 1 };
    big.text = jest.fn(big.text);
    big.arrayBuffer = jest.fn(big.arrayBuffer);
    const input = $(element, 'input[data-id="file"]');
    Object.defineProperty(input, "files", { value: [big], configurable: true });
    input.dispatchEvent(new CustomEvent("change"));
    await flush();
    expect($(element, '[data-id="error"]').textContent).toBe(
      "That file is too large to import (over 10 MB). Nothing was imported."
    );
    expect(big.text).not.toHaveBeenCalled();
    expect(big.arrayBuffer).not.toHaveBeenCalled();
    expect(element.shadowRoot.activeElement).toBe(
      $(element, '[data-id="choose"]')
    );
    expect(checkChoices).not.toHaveBeenCalled();
    expect(bringInChoices).not.toHaveBeenCalled();

    await choose(element, "chugim-week1.csv", SHEET);
    expect($(element, '[data-id="step"]').textContent).toBe("1 of 3");
  });

  // Architecture review 2026-11-30 part 2 (N11): an import that worked said "Couldn't open
  // Import choices." when only the read after it failed.
  it("CORE-6.25: an import that worked, whose screen can't be read again, says it was done", async () => {
    bringInChoices.mockResolvedValue({
      runId: "r1",
      runName: "Chugim · Week 1",
      campers: 3,
      added: 3,
      handKept: 0,
      activitiesAdded: 0
    });
    const element = await render();
    await choose(element, "chugim-week1.csv", SHEET);
    await click(element, '[data-id="primary"]');
    await click(element, '[data-settle="potterywheel"] [data-answer="leave"]');
    await click(element, '[data-id="primary"]');
    choicesSetup.mockRejectedValue({ body: { message: "Offline." } });
    await click(element, '[data-id="primary"]');
    expect($(element, '[data-id="done"]')).not.toBeNull();
    expect($(element, '[data-id="error"]').textContent).toBe(
      "Done, but the screen couldn't show it yet. Reload the page. Offline."
    );
  });

  it("INGEST-1.9: never says nothing was imported when the import's outcome is unknown", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    bringInChoices.mockRejectedValue(new Error("timed out"));
    const element = await render();
    await choose(element, "chugim-week1.csv", SHEET);
    await click(element, '[data-id="primary"]');
    await click(element, '[data-settle="potterywheel"] [data-answer="leave"]');
    await click(element, '[data-id="primary"]');
    await click(element, '[data-id="primary"]');
    expect($(element, '[data-id="error"]').textContent).toMatch(
      /^Shoresh can't tell whether the choices were imported\. Look at Elective Seats before importing them again\. For support: [A-Z0-9]{3}-[A-Z0-9]{3}\.$/
    );
    console.error.mockRestore();
  });

  it("INGEST-1.9: an import Shoresh's server answered with its support code imported nothing, and says so", async () => {
    bringInChoices.mockRejectedValue({
      body: {
        message: "Shoresh couldn't tell why. Try again. For support: K7Q-4MX."
      }
    });
    const element = await render();
    await choose(element, "chugim-week1.csv", SHEET);
    await click(element, '[data-id="primary"]');
    await click(element, '[data-settle="potterywheel"] [data-answer="leave"]');
    await click(element, '[data-id="primary"]');
    await click(element, '[data-id="primary"]');
    expect($(element, '[data-id="error"]').textContent).toBe(
      "Nothing was imported. Shoresh couldn't tell why. Try again. For support: K7Q-4MX."
    );
  });

  it("shows the server's reason when the save is refused, and stays on the card", async () => {
    bringInChoices.mockRejectedValue({
      body: {
        message: "These seats have changed since you started."
      }
    });
    const element = await render();
    const seasonChanged = jest.fn();
    element.addEventListener("seasonchanged", seasonChanged);
    await choose(element, "chugim-week1.csv", SHEET);
    await click(element, '[data-id="primary"]');
    await click(element, '[data-settle="potterywheel"] [data-answer="leave"]');
    await click(element, '[data-id="primary"]');
    await click(element, '[data-id="primary"]');
    expect($(element, '[data-id="error"]').textContent).toContain(
      "Nothing was imported."
    );
    expect($(element, '[data-id="error"]').textContent).toContain(
      "These seats have changed since you started."
    );
    expect($(element, '[data-id="step"]').textContent).toBe("3 of 3");
    // Nothing changed in the season, so the page isn't asked to read it again.
    expect(seasonChanged).not.toHaveBeenCalled();
    // The refusal is said by itself; nothing still says it is importing.
    expect($(element, '[data-id="status"]').textContent.trim()).toBe("");
    // Import has the cursor back; pressed again, the refusal goes.
    expect(element.shadowRoot.activeElement).toBe(
      $(element, '[data-id="primary"]')
    );
    bringInChoices.mockResolvedValue({
      runId: "r1",
      runName: "Chugim · Week 1",
      campers: 3,
      added: 3,
      handKept: 0,
      activitiesAdded: 0
    });
    await click(element, '[data-id="primary"]');
    expect($(element, '[data-id="done"]')).not.toBeNull();
    expect($(element, '[data-id="error"]')).toBeNull();
  });
});
