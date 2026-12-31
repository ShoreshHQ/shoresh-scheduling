/*
 * The Electives setup screen on the Shoresh page (repo ADR 0018, slice E4; design-research
 * electives-r1 setup-a; decision 53). In the menu since slice E11 (ADR 0018 choice 59); the
 * page's address (?c__preview=electives) opens it too, which these tests use.
 */
import { createElement } from "lwc";
import CampSetup from "c/campSetup";
// The page address the component reads (its test adapter): emitted as the page would.
import * as navigation from "lightning/navigation";
import { answerAsk } from "test-support/ask";
import getCamps from "@salesforce/apex/SeasonSetupController.getCamps";
import getSeasons from "@salesforce/apex/SeasonSetupController.getSeasons";
import getLabels from "@salesforce/apex/SeasonSetupController.getLabels";
import getSeasonSetup from "@salesforce/apex/SeasonSetupController.getSeasonSetupInCamp";
import deleteRecord from "@salesforce/apex/SeasonSetupController.deleteRecord";
import saveRow from "@salesforce/apex/SetupTablesController.saveRow";
import saveRecords from "@salesforce/apex/SeasonSetupController.saveRecords";
import deletePreview from "@salesforce/apex/SeasonSetupController.deletePreview";
import linkedChoicePlaces from "@salesforce/apex/LinkedChoicesController.linkedChoicePlaces";
import saveLinkedChoice from "@salesforce/apex/LinkedChoicesController.saveLinkedChoice";
import { bareRecord, nsName, nsRecord } from "test-support/namespace";
import { flush } from "test-support/flush";

const LABELS = [
  { term: "Group", singular: "Bunk", plural: "Bunks", isCustom: true },
  { term: "Week", singular: "Week", plural: "Weeks", isCustom: false },
  { term: "Season", singular: "Season", plural: "Seasons", isCustom: false },
  {
    term: "ElectiveSet",
    singular: "Elective set",
    plural: "Elective sets",
    isCustom: false
  },
  {
    term: "Offering",
    singular: "Offering",
    plural: "Offerings",
    isCustom: false
  },
  { term: "Seats", singular: "Seats", plural: "Seats", isCustom: false },
  {
    term: "MinimumToRun",
    singular: "Minimum to run",
    plural: "Minimum to run",
    isCustom: false
  },
  {
    term: "LinkedChoice",
    singular: "Linked choice",
    plural: "Linked Choices",
    isCustom: false
  }
];
const CAMP = { Id: "c1", Name: "Camp Tamarack" };
const SEASON = {
  Id: "s1",
  Name: "Summer 2027",
  StartDate__c: "2027-06-28",
  EndDate__c: "2027-08-06",
  Camp__c: "c1"
};
const at = (hours, minutes) => (hours * 60 + minutes) * 60000;
// Every name is made up (synthetic data only).
const ACTIVITIES = [
  { Id: "a1", Name: "Archery", Location__c: "l1" },
  { Id: "a2", Name: "Ceramics", Location__c: "l3" },
  { Id: "a3", Name: "Debate", Location__c: "l5" },
  { Id: "a4", Name: "Drama", Location__c: "l2" },
  { Id: "a5", Name: "Kayaking" },
  { Id: "a6", Name: "Photography" },
  { Id: "a7", Name: "Pottery", Location__c: "l3" },
  {
    Id: "a8",
    Name: "Ropes",
    Location__c: "l4",
    Eligibilities__r: [{ Id: "e1", Division__c: "d1" }]
  },
  { Id: "a9", Name: "Woodworking", Location__c: "l3" }
];
const ELECTIVES = {
  sets: [
    { Id: "es2", Name: "Bechirot" },
    { Id: "es1", Name: "Chugim" }
  ],
  // As the server sends them: each set's in the activity's order.
  offerings: [
    { Id: "o1", ElectiveSet__c: "es1", Activity__c: "a1", Seats__c: 12 },
    { Id: "o2", ElectiveSet__c: "es1", Activity__c: "a2", Seats__c: 0 },
    {
      Id: "o9",
      ElectiveSet__c: "es2",
      Activity__c: "a3",
      NoSeatLimit__c: true
    },
    { Id: "o3", ElectiveSet__c: "es1", Activity__c: "a4", Seats__c: 15 },
    { Id: "o8", ElectiveSet__c: "es2", Activity__c: "a6" },
    {
      Id: "o4",
      ElectiveSet__c: "es1",
      Activity__c: "a7",
      NoSeatLimit__c: true
    },
    {
      Id: "o5",
      ElectiveSet__c: "es1",
      Activity__c: "a8",
      Seats__c: 12,
      MinimumToRun__c: 6
    },
    {
      Id: "o6",
      ElectiveSet__c: "es1",
      Activity__c: "a9",
      Seats__c: 10,
      Proposed__c: true
    }
  ],
  linkedChoices: [
    {
      Id: "lc1",
      Name: "Pottery double",
      ElectiveSet__c: "es1",
      Offering__c: "o4",
      AppliesTo__c: "All",
      Times__r: [
        { Id: "x1", Weekday__c: "Tuesday", TimeBlock__c: "t2" },
        { Id: "x2", Weekday__c: "Tuesday", TimeBlock__c: "t3" }
      ]
    }
  ]
};

