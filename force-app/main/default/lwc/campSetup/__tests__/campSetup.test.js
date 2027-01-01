import { createElement } from "lwc";
import CampSetup from "c/campSetup";
import { FIELD as SCHEMA_FIELD } from "c/schema";
import { numberedDay, setDayNaming } from "c/dayNames";
import { answerAsk, openQuestion } from "test-support/ask";
import { loadStyle } from "lightning/platformResourceLoader";
import getCamps from "@salesforce/apex/SeasonSetupController.getCamps";
import getSeasons from "@salesforce/apex/SeasonSetupController.getSeasons";
import getLabels from "@salesforce/apex/SeasonSetupController.getLabels";
import getSeasonSetup from "@salesforce/apex/SeasonSetupController.getSeasonSetupInCamp";
import saveRecords from "@salesforce/apex/SeasonSetupController.saveRecords";
import deleteRecord from "@salesforce/apex/SeasonSetupController.deleteRecord";
import addWeeksFromSeasonDates from "@salesforce/apex/SeasonSetupController.addWeeksFromSeasonDates";
import saveRow from "@salesforce/apex/SetupTablesController.saveRow";
import deletePreview from "@salesforce/apex/SeasonSetupController.deletePreview";
import archiveSeason from "@salesforce/apex/SeasonArchive.archive";
import bringBackSeason from "@salesforce/apex/SeasonArchive.bringBack";
import mergeLocations from "@salesforce/apex/SetupTablesController.mergeLocations";
import placedInWeeks from "@salesforce/apex/RunsInController.placedInWeeks";
import undoImport from "@salesforce/apex/ImportController.undoImport";
import saveActivityDetails from "@salesforce/apex/ActivitiesController.saveActivityDetails";
import saveWhenItRuns from "@salesforce/apex/ActivitiesController.saveWhenItRuns";
import saveWhoLeadsIt from "@salesforce/apex/ActivitiesController.saveWhoLeadsIt";
import confirmGuess from "@salesforce/apex/SetupGuessesController.confirmGuess";
import openPlan from "@salesforce/apex/SpecialScheduleController.openPlan";
import putWeeksBack from "@salesforce/apex/SeasonSetupController.putWeeksBack";
import setUpNamed from "@salesforce/apex/SpecialPlacingController.setUpNamed";
import choicesSetup from "@salesforce/apex/ChoicesImportController.choicesSetup";
import seatsSetup from "@salesforce/apex/ElectiveSeatsController.seatsSetup";
import getDraft from "@salesforce/apex/ManualBuildController.getDraft";
import startBlankWeek from "@salesforce/apex/ManualBuildController.startBlankWeek";
import getTable from "@salesforce/apex/RootsController.getTable";
import getSavedSchedules from "@salesforce/apex/SchedulesController.getSavedSchedules";
import getVersions from "@salesforce/apex/SchedulesController.getVersions";
import openSchedule from "@salesforce/apex/SchedulesController.openSchedule";
import previewPublish from "@salesforce/apex/ManualBuildController.previewPublish";
import publish from "@salesforce/apex/ManualBuildController.publish";
import getInputs from "@salesforce/apex/GeneratedScheduleController.getInputs";
import getSetupChanges from "@salesforce/apex/SetupMatchController.getSetupChanges";
import { camp as generatedCamp } from "../../generatedSchedule/__tests__/data/camp";
import {
  day as draftDay,
  draft as manualDraft
} from "../../weekEditor/__tests__/data/draftFixture";
import {
  bareName,
  bareRecord,
  nsAddress,
  nsName,
  nsRecord
} from "test-support/namespace";
import { flush } from "test-support/flush";
import { find } from "test-support/week-editor";

/** The page's address as Lightning hands it to the page (its wire), with this state. */
const pageAddress = (state) =>
  require("lightning/navigation").CurrentPageReference.emit({ state });

/** Every call an Apex mock got, as the screen sent it, with bare names (bareRecord checks). */
const sentTo = (mock) => mock.mock.calls.map((call) => bareRecord(call[0]));

const LABELS = [
  { term: "Group", singular: "Bunk", plural: "Bunks", isCustom: true },
  {
    term: "Activity",
    singular: "Activity",
    plural: "Activities",
    isCustom: false
  },
  { term: "Week", singular: "Week", plural: "Weeks", isCustom: false },
  { term: "Season", singular: "Season", plural: "Seasons", isCustom: false },
  { term: "Program", singular: "Program", plural: "Programs", isCustom: false },
  {
    term: "TimeBlock",
    singular: "Time block",
    plural: "Time Blocks",
    isCustom: false
  },
  {
    term: "Division",
    singular: "Division",
    plural: "Divisions",
    isCustom: false
  }
];
const CAMP = { Id: "c1", Name: "Camp Willow" };
const SEASON = {
  Id: "s1",
  Name: "Summer 2026",
  StartDate__c: "2026-06-29",
  EndDate__c: "2026-08-07",
  Status__c: "Planning",
  Camp__c: "c1"
};

function setupWith(overrides = {}) {
  return {
    season: SEASON,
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
        timeBlocks: [{ Id: "t1", Name: "Period 1" }],
        divisions: [{ division: { Id: "d1", Name: "Juniors" }, groups: [] }]
      }
    ],
    labels: LABELS,
    ...overrides
  };
}

async function render() {
  const element = createElement("c-camp-setup", {
    is: CampSetup
  });
  document.body.appendChild(element);
  await flush();
  await flush();
  return element;
}

const q = (element, selector) => element.shadowRoot.querySelector(selector);
const button = (element, label) =>
  [...element.shadowRoot.querySelectorAll("lightning-button")].find(
    (b) => b.label === label
  );
/**
 * New season or Copy this season: the camp row's small menu (step 3b), opened, then the row
 * chosen, as a director would.
 */
async function seasonAction(element, label) {
  const menu = q(element, '[data-id="season-menu"]');
  menu.shadowRoot.querySelector('[data-id="button"]').click();
  await flush();
  const row = [
    ...element.shadowRoot.querySelectorAll(
      '[data-id="season-menu"] [role="menuitem"]'
    )
  ].find((r) => r.textContent.trim() === label);
  row.click();
  await flush();
}
/** Opens a screen from the left-hand menu, as a director would. */
async function openScreen(element, screen) {
  q(element, "c-menu")
    .shadowRoot.querySelector(`[data-screen="${screen}"]`)
    .click();
  await flush();
}
/** The screen shown: every screen stays on the page, all but one hidden. */
const shownScreens = (element) =>
  [...element.shadowRoot.querySelectorAll("[data-screen]")]
    .filter((screen) => !screen.className.includes("slds-hide"))
    .map((screen) => screen.dataset.screen);
const validAll = (element) =>
  element.shadowRoot
    .querySelectorAll("lightning-input, lightning-combobox")
    .forEach((i) => {
      i.reportValidity = () => true;
    });

