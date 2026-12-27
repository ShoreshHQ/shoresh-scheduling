import { createElement } from "lwc";
import Roots from "c/roots";
import { buildTerms } from "c/terms";
import { setupProblems } from "c/setupRules";
import { nsRecord } from "test-support/namespace";
import getTable from "@salesforce/apex/RootsController.getTable";
import { flush } from "test-support/flush";
import { nameHoldsWhatIsSeen, seenOn } from "test-support/label-in-name";

const LABELS = [
  { term: "Group", singular: "Bunk", plural: "Bunks", isCustom: true },
  { term: "Division", singular: "Unit", plural: "Units", isCustom: true },
  { term: "Elective", singular: "Chug", plural: "Chugim", isCustom: true },
  {
    term: "Activity",
    singular: "Activity",
    plural: "Activities",
    isCustom: false
  },
  {
    term: "Location",
    singular: "Location",
    plural: "Locations",
    isCustom: false
  },
  {
    term: "TimeBlock",
    singular: "Time block",
    plural: "Time Blocks",
    isCustom: false
  },
  { term: "Week", singular: "Week", plural: "Weeks", isCustom: false },
  {
    term: "FixedActivity",
    singular: "Fixed activity",
    plural: "Fixed Activities",
    isCustom: false
  },
  { term: "Season", singular: "Season", plural: "Seasons", isCustom: false },
  {
    term: "RainPlan",
    singular: "Rain plan",
    plural: "Rain plans",
    isCustom: false
  }
];
const terms = buildTerms(LABELS);

const bunks = (n) =>
  [...Array(n)].map((_, i) => ({ Id: `g${i}`, Name: `Bunk ${i + 1}` }));

// A made-up camp: no real campers or staff.
const SETUP = {
  season: {
    Id: "s1",
    Name: "Summer 2026",
    StartDate__c: "2026-06-29",
    EndDate__c: "2026-08-07"
  },
  labels: LABELS,
  weeks: [
    {
      Id: "w1",
      Name: "Week 1",
      StartDate__c: "2026-06-29",
      EndDate__c: "2026-07-03"
    },
    {
      Id: "w2",
      Name: "Week 2",
      StartDate__c: "2026-07-06",
      EndDate__c: "2026-07-10"
    }
  ],
  programs: [
    {
      program: { Name: "Main", Monday__c: true, Friday__c: false },
      timeBlocks: [
        {
          Id: "b1",
          Name: "Period 1",
          StartTime__c: 32400000,
          EndTime__c: 35100000
        },
        {
          Id: "b2",
          Name: "Lunch",
          StartTime__c: 43200000,
          EndTime__c: 45900000
        }
      ],
      fixedActivities: [{ Name: "Flagpole", TimeBlock__c: "b2" }],
      divisions: [
        { division: { Id: "d1", Name: "Juniors" }, groups: bunks(6) },
        { division: { Id: "d2", Name: "Seniors" }, groups: [] }
      ]
    }
  ],
  locations: [{ Id: "l1", Name: "Pool", GroupsThatFit__c: 1 }],
  activities: [
    { Id: "a1", Name: "Swim", Location__c: "l1", GroupsAtOnce__c: 1 },
    { Id: "a2", Name: "Soccer", Outdoor__c: true }
  ]
};

const TABLE = {
  thisWeekId: "w2",
  shownWeekId: "w2",
  builtWeekIds: ["w1", "w2"],
  manual: {
    groups: ["Bunk 1", "Bunk 2", "Bunk 3"],
    rows: [
      {
        startTime: "09:00",
        cells: [
          { name: "Swim", locked: true },
          { name: "Soccer", locked: false },
          { name: "", locked: false }
        ]
      },
      { startTime: "12:00", fixed: "Flagpole", cells: [] }
    ]
  },
  generated: null,
  seats: [{ name: "Archery", seats: 12, taken: 9, minimum: null }],
  latestVersion: {
    name: "Friday swap",
    weekId: "w2",
    savedAt: "2026-07-09T14:15:00.000Z",
    published: false
  }
};

async function render(setup = SETUP, { active = true, problems, table } = {}) {
  if (table) {
    getTable.mockResolvedValue(table);
  }
  const element = createElement("c-roots", { is: Roots });
  element.setup = nsRecord(setup);
  element.terms = terms;
  element.problems = problems || setupProblems(nsRecord(setup), terms);
  element.active = active;
  document.body.appendChild(element);
  await flush();
  return element;
}

const $ = (element, selector) => element.shadowRoot.querySelector(selector);
const $$ = (element, selector) => [
  ...element.shadowRoot.querySelectorAll(selector)
];
const card = (element, key) => $(element, `[data-card="${key}"]`);
const glimpseOf = (element, key) =>
  card(element, key).querySelector("c-roots-glimpse");
const wordsOf = (element, key) =>
  [...glimpseOf(element, key).shadowRoot.querySelectorAll("text")].map((t) =>
    t.textContent.trim()
  );

beforeEach(() => {
  getTable.mockReset();
  getTable.mockResolvedValue(TABLE);
});

afterEach(() => {
  while (document.body.firstChild) {
    document.body.removeChild(document.body.firstChild);
  }
});

