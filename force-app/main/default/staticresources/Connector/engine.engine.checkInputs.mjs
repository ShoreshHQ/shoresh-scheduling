/**
 * What checkWeek needs from the season's setup (the records every screen gets), read into its
 * model's shapes. Activities and places are read by the engine's own readers (setup.js), so both
 * schedules see the same rules. Written for Manual Build part 3; moved here with checks.js.
 */
import { CHILDREN, FIELD, childRows } from "./engine.schema.schema.mjs";
import {
  readActivities as readCatalog,
  readLocations as readPlaces,
  shortWeekMinimums
} from "./engine.engine.setup.mjs";

/**
 * Each activity by Id, in SortOrder then Id order, as the engine reads it; with shortWeek (the
 * camp's choice, campShortWeek) and the week's number of days, each weekly minimum as this
 * week has it (WEEK-4.2, shortWeekMinimums).
 */
export function readActivities(records, shortWeek = null, weekDays = 0) {
  return new Map(
    shortWeekMinimums(
      readCatalog(records, [], null).running,
      shortWeek,
      weekDays
    ).map((a) => [a.id, a])
  );
}

/**
 * Each place by Id: { name, fit (how many groups fit at once, at least 1), area (its area of
 * camp as compared, setup.js areaKey, or null) }.
 */
export function readLocations(records) {
  const { fit, names, areas } = readPlaces(records);
  return new Map(
    [...fit].map(([id, groupsThatFit]) => [
      id,
      { name: names.get(id), fit: groupsThatFit, area: areas.get(id) || null }
    ])
  );
}

/**
 * From a program's setup: each group's division, and where each fixed and recurring activity
 * takes place (each object's own field: the two share a local name but are different fields).
 */
export function readProgram(entry) {
  const divisions = new Map();
  ((entry && entry.divisions) || []).forEach((division) =>
    (division.groups || []).forEach((grp) =>
      divisions.set(grp.Id, grp[FIELD.Group.Division] || null)
    )
  );
  const setTimeLocations = new Map();
  ((entry && entry.fixedActivities) || []).forEach((r) =>
    setTimeLocations.set(r.Id, r[FIELD.FixedActivity.Location] || null)
  );
  ((entry && entry.recurringActivities) || []).forEach((r) =>
    setTimeLocations.set(r.Id, r[FIELD.RecurringActivity.Location] || null)
  );
  return { divisions, setTimeLocations };
}

/**
 * Where every activity is, whether or not it runs this week: one off this week but still on the
 * grid is at its place (GEN-2.10, GEN-9.12). Id -> { locationId }.
 */
export function everyActivity(records) {
  return new Map(
    (records || []).map((r) => [
      r.Id,
      { locationId: r[FIELD.Activity.Location] || null }
    ])
  );
}

const OFFERING = FIELD.Offering;
const WHO = FIELD.ActivityEligibility;

/**
 * Where everything on a special day takes place (checks.js withSpecialDays), as Finalize reads it
 * (Apex ElectivePlaces): every activity at its place, whether or not it runs this week, and every
 * program's fixed and recurring activities, since a special day is the whole camp's.
 */
export function specialDayModel({
  activities,
  programs,
  locations,
  electivePlaces
}) {
  return {
    activities: everyActivity(activities),
    setTimeLocations: new Map(
      (programs || []).flatMap((entry) => [
        ...readProgram(entry).setTimeLocations
      ])
    ),
    locations,
    electivePlaces
  };
}

/** Each group of a season's programs by Id: { division, none (it is in No division, DIV-1.1) }. */
function divisionOfGroups(programs) {
  const groups = new Map();
  (programs || []).forEach((entry) =>
    (entry.divisions || []).forEach(({ division, groups: inIt }) =>
      (inIt || []).forEach((grp) =>
        groups.set(grp.Id, {
          division: division.Id,
          none: !!division[FIELD.Division.NoDivision]
        })
      )
    )
  );
  return groups;
}

/**
 * Where each elective set takes place (ADR 0018 slice E5; desktop engine/electiveOccupancy.js):
 * the places of its confirmed offerings' activities (a proposed one has no campers there; 0 or
 * blank seats don't close one, Greg 2026-10-26: the seat run uses no limit). offerings: the
 * season's Offering__c records (setup.electives.offerings); activities: its Activity__c records
 * with who can do each; programs: its programs' divisions and groups (setup.programs).
 *
 * Returns set Id -> [{ activityId, locationId, sessionOf }], in the offerings' order. The groups
 * taking one elective at one time are one group at its place, not one each: only the campers who
 * chose it are there (GEN-2.2, Greg 2026-12-11). sessionOf(groupId) says which groups those are
 * (ELECT-4.10): the groups of one division, or all those in No division, give the same answer; a
 * group the elective isn't open to gives null; a group not in the programs is on its own.
 */
export function readElectivePlaces(
  offerings,
  activities,
  programs,
  closed = []
) {
  const closedIds = new Set(closed || []);
  const placeOf = new Map(
    (activities || []).map((r) => [r.Id, r[FIELD.Activity.Location] || null])
  );
  const whoOf = new Map(
    (activities || []).map((r) => [
      r.Id,
      childRows(r, CHILDREN.Activity.Eligibilities)
    ])
  );
  const groups = divisionOfGroups(programs);
  const places = new Map();
  (offerings || []).forEach((offering) => {
    const activityId = offering[OFFERING.Activity];
    const locationId = placeOf.get(activityId);
    // A closed elective takes no room at its place (ELECT-4.13): its activity or its place is closed.
    if (
      !locationId ||
      offering[OFFERING.Proposed] ||
      closedIds.has(activityId) ||
      closedIds.has(locationId)
    ) {
      return;
    }
    const setId = offering[OFFERING.ElectiveSet];
    const list = places.get(setId) || [];
    const who = whoOf.get(activityId);
    list.push({
      activityId,
      locationId,
      sessionOf: (groupId) => {
        const grp = groups.get(groupId);
        if (!grp) {
          return groupId;
        }
        const open =
          !who.length ||
          who.some(
            (row) =>
              row[WHO.Group] === groupId || row[WHO.Division] === grp.division
          );
        if (!open) {
          return null;
        }
        return grp.none ? "none" : grp.division;
      }
    });
    places.set(setId, list);
  });
  return places;
}
