/**
 * CORE-6.39 on Camp Setup: the place ticket (./place.js) and the pickers held while a save runs.
 * Nothing that arrives late shows over, or acts on, the camp or season picked since; nothing the
 * person did themself is lost or untold.
 */
import { createElement } from "lwc";
import CampSetup from "c/campSetup";
import { floatRefusal } from "c/errors";
import { savingNow } from "c/savingNow";
import { openQuestion } from "test-support/ask";
import { flush } from "test-support/flush";
import { nsRecord } from "test-support/namespace";
import getCamps from "@salesforce/apex/SeasonSetupController.getCamps";
import getSeasons from "@salesforce/apex/SeasonSetupController.getSeasons";
import getLabels from "@salesforce/apex/SeasonSetupController.getLabels";
import getSeasonSetup from "@salesforce/apex/SeasonSetupController.getSeasonSetupInCamp";
import saveRecords from "@salesforce/apex/SeasonSetupController.saveRecords";
import deleteRecord from "@salesforce/apex/SeasonSetupController.deleteRecord";
import deletePreview from "@salesforce/apex/SeasonSetupController.deletePreview";
import putWeeksBack from "@salesforce/apex/SeasonSetupController.putWeeksBack";
import previewCopy from "@salesforce/apex/SeasonSetupController.previewCopy";
import copySeason from "@salesforce/apex/SeasonSetupController.copySeason";
import saveActivityDetails from "@salesforce/apex/ActivitiesController.saveActivityDetails";
import saveLinkedChoice from "@salesforce/apex/LinkedChoicesController.saveLinkedChoice";
import saveRow from "@salesforce/apex/SetupTablesController.saveRow";
import mergeLocations from "@salesforce/apex/SetupTablesController.mergeLocations";
import placedInWeeks from "@salesforce/apex/RunsInController.placedInWeeks";
import archiveSeason from "@salesforce/apex/SeasonArchive.archive";
import bringBackSeason from "@salesforce/apex/SeasonArchive.bringBack";
import undoImport from "@salesforce/apex/ImportController.undoImport";
import setUpNamed from "@salesforce/apex/SpecialPlacingController.setUpNamed";
import putOnDay from "@salesforce/apex/SpecialPlacingController.putOnDay";
import takeOffDay from "@salesforce/apex/SpecialPlacingController.takeOffDay";

const MOCKS = [
  saveActivityDetails,
  saveLinkedChoice,
  getCamps,
  getSeasons,
  getLabels,
  getSeasonSetup,
  saveRecords,
  deleteRecord,
  deletePreview,
  putWeeksBack,
  previewCopy,
  copySeason,
  saveRow,
  mergeLocations,
  placedInWeeks,
  archiveSeason,
  bringBackSeason,
  undoImport,
  setUpNamed,
  putOnDay,
  takeOffDay
];

const HELD = "One moment: a change is still being saved.";
const OFFLINE = { body: { message: "Offline." } };
const LABELS = ["Season", "Week", "Program", "Location", "Activity"].map(
  (term) => ({
    term,
    singular: term,
    plural: term === "Activity" ? "Activities" : `${term}s`,
    isCustom: false
  })
);
const SESSIONS = [
  { term: "Season", singular: "Session", plural: "Sessions", isCustom: true },
  ...LABELS.filter((label) => label.term !== "Season")
];
const WILLOW = { Id: "c1", Name: "Camp Willow" };
const OAK = { Id: "c2", Name: "Camp Oak" };
const season = (Id, Name, Camp__c = "c1", more = {}) => ({
  Id,
  Name,
  Camp__c,
  StartDate__c: "2026-06-29",
  EndDate__c: "2026-08-07",
  Status__c: "Planning",
  ...more
});
const S1 = season("s1", "Summer 2026");
const S2 = season("s2", "Summer 2027");
const MADE = season("s3", "Summer 2028");
const OAKS = season("o1", "Oak 2027", "c2");
const EVERY = [S1, S2, MADE, OAKS];
const PLACES = [
  { Id: "l1", Name: "Pool", GroupsThatFit__c: 1 },
  { Id: "l2", Name: "pool", GroupsThatFit__c: 2 }
];

/** A season as the server reads it. */
const setupOf = (seasonId) =>
  nsRecord({
    season: EVERY.find((s) => s.Id === seasonId),
    weeks: [
      {
        Id: "w1",
        Name: "Week 1",
        StartDate__c: "2026-06-29",
        EndDate__c: "2026-07-03"
      }
    ],
    programs: [
      {
        program: { Id: "p1", Name: "Main", Monday__c: true },
        timeBlocks: [],
        divisions: []
      }
    ],
    locations: PLACES,
    activities: [{ Id: "a1", Name: "Swim", Season__c: seasonId }],
    labels: LABELS
  });

let seasonsOf;
let toasts;

/** A server call that answers only when the test says so. */
function slow(mock) {
  let answer;
  let fail;
  mock.mockReturnValueOnce(
    new Promise((resolve, reject) => {
      answer = resolve;
      fail = reject;
    })
  );
  return {
    answer: async (value) => {
      answer(value);
      await settle();
    },
    fail: async (e = OFFLINE) => {
      fail(e);
      await settle();
    }
  };
}
async function settle(times = 6) {
  await flush();
  if (times > 1) {
    await settle(times - 1);
  }
}

const q = (page, selector) => page.shadowRoot.querySelector(selector);
const byId = (page, id) => q(page, `[data-id="${id}"]`);
const said = (page) => byId(page, "error")?.textContent ?? null;
const toastsSaid = () => toasts.map((toast) => toast.detail.title);
const seasonShown = (page) => byId(page, "season-picker")?.value;
const campShown = (page) => byId(page, "camp-picker").value;
const seasonsOffered = (page) =>
  (byId(page, "season-picker")?.options || []).map((o) => o.value);
const screensShown = (page) =>
  [...page.shadowRoot.querySelectorAll("[data-screen]")]
    .filter((screen) => !screen.className.includes("slds-hide"))
    .map((screen) => screen.dataset.screen);
const table = (page, id) => q(page, `c-editable-table[data-id="${id}"]`);
const tell = async (target, name, detail) => {
  target.dispatchEvent(new CustomEvent(name, { detail }));
  await settle();
};
const pick = (page, which, value) =>
  tell(byId(page, `${which}-picker`), "change", { value });
const link = async (state) => {
  require("lightning/navigation").CurrentPageReference.emit({ state });
  await settle();
};
const toSeason2 = () => link({ c__season: "s2" });
const toSeason1 = () => link({ c__season: "s1" });
/** Links followed one after another. */
const followAll = ([first, ...rest]) =>
  first().then(() => (rest.length ? followAll(rest) : null));
const toOak = () => link({ c__camp: "c2", c__season: "o1" });
const answerYes = (page) => tell(openQuestion(page), "answer", { yes: true });
const inMenu = async (page, value) => {
  q(page, `[data-id="season-menu"] [data-value="${value}"]`).click();
  await settle();
};

async function open() {
  const page = createElement("c-camp-setup", { is: CampSetup });
  document.body.appendChild(page);
  page.addEventListener("lightning__showtoast", (event) => toasts.push(event));
  await settle();
  return page;
}

/** Create Season pressed, its save on its way. */
async function creating(page) {
  await inMenu(page, "new");
  page.shadowRoot.querySelectorAll("lightning-input").forEach((input) => {
    input.reportValidity = () => true;
  });
  const name = q(page, '[data-form="new-season"][data-field="name"]');
  await tell(name, "change", { value: MADE.Name });
  const save = slow(saveRecords);
  byId(page, "create-season").click();
  await settle();
  seasonsOf.c1 = [S1, S2, MADE];
  return save;
}

const inCopy = (page, id) =>
  q(page, "c-copy-season").shadowRoot.querySelector(`[data-id="${id}"]`);

