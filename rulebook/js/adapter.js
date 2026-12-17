/**
 * The rulebook's adapter for today's JavaScript engine (rulebook/README.md, "The adapter").
 *
 * A case's camp is in the rulebook's neutral shape: the setup records keep their own words
 * (`division`, `timesPerWeekMin`, `offTimes`), never Salesforce's field names, and the camp's
 * words are the list buildTerms reads. engineInput() turns that into what generateWeek takes
 * today; neutralCamp() is the way back, used only when the cases are made (make.js). Record ids
 * go through unchanged, so the engine's tie-breaks (GEN-1.1: SortOrder, then id by character
 * code) order everything exactly as they did when the case was made.
 */
import { buildTerms } from "c/terms";
import { setDayNaming } from "c/dayNames";
import { nsName } from "test-support/namespace";

/** The input lists that hold setup records (record-shaped); everything else is already neutral. */
export const RECORD_LISTS = [
  "groups",
  "timeBlocks",
  "activities",
  "eligibilities",
  "locations",
  "fixedActivities",
  "recurringActivities",
  "weekExceptions",
  "electiveOfferings"
];

const PREFIX = /^[A-Za-z0-9]+__(?=[A-Za-z0-9]+__[cr]$)/;
const lower = (s) => s.charAt(0).toLowerCase() + s.slice(1);
const upper = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const isRecord = (v) =>
  v !== null && typeof v === "object" && !Array.isArray(v);

/**
 * The electives' programs ([{ divisions: [{ division, groups }] }]) are the engine's own shape
 * around records: only the division and the groups in it are records.
 */
function eachProgramRecord(programs, change) {
  return (programs || []).map((program) => ({
    ...program,
    divisions: (program.divisions || []).map((d) => ({
      ...d,
      division: change(d.division),
      groups: change(d.groups)
    }))
  }));
}

/** One Salesforce-shaped record (or list of them) in neutral words. */
function toNeutral(value) {
  if (Array.isArray(value)) {
    return value.map(toNeutral);
  }
  if (!isRecord(value)) {
    return value;
  }
  const out = {};
  for (const [rawKey, inner] of Object.entries(value)) {
    const key = rawKey.replace(PREFIX, "");
    let name;
    if (key === "Id" || key === "Name") {
      name = key.toLowerCase();
    } else if (/__c$/.test(key)) {
      name = lower(key.slice(0, -3));
      // A lookup with its parent beside it (StaffMember__c and StaffMember__r): one neutral
      // field holding the parent, whose id is the lookup.
      if (isRecord(value[rawKey.replace(/__c$/, "__r")])) {
        continue;
      }
    } else if (/__r$/.test(key)) {
      name = lower(key.slice(0, -3));
    } else {
      throw new Error(`Not a field the rulebook knows: ${rawKey}`);
    }
    out[name] = toNeutral(inner);
  }
  return out;
}

/** A neutral record (or list) as the engine reads it today. */
function toRecord(value) {
  if (Array.isArray(value)) {
    return value.map((v) => toRecord(v));
  }
  if (!isRecord(value)) {
    return value;
  }
  const out = {};
  for (const [key, inner] of Object.entries(value)) {
    if (key === "id" || key === "name") {
      out[upper(key)] = inner;
    } else if (Array.isArray(inner)) {
      out[nsName(`${upper(key)}__r`)] = toRecord(inner);
    } else if (isRecord(inner)) {
      out[nsName(`${upper(key)}__c`)] = inner.id;
      out[nsName(`${upper(key)}__r`)] = toRecord(inner);
    } else {
      out[nsName(`${upper(key)}__c`)] = inner;
    }
  }
  return out;
}

/** The engine's input, today's shape, made fresh from a case's neutral camp. */
export function engineInput(camp) {
  const input = JSON.parse(JSON.stringify(camp));
  for (const list of RECORD_LISTS) {
    if (input[list] !== undefined) {
      input[list] = toRecord(input[list]);
    }
  }
  if (input.programs !== undefined) {
    input.programs = eachProgramRecord(input.programs, toRecord);
  }
  if ("campWords" in input) {
    input.terms = buildTerms(input.campWords);
    delete input.campWords;
  }
  delete input.dayNaming;
  return input;
}

/**
 * Runs a build of the camp in its season's way of saying days (WEEK-1.5 to WEEK-1.7): a case's
 * `dayNaming` ({ numbered, firstDay }) is what a screen sets for its season before it builds
 * (c/dayNames setDayNaming); none, days are named. Put back afterwards.
 */
export function inSeason(camp, run) {
  setDayNaming(camp.dayNaming || null);
  try {
    return run();
  } finally {
    setDayNaming(null);
  }
}

/** The way back: an input the engine was given, in the rulebook's neutral shape. */
export function neutralCamp(input) {
  const camp = JSON.parse(JSON.stringify(input));
  for (const list of RECORD_LISTS) {
    if (camp[list] !== undefined) {
      camp[list] = toNeutral(camp[list]);
    }
  }
  if (camp.programs !== undefined) {
    camp.programs = eachProgramRecord(camp.programs, toNeutral);
  }
  return camp;
}
