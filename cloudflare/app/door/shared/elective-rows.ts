/**
 * What elective seats are made of, as this tab keeps it: the season's campers, a run (one set's seats
 * in one week, on one schedule), what each camper chose in it, who sits where, and the set's linked
 * choices (Apex Camper__c, ElectiveRun__c, Preference__c, Assignment__c, LinkedChoice__c). Bringing in
 * choices writes the first three. A blank is null, never left out.
 */
import { name, order, weekday } from "../../../../screens/records/records.ts";
import {
  date,
  id,
  list,
  oneOf,
  orNull,
  record,
  text,
  typed,
  whole,
  yes,
  type Of
} from "../../../../screens/records/shape.ts";

const MANY = 100_000;
const revision = whole(1, 1_000_000_000);
const at = text(40);

export const camper = record({
  id,
  season: id,
  name,
  camperNumber: orNull(text(80)),
  comment: orNull(text(32_768)),
  /** Taken out in the camp's other system: kept, but not seated (API-4.3). */
  withdrawn: yes
});
export type Camper = Of<typeof camper>;

/** An offering that did not run at a time (t): its activity (a), had (h) and needed (m). */
const dropped = record({
  t: text(400),
  a: id,
  h: whole(0, MANY),
  m: whole(0, MANY)
});

export const electiveRun = record({
  id,
  season: id,
  name,
  electiveSet: id,
  week: id,
  /** The schedule its seats are on: the week's draft or published one. */
  schedule: id,
  status: oneOf("Committed", "Final"),
  /** Goes up by one at every save of it, its seats and its choices. */
  revision,
  createdAt: at,
  sourceFile: orNull(text(255)),
  sourceFingerprint: orNull(text(64)),
  /** Where the set sat when seats were assigned; null until they are. */
  timesFingerprint: orNull(text(64)),
  dropped: list(dropped, MANY),
  /** The version of its schedule kept at Finalize. */
  finalSchedule: orNull(id),
  finalizedAt: orNull(at),
  newVersionOf: orNull(id)
});
export type ElectiveRun = Of<typeof electiveRun>;

/** One choice as the sheet gave it (Apex ChoicesImport.SheetChoice). */
export const choice = record({
  /** The name as written. */
  n: typed,
  /** The activity it is, and the set's linked choice; or the name being added. */
  a: orNull(id),
  l: orNull(id),
  add: orNull(typed),
  /** The rank; none for an unordered choice. */
  r: orNull(whole(0, MANY)),
  k: oneOf("ranked", "cell", "unordered"),
  /** The day and time block it is for, as written; none: the whole week. */
  d: orNull(typed),
  p: orNull(typed)
});
export type Choice = Of<typeof choice>;
const choices = list(choice, MANY);

/** One camper's choices in one run, and the group they are in that week. */
export const camperChoices = record({
  id,
  run: id,
  camper: id,
  group: orNull(id),
  choices,
  /** What was last brought in, whatever a person changed since. */
  importedChoices: orNull(choices),
  manualChange: yes
});
export type CamperChoices = Of<typeof camperChoices>;

export const seat = record({
  id,
  run: id,
  camper: id,
  group: orNull(id),
  date,
  timeBlock: id,
  offering: id,
  linkedChoice: orNull(id),
  locked: yes,
  byHand: yes,
  /** Copied at Finalize, so a final seat says what it was; null before. */
  activityName: orNull(text(255)),
  locationName: orNull(text(255)),
  groupName: orNull(text(255))
});
export type Seat = Of<typeof seat>;

const period = record({ weekday, timeBlock: id });
export type Period = Of<typeof period>;

export const APPLIES_TO = ["All", "OnlyThese", "AllExcept"] as const;
export const linkedChoice = record({
  id,
  name,
  electiveSet: id,
  offering: id,
  appliesTo: oneOf(...APPLIES_TO),
  sortOrder: order,
  /** The divisions it names; none matter while it applies to all. */
  divisions: list(id, MANY),
  periods: list(period, MANY)
});
export type LinkedChoice = Of<typeof linkedChoice>;
