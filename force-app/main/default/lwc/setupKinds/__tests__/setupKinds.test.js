/**
 * The shared setup-kinds description (staticresources/SetupKinds.json), which Apex must also
 * pass (SetupKindsTest): each kind the setup screens save is described here as the server
 * describes it, and every field a setup table saves is one the description names, so the server
 * never refuses what a table sends.
 */
import { createElement } from "lwc";
import Program from "c/program";
import { buildTerms } from "c/terms";
import { newRow } from "c/newRows";
import { bareName, nsRecord } from "test-support/namespace";
import { flush } from "test-support/flush";
import { fieldsOf } from "../../editableTable/columnKinds";
import {
  activityColumns,
  electiveSetColumns,
  locationColumns,
  locationTypeColumns,
  offeringColumns,
  programColumns,
  specialColumns,
  staffColumns,
  weekColumns
} from "../../campSetup/setupColumns";
import { newRowIn, orderField, SETUP_KINDS, setupKind } from "c/setupKinds";

jest.mock(
  "@salesforce/apex/SetupTablesController.groupPlacements",
  () => ({ default: jest.fn() }),
  { virtual: true }
);

const { kinds } = JSON.parse(
  require("fs").readFileSync(
    require("path").join(__dirname, "../../../staticresources/SetupKinds.json"),
    "utf8"
  )
);

const bare = (name) => (name ? bareName(name) : name);

/** Every field the screens may save on a kind: its name, order, fields and parent. */
function savable(term) {
  const kind = setupKind(term);
  return new Set(
    [kind.named ? "Name" : null, kind.order, kind.parent, ...kind.saves].filter(
      Boolean
    )
  );
}

/** The fields a table's columns save (worked-out and who columns save none of the row's own). */
function savedBy(columns) {
  return columns
    .filter((col) => col.type !== "readonly" && col.type !== "who")
    .flatMap((col) => fieldsOf(col))
    .map((col) => col.fieldName);
}

/**
 * What must be given before a row is added, as its table and add_to_setup (API-1.50) each hold
 * it: of the fields an AI sets on the kind, the ones its table requires that its blank row
 * (starts) doesn't already fill, and the ones its description requires. The record a row is made
 * under is left out: a table fills it from where the row is added (a group's division is the
 * section it is added in), and the AI names it (add_to_setup's division for a group).
 */
function requiredBoth(term, columns, starts) {
  const example = kinds.find((k) => k.kind === term);
  const parent = bare(setupKind(term).parent);
  const settable = new Map(
    example.fields
      .filter((f) => f.field !== parent)
      .map((f) => [f.name, f.field])
  );
  const byTable = columns
    .filter((col) => col.type !== "readonly" && col.type !== "who")
    .flatMap((col) => fieldsOf(col))
    .filter((col) => col.required && starts[col.fieldName] === undefined)
    .map((col) => bare(col.fieldName))
    .filter((field) => [...settable.values()].includes(field))
    .sort();
  const described = example.required
    .map((name) => settable.get(name))
    .filter(Boolean)
    .sort();
  return { byTable, described };
}

const terms = buildTerms([]);

const SETUP = nsRecord({
  season: { Id: "s1", Name: "Summer", Camp__c: "c1" },
  weeks: [{ Id: "w1", Name: "Week 1" }],
  locationTypes: [{ Id: "lt1", Name: "Field" }],
  locations: [{ Id: "l1", Name: "Lake", LocationType__c: "lt1" }],
  staff: [{ Id: "st1", Name: "Avi" }],
  activities: [{ Id: "a1", Name: "Canoeing", Location__c: "l1" }],
  programs: [
    {
      program: { Id: "p1", Name: "Main", Monday__c: true },
      timeBlocks: [
        { Id: "t1", Name: "Period 1" },
        { Id: "t2", Name: "Period 2" }
      ],
      divisions: [
        {
          division: { Id: "d1", Name: "Juniors" },
          groups: [{ Id: "g1", Name: "Bunk 1" }]
        }
      ],
      fixedActivities: [],
      recurringActivities: []
    }
  ],
  special: { specialDays: [], specialEvents: [], briefs: [] },
  electives: { sets: [], offerings: [], linkedChoices: [] }
});