describe("c-roots: the table", () => {
  it("puts the cursor on its heading when the page opens it", async () => {
    const element = await render();
    element.focusHeading();
    expect(element.shadowRoot.activeElement).toBe($(element, "[data-heading]"));
  });

  it("lies on the living dot field (wiki decision 49), its cards covering the dots", async () => {
    const element = await render();
    const fields = $$(element, "c-dot-field");
    expect(fields).toHaveLength(1);
    expect(fields[0].solid).toBe(true);
    expect(fields[0].querySelector('[data-id="table"]')).not.toBeNull();
  });

  it("holds the menu's three sections as melds, in its order, every card in the camp's words", async () => {
    const element = await render();
    const melds = $$(element, "[data-meld]");
    expect(melds.map((m) => m.getAttribute("aria-label"))).toEqual([
      "Camp",
      "Activities & Events",
      "Schedules"
    ]);
    expect(
      melds.map((m) =>
        [...m.querySelectorAll("[data-card]")].map((c) =>
          c.getAttribute("aria-label")
        )
      )
    ).toEqual([
      [
        "Weeks, 2026. 2 weeks with a schedule.",
        "Programs",
        "Units",
        "Bunks",
        "Time Blocks",
        "Locations",
        "Staff Members",
        "Camp Words"
      ],
      [
        "Activities",
        "Fixed Activities",
        "Recurring Activities",
        "Special Events",
        "Chugim"
      ],
      [
        "Generated Schedule, week 2",
        "Manual Build, week 2",
        "Chug Seats",
        "Saved Versions"
      ]
    ]);
  });

  it("every card's spoken name holds every word its label shows, the small tag beside it too (WCAG 2.5.3)", async () => {
    const element = await render();
    const cards = $$(element, "button[data-card]");
    expect(cards.length).toBeGreaterThan(10);
    cards.forEach((one) => {
      expect(nameHoldsWhatIsSeen(one)).toBe(true);
    });
    // The year and the week are seen beside the name, so they are in it.
    const small = cards.filter((one) => one.querySelector("small"));
    expect(small.map((one) => one.dataset.card)).toEqual([
      "weeks",
      "generatedSchedule",
      "manualBuild"
    ]);
    // axe joins the name and its tag with only the space the markup gives them.
    expect(seenOn(small[0])).toBe("Weeks 2026");
  });

  it("the Schedules title is a doorway to the season's weeks; the others are plain names", async () => {
    const element = await render();
    const doors = $$(element, "button.mlabel");
    expect(doors.map((d) => d.textContent.trim())).toEqual(["Schedules"]);
    const handler = jest.fn();
    element.addEventListener("navigate", handler);
    doors[0].click();
    expect(handler.mock.calls[0][0].detail).toEqual({
      screen: "scheduleWeeks"
    });
  });

  it("each card opens its real screen, from the card", async () => {
    const element = await render();
    const handler = jest.fn();
    element.addEventListener("navigate", handler);
    ["groups", "manualBuild", "electives"].forEach((key) =>
      card(element, key).click()
    );
    expect(handler.mock.calls.map((c) => c[0].detail)).toEqual([
      { screen: "groups", fromCard: "groups" },
      { screen: "manualBuild", fromCard: "manualBuild" },
      { screen: "electives", fromCard: "electives" }
    ]);
  });

  it("reads its table in one request each time it is shown, never while hidden", async () => {
    const element = await render(SETUP, { active: false });
    expect(getTable).not.toHaveBeenCalled();
    element.active = true;
    await flush();
    expect(getTable).toHaveBeenCalledTimes(1);
    expect(getTable).toHaveBeenCalledWith({ seasonId: "s1" });
    element.active = false;
    element.active = true;
    await flush();
    expect(getTable).toHaveBeenCalledTimes(2);
  });

  it("says so when its table can't be read, and still draws what the setup holds", async () => {
    getTable.mockRejectedValue({ body: { message: "No access." } });
    const element = createElement("c-roots", { is: Roots });
    const toasts = jest.fn();
    element.addEventListener("lightning__showtoast", toasts);
    element.setup = nsRecord(SETUP);
    element.terms = terms;
    element.problems = [];
    element.active = true;
    document.body.appendChild(element);
    await flush();
    expect(toasts).toHaveBeenCalledTimes(1);
    expect(toasts.mock.calls[0][0].detail).toMatchObject({
      title: "Roots could not read your schedules",
      variant: "error"
    });
    expect(wordsOf(element, "activities")).toEqual(["Swim", "Soccer"]);
  });

  it("draws every face from the camp's own data", async () => {
    const element = await render();
    // Weeks: the season's first and last days, the season's year beside the name.
    expect(wordsOf(element, "weeks")).toEqual(
      expect.arrayContaining(["JUN 29", "JUL 10", "1", "2"])
    );
    expect(
      card(element, "weeks").querySelector("small").textContent.trim()
    ).toBe("2026");
    // This week (the table's) wears the highlight.
    const bars = [
      ...glimpseOf(element, "weeks").shadowRoot.querySelectorAll("rect.fhl")
    ];
    expect(bars).toHaveLength(1);
    // Activities by name; one with no place is an outline.
    expect(wordsOf(element, "activities")).toEqual(["Swim", "Soccer"]);
    expect(
      glimpseOf(element, "activities").shadowRoot.querySelectorAll("rect.dash")
    ).toHaveLength(1);
    // Locations: Pool and what is held there, then what waits for a place.
    expect(wordsOf(element, "locations")).toEqual(["Pool", "Swim", "Soccer"]);
    // Camp words: the standard word, then the camp's own.
    expect(wordsOf(element, "campWords")).toEqual(
      expect.arrayContaining([
        "Group",
        "Bunk",
        "Division",
        "Unit",
        "Elective",
        "Chug"
      ])
    );
    // Manual Build: the shown week's day, by bunk, with Flagpole across.
    expect(
      card(element, "manualBuild").querySelector("small").textContent.trim()
    ).toBe("WEEK 2");
    expect(wordsOf(element, "manualBuild")).toEqual(
      expect.arrayContaining(["Bunk 1", "9:00", "Swim", "Soccer", "Flagpole"])
    );
    // Seats and the latest saved version.
    expect(wordsOf(element, "electiveSeats")).toEqual(["Archery"]);
    expect(wordsOf(element, "schedules")).toEqual([
      "Week 2 · Friday swap",
      "JUL 9"
    ]);
  });

  it("an empty camp's cards show what is missing by its outline, with no words", async () => {
    getTable.mockResolvedValue({});
    const element = await render({
      season: { Id: "s1", Name: "Summer 2026" },
      labels: [],
      weeks: [],
      programs: [],
      locations: [],
      activities: []
    });
    [
      "weeks",
      "activities",
      "manualBuild",
      "generatedSchedule",
      "electiveSeats"
    ].forEach((key) => {
      expect(wordsOf(element, key)).toEqual([]);
      expect(
        glimpseOf(element, key).shadowRoot.querySelectorAll("rect.dash").length
      ).toBeGreaterThan(0);
    });
  });

  it("is accessible", async () => {
    const element = await render();
    await expect(element).toBeAccessible();
  });
});

const handOf = (element) => $(element, "c-roots-hand");
const handCards = (element) => [
  ...handOf(element).shadowRoot.querySelectorAll("[data-hand]:not([data-gone])")
];