describe("c-camp-setup", () => {
  beforeEach(() => {
    getLabels.mockResolvedValue(nsRecord(LABELS));
    // The server's question before a delete (SetupDelete): the usual one unless a test says.
    deletePreview.mockResolvedValue({
      label: "Delete",
      message: "Delete it? Anything inside it is deleted too."
    });
  });

  afterEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
    jest.clearAllMocks();
  });

  it("asks a first-time director to name their camp", async () => {
    getCamps
      .mockResolvedValueOnce(nsRecord([]))
      .mockResolvedValueOnce(nsRecord([CAMP]));
    getSeasons.mockResolvedValue(nsRecord([]));
    saveRecords.mockResolvedValue(nsRecord(["c1"]));
    const element = await render();
    expect(element.shadowRoot.textContent).toContain(
      "Start by naming your camp."
    );
    await expect(element).toBeAccessible();

    const name = q(element, 'lightning-input[data-id="camp-name"]');
    name.dispatchEvent(
      new CustomEvent("change", { detail: { value: "Camp Willow" } })
    );
    validAll(element);
    button(element, "Create Camp").click();
    await flush();
    await flush();
    expect(sentTo(saveRecords)).toContainEqual({
      records: [{ sobjectType: "Camp__c", Name: "Camp Willow" }]
    });
    expect(element.shadowRoot.textContent).toContain("Start a New Season");
  });

  describe("styles the page loads", () => {
    it("loads the table style and the typefaces once each, and nothing for date boxes", async () => {
      getCamps.mockResolvedValue(nsRecord([CAMP]));
      getSeasons.mockResolvedValue(nsRecord([SEASON]));
      getSeasonSetup.mockResolvedValue(nsRecord(setupWith()));
      const element = await render();
      // The season's own dates show once its pencil is pressed.
      q(element, '[data-id="edit-season"]').click();
      await flush();
      const loaded = loadStyle.mock.calls.map((call) => call[1]);
      expect(loaded.filter((url) => url.includes("Fonts"))).toEqual([
        expect.stringMatching(/Fonts\/fonts\.css$/)
      ]);
      // The setup tables' fields at rest (ADR 0015 choice 11).
      expect(loaded.filter((url) => url.includes("Table"))).toHaveLength(1);
      // Date boxes are Salesforce's own: their calendar button keeps Salesforce's size (ADR 0013
      // choice 24, changed 2026-11-13: only what Salesforce supports).
      expect(loadStyle).toHaveBeenCalledTimes(2);
      const dates = [
        ...element.shadowRoot.querySelectorAll("lightning-input")
      ].filter((input) => input.type === "date");
      expect(dates.length).toBeGreaterThan(0);
      dates.forEach((input) =>
        expect(input.classList.contains("scheduler-date")).toBe(false)
      );
    });

    it("a page that can't load the style still opens", async () => {
      loadStyle.mockRejectedValueOnce(new Error("Offline."));
      getCamps.mockResolvedValue(nsRecord([CAMP]));
      getSeasons.mockResolvedValue(nsRecord([SEASON]));
      getSeasonSetup.mockResolvedValue(nsRecord(setupWith()));
      const element = await render();
      expect(q(element, '[data-id="error"]')).toBeNull();
      expect(q(element, "c-menu")).not.toBeNull();
    });
  });

  describe("setup tables' fields at rest (ADR 0015 choice 11)", () => {
    it("the style reaches only fields in Shoresh's marked cells, and keeps a focus edge and the error edge", () => {
      const fs = require("fs");
      const path = require("path");
      const css = fs
        .readFileSync(
          path.join(__dirname, "../../../staticresources/Table.css"),
          "utf8"
        )
        .replace(/\/\*[\s\S]*?\*\//g, "");
      const rules = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].map((m) => ({
        selectors: m[1].split(",").map((x) => x.trim()),
        body: m[2]
      }));
      expect(rules.length).toBeGreaterThan(0);
      rules.forEach((rule) =>
        rule.selectors.forEach((selector) =>
          expect(selector).toMatch(
            /^(\.herecomesthe-row\S* )?\.herecomesthe-(cell|name) /
          )
        )
      );
      const focus = rules.find((r) =>
        r.selectors.some((x) => x.endsWith(".slds-input:focus"))
      );
      expect(focus.body).toMatch(
        /border-color:\s*var\(--scheduler-color-highlight/
      );
      const error = rules.find((r) =>
        r.selectors.some((x) => x.includes(".slds-has-error"))
      );
      expect(error.body).toMatch(/border-color:\s*var\(--slds-g-color-error-1/);
    });
  });

  describe("setup screens in the shared table pattern (ADR 0015 choice 11)", () => {
    const TYPES = [
      { Id: "lt1", Name: "Waterfront" },
      { Id: "lt2", Name: "Fields" }
    ];
    const PLACES = [
      { Id: "l1", Name: "Lake", LocationType__c: "lt1", GroupsThatFit__c: 3 },
      { Id: "l2", Name: "Pool", LocationType__c: "lt1", GroupsThatFit__c: 2 },
      {
        Id: "l3",
        Name: "Upper field",
        LocationType__c: "lt2",
        GroupsThatFit__c: 2
      },
      { Id: "l4", Name: "Shed", GroupsThatFit__c: 1 }
    ];
    async function renderWith(overrides = {}) {
      getCamps.mockResolvedValue(nsRecord([CAMP]));
      getSeasons.mockResolvedValue(nsRecord([SEASON]));
      getSeasonSetup.mockResolvedValue(nsRecord(setupWith(overrides)));
      return render();
    }
    const rail = (element, screen) =>
      q(element, `[data-screen="${screen}"] [data-id="setup-rail"]`);
    const count = (element, screen) =>
      rail(element, screen)
        .querySelector('[data-id="count"]')
        .textContent.replace(/\s+/g, " ")
        .trim();
    const sections = (element) =>
      [
        ...element.shadowRoot.querySelectorAll(
          'c-editable-table[data-id="locations"]'
        )
      ].map((t) => [t.heading, t.filterValue, t.showColumns]);

    it("each screen's rail counts its list in the camp's words, one or many", async () => {
      const element = await renderWith({
        programs: [
          {
            program: { Id: "p1", Name: "Main", Monday__c: true },
            timeBlocks: [{ Id: "t1", Name: "Period 1" }],
            divisions: [
              {
                division: { Id: "d1", Name: "Juniors" },
                groups: [
                  { Id: "g1", Name: "Cedar" },
                  { Id: "g2", Name: "Birch" }
                ]
              }
            ]
          }
        ],
        locations: PLACES,
        locationTypes: TYPES
      });
      expect(count(element, "weeks")).toBe("1 week");
      expect(count(element, "divisions")).toBe("1 division");
      // A word the camp typed stays as typed.
      expect(count(element, "groups")).toBe("2 Bunks");
      expect(count(element, "timeBlocks")).toBe("1 time block");
      expect(count(element, "locations")).toBe("4 locations");
    });

    it("the rail holds the screen's heading (read out), Saved, and Import a list as rail items", async () => {
      const element = await renderWith();
      await openScreen(element, "groups");
      const groups = rail(element, "groups");
      const heading = groups.querySelector("[data-heading]");
      expect(heading.tagName).toBe("H2");
      expect(heading.classList.contains("slds-assistive-text")).toBe(true);
      expect(groups.querySelector('[data-id="rail-saved"]').silent).toBe(true);
      const list = groups.querySelector("c-list-import");
      expect(list.variant).toBe("rail");
      expect(list.screenKey).toBe("groups");
      // The next screen's button is at the end of the list, under the rail.
      const next = q(
        element,
        '[data-screen="groups"] .setup-list [data-id="next"]'
      );
      expect(next.label).toBe("Time Blocks →");
      await expect(q(element, '[data-screen="groups"]')).toBeAccessible();
    });

    it("Import a list, opened, is the rail; reviewing a file it is the table too; closed, both are back", async () => {
      const element = await renderWith();
      await openScreen(element, "groups");
      const screen = q(element, '[data-screen="groups"]');
      const list = screen.querySelector("c-list-import");
      const tell = async (detail) => {
        list.dispatchEvent(new CustomEvent("listopen", { detail }));
        await flush();
      };
      await tell({ open: true, review: false });
      expect(screen.className).toContain("screen_importing");
      expect(screen.className).not.toContain("screen_import-review");
      await tell({ open: true, review: true });
      expect(screen.className).toContain("screen_import-review");
      // Only this screen: another screen's rail and table stay.
      expect(q(element, '[data-screen="divisions"]').className).not.toContain(
        "screen_importing"
      );
      await tell({ open: false, review: false });
      expect(screen.className).not.toContain("screen_importing");
    });

    it("picking another season while a file is reviewed brings the screen's rail and table back", async () => {
      const element = await renderWith();
      await openScreen(element, "groups");
      q(element, '[data-screen="groups"] c-list-import').dispatchEvent(
        new CustomEvent("listopen", { detail: { open: true, review: true } })
      );
      await flush();
      expect(q(element, '[data-screen="groups"]').className).toContain(
        "screen_import-review"
      );
      getSeasonSetup.mockResolvedValue(
        nsRecord(
          setupWith({ season: { ...SEASON, Id: "s2", Name: "Summer 2027" } })
        )
      );
      q(element, '[data-id="season-picker"]').dispatchEvent(
        new CustomEvent("change", { detail: { value: "s2" } })
      );
      await flush();
      // The screens were rebuilt with Import a list closed: nothing still hides the table.
      expect(q(element, '[data-screen="groups"]').className).not.toContain(
        "screen_importing"
      );
    });

    it("the rail's quiet Saved shows once a row is saved, and goes while the next is on its way", async () => {
      const element = await renderWith();
      await openScreen(element, "weeks");
      const mark = q(element, '[data-screen="weeks"] [data-id="rail-saved"]');
      const said = () =>
        mark.shadowRoot.querySelector('[data-id="saved"]').textContent;
      let answer;
      saveRow.mockImplementation(
        () =>
          new Promise((resolve) => {
            answer = resolve;
          })
      );
      const send = () =>
        q(element, 'c-editable-table[data-id="weeks"]').dispatchEvent(
          new CustomEvent("save", {
            detail: nsRecord({
              record: { sobjectType: "Week__c", Id: "w1", Name: "Week One" },
              seen: { sobjectType: "Week__c", Name: "Week 1" },
              extras: { weeksOff: [], weeksBackOn: [] },
              onSaved: () => {},
              onFailure: () => {},
              onDone: () => {}
            })
          })
        );
      send();
      await flush();
      expect(said()).toBe("");
      answer(nsRecord({ id: "w1", changed: [] }));
      await flush();
      expect(said()).toContain("Saved");
      send();
      await flush();
      expect(said()).toBe("");
      // Someone else changed it: the table asks, and nothing is Saved yet.
      answer(
        nsRecord({ id: "w1", changed: ["Name"], theirs: { Name: "Wk 1" } })
      );
      await flush();
      expect(said()).toBe("");
    });

    // ADR 0031 piece B: Staff is a list like Locations, after it in the menu, with what each leads.
    it("Staff lists the season's staff with the activities each leads, and counts them", async () => {
      const element = await renderWith({
        staff: [
          { Id: "s1", Name: "Dana" },
          { Id: "s2", Name: "Eli" }
        ],
        activities: [
          {
            Id: "a1",
            Name: "Archery",
            Leaders__r: [{ Id: "l1", StaffMember__c: "s1" }]
          },
          {
            Id: "a2",
            Name: "Swim",
            Leaders__r: [{ Id: "l2", StaffMember__c: "s1" }]
          }
        ]
      });
      await openScreen(element, "staff");
      const table = q(element, 'c-editable-table[data-id="staff"]');
      expect(table.rows.map((r) => r.Name)).toEqual(["Dana", "Eli"]);
      const leads = table.columns.find((c) => c.fieldName === "leads");
      expect(leads.textFor({ Id: "s1" })).toBe("Archery, Swim");
      expect(leads.textFor({ Id: "s2" })).toBe("");
      expect(count(element, "staff")).toBe("2 staff members");
      expect(q(element, '[data-screen="staff"] c-list-import').screenKey).toBe(
        "staff"
      );
    });

    it("locations sit in a section per type, then the places with none, each its own table", async () => {
      const element = await renderWith({
        locations: PLACES,
        locationTypes: TYPES
      });
      await openScreen(element, "locations");
      expect(sections(element)).toEqual([
        ["Waterfront", "lt1", true],
        ["Fields", "lt2", false],
        ["No location type", "", false]
      ]);
      // axe on this screen takes too long for Jest on CI (three tables of places, each with
      // every week's ticks): the real-browser check runs it on Locations in the test org, and
      // c-editable-table's own tests run it on a section.
    });

    it("a camp without types has one section with no heading", async () => {
      const element = await renderWith({ locations: PLACES.slice(3) });
      await openScreen(element, "locations");
      expect(sections(element)).toEqual([[undefined, "", true]]);
      expect(q(element, '[data-id="location-filter"]')).toBeNull();
    });

    it("the rail's type choices show one section; All shows them all again", async () => {
      const element = await renderWith({
        locations: PLACES,
        locationTypes: TYPES
      });
      await openScreen(element, "locations");
      const choices = () => [
        ...q(element, '[data-id="location-filter"]').querySelectorAll("button")
      ];
      expect(
        choices().map((b) => [
          b.textContent.trim(),
          b.getAttribute("aria-pressed")
        ])
      ).toEqual([
        ["All", "true"],
        ["Waterfront", "false"],
        ["Fields", "false"],
        ["No location type", "false"]
      ]);
      expect(
        q(element, '[data-id="location-filter"]').getAttribute("role")
      ).toBe("group");
      choices()[2].click();
      await flush();
      expect(sections(element)).toEqual([["Fields", "lt2", true]]);
      expect(choices()[2].getAttribute("aria-pressed")).toBe("true");
      expect(choices()[2].classList.contains("scheduler-raised")).toBe(true);
      choices()[0].click();
      await flush();
      expect(sections(element).length).toBe(3);
    });

    it("No type is offered only while a place has none", async () => {
      const element = await renderWith({
        locations: PLACES.slice(0, 3),
        locationTypes: TYPES
      });
      await openScreen(element, "locations");
      expect(
        [
          ...q(element, '[data-id="location-filter"]').querySelectorAll(
            "button"
          )
        ].map((b) => b.textContent.trim())
      ).toEqual(["All", "Waterfront", "Fields"]);
      expect(sections(element).map(([h]) => h)).toEqual([
        "Waterfront",
        "Fields"
      ]);
    });

    it("a place's row shows what is held there; its type and notes are its details", async () => {
      const element = await renderWith({
        locations: PLACES,
        locationTypes: TYPES,
        activities: [
          { Id: "a1", Name: "Swim", Location__c: "l1" },
          { Id: "a2", Name: "Canoe", Location__c: "l1" },
          { Id: "a3", Name: "Soccer", Location__c: "l3" }
        ]
      });
      await openScreen(element, "locations");
      const table = q(element, 'c-editable-table[data-id="locations"]');
      const held = table.columns.find((c) => c.type === "readonly");
      expect(held.label).toBe("Activities held here");
      expect(held.textFor(nsRecord(PLACES[0]))).toBe("Swim, Canoe");
      expect(held.textFor({})).toBe("");
      expect(
        table.columns.filter((c) => c.more).map((c) => bareName(c.fieldName))
      ).toEqual(["LocationType__c", "Notes__c"]);
    });

    describe("a place whose type changes takes the cursor to its new section (WCAG 2.4.3)", () => {
      const tables = (element) => [
        ...element.shadowRoot.querySelectorAll(
          'c-editable-table[data-id="locations"]'
        )
      ];
      const tableFor = (element, type) =>
        tables(element).find((t) => t.filterValue === type);
      const inTable = (table, selector) =>
        table.shadowRoot.querySelector(selector);
      /** The place's details open, its type changed, then Enter in its notes. */
      async function moveLake(element, to, id = "l1", from = "lt1") {
        const waterfront = tableFor(element, from);
        inTable(
          waterfront,
          `[data-id="more"][data-row-key="row-${id}"]`
        ).click();
        await flush();
        const type = inTable(
          waterfront,
          `[data-row-key="row-${id}"][data-field="${nsName("LocationType__c")}"]`
        );
        type.value = to;
        type.dispatchEvent(
          new CustomEvent("change", { detail: { value: to } })
        );
        await flush();
        waterfront.shadowRoot
          .querySelectorAll("lightning-input, lightning-combobox")
          .forEach((i) => {
            i.reportValidity = () => true;
            i.checkValidity = () => true;
          });
        const notes = inTable(
          waterfront,
          `[data-row-key="row-${id}"][data-field="${nsName("Notes__c")}"]`
        );
        notes.tabIndex = 0;
        notes.focus();
        expect(waterfront.shadowRoot.activeElement).toBe(notes);
        saveRow.mockResolvedValue(nsRecord({ id, changed: [] }));
        getSeasonSetup.mockResolvedValue(
          nsRecord(
            setupWith({
              locations: PLACES.map((p) => ({
                ...p,
                ...(p.Id === id ? { LocationType__c: to } : {})
              })),
              locationTypes: TYPES
            })
          )
        );
        // The test stand-in for a Salesforce input can't take focus itself: what took it is
        // listed as section:row:field.
        const focus = jest.spyOn(HTMLElement.prototype, "focus");
        notes.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Enter",
            bubbles: true,
            composed: true
          })
        );
        await flush();
        await flush();
        const focused = focus.mock.contexts.map(
          (el) =>
            `${el.getRootNode().host.dataset.type}:${el.dataset.rowKey}:${bareName(el.dataset.field)}`
        );
        focus.mockRestore();
        expect(saveRow).toHaveBeenCalledTimes(1);
        return { notes, focused };
      }

      it("the same field in the place's row, its details open again, and the move said", async () => {
        const element = await renderWith({
          locations: PLACES,
          locationTypes: TYPES
        });
        await openScreen(element, "locations");
        const { notes, focused } = await moveLake(element, "lt2");
        // Without this, the field with the cursor is gone and the cursor is at the page's top.
        expect(notes.isConnected).toBe(false);
        expect(tableFor(element, "lt1").showsRow("l1")).toBe(false);
        const fields = tableFor(element, "lt2");
        expect(fields.showsRow("l1")).toBe(true);
        expect(focused).toEqual(["lt2:row-l1:Notes__c"]);
        expect(
          inTable(
            fields,
            '[data-id="more"][data-row-key="row-l1"]'
          ).getAttribute("aria-expanded")
        ).toBe("true");
        expect(inTable(fields, '[data-id="announce"]').saying).toContain(
          "Lake moved to Fields"
        );
      });

      it("while the rail shows only the old type, the cursor stays in that section's blank row", async () => {
        const element = await renderWith({
          locations: PLACES,
          locationTypes: TYPES
        });
        await openScreen(element, "locations");
        [
          ...q(element, '[data-id="location-filter"]').querySelectorAll(
            "button"
          )
        ][1].click();
        await flush();
        expect(tables(element).length).toBe(1);
        const { focused } = await moveLake(element, "");
        const waterfront = tableFor(element, "lt1");
        expect(waterfront.showsRow("l1")).toBe(false);
        expect(focused).toEqual(["lt1:add:Name"]);
        expect(inTable(waterfront, '[data-id="announce"]').saying).toContain(
          "Lake moved to No location type"
        );
      });

      it("from a section that goes with it (the last place with no type): to its new one", async () => {
        const element = await renderWith({
          locations: PLACES,
          locationTypes: TYPES
        });
        await openScreen(element, "locations");
        const { focused } = await moveLake(element, "lt1", "l4", "");
        expect(sections(element).map(([h]) => h)).toEqual([
          "Waterfront",
          "Fields"
        ]);
        expect(focused).toEqual(["lt1:row-l4:Notes__c"]);
        expect(
          inTable(tableFor(element, "lt1"), '[data-id="announce"]').saying
        ).toContain("Shed moved to Waterfront");
      });
    });
  });

  describe("setup screens, step 3b (ADR 0015 choice 12)", () => {
    const ACTIVITIES = [
      {
        Id: "a1",
        Name: "Archery",
        TimesPerWeekMin__c: 2,
        TimesPerWeekMax__c: 3,
        Eligibilities__r: []
      },
      {
        Id: "a2",
        Name: "Canoe",
        TimesPerWeekMin__c: 1,
        TimesPerWeekMax__c: 7,
        Eligibilities__r: [{ Division__c: "d1" }, { Group__c: "g1" }]
      }
    ];
    const PROGRAMS = [
      {
        program: { Id: "p1", Name: "Main", Monday__c: true },
        timeBlocks: [{ Id: "t1", Name: "Period 1" }],
        divisions: [
          {
            division: { Id: "d1", Name: "Juniors" },
            groups: [{ Id: "g1", Name: "Cedar" }]
          }
        ],
        fixedActivities: [{ Id: "f1", Name: "Lunch", TimeBlock__c: "t1" }],
        recurringActivities: [
          { Id: "r1", Name: "Swim", TimeBlock__c: "t1" },
          { Id: "r2", Name: "Lake", TimeBlock__c: "t1" }
        ]
      }
    ];
    async function renderWith(overrides = {}, camps = [CAMP]) {
      getCamps.mockResolvedValue(nsRecord(camps));
      getSeasons.mockResolvedValue(nsRecord([SEASON]));
      getSeasonSetup.mockResolvedValue(
        nsRecord(
          setupWith({
            activities: ACTIVITIES,
            programs: PROGRAMS,
            ...overrides
          })
        )
      );
      return render();
    }
    const railCount = (element, screen) =>
      q(element, `[data-screen="${screen}"] [data-id="count"]`)
        .textContent.replace(/\s+/g, " ")
        .trim();

    it("Activities, Fixed and Recurring activities each have the rail: count, Saved, Import a list", async () => {
      const element = await renderWith();
      expect(railCount(element, "activities")).toBe("2 activities");
      expect(railCount(element, "fixedActivities")).toBe("1 fixed activity");
      expect(railCount(element, "recurringActivities")).toBe(
        "2 recurring activities"
      );
      ["activities", "fixedActivities", "recurringActivities"].forEach(
        (screen) => {
          const rail = q(
            element,
            `[data-screen="${screen}"] [data-id="setup-rail"]`
          );
          expect(rail.querySelector("[data-heading]").tagName).toBe("H2");
          expect(rail.querySelector('[data-id="rail-saved"]').silent).toBe(
            true
          );
          const list = rail.querySelector("c-list-import");
          expect([list.variant, list.screenKey]).toEqual(["rail", screen]);
        }
      );
      // Fixed and Recurring are separate screens (decision 42), each with its programs' tables.
      await openScreen(element, "recurringActivities");
      expect(
        q(element, '[data-screen="recurringActivities"] c-program').show
      ).toBe("recurringActivities");
      expect(q(element, '[data-screen="fixedActivities"] c-program').show).toBe(
        "fixedActivities"
      );
      // Their rail, grid and list are the frame's zones, as on the other setup screens.
      expect(q(element, ".body_flush")).not.toBeNull();
    });

    it("how often is on one scale, the camp's highest weekly count; who is quiet Everyone unless limited", async () => {
      const element = await renderWith();
      await openScreen(element, "activities");
      const table = q(element, 'c-editable-table[data-id="activities"]');
      const often = table.columns.find((c) => c.type === "often");
      expect(often.scale).toBe(7);
      expect(often.label).toBe("Times Per Week");
      expect(bareName(often.maxField)).toBe("TimesPerWeekMax__c");
      expect(bareName(often.noMaxField)).toBe("NoWeeklyMax__c");
      const who = table.columns.find((c) => c.fieldName === "whoCanDoIt");
      const [archery, canoe] = nsRecord(ACTIVITIES);
      expect([who.textFor(archery), who.exceptionFor(archery)]).toEqual([
        "Everyone",
        false
      ]);
      expect([who.textFor(canoe), who.exceptionFor(canoe)]).toEqual([
        "Juniors, Cedar",
        true
      ]);
      expect(table.columns[0].label).toBe("Activity");
    });

    it("an activity's details open beside the table, and its own fields are compared and set as a row's", async () => {
      const answer = nsRecord({ id: "a1", changed: [] });
      saveRow.mockResolvedValue(answer);
      const element = await renderWith();
      await openScreen(element, "activities");
      const details = q(element, "c-activity-details");
      // In the zone beside the list, not under it.
      expect(details.parentElement.className).toBe("setup-split");
      const onSaved = jest.fn();
      details.dispatchEvent(
        new CustomEvent("save", {
          detail: {
            record: nsRecord({
              sobjectType: "Activity__c",
              Id: "a1",
              Priority__c: "High"
            }),
            seen: () =>
              nsRecord({
                sobjectType: "Activity__c",
                Id: "a1",
                Name: "Archery",
                Priority__c: "Low"
              }),
            onSaved,
            onFailure: jest.fn(),
            shown: () => true
          }
        })
      );
      await flush();
      await flush();
      // Never last-write-wins (ADR 0011 choice 5): saveRow, with what the field held when seen.
      expect(sentTo(saveRow)).toContainEqual({
        record: { sobjectType: "Activity__c", Id: "a1", Priority__c: "High" },
        seen: {
          sobjectType: "Activity__c",
          Id: "a1",
          Name: "Archery",
          Priority__c: "Low"
        },
        extras: null
      });
      expect(saveRecords).not.toHaveBeenCalled();
      expect(saveActivityDetails).not.toHaveBeenCalled();
      // The panel hears the answer: here saved; else what someone else changed.
      expect(onSaved).toHaveBeenCalledWith(answer);
    });

    // CORE-6.26 (review of #648): a save queued while the details closed (the activity deleted,
    // the season changed) says the activity is no longer there, and sends nothing.
    it("CORE-6.26: a details save whose activity is no longer shown says it is no longer there", async () => {
      const element = await renderWith();
      await openScreen(element, "activities");
      const details = q(element, "c-activity-details");
      const onFailure = jest.fn();
      details.dispatchEvent(
        new CustomEvent("save", {
          detail: {
            record: nsRecord({
              sobjectType: "Activity__c",
              Id: "a1",
              Priority__c: "High"
            }),
            seen: () => null,
            onSaved: jest.fn(),
            onFailure,
            shown: () => false
          }
        })
      );
      await flush();
      await flush();
      expect(saveRow).not.toHaveBeenCalled();
      expect(q(element, '[data-id="error"]').textContent).toContain(
        "That activity is no longer there."
      );
      expect(q(element, '[data-id="error"]').textContent).not.toContain(
        "These screens can't save that."
      );
    });

    // CORE-6.26 (second re-review of #648): the same for a rule of the details, whose ticket
    // says nothing seen once its activity is gone.
    it("CORE-6.26: a details rule whose activity is no longer shown says it is no longer there", async () => {
      const element = await renderWith();
      await openScreen(element, "activities");
      q(element, "c-activity-details").dispatchEvent(
        new CustomEvent("save", {
          detail: {
            rules: nsRecord({ sobjectType: "Activity__c", Id: "a1" }),
            whoCanDoIt: [],
            seen: () => ({ seen: null, seenWho: [] }),
            onSaved: jest.fn(),
            onFailure: jest.fn(),
            shown: () => false
          }
        })
      );
      await flush();
      await flush();
      expect(saveActivityDetails).not.toHaveBeenCalled();
      expect(q(element, '[data-id="error"]').textContent).toContain(
        "That activity is no longer there."
      );
    });

    it("CORE-6.44: details that break on someone else's change, which saved nothing, are said as not saved, never Done", async () => {
      jest.spyOn(console, "error").mockImplementation(() => {});
      const element = await renderWith();
      await openScreen(element, "activities");
      saveWhenItRuns.mockResolvedValueOnce(
        nsRecord({ theirOffTimes: [{ weekday: "Monday" }] })
      );
      q(element, "c-activity-details").dispatchEvent(
        new CustomEvent("save", {
          detail: {
            activityId: "a1",
            offTimes: [],
            seen: () => [],
            onSaved: () => {
              throw new TypeError("broke");
            },
            onFailure: jest.fn(),
            shown: () => true
          }
        })
      );
      await flush();
      await flush();
      console.error.mockRestore();
      expect(q(element, '[data-id="error"]').textContent).toMatch(
        /^Activity details not saved\. Try again\. For support: [A-Z0-9]{3}-[A-Z0-9]{3}\.$/
      );
    });

    it("an activity's field someone else changed since is asked about in its details, never overwritten", async () => {
      const element = await renderWith();
      await openScreen(element, "activities");
      const details = q(element, "c-activity-details");
      await details.open(details.setup.activities[0].Id);
      await flush();
      saveRow.mockResolvedValue(
        nsRecord({
          id: null,
          changed: [nsName("Priority__c")],
          theirs: { Id: details.setup.activities[0].Id, Priority__c: "High" }
        })
      );
      const priority = details.shadowRoot.querySelector(
        '[data-field="priority"]'
      );
      priority.value = "Low";
      priority.dispatchEvent(
        new CustomEvent("change", { detail: { value: "Low" } })
      );
      await flush();
      await flush();
      expect(saveRow).toHaveBeenCalledTimes(1);
      expect(saveRecords).not.toHaveBeenCalled();
      const conflict = details.shadowRoot.querySelector('[data-id="conflict"]');
      expect(conflict).not.toBeNull();
      expect(
        [...conflict.querySelectorAll("dd")].map((d) => d.textContent.trim())
      ).toEqual(["High", "Low"]);
    });

    describe("activities grouped by priority (desktop ActivitiesScreen.jsx, decision 45)", () => {
      const sections = (element) => [
        ...element.shadowRoot.querySelectorAll(
          'c-editable-table[data-id="activities"]'
        )
      ];
      const section = (element, priority) =>
        q(
          element,
          `c-editable-table[data-id="activities"][data-priority="${priority}"]`
        );
      const chevron = (table, id) =>
        table.shadowRoot.querySelector(
          `[data-id="details"][data-row-key="row-${id}"]`
        );
      const withPriorities = (archery, canoe) => ({
        activities: [
          { ...ACTIVITIES[0], Priority__c: archery },
          { ...ACTIVITIES[1], Priority__c: canoe }
        ]
      });

      it("High then Low, each headed with its count, the columns above the first", async () => {
        const element = await renderWith(withPriorities("High", "Low"));
        await openScreen(element, "activities");
        const [high, low] = sections(element);
        expect(sections(element).length).toBe(2);
        expect([high.heading, high.showColumns]).toEqual([
          "High Priority",
          true
        ]);
        expect([low.heading, low.showColumns]).toEqual(["Low Priority", false]);
        expect(high.title).toBe("Activity catalogue: High Priority");
        // Every activity is handed to both, so same-name dots compare across sections.
        expect(high.rows.length).toBe(2);
        expect(low.rows.length).toBe(2);
        expect([high.showsRow("a1"), high.showsRow("a2")]).toEqual([
          true,
          false
        ]);
        expect([low.showsRow("a1"), low.showsRow("a2")]).toEqual([false, true]);
        expect(
          high.shadowRoot.querySelector(".section-count").textContent.trim()
          // A count carries its unit (word walk W1).
        ).toBe("1 activity");
        // Each blank row starts in its section's priority; the rest are the usual defaults.
        expect(bareRecord(high.newRowDefaults)).toEqual(
          expect.objectContaining({ Priority__c: "High", Length__c: 1 })
        );
        expect(bareRecord(low.newRowDefaults)).toEqual(
          expect.objectContaining({ Priority__c: "Low", Length__c: 1 })
        );
      });

      // CORE-1.21
      it("a blank priority is Low; High shows only while it holds an activity", async () => {
        const element = await renderWith(withPriorities(undefined, "Low"));
        await openScreen(element, "activities");
        const only = sections(element);
        expect(only.map((t) => t.dataset.priority)).toEqual(["Low"]);
        expect([only[0].heading, only[0].showColumns]).toEqual([
          "Low Priority",
          true
        ]);
        expect([only[0].showsRow("a1"), only[0].showsRow("a2")]).toEqual([
          true,
          true
        ]);
      });

      it("Low stays, holding the blank row new activities start in, when every activity is High", async () => {
        const element = await renderWith(withPriorities("High", "High"));
        await openScreen(element, "activities");
        const [high, low] = sections(element);
        expect([high.dataset.priority, low.dataset.priority]).toEqual([
          "High",
          "Low"
        ]);
        expect([low.showsRow("a1"), low.showsRow("a2")]).toEqual([
          false,
          false
        ]);
        expect(
          low.shadowRoot.querySelector('[data-row-key="add"]')
        ).not.toBeNull();
      });

      it("with no activities, only the empty list: no heading", async () => {
        const element = await renderWith({ activities: [] });
        await openScreen(element, "activities");
        const only = sections(element);
        expect(only.length).toBe(1);
        expect(only[0].heading).toBeUndefined();
        expect(only[0].title).toBe("Activity catalogue");
        expect(only[0].shadowRoot.querySelector("c-empty-state").title).toBe(
          "No activities yet"
        );
      });

      it("a priority changed in the details moves the row to its section, still marked open; Close goes to its chevron there", async () => {
        saveRow.mockResolvedValue(nsRecord({ id: "a2", changed: [] }));
        const element = await renderWith(withPriorities("High", "High"));
        await openScreen(element, "activities");
        chevron(section(element, "High"), "a2").click();
        await flush();
        await flush();
        const details = q(element, "c-activity-details");
        expect(details.openActivityId).toBe("a2");
        // The save, then the season read again with Canoe now Low.
        getSeasonSetup.mockResolvedValue(
          nsRecord(
            setupWith({
              programs: PROGRAMS,
              ...withPriorities("High", "Low")
            })
          )
        );
        const priority = details.shadowRoot.querySelector(
          '[data-field="priority"]'
        );
        priority.value = "Low";
        priority.dispatchEvent(
          new CustomEvent("change", { detail: { value: "Low" } })
        );
        await flush();
        await flush();
        await flush();
        expect(sentTo(saveRow)[0].record).toEqual({
          sobjectType: "Activity__c",
          Id: "a2",
          Priority__c: "Low"
        });
        // Archery keeps High showing, above; Canoe is in Low now, its row still marked open.
        const low = section(element, "Low");
        expect(low.showsRow("a2")).toBe(true);
        expect(section(element, "High").showsRow("a2")).toBe(false);
        expect(chevron(low, "a2").getAttribute("aria-expanded")).toBe("true");
        details.shadowRoot.querySelector('[data-id="close"]').click();
        await flush();
        await flush();
        expect(low.shadowRoot.activeElement).toBe(chevron(low, "a2"));
      });
    });

    describe("the camp and season in the menu's camp row", () => {
      const head = (element) => q(element, '[data-id="camp-head"]');

      it("sits in the menu, not in a row above the rail", async () => {
        const element = await renderWith();
        const menu = q(element, "c-menu");
        expect(menu.controls).toBe(true);
        expect(head(element).slot).toBe("camp");
        expect(head(element).parentElement).toBe(menu);
        // No row above the rail: the frame holds only its body.
        expect(
          [...q(element, ".piece.frame").children].map((n) => n.dataset.id)
        ).toEqual(["frame-body"]);
        // One camp: its name as words; the season picker and its pencil under it.
        expect(q(element, '[data-id="camp-picker"]')).toBeNull();
        expect(q(element, '[data-id="camp-name"]').textContent).toBe(
          "Camp Willow"
        );
        ["season-picker", "edit-season", "season-menu"].forEach((id) =>
          expect(
            head(element).querySelector(`[data-id="${id}"]`)
          ).not.toBeNull()
        );
        // The season's details open there too, under the pickers.
        q(element, '[data-id="edit-season"]').click();
        await flush();
        expect(
          head(element).querySelector('[data-id="season-form"]')
        ).not.toBeNull();
      });

      it("several camps: the camp's name is its picker", async () => {
        const element = await renderWith({}, [
          CAMP,
          { Id: "c2", Name: "Camp Oak" }
        ]);
        const picker = head(element).querySelector('[data-id="camp-picker"]');
        expect(picker.options.map((o) => o.label)).toEqual([
          "Camp Willow",
          "Camp Oak"
        ]);
        expect(q(element, '[data-id="camp-name"]')).toBeNull();
      });

      // CORE-6.39: the camp picker stays open while a camp is read.
      async function twoCampsWithASlowRead() {
        const element = await renderWith({}, [
          CAMP,
          { Id: "c2", Name: "Camp Oak" }
        ]);
        let slow;
        let slowFails;
        getSeasons.mockReturnValueOnce(
          new Promise((resolve, reject) => {
            slow = resolve;
            slowFails = reject;
          })
        );
        const pick = (id) =>
          head(element)
            .querySelector('[data-id="camp-picker"]')
            .dispatchEvent(
              new CustomEvent("change", { detail: { value: id } })
            );
        pick("c2");
        await flush();
        getSeasons.mockResolvedValueOnce(nsRecord([SEASON]));
        pick("c1");
        await flush();
        getSeasonSetup.mockClear();
        return { element, slow, slowFails };
      }

      it("CORE-6.39: an older camp's read answering late never replaces the camp picked after it", async () => {
        const { slow } = await twoCampsWithASlowRead();
        slow(nsRecord([{ ...SEASON, Id: "sOld", Name: "Old", Camp__c: "c2" }]));
        await flush();
        expect(getSeasonSetup).not.toHaveBeenCalled();
      });

      it("CORE-6.39: an older camp's read failing late shows no refusal over the camp picked after it", async () => {
        const { element, slowFails } = await twoCampsWithASlowRead();
        slowFails({ body: { message: "Offline." } });
        await flush();
        expect(q(element, '[data-id="error"]')).toBeNull();
      });

      // CORE-6.39: the screen shows the camp and season asked for last, whole or not at all.
      const twoCamps = [CAMP, { Id: "c2", Name: "Camp Oak" }];
      const pickCamp = async (element, id) => {
        head(element)
          .querySelector('[data-id="camp-picker"]')
          .dispatchEvent(new CustomEvent("change", { detail: { value: id } }));
        await flush();
      };
      const hasTables = (element) =>
        q(element, '[data-screen="activities"] c-editable-table') !== null;

      it("CORE-6.39: another camp picked takes the camp before off the screens, whether its read is slow or fails", async () => {
        const element = await renderWith({}, twoCamps);
        expect(hasTables(element)).toBe(true);
        getSeasons.mockReturnValueOnce(new Promise(() => {}));
        await pickCamp(element, "c2");
        expect(hasTables(element)).toBe(false);
        const failing = await renderWith({}, twoCamps);
        getSeasons.mockRejectedValueOnce({ body: { message: "Offline." } });
        await pickCamp(failing, "c2");
        expect(hasTables(failing)).toBe(false);
        expect(q(failing, '[data-id="error"]').textContent).toContain(
          "Offline."
        );
      });

      it("CORE-6.39: a season of the camp left that fails to read late shows no refusal over the camp picked after it", async () => {
        const element = await renderWith({}, twoCamps);
        let fail;
        getSeasonSetup.mockReturnValueOnce(
          new Promise((resolve, reject) => {
            fail = reject;
          })
        );
        getSeasons.mockResolvedValueOnce(
          nsRecord([{ ...SEASON, Id: "s2", Camp__c: "c2" }])
        );
        await pickCamp(element, "c2");
        await pickCamp(element, "c1");
        fail({ body: { message: "Offline." } });
        await flush();
        expect(q(element, '[data-id="error"]')).toBeNull();
        expect(hasTables(element)).toBe(true);
      });

      it("CORE-6.39: a season picked and then another: the first one's read failing late shows no refusal over the second", async () => {
        const second = { ...SEASON, Id: "s2", Name: "Summer 2027" };
        const element = await renderWith({}, twoCamps);
        getSeasons.mockReset();
        getSeasons.mockResolvedValue(nsRecord([SEASON, second]));
        await pickCamp(element, "c1");
        let fail;
        getSeasonSetup.mockReturnValueOnce(
          new Promise((resolve, reject) => {
            fail = reject;
          })
        );
        const pickSeason = async (value) => {
          q(element, '[data-id="season-picker"]').dispatchEvent(
            new CustomEvent("change", { detail: { value } })
          );
          await flush();
        };
        await pickSeason("s2");
        getSeasonSetup.mockResolvedValue(nsRecord(setupWith({})));
        await pickSeason("s1");
        fail({ body: { message: "Offline." } });
        await flush();
        expect(q(element, '[data-id="error"]')).toBeNull();
        expect(hasTables(element)).toBe(true);
      });

      it("CORE-6.39: a question open about the camp left goes with it, and is not answered on the next", async () => {
        const element = await renderWith({}, twoCamps);
        q(element, 'c-editable-table[data-id="weeks"]').dispatchEvent(
          new CustomEvent("delete", {
            detail: { recordId: "w1", name: "Week 1" }
          })
        );
        await flush();
        expect(openQuestion(element)).not.toBeNull();
        getSeasons.mockReturnValueOnce(new Promise(() => {}));
        await pickCamp(element, "c2");
        expect(openQuestion(element)).toBeNull();
        expect(deleteRecord).not.toHaveBeenCalled();
      });

      it("CORE-6.39: the camps read for an address that fails late shows no refusal over the one asked for after it, and one that fails last is told", async () => {
        const element = await renderWith({}, twoCamps);
        let fail;
        getCamps.mockReturnValueOnce(
          new Promise((resolve, reject) => {
            fail = reject;
          })
        );
        pageAddress({ c__season: "s2" });
        await flush();
        pageAddress({ c__season: "s1" });
        await flush();
        await flush();
        fail({ body: { message: "Offline." } });
        await flush();
        expect(q(element, '[data-id="error"]')).toBeNull();
        getCamps.mockRejectedValueOnce({ body: { message: "Offline." } });
        pageAddress({ c__season: "s2" });
        await flush();
        await flush();
        expect(q(element, '[data-id="error"]').textContent).toContain(
          "Couldn't open the camp setup. Offline."
        );
      });

      const seasonValue = (element) =>
        q(element, '[data-id="season-picker"]').value;
      const slowOnce = (mock) => {
        let answer;
        mock.mockReturnValueOnce(
          new Promise((resolve) => {
            answer = resolve;
          })
        );
        return (value) => answer(value);
      };

      it("CORE-6.39: the seasons read again after an import never go under a camp picked meanwhile", async () => {
        const element = await renderWith({}, twoCamps);
        const answer = slowOnce(getSeasons);
        q(element, "c-roots").dispatchEvent(new CustomEvent("imported"));
        await flush();
        const oaks = { ...SEASON, Id: "s2", Name: "Oak 2027", Camp__c: "c2" };
        getSeasons.mockResolvedValueOnce(nsRecord([oaks]));
        await pickCamp(element, "c2");
        answer(nsRecord([SEASON]));
        await flush();
        expect(
          q(element, '[data-id="season-picker"]').options.map((o) => o.value)
        ).toEqual(["s2"]);
        expect(seasonValue(element)).toBe("s2");
      });

      it("CORE-6.39: undoing an import that made a season leaves open the season a link opened while it was undone", async () => {
        const second = { ...SEASON, Id: "s2", Name: "Summer 2027" };
        const element = await renderWith({}, twoCamps);
        getSeasons.mockReset();
        getSeasons.mockResolvedValue(nsRecord([SEASON, second]));
        await pickCamp(element, "c1");
        const answer = slowOnce(undoImport);
        q(element, "c-roots").dispatchEvent(
          new CustomEvent("undoimport", {
            detail: { importId: "i1", files: "Copy" }
          })
        );
        await flush();
        openQuestion(element).dispatchEvent(
          new CustomEvent("answer", { detail: { yes: true } })
        );
        await flush();
        expect(undoImport).toHaveBeenCalledTimes(1);
        // The picker is held while it is undone; a link still opens another season.
        q(element, '[data-id="season-picker"]').dispatchEvent(
          new CustomEvent("change", { detail: { value: "s2" } })
        );
        await flush();
        expect(seasonValue(element)).toBe("s1");
        pageAddress({ c__season: "s2" });
        await flush();
        await flush();
        answer({ removed: 1, restored: 0, kept: [], seasonRemoved: true });
        await flush();
        await flush();
        expect(seasonValue(element)).toBe("s2");
      });

      // Each of these opens a season when it is done: the picker is held meanwhile, and a season a
      // link opened stays.
      describe("CORE-6.39: while a season is saved the picker is held, and a link's season stays", () => {
        const second = { ...SEASON, Id: "s2", Name: "Summer 2027" };
        const old = {
          ...SEASON,
          Id: "s0",
          Name: "Summer 2025",
          Archived__c: true
        };
        const ready = async (seasons = [SEASON, second]) => {
          const element = await renderWith({}, twoCamps);
          getSeasons.mockReset();
          getSeasons.mockResolvedValue(nsRecord(seasons));
          await pickCamp(element, "c1");
          return element;
        };
        const pickSeason = async (element, value) => {
          q(element, '[data-id="season-picker"]').dispatchEvent(
            new CustomEvent("change", { detail: { value } })
          );
          await flush();
        };
        const chooseInMenu = async (element, value) => {
          q(element, `[data-id="season-menu"] [data-value="${value}"]`).click();
          await flush();
        };
        const deleteAskedAndYes = async (element) => {
          q(element, '[data-id="edit-season"]').click();
          await flush();
          button(element, "Delete Season").click();
          await flush();
          openQuestion(element).dispatchEvent(
            new CustomEvent("answer", { detail: { yes: true } })
          );
          await flush();
        };
        const expectLinkStays = async (element, saveMock, answer, value) => {
          expect(saveMock).toHaveBeenCalledTimes(1);
          const shown = seasonValue(element);
          await pickSeason(element, "s2");
          expect(seasonValue(element)).toBe(shown);
          pageAddress({ c__season: "s2" });
          await flush();
          await flush();
          answer(value);
          await flush();
          await flush();
          expect(seasonValue(element)).toBe("s2");
          expect(q(element, '[data-id="error"]')).toBeNull();
        };

        it("creating one", async () => {
          const element = await ready([
            SEASON,
            second,
            { ...SEASON, Id: "s3", Name: "New" }
          ]);
          saveRecords.mockClear();
          const answer = slowOnce(saveRecords);
          await chooseInMenu(element, "new");
          validAll(element);
          button(element, "Create Season").click();
          await flush();
          await expectLinkStays(element, saveRecords, answer, nsRecord(["s3"]));
        });

        it("deleting one", async () => {
          const element = await ready();
          deletePreview.mockResolvedValueOnce({ label: "Delete?", lines: [] });
          deleteRecord.mockClear();
          const answer = slowOnce(deleteRecord);
          await deleteAskedAndYes(element);
          await expectLinkStays(element, deleteRecord, answer);
        });

        it("archiving one", async () => {
          const element = await ready();
          deletePreview.mockResolvedValueOnce({
            refusal: "Kept as history.",
            archivable: true
          });
          archiveSeason.mockClear();
          const answer = slowOnce(archiveSeason);
          await deleteAskedAndYes(element);
          await expectLinkStays(element, archiveSeason, answer);
        });

        it("bringing one back", async () => {
          const element = await ready([SEASON, second, old]);
          await chooseInMenu(element, "open:s0");
          bringBackSeason.mockClear();
          const answer = slowOnce(bringBackSeason);
          await chooseInMenu(element, "bringBack");
          await expectLinkStays(element, bringBackSeason, answer);
        });
      });

      it("New season and Copy this season are a small menu, named, held while the page is busy", async () => {
        const element = await renderWith();
        const menu = q(element, '[data-id="season-menu"]');
        expect(menu.menu).toBe(true);
        expect(menu.alternativeText).toBe("Season Actions");
        const rows = () => [
          ...element.shadowRoot.querySelectorAll(
            '[data-id="season-menu"] [role="menuitem"]'
          )
        ];
        expect(rows().map((r) => r.textContent.trim())).toEqual([
          "New Season",
          "Copy This Season"
        ]);
        expect(rows().map((r) => r.dataset.value)).toEqual(["new", "copy"]);
        // While the page is busy (filling in weeks, here) nothing opens from it.
        addWeeksFromSeasonDates.mockReturnValue(new Promise(() => {}));
        const fresh = await renderWith({ weeks: [] });
        await openScreen(fresh, "weeks");
        q(fresh, '[data-id="fill-weeks"]').click();
        await flush();
        expect(
          [
            ...fresh.shadowRoot.querySelectorAll(
              '[data-id="season-menu"] [role="menuitem"]'
            )
          ].map((r) => r.disabled)
        ).toEqual([true, true]);
      });
    });
  });

  describe("the frame (ADR 0015)", () => {
    it("ships Inter and the one mono with their licences, and the style names only those files", () => {
      const fs = require("fs");
      const path = require("path");
      const dir = path.join(__dirname, "../../../staticresources/Fonts");
      const css = fs.readFileSync(path.join(dir, "fonts.css"), "utf8");
      const urls = [...css.matchAll(/url\("([^"]+)"\)/g)].map((m) => m[1]);
      expect(urls.length).toBe(8);
      urls.forEach((url) => {
        // Relative, inside the resource: no font server outside the org (CSP).
        expect(url).toMatch(/^files\/[a-z0-9-]+\.woff2$/);
        expect(fs.existsSync(path.join(dir, url))).toBe(true);
      });
      expect(css).toContain('font-family: "Inter"');
      expect(css).toContain('font-family: "JetBrains Mono"');
      expect(css).toContain("font-display: swap");
      ["OFL-Inter.txt", "OFL-JetBrainsMono.txt"].forEach((name) =>
        expect(fs.readFileSync(path.join(dir, name), "utf8")).toContain(
          "SIL Open Font License, Version 1.1"
        )
      );
    });

    // WEEK-6.16
    it("only the schedule screen shown is told it is on screen, so a hidden one doesn't read on window focus", async () => {
      getCamps.mockResolvedValue(nsRecord([CAMP]));
      getSeasons.mockResolvedValue(nsRecord([SEASON]));
      getSeasonSetup.mockResolvedValue(nsRecord(setupWith()));
      const element = await render();
      const manual = q(element, "c-manual-build");
      const generated = q(element, "c-generated-schedule");
      expect([manual.offScreen, generated.offScreen]).toEqual([true, true]);
      await openScreen(element, "manualBuild");
      expect([manual.offScreen, generated.offScreen]).toEqual([false, true]);
      await openScreen(element, "generatedSchedule");
      expect([manual.offScreen, generated.offScreen]).toEqual([true, false]);
    });

    it("the menu's foot shows setup changed for the schedule on screen, and opens its list", async () => {
      getCamps.mockResolvedValue(nsRecord([CAMP]));
      getSeasons.mockResolvedValue(nsRecord([SEASON]));
      getSeasonSetup.mockResolvedValue(nsRecord(setupWith()));
      const element = await render();
      const menu = q(element, "c-menu");
      const manual = q(element, '[data-setup-state="manualBuild"]');
      expect(manual.tagName.toLowerCase()).toBe("c-manual-build");
      const opened = jest.fn();
      manual.updateToMatchSetup = opened;
      manual.dispatchEvent(
        new CustomEvent("setupstate", {
          detail: { changed: true, busy: false }
        })
      );
      await flush();
      // Only while that screen is shown.
      expect(menu.setupChanged).toBe(false);
      await openScreen(element, "manualBuild");
      expect(menu.setupChanged).toBe(true);
      expect(menu.setupBusy).toBe(false);
      menu.dispatchEvent(new CustomEvent("updatetomatch"));
      expect(opened).toHaveBeenCalledTimes(1);
      // Generated Schedule's own state, separately.
      await openScreen(element, "generatedSchedule");
      expect(menu.setupChanged).toBe(false);
      q(element, '[data-setup-state="generatedSchedule"]').dispatchEvent(
        new CustomEvent("setupstate", { detail: { changed: true, busy: true } })
      );
      await flush();
      expect(menu.setupChanged).toBe(true);
      expect(menu.setupBusy).toBe(true);
    });

    // The foot sat below the fold at 1440x900 (UI pass, 2026-11-10): the schedule's own entry
    // carries the setup-changed words too (no dot, Greg 2026-12-26), whichever screen is shown (coordinator's call).
    it("a schedule whose week can be updated to match setup carries the words on its menu entry, no dot", async () => {
      getCamps.mockResolvedValue(nsRecord([CAMP]));
      getSeasons.mockResolvedValue(nsRecord([SEASON]));
      getSeasonSetup.mockResolvedValue(nsRecord(setupWith()));
      const element = await render();
      const menu = q(element, "c-menu");
      const entry = (key) =>
        menu.sections.flatMap((s) => s.items).find((i) => i.key === key);
      expect(entry("manualBuild").mark).toBeNull();
      q(element, '[data-setup-state="manualBuild"]').dispatchEvent(
        new CustomEvent("setupstate", {
          detail: { changed: true, busy: false }
        })
      );
      await flush();
      expect(entry("manualBuild").mark).toEqual({
        kind: "changed",
        symbol: "",
        label: "Changed since: setup"
      });
      expect(entry("generatedSchedule").mark).toBeNull();
      const dot = menu.shadowRoot.querySelector(
        'a[data-screen="manualBuild"] [data-mark="changed"]'
      );
      expect(dot).toBeNull();
      expect(
        menu.shadowRoot.querySelector('a[data-screen="manualBuild"]')
          .textContent
      ).toContain("Changed since: setup");
      q(element, '[data-setup-state="manualBuild"]').dispatchEvent(
        new CustomEvent("setupstate", {
          detail: { changed: false, busy: false }
        })
      );
      await flush();
      expect(entry("manualBuild").mark).toBeNull();
    });

    it("the menu's foot drops the old season's setup changed when another season is picked", async () => {
      getCamps.mockResolvedValue(nsRecord([CAMP]));
      getSeasons.mockResolvedValue(nsRecord([SEASON]));
      getSeasonSetup.mockResolvedValue(nsRecord(setupWith()));
      const element = await render();
      const menu = q(element, "c-menu");
      await openScreen(element, "manualBuild");
      q(element, '[data-setup-state="manualBuild"]').dispatchEvent(
        new CustomEvent("setupstate", {
          detail: { changed: true, busy: false }
        })
      );
      await flush();
      expect(menu.setupChanged).toBe(true);
      // The other season's read fails: the old season's notice must not stay up.
      getSeasonSetup.mockRejectedValue({ body: { message: "No luck." } });
      // The schedule screen's menu is folded: the season picker is in the full menu.
      menu.dispatchEvent(
        new CustomEvent("fold", { detail: { folded: false } })
      );
      await flush();
      q(element, '[data-id="season-picker"]').dispatchEvent(
        new CustomEvent("change", { detail: { value: "s2" } })
      );
      await flush();
      expect(menu.setupChanged).toBe(false);
    });
  });

  it("creates a season for the camp", async () => {
    getCamps.mockResolvedValue(nsRecord([CAMP]));
    getSeasons
      .mockResolvedValueOnce(nsRecord([]))
      .mockResolvedValue(nsRecord([SEASON]));
    saveRecords.mockResolvedValue(nsRecord(["s1"]));
    getSeasonSetup.mockResolvedValue(nsRecord(setupWith({ weeks: [] })));
    const element = await render();

    const fields = element.shadowRoot.querySelectorAll(
      'lightning-input[data-form="new-season"]'
    );
    fields[0].dispatchEvent(
      new CustomEvent("change", { detail: { value: "Summer 2026" } })
    );
    fields[1].dispatchEvent(
      new CustomEvent("change", { detail: { value: "2026-06-29" } })
    );
    fields[2].dispatchEvent(
      new CustomEvent("change", { detail: { value: "2026-08-07" } })
    );
    await flush();
    // The form shows what was typed.
    expect(
      [
        ...element.shadowRoot.querySelectorAll(
          'lightning-input[data-form="new-season"]'
        )
      ].map((f) => f.value)
    ).toEqual(["Summer 2026", "2026-06-29", "2026-08-07"]);
    validAll(element);
    button(element, "Create Season").click();
    await flush();
    await flush();

    expect(sentTo(saveRecords)).toContainEqual({
      records: [
        {
          sobjectType: "Season__c",
          Camp__c: "c1",
          Status__c: "Planning",
          Name: "Summer 2026",
          StartDate__c: "2026-06-29",
          EndDate__c: "2026-08-07"
        }
      ]
    });
    expect(getSeasonSetup).toHaveBeenCalledWith({
      campId: "c1",
      seasonId: "s1"
    });
    expect(q(element, '[data-id="fill-weeks"]')).not.toBeNull();
  });

  it("shows the season in the camp words, with its problems on the screen that fixes them", async () => {
    getCamps.mockResolvedValue(nsRecord([CAMP]));
    getSeasons.mockResolvedValue(nsRecord([SEASON]));
    getSeasonSetup.mockResolvedValue(nsRecord(setupWith()));
    const element = await render();

    // The camp's name and season sit at the top of the menu (ADR 0015).
    const menu = q(element, "c-menu");
    expect(menu.campName).toBe("Camp Willow");
    expect(menu.seasonName).toBe("Summer 2026");
    expect(q(element, "c-program").terms.p("Group")).toBe("Bunks");
    // Roots lists everything; each screen shows only its own.
    const roots = q(element, "c-roots");
    expect(roots.problems.map((p) => [p.screen, p.name])).toContainEqual([
      "groups",
      "Juniors"
    ]);
    expect(q(element, '[data-id="problems"]')).toBeNull();
    // "No Bunks yet" is said by the Bunks screen's own empty list, not again above it (word
    // walk W3).
    await openScreen(element, "groups");
    expect(q(element, '[data-id="problems"]')).toBeNull();
    await openScreen(element, "weeks");
    expect(q(element, '[data-id="problems"]')).toBeNull();
    const weeks = q(element, 'c-editable-table[data-id="weeks"]');
    expect(weeks.addLabel).toBe("Add Week");
    expect(bareRecord(weeks.newRowDefaults)).toEqual({ Season__c: "s1" });
    // Overlapping weeks get a heads-up, in the camp's word.
    expect(weeks.overlapLabel).toBe("Overlaps another week");
    expect(q(element, '[data-id="copy-season"]').textContent.trim()).toBe(
      "Copy This Season"
    );
  });

  // CORE-6.12: a screen's problems are headed Needs a look, quiet rows with the bronze dot, never a banner.
  it("a screen's Needs a look and the Bunks screen are accessible", async () => {
    getCamps.mockResolvedValue(nsRecord([CAMP]));
    getSeasons.mockResolvedValue(nsRecord([SEASON]));
    getSeasonSetup.mockResolvedValue(
      nsRecord(
        setupWith({
          programs: [
            {
              program: { Id: "p1", Name: "Main", Monday__c: true },
              timeBlocks: [{ Id: "t1", Name: "Period 1" }],
              divisions: [
                {
                  division: { Id: "d1", Name: "Juniors" },
                  groups: [{ Id: "g1", Name: "Bunk 1", Division__c: "d1" }]
                }
              ]
            }
          ],
          activities: [{ Id: "a1", Name: "Swim", Outdoor__c: true }]
        })
      )
    );
    const element = await render();
    await openScreen(element, "activities");
    const problems = q(element, '[data-id="problems"]');
    expect(problems.querySelector("h3").textContent).toBe("Needs a Look");
    expect(problems.className).not.toContain("slds-theme_warning");
    expect(problems.querySelector(".scheduler-look-mark")).not.toBeNull();
    // Only these two parts: axe over the whole setup screen takes about 5 s on its own.
    await expect(problems).toBeAccessible();
    await openScreen(element, "groups");
    // The Bunks screen itself: the other screens are on the page too, hidden.
    await expect(q(element, '[data-screen="groups"]')).toBeAccessible();
  }, 60000); // axe over a whole setup screen: 3 s on a quiet Mac, past 20 s on a busy one

  // WEEK-2.2
  it("fills in weeks from the season dates", async () => {
    getCamps.mockResolvedValue(nsRecord([CAMP]));
    getSeasons.mockResolvedValue(nsRecord([SEASON]));
    getSeasonSetup.mockResolvedValue(nsRecord(setupWith({ weeks: [] })));
    addWeeksFromSeasonDates.mockResolvedValue();
    const element = await render();
    q(element, '[data-id="fill-weeks"]').click();
    await flush();
    expect(addWeeksFromSeasonDates).toHaveBeenCalledWith({ seasonId: "s1" });
    expect(getSeasonSetup).toHaveBeenCalledTimes(2);
  });

  it("saves what a table sends and shows a server refusal", async () => {
    getCamps.mockResolvedValue(nsRecord([CAMP]));
    getSeasons.mockResolvedValue(nsRecord([SEASON]));
    getSeasonSetup.mockResolvedValue(nsRecord(setupWith()));
    saveRow.mockRejectedValueOnce({
      body: { message: '"Week 1" already starts on 6/29/2026.' }
    });
    const element = await render();
    const weeks = q(element, 'c-editable-table[data-id="weeks"]');
    const { detail, calls } = rowSave({
      record: { sobjectType: "Week__c", Name: "Extra" }
    });
    weeks.dispatchEvent(new CustomEvent("save", { detail: nsRecord(detail) }));
    await flush();
    expect(bareRecord(saveRow.mock.calls[0][0].record)).toEqual({
      sobjectType: "Week__c",
      Name: "Extra"
    });
    expect(q(element, '[data-id="error"]').textContent).toContain(
      "already starts on"
    );
    expect(calls).toEqual(["failure", "done"]);
    saveRow.mockReset();
  });

  describe("Programs on the shared setup table (wiki decision 56)", () => {
    const entry = (id, name, blocks, divisions) => ({
      program: {
        Id: id,
        Name: name,
        Monday__c: true,
        Tuesday__c: true,
        Wednesday__c: true,
        Thursday__c: true,
        Friday__c: false
      },
      timeBlocks: blocks,
      divisions
    });
    const twoPrograms = () =>
      setupWith({
        programs: [
          entry(
            "p1",
            "Main",
            [{ Id: "t1", Name: "Period 1" }],
            [
              {
                division: { Id: "d1", Name: "Juniors" },
                groups: [
                  { Id: "g1", Name: "Cedar" },
                  { Id: "g2", Name: "Birch" }
                ]
              },
              { division: { Id: "d2", Name: "Seniors" }, groups: [] }
            ]
          ),
          entry("p2", "Teen Travel", [], [])
        ]
      });
    const table = (element) =>
      q(element, 'c-editable-table[data-id="programs"]');

    beforeEach(() => {
      getCamps.mockResolvedValue(nsRecord([CAMP]));
      getSeasons.mockResolvedValue(nsRecord([SEASON]));
    });

    it("Import a list on the Programs rail is the rail, then the table while a file is reviewed", async () => {
      getSeasonSetup.mockResolvedValue(nsRecord(twoPrograms()));
      const element = await render();
      await openScreen(element, "programs");
      const screen = q(element, '[data-screen="programs"]');
      const list = screen.querySelector(
        '.setup-rail c-list-import[data-id="programs-list-import"]'
      );
      expect(list.variant).toBe("rail");
      const tell = async (detail) => {
        list.dispatchEvent(new CustomEvent("listopen", { detail }));
        await flush();
      };
      await tell({ open: true, review: false });
      expect(screen.className).toContain("screen_importing");
      expect(screen.className).not.toContain("screen_import-review");
      await tell({ open: true, review: true });
      expect(screen.className).toContain("screen_import-review");
      expect(q(element, '[data-screen="groups"]').className).not.toContain(
        "screen_importing"
      );
      await tell({ open: false, review: false });
      expect(screen.className).not.toContain("screen_importing");
    });

    it("lists each program with the days it runs as a strip, then its counts", async () => {
      getSeasonSetup.mockResolvedValue(nsRecord(twoPrograms()));
      const element = await render();
      await openScreen(element, "programs");
      const programs = table(element);
      expect(bareName(programs.objectApiName)).toBe("Program__c");
      expect(programs.addLabel).toBe("Add Program");
      expect(programs.showColumns).toBe(true);
      expect(bareRecord(programs.rows).map((r) => r.Name)).toEqual([
        "Main",
        "Teen Travel"
      ]);
      const [name, days, divisions, groups, blocks] = programs.columns;
      expect(name.fieldName).toBe("Name");
      expect(days).toMatchObject({
        type: "days",
        strip: true,
        label: "Runs on"
      });
      expect(days.days.map((d) => [bareName(d.fieldName), d.label])).toEqual([
        ["Monday__c", "Monday"],
        ["Tuesday__c", "Tuesday"],
        ["Wednesday__c", "Wednesday"],
        ["Thursday__c", "Thursday"],
        ["Friday__c", "Friday"],
        ["Saturday__c", "Saturday"],
        ["Sunday__c", "Sunday"]
      ]);
      expect([divisions.label, groups.label, blocks.label]).toEqual([
        "Divisions",
        "Bunks",
        "Time Blocks"
      ]);
      const [main, teens] = programs.rows;
      const counts = (row) =>
        [divisions, groups, blocks].map((col) => col.textFor(row));
      expect(counts(main)).toEqual(["2", "2", "1"]);
      expect(counts(teens)).toEqual(["0", "0", "0"]);
      // No time blocks: the zero is a value and the cell carries the needs-a-look corner.
      expect(blocks.exceptionFor(teens)).toBe(true);
      expect(blocks.problemFor(teens)).toBe("No time blocks yet");
      expect(blocks.exceptionFor(main)).toBe(false);
      expect(blocks.problemFor(main)).toBeNull();
      // The rail counts them, as every setup screen does.
      expect(
        q(element, '[data-screen="programs"] [data-id="count"]').textContent
      ).toBe("2 programs");
      // Nothing is saved but through the table: no card, no Add program button.
      expect(q(element, '[data-screen="programs"] c-program')).toBeNull();
      // No button of the screen's own adds one: adding is the table's blank row.
      expect(
        [
          ...q(element, '[data-screen="programs"]').querySelectorAll(
            "button, lightning-button, lightning-button-icon"
          )
        ]
          .map((b) => b.label || b.textContent.trim())
          .filter((label) => /\badd\b/i.test(label))
      ).toEqual([]);
    });

    // PROG-1.3
    it("adds a program from the blank row, in this season, last, on the days the others run", async () => {
      getSeasonSetup.mockResolvedValue(nsRecord(twoPrograms()));
      const element = await render();
      await openScreen(element, "programs");
      // The two programs run Monday to Thursday between them.
      expect(bareRecord(table(element).newRowDefaults)).toEqual({
        Season__c: "s1",
        SortOrder__c: 3,
        Monday__c: true,
        Tuesday__c: true,
        Wednesday__c: true,
        Thursday__c: true,
        Friday__c: false,
        Saturday__c: false,
        Sunday__c: false
      });
      saveRow.mockResolvedValue(nsRecord({ id: "p3", changed: [] }));
      const { detail, calls } = rowSave({
        record: {
          sobjectType: "Program__c",
          Season__c: "s1",
          Name: "Sports",
          Monday__c: true
        }
      });
      table(element).dispatchEvent(
        new CustomEvent("save", { detail: nsRecord(detail) })
      );
      await flush();
      expect(bareRecord(saveRow.mock.calls[0][0].record)).toMatchObject({
        sobjectType: "Program__c",
        Name: "Sports"
      });
      expect(calls).toEqual(["saved", "done"]);
      saveRow.mockReset();
    });

    it("a program's delete asks first, then tells the table", async () => {
      getSeasonSetup.mockResolvedValue(nsRecord(twoPrograms()));
      const element = await render();
      await openScreen(element, "programs");
      deletePreview.mockResolvedValueOnce({
        label: "Delete Teen Travel?",
        confirmLabel: "Delete Teen Travel",
        message: "Delete Teen Travel? Anything inside it is deleted too.",
        lines: ["Anything inside it is deleted too."]
      });
      deleteRecord.mockResolvedValueOnce();
      const onDeleted = jest.fn();
      table(element).dispatchEvent(
        new CustomEvent("delete", {
          detail: { recordId: "p2", name: "Teen Travel", onDeleted }
        })
      );
      await flush();
      // Word walk W4: the button names the action, in the one red; never "OK".
      expect(await answerAsk(element, true)).toEqual({
        heading: "Delete Teen Travel?",
        lines: ["Anything inside it is deleted too."],
        confirmLabel: "Delete Teen Travel",
        tone: "danger"
      });
      await flush();
      expect(deleteRecord).toHaveBeenCalledWith({ recordId: "p2" });
      expect(onDeleted).toHaveBeenCalled();
    });

    // PROG-6.2
    it("stays in the menu with one program (decision 56)", async () => {
      getSeasonSetup.mockResolvedValue(nsRecord(setupWith()));
      const element = await render();
      const menu = q(element, "c-menu");
      const camp = menu.sections.find((section) => section.key === "camp");
      expect(camp.items.map((item) => item.key)).toEqual([
        "weeks",
        "programs",
        "divisions",
        "groups",
        "timeBlocks",
        "locations",
        "staff",
        "campWords"
      ]);
      expect(camp.items[1].disabled).toBe(false);
    });
  });

  it("deletes only after the director confirms", async () => {
    getCamps.mockResolvedValue(nsRecord([CAMP]));
    getSeasons.mockResolvedValue(nsRecord([SEASON]));
    getSeasonSetup.mockResolvedValue(nsRecord(setupWith()));
    deleteRecord.mockResolvedValue();
    const element = await render();
    const weeks = q(element, 'c-editable-table[data-id="weeks"]');

    weeks.dispatchEvent(
      new CustomEvent("delete", { detail: { recordId: "w1", name: "Week 1" } })
    );
    await flush();
    await answerAsk(element, false);
    await flush();
    expect(deleteRecord).not.toHaveBeenCalled();

    weeks.dispatchEvent(
      new CustomEvent("delete", { detail: { recordId: "w1", name: "Week 1" } })
    );
    await flush();
    await answerAsk(element, true);
    await flush();
    expect(deleteRecord).toHaveBeenCalledWith({ recordId: "w1" });
  });

  it("tells the table once a row is deleted and the season read again, and only then", async () => {
    getCamps.mockResolvedValue(nsRecord([CAMP]));
    getSeasons.mockResolvedValue(nsRecord([SEASON]));
    getSeasonSetup.mockResolvedValue(nsRecord(setupWith()));
    const element = await render();
    const weeks = q(element, 'c-editable-table[data-id="weeks"]');
    const ask = (onDeleted) =>
      weeks.dispatchEvent(
        new CustomEvent("delete", {
          detail: { recordId: "w1", name: "Week 1", onDeleted }
        })
      );

    // Cancelled: nothing to say.
    const cancelled = jest.fn();
    ask(cancelled);
    await flush();
    await answerAsk(element, false);
    await flush();
    expect(cancelled).not.toHaveBeenCalled();

    // Refused: nothing was deleted.
    const refused = jest.fn();
    deleteRecord.mockRejectedValueOnce({ body: { message: "Locked." } });
    ask(refused);
    await flush();
    await answerAsk(element, true);
    await flush();
    expect(refused).not.toHaveBeenCalled();

    // Deleted: after the season is read again, so the row is already gone.
    const reads = getSeasonSetup.mock.calls.length;
    const deleted = jest.fn(() =>
      expect(getSeasonSetup.mock.calls.length).toBe(reads + 1)
    );
    deleteRecord.mockResolvedValueOnce();
    ask(deleted);
    await flush();
    await answerAsk(element, true);
    await flush();
    expect(deleted).toHaveBeenCalledTimes(1);
  });

  it("every setup table's delete goes the same way", async () => {
    getCamps.mockResolvedValue(nsRecord([CAMP]));
    getSeasons.mockResolvedValue(nsRecord([SEASON]));
    getSeasonSetup.mockResolvedValue(nsRecord(setupWith()));
    deleteRecord.mockResolvedValue();
    const element = await render();
    const sources = [
      ...element.shadowRoot.querySelectorAll("c-editable-table, c-program")
    ];
    expect(sources.length).toBeGreaterThan(0);
    // One after another: a second delete while one is under way is ignored.
    await sources.reduce(async (before, source) => {
      await before;
      const onDeleted = jest.fn();
      source.dispatchEvent(
        new CustomEvent("delete", {
          detail: { recordId: "x1", name: "Something", onDeleted }
        })
      );
      await flush();
      await answerAsk(element, true);
      await flush();
      expect(onDeleted).toHaveBeenCalledTimes(1);
    }, Promise.resolve());
  });

  // API-1.102, ADR 0012; the words themselves are SetupDelete's (SetupDeleteTest)
  it("a delete asks the server's question word for word, without making the page busy", async () => {
    getCamps.mockResolvedValue(nsRecord([CAMP]));
    getSeasons.mockResolvedValue(nsRecord([SEASON]));
    getSeasonSetup.mockResolvedValue(nsRecord(setupWith()));
    deleteRecord.mockResolvedValue();
    const element = await render();
    const activities = q(element, 'c-editable-table[data-id="activities"]');
    deletePreview.mockResolvedValueOnce({
      label: "Delete Bunk 3 (Juniors)?",
      confirmLabel: "Delete Bunk 3 (Juniors)",
      message: "Bunk 3 is in 2 schedules. Delete anyway?",
      lines: ["Bunk 3 is in 2 schedules. Delete anyway?"]
    });
    activities.dispatchEvent(
      new CustomEvent("delete", { detail: { recordId: "g3", name: "Bunk 3" } })
    );
    await flush();
    await flush();
    expect(deletePreview).toHaveBeenCalledWith({ recordId: "g3" });
    const busyWhenAsked = activities.busy;
    // Word walk W4: the button names the action and the bunk's division, never "OK".
    expect(await answerAsk(element, true)).toEqual({
      heading: "Delete Bunk 3 (Juniors)?",
      lines: ["Bunk 3 is in 2 schedules. Delete anyway?"],
      confirmLabel: "Delete Bunk 3 (Juniors)",
      tone: "danger"
    });
    await flush();
    expect(deleteRecord).toHaveBeenCalledWith({ recordId: "g3" });
    // The question opens without making the page busy: Cancel gives focus back to the row.
    expect(busyWhenAsked).toBe(false);
  });

  it("what can't be deleted yet is said in the server's words, with nothing asked or deleted", async () => {
    getCamps.mockResolvedValue(nsRecord([CAMP]));
    getSeasons.mockResolvedValue(nsRecord([SEASON]));
    getSeasonSetup.mockResolvedValue(nsRecord(setupWith()));
    const element = await render();
    const weeks = q(element, 'c-editable-table[data-id="weeks"]');
    deletePreview.mockResolvedValueOnce({
      refusal: 'This can\'t be deleted yet: "Gym games" happens here.'
    });
    weeks.dispatchEvent(
      new CustomEvent("delete", { detail: { recordId: "l3", name: "Gym" } })
    );
    await flush();
    await flush();
    expect(openQuestion(element)).toBeNull();
    expect(deleteRecord).not.toHaveBeenCalled();
    // Floating at the window's foot, so it names what wasn't deleted, then why.
    expect(q(element, '[data-id="error"]').textContent.trim()).toBe(
      '"Gym" not deleted. This can\'t be deleted yet: "Gym games" happens here.'
    );
    // A question that can't be read is never skipped: nothing is deleted.
    deletePreview.mockRejectedValueOnce({ body: { message: "Locked." } });
    weeks.dispatchEvent(
      new CustomEvent("delete", { detail: { recordId: "w1", name: "Week 1" } })
    );
    await flush();
    await flush();
    expect(openQuestion(element)).toBeNull();
    expect(deleteRecord).not.toHaveBeenCalled();
    // Both of the person's own changes that weren't made, until they close them (CORE-6.39).
    const lines = [
      ...element.shadowRoot.querySelectorAll('[data-id="error"] p')
    ];
    expect(lines.map((line) => line.textContent)).toEqual([
      expect.stringMatching(/^"Gym" not deleted\./),
      '"Week 1" not deleted. Locked.'
    ]);
  });

  describe("the season, beside its picker", () => {
    async function renderSeason(setup = setupWith()) {
      getCamps.mockResolvedValue(nsRecord([CAMP]));
      getSeasons.mockResolvedValue(nsRecord([SEASON]));
      getSeasonSetup.mockResolvedValue(nsRecord(setup));
      saveRow.mockResolvedValue({ id: "s1", changed: [] });
      const element = await render();
      q(element, '[data-id="edit-season"]').click();
      await flush();
      element.shadowRoot
        .querySelectorAll('lightning-input[data-form="season"]')
        .forEach((input) => {
          input.reportValidity = () => true;
        });
      return element;
    }
    const seasonInput = (element, field) =>
      q(element, `lightning-input[data-form="season"][data-field="${field}"]`);
    function typeSeason(element, field, value) {
      const input = seasonInput(element, field);
      input.reportValidity = () => true;
      input.value = value;
      input.dispatchEvent(new CustomEvent("change", { detail: { value } }));
    }
    const leaveSeason = (element, field) =>
      seasonInput(element, field).dispatchEvent(new CustomEvent("focusout"));
    const seasonMark = (element) =>
      q(
        element,
        'c-saved-mark[data-id="season-saved"]'
      ).shadowRoot.querySelector('[data-id="saved"]');

    // WEEK-1.5
    it("the days choice shows its values and saves as soon as it is picked", async () => {
      getCamps.mockResolvedValue(nsRecord([CAMP]));
      getSeasons.mockResolvedValue(nsRecord([SEASON]));
      getSeasonSetup.mockResolvedValue(nsRecord(setupWith()));
      saveRow.mockResolvedValue({ id: "s1", changed: [] });
      const element = await render();
      q(element, '[data-id="edit-season"]').click();
      await flush();
      const choice = q(element, '[data-id="day-naming"]');
      // One under the other, never buttons side by side: those were cut off in the narrow
      // column (UX pass 2026-11-10).
      expect(choice.type).not.toBe("button");
      expect(q(element, '[data-id="short-week"]').type).not.toBe("button");
      expect(choice.options.map((o) => o.label)).toEqual([
        "Mon Tue Wed",
        "Day 1 Day 2 Day 3"
      ]);
      expect(choice.value).toBe("named");
      const saved = nsRecord(setupWith());
      saved.season = {
        ...saved.season,
        [SCHEMA_FIELD.Season.NumberedDays]: true
      };
      getSeasonSetup.mockResolvedValue(saved);
      choice.dispatchEvent(
        new CustomEvent("change", { detail: { value: "numbered" } })
      );
      await flush();
      expect(saveRow.mock.calls.at(-1)[0].record).toMatchObject({
        Id: SEASON.Id,
        [SCHEMA_FIELD.Season.NumberedDays]: true
      });
      expect(q(element, '[data-id="day-naming"]').value).toBe("numbered");
      // The screens say this season's days from here on: Monday to Friday, by default.
      expect(numberedDay("2026-07-01")).toBe("Day 3");
      setDayNaming(null);
    });

    it("opens from the pencil beside the picker, not on the Weeks screen, and has no Status", async () => {
      getCamps.mockResolvedValue(nsRecord([CAMP]));
      getSeasons.mockResolvedValue(nsRecord([SEASON]));
      getSeasonSetup.mockResolvedValue(nsRecord(setupWith()));
      const element = await render();
      const pencil = q(element, '[data-id="edit-season"]');
      expect(pencil.getAttribute("aria-label")).toBe("Edit Summer 2026");
      // A bare tool of the design system, not Salesforce's blue icon button.
      expect(pencil.className).toContain("scheduler-item_tool");
      expect(pencil.getAttribute("aria-expanded")).toBe("false");
      expect(q(element, '[data-id="season-form"]')).toBeNull();
      await openScreen(element, "weeks");
      expect(
        q(element, '[data-screen="weeks"] [data-form="season"]')
      ).toBeNull();
      expect(button(element, "Delete Season")).toBeUndefined();

      pencil.click();
      await flush();
      expect(pencil.getAttribute("aria-expanded")).toBe("true");
      expect(
        [
          ...element.shadowRoot.querySelectorAll(
            '[data-id="season-form"] [data-field]'
          )
        ].map((input) => [input.dataset.field, input.value])
      ).toEqual([
        ["name", "Summer 2026"],
        ["start", "2026-06-29"],
        ["end", "2026-08-07"]
      ]);
      expect(element.shadowRoot.textContent).not.toContain("Status");
      expect(button(element, "Save season")).toBeUndefined();
      // The box alone: the whole page (every screen) is too slow to check here.
      await expect(q(element, '[data-id="season-form"]')).toBeAccessible();

      pencil.click();
      await flush();
      expect(q(element, '[data-id="season-form"]')).toBeNull();
    });

    it("deleting it asks first, showing what goes with it as counts", async () => {
      deleteRecord.mockResolvedValue();
      // The question and its counts are the server's (SetupDelete), as an AI hears them.
      deletePreview.mockResolvedValueOnce({
        label: "Delete Summer 2026?",
        lines: ["1 Week", "1 Program"]
      });
      const element = await renderSeason();
      button(element, "Delete Season").click();
      await flush();
      expect(deletePreview).toHaveBeenCalledWith({ recordId: "s1" });
      const ask = q(element, "c-ask");
      // Word walk W4: deleting is the one red.
      expect(ask.tone).toBe("danger");
      expect(ask.heading).toBe("Delete Summer 2026?");
      expect(ask.lines).toEqual(["1 Week", "1 Program"]);
      expect(ask.confirmLabel).toBe("Delete Season");
      expect(deleteRecord).not.toHaveBeenCalled();
      ask.dispatchEvent(new CustomEvent("answer", { detail: { yes: true } }));
      await flush();
      expect(deleteRecord).toHaveBeenCalledWith({ recordId: "s1" });
    });

    it("deletes the season it asked about: a second press and another pick change nothing", async () => {
      let answer;
      deletePreview.mockReturnValueOnce(
        new Promise((resolve) => {
          answer = resolve;
        })
      );
      deleteRecord.mockResolvedValue();
      const element = await renderSeason();
      button(element, "Delete Season").click();
      button(element, "Delete Season").click();
      await flush();
      expect(deletePreview).toHaveBeenCalledTimes(1);
      answer({ label: "Delete Summer 2026?", lines: ["1 Week"] });
      await flush();
      const ask = q(element, "c-ask");
      expect(ask.heading).toBe("Delete Summer 2026?");
      ask.dispatchEvent(new CustomEvent("answer", { detail: { yes: true } }));
      await flush();
      expect(deleteRecord).toHaveBeenCalledTimes(1);
      expect(deleteRecord).toHaveBeenCalledWith({ recordId: "s1" });
    });

    it("another season picked while the server answers: nothing is asked or deleted", async () => {
      let answer;
      deletePreview.mockReturnValueOnce(
        new Promise((resolve) => {
          answer = resolve;
        })
      );
      const element = await renderSeason();
      button(element, "Delete Season").click();
      await flush();
      const other = { ...SEASON, Id: "s2", Name: "Summer 2027" };
      getSeasons.mockResolvedValue(nsRecord([SEASON, other]));
      q(element, '[data-id="season-picker"]').dispatchEvent(
        new CustomEvent("change", { detail: { value: "s2" } })
      );
      await flush();
      answer({ label: "Delete Summer 2026?", lines: ["1 Week"] });
      await flush();
      expect(q(element, "c-ask")).toBeNull();
      expect(deleteRecord).not.toHaveBeenCalled();
    });

    it("a season the server won't let go says why, and asks nothing", async () => {
      deletePreview.mockResolvedValueOnce({
        refusal: "It has published schedules, kept as history."
      });
      const element = await renderSeason();
      button(element, "Delete Season").click();
      await flush();
      expect(q(element, "c-ask")).toBeNull();
      expect(deleteRecord).not.toHaveBeenCalled();
      expect(element.shadowRoot.textContent).toContain(
        "It has published schedules, kept as history."
      );
    });

    it("Cancel on delete season deletes nothing, and the cursor is back on the button", async () => {
      const element = await renderSeason();
      const del = button(element, "Delete Season");
      // The director's cursor is on Delete season when they press it (jsdom can't focus the stub).
      const active = jest
        .spyOn(document, "activeElement", "get")
        .mockReturnValue(del);
      const focused = [];
      const spy = jest
        .spyOn(HTMLElement.prototype, "focus")
        .mockImplementation(function record() {
          focused.push(this);
        });
      try {
        del.click();
        await flush();
        active.mockReturnValue(q(element, "c-ask"));
        q(element, "c-ask").dispatchEvent(
          new CustomEvent("answer", { detail: { yes: false } })
        );
        await flush();
        expect(q(element, "c-ask")).toBeNull();
        expect(deleteRecord).not.toHaveBeenCalled();
        expect(focused.pop()).toBe(del);
      } finally {
        spy.mockRestore();
        active.mockRestore();
      }
    });

    it("a date saves when the director leaves it, with the other date, and no toast", async () => {
      const element = await renderSeason();
      const toasts = [];
      element.addEventListener("lightning__showtoast", (e) => toasts.push(e));
      typeSeason(element, "end", "2026-08-14");
      await flush();
      expect(saveRow).not.toHaveBeenCalled();
      leaveSeason(element, "end");
      await flush();
      expect(bareRecord([saveRow.mock.calls[0][0].record])).toEqual([
        {
          sobjectType: "Season__c",
          Id: "s1",
          StartDate__c: "2026-06-29",
          EndDate__c: "2026-08-14"
        }
      ]);
      expect(toasts).toEqual([]);
      expect(seasonMark(element).textContent).toContain("Saved");
      expect(seasonMark(element).getAttribute("role")).toBe("status");
    });

    it("a new name saves on leaving (or Enter) and shows in the season picker", async () => {
      const element = await renderSeason();
      getSeasons.mockResolvedValue(
        nsRecord([{ ...SEASON, Name: "Summer 2026 (day camp)" }])
      );
      typeSeason(element, "name", "Summer 2026 (day camp)");
      seasonInput(element, "name").dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter" })
      );
      await flush();
      expect(bareRecord([saveRow.mock.calls[0][0].record])).toEqual([
        { sobjectType: "Season__c", Id: "s1", Name: "Summer 2026 (day camp)" }
      ]);
      expect(
        q(element, '[data-id="season-picker"]').options.map((o) => o.label)
      ).toEqual(["Summer 2026 (day camp)"]);
      // Leaving it afterwards, unchanged, sends nothing more.
      leaveSeason(element, "name");
      await flush();
      expect(saveRow).toHaveBeenCalledTimes(1);
    });

    it("a blank or impossible value is not sent", async () => {
      const element = await renderSeason();
      typeSeason(element, "name", "");
      seasonInput(element, "name").reportValidity = () => false;
      leaveSeason(element, "name");
      await flush();
      expect(saveRow).not.toHaveBeenCalled();
    });

    it("a refusal shows under the field in camp words, keeps the typing, and leaving again retries", async () => {
      const element = await renderSeason();
      saveRow.mockRejectedValueOnce({
        body: { message: "The last day can't be before the first day." }
      });
      typeSeason(element, "end", "2026-06-01");
      leaveSeason(element, "end");
      await flush();
      const why = q(element, '[data-error="season-end"]');
      // W4: one clause naming what failed.
      expect(why.textContent.trim()).toBe(
        "The last day can't be before the first day."
      );
      // A field Salesforce refuses names itself: "First day: needed.", never "Complete this field."
      const start = q(element, '[data-form="season"][data-field="start"]');
      expect(start.messageWhenValueMissing).toBe("First day: needed.");
      expect(start.messageWhenBadInput).toBe("First day: not a date.");
      expect(why.getAttribute("role")).toBe("alert");
      // Not at the top of the page: it is next to the field it is about.
      expect(q(element, '[data-id="error"]')).toBeNull();
      expect(seasonInput(element, "end").value).toBe("2026-06-01");
      expect(seasonMark(element).textContent).toBe("");
      leaveSeason(element, "end");
      await flush();
      expect(saveRow).toHaveBeenCalledTimes(2);
    });

    // Review of #641: the thing is said as the camp says it mid-sentence, never "Season" or
    // "Your changes".
    it("CORE-6.25: a season field sent with no answer says Shoresh can't tell whether your change to the season was saved", async () => {
      jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        const element = await renderSeason();
        saveRow.mockRejectedValueOnce({
          body: { message: "Disconnected or Canceled" }
        });
        typeSeason(element, "end", "2026-06-01");
        leaveSeason(element, "end");
        await flush();
        expect(
          q(element, '[data-error="season-end"]').textContent.trim()
        ).toMatch(
          /^Shoresh can't tell whether your change to the season was saved\. Reload the page/
        );
      } finally {
        console.error.mockRestore();
      }
    });

    it("a refusal that comes after the box was closed with its pencil is said at the top", async () => {
      const element = await renderSeason();
      let refuse;
      saveRow.mockImplementationOnce(
        () =>
          new Promise((resolve, reject) => {
            refuse = reject;
          })
      );
      typeSeason(element, "end", "2026-06-01");
      leaveSeason(element, "end");
      q(element, '[data-id="edit-season"]').click();
      await flush();
      refuse({
        body: { message: "The last day can't be before the first day." }
      });
      await flush();
      expect(q(element, '[data-error="season-end"]')).toBeNull();
      expect(q(element, '[data-id="error"]').textContent).toContain(
        "can't be before the first day"
      );
      // Opened again, the box still shows why, next to the field, with the typing kept.
      q(element, '[data-id="edit-season"]').click();
      await flush();
      expect(q(element, '[data-error="season-end"]').textContent).toContain(
        "can't be before the first day"
      );
      expect(seasonInput(element, "end").value).toBe("2026-06-01");
    });

    it("a refusal that comes after the director picked another season is said at the top", async () => {
      const element = await renderSeason();
      let refuse;
      saveRow.mockImplementationOnce(
        () =>
          new Promise((resolve, reject) => {
            refuse = reject;
          })
      );
      typeSeason(element, "end", "2026-06-01");
      leaveSeason(element, "end");
      await flush();
      getSeasonSetup.mockResolvedValue(
        nsRecord(
          setupWith({ season: { ...SEASON, Id: "s2", Name: "Summer 2027" } })
        )
      );
      q(element, '[data-id="season-picker"]').dispatchEvent(
        new CustomEvent("change", { detail: { value: "s2" } })
      );
      await flush();
      refuse({
        body: { message: "The last day can't be before the first day." }
      });
      await flush();
      // The box shows the other season now: nothing from the first one under its fields.
      expect(q(element, '[data-error="season-end"]')).toBeNull();
      expect(q(element, '[data-id="error"]').textContent).toContain(
        "can't be before the first day"
      );
    });

    it("moving the season later works whichever date is changed first", async () => {
      const element = await renderSeason();
      saveRow.mockRejectedValueOnce({
        body: { message: "Last day is before First day." }
      });
      typeSeason(element, "start", "2026-08-17");
      leaveSeason(element, "start");
      await flush();
      expect(q(element, '[data-error="season-start"]').textContent).toContain(
        "Last day is before First day."
      );

      typeSeason(element, "end", "2026-09-04");
      leaveSeason(element, "end");
      await flush();
      expect(bareRecord([saveRow.mock.calls[1][0].record])).toEqual([
        {
          sobjectType: "Season__c",
          Id: "s1",
          StartDate__c: "2026-08-17",
          EndDate__c: "2026-09-04"
        }
      ]);
      // Both dates saved: the first day's old refusal is gone, and nothing is left to send.
      expect(q(element, '[data-error="season-start"]')).toBeNull();
      expect(q(element, '[data-error="season-end"]')).toBeNull();
      expect(seasonMark(element).textContent).toContain("Saved");
      leaveSeason(element, "start");
      await flush();
      expect(saveRow).toHaveBeenCalledTimes(2);
    });

    // CORE-6.30 (architecture review 2026-11-30 #4): the season box saved last write wins.
    it("CORE-6.30: a field changed by someone else since is refused saying what it holds, then saved over what was said", async () => {
      const element = await renderSeason();
      saveRow.mockResolvedValueOnce(
        nsRecord({
          id: null,
          changed: ["Name"],
          theirs: { Name: "Summer 2027" }
        })
      );
      typeSeason(element, "name", "Day camp 2026");
      leaveSeason(element, "name");
      await flush();
      expect(bareRecord(saveRow.mock.calls[0][0])).toEqual({
        record: { sobjectType: "Season__c", Id: "s1", Name: "Day camp 2026" },
        seen: { sobjectType: "Season__c", Id: "s1", Name: "Summer 2026" },
        extras: null
      });
      expect(q(element, '[data-error="season-name"]').textContent.trim()).toBe(
        'Changed by someone else since you opened it: the name is now "Summer 2027".'
      );
      expect(seasonInput(element, "name").value).toBe("Day camp 2026");
      leaveSeason(element, "name");
      await flush();
      expect(bareRecord(saveRow.mock.calls[1][0]).seen).toEqual({
        sobjectType: "Season__c",
        Id: "s1",
        Name: "Summer 2027"
      });
      expect(q(element, '[data-error="season-name"]')).toBeNull();
    });

    it("CORE-6.44: a season field done but not shown is not left to send again, and no Done line sits under it", async () => {
      const element = await renderSeason();
      saveRow.mockRejectedValueOnce({
        body: {
          message:
            "Done, but the screen couldn't show it yet. Reload the page.",
          exceptionType: "System.AuraHandledException"
        }
      });
      typeSeason(element, "name", "Day camp 2026");
      leaveSeason(element, "name");
      await flush();
      await flush();
      expect(q(element, '[data-error="season-name"]')).toBeNull();
      leaveSeason(element, "name");
      await flush();
      expect(saveRow).toHaveBeenCalledTimes(1);
    });

    it("CORE-6.44: a season field done but not shown, read again, is a saved one: Saved shown once", async () => {
      const element = await renderSeason();
      saveRow.mockRejectedValueOnce({
        body: {
          message:
            "Done, but the screen couldn't show it yet. Reload the page.",
          exceptionType: "System.AuraHandledException"
        }
      });
      typeSeason(element, "name", "Day camp 2026");
      leaveSeason(element, "name");
      await flush();
      await flush();
      // One saved() shows "Saved"; a second in a row shows it with a trailing space.
      expect(seasonMark(element).textContent).toBe("✓ Saved");
    });

    it("CORE-6.44: a season field done but not shown never marks the season picked since as saved", async () => {
      const element = await renderSeason();
      let answer;
      saveRow.mockImplementationOnce(
        () =>
          new Promise((resolve, reject) => {
            answer = reject;
          })
      );
      typeSeason(element, "name", "Day camp 2026");
      leaveSeason(element, "name");
      await flush();
      getSeasonSetup.mockResolvedValue(
        nsRecord(
          setupWith({ season: { ...SEASON, Id: "s2", Name: "Winter 2027" } })
        )
      );
      q(element, '[data-id="season-picker"]').dispatchEvent(
        new CustomEvent("change", { detail: { value: "s2" } })
      );
      await flush();
      answer({
        body: {
          message:
            "Done, but the screen couldn't show it yet. Reload the page.",
          exceptionType: "System.AuraHandledException"
        }
      });
      await flush();
      await flush();
      const mark = q(element, 'c-saved-mark[data-id="season-saved"]');
      const shown = mark && mark.shadowRoot.querySelector('[data-id="saved"]');
      expect(shown ? shown.textContent : "").not.toMatch(/Saved/);
    });

    // CORE-6.30 (review of #648): a refusal that answers after another season is shown never
    // changes what that season's box compares with.
    it("CORE-6.30: a late refusal for one season doesn't change what the next season's box saw", async () => {
      const element = await renderSeason();
      let answer;
      saveRow.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            answer = resolve;
          })
      );
      typeSeason(element, "name", "Day camp 2026");
      leaveSeason(element, "name");
      await flush();
      getSeasonSetup.mockResolvedValue(
        nsRecord(
          setupWith({ season: { ...SEASON, Id: "s2", Name: "Winter 2027" } })
        )
      );
      q(element, '[data-id="season-picker"]').dispatchEvent(
        new CustomEvent("change", { detail: { value: "s2" } })
      );
      await flush();
      answer(
        nsRecord({
          id: null,
          changed: ["Name"],
          theirs: { Name: "Summer 2027" }
        })
      );
      await flush();
      element.shadowRoot
        .querySelectorAll('lightning-input[data-form="season"]')
        .forEach((input) => {
          input.reportValidity = () => true;
        });
      typeSeason(element, "name", "Winter camp");
      leaveSeason(element, "name");
      await flush();
      expect(bareRecord(saveRow.mock.calls.at(-1)[0]).seen).toEqual({
        sobjectType: "Season__c",
        Id: "s2",
        Name: "Winter 2027"
      });
    });

    it("typing in one field survives the reload after another field's save", async () => {
      const element = await renderSeason();
      getSeasonSetup.mockResolvedValue(
        nsRecord(
          setupWith({ season: { ...SEASON, StartDate__c: "2026-06-22" } })
        )
      );
      typeSeason(element, "start", "2026-06-22");
      leaveSeason(element, "start");
      typeSeason(element, "name", "Half typed");
      await flush();
      expect(getSeasonSetup).toHaveBeenCalledTimes(2);
      expect(seasonInput(element, "name").value).toBe("Half typed");
      expect(seasonInput(element, "start").value).toBe("2026-06-22");
    });

    it("says which season a copy came from", async () => {
      const element = await renderSeason(
        setupWith({
          season: { ...SEASON, CopiedFrom__r: { Name: "Summer 2025" } }
        })
      );
      expect(q(element, '[data-id="copied-from"]').textContent).toContain(
        "Summer 2025"
      );
    });
  });

  it("gives each table its own object, columns, and new-row values", async () => {
    getCamps.mockResolvedValue(nsRecord([CAMP]));
    getSeasons.mockResolvedValue(nsRecord([SEASON]));
    getSeasonSetup.mockResolvedValue(
      nsRecord(setupWith({ locationTypes: [], locations: [], activities: [] }))
    );
    const element = await render();
    const table = (id) => q(element, `c-editable-table[data-id="${id}"]`);
    const shape = (t) => ({
      object: bareName(t.objectApiName),
      columns: t.columns.map((c) => bareName(c.fieldName)),
      defaults: bareRecord(t.newRowDefaults)
    });
    expect(shape(table("weeks"))).toEqual({
      object: "Week__c",
      columns: ["Name", "StartDate__c", "EndDate__c"],
      defaults: { Season__c: "s1" }
    });
    await openScreen(element, "locations");
    expect(shape(table("location-types"))).toMatchObject({
      object: "LocationType__c",
      defaults: { Season__c: "s1" }
    });
    expect(shape(table("locations"))).toMatchObject({
      object: "Location__c",
      columns: [
        "Name",
        "GroupsThatFit__c",
        "Area__c",
        "heldHere",
        "LocationType__c",
        "Notes__c"
      ],
      defaults: { Season__c: "s1", GroupsThatFit__c: 1 }
    });
    expect(bareName(table("locations").filterField)).toBe("LocationType__c");
    await openScreen(element, "activities");
    // As docs/design/setup/activities.html: activity, location, how often (at least and at
    // most, one column), who; the rest is in the details beside the table.
    expect(shape(table("activities"))).toEqual({
      object: "Activity__c",
      columns: ["Name", "Location__c", "TimesPerWeekMin__c", "whoCanDoIt"],
      defaults: {
        Season__c: "s1",
        Length__c: 1,
        TimesPerWeekMin__c: 1,
        TimesPerWeekMax__c: 1,
        Priority__c: "Low",
        Outdoor__c: false,
        GroupsAtOnce__c: 1,
        NoWeeklyMax__c: false,
        NoGroupLimit__c: false
      }
    });
  });

  it("a screen picked from the menu gets the cursor on its heading", async () => {
    getCamps.mockResolvedValue(nsRecord([CAMP]));
    getSeasons.mockResolvedValue(nsRecord([SEASON]));
    getSeasonSetup.mockResolvedValue(nsRecord(setupWith()));
    const element = await render();
    await openScreen(element, "locations");
    expect(element.shadowRoot.activeElement).toBe(
      q(element, '[data-screen="locations"] [data-heading]')
    );
    await openScreen(element, "schedules");
    const heading = q(element, '[data-screen="schedules"] [data-heading]');
    expect(element.shadowRoot.activeElement).toBe(heading);
    // The Schedules page is laid out as Manual Build: its name read out, not shown (the menu
    // shows it), and its rail and grid the frame's own zones.
    expect(heading.classList.contains("slds-assistive-text")).toBe(true);
    expect(q(element, ".body_flush")).not.toBeNull();
  });

  // Import last year's rail sat 12 px lower than every other screen's, its hairline short of the
  // frame's edges (UI pass, 2026-11-10): it draws its own rail and inset, as the others do.
  it("Import last year's rail and hairline run edge to edge, as every screen's", async () => {
    getCamps.mockResolvedValue(nsRecord([CAMP]));
    getSeasons.mockResolvedValue(nsRecord([SEASON]));
    getSeasonSetup.mockResolvedValue(nsRecord(setupWith()));
    const element = await render();
    q(element, "c-roots").dispatchEvent(
      new CustomEvent("navigate", { detail: { screen: "import" } })
    );
    await flush();
    expect(q(element, '[data-screen="import"] c-import-screen')).not.toBeNull();
    expect(q(element, ".body_flush")).not.toBeNull();
  });

  describe("the menu's Schedules title is a doorway (wiki decision 61)", () => {
    const twoWeeks = () =>
      setupWith({
        weeks: [
          { Id: "w1", Name: "Week 1" },
          { Id: "w2", Name: "Week 2" }
        ]
      });
    const door = (element) =>
      q(element, "c-menu").shadowRoot.querySelector(
        'button[data-door="scheduleWeeks"], button[data-screen="scheduleWeeks"]'
      );
    const weekButton = (element, weekId, screen) =>
      q(element, "c-schedule-weeks").shadowRoot.querySelector(
        `button[data-week="${weekId}"][data-screen="${screen}"]`
      );

    it("opens the season's weeks, with the cursor on the page's heading", async () => {
      getCamps.mockResolvedValue(nsRecord([CAMP]));
      getSeasons.mockResolvedValue(nsRecord([SEASON]));
      getSeasonSetup.mockResolvedValue(nsRecord(twoWeeks()));
      const element = await render();
      door(element).click();
      await flush();
      expect(shownScreens(element)).toEqual(["scheduleWeeks"]);
      expect(q(element, "c-menu").current).toBe("scheduleWeeks");
      const heading = q(
        element,
        '[data-screen="scheduleWeeks"] [data-heading]'
      );
      expect(heading.textContent.trim()).toBe("Schedules");
      expect(element.shadowRoot.activeElement).toBe(heading);
      expect(
        [
          ...q(element, "c-schedule-weeks").shadowRoot.querySelectorAll(
            ".week-name"
          )
        ].map((n) => n.textContent)
      ).toEqual(["Week 1", "Week 2"]);
    });

    const weekPicker = (element, screen) =>
      q(element, screen).shadowRoot.querySelector('[data-id="week"]');
    const later = () => {
      let answer;
      const promise = new Promise((resolve) => {
        answer = resolve;
      });
      return { promise, answer };
    };

    it("a week's Manual Build opens that screen on that week, the cursor on its heading through the week's read", async () => {
      getCamps.mockResolvedValue(nsRecord([CAMP]));
      getSeasons.mockResolvedValue(nsRecord([SEASON]));
      getSeasonSetup.mockResolvedValue(nsRecord(twoWeeks()));
      getDraft.mockResolvedValue(null);
      const element = await render();
      door(element).click();
      await flush();
      // The week is read from the server after the screen opens; the cursor stays put meanwhile.
      const read = later();
      getDraft.mockClear();
      getDraft.mockReturnValue(read.promise);
      weekButton(element, "w2", "manualBuild").click();
      await flush();
      const heading = q(element, '[data-screen="manualBuild"] [data-heading]');
      expect(shownScreens(element)).toEqual(["manualBuild"]);
      expect(weekPicker(element, "c-manual-build").value).toBe("w2");
      expect(getDraft).toHaveBeenCalledTimes(1);
      expect(getDraft.mock.calls[0][0].weekId).toBe("w2");
      expect(element.shadowRoot.activeElement).toBe(heading);
      read.answer(null);
      await flush();
      expect(element.shadowRoot.activeElement).toBe(heading);
      // The menu's own entries open a schedule on the week it already shows.
      await openScreen(element, "generatedSchedule");
      await openScreen(element, "manualBuild");
      expect(weekPicker(element, "c-manual-build").value).toBe("w2");
      expect(getDraft).toHaveBeenCalledTimes(1);
    });

    // Word walk W4: a schedule screen's status lines clear when the screen changes.
    it("leaving a schedule screen tells it, so its message row empties", async () => {
      getCamps.mockResolvedValue(nsRecord([CAMP]));
      getSeasons.mockResolvedValue(nsRecord([SEASON]));
      getSeasonSetup.mockResolvedValue(nsRecord(twoWeeks()));
      const element = await render();
      await openScreen(element, "generatedSchedule");
      const leave = jest.spyOn(q(element, "c-generated-schedule"), "leave");
      await openScreen(element, "manualBuild");
      expect(leave).toHaveBeenCalledTimes(1);
    });

    // Word walk W4 review: a setup screen is hidden, not removed; its floating refusal goes too.
    it("leaving a setup screen tells its import, so an old refusal doesn't come back", async () => {
      getCamps.mockResolvedValue(nsRecord([CAMP]));
      getSeasons.mockResolvedValue(nsRecord([SEASON]));
      getSeasonSetup.mockResolvedValue(nsRecord(twoWeeks()));
      const element = await render();
      await openScreen(element, "programs");
      const leave = jest.spyOn(
        q(element, '[data-id="programs-list-import"]'),
        "leave"
      );
      await openScreen(element, "weeks");
      expect(leave).toHaveBeenCalledTimes(1);
    });

    it("a week's Generated Schedule opens that screen on that week, the cursor on its heading", async () => {
      getCamps.mockResolvedValue(nsRecord([CAMP]));
      getSeasons.mockResolvedValue(nsRecord([SEASON]));
      getSeasonSetup.mockResolvedValue(nsRecord(twoWeeks()));
      const element = await render();
      door(element).click();
      await flush();
      weekButton(element, "w2", "generatedSchedule").click();
      await flush();
      await flush();
      expect(shownScreens(element)).toEqual(["generatedSchedule"]);
      expect(weekPicker(element, "c-generated-schedule").value).toBe("w2");
      expect(element.shadowRoot.activeElement).toBe(
        q(element, '[data-screen="generatedSchedule"] [data-heading]')
      );
    });

    it("while Manual Build's week picker waits, the doorway holds its other weeks and stays put", async () => {
      getCamps.mockResolvedValue(nsRecord([CAMP]));
      getSeasons.mockResolvedValue(nsRecord([SEASON]));
      // Everything building needs, so Manual Build offers Start a blank week.
      const ready = twoWeeks();
      ready.programs[0].divisions[0].groups = [{ Id: "g1" }];
      ready.activities = [{ Id: "a1", Name: "Swim" }];
      getSeasonSetup.mockResolvedValue(nsRecord(ready));
      getDraft.mockResolvedValue(null);
      const started = later();
      startBlankWeek.mockReturnValue(started.promise);
      const element = await render();
      await openScreen(element, "manualBuild");
      q(element, "c-manual-build")
        .shadowRoot.querySelector('[data-id="start-week"]')
        .click();
      await flush();
      door(element).click();
      await flush();
      // Week 1 is the one shown: it still opens. Week 2's Manual Build waits; Generated doesn't.
      expect(weekButton(element, "w1", "manualBuild").disabled).toBe(false);
      expect(weekButton(element, "w2", "manualBuild").disabled).toBe(true);
      expect(weekButton(element, "w2", "generatedSchedule").disabled).toBe(
        false
      );
      // Asked anyway (a click landing as the start began): refused, so nothing moves.
      getDraft.mockClear();
      q(element, "c-schedule-weeks").dispatchEvent(
        new CustomEvent("navigate", {
          detail: { screen: "manualBuild", weekId: "w2" }
        })
      );
      await flush();
      expect(shownScreens(element)).toEqual(["scheduleWeeks"]);
      expect(weekPicker(element, "c-manual-build").value).toBe("w1");
      expect(getDraft).not.toHaveBeenCalled();
      // The start done: Week 2's Manual Build opens again.
      started.answer(null);
      await flush();
      expect(weekButton(element, "w2", "manualBuild").disabled).toBe(false);
    });
  });

  it("picking the screen already open puts the cursor on its heading now, not at a later redraw", async () => {
    getCamps.mockResolvedValue(nsRecord([CAMP]));
    getSeasons.mockResolvedValue(nsRecord([SEASON]));
    getSeasonSetup.mockResolvedValue(nsRecord(setupWith()));
    const element = await render();
    const heading = q(element, '[data-screen="weeks"] [data-heading]');
    await openScreen(element, "weeks");
    expect(element.shadowRoot.activeElement).toBe(heading);
    q(element, '[data-id="season-menu"]').focus();
    await openScreen(element, "weeks");
    expect(element.shadowRoot.activeElement).toBe(heading);
    // Nothing left waiting: the next redraw puts the cursor where that action says.
    await seasonAction(element, "New Season");
    await flush();
    expect(element.shadowRoot.activeElement).toBe(
      q(element, '[data-id="new-season-title"]')
    );
  });

  it("Roots takes the cursor on the card of the screen left, else on its own heading (ADR 0020)", async () => {
    getCamps.mockResolvedValue(nsRecord([CAMP]));
    getSeasons.mockResolvedValue(nsRecord([SEASON]));
    getSeasonSetup.mockResolvedValue(nsRecord(setupWith()));
    const element = await render();
    const roots = q(element, "c-roots");
    roots.focusHeading = jest.fn();
    roots.focusCard = jest.fn(() => true);
    // Back from Weeks: its card on Roots has the cursor, as after the travel home.
    await openScreen(element, "weeks");
    await openScreen(element, "roots");
    await flush();
    expect(shownScreens(element)).toEqual(["roots"]);
    expect(roots.focusCard).toHaveBeenCalledWith("weeks");
    expect(roots.focusHeading).not.toHaveBeenCalled();
    // Back from the Schedules doorway, which has no card: Roots' own heading.
    q(element, "c-menu")
      .shadowRoot.querySelector('[data-door="scheduleWeeks"]')
      .click();
    await flush();
    await openScreen(element, "roots");
    expect(roots.focusHeading).toHaveBeenCalled();
  });

  it("every setup screen's rail starts with ‹ Roots, named Back to Roots (decision 68)", async () => {
    getCamps.mockResolvedValue(nsRecord([CAMP]));
    getSeasons.mockResolvedValue(nsRecord([SEASON]));
    getSeasonSetup.mockResolvedValue(nsRecord(setupWith()));
    const element = await render();
    [
      "weeks",
      "programs",
      "divisions",
      "groups",
      "timeBlocks",
      "locations",
      "activities",
      "fixedActivities",
      "recurringActivities",
      "specialEvents",
      "electives"
    ].forEach((screen) => {
      const rail = q(
        element,
        `[data-screen="${screen}"] [data-id="setup-rail"]`
      );
      const back = rail.querySelector("c-roots-back");
      expect(back).not.toBeNull();
      expect(
        back.shadowRoot
          .querySelector('[data-id="back"]')
          .getAttribute("aria-label")
      ).toBe("Back to Roots");
      // Right after the screen's (unseen) name, before everything else on the rail.
      expect(back.previousElementSibling.matches("[data-heading]")).toBe(true);
    });
    // On Camp words too, inside its own rail, and it goes home from there.
    await openScreen(element, "campWords");
    const labels = q(element, "c-camp-labels");
    labels.shadowRoot
      .querySelector('[data-id="rail"] c-roots-back')
      .shadowRoot.querySelector('[data-id="back"]')
      .click();
    await flush();
    expect(shownScreens(element)).toEqual(["roots"]);
  });

  describe("a card's screen grows out of it and goes home into it (ADR 0020)", () => {
    const realMatchMedia = window.matchMedia;
    let frames;
    let time;

    beforeEach(() => {
      frames = [];
      time = 1000;
      window.matchMedia = jest.fn(() => ({
        matches: false,
        addEventListener: () => {},
        removeEventListener: () => {}
      }));
      window.requestAnimationFrame = jest.fn((fn) => frames.push(fn));
      window.cancelAnimationFrame = jest.fn();
      jest.spyOn(performance, "now").mockImplementation(() => time);
    });

    afterEach(() => {
      window.matchMedia = realMatchMedia;
      delete window.requestAnimationFrame;
      delete window.cancelAnimationFrame;
      jest.restoreAllMocks();
    });

    const run = (ms) => {
      for (let t = 0; t < ms; t += 16) {
        time += 16;
        const due = frames;
        frames = [];
        const now = time;
        due.forEach((fn) => fn(now));
      }
    };
    const classOf = (element, screen) =>
      q(element, `[data-screen="${screen}"]`).className;

    it("out from the card, Roots lying behind; home again, the cursor on the card", async () => {
      getCamps.mockResolvedValue(nsRecord([CAMP]));
      getSeasons.mockResolvedValue(nsRecord([SEASON]));
      getSeasonSetup.mockResolvedValue(nsRecord(setupWith()));
      const element = await render();
      const roots = q(element, "c-roots");
      roots.shadowRoot.querySelector('[data-card="activities"]').click();
      await flush();
      expect(classOf(element, "roots")).toBe("screen_behind");
      expect(classOf(element, "activities")).toBe("screen_travel");
      expect(q(element, '[data-screen="activities"]').style.clipPath).toContain(
        "inset("
      );
      run(3000);
      await flush();
      expect(shownScreens(element)).toEqual(["activities"]);
      expect(q(element, '[data-screen="activities"]').style.clipPath).toBe("");
      // The menu's Roots: home into the Activities card.
      await openScreen(element, "roots");
      expect(classOf(element, "roots")).toBe(
        "screen_behind screen_behind_live"
      );
      expect(classOf(element, "activities")).toBe("screen_travel");
      expect(roots.shadowRoot.activeElement).toBe(
        roots.shadowRoot.querySelector('[data-card="activities"]')
      );
      run(3000);
      await flush();
      expect(shownScreens(element)).toEqual(["roots"]);
    });

    it("a change of screen hands the hidden screens what they had, so none is redrawn and the card moves at once", async () => {
      getCamps.mockResolvedValue(nsRecord([CAMP]));
      getSeasons.mockResolvedValue(nsRecord([SEASON]));
      getSeasonSetup.mockResolvedValue(nsRecord(setupWith()));
      const element = await render();
      const handed = () => {
        const tables = [
          ...element.shadowRoot.querySelectorAll("c-editable-table")
        ];
        return [
          q(element, "c-manual-build").terms,
          q(element, "c-generated-schedule").terms,
          q(element, "c-roots").terms,
          ...tables.flatMap((t) => [t.columns, t.newRowDefaults, t.rows])
        ];
      };
      const before = handed();
      expect(before.length).toBeGreaterThan(10);
      q(element, "c-roots")
        .shadowRoot.querySelector('[data-card="activities"]')
        .click();
      await flush();
      run(3000);
      await flush();
      expect(shownScreens(element)).toEqual(["activities"]);
      const after = handed();
      after.forEach((value, i) => expect(value).toBe(before[i]));
    });

    it("the rail's ‹ Roots goes home into the card, as the menu's Roots does (decision 68)", async () => {
      getCamps.mockResolvedValue(nsRecord([CAMP]));
      getSeasons.mockResolvedValue(nsRecord([SEASON]));
      getSeasonSetup.mockResolvedValue(nsRecord(setupWith()));
      const element = await render();
      const roots = q(element, "c-roots");
      roots.shadowRoot.querySelector('[data-card="weeks"]').click();
      await flush();
      run(3000);
      await flush();
      expect(shownScreens(element)).toEqual(["weeks"]);
      q(element, '[data-screen="weeks"] c-roots-back')
        .shadowRoot.querySelector('[data-id="back"]')
        .click();
      await flush();
      expect(classOf(element, "weeks")).toBe("screen_travel");
      expect(roots.shadowRoot.activeElement).toBe(
        roots.shadowRoot.querySelector('[data-card="weeks"]')
      );
      run(3000);
      await flush();
      expect(shownScreens(element)).toEqual(["roots"]);
    });

    it("a hand card's screen grows out of it; home again lands on that card while the hand holds it", async () => {
      getCamps.mockResolvedValue(nsRecord([CAMP]));
      getSeasons.mockResolvedValue(nsRecord([SEASON]));
      getSeasonSetup.mockResolvedValue(nsRecord(setupWith()));
      const element = await render();
      const roots = q(element, "c-roots");
      const hand = roots.shadowRoot.querySelector("c-roots-hand");
      const card = hand.shadowRoot.querySelector(
        '[data-hand="hand:noGroups|groups"]'
      );
      expect(card.getAttribute("aria-label")).toBe(
        "Bunks, JUNIORS, none yet. Juniors: No Bunks yet."
      );
      card.click();
      await flush();
      expect(classOf(element, "groups")).toBe("screen_travel");
      run(3000);
      await flush();
      expect(shownScreens(element)).toEqual(["groups"]);
      // Home: to the hand card it left from (Groups has its own card on the table too).
      await openScreen(element, "roots");
      expect(hand.shadowRoot.activeElement).toBe(card);
      run(3000);
      await flush();
      expect(shownScreens(element)).toEqual(["roots"]);
      // Opened from the menu instead, it goes home to its own card.
      await openScreen(element, "groups");
      await openScreen(element, "roots");
      expect(roots.shadowRoot.activeElement).toBe(
        roots.shadowRoot.querySelector('[data-card="groups"]')
      );
    });

    it("a week not built opens the Schedules doorway with the cursor on that week", async () => {
      getCamps.mockResolvedValue(nsRecord([CAMP]));
      getSeasons.mockResolvedValue(nsRecord([SEASON]));
      getSeasonSetup.mockResolvedValue(nsRecord(setupWith()));
      getTable.mockResolvedValue({ soonWeekIds: ["w1"], builtWeekIds: [] });
      const element = await render();
      const hand = q(element, "c-roots").shadowRoot.querySelector(
        "c-roots-hand"
      );
      hand.shadowRoot
        .querySelector('[data-hand="hand:weekNotBuilt|w1"]')
        .click();
      await flush();
      run(3000);
      await flush();
      expect(shownScreens(element)).toEqual(["scheduleWeeks"]);
      const doorway = q(element, "c-schedule-weeks");
      expect(doorway.shadowRoot.activeElement.dataset.week).toBe("w1");
      getTable.mockReset();
    });

    it("offerings short open Elective seats on that run's set and week, not the latest run's", async () => {
      getCamps.mockResolvedValue(nsRecord([CAMP]));
      getSeasons.mockResolvedValue(nsRecord([SEASON]));
      getSeasonSetup.mockResolvedValue(
        nsRecord(
          setupWith({
            weeks: [
              { Id: "w1", Name: "Week 1" },
              { Id: "w2", Name: "Week 2" },
              { Id: "w3", Name: "Week 3" }
            ],
            electives: {
              sets: [
                { Id: "es1", Name: "Chugim" },
                { Id: "es2", Name: "Evening" }
              ],
              offerings: [],
              linkedChoices: []
            }
          })
        )
      );
      getTable.mockResolvedValue({
        soonWeekIds: [],
        builtWeekIds: ["w1", "w2", "w3"],
        shortSeats: [{ name: "Ropes", fewest: 5, minimum: 6, seats: 12 }],
        seatsWeekId: "w2",
        seatsSetId: "es2",
        seatsScheduleId: null,
        seatsRunId: "r2"
      });
      // Electives were already run for Week 3: the screen alone would start there.
      seatsSetup.mockResolvedValue({
        runs: [{ id: "r3", setId: "es1", weekId: "w3", scheduleId: null }]
      });
      const element = await render();
      expect(q(element, "c-elective-seats")).toBeNull();
      q(element, "c-roots")
        .shadowRoot.querySelector("c-roots-hand")
        .shadowRoot.querySelector('[data-hand="hand:seatsShort|"]')
        .click();
      await flush();
      run(3000);
      await flush();
      await flush();
      expect(shownScreens(element)).toEqual(["electiveSeats"]);
      const seats = q(element, "c-elective-seats");
      const picker = (id) =>
        seats.shadowRoot.querySelector(`c-rail-picker[data-id="${id}"]`).value;
      expect(picker("week")).toBe("w2");
      expect(picker("set")).toBe("es2");
      getTable.mockReset();
    });

    it("another screen chosen mid-way ends the journey where it is", async () => {
      getCamps.mockResolvedValue(nsRecord([CAMP]));
      getSeasons.mockResolvedValue(nsRecord([SEASON]));
      getSeasonSetup.mockResolvedValue(nsRecord(setupWith()));
      const element = await render();
      q(element, "c-roots")
        .shadowRoot.querySelector('[data-card="groups"]')
        .click();
      await flush();
      run(100);
      await openScreen(element, "weeks");
      await flush();
      expect(shownScreens(element)).toEqual(["weeks"]);
      expect(q(element, '[data-screen="groups"]').style.clipPath).toBe("");
    });

    // Roots lay over the form for as long as the journey home had left, and took its first clicks.
    it.each([
      ["copy-season", "c-copy-season"],
      ["new-season", '[data-id="new-season-title"]']
    ])(
      "%s chosen on the way home: the form has nothing over it",
      async (row, form) => {
        getCamps.mockResolvedValue(nsRecord([CAMP]));
        getSeasons.mockResolvedValue(nsRecord([SEASON]));
        getSeasonSetup.mockResolvedValue(nsRecord(setupWith()));
        const element = await render();
        await openScreen(element, "weeks");
        await flush();
        await openScreen(element, "roots");
        await flush();
        expect(classOf(element, "weeks")).toBe("screen_travel");
        run(100);
        q(element, '[data-id="season-menu"]').click();
        await flush();
        q(element, `[data-id="${row}"]`).click();
        await flush();
        expect(q(element, form)).not.toBeNull();
        expect(shownScreens(element)).toEqual([]);
      }
    );

    it("with reduced motion, a card simply opens its screen", async () => {
      window.matchMedia = jest.fn((query) => ({
        matches: query.includes("reduced-motion"),
        addEventListener: () => {},
        removeEventListener: () => {}
      }));
      getCamps.mockResolvedValue(nsRecord([CAMP]));
      getSeasons.mockResolvedValue(nsRecord([SEASON]));
      getSeasonSetup.mockResolvedValue(nsRecord(setupWith()));
      const element = await render();
      q(element, "c-roots")
        .shadowRoot.querySelector('[data-card="groups"]')
        .click();
      await flush();
      expect(shownScreens(element)).toEqual(["groups"]);
      expect(frames).toHaveLength(0);
    });
  });

  it("opens Bring in choices from the page's address, never from the menu (it hangs from Elective seats)", async () => {
    getCamps.mockResolvedValue(nsRecord([CAMP]));
    getSeasons.mockResolvedValue(nsRecord([SEASON]));
    getSeasonSetup.mockResolvedValue(nsRecord(setupWith()));
    choicesSetup.mockResolvedValue({ sets: [], runs: [], answers: [] });
    const element = await render();
    expect(shownScreens(element)).toEqual(["roots"]);
    expect(q(element, "c-choices-import")).toBeNull();
    expect(
      q(element, "c-menu").shadowRoot.querySelector(
        'a[data-screen="bringInChoices"]'
      )
    ).toBeNull();
    // Another screen in the address is not opened this way.
    pageAddress({ c__preview: "weeks" });
    await flush();
    expect(shownScreens(element)).toEqual(["roots"]);
    pageAddress({ c__preview: "bringInChoices" });
    await flush();
    expect(shownScreens(element)).toEqual(["bringInChoices"]);
    expect(q(element, "c-choices-import")).not.toBeNull();
    expect(choicesSetup).toHaveBeenCalledWith({ seasonId: "s1" });
  });

  it("reads the season again when Bring in choices adds to it, so every screen has the new activity", async () => {
    getCamps.mockResolvedValue(nsRecord([CAMP]));
    getSeasons.mockResolvedValue(nsRecord([SEASON]));
    getSeasonSetup.mockResolvedValue(nsRecord(setupWith()));
    choicesSetup.mockResolvedValue({ sets: [], runs: [], answers: [] });
    const element = await render();
    pageAddress({ c__preview: "bringInChoices" });
    await flush();
    const reads = getSeasonSetup.mock.calls.length;
    q(element, "c-choices-import").dispatchEvent(
      new CustomEvent("seasonchanged")
    );
    await flush();
    expect(getSeasonSetup.mock.calls.length).toBe(reads + 1);
    expect(shownScreens(element)).toEqual(["bringInChoices"]);
  });

  it("an address asking for Bring in choices before the season is read opens it once it is", async () => {
    getCamps.mockResolvedValue(nsRecord([CAMP]));
    getSeasons.mockResolvedValue(nsRecord([SEASON]));
    let answer;
    getSeasonSetup.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      })
    );
    choicesSetup.mockResolvedValue({ sets: [], runs: [], answers: [] });
    const element = await render();
    pageAddress({ c__preview: "bringInChoices" });
    await flush();
    answer(nsRecord(setupWith()));
    await flush();
    await flush();
    expect(shownScreens(element)).toEqual(["bringInChoices"]);
  });

  it("opens Elective seats from the menu (slice E11) and from the page's address", async () => {
    getCamps.mockResolvedValue(nsRecord([CAMP]));
    getSeasons.mockResolvedValue(nsRecord([SEASON]));
    getSeasonSetup.mockResolvedValue(nsRecord(setupWith()));
    seatsSetup.mockResolvedValue({ runs: [] });
    const element = await render();
    const item = q(element, "c-menu")
      .sections.flatMap((section) => section.items)
      .find((entry) => entry.key === "electiveSeats");
    expect(item).toMatchObject({
      label: "Elective Seats",
      disabled: false
    });
    expect(q(element, "c-elective-seats")).toBeNull();
    await openScreen(element, "electiveSeats");
    expect(shownScreens(element)).toEqual(["electiveSeats"]);
    expect(q(element, "c-elective-seats")).not.toBeNull();
    await openScreen(element, "roots");
    expect(q(element, "c-elective-seats")).toBeNull();
    pageAddress({ c__preview: "electiveSeats" });
    await flush();
    expect(shownScreens(element)).toEqual(["electiveSeats"]);
    expect(q(element, "c-elective-seats")).not.toBeNull();
    expect(seatsSetup).toHaveBeenCalledWith({ seasonId: "s1" });
    // Its Bring in choices opens that screen, on the set, week and schedule it showed.
    const where = { setId: "es1", weekId: "w2", scheduleId: "sc2" };
    q(element, "c-elective-seats").dispatchEvent(
      new CustomEvent("navigate", {
        detail: { screen: "bringInChoices", choices: where }
      })
    );
    await flush();
    expect(shownScreens(element)).toEqual(["bringInChoices"]);
    expect(q(element, "c-choices-import").opening).toEqual(where);
  });

  // Word walk W4 (Greg 2026-11-12: a message never moves the screen): a refusal with no row of
  // its own floats over the screen, never scrolls it, and can be put away.
  it("a refusal floats over the screen without scrolling it, and Close puts it away", async () => {
    getCamps.mockResolvedValue(nsRecord([CAMP]));
    getSeasons.mockResolvedValue(nsRecord([SEASON]));
    const scrolled = [];
    const original = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = function record() {
      scrolled.push(this.dataset.id);
    };
    try {
      addWeeksFromSeasonDates.mockRejectedValue({
        body: { message: "No dates." }
      });
      getSeasonSetup.mockResolvedValue(nsRecord(setupWith({ weeks: [] })));
      const element = await render();
      await openScreen(element, "weeks");
      q(element, '[data-id="fill-weeks"]').click();
      await flush();
      const line = q(element, '[data-id="error"]');
      // Nothing beside it names what failed, so it does: the subject, then why.
      expect(line.textContent).toBe("Weeks not added. No dates.");
      expect(line.closest(".scheduler-refusal_float")).not.toBeNull();
      expect(scrolled).toEqual([]);
      q(element, '[data-id="error-close"]').focus();
      q(element, '[data-id="error-close"]').click();
      await flush();
      expect(q(element, '[data-id="error"]')).toBeNull();
      // The cursor isn't dropped at the top of the page: it goes to the screen's heading.
      expect(element.shadowRoot.activeElement).toBe(
        q(element, '[data-screen="weeks"] [data-heading]')
      );
    } finally {
      HTMLElement.prototype.scrollIntoView = original;
    }
  });

  it("New season: no instructions, cursor on its heading, and back on the button after Cancel", async () => {
    getCamps.mockResolvedValue(nsRecord([CAMP]));
    getSeasons.mockResolvedValue(nsRecord([SEASON]));
    getSeasonSetup.mockResolvedValue(nsRecord(setupWith()));
    const focused = [];
    const spy = jest
      .spyOn(HTMLElement.prototype, "focus")
      .mockImplementation(function record() {
        focused.push(this);
      });
    try {
      const element = await render();
      await seasonAction(element, "New Season");
      await flush();
      expect(focused.pop().dataset.id).toBe("new-season-title");
      expect(element.shadowRoot.textContent).not.toContain("Give it a name");
      expect(element.shadowRoot.textContent).not.toContain("go back and use");
      button(element, "Cancel").click();
      await flush();
      // Back on the camp row's menu that opened it (its rows show only while it is open).
      expect(focused.pop().dataset.id).toBe("button");
      await seasonAction(element, "Copy This Season");
      await flush();
      q(element, "c-copy-season").dispatchEvent(new CustomEvent("cancel"));
      await flush();
      expect(focused.pop().dataset.id).toBe("button");
    } finally {
      spy.mockRestore();
    }
  });

  it("opens the copy panel, and camp words from the menu", async () => {
    getCamps.mockResolvedValue(nsRecord([CAMP]));
    getSeasons.mockResolvedValue(nsRecord([SEASON]));
    getSeasonSetup.mockResolvedValue(nsRecord(setupWith()));
    const element = await render();
    await seasonAction(element, "Copy This Season");
    await flush();
    expect(q(element, "c-copy-season")).not.toBeNull();
    expect(shownScreens(element)).toEqual([]);

    q(element, "c-copy-season").dispatchEvent(new CustomEvent("cancel"));
    await flush();
    expect(shownScreens(element)).toEqual(["roots"]);
    await openScreen(element, "campWords");
    expect(shownScreens(element)).toEqual(["campWords"]);
    expect(q(element, "c-camp-labels").campId).toBe("c1");
  });

  it("goes to the new season after a copy", async () => {
    getCamps.mockResolvedValue(nsRecord([CAMP]));
    getSeasons.mockResolvedValue(
      nsRecord([SEASON, { ...SEASON, Id: "s2", Name: "Summer 2027" }])
    );
    getSeasonSetup.mockResolvedValue(nsRecord(setupWith()));
    const element = await render();
    await seasonAction(element, "Copy This Season");
    await flush();
    q(element, "c-copy-season").dispatchEvent(
      new CustomEvent("copied", { detail: { seasonId: "s2" } })
    );
    await flush();
    await flush();
    expect(getSeasonSetup).toHaveBeenLastCalledWith({
      campId: "c1",
      seasonId: "s2"
    });
  });

  it("shows a loading failure instead of a blank screen", async () => {
    getCamps.mockRejectedValue({
      body: { message: "You do not have access to Shoresh." }
    });
    const element = await render();
    expect(q(element, '[data-id="error"]').textContent.trim()).toBe(
      "Couldn't open the camp setup. You do not have access to Shoresh."
    );
  });

  it("tells the table its save failed, so its typing is not lost", async () => {
    getCamps.mockResolvedValue(nsRecord([CAMP]));
    getSeasons.mockResolvedValue(nsRecord([SEASON]));
    getSeasonSetup.mockResolvedValue(nsRecord(setupWith()));
    saveRow.mockRejectedValueOnce({ body: { message: "No." } });
    const element = await render();
    const { detail, calls } = rowSave({
      record: { sobjectType: "Week__c", Id: "w1", Name: "x" }
    });
    q(element, 'c-editable-table[data-id="weeks"]').dispatchEvent(
      new CustomEvent("save", { detail: nsRecord(detail) })
    );
    await flush();
    expect(calls).toContain("failure");
    saveRow.mockReset();
  });

  // Word walk W6: the menu's width may cut a season's name short; its whole name is on hover.
  it("gives the season picker its whole name on hover", async () => {
    getCamps.mockResolvedValue(nsRecord([CAMP]));
    getSeasons.mockResolvedValue(nsRecord([SEASON]));
    getSeasonSetup.mockResolvedValue(nsRecord(setupWith({})));
    const element = await render();
    expect(
      q(element, '[data-id="season-picker"]').parentNode.getAttribute("title")
    ).toBe(SEASON.Name);
  });

  // Word walk W6: Locations sits in the same narrow frame as the other short lists.
  it("draws Locations in the narrow frame, as Weeks and Time blocks", async () => {
    getCamps.mockResolvedValue(nsRecord([CAMP]));
    getSeasons.mockResolvedValue(nsRecord([SEASON]));
    getSeasonSetup.mockResolvedValue(nsRecord(setupWith({})));
    const element = await render();
    const narrow = (screen) =>
      q(element, `[data-screen="${screen}"] .setup-list`).classList.contains(
        "list_narrow"
      );
    expect(narrow("weeks")).toBe(true);
    expect(narrow("timeBlocks")).toBe(true);
    expect(narrow("locations")).toBe(true);
  });

  it("flags same names on the season's location types, locations, activities and weeks", async () => {
    getCamps.mockResolvedValue(nsRecord([CAMP]));
    getSeasons.mockResolvedValue(nsRecord([SEASON]));
    getSeasonSetup.mockResolvedValue(nsRecord(setupWith({})));
    const element = await render();
    const flagged = (id) =>
      q(element, `c-editable-table[data-id="${id}"]`).flagSameNames;
    expect(flagged("location-types")).toBe(true);
    expect(flagged("locations")).toBe(true);
    expect(flagged("activities")).toBe(true);
    // Word walk W6: two weeks called "Shavua A" are marked, as two locations are.
    expect(flagged("weeks")).toBe(true);
  });

  /** A table's row save as the table sends it, with its callbacks watched. */
  function rowSave(fields) {
    const calls = [];
    const note = (name) =>
      jest.fn((...args) => {
        calls.push(name);
        return args;
      });
    return {
      calls,
      detail: {
        seen: null,
        seenWho: null,
        extras: { weeksOff: [], weeksBackOn: [] },
        ...fields,
        onSaved: note("saved"),
        onDoneUnshown: note("doneUnshown"),
        onFailure: note("failure"),
        onUnknown: note("unknown"),
        onRead: note("read"),
        onDone: note("done")
      }
    };
  }

  it("saves a table's row with its Runs in weeks, tells the table, then reloads", async () => {
    getCamps.mockResolvedValue(nsRecord([CAMP]));
    getSeasons.mockResolvedValue(nsRecord([SEASON]));
    getSeasonSetup.mockResolvedValue(
      nsRecord(
        setupWith({
          weekExceptions: [{ Id: "x1", Week__c: "w1", Location__c: "l1" }]
        })
      )
    );
    saveRow.mockResolvedValue(nsRecord({ id: "l1", changed: [] }));
    const element = await render();
    const locations = q(element, 'c-editable-table[data-id="locations"]');
    expect(locations.weeksHeading).toBe("Weeks");
    // A place is closed in a week, not off.
    expect(locations.weekWords.off).toBe("Closed");
    expect(locations.weeks.map((w) => w.Id)).toEqual(["w1"]);
    expect(locations.weekExceptions.length).toBe(1);
    expect(
      q(element, 'c-editable-table[data-id="activities"]').weeksHeading
    ).toBe("Weeks");
    const { detail, calls } = rowSave({
      record: { sobjectType: "Location__c", Id: "l1", Name: "Pool" },
      seen: { sobjectType: "Location__c", Name: "pool" },
      extras: { weeksOff: [{ target: "l1", week: "w1" }], weeksBackOn: [] }
    });
    getSeasonSetup.mockClear();
    locations.dispatchEvent(
      new CustomEvent("save", { detail: nsRecord(detail) })
    );
    await flush();
    await flush();
    expect(sentTo(saveRow)).toEqual([
      {
        record: { sobjectType: "Location__c", Id: "l1", Name: "Pool" },
        seen: { sobjectType: "Location__c", Name: "pool" },
        extras: {
          weeksOff: [{ target: "l1", week: "w1" }],
          weeksBackOn: [],
          seenWho: null
        }
      }
    ]);
    expect(calls).toEqual(["saved", "done"]);
    expect(bareRecord(detail.onSaved.mock.calls[0][0])).toEqual({
      id: "l1",
      changed: []
    });
    expect(getSeasonSetup).toHaveBeenCalledTimes(1);
    expect(saveRecords).not.toHaveBeenCalled();
  });

  /** A promise and the function that answers it, for answering server calls in any order. */
  function deferred() {
    let resolve;
    const promise = new Promise((done) => {
      resolve = done;
    });
    return { promise, resolve };
  }

  it("saves rows from two tables one after the other, tells the table before reloading, and never makes the page busy", async () => {
    getCamps.mockResolvedValue(nsRecord([CAMP]));
    getSeasons.mockResolvedValue(nsRecord([SEASON]));
    getSeasonSetup.mockResolvedValue(nsRecord(setupWith()));
    const element = await render();
    await openScreen(element, "locations");
    const order = [];
    const first = deferred();
    saveRow.mockImplementationOnce(() => {
      order.push("save 1");
      return first.promise;
    });
    saveRow.mockImplementationOnce(() => {
      order.push("save 2");
      return Promise.resolve(nsRecord({ id: "l1", changed: [] }));
    });
    getSeasonSetup.mockImplementation(() => {
      order.push("reload");
      return Promise.resolve(nsRecord(setupWith()));
    });
    const types = q(element, 'c-editable-table[data-id="location-types"]');
    const locations = q(element, 'c-editable-table[data-id="locations"]');
    const one = rowSave({
      record: { sobjectType: "LocationType__c", Id: "t1", Name: "Fields" }
    });
    one.detail.onSaved = jest.fn(() => order.push("table told"));
    const two = rowSave({
      record: { sobjectType: "Location__c", Id: "l1", Name: "Pool" }
    });
    types.dispatchEvent(
      new CustomEvent("save", { detail: nsRecord(one.detail) })
    );
    locations.dispatchEvent(
      new CustomEvent("save", { detail: nsRecord(two.detail) })
    );
    await flush();
    // The second waits for the first; buttons stay usable while rows save.
    expect(order).toEqual(["save 1"]);
    expect(types.busy).toBe(false);
    expect(locations.busy).toBe(false);
    first.resolve(nsRecord({ id: "t1", changed: [] }));
    await flush();
    await flush();
    expect(order).toEqual([
      "save 1",
      "table told",
      "reload",
      "save 2",
      "reload"
    ]);
    getSeasonSetup.mockReset();
  });

  it("an unexpected failure in one row's step is shown, and later rows still save", async () => {
    getCamps.mockResolvedValue(nsRecord([CAMP]));
    getSeasons.mockResolvedValue(nsRecord([SEASON]));
    getSeasonSetup.mockResolvedValue(nsRecord(setupWith()));
    saveRow.mockResolvedValue(nsRecord({ id: "w1", changed: [] }));
    const element = await render();
    const weeks = q(element, 'c-editable-table[data-id="weeks"]');
    const broken = rowSave({
      record: { sobjectType: "Week__c", Id: "w1", Name: "A" }
    });
    broken.detail.onDone = () => {
      throw new Error("boom");
    };
    weeks.dispatchEvent(
      new CustomEvent("save", { detail: nsRecord(broken.detail) })
    );
    await flush();
    weeks.dispatchEvent(
      new CustomEvent("save", {
        detail: nsRecord(
          rowSave({ record: { sobjectType: "Week__c", Id: "w1", Name: "B" } })
            .detail
        )
      })
    );
    await flush();
    expect(saveRow).toHaveBeenCalledTimes(2);
    saveRow.mockReset();
  });

  it("a table always hears its row is done, even if telling it of a failure goes wrong", async () => {
    getCamps.mockResolvedValue(nsRecord([CAMP]));
    getSeasons.mockResolvedValue(nsRecord([SEASON]));
    getSeasonSetup.mockResolvedValue(nsRecord(setupWith()));
    saveRow.mockRejectedValueOnce({ body: { message: "No." } });
    const element = await render();
    const { detail } = rowSave({
      record: { sobjectType: "Week__c", Id: "w1", Name: "A" }
    });
    detail.onFailure = () => {
      throw new Error("boom");
    };
    detail.onDone = jest.fn();
    q(element, 'c-editable-table[data-id="weeks"]').dispatchEvent(
      new CustomEvent("save", { detail: nsRecord(detail) })
    );
    await flush();
    expect(detail.onDone).toHaveBeenCalled();
  });

  it("a season read still on its way is dropped once another camp with no season is chosen", async () => {
    const other = { ...CAMP, Id: "c2", Name: "Camp Two" };
    getCamps.mockResolvedValue(nsRecord([CAMP, other]));
    getSeasons.mockResolvedValue(nsRecord([SEASON]));
    getSeasonSetup.mockResolvedValue(nsRecord(setupWith()));
    const element = await render();
    let answer;
    getSeasonSetup.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        })
    );
    saveRow.mockResolvedValueOnce(nsRecord({ id: "w1", changed: [] }));
    q(element, 'c-editable-table[data-id="weeks"]').dispatchEvent(
      new CustomEvent("save", {
        detail: nsRecord(
          rowSave({ record: { sobjectType: "Week__c", Id: "w1", Name: "A" } })
            .detail
        )
      })
    );
    await flush();
    getSeasons.mockResolvedValue(nsRecord([]));
    const camps = [
      ...element.shadowRoot.querySelectorAll("lightning-combobox")
    ].find((c) => c.label === "Camp");
    camps.dispatchEvent(new CustomEvent("change", { detail: { value: "c2" } }));
    await flush();
    answer(nsRecord(setupWith()));
    await flush();
    expect(q(element, 'c-editable-table[data-id="weeks"]')).toBeNull();
    getSeasonSetup.mockReset();
  });

  it("an older read of the season that answers last is dropped", async () => {
    getCamps.mockResolvedValue(nsRecord([CAMP]));
    getSeasons.mockResolvedValue(nsRecord([SEASON]));
    getSeasonSetup.mockResolvedValue(nsRecord(setupWith()));
    const element = await render();
    await openScreen(element, "weeks");
    const older = deferred();
    const newer = deferred();
    getSeasonSetup
      .mockImplementationOnce(() => older.promise)
      .mockImplementationOnce(() => newer.promise);
    saveRow.mockResolvedValue(nsRecord({ id: "w1", changed: [] }));
    const weeks = q(element, 'c-editable-table[data-id="weeks"]');
    // A save's reload, then a delete's reload, overlapping.
    weeks.dispatchEvent(
      new CustomEvent("save", {
        detail: nsRecord(
          rowSave({ record: { sobjectType: "Week__c", Id: "w1", Name: "A" } })
            .detail
        )
      })
    );
    await flush();
    deleteRecord.mockResolvedValueOnce();
    weeks.dispatchEvent(
      new CustomEvent("delete", { detail: { recordId: "w9", name: "Week 9" } })
    );
    await flush();
    await answerAsk(element, true);
    await flush();
    const newest = setupWith({
      weeks: [
        {
          Id: "w1",
          Name: "Newest",
          StartDate__c: "2026-06-29",
          EndDate__c: "2026-07-03"
        }
      ]
    });
    newer.resolve(nsRecord(newest));
    await flush();
    older.resolve(nsRecord(setupWith()));
    await flush();
    expect(bareRecord(weeks.rows)[0].Name).toBe("Newest");
    getSeasonSetup.mockReset();
    saveRow.mockReset();
  });

  it("passes on what someone else changed, and still reloads", async () => {
    getCamps.mockResolvedValue(nsRecord([CAMP]));
    getSeasons.mockResolvedValue(nsRecord([SEASON]));
    getSeasonSetup.mockResolvedValue(nsRecord(setupWith()));
    const theirs = { changed: ["Name"], theirs: { Id: "w1", Name: "First" } };
    saveRow.mockResolvedValue(nsRecord(theirs));
    const element = await render();
    const { detail, calls } = rowSave({
      record: { sobjectType: "Week__c", Id: "w1", Name: "Week One" },
      seen: { sobjectType: "Week__c", Name: "Week 1" }
    });
    getSeasonSetup.mockClear();
    q(element, 'c-editable-table[data-id="weeks"]').dispatchEvent(
      new CustomEvent("save", { detail: nsRecord(detail) })
    );
    await flush();
    await flush();
    expect(calls).toEqual(["saved", "done"]);
    expect(bareRecord(detail.onSaved.mock.calls[0][0])).toEqual(theirs);
    expect(getSeasonSetup).toHaveBeenCalledTimes(1);
  });

  it("a refused row: the table hears so, and the refusal shows", async () => {
    getCamps.mockResolvedValue(nsRecord([CAMP]));
    getSeasons.mockResolvedValue(nsRecord([SEASON]));
    getSeasonSetup.mockResolvedValue(nsRecord(setupWith()));
    const refusal =
      '"Flagpole" and "Swim" would both have Bunk 1 in Period 1 on Monday in Week 1.';
    saveRow.mockRejectedValue({ body: { message: refusal } });
    const element = await render();
    const recurring = q(element, 'c-program[data-id="recurring-activities"]');
    expect(recurring.show).toBe("recurringActivities");
    const { detail, calls } = rowSave({
      record: { sobjectType: "RecurringActivity__c", Name: "Swim" },
      extras: {
        weeksOff: [],
        weeksBackOn: [],
        who: [{ row: 0, targets: ["d1"] }]
      }
    });
    getSeasonSetup.mockClear();
    recurring.dispatchEvent(
      new CustomEvent("save", { detail: nsRecord(detail) })
    );
    await flush();
    await flush();
    expect(sentTo(saveRow)[0].extras.who).toEqual([
      { row: 0, targets: ["d1"] }
    ]);
    expect(calls).toEqual(["failure", "done"]);
    // Floating, so it names what didn't save, then why (desktop error shape).
    expect(q(element, '[data-id="error"]').textContent.trim()).toBe(
      `Recurring activities not saved. ${refusal}`
    );
  });

  it("CORE-6.25: a row sent with no answer says Shoresh can't tell whether it was saved", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    try {
      getCamps.mockResolvedValue(nsRecord([CAMP]));
      getSeasons.mockResolvedValue(nsRecord([SEASON]));
      getSeasonSetup.mockResolvedValue(nsRecord(setupWith()));
      saveRow.mockRejectedValue({
        body: { message: "Disconnected or Canceled" }
      });
      const element = await render();
      const recurring = q(element, 'c-program[data-id="recurring-activities"]');
      const { detail, calls } = rowSave({
        record: { sobjectType: "RecurringActivity__c", Name: "Swim" },
        extras: { weeksOff: [], weeksBackOn: [], who: [] }
      });
      recurring.dispatchEvent(
        new CustomEvent("save", { detail: nsRecord(detail) })
      );
      await flush();
      await flush();
      // A new row may have been made: the table isn't given it back to send again.
      expect(calls).toEqual(["unknown", "read", "done"]);
      expect(q(element, '[data-id="error"]').textContent.trim()).toMatch(
        /^Shoresh can't tell whether "Swim" was saved\. Check the list before adding it again\. For support: [A-Z0-9]{3}-[A-Z0-9]{3}\.$/
      );
    } finally {
      console.error.mockRestore();
    }
  });

  it("a row that saved but whose refresh failed never says it wasn't saved", async () => {
    getCamps.mockResolvedValue(nsRecord([CAMP]));
    getSeasons.mockResolvedValue(nsRecord([SEASON]));
    getSeasonSetup.mockResolvedValueOnce(nsRecord(setupWith()));
    saveRow.mockResolvedValue(nsRecord({ id: "l1", changed: [] }));
    const element = await render();
    getSeasonSetup.mockRejectedValue({ body: { message: "Offline." } });
    const { detail, calls } = rowSave({
      record: { sobjectType: "Location__c", Id: "l1", Name: "Pool" }
    });
    q(element, 'c-editable-table[data-id="locations"]').dispatchEvent(
      new CustomEvent("save", { detail: nsRecord(detail) })
    );
    await flush();
    await flush();
    expect(calls).toEqual(["saved", "done"]);
    expect(q(element, '[data-id="error"]').textContent.trim()).toBe(
      "Done, but the screen couldn't show it yet. Reload the page."
    );
  });

  describe("turning something off for a week it is placed in (desktop ExclusionConfirmDialog)", () => {
    const withBunk = () =>
      setupWith({
        programs: [
          {
            program: { Id: "p1", Name: "Main", Monday__c: true },
            timeBlocks: [{ Id: "t1", Name: "Period 1" }],
            divisions: [
              {
                division: { Id: "d1", Name: "Juniors" },
                groups: [{ Id: "g3", Name: "Bunk 3" }]
              }
            ]
          }
        ],
        activities: [{ Id: "a1", Name: "Swim" }]
      });
    // What every table with weeks asks before a saved row's week is unticked (#44's hook).
    const hookOf = (element) =>
      q(element, '[data-screen="groups"] c-program').beforeWeekOff;

    beforeEach(() => {
      getCamps.mockResolvedValue(nsRecord([CAMP]));
      getSeasons.mockResolvedValue(nsRecord([SEASON]));
      getSeasonSetup.mockResolvedValue(nsRecord(withBunk()));
    });

    it("every table with weeks gets the same question", async () => {
      const element = await render();
      const hook = hookOf(element);
      expect(typeof hook).toBe("function");
      expect(
        q(element, 'c-editable-table[data-id="locations"]').beforeWeekOff
      ).toBe(hook);
      expect(
        q(element, 'c-editable-table[data-id="activities"]').beforeWeekOff
      ).toBe(hook);
    });

    it("asks first, in the desktop's words, and Turn off anyway goes ahead", async () => {
      placedInWeeks.mockResolvedValue([{ target: "g3", week: "w1", cells: 4 }]);
      const element = await render();
      const answer = hookOf(element)({
        recordId: "g3",
        name: "Bunk 3",
        weekId: "w1",
        weekName: "Week 1"
      });
      await flush();
      expect(sentTo(placedInWeeks)).toEqual([
        { weeksOff: [{ target: "g3", week: "w1" }] }
      ]);
      const ask = q(element, "c-ask");
      expect(ask.heading).toBe('Turn off "Bunk 3" for Week 1?');
      expect(ask.lines).toEqual([
        "Placed in 4 cells in Week 1.",
        "They stay until you change them."
      ]);
      expect(ask.confirmLabel).toBe("Turn Off Anyway");
      ask.dispatchEvent(new CustomEvent("answer", { detail: { yes: true } }));
      await flush();
      expect(q(element, "c-ask")).toBeNull();
      await expect(answer).resolves.toBe(true);
    });

    it("Cancel answers no (the table puts the tick back); focus goes back to the tick", async () => {
      placedInWeeks.mockResolvedValue([{ target: "g3", week: "w1", cells: 1 }]);
      const element = await render();
      // Stands in for the tick, which had focus when it was clicked.
      const tick = document.createElement("input");
      tick.type = "checkbox";
      document.body.appendChild(tick);
      tick.focus();
      const answer = hookOf(element)({ recordId: "g3", weekId: "w1" });
      await flush();
      const ask = q(element, "c-ask");
      expect(ask.lines[0]).toBe("Placed in 1 cell in Week 1.");
      tick.blur();
      ask.dispatchEvent(new CustomEvent("answer", { detail: { yes: false } }));
      await flush();
      await expect(answer).resolves.toBe(false);
      expect(document.activeElement).toBe(tick);
    });

    it("with nothing placed, switches off without asking", async () => {
      placedInWeeks.mockResolvedValue([]);
      const element = await render();
      const answer = hookOf(element)({ recordId: "g3", weekId: "w1" });
      await flush();
      expect(q(element, "c-ask")).toBeNull();
      await expect(answer).resolves.toBe(true);
    });

    it("if the check of what is placed fails, nothing is turned off and it says so", async () => {
      placedInWeeks.mockRejectedValue({
        body: { message: "Shoresh couldn't tell why. Try again." }
      });
      const element = await render();
      const answer = hookOf(element)({
        recordId: "g3",
        name: "Bunk 3",
        weekId: "w1",
        weekName: "Week 1"
      });
      await flush();
      await expect(answer).resolves.toBe(false);
      expect(q(element, "c-ask")).toBeNull();
      expect(q(element, '[data-id="error"]').textContent.trim()).toBe(
        '"Bunk 3" not turned off for Week 1. Shoresh couldn\'t tell why. Try again.'
      );
    });

    it("several at once are listed in one question", async () => {
      placedInWeeks.mockResolvedValue([
        { target: "g3", week: "w1", cells: 2 },
        { target: "a1", week: "w1", cells: 3 }
      ]);
      const element = await render();
      const component = element;
      // Several only come from one call (a list import's weeks, say); the wording is shared.
      const answer = hookOf(component)({ recordId: "g3", weekId: "w1" });
      await flush();
      const ask = q(element, "c-ask");
      expect(ask.heading).toBe("Turn these off?");
      expect(ask.lines).toEqual([
        '"Bunk 3": placed in 2 cells in Week 1.',
        '"Swim": placed in 3 cells in Week 1.',
        "They stay until you change them."
      ]);
      ask.dispatchEvent(new CustomEvent("answer", { detail: { yes: false } }));
      await answer;
    });
  });

  it("a delete or an Undo that worked never says it didn't, when only the refresh failed", async () => {
    getCamps.mockResolvedValue(nsRecord([CAMP]));
    getSeasons.mockResolvedValue(nsRecord([SEASON]));
    getSeasonSetup.mockResolvedValueOnce(nsRecord(setupWith()));
    deleteRecord.mockResolvedValue();
    undoImport.mockResolvedValue({ removed: 1, restored: 0, kept: [] });
    const element = await render();
    getSeasonSetup.mockRejectedValue({ body: { message: "Offline." } });
    const done = "Done, but the screen couldn't show it yet. Reload the page.";
    q(element, 'c-editable-table[data-id="locations"]').dispatchEvent(
      new CustomEvent("delete", { detail: { recordId: "l1", name: "Pool" } })
    );
    await flush();
    await answerAsk(element, true);
    await flush();
    expect(deleteRecord).toHaveBeenCalled();
    expect(q(element, '[data-id="error"]').textContent.trim()).toBe(done);
    q(element, "c-roots").dispatchEvent(
      new CustomEvent("undoimport", {
        detail: { importId: "i1", files: "camp.xlsx" }
      })
    );
    await flush();
    await answerAsk(element, true);
    await flush();
    expect(undoImport).toHaveBeenCalled();
    expect(q(element, '[data-id="error"]').textContent.trim()).toBe(done);
  });

  it("keeps the keyboard's place after an Undo on Roots: on Undo while an earlier import stands, else on Roots' heading", async () => {
    const last = (Id, Files__c) => ({
      lastImport: { Id, Files__c, CreatedDate: "2026-07-01T12:00:00.000Z" }
    });
    const seen = (more) => nsRecord(setupWith(more));
    getCamps.mockResolvedValue(nsRecord([CAMP]));
    getSeasons.mockResolvedValue(nsRecord([SEASON]));
    getSeasonSetup.mockResolvedValue(seen(last("i2", "second.xlsx")));
    undoImport.mockResolvedValue({ removed: 1, restored: 0, kept: [] });
    const element = await render();
    const roots = q(element, "c-roots");
    const undoButton = () =>
      roots.shadowRoot.querySelector('[data-id="undo-import"]');
    const undone = async (after) => {
      getSeasonSetup.mockResolvedValue(seen(after));
      // The stub button takes no cursor of its own: it is given one, as the real one has.
      undoButton().tabIndex = 0;
      undoButton().focus();
      expect(roots.shadowRoot.activeElement).toBe(undoButton());
      undoButton().click();
      await flush();
      await answerAsk(element, true);
      await flush();
    };
    await undone(last("i1", "first.xlsx"));
    expect(roots.shadowRoot.activeElement).toBe(undoButton());
    await undone({ lastImport: null });
    expect(undoButton()).toBeNull();
    expect(roots.shadowRoot.activeElement).toBe(
      roots.shadowRoot.querySelector("[data-heading]")
    );
  });

  it("leaves the cursor where the person moved it while an Undo on Roots was read", async () => {
    getCamps.mockResolvedValue(nsRecord([CAMP]));
    getSeasons.mockResolvedValue(nsRecord([SEASON]));
    getSeasonSetup.mockResolvedValue(
      nsRecord(
        setupWith({
          lastImport: {
            Id: "i1",
            Files__c: "first.xlsx",
            CreatedDate: "2026-07-01T12:00:00.000Z"
          }
        })
      )
    );
    undoImport.mockResolvedValue({ removed: 1, restored: 0, kept: [] });
    const element = await render();
    const roots = q(element, "c-roots").shadowRoot;
    let answer;
    getSeasonSetup.mockReturnValue(new Promise((done) => (answer = done)));
    const undoButton = roots.querySelector('[data-id="undo-import"]');
    undoButton.tabIndex = 0;
    undoButton.focus();
    undoButton.click();
    await flush();
    await answerAsk(element, true);
    await flush();
    const elsewhere = document.createElement("button");
    document.body.appendChild(elsewhere);
    elsewhere.focus();
    answer(nsRecord(setupWith({ lastImport: null })));
    await flush();
    await flush();
    expect(roots.querySelector('[data-id="undo-import"]')).toBeNull();
    expect(document.activeElement).toBe(elsewhere);
  });

  it("API-2.6: Settings shows each outside system's last batch with its own Undo", async () => {
    getCamps.mockResolvedValue(nsRecord([CAMP]));
    getSeasons.mockResolvedValue(nsRecord([SEASON]));
    getSeasonSetup.mockResolvedValue(
      nsRecord(
        setupWith({
          lastFromOutside: [
            {
              Id: "i2",
              Files__c: "Campers from CampMinder",
              Source__c: "CampMinder",
              Open__c: JSON.stringify([
                {
                  key: "incoming|camper|c1",
                  title: "Which Maya Cohen is this?"
                }
              ])
            }
          ]
        })
      )
    );
    undoImport.mockResolvedValue({ removed: 1, restored: 0, kept: [] });
    const element = await render();
    const line = q(element, '[data-id="outside-undo"]');
    expect(line.closest('[data-screen="learned"]')).not.toBeNull();
    expect(line.textContent).toContain("Last from CampMinder: Campers");
    expect(q(element, '[data-id="outside-questions"]').textContent).toContain(
      "Which Maya Cohen is this?"
    );
    q(element, 'lightning-button[data-id="undo-outside"]').click();
    await flush();
    // Word walk W4: the button names the action ("Undo Import"), never "OK".
    const asked = await answerAsk(element, true);
    expect(asked.heading).toBe("Undo import of Campers from CampMinder?");
    expect(asked.confirmLabel).toBe("Undo Import");
    await flush();
    expect(undoImport).toHaveBeenCalledWith({ importId: "i2" });
  });

  it("API-6.3: Settings shows a send that failed, in its own sentence", async () => {
    getCamps.mockResolvedValue(nsRecord([CAMP]));
    getSeasons.mockResolvedValue(nsRecord([SEASON]));
    const said =
      "Couldn't send the group schedule for Week 2 to formstack: formstack answered 503 Service Unavailable.";
    getSeasonSetup.mockResolvedValue(
      nsRecord(setupWith({ failedSends: [said] }))
    );
    const element = await render();
    const line = q(element, '[data-id="send-failed"]');
    expect(line.closest('[data-screen="learned"]')).not.toBeNull();
    expect(line.textContent).toContain(said);
  });

  it("offers a changed fixed activity's fixes in Needs a look, and saves the one chosen", async () => {
    getCamps.mockResolvedValue(nsRecord([CAMP]));
    getSeasons.mockResolvedValue(nsRecord([SEASON]));
    getSeasonSetup.mockResolvedValue(
      nsRecord(
        setupWith({
          programs: [
            {
              program: { Id: "p1", Name: "Main", Monday__c: true },
              timeBlocks: [
                { Id: "t1", Name: "Period 1" },
                { Id: "t9", Name: "Snack" },
                { Id: "t2", Name: "Period 2" }
              ],
              divisions: [],
              fixedActivities: [
                {
                  Id: "f1",
                  Name: "Rest",
                  TimeBlock__c: "t1",
                  Length__c: 2,
                  LastTimeBlock__c: "t2"
                }
              ]
            }
          ]
        })
      )
    );
    saveRow.mockResolvedValue({ id: "f1", changed: [] });
    const element = await render();
    await openScreen(element, "fixedActivities");
    const buttons = [
      ...element.shadowRoot.querySelectorAll('[data-id="problem-action"]')
    ];
    expect(buttons.map((b) => b.label)).toEqual([
      "Keep Period 1 – Snack",
      "Stretch to Period 1 – Period 2"
    ]);
    buttons[1].click();
    await flush();
    // CORE-6.31: saved as its row is, with what the item showed.
    expect(sentTo(saveRow)).toContainEqual({
      record: { sobjectType: "FixedActivity__c", Id: "f1", Length__c: 3 },
      seen: { sobjectType: "FixedActivity__c", Id: "f1", Length__c: 2 },
      extras: null
    });
  });

  // CORE-6.31 (architecture review 2026-11-30 #4): the fix saved last write wins, outside the row
  // queue.
  it("CORE-6.44: a Needs a look fix done but not shown, read again, is a saved one: Saved said once", async () => {
    getCamps.mockResolvedValue(nsRecord([CAMP]));
    getSeasons.mockResolvedValue(nsRecord([SEASON]));
    getSeasonSetup.mockResolvedValue(
      nsRecord(
        setupWith({
          programs: [
            {
              program: { Id: "p1", Name: "Main", Monday__c: true },
              timeBlocks: [
                { Id: "t1", Name: "Period 1" },
                { Id: "t9", Name: "Snack" },
                { Id: "t2", Name: "Period 2" }
              ],
              divisions: [],
              fixedActivities: [
                {
                  Id: "f1",
                  Name: "Rest",
                  TimeBlock__c: "t1",
                  Length__c: 2,
                  LastTimeBlock__c: "t2"
                }
              ]
            }
          ]
        })
      )
    );
    saveRow.mockRejectedValueOnce({
      body: {
        message: "Done, but the screen couldn't show it yet. Reload the page.",
        exceptionType: "System.AuraHandledException"
      }
    });
    const element = await render();
    await openScreen(element, "fixedActivities");
    const toasts = [];
    element.addEventListener("lightning__showtoast", (e) => toasts.push(e));
    element.shadowRoot
      .querySelectorAll('[data-id="problem-action"]')[1]
      .click();
    await flush();
    await flush();
    expect(toasts.map((t) => t.detail.title)).toEqual(["Saved."]);
  });

  it("CORE-6.31: a Needs a look fix changed by someone else since saves nothing and says so", async () => {
    getCamps.mockResolvedValue(nsRecord([CAMP]));
    getSeasons.mockResolvedValue(nsRecord([SEASON]));
    getSeasonSetup.mockResolvedValue(
      nsRecord(
        setupWith({
          programs: [
            {
              program: { Id: "p1", Name: "Main", Monday__c: true },
              timeBlocks: [
                { Id: "t1", Name: "Period 1" },
                { Id: "t9", Name: "Snack" },
                { Id: "t2", Name: "Period 2" }
              ],
              divisions: [],
              fixedActivities: [
                {
                  Id: "f1",
                  Name: "Rest",
                  TimeBlock__c: "t1",
                  Length__c: 2,
                  LastTimeBlock__c: "t2"
                }
              ]
            }
          ]
        })
      )
    );
    saveRow.mockResolvedValue(
      nsRecord({ id: null, changed: ["Length__c"], theirs: { Length__c: 1 } })
    );
    const element = await render();
    await openScreen(element, "fixedActivities");
    getSeasonSetup.mockClear();
    element.shadowRoot
      .querySelectorAll('[data-id="problem-action"]')[1]
      .click();
    await flush();
    await flush();
    expect(saveRow).toHaveBeenCalledTimes(1);
    // Read again, so the item shows as it is now; and said.
    expect(getSeasonSetup).toHaveBeenCalled();
    expect(q(element, '[data-id="error"]').textContent).toContain(
      'Changed by someone else since you opened it: "Rest" shows as it is now.'
    );
  });

  describe("Same location?", () => {
    const places = () =>
      nsRecord(
        setupWith({
          locations: [
            { Id: "l1", Name: "Pool", GroupsThatFit__c: 1 },
            { Id: "l2", Name: "pool", GroupsThatFit__c: 2 },
            { Id: "l3", Name: "Gym", GroupsThatFit__c: 3 }
          ],
          activities: [
            { Id: "a1", Name: "Swim", Location__c: "l1" },
            { Id: "a2", Name: "Dive", Location__c: "l1" },
            { Id: "a3", Name: "Laps", Location__c: "l2" }
          ]
        })
      );

    async function asked() {
      getCamps.mockResolvedValue(nsRecord([CAMP]));
      getSeasons.mockResolvedValue(nsRecord([SEASON]));
      getSeasonSetup.mockResolvedValue(places());
      const element = await render();
      await openScreen(element, "locations");
      const locations = q(element, 'c-editable-table[data-id="locations"]');
      expect(locations.mergeLabel).toBe("Same location?");
      locations.dispatchEvent(
        new CustomEvent("merge", { detail: { recordIds: ["l2", "l1"] } })
      );
      await flush();
      return element;
    }

    it("asks about the matching places, with what fits and happens at each", async () => {
      const element = await asked();
      expect(bareRecord(q(element, "c-same-location").places)).toEqual([
        {
          id: "l2",
          name: "pool",
          typeId: null,
          fits: 2,
          activities: 1,
          order: 1
        },
        {
          id: "l1",
          name: "Pool",
          typeId: null,
          fits: 1,
          activities: 2,
          order: 0
        }
      ]);
      // A place deleted meanwhile is left out of the question.
      q(element, 'c-editable-table[data-id="locations"]').dispatchEvent(
        new CustomEvent("merge", { detail: { recordIds: ["l1", "gone"] } })
      );
      await flush();
      expect(
        bareRecord(q(element, "c-same-location").places).map((p) => p.id)
      ).toEqual(["l1"]);
      q(element, 'c-editable-table[data-id="locations"]').dispatchEvent(
        new CustomEvent("merge", { detail: { recordIds: ["l2", "l1"] } })
      );
      await flush();
      const table = q(element, 'c-editable-table[data-id="locations"]');
      table.focusRowOf = jest.fn();
      q(element, "c-same-location").dispatchEvent(new CustomEvent("close"));
      await flush();
      expect(q(element, "c-same-location")).toBeNull();
      expect(table.focusRowOf).toHaveBeenCalledWith("l2");
    });

    // API-1.178: as read_same_locations says, whichever row's button opened it.
    it("starts on the first in the Locations table when the places are alike", async () => {
      getCamps.mockResolvedValue(nsRecord([CAMP]));
      getSeasons.mockResolvedValue(nsRecord([SEASON]));
      getSeasonSetup.mockResolvedValue(
        nsRecord(
          setupWith({
            locations: [
              { Id: "l1", Name: "Pool", GroupsThatFit__c: 2 },
              { Id: "l2", Name: "pool", GroupsThatFit__c: 2 }
            ],
            activities: []
          })
        )
      );
      const element = await render();
      await openScreen(element, "locations");
      q(element, 'c-editable-table[data-id="locations"]').dispatchEvent(
        new CustomEvent("merge", { detail: { recordIds: ["l2", "l1"] } })
      );
      await flush();
      const question = q(element, "c-same-location");
      expect(question.shadowRoot.querySelector('[data-id="keep"]').value).toBe(
        "l1"
      );
    });

    it("Merge keeps the chosen place, then reads the season again", async () => {
      const element = await asked();
      mergeLocations.mockResolvedValueOnce();
      getSeasonSetup.mockClear();
      const toasts = [];
      element.addEventListener("lightning__showtoast", (e) => toasts.push(e));
      const table = q(element, 'c-editable-table[data-id="locations"]');
      table.focusRowOf = jest.fn();
      q(element, "c-same-location").dispatchEvent(
        new CustomEvent("merge", {
          detail: { keepId: "l1", otherIds: ["l2"], groupsThatFit: 2 }
        })
      );
      await flush();
      // CORE-6.32: each place as the question showed it.
      expect(bareRecord(mergeLocations.mock.calls[0][0])).toEqual({
        keepId: "l1",
        groupsThatFit: 2,
        seen: [
          {
            sobjectType: "Location__c",
            Id: "l2",
            Name: "pool",
            LocationType__c: null,
            GroupsThatFit__c: 2
          },
          {
            sobjectType: "Location__c",
            Id: "l1",
            Name: "Pool",
            LocationType__c: null,
            GroupsThatFit__c: 1
          }
        ]
      });
      expect(getSeasonSetup).toHaveBeenCalledTimes(1);
      expect(q(element, "c-same-location")).toBeNull();
      expect(table.focusRowOf).toHaveBeenCalledWith("l1");
      expect(toasts.map((t) => t.detail.title)).toContain(
        'Merged into "Pool".'
      );
    });

    it("a refused merge reads the season again and asks about the places as they are now", async () => {
      const element = await asked();
      // An earlier page message doesn't follow into the question.
      expect(q(element, "c-same-location").error).toBeNull();
      const refusal = '"Pool" fits 1 Bunk at once …';
      mergeLocations.mockRejectedValueOnce({ body: { message: refusal } });
      getSeasonSetup.mockClear();
      const fresh = places();
      fresh.locations[1] = { ...fresh.locations[1], Name: "pool " };
      getSeasonSetup.mockResolvedValue(fresh);
      q(element, "c-same-location").dispatchEvent(
        new CustomEvent("merge", {
          detail: { keepId: "l1", otherIds: ["l2"], groupsThatFit: 1 }
        })
      );
      await flush();
      expect(getSeasonSetup).toHaveBeenCalledTimes(1);
      const question = q(element, "c-same-location");
      // What didn't happen, then why.
      expect(question.error).toBe(refusal);
      expect(bareRecord(question.places).map((p) => p.name)).toEqual([
        "pool ",
        "Pool"
      ]);
      // Shown once, in the question: not also behind it on the page.
      expect(q(element, '[data-id="error"]')).toBeNull();
      // Keep separate: the refusal goes with the question.
      question.dispatchEvent(new CustomEvent("close"));
      await flush();
      expect(element.shadowRoot.textContent).not.toContain(refusal);
    });

    it("if fewer than two of the places are left, the question closes and the page says why", async () => {
      const element = await asked();
      const refusal =
        "That merge could not be completed — someone may have changed these locations. Try again.";
      mergeLocations.mockRejectedValueOnce({ body: { message: refusal } });
      const fresh = places();
      fresh.locations = fresh.locations.filter((l) => l.Id !== "l2");
      getSeasonSetup.mockResolvedValue(fresh);
      q(element, "c-same-location").dispatchEvent(
        new CustomEvent("merge", {
          detail: { keepId: "l1", otherIds: ["l2"], groupsThatFit: 1 }
        })
      );
      await flush();
      expect(q(element, "c-same-location")).toBeNull();
      expect(q(element, '[data-id="error"]').textContent).toContain(refusal);
    });

    it("a second Merge while one is being made sends nothing", async () => {
      const element = await asked();
      let answer;
      mergeLocations.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            answer = resolve;
          })
      );
      const question = q(element, "c-same-location");
      const merge = new CustomEvent("merge", {
        detail: { keepId: "l1", otherIds: ["l2"], groupsThatFit: 2 }
      });
      question.dispatchEvent(merge);
      await flush();
      expect(question.busy).toBe(true);
      question.dispatchEvent(
        new CustomEvent("merge", {
          detail: { keepId: "l1", otherIds: ["l2"], groupsThatFit: 2 }
        })
      );
      expect(mergeLocations).toHaveBeenCalledTimes(1);
      answer();
      await flush();
    });

    it("merged, but the season couldn't be read back: said as done, not as a refusal", async () => {
      const element = await asked();
      mergeLocations.mockResolvedValueOnce();
      getSeasonSetup.mockRejectedValueOnce({ body: { message: "Offline" } });
      q(element, "c-same-location").dispatchEvent(
        new CustomEvent("merge", {
          detail: { keepId: "l1", otherIds: ["l2"], groupsThatFit: 2 }
        })
      );
      await flush();
      expect(q(element, "c-same-location")).toBeNull();
      expect(q(element, '[data-id="error"]').textContent.trim()).toContain(
        "Done, but the screen couldn't show it yet. Reload the page."
      );
    });

    it("a second click on Delete while its question is open asks nothing more", async () => {
      const element = await asked();
      q(element, "c-same-location").dispatchEvent(new CustomEvent("close"));
      await flush();
      const locations = q(element, 'c-editable-table[data-id="locations"]');
      const del = new CustomEvent("delete", {
        detail: { recordId: "l3", name: "Gym" }
      });
      locations.dispatchEvent(del);
      await flush();
      locations.dispatchEvent(
        new CustomEvent("delete", { detail: { recordId: "l3", name: "Gym" } })
      );
      await flush();
      expect(deletePreview).toHaveBeenCalledTimes(1);
      await answerAsk(element, false);
      await flush();
      locations.dispatchEvent(
        new CustomEvent("delete", { detail: { recordId: "l3", name: "Gym" } })
      );
      await flush();
      expect(deletePreview).toHaveBeenCalledTimes(2);
      expect(openQuestion(element)).not.toBeNull();
    });

    it("speaks of locations in the camp's own word", async () => {
      getLabels.mockResolvedValue(
        nsRecord([
          ...LABELS,
          {
            term: "Location",
            singular: "Area",
            plural: "Areas",
            isCustom: true
          }
        ])
      );
      getCamps.mockResolvedValue(nsRecord([CAMP]));
      getSeasons.mockResolvedValue(nsRecord([SEASON]));
      getSeasonSetup.mockResolvedValue({
        ...places(),
        labels: nsRecord([
          ...LABELS,
          {
            term: "Location",
            singular: "Area",
            plural: "Areas",
            isCustom: true
          }
        ])
      });
      const element = await render();
      await openScreen(element, "locations");
      const locations = q(element, 'c-editable-table[data-id="locations"]');
      expect(locations.mergeLabel).toBe("Same Area?");
      locations.dispatchEvent(
        new CustomEvent("merge", { detail: { recordIds: ["l2", "l1"] } })
      );
      await flush();
      expect(q(element, "c-same-location").title).toBe("Same Area?");
    });
  });

  describe("setup forms save as you go", () => {
    async function renderWith(setup = setupWith()) {
      getCamps.mockResolvedValue(nsRecord([CAMP]));
      getSeasons.mockResolvedValue(nsRecord([SEASON]));
      getSeasonSetup.mockResolvedValue(nsRecord(setup));
      return render();
    }
    it("a program row waits for a row of another table being saved, and goes after it", async () => {
      let finishRow;
      saveRow.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishRow = resolve;
          })
      );
      saveRow.mockResolvedValue(nsRecord({ id: "p1", changed: [] }));
      const element = await renderWith();
      q(element, 'c-editable-table[data-id="weeks"]').dispatchEvent(
        new CustomEvent("save", {
          detail: nsRecord(
            rowSave({ record: { sobjectType: "Week__c", Id: "w1", Name: "A" } })
              .detail
          )
        })
      );
      q(element, 'c-editable-table[data-id="programs"]').dispatchEvent(
        new CustomEvent("save", {
          detail: nsRecord(
            rowSave({
              record: { sobjectType: "Program__c", Id: "p1", Friday__c: true }
            }).detail
          )
        })
      );
      await flush();
      expect(saveRow).toHaveBeenCalledTimes(1);
      finishRow(nsRecord({ id: "w1", changed: [] }));
      await flush();
      await flush();
      expect(saveRow).toHaveBeenCalledTimes(2);
      expect(bareRecord(saveRow.mock.calls[1][0].record)).toEqual({
        sobjectType: "Program__c",
        Id: "p1",
        Friday__c: true
      });
      saveRow.mockReset();
    });

    // WEEK-2.7
    it("a program's days saved: the weeks follow in the same save, Programs says so, and Undo puts them back", async () => {
      const moved = [
        {
          weekId: "w1",
          name: "Week 1",
          startDate: "2026-06-29",
          endDate: "2026-07-04",
          wasStart: "2026-06-29",
          wasEnd: "2026-07-03"
        }
      ];
      const element = await renderWith();
      const table = q(element, 'c-editable-table[data-id="programs"]');
      // A name alone moves no week, whatever the answer says.
      saveRow.mockResolvedValue(nsRecord({ id: "p1", changed: [] }));
      table.dispatchEvent(
        new CustomEvent("save", {
          detail: nsRecord(
            rowSave({
              record: { sobjectType: "Program__c", Id: "p1", Name: "A" }
            }).detail
          )
        })
      );
      await flush();
      expect(q(element, '[data-id="weeks-followed"]').textContent.trim()).toBe(
        ""
      );
      // One request: the row save's own answer says how the weeks followed.
      saveRow.mockResolvedValue(
        nsRecord({
          id: "p1",
          changed: [],
          weeksFollowed: { said: "Week 1 now runs Monday to Saturday.", moved }
        })
      );
      table.dispatchEvent(
        new CustomEvent("save", {
          detail: nsRecord(
            rowSave({
              record: { sobjectType: "Program__c", Id: "p1", Saturday__c: true }
            }).detail
          )
        })
      );
      await flush();
      await flush();
      expect(saveRow).toHaveBeenCalledTimes(2);
      const line = q(element, '[data-id="weeks-followed"]');
      expect(line.textContent).toContain("Week 1 now runs Monday to Saturday.");
      q(element, '[data-id="weeks-back"]').click();
      await flush();
      expect(JSON.parse(putWeeksBack.mock.calls[0][0].moved)).toEqual(moved);
      expect(q(element, '[data-id="weeks-followed"]').textContent.trim()).toBe(
        ""
      );
      saveRow.mockReset();
    });

    it("CORE-6.44: a program's days kept with no answer of its own stay done but not shown, though read again: the Done line says to look", async () => {
      const element = await renderWith();
      const table = q(element, 'c-editable-table[data-id="programs"]');
      saveRow.mockRejectedValueOnce({
        body: {
          message:
            "Done, but the screen couldn't show it yet. Reload the page.",
          exceptionType: "System.AuraHandledException"
        }
      });
      const reads = getSeasonSetup.mock.calls.length;
      const { detail, calls } = rowSave({
        record: { sobjectType: "Program__c", Id: "p1", Saturday__c: true }
      });
      table.dispatchEvent(
        new CustomEvent("save", { detail: nsRecord(detail) })
      );
      await flush();
      await flush();
      // Only its own answer says whether weeks moved with the days.
      expect(calls).toEqual(["doneUnshown", "done"]);
      expect(getSeasonSetup.mock.calls.length).toBe(reads + 1);
      expect(q(element, '[data-id="error"]').textContent).toMatch(
        /^Done, but the screen couldn't show it yet\. Reload the page\./
      );
      saveRow.mockReset();
    });

    it("CORE-6.44: a program's days kept with the save's own answer, read again, are a saved one", async () => {
      const element = await renderWith();
      const table = q(element, 'c-editable-table[data-id="programs"]');
      saveRow.mockRejectedValueOnce({
        doneUnshown: true,
        cause: { body: { message: "Disconnected or Canceled" } },
        answer: { id: "p1", changed: [] }
      });
      const { detail, calls } = rowSave({
        record: { sobjectType: "Program__c", Id: "p1", Saturday__c: true }
      });
      table.dispatchEvent(
        new CustomEvent("save", { detail: nsRecord(detail) })
      );
      await flush();
      await flush();
      expect(calls).toEqual(["saved", "done"]);
      expect(q(element, '[data-id="error"]')).toBeNull();
      saveRow.mockReset();
    });

    it("CORE-6.44: a new row done but not shown with the save's own answer, read again, is a saved one with its Id", async () => {
      const element = await renderWith();
      const table = q(element, 'c-editable-table[data-id="programs"]');
      saveRow.mockRejectedValueOnce({
        doneUnshown: true,
        cause: { body: { message: "Disconnected or Canceled" } },
        answer: { id: "p9", changed: [] }
      });
      const { detail, calls } = rowSave({
        record: { sobjectType: "Program__c", Name: "Teens" }
      });
      table.dispatchEvent(
        new CustomEvent("save", { detail: nsRecord(detail) })
      );
      await flush();
      await flush();
      expect(calls).toEqual(["saved", "done"]);
      expect(detail.onSaved.mock.calls[0][0]).toMatchObject({ id: "p9" });
      expect(q(element, '[data-id="error"]')).toBeNull();
      saveRow.mockReset();
    });

    it("CORE-6.44: a new row done but not shown with no answer of its own stays done but not shown, though read again", async () => {
      const element = await renderWith();
      const table = q(element, 'c-editable-table[data-id="programs"]');
      saveRow.mockRejectedValueOnce({
        doneUnshown: true,
        cause: { body: { message: "Disconnected or Canceled" } }
      });
      const reads = getSeasonSetup.mock.calls.length;
      const { detail, calls } = rowSave({
        record: { sobjectType: "Program__c", Name: "Teens" }
      });
      table.dispatchEvent(
        new CustomEvent("save", { detail: nsRecord(detail) })
      );
      await flush();
      await flush();
      expect(calls).toEqual(["doneUnshown", "done"]);
      expect(getSeasonSetup.mock.calls.length).toBe(reads + 1);
      expect(saveRow).toHaveBeenCalledTimes(1);
      expect(q(element, '[data-id="error"]').textContent).toMatch(
        /^Done, but the screen couldn't show it yet\. Reload the page\./
      );
      saveRow.mockReset();
    });

    it("CORE-6.44: a table that breaks on someone else's change, which saved nothing, is never told Done", async () => {
      jest.spyOn(console, "error").mockImplementation(() => {});
      const element = await renderWith();
      const table = q(element, 'c-editable-table[data-id="programs"]');
      saveRow.mockResolvedValueOnce(
        nsRecord({ id: null, changed: ["Name"], theirs: { Name: "Other" } })
      );
      const { detail } = rowSave({
        record: { sobjectType: "Program__c", Id: "p1", Name: "A" }
      });
      detail.onSaved = () => {
        throw new TypeError("broke");
      };
      table.dispatchEvent(
        new CustomEvent("save", { detail: nsRecord(detail) })
      );
      await flush();
      await flush();
      console.error.mockRestore();
      expect(q(element, '[data-id="error"]').textContent).toMatch(
        /^Programs not saved\. Try again\. For support: [A-Z0-9]{3}-[A-Z0-9]{3}\.$/
      );
      saveRow.mockReset();
    });

    it("CORE-6.44: done but not shown whose read fails too keeps the Done line, and nothing is sent again", async () => {
      const element = await renderWith();
      const table = q(element, 'c-editable-table[data-id="programs"]');
      saveRow.mockRejectedValueOnce({
        body: {
          message:
            "Done, but the screen couldn't show it yet. Reload the page.",
          exceptionType: "System.AuraHandledException"
        }
      });
      getSeasonSetup.mockRejectedValueOnce({
        body: { message: "Disconnected or Canceled" }
      });
      jest.spyOn(console, "error").mockImplementation(() => {});
      const { detail, calls } = rowSave({
        record: { sobjectType: "Program__c", Id: "p1", Saturday__c: true }
      });
      table.dispatchEvent(
        new CustomEvent("save", { detail: nsRecord(detail) })
      );
      await flush();
      await flush();
      console.error.mockRestore();
      expect(calls).toEqual(["doneUnshown", "done"]);
      expect(saveRow).toHaveBeenCalledTimes(1);
      expect(q(element, '[data-id="error"]').textContent).toMatch(
        /^Done, but the screen couldn't show it yet\. Reload the page\./
      );
      saveRow.mockReset();
    });

    it("an activity's details open from its row's Details, and Close goes back to that button", async () => {
      const element = await renderWith(
        setupWith({
          activities: [
            { Id: "a1", Name: "Archery" },
            { Id: "a2", Name: "Swim" }
          ]
        })
      );
      await openScreen(element, "activities");
      const table = q(element, 'c-editable-table[data-id="activities"]');
      const details = q(element, "c-activity-details");
      expect(details.openActivityId).toBeNull();
      const swim = table.shadowRoot.querySelector(
        '[data-id="details"][data-row-key="row-a2"]'
      );
      expect(swim.getAttribute("aria-label")).toBe("Swim Details");
      swim.click();
      await flush();
      await flush();
      expect(details.openActivityId).toBe("a2");
      expect(swim.getAttribute("aria-expanded")).toBe("true");
      details.shadowRoot.querySelector('[data-id="close"]').click();
      await flush();
      await flush();
      expect(details.openActivityId).toBeNull();
      expect(swim.getAttribute("aria-expanded")).toBe("false");
      expect(table.shadowRoot.activeElement).toBe(swim);
    });

    it("an activity details field: saved without a toast; a refusal goes back to the form", async () => {
      saveActivityDetails.mockResolvedValueOnce();
      saveActivityDetails.mockRejectedValueOnce({ body: { message: "No." } });
      const element = await renderWith(
        setupWith({ activities: [{ Id: "a1", Name: "Archery" }] })
      );
      const toasts = [];
      element.addEventListener("lightning__showtoast", (e) => toasts.push(e));
      const details = q(element, "c-activity-details");
      const first = { onSaved: jest.fn(), onFailure: jest.fn() };
      const second = { onSaved: jest.fn(), onFailure: jest.fn() };
      const rules = nsRecord({ sobjectType: "Activity__c", Id: "a1" });
      // What the panel saw goes with each save (API-1.103); who only when it changed.
      const seen = () => ({ seen: rules, seenWho: ["g1"] });
      details.dispatchEvent(
        new CustomEvent("save", {
          detail: { rules, whoCanDoIt: ["d1"], seen, ...first }
        })
      );
      details.dispatchEvent(
        new CustomEvent("save", {
          detail: { rules, seen, ...second }
        })
      );
      await flush();
      await flush();
      expect(
        saveActivityDetails.mock.calls.map((c) => [
          c[0].whoCanDoIt,
          c[0].ticket.seenWho
        ])
      ).toEqual([
        [["d1"], ["g1"]],
        [null, ["g1"]]
      ]);
      expect(first.onSaved).toHaveBeenCalled();
      expect(second.onFailure).toHaveBeenCalledWith("No.");
      expect(toasts).toEqual([]);
    });

    it("CORE-6.44: an activity details field done but not shown, read again, is a saved one: heard once, no toast", async () => {
      saveActivityDetails.mockRejectedValueOnce({
        body: {
          message:
            "Done, but the screen couldn't show it yet. Reload the page.",
          exceptionType: "System.AuraHandledException"
        }
      });
      const element = await renderWith(
        setupWith({ activities: [{ Id: "a1", Name: "Archery" }] })
      );
      const toasts = [];
      element.addEventListener("lightning__showtoast", (e) => toasts.push(e));
      const first = { onSaved: jest.fn(), onFailure: jest.fn() };
      const rules = nsRecord({ sobjectType: "Activity__c", Id: "a1" });
      q(element, "c-activity-details").dispatchEvent(
        new CustomEvent("save", {
          detail: {
            rules,
            seen: () => ({ seen: rules, seenWho: ["g1"] }),
            ...first
          }
        })
      );
      await flush();
      await flush();
      expect(first.onSaved).toHaveBeenCalledTimes(1);
      expect(first.onFailure).not.toHaveBeenCalled();
      expect(toasts).toEqual([]);
    });

    // ADR 0031 piece A: When it runs goes to its own save, the whole list with what was seen.
    it("a box of When it runs unticked goes to saveWhenItRuns, the whole list and what was seen", async () => {
      saveWhenItRuns.mockResolvedValue({ id: "a1" });
      const element = await renderWith(
        setupWith({
          activities: [{ Id: "a1", Name: "Archery" }]
        })
      );
      await openScreen(element, "activities");
      const details = q(element, "c-activity-details");
      await details.open("a1");
      await flush();
      const box = details.shadowRoot.querySelector('[data-box="t1|Monday"]');
      box.checked = false;
      box.dispatchEvent(new CustomEvent("change"));
      await flush();
      await flush();
      expect(sentTo(saveWhenItRuns)).toEqual([
        { activityId: "a1", offTimes: ["t1|Monday"], seen: [] }
      ]);
      expect(saveActivityDetails).not.toHaveBeenCalled();
      saveWhenItRuns.mockReset();
    });

    // ADR 0031 piece B: Who leads it goes to its own save, the whole list with what was seen.
    it("a leader ticked goes to saveWhoLeadsIt, the whole list and what was seen", async () => {
      saveWhoLeadsIt.mockResolvedValue({ id: "a1" });
      const element = await renderWith(
        setupWith({
          staff: [{ Id: "s1", Name: "Dana" }],
          activities: [{ Id: "a1", Name: "Archery" }]
        })
      );
      await openScreen(element, "activities");
      const details = q(element, "c-activity-details");
      await details.open("a1");
      await flush();
      details.shadowRoot
        .querySelector('[data-id="who-leads-it"]')
        .dispatchEvent(
          new CustomEvent("change", { detail: { value: ["s1"] } })
        );
      await flush();
      await flush();
      expect(sentTo(saveWhoLeadsIt)).toEqual([
        { activityId: "a1", leaders: ["s1"], seen: [] }
      ]);
      expect(saveActivityDetails).not.toHaveBeenCalled();
      expect(saveWhenItRuns).not.toHaveBeenCalled();
      saveWhoLeadsIt.mockReset();
    });

    // Live bug: "Same division" on an activity for everyone was refused as "Who can do it wasn't
    // saved". Only the rule goes, with what was seen in it; who is null (Lightning hands Apex
    // that null as an empty list, and ActivitiesController reads it as who left out).
    it("Same division alone: only that rule and what was seen go; saved, and Close asks nothing", async () => {
      saveActivityDetails.mockResolvedValue({ id: "a1" });
      const element = await renderWith(
        setupWith({
          activities: [
            { Id: "a1", Name: "Archery", SameDivisionOnly__c: false }
          ]
        })
      );
      await openScreen(element, "activities");
      const details = q(element, "c-activity-details");
      await details.open("a1");
      await flush();
      const together = details.shadowRoot.querySelector(
        '[data-field="sameDivision"]'
      );
      together.value = "same";
      together.dispatchEvent(
        new CustomEvent("change", { detail: { value: "same" } })
      );
      await flush();
      await flush();
      expect(sentTo(saveActivityDetails)).toEqual([
        {
          rules: {
            sobjectType: "Activity__c",
            Id: "a1",
            SameDivisionOnly__c: true
          },
          whoCanDoIt: null,
          ticket: {
            seen: {
              sobjectType: "Activity__c",
              Id: "a1",
              Name: "Archery",
              SameDivisionOnly__c: false
            },
            seenWho: null
          }
        }
      ]);
      expect(q(element, '[data-id="error"]')?.textContent || "").not.toContain(
        "wasn't saved"
      );
      details.shadowRoot.querySelector('[data-id="close"]').click();
      await flush();
      await flush();
      expect(openQuestion(element)).toBeFalsy();
      expect(details.openActivityId).toBeNull();
      saveActivityDetails.mockReset();
    });

    it("camp words saved: words read again, no toast, and the director stays on the screen they went to", async () => {
      const element = await renderWith();
      const toasts = [];
      element.addEventListener("lightning__showtoast", (e) => toasts.push(e));
      await openScreen(element, "groups");
      const calls = getLabels.mock.calls.length;
      q(element, "c-camp-labels").dispatchEvent(new CustomEvent("saved"));
      await flush();
      expect(getLabels.mock.calls.length).toBeGreaterThan(calls);
      expect(shownScreens(element)).toEqual(["groups"]);
      expect(toasts).toEqual([]);
    });

    it("camp words saved as the director clicks New season or Copy this season: that form stays open", async () => {
      const element = await renderWith();
      await openScreen(element, "campWords");
      const words = q(element, "c-camp-labels");
      // Leaving the box starts the save; the click lands before it answers.
      await seasonAction(element, "New Season");
      await flush();
      words.dispatchEvent(new CustomEvent("saved"));
      await flush();
      expect(
        q(element, 'lightning-input[data-form="new-season"]')
      ).not.toBeNull();
      expect(shownScreens(element)).toEqual([]);

      button(element, "Cancel").click();
      await flush();
      await seasonAction(element, "Copy This Season");
      await flush();
      words.dispatchEvent(new CustomEvent("saved"));
      await flush();
      expect(q(element, "c-copy-season")).not.toBeNull();
      expect(shownScreens(element)).toEqual([]);
    });

    it("camp words refused: under the box only while camp words shows, and at the top once it doesn't", async () => {
      const element = await renderWith();
      await openScreen(element, "campWords");
      const words = q(element, "c-camp-labels");
      const refused = new CustomEvent("failed", {
        detail: {
          message: "No."
        }
      });
      words.dispatchEvent(refused);
      await flush();
      expect(q(element, '[data-id="error"]')).toBeNull();

      // The director clicked "Activities →" as they left the box; the refusal comes after.
      q(
        element,
        '[data-screen="campWords"] lightning-button[data-id="next"]'
      ).click();
      await flush();
      words.dispatchEvent(
        new CustomEvent("failed", {
          detail: {
            message: "No."
          }
        })
      );
      await flush();
      expect(shownScreens(element)).toEqual(["activities"]);
      expect(q(element, '[data-id="error"]').textContent).toContain("No.");
    });

    it("a form field refused after the director went on to the next screen: said at the top too", async () => {
      let refuse;
      saveActivityDetails.mockImplementation(
        () =>
          new Promise((resolve, reject) => {
            refuse = reject;
          })
      );
      const element = await renderWith(
        setupWith({ activities: [{ Id: "a1", Name: "Archery" }] })
      );
      await openScreen(element, "activities");
      const onFailure = jest.fn();
      // Leaving the last field sends it; the click on "Fixed Activities →" opens the next screen.
      q(element, "c-activity-details").dispatchEvent(
        new CustomEvent("save", {
          detail: {
            rules: nsRecord({ sobjectType: "Activity__c", Id: "a1" }),
            whoCanDoIt: [],
            seen: () => ({
              seen: nsRecord({ sobjectType: "Activity__c", Id: "a1" }),
              seenWho: []
            }),
            onSaved: jest.fn(),
            onFailure
          }
        })
      );
      q(
        element,
        '[data-screen="activities"] lightning-button[data-id="next"]'
      ).click();
      await flush();
      refuse({ body: { message: "Pick the day for the early-week count." } });
      await flush();
      const message = "Pick the day for the early-week count.";
      expect(onFailure).toHaveBeenCalledWith(message);
      expect(shownScreens(element)).toEqual(["fixedActivities"]);
      expect(q(element, '[data-id="error"]').textContent).toContain(message);
    });
    it("an activity's details refused after the director picked another activity: said at the top", async () => {
      let refuse;
      saveActivityDetails.mockImplementation(
        () =>
          new Promise((resolve, reject) => {
            refuse = reject;
          })
      );
      const element = await renderWith(
        setupWith({ activities: [{ Id: "a1", Name: "Archery" }] })
      );
      await openScreen(element, "activities");
      const onFailure = jest.fn();
      q(element, "c-activity-details").dispatchEvent(
        new CustomEvent("save", {
          detail: {
            rules: nsRecord({ sobjectType: "Activity__c", Id: "a1" }),
            whoCanDoIt: [],
            seen: () => ({
              seen: nsRecord({ sobjectType: "Activity__c", Id: "a1" }),
              seenWho: []
            }),
            onSaved: jest.fn(),
            onFailure,
            // The form shows another activity now.
            shown: () => false
          }
        })
      );
      await flush();
      refuse({ body: { message: "Pick the day for the early-week count." } });
      await flush();
      const message = "Pick the day for the early-week count.";
      expect(onFailure).toHaveBeenCalledWith(message);
      expect(shownScreens(element)).toEqual(["activities"]);
      expect(q(element, '[data-id="error"]').textContent).toContain(message);
    });
  });

  describe("each setup screen ends with the next one", () => {
    const nextOn = (element, screen) =>
      q(element, `[data-screen="${screen}"] lightning-button[data-id="next"]`);

    it("in menu order, in camp words, with none after the last", async () => {
      getCamps.mockResolvedValue(nsRecord([CAMP]));
      getSeasons.mockResolvedValue(nsRecord([SEASON]));
      getSeasonSetup.mockResolvedValue(nsRecord(setupWith()));
      const element = await render();
      const chain = [
        "weeks",
        "programs",
        "divisions",
        "groups",
        "timeBlocks",
        "locations",
        "staff",
        "campWords",
        "activities",
        "fixedActivities",
        "recurringActivities",
        "specialEvents",
        "electives"
      ].map((screen) => {
        const next = nextOn(element, screen);
        return [screen, next ? next.label : null];
      });
      expect(chain).toEqual([
        ["weeks", "Programs →"],
        ["programs", "Divisions →"],
        ["divisions", "Bunks →"],
        ["groups", "Time Blocks →"],
        ["timeBlocks", "Locations →"],
        ["locations", "Staff Members →"],
        ["staff", "Camp Words →"],
        ["campWords", "Activities →"],
        ["activities", "Fixed Activities →"],
        ["fixedActivities", "Recurring Activities →"],
        ["recurringActivities", "Special Events →"],
        // Electives follow Special events since slice E11 (ADR 0018 choice 59).
        ["specialEvents", "Electives →"],
        // The last setup screen: Generated Schedule and Manual Build are equal, so neither is
        // picked.
        ["electives", null]
      ]);
      expect(nextOn(element, "roots")).toBeNull();
      expect(nextOn(element, "schedules")).toBeNull();
      expect(nextOn(element, "weeks").variant).toBe("brand");
    });

    it("opens the next screen and puts the cursor on its heading", async () => {
      getCamps.mockResolvedValue(nsRecord([CAMP]));
      getSeasons.mockResolvedValue(nsRecord([SEASON]));
      getSeasonSetup.mockResolvedValue(nsRecord(setupWith()));
      const element = await render();
      await openScreen(element, "weeks");
      nextOn(element, "weeks").click();
      await flush();
      expect(shownScreens(element)).toEqual(["programs"]);
      expect(q(element, "c-menu").current).toBe("programs");
      const heading = q(element, '[data-screen="programs"] [data-heading]');
      expect(element.shadowRoot.activeElement).toBe(heading);
      expect(heading.getAttribute("tabindex")).toBe("-1");

      await openScreen(element, "locations");
      nextOn(element, "locations").click();
      await flush();
      expect(shownScreens(element)).toEqual(["staff"]);
      expect(element.shadowRoot.activeElement).toBe(
        q(element, '[data-screen="staff"] [data-heading]')
      );
      // Staff's next is Camp words, whose heading is inside its own component.
      nextOn(element, "staff").click();
      await flush();
      expect(shownScreens(element)).toEqual(["campWords"]);
      const words = q(element, "c-camp-labels");
      expect(words.shadowRoot.activeElement).toBe(
        words.shadowRoot.querySelector("[data-heading]")
      );
    });

    it("before the first season, camp words has no next (nothing else opens yet)", async () => {
      getCamps.mockResolvedValue(nsRecord([CAMP]));
      getSeasons.mockResolvedValue(nsRecord([]));
      const element = await render();
      await openScreen(element, "campWords");
      expect(nextOn(element, "campWords")).toBeNull();
    });
  });

  describe("the menu", () => {
    it("lands on Roots and shows one screen at a time", async () => {
      getCamps.mockResolvedValue(nsRecord([CAMP]));
      getSeasons.mockResolvedValue(nsRecord([SEASON]));
      getSeasonSetup.mockResolvedValue(nsRecord(setupWith()));
      const element = await render();
      expect(shownScreens(element)).toEqual(["roots"]);
      const screens = [
        "weeks",
        "programs",
        "divisions",
        "groups",
        "timeBlocks",
        "locations",
        "staff",
        "campWords",
        "activities",
        "fixedActivities",
        "recurringActivities",
        "schedules",
        "roots"
      ];
      // One after another, as a director clicks down the menu.
      await screens.reduce(
        (done, screen) =>
          done.then(async () => {
            await openScreen(element, screen);
            expect(shownScreens(element)).toEqual([screen]);
            expect(q(element, "c-menu").current).toBe(screen);
          }),
        Promise.resolve()
      );
    });

    it("uses the camp's words, every screen open with a season", async () => {
      getCamps.mockResolvedValue(nsRecord([CAMP]));
      getSeasons.mockResolvedValue(nsRecord([SEASON]));
      getSeasonSetup.mockResolvedValue(nsRecord(setupWith()));
      const element = await render();
      const items = q(element, "c-menu").sections.flatMap((section) =>
        section.items.map((item) => [item.label, item.disabled])
      );
      expect(items).toContainEqual(["Bunks", false]);
      expect(items).toContainEqual(["Fixed Activities", false]);
      expect(items).toContainEqual(["Recurring Activities", false]);
      expect(items).toContainEqual(["Special Events", false]);
      expect(items).toContainEqual(["Saved Versions", false]);
    });

    it("opens the screen a Roots card or attention item points to", async () => {
      getCamps.mockResolvedValue(nsRecord([CAMP]));
      getSeasons.mockResolvedValue(nsRecord([SEASON]));
      getSeasonSetup.mockResolvedValue(nsRecord(setupWith()));
      const element = await render();
      q(element, "c-roots").dispatchEvent(
        new CustomEvent("navigate", { detail: { screen: "groups" } })
      );
      await flush();
      expect(shownScreens(element)).toEqual(["groups"]);
    });

    it("keeps unsaved typing when the director goes to another screen and back", async () => {
      getCamps.mockResolvedValue(nsRecord([CAMP]));
      getSeasons.mockResolvedValue(nsRecord([SEASON]));
      getSeasonSetup.mockResolvedValue(nsRecord(setupWith()));
      const element = await render();
      await openScreen(element, "weeks");
      const weeks = q(element, 'c-editable-table[data-id="weeks"]');
      const name = weeks.shadowRoot.querySelector(
        'lightning-input[data-field="Name"]'
      );
      name.value = "First week";
      name.dispatchEvent(
        new CustomEvent("change", { detail: { value: "First week" } })
      );
      await flush();
      await openScreen(element, "groups");
      await openScreen(element, "weeks");
      expect(
        q(
          element,
          'c-editable-table[data-id="weeks"]'
        ).shadowRoot.querySelector('lightning-input[data-field="Name"]').value
      ).toBe("First week");
    });

    it("opens what Shoresh has learned for the camp, before any season", async () => {
      getCamps.mockResolvedValue(nsRecord([CAMP]));
      getSeasons.mockResolvedValue(nsRecord([]));
      const element = await render();
      const learned = q(element, "c-learned");
      expect(learned.active).toBe(false);
      await openScreen(element, "learned");
      expect(shownScreens(element)).toEqual(["learned"]);
      expect(learned.active).toBe(true);
      expect(learned.campId).toBe(CAMP.Id);
    });

    // MEMO-4.4: the screen's names are the open season's, so the server checks against the same.
    it("gives what Shoresh has learned the season it has open", async () => {
      getCamps.mockResolvedValue(nsRecord([CAMP]));
      getSeasons.mockResolvedValue(nsRecord([SEASON]));
      const element = await render();
      await flush();
      expect(q(element, "c-learned").seasonId).toBe(SEASON.Id);
    });

    it("Settings takes the cursor on its heading, opened or chosen again (Connect your AI comes first)", async () => {
      getCamps.mockResolvedValue(nsRecord([CAMP]));
      getSeasons.mockResolvedValue(nsRecord([]));
      const element = await render();
      const learned = q(element, "c-learned");
      learned.focusHeading = jest.fn();
      await openScreen(element, "learned");
      expect(learned.focusHeading).toHaveBeenCalledTimes(1);
      await openScreen(element, "learned");
      expect(learned.focusHeading).toHaveBeenCalledTimes(2);
    });

    it("before the first season, only camp words and what Shoresh has learned open", async () => {
      getCamps.mockResolvedValue(nsRecord([CAMP]));
      getSeasons.mockResolvedValue(nsRecord([]));
      const element = await render();
      expect(element.shadowRoot.textContent).toContain("Start a New Season");
      const menu = q(element, "c-menu");
      const open = menu.sections
        .flatMap((section) => section.items)
        .filter((item) => !item.disabled)
        .map((item) => item.key);
      expect(open).toEqual(["campWords", "learned"]);
      await openScreen(element, "campWords");
      expect(shownScreens(element)).toEqual(["campWords"]);
      expect(element.shadowRoot.textContent).not.toContain(
        "Start a New Season"
      );
      await seasonAction(element, "New Season");
      await flush();
      expect(element.shadowRoot.textContent).toContain("Start a New Season");
    });
  });

  describe("rules Shoresh guessed, marked for a look (ADR 0006 §21)", () => {
    const GUESSED = {
      activities: [
        {
          Id: "a1",
          Name: "Archery",
          TimesPerWeekMin__c: 2,
          TimesPerWeekMax__c: 3,
          Eligibilities__r: []
        }
      ],
      locations: [{ Id: "l1", Name: "Pool", GroupsThatFit__c: 2 }],
      programs: [
        {
          program: { Id: "p1", Name: "Main", Monday__c: true },
          timeBlocks: [{ Id: "t1", Name: "Period 1" }],
          divisions: [
            {
              division: { Id: "d1", Name: "Juniors" },
              groups: [
                { Id: "g1", Name: "Cedar" },
                { Id: "g2", Name: "Birch" }
              ]
            }
          ]
        }
      ],
      guesses: [
        { recordId: "a1", field: "often" },
        { recordId: "a1", field: "who" },
        { recordId: "l1", field: "fits" },
        { recordId: "g1", field: "division", value: "Juniors" }
      ]
    };
    async function renderWith(overrides = {}) {
      getCamps.mockResolvedValue(nsRecord([CAMP]));
      getSeasons.mockResolvedValue(nsRecord([SEASON]));
      getSeasonSetup.mockResolvedValue(
        nsRecord(setupWith({ ...GUESSED, ...overrides }))
      );
      return render();
    }
    const table = (element, id) =>
      q(element, `c-editable-table[data-id="${id}"]`);

    it("each table gets its marks, on the guessed cell, in the camp's words", async () => {
      const element = await renderWith();
      const activities = table(element, "activities").guesses;
      expect(activities.a1).toEqual({
        [nsName("TimesPerWeekMin__c")]: {
          field: "often",
          words: "Guessed from your file",
          name: "Times per week for Archery: guessed from your file"
        },
        whoCanDoIt: {
          field: "who",
          words: "Guessed from your file",
          name: "Who for Archery: guessed from your file"
        }
      });
      expect(
        table(element, "locations").guesses.l1[nsName("GroupsThatFit__c")]
      ).toEqual(expect.objectContaining({ field: "fits" }));
      // Why a bunk is in its unit: only the one whose unit came from its file's name.
      const groups = q(element, '[data-screen="groups"] c-program').guesses;
      expect(groups.g1).toEqual({
        Name: {
          field: "division",
          words: "Juniors guessed from the file name",
          name: "Cedar: Juniors guessed from the file name"
        }
      });
      expect(groups.g2).toBeUndefined();
    });

    it("nothing guessed, nothing marked", async () => {
      const element = await renderWith({ guesses: [] });
      expect(table(element, "activities").guesses).toEqual({});
    });

    it("Looks right: the camp forgets it, the season is read again, then the table is told", async () => {
      confirmGuess.mockResolvedValue(undefined);
      const element = await renderWith();
      const order = [];
      getSeasonSetup.mockImplementation(() => {
        order.push("reload");
        return Promise.resolve(
          nsRecord(setupWith({ ...GUESSED, guesses: [] }))
        );
      });
      table(element, "activities").dispatchEvent(
        new CustomEvent("confirmguess", {
          detail: {
            recordId: "a1",
            field: "often",
            onDone: () => order.push("table told")
          }
        })
      );
      await flush();
      await flush();
      await flush();
      expect(confirmGuess).toHaveBeenCalledWith({
        recordId: "a1",
        field: "often"
      });
      expect(order).toEqual(["reload", "table told"]);
      expect(table(element, "activities").guesses).toEqual({});
    });

    it("a refusal says so and changes nothing", async () => {
      confirmGuess.mockRejectedValue({ body: { message: "Not found." } });
      const element = await renderWith();
      const onDone = jest.fn();
      table(element, "locations").dispatchEvent(
        new CustomEvent("confirmguess", {
          detail: { recordId: "l1", field: "fits", onDone }
        })
      );
      await flush();
      await flush();
      expect(onDone).not.toHaveBeenCalled();
      expect(element.shadowRoot.textContent).toContain("Not found.");
    });
  });
  // ADR 0014 choice 11 (design-research special-r1 special-events.html, decision 47).
  describe("Special events", () => {
    const SPECIAL = {
      specialDays: [
        { Id: "sd1", Name: "Color War", Notes__c: "Teams at breakfast" },
        { Id: "sd2", Name: "Rainy Day" }
      ],
      specialEvents: [
        { Id: "se1", Name: "Carnival", Location__c: "l1" },
        { Id: "se2", Name: "Fire Truck Visit" }
      ],
      briefs: [
        {
          itemId: "sd1",
          planned: true,
          rows: 2,
          periods: [
            {
              name: "Period 1",
              startTime: "09:00",
              endTime: "09:45",
              items: []
            },
            {
              name: "Lunch",
              startTime: "12:00",
              endTime: "12:45",
              items: ["Lunch break"]
            }
          ],
          days: [{ weekId: "w2", day: "Thursday" }]
        },
        { itemId: "sd2", planned: false, rows: 0, periods: [], days: [] },
        {
          itemId: "se1",
          planned: false,
          rows: 0,
          periods: [],
          days: [
            { weekId: "w1", day: "Tuesday" },
            { weekId: "w2", day: "Tuesday" }
          ]
        },
        { itemId: "se2", planned: false, rows: 0, periods: [], days: [] }
      ]
    };
    const WEEKS = [
      { Id: "w1", Name: "Week 1", StartDate__c: "2026-06-29" },
      { Id: "w2", Name: "Week 2", StartDate__c: "2026-07-06" }
    ];
    async function renderSpecial(special = SPECIAL) {
      getCamps.mockResolvedValue(nsRecord([CAMP]));
      getSeasons.mockResolvedValue(nsRecord([SEASON]));
      getSeasonSetup.mockResolvedValue(
        nsRecord(
          setupWith({
            weeks: WEEKS,
            locations: [{ Id: "l1", Name: "Main field" }],
            special
          })
        )
      );
      const element = await render();
      await openScreen(element, "specialEvents");
      return element;
    }
    const list = (element, kind) =>
      q(element, `c-editable-table[data-id="special-${kind}"]`);
    const readonly = (table, column) =>
      [
        ...table.shadowRoot.querySelectorAll(
          `[data-id="readonly"][data-column="${column}"]`
        )
      ].map((cell) => cell.textContent);

    it("SPECIAL-2.3: the rail has Import a list and Download this list; the import takes the rail's place, then the lists'", async () => {
      const element = await renderSpecial();
      const screen = q(element, '[data-screen="specialEvents"]');
      const importer = screen.querySelector(
        '[data-id="setup-rail"] c-list-import'
      );
      expect([importer.variant, importer.screenKey]).toEqual([
        "rail",
        "specialEvents"
      ]);
      const tell = async (detail) => {
        importer.dispatchEvent(new CustomEvent("listopen", { detail }));
        await flush();
      };
      await tell({ open: true, review: false });
      expect(screen.className).toContain("screen_importing");
      await tell({ open: true, review: true });
      expect(screen.className).toContain("screen_import-review");
      await tell({ open: false, review: false });
      expect(screen.className).not.toContain("screen_importing");
    });

    it("opens from the menu: one list of special days and events, counted on the rail", async () => {
      const element = await renderSpecial();
      expect(shownScreens(element)).toEqual(["specialEvents"]);
      const counted = (id) =>
        q(element, `[data-screen="specialEvents"] [data-id="${id}"]`)
          .textContent.replace(/\s+/g, " ")
          .trim();
      expect(counted("count")).toBe("2 special days");
      expect(counted("count-events")).toBe("2 events");
      const days = list(element, "days");
      const events = list(element, "events");
      expect(days.heading).toBe("Special Days");
      expect(days.showColumns).toBe(true);
      expect(events.heading).toBe("Events");
      expect(events.showColumns).toBe(false);
      expect(days.objectApiName).toBe(nsName("SpecialDay__c"));
      expect(events.objectApiName).toBe(nsName("SpecialEvent__c"));
      expect(days.addLabel).toBe("Add Special Day");
      expect(events.addLabel).toBe("Add Event");
      expect(days.columns.map((c) => c.label)).toEqual([
        "Name",
        "Where",
        "Schedule",
        "Placed on",
        "Notes"
      ]);
      expect(events.columns.map((c) => c.label)).toEqual(
        days.columns.map((c) => c.label)
      );
      // The two lists line up: the same widths, column by column.
      expect(events.columns.map((c) => c.width)).toEqual(
        days.columns.map((c) => c.width)
      );
      // Worked out: where (the whole camp), its time blocks, the days it is on; quiet when none.
      // The blank row has nothing worked out yet.
      expect(readonly(days, "where")).toEqual([
        "Whole camp",
        "Whole camp",
        "Whole camp"
      ]);
      expect(readonly(days, "schedule")).toEqual([
        "2 time blocks",
        "No schedule yet",
        ""
      ]);
      expect(readonly(days, "placedOn")).toEqual([
        "Week 2 · Thu",
        "Not placed",
        ""
      ]);
      expect(readonly(events, "schedule")).toEqual([
        "No schedule yet",
        "No schedule yet",
        ""
      ]);
      expect(readonly(events, "placedOn")).toEqual([
        "Week 1 · Tue, Week 2 · Tue",
        "Not placed",
        ""
      ]);
      const event = events.columns.find((c) => c.label === "Where");
      expect(event.type).toBe("picklist");
      expect(event.options).toEqual([
        { label: "—", value: "" },
        { label: "Main field", value: "l1" }
      ]);
      // axe looks at this screen once, with an item's details open (below): a second whole-page
      // check takes CI's shared runners past the test's time.
    });

    it("a camp's own word for events is used; the default is shortened to Event", async () => {
      getLabels.mockResolvedValue(
        nsRecord([
          ...LABELS,
          {
            term: "SpecialEvent",
            singular: "Happening",
            plural: "Happenings",
            isCustom: true
          }
        ])
      );
      getCamps.mockResolvedValue(nsRecord([CAMP]));
      getSeasons.mockResolvedValue(nsRecord([SEASON]));
      getSeasonSetup.mockResolvedValue(
        nsRecord(
          setupWith({
            weeks: WEEKS,
            special: SPECIAL,
            labels: [
              ...LABELS,
              {
                term: "SpecialEvent",
                singular: "Happening",
                plural: "Happenings",
                isCustom: true
              }
            ]
          })
        )
      );
      const element = await render();
      await openScreen(element, "specialEvents");
      expect(list(element, "events").heading).toBe("Happenings");
      expect(list(element, "events").addLabel).toBe("Add Happening");
    });

    it("a new row starts in the season; a special day added says what it started from", async () => {
      const element = await renderSpecial();
      const days = list(element, "days");
      expect(bareRecord(days.newRowDefaults)).toEqual({ Season__c: "s1" });
      expect(bareRecord(list(element, "events").newRowDefaults)).toEqual({
        Season__c: "s1"
      });
      saveRow.mockResolvedValue(
        nsRecord({
          id: "sd3",
          changed: [],
          seeded: {
            program: "Main",
            timeBlocks: 7,
            broughtIn: ["Lunch", "Rest hour"],
            notEveryDay: ["Swim"],
            notEveryWeek: [],
            otherTimes: [],
            slotTaken: ["Flag · Bunk 3"]
          }
        })
      );
      const onSaved = jest.fn();
      days.dispatchEvent(
        new CustomEvent("save", {
          detail: {
            record: nsRecord({
              sobjectType: "SpecialDay__c",
              Name: "Visiting Day",
              Season__c: "s1",
              SortOrder__c: 3
            }),
            seen: null,
            seenWho: null,
            extras: { weeksOff: [], weeksBackOn: [] },
            onSaved,
            onFailure: jest.fn(),
            onDone: jest.fn()
          }
        })
      );
      await flush();
      await flush();
      expect(sentTo(saveRow)[0].record).toEqual({
        sobjectType: "SpecialDay__c",
        Name: "Visiting Day",
        Season__c: "s1",
        SortOrder__c: 3
      });
      expect(onSaved).toHaveBeenCalled();
      const note = q(element, '[data-id="seeded-note"]');
      expect(note.getAttribute("role")).toBe("status");
      expect(note.textContent).toBe(
        "Not copied, since they don't run every day: Swim. " +
          "Not copied, since the time was already taken: Flag · Bunk 3."
      );
    });

    it("an item's details open beside the list from its chevron, and Close goes back to it", async () => {
      const element = await renderSpecial();
      const events = list(element, "events");
      const details = q(element, "c-special-details");
      expect(details.openItemId).toBeNull();
      const carnival = events.shadowRoot.querySelector(
        '[data-id="details"][data-row-key="row-se1"]'
      );
      expect(carnival.getAttribute("aria-label")).toBe("Carnival Details");
      carnival.click();
      await flush();
      expect(details.openItemId).toBe("se1");
      expect(carnival.getAttribute("aria-expanded")).toBe("true");
      expect(
        details.shadowRoot.querySelector('[data-id="where"]').textContent
      ).toBe("Main field");
      // The open details, checked on their own: the whole page (Roots' table and every screen)
      // is checked elsewhere, and axe over all of it outruns CI's time limit.
      await expect(details).toBeAccessible();
      details.shadowRoot.querySelector('[data-id="close"]').click();
      await flush();
      expect(details.openItemId).toBeNull();
      expect(carnival.getAttribute("aria-expanded")).toBe("false");
      expect(events.shadowRoot.activeElement).toBe(carnival);
    });

    it("Open schedule opens the item's schedule in the list's place; back finds the list as it was", async () => {
      const element = await renderSpecial();
      openPlan.mockResolvedValue({
        itemId: "se1",
        kind: "SpecialEvent",
        name: "Carnival",
        revision: null,
        schedule: {
          schedule: { id: "se1", name: "Carnival" },
          days: [
            {
              dateValue: "2000-01-03",
              blocks: [],
              groups: [],
              items: [],
              rows: [],
              locks: []
            }
          ]
        },
        activities: []
      });
      list(element, "events")
        .shadowRoot.querySelector('[data-id="details"][data-row-key="row-se1"]')
        .click();
      await flush();
      const details = q(element, "c-special-details");
      details.shadowRoot.querySelector('[data-id="open-schedule"]').click();
      await flush();
      const schedule = q(element, "c-special-schedule");
      expect(schedule.itemId).toBe("se1");
      expect(openPlan).toHaveBeenCalledWith({ itemId: "se1" });
      expect(q(element, '[data-id="special-list"]').className).toBe(
        "slds-hide"
      );
      // Something saved inside: the season is read again on the way back, for the list's counts.
      const reads = getSeasonSetup.mock.calls.length;
      schedule.dispatchEvent(new CustomEvent("changed"));
      schedule.dispatchEvent(
        new CustomEvent("close", { detail: { itemId: "se1" } })
      );
      await flush();
      expect(q(element, "c-special-schedule")).toBeNull();
      expect(q(element, '[data-id="special-list"]').className).toBe("");
      expect(details.openItemId).toBe("se1");
      expect(details.shadowRoot.activeElement).toBe(
        details.shadowRoot.querySelector('[data-id="open-schedule"]')
      );
      expect(getSeasonSetup.mock.calls.length).toBe(reads + 1);
    });

    it("CORE-6.40: a change still saving when its schedule was closed is told if it fails, and reads the season again if it saves", async () => {
      const element = await renderSpecial();
      openPlan.mockReturnValue(new Promise(() => {}));
      list(element, "events")
        .shadowRoot.querySelector('[data-id="details"][data-row-key="row-se1"]')
        .click();
      await flush();
      q(element, "c-special-details")
        .shadowRoot.querySelector('[data-id="open-schedule"]')
        .click();
      await flush();
      const schedule = q(element, "c-special-schedule");
      schedule.dispatchEvent(
        new CustomEvent("close", { detail: { itemId: "se1" } })
      );
      await flush();
      expect(schedule.isConnected).toBe(false);
      const reads = getSeasonSetup.mock.calls.length;
      schedule.dispatchEvent(new CustomEvent("changed"));
      await flush();
      expect(getSeasonSetup.mock.calls.length).toBe(reads + 1);
      const problems = [
        "In Carnival: Your change wasn't saved: Swim.",
        "In Carnival: That wasn't saved. Two periods overlap."
      ];
      problems.forEach((message) =>
        schedule.dispatchEvent(
          new CustomEvent("leftproblem", { detail: { message } })
        )
      );
      await flush();
      const said = () =>
        [...element.shadowRoot.querySelectorAll('[data-id="error"] p')].map(
          (line) => line.textContent.trim()
        );
      expect(said()).toEqual(problems);
      // What is done next takes neither away; closing the message does.
      await openScreen(element, "roots");
      expect(said()).toEqual(problems);
      q(element, '[data-id="error-close"]').click();
      await flush();
      expect(said()).toEqual([]);
      expect(q(element, '[data-id="error-close"]')).toBeNull();
    });

    it("WEEK-6.11: back from a saved schedule, a read of the season that fails is said", async () => {
      const element = await renderSpecial();
      openPlan.mockResolvedValue({
        itemId: "se1",
        kind: "SpecialEvent",
        name: "Carnival",
        revision: null,
        schedule: {
          schedule: { id: "se1", name: "Carnival" },
          days: [
            {
              dateValue: "2000-01-03",
              blocks: [],
              groups: [],
              items: [],
              rows: [],
              locks: []
            }
          ]
        },
        activities: []
      });
      list(element, "events")
        .shadowRoot.querySelector('[data-id="details"][data-row-key="row-se1"]')
        .click();
      await flush();
      q(element, "c-special-details")
        .shadowRoot.querySelector('[data-id="open-schedule"]')
        .click();
      await flush();
      getSeasonSetup.mockRejectedValue({ body: { message: "Offline." } });
      const schedule = q(element, "c-special-schedule");
      schedule.dispatchEvent(new CustomEvent("changed"));
      schedule.dispatchEvent(
        new CustomEvent("close", { detail: { itemId: "se1" } })
      );
      await flush();
      expect(q(element, '[data-id="error"]').textContent.trim()).toBe(
        "Done, but the screen couldn't show it yet. Reload the page."
      );
    });

    // SPECIAL-1.4
    it("Roots' card for a day last year's schedule named sets it up by name, then opens it", async () => {
      const element = await renderSpecial();
      await openScreen(element, "roots");
      setUpNamed.mockResolvedValue({ itemId: "sd1", said: "set up" });
      const reads = getSeasonSetup.mock.calls.length;
      q(element, "c-roots").dispatchEvent(
        new CustomEvent("navigate", {
          detail: {
            screen: "specialEvents",
            setUpNoted: { kind: "D", name: "Field day" },
            fromCard: "hand:noted|D|Field day"
          }
        })
      );
      await flush();
      await flush();
      expect(setUpNamed).toHaveBeenCalledWith({
        seasonId: SEASON.Id,
        kind: "D",
        name: "Field day"
      });
      expect(getSeasonSetup.mock.calls.length).toBe(reads + 1);
      expect(shownScreens(element)).toContain("specialEvents");
      // On no day yet: its details open (to put it on one), not its schedule.
      await flush();
      expect(q(element, "c-special-details").openItemId).toBe("sd1");
      expect(q(element, "c-special-schedule")).toBeNull();
    });

    // Architecture review 2026-11-30 (#3): set up, but the season's read after it failed, and the
    // card said "wasn't set up", so a second click asked to set it up again.
    it("CORE-6.25: a day set up from Roots whose season can't be read again says it was done", async () => {
      const element = await renderSpecial();
      await openScreen(element, "roots");
      setUpNamed.mockResolvedValue({ itemId: "sd1", said: "set up" });
      getSeasonSetup.mockRejectedValue({ body: { message: "Offline." } });
      q(element, "c-roots").dispatchEvent(
        new CustomEvent("navigate", {
          detail: {
            screen: "specialEvents",
            setUpNoted: { kind: "D", name: "Field day" },
            fromCard: "hand:noted|D|Field day"
          }
        })
      );
      await flush();
      await flush();
      expect(q(element, '[data-id="error"]').textContent.trim()).toBe(
        "Done, but the screen couldn't show it yet. Reload the page."
      );
    });

    it("CORE-6.25: a day set up from Roots with no answer says Shoresh can't tell whether it was done", async () => {
      jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        const element = await renderSpecial();
        await openScreen(element, "roots");
        setUpNamed.mockRejectedValue({
          body: { message: "Disconnected or Canceled" }
        });
        q(element, "c-roots").dispatchEvent(
          new CustomEvent("navigate", {
            detail: {
              screen: "specialEvents",
              setUpNoted: { kind: "D", name: "Field day" },
              fromCard: "hand:noted|D|Field day"
            }
          })
        );
        await flush();
        await flush();
        expect(q(element, '[data-id="error"]').textContent.trim()).toMatch(
          /^Shoresh can't tell whether "Field day" was set up\. Reload the page to see whether it went through before trying again\. For support: [A-Z0-9]{3}-[A-Z0-9]{3}\.$/
        );
      } finally {
        console.error.mockRestore();
      }
    });

    // UX pass 2026-11-10: Relay race typed into Field day, then Manual Build chosen in the menu,
    // showed Field day's Thursday without it until the page was reloaded.
    it("a schedule saved, then left through the menu, reads the season again for the days it replaces", async () => {
      const element = await renderSpecial();
      openPlan.mockResolvedValue({
        itemId: "se1",
        kind: "SpecialEvent",
        name: "Carnival",
        revision: null,
        schedule: {
          schedule: { id: "se1", name: "Carnival" },
          days: [
            {
              dateValue: "2000-01-03",
              blocks: [],
              groups: [],
              items: [],
              rows: [],
              locks: []
            }
          ]
        },
        activities: []
      });
      list(element, "events")
        .shadowRoot.querySelector('[data-id="details"][data-row-key="row-se1"]')
        .click();
      await flush();
      q(element, "c-special-details")
        .shadowRoot.querySelector('[data-id="open-schedule"]')
        .click();
      await flush();
      const reads = getSeasonSetup.mock.calls.length;
      q(element, "c-special-schedule").dispatchEvent(
        new CustomEvent("changed")
      );
      q(element, "c-menu").dispatchEvent(
        new CustomEvent("navigate", { detail: { screen: "groups" } })
      );
      await flush();
      expect(getSeasonSetup.mock.calls.length).toBe(reads + 1);
      // Read once: another screen chosen after that reads nothing more.
      q(element, "c-menu").dispatchEvent(
        new CustomEvent("navigate", { detail: { screen: "weeks" } })
      );
      await flush();
      expect(getSeasonSetup.mock.calls.length).toBe(reads + 1);
    });

    it("WEEK-6.11: a schedule saved, then left through the menu, a read of the season that fails is said", async () => {
      const element = await renderSpecial();
      openPlan.mockResolvedValue({
        itemId: "se1",
        kind: "SpecialEvent",
        name: "Carnival",
        revision: null,
        schedule: {
          schedule: { id: "se1", name: "Carnival" },
          days: [
            {
              dateValue: "2000-01-03",
              blocks: [],
              groups: [],
              items: [],
              rows: [],
              locks: []
            }
          ]
        },
        activities: []
      });
      list(element, "events")
        .shadowRoot.querySelector('[data-id="details"][data-row-key="row-se1"]')
        .click();
      await flush();
      q(element, "c-special-details")
        .shadowRoot.querySelector('[data-id="open-schedule"]')
        .click();
      await flush();
      getSeasonSetup.mockRejectedValue({ body: { message: "Offline." } });
      q(element, "c-special-schedule").dispatchEvent(
        new CustomEvent("changed")
      );
      q(element, "c-menu").dispatchEvent(
        new CustomEvent("navigate", { detail: { screen: "groups" } })
      );
      await flush();
      expect(q(element, '[data-id="error"]').textContent.trim()).toBe(
        "Done, but the screen couldn't show it yet. Reload the page."
      );
    });

    it("a row's delete asks, then deletes it and reads the season again", async () => {
      const element = await renderSpecial();
      deleteRecord.mockResolvedValue();
      const onDeleted = jest.fn();
      list(element, "days").dispatchEvent(
        new CustomEvent("delete", {
          detail: { recordId: "sd2", name: "Rainy Day", onDeleted }
        })
      );
      await flush();
      await flush();
      await answerAsk(element, true);
      await flush();
      expect(deleteRecord).toHaveBeenCalledWith({ recordId: "sd2" });
      expect(onDeleted).toHaveBeenCalled();
    });

    it("an empty season shows each section's blank row", async () => {
      const element = await renderSpecial(null);
      expect(list(element, "days").rows).toEqual([]);
      expect(list(element, "events").rows).toEqual([]);
      expect(q(element, '[data-id="count"]')).not.toBeNull();
    });
  });
});