/** Copy pressed on Copy This Season, its save on its way. */
async function copying(page) {
  await inMenu(page, "copy");
  const save = slow(copySeason);
  inCopy(page, "copy").click();
  await settle();
  seasonsOf.c1 = [S1, S2, MADE];
  return save;
}

async function deletingSeason(page, mock = deleteRecord) {
  if (mock === archiveSeason) {
    deletePreview.mockResolvedValueOnce({ refusal: "Kept.", archivable: true });
  }
  const save = slow(mock);
  byId(page, "edit-season").click();
  await settle();
  [...page.shadowRoot.querySelectorAll("lightning-button")]
    .find((b) => b.label === "Delete Season")
    .click();
  await settle();
  await answerYes(page);
  seasonsOf.c1 = [S2];
  return save;
}

async function undoing(page) {
  const save = slow(undoImport);
  await tell(q(page, "c-roots"), "undoimport", { importId: "i1", files: "x" });
  await answerYes(page);
  return save;
}

const rowOf = (record, more = {}) =>
  nsRecord({
    record,
    seen: {},
    extras: {},
    onSaved: jest.fn(),
    onFailure: jest.fn(),
    onUnknown: jest.fn(),
    onRead: jest.fn(),
    onDone: jest.fn(),
    ...more
  });
const PROGRAM_ROW = { sobjectType: "Program__c", Id: "p1", Saturday__c: true };

beforeEach(() => {
  sessionStorage.clear();
  MOCKS.forEach((mock) => mock.mockReset());
  toasts = [];
  seasonsOf = { c1: [S1, S2], c2: [OAKS] };
  getCamps.mockImplementation(async () => nsRecord([WILLOW, OAK]));
  getLabels.mockImplementation(async () => nsRecord(LABELS));
  getSeasons.mockImplementation(async ({ campId }) =>
    nsRecord(seasonsOf[campId])
  );
  getSeasonSetup.mockImplementation(async ({ seasonId }) => setupOf(seasonId));
  previewCopy.mockResolvedValue({
    startDate: "2027-06-28",
    endDate: "2027-08-06",
    oldWeekday: "Monday",
    newWeekday: "Monday",
    weekdaysChange: false,
    weeks: []
  });
  deletePreview.mockResolvedValue({ label: "Delete?", lines: [] });
});
afterEach(() => {
  while (document.body.firstChild) {
    document.body.firstChild.remove();
  }
});

// Another camp or season chosen while something slow is on its way.
const ELSEWHERE = [
  ["camp", "c2", "o1"],
  ["season", "s2", "s2"]
];

describe("CORE-6.39: a link opens its own camp and season, whatever was opening", () => {
  it("after a camp picked whose seasons are slow", async () => {
    const page = await open();
    const seasons = slow(getSeasons);
    await pick(page, "camp", "c2");
    await link({ c__camp: "c1", c__season: "s2" });
    const opened = () => [campShown(page), seasonShown(page)];
    expect(opened()).toEqual(["c1", "s2"]);
    expect(q(page, "c-roots")).not.toBeNull();
    await seasons.answer(nsRecord([OAKS]));
    expect(opened()).toEqual(["c1", "s2"]);
    expect(seasonsOffered(page)).toEqual(["s1", "s2"]);
  });

  it("after a camp picked that couldn't be read", async () => {
    const page = await open();
    getSeasons.mockRejectedValueOnce(OFFLINE);
    await pick(page, "camp", "c2");
    expect(said(page)).toContain("Offline.");
    await link({ c__camp: "c1", c__season: "s2" });
    expect([campShown(page), seasonShown(page)]).toEqual(["c1", "s2"]);
    expect(q(page, "c-roots")).not.toBeNull();
    expect(said(page)).toBeNull();
  });

  it("two followed quickly: the last one, on its own screen", async () => {
    const page = await open();
    const camps = slow(getCamps);
    await link({ c__camp: "c2", c__season: "o1", c__preview: "weeks" });
    await link({ c__camp: "c1", c__season: "s2", c__preview: "electives" });
    await camps.answer(nsRecord([WILLOW, OAK]));
    expect([campShown(page), seasonShown(page)]).toEqual(["c1", "s2"]);
    expect(screensShown(page)).toEqual(["electives"]);
  });
});

describe("CORE-6.39: a season picked while a saved one opens stays", () => {
  it("a season just created: told, and in the picker", async () => {
    const page = await open();
    const save = await creating(page);
    const words = slow(getLabels);
    await save.answer(["s3"]);
    await pick(page, "season", "s2");
    await words.answer(nsRecord(LABELS));
    expect(seasonShown(page)).toBe("s2");
    expect(seasonsOffered(page)).toContain("s3");
    expect(toastsSaid()).toEqual(['Created "Summer 2028".']);
  });

  it("a season just brought back", async () => {
    seasonsOf.c1 = [{ ...S1, Archived__c: true }, S2];
    const page = await open();
    await inMenu(page, "open:s1");
    bringBackSeason.mockResolvedValueOnce();
    const words = slow(getLabels);
    await inMenu(page, "bringBack");
    await pick(page, "season", "s2");
    await words.answer(nsRecord(LABELS));
    expect(seasonShown(page)).toBe("s2");
  });
});