describe("c-roots: the hand, what needs a look (slice R2)", () => {
  it("deals what needs a look in this camp once the table is read, each card saying what is off", async () => {
    const element = await render({ ...SETUP, weeks: [] });
    const cards = handCards(element);
    const group = handOf(element).shadowRoot.querySelector('[data-id="hand"]');
    expect(group.getAttribute("role")).toBe("group");
    expect(group.getAttribute("aria-label")).toBe("Needs a look");
    // Every signal the attention list had, in the menu's order of the screens that fix them.
    expect(cards.map((c) => c.getAttribute("aria-label"))).toEqual([
      "Weeks, none yet. Summer 2026: No weeks yet.",
      "Bunks, SENIORS, none yet. Seniors: No Bunks yet.",
      "Soccer, ACTIVITIES, no location.",
      "Soccer, ACTIVITIES, no rain plan. Soccer: Outdoors and has no rain plan.",
      expect.stringMatching(
        /^Flagpole, FIXED ACTIVITIES, its time block changed\. Flagpole: /
      )
    ]);
    const face = cards[1].querySelector("c-roots-hand-face");
    expect(face.card).toMatchObject({
      name: "Bunks",
      small: "SENIORS",
      off: "none yet"
    });
  });

  it("opens the exact thing a card is about, grown out of the card", async () => {
    const element = await render(SETUP, {
      table: { ...TABLE, soonWeekIds: ["w2"], builtWeekIds: ["w1"] }
    });
    const handler = jest.fn();
    element.addEventListener("navigate", handler);
    const week = handCards(element).find(
      (c) => c.dataset.hand === "hand:weekNotBuilt|w2"
    );
    week.click();
    expect(handler.mock.calls[0][0].detail).toEqual({
      screen: "scheduleWeeks",
      fromCard: "hand:weekNotBuilt|w2",
      weekId: "w2"
    });
  });

  it("is an empty hand while all is calm, and says so to a screen reader", async () => {
    // Every activity has its place; nothing else is off.
    const element = await render(
      {
        ...SETUP,
        activities: SETUP.activities.map((a) => ({ ...a, Location__c: "l1" }))
      },
      { problems: [] }
    );
    expect(handCards(element)).toHaveLength(0);
    const calm = handOf(element).shadowRoot.querySelector('[data-id="calm"]');
    expect(calm.getAttribute("role")).toBe("status");
    expect(calm.textContent).toBe("Nothing needs a look");
  });

  it("reads its table again when the season is read again while it is shown, as after an Undo pressed there", async () => {
    const element = await render(SETUP, {
      table: { ...TABLE, noted: [{ kind: "T", name: "Zoo Trip" }] }
    });
    const shown = () => handCards(element).map((c) => c.dataset.hand);
    const trip = shown().find((key) => /Zoo Trip/i.test(key));
    expect(trip).toBeTruthy();
    getTable.mockResolvedValue(TABLE);
    // The page hands over the season as it is now: the trip went with the import.
    element.setup = nsRecord({ ...SETUP });
    await flush();
    expect(getTable).toHaveBeenCalledTimes(2);
    expect(shown()).not.toContain(trip);
    // Drawn again with the same season, it asks nothing.
    element.problems = [...element.problems];
    await flush();
    expect(getTable).toHaveBeenCalledTimes(2);
  });

  it("holds still while Roots is away, and changes on the next visit once the table is read", async () => {
    const element = await render();
    const before = handCards(element).map((c) => c.dataset.hand);
    expect(before).toContain("hand:noRainPlan|activities");
    // Away on a screen: the rain plan is given.
    element.active = false;
    const fixed = {
      ...SETUP,
      activities: SETUP.activities.map((a) => {
        return a.Id === "a2" ? { ...a, RainPlan__c: "a1" } : a;
      })
    };
    element.setup = nsRecord(fixed);
    element.problems = setupProblems(nsRecord(fixed), terms);
    await flush();
    expect(handCards(element).map((c) => c.dataset.hand)).toEqual(before);
    // Back on Roots: nothing changes until this showing's table is read.
    let answer;
    getTable.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      })
    );
    element.active = true;
    await flush();
    expect(handCards(element).map((c) => c.dataset.hand)).toEqual(before);
    answer(TABLE);
    await flush();
    expect(handCards(element).map((c) => c.dataset.hand)).not.toContain(
      "hand:noRainPlan|activities"
    );
  });

  it("keeps what the table fed when a later read fails, rather than playing it away", async () => {
    const element = await render(SETUP, {
      table: { ...TABLE, soonWeekIds: ["w2"], builtWeekIds: ["w1"] }
    });
    expect(handCards(element).map((c) => c.dataset.hand)).toContain(
      "hand:weekNotBuilt|w2"
    );
    element.active = false;
    getTable.mockRejectedValue({ body: { message: "Offline" } });
    element.active = true;
    await flush();
    expect(handCards(element).map((c) => c.dataset.hand)).toContain(
      "hand:weekNotBuilt|w2"
    );
  });

  it("never deals one season's table into another's hand when the new read fails", async () => {
    const element = await render(SETUP, {
      table: {
        ...TABLE,
        shortSeats: [{ name: "Ropes", fewest: 5, minimum: 6, seats: 12 }]
      }
    });
    expect(handCards(element).map((c) => c.dataset.hand)).toContain(
      "hand:seatsShort|"
    );
    getTable.mockRejectedValue({ body: { message: "Offline" } });
    element.setup = nsRecord({
      ...SETUP,
      season: { ...SETUP.season, Id: "s2" }
    });
    await flush();
    expect(handCards(element).map((c) => c.dataset.hand)).not.toContain(
      "hand:seatsShort|"
    );
  });

  it("is accessible with cards in hand", async () => {
    const element = await render({ ...SETUP, weeks: [] });
    expect(handCards(element).length).toBeGreaterThan(0);
    await expect(element).toBeAccessible();
  });
});