// DIV-1.1
describe("a group in no division", () => {
  // API-1.28
  it("aScheduleLinkOpensTheWeekOnTheSchedulesScreen: a chat's link opens Schedules on its camp, season, program, week and version", async () => {
    const OTHER = { Id: "c2", Name: "Camp Cedar" };
    const CEDAR = { ...SEASON, Id: "s2", Camp__c: "c2" };
    getCamps.mockResolvedValue(nsRecord([CAMP, OTHER]));
    getSeasons.mockResolvedValue(nsRecord([CEDAR]));
    getSeasonSetup.mockResolvedValue(
      nsRecord(
        setupWith({
          season: CEDAR,
          weeks: [
            { Id: "w1", Name: "Week 1" },
            { Id: "w2", Name: "Week 2" }
          ]
        })
      )
    );
    getSavedSchedules.mockResolvedValue([
      { id: "v-newer" },
      { id: "v-published" }
    ]);
    openSchedule.mockResolvedValue(null);
    const element = createElement("c-camp-setup", {
      is: CampSetup
    });
    document.body.appendChild(element);
    pageAddress({
      c__preview: "schedules",
      c__camp: "c2",
      c__season: "s2",
      c__program: "p1",
      c__week: "w2",
      c__schedule: "v-published"
    });
    await flush();
    await flush();
    await flush();
    expect(getSeasons).toHaveBeenCalledWith({ campId: "c2" });
    expect(shownScreens(element)).toEqual(["schedules"]);
    expect(getSavedSchedules).toHaveBeenCalledWith({
      programId: "p1",
      weekId: "w2"
    });
    // The published version the link names, not the newest one.
    expect(openSchedule).toHaveBeenCalledWith({ scheduleId: "v-published" });
    expect(openSchedule).not.toHaveBeenCalledWith({ scheduleId: "v-newer" });
  });

  // API-1.28: installed, Salesforce wants the package's own address fields named with its
  // namespace (HereComesThe__week), not c__ ("Add Query Parameters", LWC guide).
  it("aScheduleLinkWithTheNamespaceOpensTheWeek: the same link with the package's namespace on its fields opens the same week", async () => {
    const OTHER = { Id: "c2", Name: "Camp Cedar" };
    const CEDAR = { ...SEASON, Id: "s2", Camp__c: "c2" };
    getCamps.mockResolvedValue(nsRecord([CAMP, OTHER]));
    getSeasons.mockResolvedValue(nsRecord([CEDAR]));
    getSeasonSetup.mockResolvedValue(
      nsRecord(
        setupWith({
          season: CEDAR,
          weeks: [
            { Id: "w1", Name: "Week 1" },
            { Id: "w2", Name: "Week 2" }
          ]
        })
      )
    );
    getSavedSchedules.mockResolvedValue([
      { id: "v-newer" },
      { id: "v-published" }
    ]);
    openSchedule.mockClear();
    openSchedule.mockResolvedValue(null);
    const element = createElement("c-camp-setup", {
      is: CampSetup
    });
    document.body.appendChild(element);
    pageAddress(
      nsAddress({
        c__preview: "schedules",
        c__camp: "c2",
        c__season: "s2",
        c__program: "p1",
        c__week: "w2",
        c__schedule: "v-published"
      })
    );
    await flush();
    await flush();
    await flush();
    expect(getSeasons).toHaveBeenCalledWith({ campId: "c2" });
    expect(shownScreens(element)).toEqual(["schedules"]);
    expect(getSavedSchedules).toHaveBeenCalledWith({
      programId: "p1",
      weekId: "w2"
    });
    expect(openSchedule).toHaveBeenCalledWith({ scheduleId: "v-published" });
  });

  it("another package's address fields are not read as Shoresh's", async () => {
    const element = createElement("c-camp-setup", {
      is: CampSetup
    });
    document.body.appendChild(element);
    pageAddress({ other__preview: "schedules", other__week: "w2" });
    await flush();
    await flush();
    await flush();
    expect(shownScreens(element)).not.toContain("schedules");
  });
});

