/**
 * One description per kind of record the setup screens save (Camp Setup's tables, the season
 * form, the Electives list): its object, the record it is made under (set on a new row, never
 * changed after), the field its table orders it by, whether its name is saved with it, and
 * every other field the screens save on it. The server saves exactly these (SetupKinds, read by
 * ScreenSaves) and an AI sets them by plain name (AgentSetupFields): Apex and the screens can't
 * share code, so staticresources/SetupKinds.json holds the same description, and both sides'
 * tests run it (setupKinds.test.js, SetupKindsTest). A table that shows a field this doesn't name
 * would have its save refused.
 */
import { FIELD, OBJECT } from "c/schema";
import { newRow } from "c/newRows";

const DAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday"
];

/** fields: an object's fields (c/schema); names: their keys there. */
const pick = (fields, names) => names.map((name) => fields[name]);

function kind(term, parent, order, saves, named = true) {
  const fields = FIELD[term];
  return Object.freeze({
    term,
    object: OBJECT[term],
    parent: parent ? fields[parent] : null,
    order: order ? fields[order] : null,
    named,
    saves: Object.freeze(pick(fields, saves))
  });
}

// In the screens' order.
const KINDS = [
  kind("Camp", null, null, []),
  kind("Season", "Camp", null, [
    "StartDate",
    "EndDate",
    "Status",
    "ShrinkShortWeek",
    "NumberedDays"
  ]),
  kind("Week", "Season", "SortOrder", ["StartDate", "EndDate"]),
  kind("Program", "Season", "SortOrder", DAYS),
  kind("Division", "Program", "SortOrder", []),
  // A group may also move to another division of its own program.
  kind("Group", "Division", "SortOrder", ["Division", "Availability"]),
  kind("TimeBlock", "Program", "SortOrder", [
    "StartTime",
    "EndTime",
    "PartOfDay"
  ]),
  kind("LocationType", "Season", "SortOrder", []),
  kind("Location", "Season", "SortOrder", [
    "LocationType",
    "GroupsThatFit",
    "Area",
    "Notes"
  ]),
  kind("StaffMember", "Season", "SortOrder", ["Notes"]),
  // The activity's "more rules" are saved by its details panel, not its row.
  kind("Activity", "Season", "SortOrder", [
    "Location",
    "Length",
    "TimesPerWeekMin",
    "TimesPerWeekMax",
    "NoWeeklyMax",
    "Priority",
    "Outdoor",
    "RainPlan",
    "GroupsAtOnce",
    "NoGroupLimit"
  ]),
  kind("FixedActivity", "Program", "SortOrder", [
    "TimeBlock",
    "LastTimeBlock",
    "Length",
    "EarlyDay",
    "EarlyBlocks",
    "Location"
  ]),
  kind("RecurringActivity", "Program", "SortOrder", [
    "TimeBlock",
    "LastTimeBlock",
    "Length",
    "Location",
    ...DAYS
  ]),
  kind("SpecialDay", "Season", "SortOrder", ["Notes"]),
  kind("SpecialEvent", "Season", "SortOrder", ["Location", "Notes"]),
  // Its time (repo ADR 0027): a time block, its last block and its days.
  kind("ElectiveSet", "Season", null, ["TimeBlock", "LastTimeBlock", ...DAYS]),
  // Its name is a number that means nothing: it is its activity's.
  kind(
    "Offering",
    "ElectiveSet",
    null,
    ["Activity", "Seats", "NoSeatLimit", "MinimumToRun", "Proposed"],
    false
  )
];

const BY_TERM = new Map(KINDS.map((k) => [k.term, k]));
const BY_OBJECT = new Map(KINDS.map((k) => [k.object, k]));

/** Every kind, in the screens' order. */
export const SETUP_KINDS = Object.freeze(KINDS);

/** The kind of that model term ("Week") or object (OBJECT.Week); undefined for another. */
export function setupKind(termOrObject) {
  return BY_TERM.get(termOrObject) || BY_OBJECT.get(termOrObject);
}

/** The field a table of that object orders its rows by; null for one with none. */
export function orderField(objectApiName) {
  const found = BY_OBJECT.get(objectApiName);
  return found ? found.order : null;
}

/**
 * What a table's blank row starts with: the record it is made under (parentId: its season,
 * program or set), and what a new row of its kind starts with (c/newRows).
 */
export function newRowIn(term, parentId) {
  return { [BY_TERM.get(term).parent]: parentId, ...newRow(term) };
}