describe("c-roots: the camp's workbook", () => {
  it("a camp with setup: the import recedes to Re-import last year, and still opens", async () => {
    const element = await render();
    const imports = $$(element, 'lightning-button[data-id="import"]');
    expect(imports.map((b) => b.label)).toEqual(["Re-import Last Year"]);
    const handler = jest.fn();
    element.addEventListener("navigate", handler);
    imports[0].click();
    expect(handler.mock.calls[0][0].detail).toEqual({ screen: "import" });
  });

  it("an empty camp: Import last year is the first thing to do", async () => {
    const element = await render({
      ...SETUP,
      programs: [{ program: { Name: "Main" }, timeBlocks: [], divisions: [] }]
    });
    const imports = $$(element, 'lightning-button[data-id="import"]');
    expect(imports.map((b) => [b.label, b.variant])).toEqual([
      ["Import Last Year", "brand"]
    ]);
  });

  it("shows the last import with Undo last import, which asks the page to undo it", async () => {
    const element = await render({
      ...SETUP,
      lastImport: {
        Id: "im1",
        Files__c: "maple-grove.xlsx",
        CreatedDate: "2027-06-20T14:00:00.000Z"
      }
    });
    const line = $(element, '[data-id="last-import"]');
    // No questions button: the row asks for no room for one.
    expect(line.className).toBe("last-import");
    expect(line.textContent).toContain("Last import: maple-grove.xlsx");
    // One quiet row beside the buttons: the file, the time under it, the whole line on hover.
    const when = new Date("2027-06-20T14:00:00.000Z").toLocaleString(
      undefined,
      { dateStyle: "medium", timeStyle: "short" }
    );
    expect(line.querySelector(".last-when").textContent).toBe(when);
    expect(line.querySelector(".last-words").title).toBe(
      `Last import: maple-grove.xlsx, ${when}`
    );
    // What Undo does: said in its confirmation, and here to a screen reader.
    const said = line.querySelector(".slds-assistive-text");
    expect(said.textContent).toContain(
      "Anything you have edited since stays as it is."
    );
    const handler = jest.fn();
    element.addEventListener("undoimport", handler);
    $(element, 'lightning-button[data-id="undo-import"]').click();
    expect(handler.mock.calls[0][0].detail).toEqual({
      importId: "im1",
      files: "maple-grove.xlsx"
    });
  });

  it("INGEST-5.5: the last import's questions kept for later wait on Roots, and open Import last year on them", async () => {
    const element = await render({
      ...SETUP,
      lastImport: {
        Id: "im1",
        Files__c: "maple-grove.xlsx",
        CreatedDate: "2027-06-20T14:00:00.000Z",
        Open__c: JSON.stringify([
          { key: "kind|Swim", title: "Is Swim at a set time?" },
          { key: "division|CIT", title: "CIT" }
        ])
      }
    });
    const button = $(element, 'lightning-button[data-id="import-questions"]');
    expect(button.label).toBe("2 import questions left");
    const handler = jest.fn();
    element.addEventListener("navigate", handler);
    button.click();
    expect(handler.mock.calls[0][0].detail).toEqual({
      screen: "import",
      resumeImport: "im1"
    });
  });

  it("API-2.2, API-4.1: a batch from another system shows its questions on Roots, with no file to reopen", async () => {
    const element = await render({
      ...SETUP,
      lastImport: {
        Id: "im2",
        Files__c: "Elective choices from CampMinder",
        CreatedDate: "2027-06-20T14:00:00.000Z",
        Open__c: JSON.stringify([
          {
            key: "incoming|choices|a0X1",
            title:
              "Maya Cohen's choices for Chugim · Week 1 were changed in Shoresh."
          }
        ])
      }
    });
    expect($(element, '[data-id="incoming-questions"]')).toBeNull();
    // The questions button is in the row: it asks for its room beside the buttons.
    expect($(element, '[data-id="last-import"]').className).toBe(
      "last-import last-import_open"
    );
    const handler = jest.fn();
    element.addEventListener("navigate", handler);
    const button = $(element, 'lightning-button[data-id="import-questions"]');
    expect(button.label).toBe("1 import question left");
    button.click();
    await Promise.resolve();
    expect(handler).not.toHaveBeenCalled();
    const list = $(element, '[data-id="incoming-questions"]');
    expect(list.textContent).toContain(
      "Maya Cohen's choices for Chugim · Week 1 were changed in Shoresh."
    );
  });

  it("API-6.7: the closing line that more questions couldn't be kept is shown, never counted as a question", async () => {
    const element = await render({
      ...SETUP,
      lastImport: {
        Id: "im3",
        Files__c: "Campers from CampMinder",
        CreatedDate: "2027-06-20T14:00:00.000Z",
        Open__c: JSON.stringify([
          {
            key: "incoming|choices|a0X1",
            title:
              "Maya Cohen's choices for Chugim · Week 1 were changed in Shoresh."
          },
          {
            key: "incoming|more",
            title: "More questions from this system couldn't be kept here."
          }
        ])
      }
    });
    const button = $(element, 'lightning-button[data-id="import-questions"]');
    expect(button.label).toBe("1 import question left");
    button.click();
    await Promise.resolve();
    expect($(element, '[data-id="incoming-questions"]').textContent).toContain(
      "More questions from this system couldn't be kept here."
    );
  });

  it("INGEST-5.5 counter-case: an import with no questions left shows none", async () => {
    const element = await render({
      ...SETUP,
      lastImport: {
        Id: "im1",
        Files__c: "maple-grove.xlsx",
        CreatedDate: "2027-06-20T14:00:00.000Z"
      }
    });
    expect(
      $(element, 'lightning-button[data-id="import-questions"]')
    ).toBeNull();
  });

  it("shows no last import when there is none", async () => {
    const element = await render();
    expect($(element, '[data-id="last-import"]')).toBeNull();
  });

  it("Download worksheet saves every list and the extra sheets in one file", async () => {
    const XLSX = require("xlsx");
    window.XLSX = XLSX;
    const blobs = new Map();
    URL.createObjectURL = (blob) => {
      blobs.set("blob:test", blob);
      return "blob:test";
    };
    URL.revokeObjectURL = () => undefined;
    const saved = [];
    const spy = jest
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(function click() {
        saved.push(this);
      });
    const element = await render({
      ...SETUP,
      season: { Id: "s1", Name: "Summer 2027" }
    });
    const button = $(element, 'lightning-button[data-id="download-workbook"]');
    // The desktop's word (RootsHomeScreen.jsx, ImportScreen.jsx: "Download Worksheet").
    expect(button.label).toBe("Download Worksheet");
    button.click();
    await flush();
    expect(saved).toHaveLength(1);
    expect(saved[0].download).toBe("Summer 2027 - worksheet.xlsx");
    const bytes = await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(new Uint8Array(reader.result));
      reader.readAsArrayBuffer(blobs.get(saved[0].href));
    });
    const wb = XLSX.read(bytes, { type: "array" });
    expect(wb.SheetNames).toContain("Which weeks");
    spy.mockRestore();
    delete window.XLSX;
    delete URL.createObjectURL;
    delete URL.revokeObjectURL;
  });
});

// ---------- motion: the browser's clock and size, made up ----------