// WEEK-6.3 (Greg 2026-11-12): a page reload stays where you were, never back to Roots.
describe("a reload stays where you were", () => {
  const OTHER = { Id: "c2", Name: "Camp Cedar" };
  const CEDAR = { ...SEASON, Id: "s2", Camp__c: "c2" };
  const PLACE = {
    campId: "c2",
    seasonId: "s2",
    screen: "schedules",
    programId: "p1",
    weekId: "w2",
    scheduleId: "v-published"
  };

  beforeEach(() => {
    getCamps.mockResolvedValue(nsRecord([CAMP, OTHER]));
    getSeasons.mockResolvedValue(nsRecord([CEDAR]));
    getSeasonSetup.mockResolvedValue(
      nsRecord(
        setupWith({
          season: CEDAR,
          weeks: [
            { Id: "w1", Name: "Week 1" },
            { Id: "w2", Name: "Week 2" }
          ]
        })
      )
    );
    getSavedSchedules.mockResolvedValue([
      { id: "v-newer" },
      { id: "v-published" }
    ]);
    openSchedule.mockClear();
    openSchedule.mockResolvedValue(null);
  });

  afterEach(() => {
    getSavedSchedules.mockResolvedValue([]);
    openSchedule.mockClear();
  });

  async function open(address) {
    const element = createElement("c-camp-setup", {
      is: CampSetup
    });
    document.body.appendChild(element);
    if (address) {
      pageAddress(address);
    }
    await flush();
    await flush();
    await flush();
    return element;
  }

  // WEEK-6.3
  it("comes back to the camp, season, screen, program, week and version this tab was on", async () => {
    window.sessionStorage.setItem(
      "camp-scheduling.place",
      JSON.stringify(PLACE)
    );
    const element = await open();
    expect(getSeasons).toHaveBeenCalledWith({ campId: "c2" });
    expect(shownScreens(element)).toEqual(["schedules"]);
    expect(getSavedSchedules).toHaveBeenCalledWith({
      programId: "p1",
      weekId: "w2"
    });
    expect(openSchedule).toHaveBeenCalledWith({ scheduleId: "v-published" });
    expect(openSchedule).not.toHaveBeenCalledWith({ scheduleId: "v-newer" });
  });

  // WEEK-6.3
  it("a link not followed yet wins over where the tab was", async () => {
    window.sessionStorage.setItem(
      "camp-scheduling.place",
      JSON.stringify({ ...PLACE, screen: "groups" })
    );
    const element = await open({
      c__preview: "schedules",
      c__camp: "c2",
      c__season: "s2",
      c__program: "p1",
      c__week: "w2",
      c__schedule: "v-published"
    });
    expect(shownScreens(element)).toEqual(["schedules"]);
    expect(openSchedule).toHaveBeenCalledWith({ scheduleId: "v-published" });
  });

  // WEEK-6.3
  it("a link this tab already followed isn't followed again: the reload stays where the tab went since", async () => {
    const address = {
      c__preview: "schedules",
      c__camp: "c2",
      c__season: "s2",
      c__program: "p1",
      c__week: "w1",
      c__schedule: "v-newer"
    };
    const first = await open(address);
    expect(shownScreens(first)).toEqual(["schedules"]);
    first.shadowRoot
      .querySelector("c-menu")
      .dispatchEvent(
        new CustomEvent("navigate", { detail: { screen: "groups" } })
      );
    await flush();
    document.body.removeChild(first);
    const again = await open(address);
    expect(shownScreens(again)).toEqual(["groups"]);
  });

  // WEEK-6.3
  it("a remembered season that is gone opens the camp as usual, and the tab is kept again after", async () => {
    window.sessionStorage.setItem(
      "camp-scheduling.place",
      JSON.stringify({ ...PLACE, seasonId: "gone" })
    );
    const element = await open();
    expect(shownScreens(element)).toEqual(["roots"]);
    expect(
      JSON.parse(window.sessionStorage.getItem("camp-scheduling.place"))
    ).toMatchObject({ seasonId: "s2", screen: "roots" });
  });

  // WEEK-6.5
  it("a menu click made while the reload is still bringing the tab back wins over it", async () => {
    window.sessionStorage.setItem(
      "camp-scheduling.place",
      JSON.stringify({ ...PLACE, screen: "groups", weekId: null })
    );
    let readSeason;
    getSeasonSetup.mockReturnValueOnce(
      new Promise((resolve) => {
        readSeason = resolve;
      })
    );
    const element = await open();
    element.shadowRoot
      .querySelector("c-menu")
      .dispatchEvent(
        new CustomEvent("navigate", { detail: { screen: "campWords" } })
      );
    await flush();
    readSeason(
      nsRecord(
        setupWith({
          season: CEDAR,
          weeks: [{ Id: "w1", Name: "Week 1" }]
        })
      )
    );
    await flush();
    await flush();
    expect(shownScreens(element)).toEqual(["campWords"]);
    expect(
      JSON.parse(window.sessionStorage.getItem("camp-scheduling.place"))
    ).toMatchObject({ seasonId: "s2", screen: "campWords" });
  });

  // WEEK-6.9 (camp-director review 2026-11-21: "the first click on a menu entry is often ignored")
  it("WEEK-6.9: a menu entry clicked while the season is still being read is ready, and opens once it is read", async () => {
    window.sessionStorage.setItem(
      "camp-scheduling.place",
      JSON.stringify({ ...PLACE, screen: "groups", weekId: null })
    );
    let readSeason;
    getSeasonSetup.mockReturnValueOnce(
      new Promise((resolve) => {
        readSeason = resolve;
      })
    );
    const element = await open();
    const menu = element.shadowRoot.querySelector("c-menu");
    // Not greyed out as if there were no season: the season is on its way.
    const entry = (key) =>
      menu.sections
        .flatMap((section) => section.items)
        .find((item) => item.key === key);
    expect(entry("activities").disabled).toBe(false);
    menu.dispatchEvent(
      new CustomEvent("navigate", { detail: { screen: "activities" } })
    );
    await flush();
    readSeason(
      nsRecord(
        setupWith({
          season: CEDAR,
          weeks: [{ Id: "w1", Name: "Week 1" }]
        })
      )
    );
    await flush();
    await flush();
    // The click opened its screen, over the reload's Groups.
    expect(shownScreens(element)).toEqual(["activities"]);
    expect(
      JSON.parse(window.sessionStorage.getItem("camp-scheduling.place"))
    ).toMatchObject({ seasonId: "s2", screen: "activities" });
  });

  it("WEEK-6.9: a season that couldn't be read leaves its screens greyed, holding no click", async () => {
    window.sessionStorage.removeItem("camp-scheduling.place");
    let failRead;
    getSeasonSetup.mockReturnValueOnce(
      new Promise((resolve, reject) => {
        failRead = reject;
      })
    );
    const element = await open();
    const menu = element.shadowRoot.querySelector("c-menu");
    menu.dispatchEvent(
      new CustomEvent("navigate", { detail: { screen: "activities" } })
    );
    failRead(new Error("offline"));
    await flush();
    await flush();
    const activities = menu.sections
      .flatMap((section) => section.items)
      .find((item) => item.key === "activities");
    expect(activities.disabled).toBe(true);
    // A later read of the season doesn't open the click let go.
    const shown = shownScreens(element);
    expect(shown).not.toContain("activities");
    const season = element.shadowRoot.querySelector(
      '[data-id="season-picker"]'
    );
    season.dispatchEvent(
      new CustomEvent("change", { detail: { value: "s2" } })
    );
    await flush();
    await flush();
    expect(shownScreens(element)).not.toContain("activities");
  });

  // WEEK-6.3
  it("keeps the screen this tab is on for a reload, and a new tab starts on Roots", async () => {
    window.sessionStorage.clear();
    try {
      const element = await render();
      await flush();
      expect(shownScreens(element)).toEqual(["roots"]);
      const kept = () =>
        JSON.parse(window.sessionStorage.getItem("camp-scheduling.place"));
      expect(kept()).toMatchObject({ campId: CAMP.Id, screen: "roots" });
      element.shadowRoot
        .querySelector("c-menu")
        .dispatchEvent(
          new CustomEvent("navigate", { detail: { screen: "groups" } })
        );
      await flush();
      expect(kept()).toMatchObject({ campId: CAMP.Id, screen: "groups" });
    } finally {
      window.sessionStorage.clear();
    }
  });

  // Word walk W6: what another screen did shows without a reload.
  describe("a screen opened again reads what other screens changed", () => {
    it("Elective seats and Bring in choices read the season again; Saved versions its versions", async () => {
      const element = await render();
      await flush();
      const menu = element.shadowRoot.querySelector("c-menu");
      const go = async (screen) => {
        menu.dispatchEvent(new CustomEvent("navigate", { detail: { screen } }));
        await flush();
      };
      const seasonReads = getSeasonSetup.mock.calls.length;
      await go("electiveSeats");
      expect(getSeasonSetup.mock.calls.length).toBe(seasonReads + 1);
      await go("bringInChoices");
      expect(getSeasonSetup.mock.calls.length).toBe(seasonReads + 2);
      // The screen already shown isn't read again by choosing it.
      await go("bringInChoices");
      expect(getSeasonSetup.mock.calls.length).toBe(seasonReads + 2);
      await go("schedules");
      const versionReads = getSavedSchedules.mock.calls.length;
      await go("roots");
      await go("schedules");
      expect(getSavedSchedules.mock.calls.length).toBe(versionReads + 1);
    });
  });

  // ELECT-6.5 (Greg 2026-12-02; desktop ADR 2026-09-17 D2.7): the schedule picked to assign
  // against is never kept for a reload. The tab keeps its place (WEEK-6.3) with no schedule in it.
  it("ELECT-6.5: a reload keeps Elective seats as the place, never the schedule picked there, and the screen starts on the first schedule again", async () => {
    getSeasonSetup.mockResolvedValue(
      nsRecord(
        setupWith({
          season: CEDAR,
          weeks: [{ Id: "w1", Name: "Week 1" }],
          schedules: [
            {
              Id: "sc1",
              Program__c: "p1",
              Week__c: "w1",
              Status__c: "Draft",
              Origin__c: "Manual"
            },
            {
              Id: "sc2",
              Program__c: "p1",
              Week__c: "w1",
              Status__c: "Draft",
              Origin__c: "Generated"
            }
          ],
          electives: {
            sets: [{ Id: "es1", Name: "Chugim" }],
            offerings: [],
            linkedChoices: []
          }
        })
      )
    );
    seatsSetup.mockResolvedValue({ runs: [] });
    window.sessionStorage.setItem(
      "camp-scheduling.place",
      JSON.stringify({ ...PLACE, screen: "groups", weekId: null })
    );
    const picker = (element) =>
      q(element, "c-elective-seats").shadowRoot.querySelector(
        'c-rail-picker[data-id="schedule"]'
      );
    let element = await open();
    await openScreen(element, "electiveSeats");
    await flush();
    expect(shownScreens(element)).toEqual(["electiveSeats"]);
    expect(picker(element).value).toBe("sc1");
    picker(element).dispatchEvent(
      new CustomEvent("change", { detail: { value: "sc2" } })
    );
    await flush();
    expect(picker(element).value).toBe("sc2");
    const kept = JSON.parse(
      window.sessionStorage.getItem("camp-scheduling.place")
    );
    expect(kept).toMatchObject({ screen: "electiveSeats", scheduleId: null });
    expect(JSON.stringify(kept)).not.toContain("sc2");
    // The reload: the same tab's storage, a new page.
    document.body.removeChild(element);
    element = await open();
    await flush();
    expect(shownScreens(element)).toEqual(["electiveSeats"]);
    expect(picker(element).label).toBe("Schedule");
    expect(picker(element).value).toBe("sc1");
  });
});