describe("CORE-6.39: a link followed while a save runs keeps its season, and the save is told", () => {
  const LINKS = [
    ["another season", [toSeason2], "s2"],
    ["another camp", [toOak], "o1"],
    ["another season and back", [toSeason2, toSeason1], "s1"]
  ];

  it.each(LINKS)("creating, then %s", async (_, links, stays) => {
    const page = await open();
    const save = await creating(page);
    await followAll(links);
    await save.answer(["s3"]);
    expect(seasonShown(page)).toBe(stays);
    expect(toastsSaid()).toEqual(['Created "Summer 2028".']);
    expect(seasonsOffered(page)).toEqual(
      stays === "o1" ? ["o1"] : ["s1", "s2", "s3"]
    );
  });

  it.each(LINKS)("copying, then %s", async (_, links, stays) => {
    const page = await open();
    const save = await copying(page);
    expect(copySeason).toHaveBeenCalledTimes(1);
    await followAll(links);
    await save.answer("s3");
    expect(seasonShown(page)).toBe(stays);
    expect(toastsSaid()).toHaveLength(1);
    expect(toastsSaid()[0]).toMatch(/^Copied "/);
    expect(seasonsOffered(page)).toEqual(
      stays === "o1" ? ["o1"] : ["s1", "s2", "s3"]
    );
  });

  it("copying, then another season: a copy that fails is told there", async () => {
    const page = await open();
    const save = await copying(page);
    await toSeason2();
    await save.fail();
    expect(said(page)).toContain("Season not copied. Offline.");
    expect(seasonShown(page)).toBe("s2");
  });

  it.each([
    ["creating", creating, "Season not created. Offline."],
    ["deleting", deletingSeason, '"Summer 2026" not deleted. Offline.'],
    ["undoing", undoing, "That import could not be undone. Offline."]
  ])(
    "%s, then another season: refused, it is told there",
    async (_, start, why) => {
      const page = await open();
      const save = await start(page);
      seasonsOf.c1 = [S1, S2];
      await toSeason2();
      await save.fail();
      expect(said(page)).toContain(why);
      expect(seasonShown(page)).toBe("s2");
    }
  );

  it("copying, then Cancel: the season open stays, and the copy is told", async () => {
    const page = await open();
    const save = await copying(page);
    inCopy(page, "cancel").click();
    await settle();
    await save.answer("s3");
    expect(seasonShown(page)).toBe("s1");
    expect(toastsSaid()[0]).toMatch(/^Copied "/);
    expect(seasonsOffered(page)).toContain("s3");
  });

  it("creating, then Cancel: the season open stays, and the new one is told", async () => {
    const page = await open();
    const save = await creating(page);
    [...page.shadowRoot.querySelectorAll("lightning-button")]
      .find((b) => b.label === "Cancel")
      .click();
    await settle();
    await save.answer(["s3"]);
    expect(seasonShown(page)).toBe("s1");
    expect(toastsSaid()).toEqual(['Created "Summer 2028".']);
  });

  it("deleting, then another season and back: the deleted one doesn't stay open", async () => {
    const page = await open();
    const save = await deletingSeason(page);
    seasonsOf.c1 = [S1, S2];
    await toSeason2();
    await toSeason1();
    expect(seasonShown(page)).toBe("s1");
    seasonsOf.c1 = [S2];
    await save.answer();
    expect(seasonShown(page)).toBe("s2");
    expect(toastsSaid()).toEqual(['Deleted "Summer 2026".']);
  });
});

describe("CORE-6.39: a question about the season left is never asked on the next", () => {
  it.each(ELSEWHERE)(
    "Delete Week 1?, another %s picked",
    async (which, value) => {
      const page = await open();
      const preview = slow(deletePreview);
      await tell(table(page, "weeks"), "delete", {
        recordId: "w1",
        name: "Week 1"
      });
      await pick(page, which, value);
      await preview.answer({ label: "Delete Week 1?", lines: [] });
      expect(openQuestion(page)).toBeNull();
      expect(deleteRecord).not.toHaveBeenCalled();
      // The next season's own Delete works at once.
      await tell(table(page, "weeks"), "delete", {
        recordId: "w1",
        name: "Week 1"
      });
      expect(openQuestion(page)).not.toBeNull();
    }
  );

  it.each(ELSEWHERE)(
    "a delete's question that can't be read says nothing over another %s",
    async (which, value) => {
      const page = await open();
      const preview = slow(deletePreview);
      await tell(table(page, "weeks"), "delete", {
        recordId: "w1",
        name: "Week 1"
      });
      await pick(page, which, value);
      await preview.fail();
      expect(said(page)).toBeNull();
    }
  );

  it.each(ELSEWHERE)(
    "Turn off anyway?, another %s picked: not asked, and told it wasn't turned off",
    async (which, value) => {
      const page = await open();
      const placed = slow(placedInWeeks);
      const goOn = table(page, "locations").beforeWeekOff({
        recordId: "l1",
        name: "Pool",
        weekId: "w1",
        weekName: "Week 1"
      });
      await settle();
      await pick(page, which, value);
      await placed.answer([{ target: "l1", week: "w1", cells: 2 }]);
      expect(openQuestion(page)).toBeNull();
      expect(await goOn).toBe(false);
      expect(said(page)).toBe('"Pool" not turned off for Week 1.');
    }
  );

  it("a question that a link takes away leaves the cursor on the season's picker", async () => {
    const page = await open();
    await tell(table(page, "weeks"), "delete", {
      recordId: "w1",
      name: "Week 1"
    });
    const question = openQuestion(page);
    const button = question.shadowRoot.querySelector(
      "button, lightning-button"
    );
    button.focus();
    expect(page.shadowRoot.activeElement).toBe(question);
    const focus = jest.spyOn(byId(page, "season-picker"), "focus");
    await toSeason2();
    expect(openQuestion(page)).toBeNull();
    expect(focus).toHaveBeenCalledTimes(1);
  });
});

describe("CORE-6.39: what is open on a season goes with it", () => {
  it.each(ELSEWHERE)("Same location?, another %s", async (which, value) => {
    const page = await open();
    await tell(table(page, "locations"), "merge", { recordIds: ["l1", "l2"] });
    expect(q(page, "c-same-location")).not.toBeNull();
    await pick(page, which, value);
    expect(q(page, "c-same-location")).toBeNull();
  });

  it.each(ELSEWHERE)(
    "the weeks moved, and their Undo, another %s",
    async (which, value) => {
      const page = await open();
      saveRow.mockResolvedValue(
        nsRecord({
          id: "p1",
          changed: [],
          weeksFollowed: { said: "Week 1 moved.", moved: [{ id: "w1" }] }
        })
      );
      await tell(table(page, "programs"), "save", rowOf(PROGRAM_ROW));
      expect(byId(page, "weeks-back")).not.toBeNull();
      await pick(page, which, value);
      expect(byId(page, "weeks-back")).toBeNull();
    }
  );

  it.each(ELSEWHERE)(
    "the note of what a special day started from, another %s",
    async (which, value) => {
      const page = await open();
      saveRow.mockResolvedValue(
        nsRecord({
          id: "d1",
          changed: [],
          seeded: { program: "Main", slotTaken: ["Swim"] }
        })
      );
      await tell(
        table(page, "special-days"),
        "save",
        rowOf({ sobjectType: "SpecialDay__c", Name: "Field Day" })
      );
      expect(byId(page, "seeded-note").textContent).not.toBe("");
      await pick(page, which, value);
      expect(byId(page, "seeded-note").textContent).toBe("");
    }
  );

  it.each(ELSEWHERE)("open details, another %s", async (which, value) => {
    const page = await open();
    const activities = () => table(page, "activities");
    await tell(activities(), "details", { recordId: "a1" });
    expect(activities().detailsOpenFor).toBe("a1");
    await pick(page, which, value);
    expect(activities().detailsOpenFor).toBeNull();
  });
});

describe("CORE-6.39: the seasons in the picker", () => {
  const readAgain = (page) => tell(q(page, "c-roots"), "imported");

  it("read again and failing late say nothing over another camp", async () => {
    const page = await open();
    const seasons = slow(getSeasons);
    await readAgain(page);
    await pick(page, "camp", "c2");
    await seasons.fail();
    expect(said(page)).toBeNull();
    expect(seasonsOffered(page)).toEqual(["o1"]);
  });

  it("an older list never replaces a newer one", async () => {
    const page = await open();
    const seasons = slow(getSeasons);
    await readAgain(page);
    seasonsOf.c1 = [S1, S2, MADE];
    await readAgain(page);
    await seasons.answer(nsRecord([S1, S2]));
    expect(seasonsOffered(page)).toEqual(["s1", "s2", "s3"]);
  });

  it("an older list never replaces the one read as the camp opened again", async () => {
    const page = await open();
    const seasons = slow(getSeasons);
    await readAgain(page);
    seasonsOf.c1 = [S1, S2, MADE];
    await toSeason2();
    await seasons.answer(nsRecord([S1, S2]));
    expect(seasonsOffered(page)).toEqual(["s1", "s2", "s3"]);
  });

  it("the last camp's are never offered under the next one's name", async () => {
    const page = await open();
    slow(getSeasons);
    await pick(page, "camp", "c2");
    expect(campShown(page)).toBe("c2");
    expect(seasonsOffered(page)).toEqual([]);
  });
});

it("CORE-6.39: the last camp's words never land on the next", async () => {
  seasonsOf.c2 = [];
  const page = await open();
  const words = slow(getLabels);
  await tell(byId(page, "camp-labels"), "saved");
  await pick(page, "camp", "c2");
  await words.answer(nsRecord(SESSIONS));
  expect(byId(page, "new-season-title").textContent.trim()).toBe(
    "Start a New Season"
  );
});

it("CORE-6.39: words and seasons read for the last camp never land while a link's camp is still opening", async () => {
  const page = await open();
  const words = slow(getLabels);
  await tell(byId(page, "camp-labels"), "saved");
  const seasons = slow(getSeasons);
  await tell(q(page, "c-roots"), "imported");
  slow(getCamps);
  slow(getSeasonSetup);
  await toOak();
  await words.answer(nsRecord(SESSIONS));
  await seasons.answer(nsRecord([S1, S2]));
  expect(byId(page, "new-season").textContent.trim()).toBe("New Season");
  expect(seasonsOffered(page)).toEqual([]);
});

it("CORE-6.39: the last camp's words are off the page while the next one's are read", async () => {
  getLabels.mockImplementation(async () => nsRecord(SESSIONS));
  getSeasonSetup.mockRejectedValue(OFFLINE);
  const page = await open();
  expect(byId(page, "season-picker").label).toBe("Session");
  slow(getLabels);
  await pick(page, "camp", "c2");
  expect(byId(page, "new-season").textContent.trim()).toBe("New Season");
});

describe('CORE-6.39: "Set it up" finishing late leaves the person where they are, and tells them', () => {
  const settingUp = async (page) => {
    const save = slow(setUpNamed);
    await tell(q(page, "c-roots"), "navigate", {
      screen: "specialEvents",
      setUpNoted: { kind: "D", name: "Field Day" }
    });
    return save;
  };

  it("another season opened by a link", async () => {
    const page = await open();
    const save = await settingUp(page);
    await toSeason2();
    await save.answer({ itemId: "sd1" });
    expect(screensShown(page)).toEqual(["roots"]);
    expect(toastsSaid()).toEqual(['Set up "Field Day".']);
  });

  it("another screen opened", async () => {
    const page = await open();
    const save = await settingUp(page);
    await tell(byId(page, "menu"), "navigate", { screen: "weeks" });
    await save.answer({ itemId: "sd1" });
    expect(screensShown(page)).toEqual(["weeks"]);
    expect(toastsSaid()).toEqual(['Set up "Field Day".']);
  });
});

describe("CORE-6.39: a row left for another season is still saved, or told", () => {
  it("changed by someone else meanwhile: said, never lost with its table", async () => {
    const page = await open();
    const save = slow(saveRow);
    const row = rowOf({ sobjectType: "Week__c", Id: "w1", Name: "Week One" });
    await tell(table(page, "weeks"), "save", row);
    await pick(page, "season", "s2");
    await save.answer(
      nsRecord({ id: "w1", changed: ["Name"], theirs: { Name: "First" } })
    );
    expect(said(page)).toContain("Weeks not saved. Changed by someone else");
    expect(row.onFailure).toHaveBeenCalledTimes(1);
  });

  it("saved: its note and Undo don't show on the next season, which isn't read again", async () => {
    const page = await open();
    const save = slow(saveRow);
    await tell(table(page, "programs"), "save", rowOf(PROGRAM_ROW));
    await pick(page, "season", "s2");
    getSeasonSetup.mockClear();
    await save.answer(
      nsRecord({
        id: "p1",
        changed: [],
        weeksFollowed: { said: "Week 1 moved.", moved: [{ id: "w1" }] }
      })
    );
    expect(byId(page, "weeks-back")).toBeNull();
    expect(getSeasonSetup).not.toHaveBeenCalled();
  });

  it("saved after coming back to its season: that season is read again, with it", async () => {
    const page = await open();
    const save = slow(saveRow);
    await tell(table(page, "programs"), "save", rowOf(PROGRAM_ROW));
    await pick(page, "season", "s2");
    await pick(page, "season", "s1");
    getSeasonSetup.mockClear();
    await save.answer(nsRecord({ id: "p1", changed: [] }));
    expect(getSeasonSetup).toHaveBeenCalledTimes(1);
  });

  it("a merge refused after a link opened another season is told there", async () => {
    const page = await open();
    await tell(table(page, "locations"), "merge", { recordIds: ["l1", "l2"] });
    const save = slow(mergeLocations);
    await tell(q(page, "c-same-location"), "merge", {
      keepId: "l1",
      groupsThatFit: 1
    });
    await toSeason2();
    await save.fail();
    expect(said(page)).toContain('Nothing was merged into "Pool". Offline.');
    expect(q(page, "c-same-location")).toBeNull();
  });
});

describe("CORE-6.39: the camp and season pickers are held while the person's own save runs", () => {
  const SAVES = [
    ["creating a season", creating, ["s3"]],
    ["copying a season", copying, "s3"],
    ["deleting a season", deletingSeason, undefined],
    [
      "archiving a season",
      (page) => deletingSeason(page, archiveSeason),
      undefined
    ],
    ["undoing an import", undoing, { removed: 1, restored: 0, kept: [] }],
    [
      "a screen's own save, such as an import",
      async (page) => {
        const save = slow(saveRecords);
        const words = { done: () => "Imported.", failed: () => "Not." };
        savingNow(q(page, "c-roots"), saveRecords(), words).catch(() => {});
        await settle();
        return save;
      },
      {}
    ]
  ];
  const heldSaid = (page) => byId(page, "held").textContent.trim();
  const expectHeld = async (page) => {
    const picker = byId(page, "season-picker");
    const camp = campShown(page);
    const was = seasonShown(page);
    expect(heldSaid(page)).toBe("");
    // As the real picker does: it shows the choice, then says so.
    picker.value = "s2";
    await pick(page, "season", "s2");
    expect(picker.value).toBe(was);
    expect(heldSaid(page)).toBe(HELD);
    byId(page, "camp-picker").value = "c2";
    await pick(page, "camp", "c2");
    expect(campShown(page)).toBe(camp);
    expect(seasonShown(page)).toBe(was);
    // Never disabled, which would drop the cursor.
    expect(picker.disabled).toBeFalsy();
  };
  const expectLetGo = async (page) => {
    expect(heldSaid(page)).toBe("");
    await pick(page, "camp", "c2");
    expect(campShown(page)).toBe("c2");
    expect(seasonShown(page)).toBe("o1");
  };

  it.each(SAVES)(
    "%s: held, said, and let go once saved",
    async (_, start, result) => {
      const page = await open();
      const save = await start(page);
      await expectHeld(page);
      await save.answer(result);
      await expectLetGo(page);
    }
  );

  it.each(SAVES)("%s: let go when it is refused", async (_, start) => {
    const page = await open();
    const save = await start(page);
    await expectHeld(page);
    await save.fail();
    await expectLetGo(page);
  });

  it.each(SAVES)("%s: let go when no answer comes", async (_, start) => {
    const page = await open();
    const save = await start(page);
    await expectHeld(page);
    await save.fail(new Error("The request timed out."));
    await expectLetGo(page);
  });

  it("bringing a season back", async () => {
    seasonsOf.c1 = [{ ...S1, Archived__c: true }, S2];
    const page = await open();
    await inMenu(page, "open:s1");
    const save = slow(bringBackSeason);
    await inMenu(page, "bringBack");
    await expectHeld(page);
    await save.answer();
    await expectLetGo(page);
  });

  it("two saves at once: held until both are answered", async () => {
    const page = await open();
    const first = await SAVES[5][1](page);
    const second = await SAVES[5][1](page);
    await first.answer({});
    await expectHeld(page);
    await second.answer({});
    await expectLetGo(page);
  });

  it("a slow read never holds them, nor the read after a save", async () => {
    const page = await open();
    slow(getSeasonSetup);
    await pick(page, "season", "s2");
    await pick(page, "season", "s1");
    expect(seasonShown(page)).toBe("s1");
    const save = await undoing(page);
    slow(getSeasonSetup);
    await save.answer({ removed: 1, restored: 0, kept: [] });
    await pick(page, "season", "s2");
    expect(seasonShown(page)).toBe("s2");
  });

  it("the page stays busy until the last of two overlapping runs ends", async () => {
    const page = await open();
    const first = slow(getSeasonSetup);
    await pick(page, "season", "s2");
    const second = slow(getSeasonSetup);
    await pick(page, "season", "s1");
    await first.answer(setupOf("s2"));
    expect(byId(page, "new-season").disabled).toBe(true);
    await second.answer(setupOf("s1"));
    expect(byId(page, "new-season").disabled).toBe(false);
  });
});

describe("CORE-6.39: a screen's save whose screen has gone is told by the page", () => {
  const words = {
    done: (result) => `Imported ${result.count}.`,
    failed: (e) => `Nothing was imported. ${e.body.message}`
  };
  const importing = async (page) => {
    const save = slow(saveRecords);
    const heard = jest.fn();
    savingNow(q(page, "c-import-screen"), saveRecords(), words).then(
      heard,
      heard
    );
    await settle();
    return { save, heard };
  };

  // Import a list in Roots; the week editor's and the schedules' are their own tests.
  it("a screen inside another component is heard too", async () => {
    const page = await open();
    const inside = q(page, "c-roots").shadowRoot.querySelector(
      '[data-id="workbook-import"]'
    );
    const save = slow(saveRecords);
    savingNow(inside, saveRecords(), words).catch(() => {});
    await pick(page, "season", "s2");
    expect(seasonShown(page)).toBe("s1");
    await save.fail();
    await pick(page, "season", "s2");
    expect(seasonShown(page)).toBe("s2");
  });

  it("done: said once, and the screen gone hears nothing", async () => {
    const page = await open();
    const { save, heard } = await importing(page);
    await toSeason2();
    await save.answer({ count: 3 });
    expect(toastsSaid()).toEqual(["Imported 3."]);
    expect(heard).not.toHaveBeenCalled();
    expect(seasonShown(page)).toBe("s2");
  });

  it("refused: said over the season open now", async () => {
    const page = await open();
    const { save, heard } = await importing(page);
    await toSeason2();
    await save.fail();
    expect(said(page)).toBe("Nothing was imported. Offline.");
    expect(heard).not.toHaveBeenCalled();
  });

  it("still open: the screen says it, and the page says nothing", async () => {
    const page = await open();
    const { save, heard } = await importing(page);
    await save.fail();
    expect(heard).toHaveBeenCalledWith(OFFLINE);
    expect(said(page)).toBeNull();
  });
});

// ---------- review of 2026-12-27, third round ----------

describe("CORE-6.39: the seasons list is read again after a save that changes it, whatever is picked meanwhile", () => {
  /** The save answered, and season 2 picked while the camp's words are still read after it. */
  const pickedMeanwhile = async (page, answer, after) => {
    const words = slow(getLabels);
    await answer();
    seasonsOf.c1 = after;
    await pick(page, "season", "s2");
    await words.answer(nsRecord(LABELS));
    await settle(12);
    return [seasonShown(page), seasonsOffered(page)];
  };

  it.each([
    ["deleted", (page) => deletingSeason(page)],
    ["archived", (page) => deletingSeason(page, archiveSeason)]
  ])("a season %s", async (_, start) => {
    const page = await open();
    const save = await start(page);
    expect(await pickedMeanwhile(page, () => save.answer(), [S2])).toEqual([
      "s2",
      ["s2"]
    ]);
  });

  it("a copied season undone", async () => {
    const page = await open();
    const save = await undoing(page);
    const undone = { removed: 1, restored: 0, kept: [], seasonRemoved: true };
    expect(
      await pickedMeanwhile(page, () => save.answer(undone), [S2])
    ).toEqual(["s2", ["s2"]]);
  });

  it("a season brought back", async () => {
    seasonsOf.c1 = [{ ...S1, Archived__c: true }, S2];
    const page = await open();
    await inMenu(page, "open:s1");
    bringBackSeason.mockResolvedValueOnce();
    expect(
      await pickedMeanwhile(page, () => inMenu(page, "bringBack"), [S1, S2])
    ).toEqual(["s2", ["s1", "s2"]]);
  });

  it("a season deleted whose camp can't be read again is not offered", async () => {
    const page = await open();
    const save = await deletingSeason(page);
    getLabels.mockRejectedValueOnce(OFFLINE);
    seasonsOf.c1 = [S2];
    await save.answer();
    await settle(12);
    expect(seasonsOffered(page)).toEqual(["s2"]);
  });
});

describe("CORE-6.39: a link to a season that is gone still opens the screen it asked for", () => {
  const gone = { c__season: "zz", c__preview: "electives" };

  it("while the page is open", async () => {
    const page = await open();
    await link({ c__camp: "c2", ...gone });
    await settle(12);
    expect([seasonShown(page), screensShown(page)]).toEqual([
      "o1",
      ["electives"]
    ]);
  });

  it("as the page opens", async () => {
    const opening = open();
    await link({ c__camp: "c1", ...gone });
    const page = await opening;
    await settle(12);
    expect([seasonShown(page), screensShown(page)]).toEqual([
      "s1",
      ["electives"]
    ]);
  });
});

describe("CORE-6.39: the person's own change that wasn't made stays said", () => {
  /** A season's creation refused while a link's season is read, then its screen opened. */
  async function refusedThenOpened() {
    const page = await open();
    const save = await creating(page);
    seasonsOf.c1 = [S1, S2];
    const read = slow(getSeasonSetup);
    await link({ c__season: "s2", c__preview: "electives" });
    await save.fail();
    await read.answer(setupOf("s2"));
    await settle(12);
    expect(screensShown(page)).toEqual(["electives"]);
    return page;
  }

  it("after the link's screen opens, and after another season is picked", async () => {
    const page = await refusedThenOpened();
    expect(said(page)).toContain("Season not created. Offline.");
    await pick(page, "season", "s1");
    expect(said(page)).toContain("Season not created. Offline.");
  });

  it("until it is closed", async () => {
    const page = await refusedThenOpened();
    byId(page, "error-close").click();
    await settle();
    expect(said(page)).toBeNull();
  });

  it("until the same work is done again", async () => {
    const page = await refusedThenOpened();
    await creating(page);
    expect(said(page)).toBeNull();
  });

  it("beside a read that failed since, which goes with its season", async () => {
    const page = await refusedThenOpened();
    getSeasonSetup.mockRejectedValueOnce({ body: { message: "No access." } });
    await pick(page, "season", "s1");
    expect(said(page)).toContain("Season not created. Offline.");
    expect(said(page)).toContain("No access.");
    await pick(page, "season", "s2");
    expect(said(page)).toContain("Season not created. Offline.");
    expect(said(page)).not.toContain("No access.");
  });

  it("above another screen's newer refusal", async () => {
    const page = await refusedThenOpened();
    const other = { error: "Its own." };
    floatRefusal(other, "Its own.", null);
    await settle();
    expect(said(page)).toContain("Season not created. Offline.");
    expect(other.error).toBe("Its own.");
    expect(
      byId(page, "error")
        .closest('[role="alert"]')
        .classList.contains("refusal_above")
    ).toBe(true);
  });
});

describe("CORE-6.39: other work never takes away what is said of work that wasn't done", () => {
  const LOCATION = { sobjectType: "Location__c" };
  const lines = (page) =>
    [...page.shadowRoot.querySelectorAll('[data-id="error"] p')].map(
      (line) => line.textContent
    );
  /** Two rows sent, then the season left: the first refused, the second saved. */
  const refusedThenSaved = async (id, first, second) => {
    const page = await open();
    const refused = slow(saveRow);
    const saved = slow(saveRow);
    const rows = table(page, id);
    [first, second].forEach((detail) =>
      rows.dispatchEvent(
        new CustomEvent("save", {
          detail: { ...rowOf(detail.record), ...detail }
        })
      )
    );
    await settle();
    await toSeason2();
    await refused.fail();
    await saved.answer(nsRecord({ id: "x", changed: [] }));
    await settle(12);
    expect(saveRow).toHaveBeenCalledTimes(2);
    return page;
  };

  it.each([
    [
      "two new rows",
      { record: { ...LOCATION, Name: "Gym" } },
      { record: { ...LOCATION, Name: "Field" } }
    ],
    [
      "two new rows of one name, in two places",
      { record: { ...LOCATION, Name: "Gym", LocationType__c: "Indoor" } },
      { record: { ...LOCATION, Name: "Gym", LocationType__c: "Outdoor" } }
    ],
    [
      "two saved rows",
      { record: { ...LOCATION, Id: "l1", Name: "Gym" } },
      { record: { ...LOCATION, Id: "l2", Name: "Field" } }
    ],
    [
      "two fields of one row",
      { record: { ...LOCATION, Id: "l1", Name: "Gym" } },
      { record: { ...LOCATION, Id: "l1", Capacity__c: 3 } }
    ],
    [
      "one row off for two weeks",
      {
        record: { ...LOCATION, Id: "l1" },
        extras: { weeksOff: [{ target: "l1", week: "w1" }] }
      },
      {
        record: { ...LOCATION, Id: "l1" },
        extras: { weeksOff: [{ target: "l1", week: "w2" }] }
      }
    ]
  ])("%s", async (_, first, second) => {
    const page = await refusedThenSaved("locations", first, second);
    expect(lines(page)).toEqual([expect.stringContaining("Offline.")]);
  });

  it("the same row's field, saved with another, takes it away", async () => {
    const page = await refusedThenSaved(
      "locations",
      { record: { ...LOCATION, Id: "l1", Name: "Gym" } },
      { record: { ...LOCATION, Id: "l1", Name: "Gym", Capacity__c: 3 } }
    );
    expect(lines(page)).toEqual([]);
  });

  // Everything the save sends names it: a field added to the request later is in it by itself.
  it.each([
    ["who it covers", { extras: { who: [{ row: 0, targets: ["d1"] }] } }],
    ["the weeks off", { extras: { weeksOff: [{ row: 0, week: "w1" }] } }],
    ["the program", { extras: { noDivisionProgram: "p2" } }],
    ["a field no one has thought of", { extras: { addedLater: 1 } }],
    [
      "a field of the row's",
      { record: { ...LOCATION, Name: "Gym", Later__c: 1 } }
    ]
  ])("two new rows alike but for %s", async (_, more) => {
    const gym = { record: { ...LOCATION, Name: "Gym" } };
    const page = await refusedThenSaved("locations", gym, {
      name: "Gym",
      ...gym,
      ...more
    });
    expect(lines(page)).toHaveLength(1);
  });

  it("one saved row's change alike but for a part of the request added later", async () => {
    const row = { record: { ...LOCATION, Id: "l1" } };
    const page = await refusedThenSaved(
      "locations",
      { ...row, extras: { addedLater: 1 } },
      { ...row, extras: { addedLater: 2 } }
    );
    expect(lines(page)).toHaveLength(1);
  });

  /** A new row refused once its season was left, and the same words added again. */
  const refusedThenAgain = async (send, between) => {
    const page = await open();
    const refused = slow(saveRow);
    await send(page);
    await toSeason2();
    await refused.fail();
    expect(lines(page)).toEqual(['"Cedar" not saved. Offline.']);
    await between();
    const saved = slow(saveRow);
    await send(page);
    await saved.answer(nsRecord({ id: "x", changed: [] }));
    await settle(12);
    expect(saveRow).toHaveBeenCalledTimes(2);
    return lines(page);
  };
  const newRow = (Name, more = {}) =>
    rowOf({ ...LOCATION, Name }, { name: Name, ...more });
  const cedar = (page) =>
    tell(table(page, "locations"), "save", newRow("Cedar"));

  it.each([
    ["another season", () => null, 1],
    ["its own season", toSeason1, 0]
  ])("one new row refused, then added in %s", async (_, between, left) => {
    expect(await refusedThenAgain(cedar, between)).toHaveLength(left);
  });

  it("a new row whose table went before its turn can't be placed: it stays until Close", async () => {
    const page = await open();
    const first = slow(saveRow);
    const refused = slow(saveRow);
    const rows = table(page, "locations");
    await tell(rows, "save", rowOf({ ...LOCATION, Id: "l1", Name: "Gym" }));
    await toSeason2();
    expect(rows.isConnected).toBe(false);
    // The gone table's next row, once the page has moved on.
    const event = new CustomEvent("save", {
      bubbles: true,
      detail: newRow("Cedar")
    });
    Object.defineProperty(event, "target", { value: rows });
    table(page, "locations").dispatchEvent(event);
    await first.answer(nsRecord({ id: "l1", changed: [] }));
    await refused.fail();
    expect(lines(page)).toEqual(['"Cedar" not saved. Offline.']);
    const saved = slow(saveRow);
    await cedar(page);
    await saved.answer(nsRecord({ id: "x", changed: [] }));
    await settle(12);
    expect(lines(page)).toHaveLength(1);
  });

  it("a new row refused, then typed over in the same row and saved, takes it away", async () => {
    const page = await open();
    const rows = table(page, "locations");
    const refused = slow(saveRow);
    const gym = newRow("Gym");
    await tell(rows, "save", gym);
    await refused.fail();
    expect(lines(page)).toEqual(['"Gym" not saved. Offline.']);
    const [[sentBefore]] = gym.onFailure.mock.calls;
    // Its name holds all that was sent, whatever the save sends one day.
    expect(sentBefore).toEqual([
      expect.stringContaining(JSON.stringify(saveRow.mock.calls[0][0]))
    ]);
    const saved = slow(saveRow);
    await tell(rows, "save", newRow("Gym 2", { sentBefore }));
    await saved.answer(nsRecord({ id: "x", changed: [] }));
    await settle(12);
    expect(lines(page)).toEqual([]);
  });

  it("CORE-6.25: a new row with no answer isn't offered to send again: it may have been made", async () => {
    const page = await open();
    const rows = table(page, "locations");
    const lost = slow(saveRow);
    const gym = newRow("Gym");
    await tell(rows, "save", gym);
    const readsBefore = getSeasonSetup.mock.calls.length;
    await lost.fail(new Error("The request timed out."));
    // What is there is read, so the row shows if it was made.
    expect(getSeasonSetup.mock.calls.length).toBeGreaterThan(readsBefore);
    // And the table is told it was read, to give back the words only if the row isn't there.
    expect(gym.onRead).toHaveBeenCalled();
    // Sent again, it would make a second Gym if the first was made: the table isn't given it back.
    expect(gym.onFailure).not.toHaveBeenCalled();
    expect(gym.onDone).toHaveBeenCalled();
    expect(lines(page).join(" ")).toMatch(/can.t tell/i);
  });

  it("CORE-6.25: a new row with no answer whose read fails too is still not given back to send", async () => {
    const page = await open();
    const rows = table(page, "locations");
    const lost = slow(saveRow);
    const gym = newRow("Gym");
    await tell(rows, "save", gym);
    getSeasonSetup.mockRejectedValue(new Error("Offline."));
    await lost.fail(new Error("The request timed out."));
    // Nothing read shows whether it was made: the table isn't told to give the words back.
    expect(gym.onRead).not.toHaveBeenCalled();
    expect(gym.onFailure).not.toHaveBeenCalled();
    expect(gym.onDone).toHaveBeenCalled();
    expect(lines(page).join(" ")).toMatch(/can.t tell/i);
  });

  /** The season with two divisions, on Recurring Activities, or with none, on Bunks. */
  const typeIn = async (rows, name) => {
    const fields = [...rows.shadowRoot.querySelectorAll("[data-field]")];
    const type = (field, detail) => {
      const input = fields.find((one) => field.test(one.dataset.field));
      if (input) {
        Object.assign(input, detail);
        input.dispatchEvent(new CustomEvent("change", { detail }));
      }
    };
    type(/(^|__)Name$/, { value: name });
    type(/TimeBlock__c$/, { value: "b1" });
    type(/Monday__c$/, { checked: true, value: true });
    await settle();
    rows.shadowRoot
      .querySelectorAll("lightning-input, lightning-combobox, input, select")
      .forEach((input) => {
        input.reportValidity = () => true;
        input.checkValidity = () => true;
      });
    byId(rows, "add").click();
    await settle();
  };
  const inPrograms = (page, id) =>
    [...page.shadowRoot.querySelectorAll("c-program")].flatMap((program) => [
      ...program.shadowRoot.querySelectorAll(
        `c-editable-table[data-id="${id}"]`
      )
    ]);

  it("typed on the screen: one recurring activity's name for Juniors, then for Seniors", async () => {
    const division = (id, name) => ({
      division: { Id: id, Name: name },
      groups: [{ Id: `g-${id}`, Name: `${name} 1`, Division__c: id }]
    });
    getSeasonSetup.mockImplementation(async ({ seasonId }) => ({
      ...setupOf(seasonId),
      programs: nsRecord([
        {
          program: { Id: "p1", Name: "Main", Monday__c: true },
          timeBlocks: [
            {
              Id: "b1",
              Name: "Period 1",
              StartTime__c: "09:00",
              EndTime__c: "10:00"
            }
          ],
          divisions: [division("d1", "Juniors"), division("d2", "Seniors")],
          fixedActivities: [],
          recurringActivities: []
        }
      ])
    }));
    const page = await open();
    await tell(byId(page, "menu"), "navigate", {
      screen: "recurringActivities"
    });
    await settle(12);
    const of = (id) =>
      inPrograms(page, "recurring-activities").find(
        (rows) => rows.dataset.section === id
      );
    const refused = slow(saveRow);
    const saved = slow(saveRow);
    await typeIn(of("d1"), "Swim Lessons");
    await typeIn(of("d2"), "Swim Lessons");
    await toSeason2();
    await refused.fail();
    await saved.answer(nsRecord({ id: "x", changed: [] }));
    await settle(12);
    expect(saveRow).toHaveBeenCalledTimes(2);
    expect(lines(page)).toEqual(['"Swim Lessons" not saved. Offline.']);
  });

  it("typed on the screen: one bunk's name in two seasons with no divisions", async () => {
    getSeasonSetup.mockImplementation(async ({ seasonId }) =>
      JSON.parse(
        JSON.stringify(setupOf(seasonId)).replace(/"p1"/g, `"p-${seasonId}"`)
      )
    );
    const add = async (page) => {
      await tell(byId(page, "menu"), "navigate", { screen: "groups" });
      await typeIn(inPrograms(page, "groups")[0], "Cedar");
    };
    expect(await refusedThenAgain(add, () => null)).toHaveLength(1);
  });

  it("a season's form sent whole: the same name with other dates is another season", async () => {
    const page = await open();
    const make = async (start) => {
      await inMenu(page, "new");
      page.shadowRoot.querySelectorAll("lightning-input").forEach((input) => {
        input.reportValidity = () => true;
      });
      const type = (field, value) =>
        tell(
          q(page, `[data-form="new-season"][data-field="${field}"]`),
          "change",
          { value }
        );
      await type("name", "Fall");
      await type("start", start);
      const save = slow(saveRecords);
      byId(page, "create-season").click();
      await settle();
      return save;
    };
    const refused = await make("2026-09-01");
    await toSeason2();
    await refused.fail();
    expect(lines(page)).toHaveLength(1);
    await make("2027-09-01");
    expect(lines(page)).toHaveLength(1);
  });

  it("a season's name, then its dates", async () => {
    const page = await open();
    byId(page, "edit-season").click();
    await settle();
    page.shadowRoot
      .querySelectorAll('[data-form="season"]')
      .forEach((input) => {
        input.reportValidity = () => true;
      });
    const refused = slow(saveRow);
    const saved = slow(saveRow);
    const type = async (field, value) => {
      const input = q(page, `[data-form="season"][data-field="${field}"]`);
      await tell(input, "change", { value });
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    };
    await type("name", "Camp X");
    await type("end", "2026-08-14");
    await toSeason2();
    await refused.fail();
    await saved.answer(nsRecord({ id: "s1", changed: [] }));
    await settle(12);
    expect(saveRow).toHaveBeenCalledTimes(2);
    expect(lines(page)).toEqual([expect.stringContaining("Offline.")]);
  });

  it.each([
    [
      "an activity's rules",
      "activity-details",
      saveActivityDetails,
      { activityId: "a1", rules: { MaxPerDay__c: 1 } },
      { activityId: "a1", rules: { MinGrade__c: 2 } }
    ],
    [
      "linked choices",
      "elective-details",
      saveLinkedChoice,
      { edit: { id: "lc1", name: "Swim Pair", seenName: "Swim" } },
      { edit: { id: "lc2", name: "Art Pair", seenName: "Art" } }
    ]
  ])("two %s", async (_, id, saves, first, second) => {
    const page = await open();
    const refused = slow(saves);
    const saved = slow(saves);
    const details = byId(page, id);
    [first, second].forEach((detail) =>
      details.dispatchEvent(
        new CustomEvent("save", {
          detail: {
            ...detail,
            seen: () => ({ seen: {} }),
            onSaved: jest.fn(),
            onFailure: jest.fn(),
            onceShown: { say: jest.fn(), focus: jest.fn() },
            shown: () => false
          }
        })
      )
    );
    await settle();
    await toSeason2();
    await refused.fail();
    await saved.answer({});
    await settle(12);
    expect(saves).toHaveBeenCalledTimes(2);
    expect(lines(page)).toEqual([expect.stringContaining("Offline.")]);
  });

  it("a message about two pieces of work goes once both are done", async () => {
    const page = await open();
    const save = async (works) => {
      const host = q(page, "c-roots");
      const answer = slow(saveRecords);
      savingNow(host, saveRecords(), {
        work: works,
        done: () => "Done.",
        failed: () => `${works[0]} not saved.`
      }).catch(() => {});
      await settle();
      return answer;
    };
    const both = await save(["A", "B"]);
    await toSeason2();
    await both.fail();
    expect(lines(page)).toEqual(["A not saved."]);
    await (await save(["A"])).answer({});
    expect(lines(page)).toEqual(["A not saved."]);
    await (await save(["B"])).answer({});
    expect(lines(page)).toEqual([]);
  });

  it("one camp's words, then another's; and a word still waiting on the person", async () => {
    const page = await open();
    const words = (camp) =>
      Object.assign(document.createElement("div"), { campId: camp });
    const tellPage = async (type, camp, detail) => {
      const editor = byId(page, "camp-labels");
      const real = editor.campId;
      expect(real).toBe("c1");
      const event = new CustomEvent(type, { detail });
      Object.defineProperty(event, "target", { value: words(camp) });
      editor.dispatchEvent(event);
      await settle();
    };
    await tellPage("failed", "c1", { message: "Words not saved." });
    await tellPage("saved", "c2", { waits: false });
    expect(lines(page)).toEqual(["Words not saved."]);
    await tellPage("saved", "c1", { waits: true });
    expect(lines(page)).toEqual(["Words not saved."]);
    await tellPage("saved", "c1", { waits: false });
    expect(lines(page)).toEqual([]);
  });

  it("a season created, then another by another name; the same form sent again takes it away", async () => {
    const page = await open();
    const type = async (value) => {
      await tell(
        q(page, '[data-form="new-season"][data-field="name"]'),
        "change",
        { value }
      );
      const save = slow(saveRecords);
      byId(page, "create-season").click();
      await settle();
      return save;
    };
    const form = async () => {
      await inMenu(page, "new");
      page.shadowRoot.querySelectorAll("lightning-input").forEach((input) => {
        input.reportValidity = () => true;
      });
    };
    await form();
    await (await type("Fall")).fail();
    expect(lines(page)).toHaveLength(1);
    const again = await type("Winter");
    expect(lines(page)).toEqual([]);
    await toSeason2();
    await again.fail();
    await form();
    await type("Spring");
    expect(lines(page)).toHaveLength(1);
  });

  it("the messages scroll in a box the keyboard reaches", async () => {
    const page = await open();
    await (await creating(page)).fail();
    const box = byId(page, "error");
    expect(box.tabIndex).toBe(0);
    expect(box.classList.contains("refusal-lines")).toBe(true);
    expect(box.getAttribute("aria-label")).toBe("Messages");
  });
});

it("CORE-6.39, WEEK-6.7: a save whose screen has gone still has Saved Versions and both schedules read their versions again", async () => {
  const page = await open();
  const save = slow(saveRecords);
  const host = document.createElement("div");
  q(page, "c-roots").shadowRoot.appendChild(host);
  savingNow(host, saveRecords(), {
    work: "finalize r1",
    done: () => "Finalized.",
    failed: () => "Not finalized."
  });
  host.remove();
  const again = jest.fn();
  const screens = ["schedules", "manual-build", "generated-schedule"];
  jest
    .spyOn(byId(page, "schedules"), "readAgain")
    .mockImplementation(() => again("schedules"));
  ["manual-build", "generated-schedule"].forEach((id) =>
    jest
      .spyOn(byId(page, id), "readVersions")
      .mockImplementation(() => again(id))
  );
  await save.answer({});
  await settle(12);
  expect(again.mock.calls.flat().sort()).toEqual([...screens].sort());
});

it("CORE-6.39, CORE-6.40: a change not made, a schedule's late failure and a failed read share one alert, and Close takes them all", async () => {
  const page = await open();
  const lines = () =>
    [...page.shadowRoot.querySelectorAll('[role="alert"] p')].map(
      (line) => line.textContent
    );
  const save = await creating(page);
  await save.fail();
  await tell(q(page, "c-generated-schedule"), "leftproblem", {
    message: "In Week 1: Swim wasn't saved."
  });
  getSeasonSetup.mockRejectedValueOnce(OFFLINE);
  await pick(page, "season", "s2");
  expect(lines()).toEqual([
    expect.stringContaining("not created"),
    "In Week 1: Swim wasn't saved.",
    expect.stringContaining("Offline.")
  ]);
  expect(page.shadowRoot.querySelectorAll('[role="alert"]')).toHaveLength(1);
  // The next season is read well: only what was said of the read goes.
  await pick(page, "season", "s1");
  expect(lines()).toHaveLength(2);
  // Another screen's refusal goes nearer the foot: these stay, above it.
  const other = { error: "Other." };
  floatRefusal(other, "Other.");
  await settle();
  expect(lines()).toHaveLength(2);
  byId(page, "error-close").click();
  await settle();
  expect(lines()).toEqual([]);
  expect(byId(page, "error-close")).toBeNull();
});

it("CORE-6.39: a first camp created while a link is followed opens, not left on the first-visit form", async () => {
  getCamps.mockImplementation(async () => nsRecord([]));
  const page = await open();
  byId(page, "camp-name").reportValidity = () => true;
  const save = slow(saveRecords);
  page.shadowRoot.querySelector("lightning-button").click();
  await settle();
  await link({ c__camp: "c2", c__season: "o1" });
  getCamps.mockImplementation(async () => nsRecord([WILLOW]));
  await save.answer(["c1"]);
  await settle(12);
  expect(byId(page, "camp-name").textContent).toBe("Camp Willow");
  expect(toastsSaid()).toHaveLength(1);
});

it("CORE-6.39: a second pick while the pickers are held is read out again, in the same words", async () => {
  const page = await open();
  const save = await creating(page);
  const heard = [];
  const pickHeld = async () => {
    await pick(page, "season", "s2");
    heard.push(byId(page, "held-said").textContent);
  };
  await pickHeld();
  await pickHeld();
  expect(heard[1]).not.toBe(heard[0]);
  expect(heard.map((text) => text.trim())).toEqual([HELD, HELD]);
  await save.fail();
});

it("CORE-6.39: a held picker has why as its description, and each press says it again", async () => {
  const page = await open();
  const picker = byId(page, "season-picker");
  const press = async (event) => {
    picker.dispatchEvent(event);
    await settle();
    return byId(page, "held").textContent;
  };
  const click = () => new MouseEvent("click", { bubbles: true });
  const key = (name) =>
    new KeyboardEvent("keydown", { key: name, bubbles: true });
  expect((await press(click())).trim()).toBe("");
  expect(byId(page, "held-why")).toBeNull();
  const save = await creating(page);
  expect(byId(page, "held-why").textContent).toBe(HELD);
  for (const which of ["season-picker", "camp-picker"]) {
    expect(byId(page, which).getAttribute("aria-describedby")).toMatch(
      /^held-why/
    );
  }
  const first = await press(click());
  const second = await press(key("Enter"));
  expect([first.trim(), second.trim()]).toEqual([HELD, HELD]);
  expect(second).not.toBe(first);
  // Passing by it says nothing more; the pick a click makes, with that click, does.
  expect(await press(key("Tab"))).toBe(second);
  picker.dispatchEvent(new CustomEvent("change", { detail: { value: "s2" } }));
  expect(await press(click())).not.toBe(second);
  await save.fail();
  expect(byId(page, "held-why")).toBeNull();
  expect(picker.getAttribute("aria-describedby")).toBeNull();
});

describe("CORE-6.39: a question that closes because another season opened is said in the status line", () => {
  const leftSaid = (page) => byId(page, "left-said").textContent;

  it("an ordinary question; gone as the next one is asked", async () => {
    const page = await open();
    await tell(table(page, "weeks"), "delete", {
      recordId: "w1",
      label: "Week 1"
    });
    const { heading } = q(page, "c-ask");
    expect(leftSaid(page)).toBe("");
    await toSeason2();
    expect(q(page, "c-ask")).toBeNull();
    expect(leftSaid(page)).toBe(
      `"${heading}" was closed: another season is open now.`
    );
    await tell(table(page, "locations"), "merge", { recordIds: ["l1", "l2"] });
    expect(leftSaid(page)).toBe("");
  });

  it("Same location?", async () => {
    const page = await open();
    await tell(table(page, "locations"), "merge", { recordIds: ["l1", "l2"] });
    await toSeason2();
    expect(leftSaid(page)).toBe(
      '"Same location?" was closed: another season is open now.'
    );
  });

  it("nothing open, or a merge already on its way: nothing is said of a question", async () => {
    const page = await open();
    await toSeason2();
    expect(leftSaid(page)).toBe("");
    await tell(table(page, "locations"), "merge", { recordIds: ["l1", "l2"] });
    slow(mergeLocations);
    await tell(q(page, "c-same-location"), "merge", {
      keepId: "l1",
      groupsThatFit: 1
    });
    await toSeason1();
    expect(leftSaid(page)).toBe("");
  });
});

describe("CORE-6.39: a special day put on, or taken off, a day", () => {
  const DAY = { Id: "sd1", Name: "Visiting Day" };
  async function openDetails(dates = []) {
    getSeasonSetup.mockImplementation(async ({ seasonId }) => ({
      ...setupOf(seasonId),
      special: {
        specialDays: [nsRecord(DAY)],
        specialEvents: [],
        briefs: dates
      }
    }));
    const page = await open();
    const details = byId(page, "special-details");
    details.open("sd1");
    await settle();
    return {
      page,
      press: async (id) => {
        details.shadowRoot.querySelector(`[data-id="${id}"]`).click();
        await settle();
      }
    };
  }

  it("holds the pickers", async () => {
    const { page, press } = await openDetails();
    const save = slow(putOnDay);
    await press("put-on-day");
    await press("put");
    await pick(page, "season", "s2");
    expect(byId(page, "held").textContent.trim()).toBe(HELD);
    expect(seasonShown(page)).toBe("s1");
    await save.fail();
  });

  it.each([
    ["refused", (save) => save.fail(), "Visiting Day wasn't put on a day."],
    [
      "asked which to keep",
      (save) => save.answer({ asks: "Use this one instead?" }),
      "Visiting Day wasn't put on a day. That day has another one."
    ]
  ])(
    "%s once a link opened another season: said there",
    async (_, end, why) => {
      const { page, press } = await openDetails();
      const save = slow(putOnDay);
      await press("put-on-day");
      await press("put");
      await toSeason2();
      await end(save);
      await settle(12);
      expect(said(page)).toContain(why);
    }
  );
});