describe("c-roots: the melds move", () => {
  const realMatchMedia = window.matchMedia;
  let media;
  let frames;
  let nextFrame;
  let time;

  beforeEach(() => {
    media = { reduce: false, coarse: false };
    frames = new Map();
    nextFrame = 1;
    time = 1000;
    window.matchMedia = jest.fn((query) => ({
      get matches() {
        return query.includes("reduced-motion") ? media.reduce : media.coarse;
      },
      addEventListener: () => {},
      removeEventListener: () => {}
    }));
    window.requestAnimationFrame = jest.fn((fn) => {
      const id = nextFrame++;
      frames.set(id, fn);
      return id;
    });
    window.cancelAnimationFrame = jest.fn((id) => frames.delete(id));
    jest.spyOn(performance, "now").mockImplementation(() => time);
  });

  afterEach(() => {
    window.matchMedia = realMatchMedia;
    delete window.requestAnimationFrame;
    delete window.cancelAnimationFrame;
    jest.restoreAllMocks();
  });

  /** Runs the frames asked for, 16 ms apart, for ms. */
  function run(ms) {
    for (let t = 0; t < ms; t += 16) {
      time += 16;
      const due = [...frames.entries()];
      frames.clear();
      const now = time;
      due.forEach(([, fn]) => fn(now));
    }
  }

  /** Gives the table a size (jsdom has no layout) and lays it out. */
  async function sized(element, w = 1200, h = 640) {
    const table = $(element, '[data-id="table"]');
    Object.defineProperty(table, "clientWidth", {
      value: w,
      configurable: true
    });
    Object.defineProperty(table, "clientHeight", {
      value: h,
      configurable: true
    });
    window.dispatchEvent(new CustomEvent("resize"));
    run(2000);
    await flush();
    return table;
  }

  const scaleOf = (b) => {
    const m = /scale\(([\d.]+)\)/.exec(b.style.transform);
    return m ? Number(m[1]) : null;
  };
  const xOf = (b) => {
    const m = /translate\((-?[\d.]+)px/.exec(b.style.transform);
    return m ? Number(m[1]) : null;
  };
  const meld = (element, key) => $(element, `[data-meld="${key}"]`);

  it("at rest, each meld lies slightly fanned: three cards show, the rest wait behind", async () => {
    const element = await render();
    await sized(element);
    ["camp", "activities", "schedules"].forEach((key) => {
      const cards = [...meld(element, key).querySelectorAll("[data-card]")];
      expect(cards.filter((c) => !c.hasAttribute("data-gone"))).toHaveLength(3);
      expect(cards.filter((c) => c.hasAttribute("data-front"))).toHaveLength(1);
    });
    // The menu's order left to right: Camp, Activities & Events, Schedules.
    expect(xOf(card(element, "weeks"))).toBeLessThan(
      xOf(card(element, "activities"))
    );
    expect(xOf(card(element, "activities"))).toBeLessThan(
      xOf(card(element, "manualBuild"))
    );
    expect(card(element, "weeks").hasAttribute("data-front")).toBe(true);
    expect(card(element, "manualBuild").hasAttribute("data-front")).toBe(true);
  });

  describe("the Schedules pile's front card", () => {
    const GENERATED = { ...TABLE.manual };
    const only = {
      ...TABLE,
      manual: null,
      generated: GENERATED,
      generatedLeads: true
    };
    const front = (element) =>
      [...meld(element, "schedules").querySelectorAll("[data-card]")]
        .filter((c) => c.hasAttribute("data-front"))
        .map((c) => c.dataset.card);
    const zOf = (element, key) => Number(card(element, key).style.zIndex);
    const names = (element) =>
      [...meld(element, "schedules").querySelectorAll("[data-card]")].map(
        (c) => [c.dataset.card, c.getAttribute("aria-label")]
      );

    it("is the card that holds a schedule: Generated Schedule when only it does", async () => {
      const element = await render(SETUP, { table: only });
      await sized(element);
      expect(front(element)).toEqual(["generatedSchedule"]);
      expect(zOf(element, "generatedSchedule")).toBeGreaterThan(
        zOf(element, "manualBuild")
      );
      // Its face shows the activities' names, not blank boxes.
      expect(wordsOf(element, "generatedSchedule")).toEqual(
        expect.arrayContaining(["Swim", "Soccer", "Flagpole"])
      );
    });

    it.each([
      ["only Manual Build holds one", { ...TABLE, generatedLeads: false }],
      [
        "both hold one",
        {
          ...TABLE,
          generated: GENERATED,
          generatedLeads: false
        }
      ],
      ["neither holds one", { ...TABLE, manual: null }]
    ])("stays Manual Build when %s", async (_, table) => {
      const element = await render(SETUP, { table });
      await sized(element);
      expect(front(element)).toEqual(["manualBuild"]);
    });

    it("never moves the keyboard order or the spoken order", async () => {
      const a = await render(SETUP, { table: only });
      const withGenerated = names(a);
      document.body.removeChild(a);
      const b = await render(SETUP, { table: TABLE });
      expect(names(b)).toEqual(withGenerated);
      expect(withGenerated.map(([key]) => key).slice(0, 2)).toEqual([
        "generatedSchedule",
        "manualBuild"
      ]);
    });

    /** The three cards' stack: where the front card rests, and how far the others are from it. */
    const xy = (element, key) => {
      const m = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(
        card(element, key).style.transform
      );
      return [Number(m[1]), Number(m[2])];
    };
    const insideItsPile = (element) => {
      const at = xy(element, front(element)[0]);
      return ["manualBuild", "generatedSchedule", "schedules"].every((key) => {
        const [x, y] = xy(element, key);
        return Math.abs(x - at[0]) < 100 && Math.abs(y - at[1]) < 100;
      });
    };

    it("a table that arrives after the pile is drawn puts it in order at once, with no glide", async () => {
      let arrive;
      getTable.mockReturnValue(new Promise((resolve) => (arrive = resolve)));
      const element = await render(SETUP);
      await sized(element);
      expect(front(element)).toEqual(["manualBuild"]);
      arrive(only);
      await flush();
      const at = () => [
        card(element, "generatedSchedule").style.transform,
        card(element, "manualBuild").style.transform,
        card(element, "schedules").style.transform
      ];
      const now = at();
      expect(front(element)).toEqual(["generatedSchedule"]);
      expect(insideItsPile(element)).toBe(true);
      run(2000);
      expect(at()).toEqual(now);
    });

    it("a table that arrives after Escape leaves the front card in its pile, as soon as before", async () => {
      let arrive;
      getTable.mockReturnValue(new Promise((resolve) => (arrive = resolve)));
      const element = await render(SETUP);
      await sized(element);
      card(element, "manualBuild").focus();
      run(1000);
      expect(meld(element, "schedules").hasAttribute("data-open")).toBe(true);
      element.shadowRoot.activeElement.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
      );
      run(300);
      arrive(only);
      await flush();
      run(1500);
      expect(meld(element, "schedules").hasAttribute("data-open")).toBe(false);
      expect(front(element)).toEqual(["generatedSchedule"]);
      expect(insideItsPile(element)).toBe(true);
    });

    it("after a read that failed, a later good read in the same showing puts the pile in order, once", async () => {
      getTable.mockRejectedValue({ body: { message: "Offline" } });
      const element = await render(SETUP);
      await sized(element);
      expect(front(element)).toEqual(["manualBuild"]);
      getTable.mockResolvedValue(only);
      element.setup = nsRecord({ ...SETUP, weeks: [...SETUP.weeks] });
      await flush();
      run(2000);
      expect(front(element)).toEqual(["generatedSchedule"]);
      // Read again, now holding Manual Build's: the card in front does not change under the eye.
      getTable.mockResolvedValue({ ...TABLE, generatedLeads: false });
      element.setup = nsRecord({ ...SETUP, weeks: [...SETUP.weeks] });
      await flush();
      run(2000);
      expect(front(element)).toEqual(["generatedSchedule"]);
    });

    it("does not move while Roots stays shown, only when it is drawn anew", async () => {
      const element = await render(SETUP, { table: TABLE });
      await sized(element);
      expect(front(element)).toEqual(["manualBuild"]);
      // The page reads the season again (an Undo pressed here): the table is read again.
      getTable.mockResolvedValue(only);
      element.setup = nsRecord({ ...SETUP, weeks: [...SETUP.weeks] });
      await flush();
      run(2000);
      await flush();
      expect(wordsOf(element, "generatedSchedule")).toContain("Swim");
      expect(front(element)).toEqual(["manualBuild"]);
      // Roots is shown anew.
      element.active = false;
      await flush();
      element.active = true;
      await flush();
      run(2000);
      await flush();
      expect(front(element)).toEqual(["generatedSchedule"]);
    });
  });

  it("on a short screen every meld's name stays on the table, clear of the cards above it", async () => {
    const element = await render();
    const H = 330;
    await sized(element, 1200, H);
    const yOf = (el) => {
      const m = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(
        el.style.transform
      );
      return m ? Number(m[2]) : null;
    };
    const labelTop = (key) =>
      yOf(meld(element, key).querySelector("[data-label]"));
    const cardsBottom = (key) =>
      Math.max(
        ...[...meld(element, key).querySelectorAll("[data-card]")]
          .filter((c) => !c.hasAttribute("data-gone"))
          .map((c) => {
            const s = scaleOf(c);
            const ch = parseFloat(
              $(element, '[data-id="table"]').style.getPropertyValue("--ch")
            );
            return yOf(c) + ch / 2 + (ch * s) / 2;
          })
      );
    // At rest, and with Camp open (the other two step aside, stacked on the right).
    ["camp", "activities", "schedules"].forEach((key) => {
      expect(labelTop(key)).toBeGreaterThanOrEqual(0);
    });
    card(element, "weeks").focus();
    run(2000);
    expect(meld(element, "camp").hasAttribute("data-open")).toBe(true);
    expect(labelTop("activities")).toBeGreaterThanOrEqual(0);
    // The lower stack's name (24 px tall) lies below the upper stack's cards.
    expect(labelTop("schedules")).toBeGreaterThan(cardsBottom("activities"));
  });

  it("tabbing into a meld fans it; the others ease aside, smaller", async () => {
    const element = await render();
    await sized(element);
    const before = scaleOf(card(element, "activities"));
    card(element, "weeks").focus();
    run(2000);
    expect(meld(element, "camp").hasAttribute("data-open")).toBe(true);
    // Every card of the open meld shows; the others are smaller than at rest.
    const camp = [...meld(element, "camp").querySelectorAll("[data-card]")];
    expect(camp.every((c) => !c.hasAttribute("data-gone"))).toBe(true);
    expect(scaleOf(card(element, "activities"))).toBeLessThan(before);
  });

  it("arrows move between a meld's cards, Escape closes it with the cursor on its front card", async () => {
    const element = await render();
    await sized(element);
    card(element, "weeks").focus();
    run(500);
    const press = (key) =>
      element.shadowRoot.activeElement.dispatchEvent(
        new KeyboardEvent("keydown", { key, bubbles: true })
      );
    press("ArrowRight");
    expect(element.shadowRoot.activeElement).toBe(card(element, "programs"));
    press("ArrowLeft");
    press("ArrowLeft");
    expect(element.shadowRoot.activeElement).toBe(card(element, "campWords"));
    press("Escape");
    run(500);
    expect(meld(element, "camp").hasAttribute("data-open")).toBe(false);
    expect(element.shadowRoot.activeElement).toBe(card(element, "weeks"));
    press("ArrowDown");
    expect(meld(element, "camp").hasAttribute("data-open")).toBe(true);
  });

  it("Tab after Escape opens the meld again, so the card the cursor lands on shows", async () => {
    const element = await render();
    await sized(element);
    card(element, "weeks").focus();
    run(500);
    element.shadowRoot.activeElement.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
    );
    run(500);
    expect(meld(element, "camp").hasAttribute("data-open")).toBe(false);
    // At rest the fourth card is gone from sight; Tab lands there next.
    expect(card(element, "groups").hasAttribute("data-gone")).toBe(true);
    card(element, "programs").focus();
    run(500);
    expect(meld(element, "camp").hasAttribute("data-open")).toBe(true);
    card(element, "groups").focus();
    run(500);
    expect(meld(element, "camp").hasAttribute("data-open")).toBe(true);
    expect(card(element, "groups").hasAttribute("data-gone")).toBe(false);
  });

  it("opens on hover intent and closes a moment after the pointer leaves", async () => {
    const element = await render();
    await sized(element);
    const m = meld(element, "activities");
    card(element, "activities").dispatchEvent(
      new CustomEvent("pointerover", { bubbles: true })
    );
    run(100);
    expect(m.hasAttribute("data-open")).toBe(false);
    run(200);
    expect(m.hasAttribute("data-open")).toBe(true);
    card(element, "activities").dispatchEvent(
      new CustomEvent("pointerout", { bubbles: true })
    );
    run(200);
    expect(m.hasAttribute("data-open")).toBe(true);
    run(300);
    expect(m.hasAttribute("data-open")).toBe(false);
  });

  it("moves continuously: a meld changing its mind bends from where its cards are", async () => {
    const element = await render();
    await sized(element);
    const b = card(element, "activities");
    const rest = xOf(b);
    card(element, "weeks").focus();
    run(120);
    const midway = xOf(b);
    // Part of the way toward the side; not snapped there.
    expect(midway).not.toBe(rest);
    card(element, "manualBuild").focus();
    run(16);
    // The next frame starts from where it was, not from its rest or its last target.
    expect(Math.abs(xOf(b) - midway)).toBeLessThan(40);
  });

  it("with reduced motion, nothing moves: every change is drawn at once, with no frames", async () => {
    media.reduce = true;
    const element = await render();
    await sized(element);
    frames.clear();
    card(element, "weeks").focus();
    expect(meld(element, "camp").hasAttribute("data-open")).toBe(true);
    expect(frames.size).toBe(0);
  });

  it("a card a screen grows out of hands its face to the sheet, and takes it back after", async () => {
    const element = await render();
    await sized(element);
    expect(element.hasCard("activities")).toBe(true);
    expect(element.hasCard("scheduleWeeks")).toBe(false);
    const pose = element.cardPose("activities");
    expect(pose.w).toBeGreaterThan(0);
    element.travel({ ...pose, p: 0.1 }, "activities");
    await flush();
    const face = card(element, "activities").querySelector('[data-id="face"]');
    expect(face.style.opacity).toBe("0");
    const sheet = $(element, '[data-id="sheet"]');
    expect(sheet.hidden).toBe(false);
    expect(sheet.getAttribute("aria-hidden")).toBe("true");
    expect(
      sheet.querySelector('[data-id="ghost"] .name-text').textContent
    ).toBe("Activities");
    element.endTravel();
    await flush();
    expect(face.style.opacity).toBe("");
    expect(sheet.hidden).toBe(true);
  });

  it("a hand card a screen grows out of lends its face to the sheet; home, the cursor is on it", async () => {
    const element = await render({ ...SETUP, weeks: [] });
    await sized(element);
    const key = "hand:noWeeks|weeks";
    expect(element.hasCard(key)).toBe(true);
    const pose = element.cardPose(key);
    expect(pose).not.toBeNull();
    element.travel({ ...pose, p: 0.1 }, key);
    await flush();
    const sheet = $(element, '[data-id="sheet"]');
    expect(sheet.querySelector("c-roots-hand-face").card.name).toBe("Weeks");
    element.endTravel();
    await flush();
    expect(element.prepareHome(key)).not.toBeNull();
    expect(handOf(element).shadowRoot.activeElement.dataset.hand).toBe(key);
    element.endTravel();
  });

  it("a card played from the hand lands on its meld's front card, which settles", async () => {
    const element = await render();
    await sized(element);
    const target = handOf(element).playTo("camp");
    const weeks = element.cardPose("weeks");
    expect(target).toEqual({ x: weeks.x, y: weeks.y, w: weeks.w, r: weeks.r });
    handOf(element).dispatchEvent(
      new CustomEvent("landed", { detail: { meld: "camp" } })
    );
    expect(card(element, "weeks").hasAttribute("data-nudge")).toBe(true);
    run(1000);
    expect(card(element, "weeks").hasAttribute("data-nudge")).toBe(false);
  });

  it("an open meld leaves the hand as it is: its cards stay whole, never lowered", async () => {
    const element = await render();
    await sized(element);
    const hand = handOf(element).shadowRoot.querySelector('[data-id="hand"]');
    run(3000);
    const full = parseFloat(hand.style.height);
    expect(full).toBeGreaterThan(150);
    const cards = [
      ...handOf(element).shadowRoot.querySelectorAll("[data-hand]")
    ];
    const before = cards.map((b) => b.style.transform);
    card(element, "weeks").focus();
    run(3000);
    expect(meld(element, "camp").hasAttribute("data-open")).toBe(true);
    expect(parseFloat(hand.style.height)).toBeCloseTo(full, 0);
    expect(cards.map((b) => b.style.transform)).toEqual(before);
  });

  it("with the window's room unknown, the table keeps the height of two rows of full faces", async () => {
    const element = await render();
    const field = $(element, '[data-id="field"]');
    // A laptop's table (cards 285 wide): two rows of full faces and the names above them.
    await sized(element, 1140, 300);
    const laptop = parseFloat(field.style.minHeight);
    expect(laptop).toBeGreaterThanOrEqual(420);
    expect(laptop).toBeLessThanOrEqual(450);
    // 1024 wide (the least card, 248): its faces read only at full size, so a little taller.
    await sized(element, 730, 300);
    expect(parseFloat(field.style.minHeight)).toBeGreaterThan(laptop);
  });

  /**
   * Roots in a window as Salesforce shows it (decision 68): Roots starts top px down, the table's
   * margin above it, then the table (wide px), the hand, a hairline and the worksheet bar (bar
   * px: one row, a last import in it). What the window leaves Roots is innerHeight - top - 12.
   */
  async function inWindow({ inner, top, margin, wide, bar, calm = false }) {
    window.innerHeight = inner;
    jest
      .spyOn(HTMLElement.prototype, "offsetHeight", "get")
      .mockImplementation(function () {
        if (this.tagName === "C-ROOTS-HAND") return 204;
        if (this.dataset?.id === "field") return 434;
        if (this.dataset?.id === "tools") return bar;
        if (this.classList?.contains("scheduler-hairline")) return 1;
        return 0;
      });
    const realStyle = window.getComputedStyle;
    jest.spyOn(window, "getComputedStyle").mockImplementation((el) => {
      const style = realStyle(el);
      return el.dataset?.id === "field"
        ? { ...style, marginTop: `${margin}px`, marginBottom: "0px" }
        : style;
    });
    // The hand's frame: the table and its margins.
    jest
      .spyOn(HTMLElement.prototype, "clientWidth", "get")
      .mockImplementation(() => wide + 2 * margin);
    const realRects = Element.prototype.getClientRects;
    jest
      .spyOn(Element.prototype, "getClientRects")
      .mockImplementation(function () {
        return this.dataset?.id === "roots" ? [{}] : realRects.call(this);
      });
    jest
      .spyOn(Element.prototype, "getBoundingClientRect")
      .mockImplementation(() => ({ top, left: 0, right: 0, bottom: 0 }));
    // Calm: every activity has its place; nothing else is off.
    const element = calm
      ? await render(
          {
            ...SETUP,
            activities: SETUP.activities.map((a) => ({
              ...a,
              Location__c: "l1"
            }))
          },
          { problems: [] }
        )
      : await render();
    await sized(element, wide, 300);
    run(3000);
    const table = parseFloat($(element, '[data-id="field"]').style.minHeight);
    const size = handOf(element).cardSize();
    // Everything Roots draws, top to bottom, against what the window leaves it.
    const over = margin + table + size.h + 46 + 1 + bar - (inner - top - 12);
    return { element, table, size, over };
  }

  const restHeight = (cw) => {
    const ch = Math.round(cw * 0.72);
    return 70 + ch + 2 * Math.round(ch * 0.17) + 40;
  };

  describe("table, hand and worksheet bar share the window", () => {
    let innerHeight;
    beforeEach(() => {
      innerHeight = window.innerHeight;
    });
    afterEach(() => {
      window.innerHeight = innerHeight;
      jest.restoreAllMocks();
    });

    it("1440 by 900: the hand's cards are the mock-up's size, the table two rows of full faces", async () => {
      const { table, size, over } = await inWindow({
        inner: 900,
        top: 166,
        margin: 12,
        wide: 1140,
        bar: 56
      });
      expect(size).toEqual({ w: 232, h: 158 });
      expect(table).toBeGreaterThanOrEqual(420);
      expect(over).toBeLessThanOrEqual(0);
    });

    it("1280 by 800: the hand gives way first, then the table, down to its melds at rest; nothing past the window", async () => {
      const { table, size, over } = await inWindow({
        inner: 800,
        top: 165,
        margin: 10,
        wide: 1010,
        bar: 52
      });
      expect(size.w).toBe(196);
      // Short of two rows of full faces, but never short of the melds at rest at full size.
      expect(table).toBeLessThan(420);
      expect(table).toBeGreaterThanOrEqual(restHeight(248));
      expect(over).toBeLessThanOrEqual(0);
      expect(over).toBeGreaterThan(-2);
    });

    it("1024 by 768: the melds at rest as large as the table's width lets them; nothing past the window", async () => {
      const { table, size, over } = await inWindow({
        inner: 768,
        top: 163,
        margin: 9,
        wide: 791,
        bar: 50
      });
      expect(size.w).toBe(196);
      const restS = (791 / 3 - 20) / 248;
      expect(restS).toBeLessThan(1);
      expect(table).toBeGreaterThanOrEqual(
        Math.ceil(70 + (restHeight(248) - 70) * restS)
      );
      expect(over).toBeLessThanOrEqual(0);
    });

    it("1024 by 768 with the last import's questions (the bar on two rows, 88 px): the table gives up its spare room, to what its melds need; nothing past the window", async () => {
      const { table, size, over } = await inWindow({
        inner: 768,
        top: 163,
        margin: 9,
        wide: 791,
        bar: 88
      });
      expect(size.w).toBe(196);
      const restS = (791 / 3 - 20) / 248;
      // What the melds at rest need, from restY's own margins (12 above, 8 below) and reach.
      const strip = 30 * restS;
      const snug = Math.ceil(12 + 179 * restS + 2 * strip + 22 + 12 + 6 + 8);
      expect(table).toBeGreaterThanOrEqual(snug);
      // Less than the roomy floor of the plain bar (70 + the stack + 40), which is what overflowed.
      expect(table).toBeLessThan(
        Math.ceil(70 + (restHeight(248) - 70) * restS)
      );
      expect(over).toBeLessThanOrEqual(0);
    });

    // The org check (2026-12-27) found the bar on two rows at 1024 by 768, Roots 17 px past the window,
    // and (the review of the first fix) the bar off the side of a phone. jsdom lays nothing out, so the
    // rules are read from the file; the browser's own measure is the walk roots-bar-walk (every width,
    // with the import's questions and without) and a11y-browser-check's "whole and uncovered at 1024 by 768".
    it("the last import gives way in an order and asks no width a wider name can break: its parts wrap, the file's line is cut first", () => {
      const css = require("fs").readFileSync(
        require("path").join(__dirname, "../roots.css"),
        "utf8"
      );
      const rule = (selector) =>
        css
          .match(new RegExp(`\\n${selector}\\s*{[^}]*}`))[0]
          .replace(/\/\*[^]*?\*\//g, "");
      const bar = rule("\\.last-import");
      expect(bar).toMatch(/flex-wrap: wrap;/);
      expect(bar).toMatch(/min-width: 0;/);
      // Its room beside the buttons is a token sum, not a length (rem or px) that a name can outgrow.
      expect(bar).toMatch(/flex: 1 1 calc\(var\(--scheduler-u\) \* 53\);/);
      expect(rule("\\.last-import_open")).toMatch(
        /flex-basis: calc\(var\(--scheduler-u\) \* 90\);/
      );
      // Undo and the questions button never shrink; the words do, and are cut with an ellipsis.
      expect(rule("\\.last-import > lightning-button")).toMatch(/flex: none;/);
      expect(rule("\\.last-words")).toMatch(/min-width: 0;/);
      expect(rule("\\.last-what,\\s*\\.last-when")).toMatch(
        /text-overflow: ellipsis;/
      );
    });

    it("a window too short for the table at rest (1440 by 560): the smallest cards, and Roots grows past it", async () => {
      const { table, size, over } = await inWindow({
        inner: 560,
        top: 166,
        margin: 12,
        wide: 1140,
        bar: 56
      });
      expect(size.w).toBe(196);
      expect(table).toBe(restHeight(285));
      expect(over).toBeGreaterThan(0);
    });

    it("a calm hand leaves the table its two rows of full faces at 1280 by 800", async () => {
      const { element, table } = await inWindow({
        inner: 800,
        top: 165,
        margin: 10,
        wide: 1010,
        bar: 52,
        calm: true
      });
      expect(handCards(element)).toHaveLength(0);
      expect(handOf(element).leastHeight()).toBe(16);
      expect(table).toBeGreaterThanOrEqual(420);
      // The hand's calm space is 16 px: Roots still ends inside the window.
      expect(10 + table + 16 + 1 + 52).toBeLessThanOrEqual(800 - 165 - 12);
    });
  });

  it("the hand's last card with the cursor played away: the cursor goes to its meld", async () => {
    const element = await render();
    await sized(element);
    handOf(element).dispatchEvent(
      new CustomEvent("leftfocus", { detail: { meld: "schedules" } })
    );
    expect(element.shadowRoot.activeElement).toBe(card(element, "manualBuild"));
    // The meld rests closed, so the card in flight lands where it was aimed.
    expect(meld(element, "schedules").hasAttribute("data-open")).toBe(false);
  });

  it("coming home opens the card's meld and puts the cursor on it", async () => {
    const element = await render();
    await sized(element);
    const pose = element.prepareHome("electiveSeats");
    expect(pose).not.toBeNull();
    expect(element.shadowRoot.activeElement).toBe(
      card(element, "electiveSeats")
    );
    expect(meld(element, "schedules").hasAttribute("data-open")).toBe(true);
  });
});