// WEEK-1.9 to WEEK-1.12 (Greg 2026-11-12, design guide §3): a season that was ever published is
// archived, never deleted; archived, it is out of the picker, opened from Season actions, read
// only, and brought back.
describe("an archived season", () => {
  const OLD = { ...SEASON, Id: "s0", Name: "Summer 2025", Archived__c: true };
  const LIVE = { ...SEASON, Archived__c: false };

  beforeEach(() => {
    getLabels.mockResolvedValue(nsRecord(LABELS));
    getCamps.mockResolvedValue(nsRecord([CAMP]));
    getSeasonSetup.mockResolvedValue(nsRecord(setupWith()));
    archiveSeason.mockResolvedValue();
    bringBackSeason.mockResolvedValue();
  });

  afterEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
    jest.clearAllMocks();
  });

  const menuRows = (element) =>
    [
      ...element.shadowRoot.querySelectorAll(
        '[data-id="season-menu"] [role="menuitem"]'
      )
    ].map((r) => r.textContent.trim());

  // WEEK-1.9
  it("WEEK-1.9: Delete season refused for published history offers Archive in its place", async () => {
    getSeasons.mockResolvedValue(nsRecord([LIVE]));
    deletePreview.mockResolvedValue({
      refusal:
        '"Summer 2026" has published schedules, which are kept as history, so this season can\'t be deleted. Archive it instead.',
      archivable: true
    });
    const element = await render();
    q(element, '[data-id="edit-season"]').click();
    await flush();
    button(element, "Delete Season").click();
    await flush();
    const ask = q(element, "c-ask");
    expect(ask.heading).toContain("Archive it instead.");
    expect(ask.heading).not.toContain("Finished");
    expect(ask.confirmLabel).toBe("Archive Summer 2026");
    getSeasons.mockResolvedValue(nsRecord([{ ...LIVE, Archived__c: true }]));
    ask.dispatchEvent(new CustomEvent("answer", { detail: { yes: true } }));
    await flush();
    await flush();
    expect(archiveSeason).toHaveBeenCalledWith({ seasonId: "s1" });
    expect(deleteRecord).not.toHaveBeenCalled();
  });

  // WEEK-1.9
  it("WEEK-1.9: Cancel on the offer archives nothing", async () => {
    getSeasons.mockResolvedValue(nsRecord([LIVE]));
    deletePreview.mockResolvedValue({
      refusal: "Kept as history.",
      archivable: true
    });
    const element = await render();
    q(element, '[data-id="edit-season"]').click();
    await flush();
    button(element, "Delete Season").click();
    await flush();
    q(element, "c-ask").dispatchEvent(
      new CustomEvent("answer", { detail: { yes: false } })
    );
    await flush();
    expect(archiveSeason).not.toHaveBeenCalled();
  });

  // WEEK-1.11
  it("WEEK-1.11: is out of the picker, never opened on by itself, and listed under Archived in Season actions", async () => {
    getSeasons.mockResolvedValue(nsRecord([OLD, LIVE]));
    const element = await render();
    const picker = q(element, '[data-id="season-picker"]');
    expect(picker.value).toBe("s1");
    expect(picker.options.map((o) => o.label)).toEqual(["Summer 2026"]);
    expect(menuRows(element)).toEqual([
      "New Season",
      "Copy This Season",
      "Summer 2025"
    ]);
    expect(
      q(element, '[data-id="archived-seasons"]').getAttribute("aria-label")
    ).toBe("Archived");
  });

  // WEEK-1.11
  it("WEEK-1.11: a camp whose only season is archived opens on no season", async () => {
    getSeasons.mockResolvedValue(nsRecord([OLD]));
    const element = await render();
    expect(q(element, '[data-id="season-picker"]')).toBeNull();
    expect(element.shadowRoot.textContent).toContain("Start a New Season");
  });

  // WEEK-1.10, WEEK-1.11
  it("WEEK-1.10: opened from Season actions, it shows read-only: marked, with no pencil", async () => {
    getSeasons.mockResolvedValue(nsRecord([OLD, LIVE]));
    const element = await render();
    await seasonAction(element, "Summer 2025");
    await flush();
    expect(getSeasonSetup).toHaveBeenLastCalledWith(
      expect.objectContaining({ seasonId: "s0" })
    );
    expect(q(element, '[data-id="season-picker"]').value).toBe("s0");
    expect(q(element, '[data-id="archived-mark"]')).not.toBeNull();
    expect(q(element, '[data-id="edit-season"]')).toBeNull();
    expect(menuRows(element)).toContain("Copy This Season");
    expect(menuRows(element)).toContain("Bring Back Summer 2025");
    await expect(element).toBeAccessible();
  }, 60000); // axe over the whole page: 4 s on a quiet Mac, past 20 s on CI

  // WEEK-1.10 (ADR 0029: read-only must look read-only)
  it("WEEK-1.10: every screen of an archived season is told it is read-only, and no import or fill is offered, but every download is", async () => {
    getSeasons.mockResolvedValue(nsRecord([OLD, LIVE]));
    getSeasonSetup.mockResolvedValue(
      nsRecord(setupWith({ season: OLD, weeks: [] }))
    );
    const element = await render();
    await seasonAction(element, "Summer 2025");
    await flush();
    const screens = [
      ...element.shadowRoot.querySelectorAll(
        "c-editable-table, c-program, c-generated-schedule, c-manual-build, c-schedules, c-roots, c-activity-details, c-special-details, c-special-schedule, c-elective-details"
      )
    ];
    expect(screens.length).toBeGreaterThan(5);
    screens.forEach((screen) => expect(screen.readOnly).toBe(true));
    // Read-only takes away edits, not downloads: every setup list keeps "Download This List" and
    // Roots its "Download Worksheet"; no list offers "Import a List".
    const lists = [...element.shadowRoot.querySelectorAll("c-list-import")];
    expect(lists.map((list) => list.dataset.id).sort()).toEqual(
      [
        "activities",
        "divisions",
        "electives",
        "fixedActivities",
        "groups",
        "locations",
        "programs",
        "recurringActivities",
        "specialEvents",
        "staff",
        "timeBlocks"
      ].map((key) => `${key}-list-import`)
    );
    lists.forEach((list) => {
      expect(list.readOnly).toBe(true);
      expect(
        list.shadowRoot.querySelector('[data-id="download"]')
      ).not.toBeNull();
      expect(list.shadowRoot.querySelector('[data-id="open"]')).toBeNull();
    });
    const roots = q(element, "c-roots");
    expect(
      roots.shadowRoot.querySelector('[data-id="download-workbook"]')
    ).not.toBeNull();
    expect(roots.shadowRoot.querySelector("c-list-import")).toBeNull();
    expect(q(element, "c-import-screen")).toBeNull();
    expect(q(element, '[data-id="fill-weeks"]')).toBeNull();
  });

  // WEEK-1.10, WEEK-1.12
  it("WEEK-1.10: a season not archived is changed as ever: its screens take changes", async () => {
    getSeasons.mockResolvedValue(nsRecord([OLD, LIVE]));
    getSeasonSetup.mockResolvedValue(nsRecord(setupWith({ weeks: [] })));
    const element = await render();
    const tables = [
      ...element.shadowRoot.querySelectorAll(
        "c-editable-table, c-generated-schedule, c-manual-build"
      )
    ];
    expect(tables.length).toBeGreaterThan(0);
    tables.forEach((screen) => expect(screen.readOnly).toBe(false));
    expect(
      element.shadowRoot.querySelectorAll("c-list-import").length
    ).toBeGreaterThan(0);
    expect(q(element, '[data-id="fill-weeks"]')).not.toBeNull();
  });

  // WEEK-1.12
  it("WEEK-1.12: Bring back makes it a season like any other, still open", async () => {
    getSeasons.mockResolvedValue(nsRecord([OLD, LIVE]));
    const element = await render();
    await seasonAction(element, "Summer 2025");
    getSeasons.mockResolvedValue(
      nsRecord([{ ...OLD, Archived__c: false }, LIVE])
    );
    await seasonAction(element, "Bring Back Summer 2025");
    await flush();
    expect(bringBackSeason).toHaveBeenCalledWith({ seasonId: "s0" });
    expect(q(element, '[data-id="season-picker"]').value).toBe("s0");
    expect(q(element, '[data-id="archived-mark"]')).toBeNull();
    expect(q(element, '[data-id="edit-season"]')).not.toBeNull();
  });
});