function setupWith(overrides = {}) {
  return {
    season: SEASON,
    weeks: [
      {
        Id: "w1",
        Name: "Week 1",
        StartDate__c: "2027-06-28",
        EndDate__c: "2027-07-02"
      }
    ],
    programs: [
      {
        program: { Id: "p1", Name: "Main", Monday__c: true },
        timeBlocks: [
          { Id: "t1", Name: "Period 1", StartTime__c: at(9, 0) },
          { Id: "t2", Name: "Period 3", StartTime__c: at(12, 30) },
          { Id: "t3", Name: "Period 4", StartTime__c: at(13, 20) }
        ],
        divisions: [
          { division: { Id: "d1", Name: "Inters" }, groups: [] },
          { division: { Id: "d2", Name: "Seniors" }, groups: [] }
        ]
      }
    ],
    locations: [
      { Id: "l1", Name: "Archery Range" },
      { Id: "l2", Name: "Rec Hall" },
      { Id: "l3", Name: "Arts Barn" },
      { Id: "l4", Name: "Ropes Course" },
      { Id: "l5", Name: "Library" }
    ],
    activities: ACTIVITIES,
    electives: ELECTIVES,
    labels: LABELS,
    ...overrides
  };
}

/** The Shoresh page, opened at an address (state: its c__ values). */
async function render(state = { c__preview: "electives" }, setup) {
  getLabels.mockResolvedValue(nsRecord(LABELS));
  getCamps.mockResolvedValue(nsRecord([CAMP]));
  getSeasons.mockResolvedValue(nsRecord([SEASON]));
  getSeasonSetup.mockResolvedValue(nsRecord(setup || setupWith()));
  const element = createElement("c-camp-setup", {
    is: CampSetup
  });
  document.body.appendChild(element);
  navigation.CurrentPageReference.emit({
    type: "standard__navItemPage",
    state
  });
  await flush();
  await flush();
  return element;
}

const q = (element, selector) => element.shadowRoot.querySelector(selector);
const shownScreens = (element) =>
  [...element.shadowRoot.querySelectorAll("[data-screen]")]
    .filter((screen) => !screen.className.includes("slds-hide"))
    .map((screen) => screen.dataset.screen);
const sections = (element) => [
  ...element.shadowRoot.querySelectorAll(
    'c-editable-table[data-id="offerings"]'
  )
];
const section = (element, setId) =>
  sections(element).find((table) => table.dataset.set === setId);
const readonly = (table, column) =>
  [
    ...table.shadowRoot.querySelectorAll(
      `[data-id="readonly"][data-column="${column}"]`
    )
  ].map((cell) => cell.textContent);
const menuItem = (element, key) =>
  q(element, "c-menu")
    .sections.flatMap((s) => s.items)
    .find((item) => item.key === key);