describe("shared setup-kinds description", () => {
  it("describes the kinds the server describes, in its order", () => {
    expect(SETUP_KINDS.map((k) => k.term)).toEqual(kinds.map((k) => k.kind));
  });

  it.each(kinds.map((k) => [k.kind, k]))("a %s", (term, example) => {
    const kind = setupKind(term);
    expect(setupKind(kind.object)).toBe(kind);
    expect({
      object: bare(kind.object),
      parent: bare(kind.parent),
      order: bare(kind.order),
      named: kind.named,
      saves: kind.saves.map(bare).sort()
    }).toEqual({
      object: example.object,
      parent: example.parent,
      order: example.order,
      named: example.named,
      // What an AI sets, and what it sets elsewhere (API-1.49): together, what the screens save.
      saves: [...example.fields, ...example.elsewhere]
        .map((f) => f.field)
        .sort()
    });
    expect(orderField(kind.object)).toBe(kind.order);
  });

  it("starts a table's blank row under its parent, as a new row of its kind starts", () => {
    kinds.forEach((example) => {
      if (!example.parent) {
        return;
      }
      const row = newRowIn(example.kind, "x1");
      const { [setupKind(example.kind).parent]: parent, ...rest } = row;
      expect(parent).toBe("x1");
      expect(rest).toEqual(newRow(example.kind));
    });
  });
});

// API-1.49
describe("Camp Setup's tables save only what their kind's description names", () => {
  const who = new Map();
  it.each([
    ["Week", weekColumns()],
    ["Program", programColumns(SETUP, terms)],
    ["LocationType", locationTypeColumns()],
    ["Location", locationColumns(SETUP, terms)],
    ["StaffMember", staffColumns(SETUP, terms)],
    ["Activity", activityColumns(SETUP, terms, who)],
    ["SpecialDay", specialColumns(SETUP, terms, false)],
    ["SpecialEvent", specialColumns(SETUP, terms, true)],
    ["ElectiveSet", electiveSetColumns(SETUP, terms)],
    ["Offering", offeringColumns(SETUP, terms, [], "es1", () => {})]
  ])("%s", (term, columns) => {
    const saved = savedBy(columns);
    expect(saved.length).toBeGreaterThan(0);
    const allowed = savable(term);
    expect(saved.filter((field) => !allowed.has(field))).toEqual([]);
    const { byTable, described } = requiredBoth(
      term,
      columns,
      newRowIn(term, "x1")
    );
    expect(byTable).toEqual(described);
  });

  it.each([
    ["timeBlocks"],
    ["divisions"],
    ["groups"],
    ["fixedActivities"],
    ["recurringActivities"]
  ])("a program's %s", async (show) => {
    const element = createElement("c-program", { is: Program });
    element.entry = SETUP.programs[0];
    element.terms = terms;
    element.show = show;
    element.weeks = SETUP.weeks;
    element.weekExceptions = [];
    element.locations = SETUP.locations;
    document.body.appendChild(element);
    await flush();
    const tables = [...element.shadowRoot.querySelectorAll("c-editable-table")];
    expect(tables.length).toBeGreaterThan(0);
    tables.forEach((table) => {
      const kind = setupKind(table.objectApiName);
      expect(kind).toBeDefined();
      const allowed = savable(kind.term);
      const sent = [
        ...savedBy(table.columns),
        ...Object.keys(table.newRowDefaults || {})
      ];
      expect(sent.filter((field) => !allowed.has(field))).toEqual([]);
      const { byTable, described } = requiredBoth(
        kind.term,
        table.columns,
        table.newRowDefaults || {}
      );
      expect(byTable).toEqual(described);
    });
    document.body.removeChild(element);
  });
});