// WEEK-6.7 (word walk W6, combined.md "Screens show stale data until reload"): a change made on
// one screen shows on every other open screen, with no reload and no trip through the menu.
describe("a change on one screen shows on the others", () => {
  const MANUAL = {
    Id: "sc1",
    Program__c: "p1",
    Week__c: "w1",
    Status__c: "Draft",
    Origin__c: "Manual"
  };
  const GENERATED = { ...MANUAL, Id: "sc2", Origin__c: "Generated" };
  const ELECTIVES = {
    sets: [{ Id: "es1", Name: "Chugim" }],
    offerings: [],
    linkedChoices: []
  };
  const VERSION = {
    id: "v1",
    name: "Before the trip",
    origin: "Manual",
    reason: "SavedByHand",
    savedAt: "2026-10-17T14:00:00.000Z"
  };
  const KEPT = {
    id: "v2",
    name: "Before Rebuild",
    origin: "Generated",
    reason: "BeforeRebuild",
    savedAt: "2026-10-17T15:00:00.000Z"
  };
  const season = (schedules) =>
    nsRecord(setupWith({ electives: ELECTIVES, schedules }));
  /** A screen saying it changed something, as each says it (scheduleschanged). */
  const changedOn = async (element, tag, seasonToo = false) => {
    q(element, tag).dispatchEvent(
      new CustomEvent("scheduleschanged", {
        detail: { weekId: "w1", programId: "p1", season: seasonToo }
      })
    );
    await flush();
  };
  const go = async (element, screen) => {
    q(element, "c-menu").dispatchEvent(
      new CustomEvent("navigate", { detail: { screen } })
    );
    await flush();
  };
  /** Reads of the season from now on never answer: a screen shows only what it already had. */
  const noMoreSeasonReads = () =>
    getSeasonSetup.mockReturnValue(new Promise(() => {}));

  beforeEach(() => {
    getLabels.mockResolvedValue(nsRecord(LABELS));
    getCamps.mockResolvedValue(nsRecord([CAMP]));
    getSeasons.mockResolvedValue(nsRecord([SEASON]));
    getDraft.mockResolvedValue(null);
    getVersions.mockResolvedValue([VERSION]);
    getSavedSchedules.mockResolvedValue([VERSION]);
    openSchedule.mockResolvedValue(null);
    choicesSetup.mockResolvedValue({
      sets: [{ id: "es1", name: "Chugim" }],
      runs: [],
      answers: []
    });
    seatsSetup.mockResolvedValue({ runs: [] });
  });

  afterEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
    jest.clearAllMocks();
    getVersions.mockResolvedValue([]);
    getSavedSchedules.mockResolvedValue([]);
  });

  it("WEEK-6.7: a week started on Manual Build is offered on Bring in choices at once", async () => {
    getSeasonSetup.mockResolvedValue(season([]));
    const element = await render();
    const reads = getSeasonSetup.mock.calls.length;
    getSeasonSetup.mockResolvedValueOnce(season([MANUAL]));
    await changedOn(element, "c-manual-build", true);
    expect(getSeasonSetup.mock.calls.length).toBe(reads + 1);
    noMoreSeasonReads();
    await go(element, "bringInChoices");
    const choices = q(element, "c-choices-import").shadowRoot;
    expect(choices.querySelector('[data-id="no-schedule"]')).toBeNull();
    expect(choices.querySelector('[data-id="drop"]')).not.toBeNull();
  });

  it("WEEK-6.7: a week's second schedule, built on Generated Schedule, is in Elective seats' picker at once", async () => {
    getSeasonSetup.mockResolvedValue(season([MANUAL]));
    const element = await render();
    getSeasonSetup.mockResolvedValueOnce(season([MANUAL, GENERATED]));
    await changedOn(element, "c-generated-schedule", true);
    noMoreSeasonReads();
    await go(element, "electiveSeats");
    const picker = q(element, "c-elective-seats").shadowRoot.querySelector(
      'c-rail-picker[data-id="schedule"]'
    );
    expect(picker.options.map((o) => o.value)).toEqual(["sc1", "sc2"]);
  });

  it("WEEK-6.7: a Rebuild on Generated Schedule lists its kept version on Saved versions, already open, without the menu", async () => {
    getSeasonSetup.mockResolvedValue(season([GENERATED]));
    const element = await render();
    await go(element, "schedules");
    const list = q(element, "c-schedules").shadowRoot.querySelector(
      "c-versions"
    );
    expect(list.versions.map((v) => v.id)).toEqual(["v1"]);
    // Off to Generated Schedule (shown, the frame's own way, not through the menu) for a Rebuild.
    const reads = getSeasonSetup.mock.calls.length;
    getSavedSchedules.mockResolvedValue([KEPT, VERSION]);
    await changedOn(element, "c-generated-schedule");
    expect(list.versions.map((v) => v.id)).toEqual(["v2", "v1"]);
    // Only the versions changed: the season isn't read again for it.
    expect(getSeasonSetup.mock.calls.length).toBe(reads);
  });

  it("WEEK-6.7: a version deleted on Manual Build leaves Saved versions at once; one renamed on Saved versions isn't read back there", async () => {
    getSeasonSetup.mockResolvedValue(season([MANUAL]));
    const element = await render();
    await go(element, "schedules");
    const list = q(element, "c-schedules").shadowRoot.querySelector(
      "c-versions"
    );
    getSavedSchedules.mockResolvedValue([]);
    await changedOn(element, "c-manual-build");
    expect(list.versions).toEqual([]);
    // The screen that made the change is not told it again.
    getSavedSchedules.mockClear();
    await changedOn(element, "c-schedules");
    expect(getSavedSchedules).not.toHaveBeenCalled();
  });

  // Review of #398: one Publish read every version list twice. Each other open screen now reads
  // once per change, and the screen that published reads nothing more than its own answer.
  it("WEEK-6.7: one Publish on Manual Build, with Generated Schedule and Saved versions open, reads each other screen once", async () => {
    // Each read of the season answers a new setup, as the server's does.
    getSeasonSetup.mockImplementation(() =>
      Promise.resolve(season([MANUAL, GENERATED]))
    );
    const items = [
      { kind: "F", id: "f1", name: "Flagpole", gone: false },
      { kind: "A", id: "a2", name: "Boating", gone: false }
    ];
    const finished = manualDraft();
    finished.schedule.revisions = "2026-06-29:1";
    finished.schedule.days = [draftDay("2026-06-29", items, ["1,2,2", "1,2,"])];
    getDraft.mockResolvedValue(finished);
    getInputs.mockResolvedValue(
      generatedCamp({
        bunks: [{ name: "Bunk 1" }],
        days: 1,
        blocks: [{ name: "Flag", start: "08:30", end: "09:00" }],
        activities: [],
        scheduleId: "sc2",
        option: 1
      })
    );
    getSetupChanges.mockResolvedValue(null);
    openSchedule.mockResolvedValue({
      schedule: VERSION,
      days: [],
      activities: []
    });
    const element = await render();
    await go(element, "schedules");
    await go(element, "manualBuild");
    const manual = q(element, "c-manual-build");
    const publishButton = find(manual, '[data-id="publish"]');
    expect(publishButton).not.toBeNull();
    const reads = [
      getSeasonSetup,
      getDraft,
      getVersions,
      getSavedSchedules,
      openSchedule,
      getInputs,
      getSetupChanges,
      choicesSetup,
      seatsSetup,
      getTable,
      previewPublish,
      publish
    ];
    reads.forEach((mock) => mock.mockClear());
    previewPublish.mockResolvedValue({
      revisions: "2026-06-29:1",
      published: null,
      changes: [],
      changeCount: 0
    });
    publish.mockResolvedValue({
      published: {
        id: "pub1",
        publishedAt: "2026-10-18T10:00:00.000Z",
        publishedBy: "Pat Director",
        origin: "Manual",
        changedSince: false
      },
      draftChanged: false,
      publishedChanged: false,
      unchanged: false
    });
    publishButton.click();
    await flush();
    const askFirst = manual.shadowRoot.querySelector('[data-id="publish-ask"]');
    if (askFirst) {
      askFirst.dispatchEvent(
        new CustomEvent("answer", { detail: { yes: true } })
      );
    }
    // The publish, then the season read again, then each screen's read of it.
    await flush();
    await flush();
    await flush();
    const total = reads.reduce((sum, mock) => sum + mock.mock.calls.length, 0);
    expect(previewPublish).toHaveBeenCalledTimes(1);
    expect(publish).toHaveBeenCalledTimes(1);
    // The season once, for Bring in choices and Elective seats and the week on Generated Schedule.
    expect(getSeasonSetup).toHaveBeenCalledTimes(1);
    // Manual Build has its own answer: its list read once, the week not read again.
    expect(getDraft).not.toHaveBeenCalled();
    // One list each: Manual Build's own, Generated Schedule's with its week; Saved versions' own list.
    expect(getVersions).toHaveBeenCalledTimes(2);
    expect(getSavedSchedules).toHaveBeenCalledTimes(1);
    expect(getInputs).toHaveBeenCalledTimes(1);
    expect(getSetupChanges).toHaveBeenCalledTimes(1);
    // The version open on Saved versions is still there as it was: it stays, not read again.
    expect(openSchedule).not.toHaveBeenCalled();
    expect(total).toBe(8);
  });

  // Review 2026-11-25 (wave 2): these re-reads swallowed a failure, so the tables kept the old
  // season with no word.
  describe("WEEK-6.11: a season read again that fails is said", () => {
    const REFRESH =
      "Done, but the screen couldn't show it yet. Reload the page.";
    const error = (element) =>
      q(element, '[data-id="error"]')?.textContent.trim();
    const readFails = () =>
      getSeasonSetup.mockRejectedValue({ body: { message: "Offline." } });

    it("after Bring in choices adds to the season", async () => {
      getSeasonSetup.mockResolvedValue(season([]));
      const element = await render();
      await go(element, "bringInChoices");
      readFails();
      q(element, "c-choices-import").dispatchEvent(
        new CustomEvent("seasonchanged")
      );
      await flush();
      expect(error(element)).toBe(REFRESH);
    });

    it("after a screen changed the season's schedules", async () => {
      getSeasonSetup.mockResolvedValue(season([]));
      const element = await render();
      readFails();
      await changedOn(element, "c-manual-build", true);
      expect(error(element)).toBe(REFRESH);
    });

    it("as Bring in choices or Elective seats opens", async () => {
      getSeasonSetup.mockResolvedValue(season([]));
      const element = await render();
      readFails();
      await go(element, "electiveSeats");
      expect(error(element)).toBe(
        "Couldn't show the season's latest changes here. Offline."
      );
    });

    it("as Bring in choices opens, with a support code when Shoresh can't say why", async () => {
      getSeasonSetup.mockResolvedValue(season([]));
      const element = await render();
      getSeasonSetup.mockRejectedValue(new Error("network"));
      await go(element, "bringInChoices");
      expect(error(element)).toMatch(
        /^Couldn't show the season's latest changes here\. Try again\. For support: [\w-]+\.$/
      );
    });

    it("a read replaced by a newer one that then fails says nothing", async () => {
      getSeasonSetup.mockResolvedValue(season([]));
      const element = await render();
      let failOlder;
      getSeasonSetup.mockReturnValueOnce(
        new Promise((resolve, reject) => {
          failOlder = reject;
        })
      );
      q(element, "c-manual-build").dispatchEvent(
        new CustomEvent("seasonchanged")
      );
      getSeasonSetup.mockResolvedValueOnce(season([]));
      await changedOn(element, "c-manual-build", true);
      failOlder({ body: { message: "Offline." } });
      await flush();
      expect(error(element)).toBeUndefined();
    });
  });
});