describe("c-camp-setup: Electives", () => {
  afterEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
    jest.clearAllMocks();
  });

  it("without the address, the menu opens Electives, and Roots lists what needs a look there", async () => {
    const element = await render({});
    expect(shownScreens(element)).toEqual(["roots"]);
    expect(menuItem(element, "electives")).toMatchObject({
      label: "Electives",
      disabled: false
    });
    const roots = q(element, "c-roots");
    expect(
      roots.problems.filter((p) => p.screen === "electives").map((p) => p.name)
    ).toEqual(["Ceramics", "Photography", "Woodworking"]);
    q(element, "c-menu")
      .shadowRoot.querySelector('a[data-screen="electives"]')
      .click();
    await flush();
    expect(shownScreens(element)).toEqual(["electives"]);
  });

  it("the address opens Electives: the rail counts the sets, a section per set counts its open offerings", async () => {
    const element = await render();
    expect(shownScreens(element)).toEqual(["electives"]);
    expect(menuItem(element, "electives")).toMatchObject({
      disabled: false
    });
    expect(
      q(element, '[data-screen="electives"] [data-id="count"]')
        .textContent.replace(/\s+/g, " ")
        .trim()
    ).toBe("2 elective sets");
    const tables = sections(element);
    expect(tables.map((t) => t.heading)).toEqual(["Bechirot", "Chugim"]);
    // Decision 53: confirmed offerings. Chugim: not Woodworking (proposed); Ceramics' 0 seats
    // don't close it (Greg, 2026-10-26); Bechirot: Debate and Photography (blank seats).
    expect(tables.map((t) => t.headingCount)).toEqual([2, 5]);
    expect(tables.map((t) => t.showColumns)).toEqual([true, false]);
    const chugim = section(element, "es1");
    expect(chugim.objectApiName).toBe(nsName("Offering__c"));
    expect(chugim.filterField).toBe(nsName("ElectiveSet__c"));
    expect(chugim.filterValue).toBe("es1");
    expect(chugim.addLabel).toBe("Add to Chugim");
    expect(bareRecord(chugim.newRowDefaults)).toEqual({
      ElectiveSet__c: "es1"
    });
    // Never "offering" on screen (Greg's pick, 2026-11-12): the camp's Elective word.
    expect(chugim.columns.map((c) => c.label)).toEqual([
      "Elective",
      "Seats",
      "Minimum",
      "Who",
      "Where",
      "Linked Choices"
    ]);
    // The sections line up: the same widths, column by column.
    expect(section(element, "es2").columns.map((c) => c.width)).toEqual(
      chugim.columns.map((c) => c.width)
    );
    // Who and where come from the activity, read only; the blank row has none yet.
    expect(readonly(chugim, "who")).toEqual([
      "Everyone",
      "Everyone",
      "Everyone",
      "Everyone",
      "Inters",
      "Everyone",
      ""
    ]);
    expect(readonly(chugim, "where")).toEqual([
      "Archery Range",
      "Arts Barn",
      "Rec Hall",
      "Arts Barn",
      "Ropes Course",
      "Arts Barn",
      ""
    ]);
    expect(readonly(chugim, "linked")).toEqual([
      "",
      "",
      "",
      "Pottery double",
      "",
      "",
      ""
    ]);
    expect(
      [...chugim.shadowRoot.querySelectorAll('[data-id="seats-text"]')].map(
        (s) => s.textContent
      )
    ).toEqual(["12", "0", "15", "No limit", "12", "10", ""]);
    // The sets themselves: named, added and deleted under the sections.
    const sets = q(element, 'c-editable-table[data-id="elective-sets"]');
    expect(sets.objectApiName).toBe(nsName("ElectiveSet__c"));
    expect(sets.heading).toBe("Elective Sets");
    expect(sets.addLabel).toBe("Add Elective Set");
    expect(bareRecord(sets.newRowDefaults)).toEqual({ Season__c: "s1" });
    // axe looks at the screen once, smaller, with linked choices open (below): a check over
    // every row here takes CI's shared runners close to the test's time.
  });

  it("is accessible: an offering, a proposed one and one with blank seats, its linked choices open", async () => {
    const element = await render(
      { c__preview: "electives" },
      setupWith({
        electives: {
          sets: [{ Id: "es1", Name: "Chugim" }],
          offerings: ELECTIVES.offerings
            .filter((o) => ["o4", "o6"].includes(o.Id))
            .concat([{ Id: "o7", ElectiveSet__c: "es1", Activity__c: "a6" }]),
          linkedChoices: ELECTIVES.linkedChoices
        }
      })
    );
    section(element, "es1").dispatchEvent(
      new CustomEvent("details", { detail: { recordId: "o4" } })
    );
    await flush();
    expect(q(element, "c-elective-details").openOfferingId).toBe("o4");
    await expect(q(element, '[data-screen="electives"]')).toBeAccessible();
  }, 60000); // axe over a whole setup screen: past 20 s on a busy machine

  it("an activity is offered once in a set: the choice leaves out those already offered there", async () => {
    const element = await render();
    const chugim = section(element, "es1");
    const activity = chugim.columns[0];
    const offered = (saved) =>
      activity.optionsFor(saved).map((option) => option.label);
    // The blank row: what Chugim doesn't offer yet.
    expect(offered({})).toEqual(["Debate", "Kayaking", "Photography"]);
    // A saved row keeps its own.
    expect(offered(nsRecord({ Id: "o1", Activity__c: "a1" }))).toEqual([
      "Archery",
      "Debate",
      "Kayaking",
      "Photography"
    ]);
    // Every activity is still named, for the question about someone else's change.
    expect(activity.options.length).toBe(9);
  });

  it("a row is named by its activity; a guessed one is dashed with Looks right, read out as Guessed; blank seats are marked", async () => {
    const element = await render();
    const chugim = section(element, "es1");
    expect(chugim.nameFor(nsRecord({ Activity__c: "a7" }))).toBe("Pottery");
    expect(chugim.rowClasses).toEqual({ o6: "row_proposed" });
    expect(bareRecord(chugim.endActions)).toEqual({
      o6: [
        {
          key: "confirm",
          label: "Looks Right",
          title: "Woodworking: Guessed. Looks Right",
          changes: { Proposed__c: false }
        }
      ]
    });
    const bechirot = section(element, "es2");
    expect(bareRecord(bechirot.guesses)).toEqual({
      o2: {
        Seats__c: {
          field: "seats",
          words: 'Choose how many seats "Ceramics" has',
          name: 'Seats for Ceramics: Choose how many seats "Ceramics" has',
          wordsOnly: true
        }
      },
      o8: {
        Seats__c: {
          field: "seats",
          words: 'Choose how many seats "Photography" has',
          name: 'Seats for Photography: Choose how many seats "Photography" has',
          wordsOnly: true
        }
      }
    });
    // Marked in their rows, so not listed again above them; Roots lists them (plan section 4.6).
    expect(q(element, '[data-id="problems"]')).toBeNull();
    const problems = q(element, "c-roots").problems.filter(
      (p) => p.screen === "electives"
    );
    expect(problems.map((p) => [p.name, p.why])).toEqual([
      ["Ceramics", 'In "Chugim": choose how many seats "Ceramics" has.'],
      [
        "Photography",
        'In "Bechirot": choose how many seats "Photography" has.'
      ],
      ["Woodworking", 'In "Chugim": proposed, not confirmed yet.']
    ]);
  });

  // ELECT-2.4
  it("a name the season doesn't have is typed and added: the activity is made at How often 0 and the row takes it", async () => {
    // UX pass 2026-11-10: the offering was a list that jumped as letters were typed ("Drama"
    // picked Art), with no way to add a name.
    const element = await render();
    const chugim = section(element, "es1");
    const pick = chugim.shadowRoot.querySelector("c-name-pick");
    expect(pick.addTo).toBe("activities");
    saveRecords.mockResolvedValue(["a10"]);
    const reads = getSeasonSetup.mock.calls.length;
    pick.dispatchEvent(
      new CustomEvent("addname", { detail: { name: "Drama" } })
    );
    await flush();
    await flush();
    expect(bareRecord(saveRecords.mock.calls[0][0].records[0])).toEqual({
      sobjectType: "Activity__c",
      Name: "Drama",
      Season__c: SEASON.Id,
      TimesPerWeekMin__c: 0,
      TimesPerWeekMax__c: 0
    });
    expect(getSeasonSetup.mock.calls.length).toBe(reads + 1);
    expect(chugim.shadowRoot.querySelector("c-name-pick").value).toBe("a10");
  });

  // Architecture review 2026-11-30 (#3): Drama was added, the season's read after it failed, and
  // the screen said "Drama wasn't added", so a second click made a second Drama.
  it("CORE-6.25: an activity added whose season can't be read again says it was done, and the row still takes it", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    try {
      const element = await render();
      const chugim = section(element, "es1");
      const pick = chugim.shadowRoot.querySelector("c-name-pick");
      saveRecords.mockResolvedValue(["a10"]);
      getSeasonSetup.mockRejectedValue({
        body: { message: "Disconnected or Canceled" }
      });
      pick.dispatchEvent(
        new CustomEvent("addname", { detail: { name: "Drama" } })
      );
      await flush();
      await flush();
      const said = q(element, '[data-id="error"]').textContent.trim();
      expect(said).toMatch(
        /^Done, but the screen couldn't show it yet\. Reload the page\. For support: [A-Z0-9]{3}-[A-Z0-9]{3}\.$/
      );
      expect(said).not.toMatch(/wasn't added/);
      expect(chugim.shadowRoot.querySelector("c-name-pick").value).toBe("a10");
    } finally {
      console.error.mockRestore();
    }
  });

  // Review of #641: two saves at once shared one "saved" flag, so the second cleared the first's.
  it("CORE-6.25: two adds at once each keep their own: the first, saved but not read back, still says it was done", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    try {
      const element = await render();
      let failRead;
      saveRecords
        .mockResolvedValueOnce(["a10"])
        .mockImplementationOnce(() => new Promise(() => {}));
      getSeasonSetup.mockImplementationOnce(
        () =>
          new Promise((resolve, reject) => {
            failRead = reject;
          })
      );
      section(element, "es1")
        .shadowRoot.querySelector("c-name-pick")
        .dispatchEvent(
          new CustomEvent("addname", { detail: { name: "Drama" } })
        );
      await flush();
      section(element, "es2")
        .shadowRoot.querySelector("c-name-pick")
        .dispatchEvent(
          new CustomEvent("addname", { detail: { name: "Chess" } })
        );
      await flush();
      failRead({ body: { message: "Disconnected or Canceled" } });
      await flush();
      await flush();
      expect(q(element, '[data-id="error"]').textContent.trim()).toMatch(
        /^Done, but the screen couldn't show it yet\. Reload the page\. For support: [A-Z0-9]{3}-[A-Z0-9]{3}\.$/
      );
    } finally {
      console.error.mockRestore();
    }
  });

  it("CORE-6.25: an activity added with no answer says Shoresh can't tell whether it was done", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    try {
      const element = await render();
      const pick = section(element, "es1").shadowRoot.querySelector(
        "c-name-pick"
      );
      saveRecords.mockRejectedValue({
        body: { message: "Disconnected or Canceled" }
      });
      pick.dispatchEvent(
        new CustomEvent("addname", { detail: { name: "Drama" } })
      );
      await flush();
      await flush();
      expect(q(element, '[data-id="error"]').textContent.trim()).toMatch(
        /^Shoresh can't tell whether "Drama" was added\. Reload the page to see whether it went through before trying again\. For support: [A-Z0-9]{3}-[A-Z0-9]{3}\.$/
      );
    } finally {
      console.error.mockRestore();
    }
  });

  it("CORE-6.25: an activity Shoresh refused to add says it wasn't added, and why", async () => {
    const element = await render();
    const pick = section(element, "es1").shadowRoot.querySelector(
      "c-name-pick"
    );
    saveRecords.mockRejectedValue({
      body: { message: "That name is already used. Pick another." }
    });
    pick.dispatchEvent(
      new CustomEvent("addname", { detail: { name: "Drama" } })
    );
    await flush();
    await flush();
    expect(q(element, '[data-id="error"]').textContent.trim()).toBe(
      `"Drama" wasn't added. That name is already used. Pick another.`
    );
  });

  it("a saved offering given a new name is saved with it at once, even if its row was left meanwhile", async () => {
    const element = await render();
    const chugim = section(element, "es1");
    const saved = chugim.shadowRoot.querySelector(
      'c-name-pick[data-row-key="row-o1"]'
    );
    saveRecords.mockResolvedValue(["a10"]);
    saveRow.mockResolvedValue(nsRecord({ id: "o1", changed: [] }));
    // The season read again has the new activity, as the server's would.
    getSeasonSetup.mockResolvedValue(
      nsRecord(
        setupWith({ activities: [...ACTIVITIES, { Id: "a10", Name: "Drama" }] })
      )
    );
    // Salesforce's own inputs are stand-ins here: the row's are valid.
    chugim.shadowRoot
      .querySelectorAll('[data-row-key="row-o1"]')
      .forEach((input) => {
        input.reportValidity = () => true;
        input.checkValidity = () => true;
      });
    saved.dispatchEvent(
      new CustomEvent("addname", { detail: { name: "Drama" } })
    );
    await flush();
    await flush();
    await flush();
    expect(saveRow).toHaveBeenCalled();
    expect(bareRecord(saveRow.mock.calls[0][0].record)).toMatchObject({
      Id: "o1",
      Activity__c: "a10"
    });
  });

  it("an offering's row is saved as every setup row is, and the screen says Saved", async () => {
    const element = await render();
    saveRow.mockResolvedValue(nsRecord({ id: "o10", changed: [] }));
    const onSaved = jest.fn();
    const onDone = jest.fn();
    section(element, "es1").dispatchEvent(
      new CustomEvent("save", {
        detail: {
          record: nsRecord({
            sobjectType: "Offering__c",
            ElectiveSet__c: "es1",
            Activity__c: "a5"
          }),
          seen: null,
          extras: { weeksOff: [], weeksBackOn: [] },
          seenWho: null,
          onSaved,
          onFailure: jest.fn(),
          onDone
        }
      })
    );
    await flush();
    expect(bareRecord(saveRow.mock.calls[0][0].record)).toEqual({
      sobjectType: "Offering__c",
      ElectiveSet__c: "es1",
      Activity__c: "a5"
    });
    expect(onSaved).toHaveBeenCalled();
    expect(onDone).toHaveBeenCalled();
    // The season is read again, so every screen shows it.
    expect(getSeasonSetup.mock.calls.length).toBe(2);
  });

  it("deleting an offering takes it off its set; the activity is kept", async () => {
    const element = await render();
    // The server's question (SetupDelete), asked as it comes.
    deletePreview.mockResolvedValue({
      label: "Take Archery off Chugim?",
      confirmLabel: "Take Archery off",
      lines: ["The activity is kept."],
      message: 'Take "Archery" off "Chugim"? The activity is kept.'
    });
    deleteRecord.mockResolvedValue();
    const onDeleted = jest.fn();
    section(element, "es1").dispatchEvent(
      new CustomEvent("delete", {
        detail: { recordId: "o1", name: "Archery", onDeleted }
      })
    );
    await flush();
    // Word walk W4: the button names the action, never "OK".
    expect(await answerAsk(element, true)).toMatchObject({
      heading: "Take Archery off Chugim?",
      lines: ["The activity is kept."],
      confirmLabel: "Take Archery off"
    });
    await flush();
    expect(deleteRecord).toHaveBeenCalledWith({ recordId: "o1" });
    expect(onDeleted).toHaveBeenCalled();
  });

  it("an offering's chevron opens its linked choices beside the list; Close goes back to it", async () => {
    const element = await render();
    const chugim = section(element, "es1");
    chugim.dispatchEvent(
      new CustomEvent("details", { detail: { recordId: "o4" } })
    );
    await flush();
    const details = q(element, "c-elective-details");
    expect(details.openOfferingId).toBe("o4");
    expect(chugim.detailsOpenFor).toBe("o4");
    expect(
      details.shadowRoot.querySelector('[data-id="choice-name"]').value
    ).toBe("Pottery double");
    const back = jest.spyOn(chugim, "focusDetailsOf");
    details.shadowRoot.querySelector('[data-id="close"]').click();
    await flush();
    expect(back).toHaveBeenCalledWith("o4");
    expect(chugim.detailsOpenFor).toBeNull();
  });

  it("a linked choice's change is saved in turn, then the season is read again (slice E8)", async () => {
    linkedChoicePlaces.mockResolvedValue({
      complete: true,
      cells: [{ weekday: "Tuesday", blockId: "t2", divisionIds: ["d1"] }]
    });
    saveLinkedChoice.mockResolvedValue("lc1");
    const element = await render();
    section(element, "es1").dispatchEvent(
      new CustomEvent("details", { detail: { recordId: "o4" } })
    );
    await flush();
    const details = q(element, "c-elective-details");
    expect(linkedChoicePlaces).toHaveBeenCalledWith({ electiveSetId: "es1" });
    const onSaved = jest.fn();
    const onFailure = jest.fn();
    const edit = { id: "lc1", appliesTo: "AllExcept" };
    details.dispatchEvent(
      new CustomEvent("save", {
        detail: { edit, onSaved, onFailure }
      })
    );
    await flush();
    expect(saveLinkedChoice).toHaveBeenCalledWith({
      edit: JSON.stringify(edit)
    });
    expect(onSaved).toHaveBeenCalledWith("lc1");
    expect(onFailure).not.toHaveBeenCalled();
    expect(getSeasonSetup.mock.calls.length).toBe(2);

    // Refused: the editor hears why, in the camp's words.
    saveLinkedChoice.mockRejectedValue({
      body: {
        message: "That linked choice is no longer there. Reload the page."
      }
    });
    details.dispatchEvent(
      new CustomEvent("save", {
        detail: { edit, onSaved, onFailure }
      })
    );
    await flush();
    expect(onFailure.mock.calls[0][0]).toContain(
      "That linked choice is no longer there. Reload the page."
    );
  });

  async function draftWithNoAnswer(element, rejection) {
    linkedChoicePlaces.mockResolvedValue({
      complete: true,
      cells: [{ weekday: "Tuesday", blockId: "t2", divisionIds: ["d1"] }]
    });
    section(element, "es1").dispatchEvent(
      new CustomEvent("details", { detail: { recordId: "o4" } })
    );
    await flush();
    const details = q(element, "c-elective-details");
    details.shadowRoot.querySelector('[data-id="add-linked-choice"]').click();
    await flush();
    saveLinkedChoice.mockRejectedValue(rejection);
    const cells = () => [
      ...details.shadowRoot.querySelectorAll('[data-cell^="draft|"]')
    ];
    cells()[0].click();
    await flush();
    await flush();
    return { details, cells };
  }

  it("CORE-6.44: a new linked choice with no answer says can't tell, is read again, and is never offered to send again", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    const element = await render();
    const reads = getSeasonSetup.mock.calls.length;
    const { details, cells } = await draftWithNoAnswer(element, {
      body: { message: "Disconnected or Canceled" }
    });
    console.error.mockRestore();
    expect(saveLinkedChoice).toHaveBeenCalledTimes(1);
    expect(details.shadowRoot.textContent).toMatch(/can't tell whether/);
    expect(getSeasonSetup.mock.calls.length).toBe(reads + 1);
    // No draft left to pick into: picking again can't make a second one.
    expect(cells()).toHaveLength(0);
  });

  it("CORE-6.44: a new linked choice done but not shown with no answer of its own stays done: read again, Done said, never offered to send again", async () => {
    const element = await render();
    const reads = getSeasonSetup.mock.calls.length;
    const { details, cells } = await draftWithNoAnswer(element, {
      body: {
        message: "Done, but the screen couldn't show it yet. Reload the page.",
        exceptionType: "System.AuraHandledException"
      }
    });
    expect(getSeasonSetup.mock.calls.length).toBe(reads + 1);
    expect(details.shadowRoot.textContent).not.toMatch(/not saved/);
    expect(q(element, '[data-id="error"]').textContent).toMatch(/^Done, but/);
    cells().forEach((c) => c.click());
    await flush();
    expect(saveLinkedChoice).toHaveBeenCalledTimes(1);
  });

  it("CORE-6.44: a new linked choice done but not shown with its own answer, read again, is a saved one: the cursor stays on the period picked", async () => {
    const element = await render();
    // The read again lists the new linked choice before its own answer is taken.
    getSeasonSetup.mockResolvedValue(
      nsRecord(
        setupWith({
          electives: {
            ...ELECTIVES,
            linkedChoices: [
              ...ELECTIVES.linkedChoices,
              {
                Id: "lc9",
                Name: "Pottery single",
                ElectiveSet__c: "es1",
                Offering__c: "o4",
                AppliesTo__c: "All",
                Times__r: [
                  { Id: "x9", Weekday__c: "Tuesday", TimeBlock__c: "t2" }
                ]
              }
            ]
          }
        })
      )
    );
    const { details } = await draftWithNoAnswer(element, {
      doneUnshown: true,
      cause: { body: { message: "Disconnected or Canceled" } },
      answer: "lc9"
    });
    expect(q(element, '[data-id="error"]')).toBeNull();
    expect(saveLinkedChoice).toHaveBeenCalledTimes(1);
    expect(details.shadowRoot.activeElement).not.toBe(
      details.shadowRoot.querySelector('[data-id="add-linked-choice"]')
    );
    // Listed by the read before its Id came: made, so Add is offered again.
    expect(
      details.shadowRoot.querySelector('[data-id="add-linked-choice"]').disabled
    ).toBe(false);
  });

  it("CORE-6.44: a change to a linked choice done but not shown, read again, is heard as a saved one, with no Saved of its own", async () => {
    const element = await render();
    section(element, "es1").dispatchEvent(
      new CustomEvent("details", { detail: { recordId: "o4" } })
    );
    await flush();
    const details = q(element, "c-elective-details");
    saveLinkedChoice.mockRejectedValue({
      body: {
        message: "Done, but the screen couldn't show it yet. Reload the page.",
        exceptionType: "System.AuraHandledException"
      }
    });
    const rename = async (value) => {
      const input = details.shadowRoot.querySelector(
        '[data-id="choice-name"][data-choice="lc1"]'
      );
      input.dispatchEvent(new CustomEvent("change", { detail: { value } }));
      input.dispatchEvent(new CustomEvent("focusout"));
      await flush();
      await flush();
    };
    await rename("Swim Pair");
    await rename("Swim Pairs");
    expect(saveLinkedChoice).toHaveBeenCalledTimes(2);
    expect(q(element, '[data-id="error"]')).toBeNull();
    expect(
      details.shadowRoot.querySelector('[data-id="status"]').textContent
    ).not.toMatch(/Saved/);
  });

  it("CORE-6.44: a new linked choice done but not shown whose panel is closed and opened again keeps the cursor where the director put it", async () => {
    const element = await render();
    linkedChoicePlaces.mockResolvedValue({
      complete: true,
      cells: [{ weekday: "Tuesday", blockId: "t2", divisionIds: ["d1"] }]
    });
    section(element, "es1").dispatchEvent(
      new CustomEvent("details", { detail: { recordId: "o4" } })
    );
    await flush();
    let details = q(element, "c-elective-details");
    details.shadowRoot.querySelector('[data-id="add-linked-choice"]').click();
    await flush();
    let answer;
    saveLinkedChoice.mockImplementation(
      () =>
        new Promise((resolve, reject) => {
          answer = reject;
        })
    );
    details.shadowRoot.querySelector('[data-cell^="draft|"]').click();
    await flush();
    details.dispatchEvent(
      new CustomEvent("close", { detail: { offeringId: "o4" } })
    );
    await flush();
    answer({
      body: {
        message: "Done, but the screen couldn't show it yet. Reload the page.",
        exceptionType: "System.AuraHandledException"
      }
    });
    await flush();
    await flush();
    section(element, "es1").dispatchEvent(
      new CustomEvent("details", { detail: { recordId: "o4" } })
    );
    await flush();
    await flush();
    details = q(element, "c-elective-details");
    expect(details.shadowRoot.activeElement).not.toBe(
      details.shadowRoot.querySelector('[data-id="add-linked-choice"]')
    );
  });

  // CORE-6.26 (re-review of #648): a linked choice changed by someone else since is refused in
  // the editor, and the season is read again so it shows the linked choice as it is now.
  it("CORE-6.26: a linked choice changed since is refused and the season read again", async () => {
    const element = await render();
    section(element, "es1").dispatchEvent(
      new CustomEvent("details", { detail: { recordId: "o4" } })
    );
    await flush();
    const details = q(element, "c-elective-details");
    const said =
      'Changed by someone else since you opened it: "Pottery double" now applies to Only these.';
    saveLinkedChoice.mockRejectedValue({
      body: { message: said }
    });
    getSeasonSetup.mockClear();
    const onFailure = jest.fn();
    details.dispatchEvent(
      new CustomEvent("save", {
        detail: {
          edit: { id: "lc1", appliesTo: "AllExcept", seenAppliesTo: "All" },
          onSaved: jest.fn(),
          onFailure
        }
      })
    );
    await flush();
    await flush();
    expect(onFailure.mock.calls[0][0]).toContain(said);
    // Read again, so the editor shows what someone else made it.
    expect(getSeasonSetup).toHaveBeenCalledTimes(1);
  });

  it("deleting a linked choice asks first, saying what a sheet that names it then counts as", async () => {
    const element = await render();
    deletePreview.mockResolvedValue({
      label: "Delete Pottery double?",
      confirmLabel: "Delete Pottery double",
      lines: ["A sheet that names it then counts as Pottery."],
      message:
        'Delete "Pottery double"? A sheet that names it then counts as Pottery.'
    });
    deleteRecord.mockResolvedValue();
    section(element, "es1").dispatchEvent(
      new CustomEvent("details", { detail: { recordId: "o4" } })
    );
    await flush();
    const onDeleted = jest.fn();
    q(element, "c-elective-details").dispatchEvent(
      new CustomEvent("delete", {
        detail: { recordId: "lc1", name: "Pottery double", onDeleted }
      })
    );
    await flush();
    expect(await answerAsk(element, true)).toMatchObject({
      heading: "Delete Pottery double?",
      confirmLabel: "Delete Pottery double"
    });
    await flush();
    expect(deletePreview).toHaveBeenCalledWith({ recordId: "lc1" });
    expect(deleteRecord).toHaveBeenCalledWith({ recordId: "lc1" });
    expect(onDeleted).toHaveBeenCalled();
  });

  // ELECT-7.3
  it("a set's row has its time, as a recurring activity's: a time block and its days", async () => {
    const element = await render();
    const sets = q(element, 'c-editable-table[data-id="elective-sets"]');
    const [name, block, , days] = sets.columns;
    expect(name.fieldName).toBe("Name");
    expect(block).toMatchObject({
      fieldName: nsName("TimeBlock__c"),
      type: "picklist",
      label: "Time Block"
    });
    expect(block.required).toBeFalsy();
    expect(block.options.map((o) => o.label)).toEqual([
      "Period 1",
      "Period 3",
      "Period 4"
    ]);
    expect(days).toMatchObject({ type: "days", every: "Every day" });
    expect(days.days[0].fieldName).toBe(nsName("Monday__c"));
  });

  // ELECT-7.5
  it("a set's row has Until: none (its block only), or a later block of the same program", async () => {
    const element = await render();
    const sets = q(element, 'c-editable-table[data-id="elective-sets"]');
    const until = sets.columns[2];
    expect(until).toMatchObject({
      fieldName: nsName("LastTimeBlock__c"),
      type: "picklist",
      label: "Until"
    });
    expect(until.required).toBeFalsy();
    // Every block is named, so a saved one always reads.
    expect(until.options.map((o) => o.label)).toEqual([
      "None",
      "Period 1",
      "Period 3",
      "Period 4"
    ]);
    // A set in Period 3 (as the row holds it now, edits included) runs until Period 4 or no
    // later; with no block, no Until.
    const TIME_BLOCK = nsName("TimeBlock__c");
    const labels = (values) =>
      until.optionsForValues(values).map((o) => o.label);
    expect(labels({ Id: "es1", [TIME_BLOCK]: "t2" })).toEqual([
      "None",
      "Period 4"
    ]);
    expect(labels({ Id: "es1", [TIME_BLOCK]: "t3" })).toEqual(["None"]);
    expect(labels({})).toEqual(["None"]);
  });

  // ELECT-7.4: with two programs, a row offers its time block's program's divisions and groups.
  it("with two programs, a set's Who offers only its time block's program", async () => {
    const base = setupWith().programs[0];
    const element = await render(
      { c__preview: "electives" },
      setupWith({
        programs: [
          {
            ...base,
            divisions: [
              {
                division: { Id: "d1", Name: "Inters" },
                groups: [{ Id: "g1", Name: "Bunk 1" }]
              }
            ]
          },
          {
            program: { Id: "p2", Name: "Teens", Monday__c: true },
            timeBlocks: [
              { Id: "t9", Name: "Period 1", StartTime__c: at(9, 0) }
            ],
            divisions: [
              {
                division: { Id: "d9", Name: "Leaders" },
                groups: [{ Id: "g9", Name: "Bunk 9" }]
              }
            ]
          }
        ]
      })
    );
    const sets = q(element, 'c-editable-table[data-id="elective-sets"]');
    const [, , until, , who] = sets.columns;
    const TIME_BLOCK = nsName("TimeBlock__c");
    // Every program's, named with it, so any saved who reads.
    expect(who.options.map((o) => o.label)).toEqual([
      "Main · Division: Inters",
      "Teens · Division: Leaders",
      "Main · Bunk 1 (Inters)",
      "Teens · Bunk 9 (Leaders)"
    ]);
    expect(who.optionsForValues({ [TIME_BLOCK]: "t9" })).toEqual([
      { label: "Division: Leaders", value: "d9" },
      { label: "Bunk 9 (Leaders)", value: "g9" }
    ]);
    expect(
      who.optionsForValues({ [TIME_BLOCK]: "t1" }).map((o) => o.value)
    ).toEqual(["d1", "g1"]);
    expect(who.optionsForValues({}).map((o) => o.value)).toEqual([
      "d1",
      "d9",
      "g1",
      "g9"
    ]);
    // Until stays in the program too: Teens' only block has none after it.
    expect(until.optionsForValues({ [TIME_BLOCK]: "t9" })).toEqual([
      { label: "None", value: "" }
    ]);
  });

  // ELECT-7.4
  it("a set's row has Who, as a recurring activity's: the divisions, then the groups, none for everyone", async () => {
    const base = setupWith().programs[0];
    const element = await render(
      { c__preview: "electives" },
      setupWith({
        programs: [
          {
            ...base,
            divisions: [
              {
                division: { Id: "d1", Name: "Inters" },
                groups: [{ Id: "g1", Name: "Bunk 1" }]
              },
              {
                division: { Id: "d2", Name: "Seniors" },
                groups: [{ Id: "g2", Name: "Bunk 2" }]
              }
            ]
          }
        ]
      })
    );
    const sets = q(element, 'c-editable-table[data-id="elective-sets"]');
    const who = sets.columns[4];
    expect(who).toMatchObject({
      fieldName: nsName("Coverages__r"),
      type: "who",
      label: "Who",
      everyone: "Everyone"
    });
    expect(who.options).toEqual([
      { label: "Division: Inters", value: "d1" },
      { label: "Division: Seniors", value: "d2" },
      { label: "Bunk 1 (Inters)", value: "g1" },
      { label: "Bunk 2 (Seniors)", value: "g2" }
    ]);
  });

  // ELECT-7.4, ELECT-7.5
  it("a set's Until and Who are saved with its row, as a recurring activity's who", async () => {
    const element = await render();
    saveRow.mockResolvedValue(nsRecord({ id: "es1", changed: [] }));
    const sets = q(element, 'c-editable-table[data-id="elective-sets"]');
    const onSaved = jest.fn();
    sets.dispatchEvent(
      new CustomEvent("save", {
        detail: {
          record: nsRecord({
            sobjectType: "ElectiveSet__c",
            Id: "es1",
            LastTimeBlock__c: "t3"
          }),
          seen: nsRecord({ Id: "es1", LastTimeBlock__c: null }),
          extras: {
            weeksOff: [],
            weeksBackOn: [],
            who: [{ target: "es1", targets: ["d2"] }]
          },
          seenWho: [],
          onSaved,
          onFailure: jest.fn(),
          onDone: jest.fn()
        }
      })
    );
    await flush();
    const sent = saveRow.mock.calls[0][0];
    expect(bareRecord(sent.record)).toEqual({
      sobjectType: "ElectiveSet__c",
      Id: "es1",
      LastTimeBlock__c: "t3"
    });
    expect(sent.extras).toEqual({
      weeksOff: [],
      weeksBackOn: [],
      who: [{ target: "es1", targets: ["d2"] }],
      seenWho: []
    });
    expect(onSaved).toHaveBeenCalled();
  });

  it("a season with no elective sets yet shows the sets list, ready for the first", async () => {
    const element = await render(
      { c__preview: "electives" },
      setupWith({ electives: undefined })
    );
    expect(sections(element)).toEqual([]);
    const sets = q(element, 'c-editable-table[data-id="elective-sets"]');
    expect(sets.emptyMessage).toBe("No elective sets yet");
    // CORE-6.13: no "0 elective sets" beside "No elective sets yet".
    expect(
      q(element, '[data-screen="electives"] [data-id="count"]')
    ).toBeNull();
  });

  it("the rail has Import a list and Download this list for the offerings (plan §6.2)", async () => {
    const element = await render();
    const list = q(
      element,
      '[data-screen="electives"] [data-id="setup-rail"] c-list-import'
    );
    expect(list.screenKey).toBe("electives");
    expect(list.variant).toBe("rail");
  });

  it("a file of camper choices given to the list goes on to Bring in choices", async () => {
    const element = await render();
    q(element, '[data-screen="electives"] c-list-import').dispatchEvent(
      new CustomEvent("bringinchoices")
    );
    await flush();
    expect(shownScreens(element)).toEqual(["bringInChoices"]);
    expect(q(element, "c-choices-import")).not.toBeNull();
  });
});
