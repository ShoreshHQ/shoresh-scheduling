/**
 * Why a row of setup can't be deleted yet, said with every place that still uses it and what to do
 * there first (Apex InUse, SetTimeInUse, ElectivesInUse).
 */
import { specialItemInUse } from "../../../../screens/setup/special-items.ts";
import type { FullSetup } from "../shared/setup-rows.ts";
import { quoted, thatOrThose, type Use } from "../shared/in-use-words.ts";
import { electiveUses, seatsInSet, type Runs } from "../elective-uses.ts";
import type { Term } from "../shared/fields.ts";
import type { Words } from "../shared/words.ts";

const YET = "This can't be deleted yet: ";
interface NamedRow {
  readonly name: string;
}
const namesOf = (rows: readonly NamedRow[]): string[] =>
  rows.map(({ name }) => name).sort((a, b) => a.localeCompare(b));
const nameIn = (
  rows: readonly (NamedRow & { readonly id: string })[],
  id: string
): NamedRow[] => rows.filter((one) => one.id === id);

const firstFix = (uses: readonly Use[]): string | null =>
  uses.length === 0
    ? null
    : `${YET}${uses.map(({ part }) => part).join(", and ")}. First ${uses.map(({ fix }) => fix).join(" and ")}, then delete it.`;

const oneOr = (names: readonly string[], one: string, many: string): string =>
  names.length === 1 ? one : many;

/** The divisions and groups that go with it, itself among them. */
function whoGoes(now: FullSetup, term: Term, id: string): Set<string> {
  const divisions = now.divisions
    .filter((one) => one.id === id || one.program === id)
    .map((one) => one.id);
  const groups = now.groups
    .filter((one) => one.id === id || divisions.includes(one.division))
    .map((one) => one.id);
  return new Set(term === "Group" ? [id] : [...divisions, ...groups]);
}

/** Whether an elective set is for it, or for what goes with it. */
export function isWhoASetIsFor(
  now: FullSetup,
  term: Term,
  id: string
): boolean {
  if (term !== "Group" && term !== "Division" && term !== "Program") {
    return false;
  }
  const goes = whoGoes(now, term, id);
  return now.whoRows.some(
    ({ electiveSet, division, group }) =>
      electiveSet !== null && goes.has(division ?? group ?? "")
  );
}

function inWhoCanDoIt(
  now: FullSetup,
  words: Words,
  term: Term,
  id: string
): string | null {
  const goes = whoGoes(now, term, id);
  const names = namesOf(
    now.eligibilities
      .filter(({ division, group }) => goes.has(division ?? group ?? ""))
      .flatMap(({ activity }) => nameIn(now.activities, activity))
  );
  if (names.length === 0) {
    return null;
  }
  const what =
    term === "Program"
      ? `some of its ${words.pIn("Division")} or ${words.pIn("Group")} are`
      : term === "Division"
        ? `it (or one of its ${words.pIn("Group")}) is`
        : "it is";
  return `${YET}${what} in "Who can do it" for ${quoted(names)}. Change who can do ${thatOrThose(words, "Activity", names)} first, then delete it.`;
}

function inWhoItCovers(
  now: FullSetup,
  words: Words,
  term: Term,
  id: string
): string | null {
  const goes = whoGoes(now, term, id);
  const names = [
    ...new Set(
      namesOf(
        now.whoRows
          .filter(
            ({ recurringActivity, division, group }) =>
              recurringActivity !== null && goes.has(division ?? group ?? "")
          )
          .flatMap(({ recurringActivity }) =>
            nameIn(now.recurringActivities, recurringActivity ?? "")
          )
      )
    )
  ];
  return names.length === 0
    ? null
    : `${YET}${term === "Division" ? `it (or one of its ${words.pIn("Group")}) is` : "it is"} in who ${quoted(names)}${oneOr(names, " covers", " cover")}. Change who ${oneOr(names, "it covers", "they cover")} on the ${words.p("RecurringActivity")} screen first, then delete it.`;
}

function setInIt(now: FullSetup, words: Words, id: string): string | null {
  const its = (
    rows: FullSetup["fixedActivities"] | FullSetup["recurringActivities"]
  ): NamedRow[] => rows.filter(({ program }) => program === id);
  const [fixed, recurring] = [
    its(now.fixedActivities),
    its(now.recurringActivities)
  ];
  const names = [...new Set(namesOf([...fixed, ...recurring]))];
  if (names.length === 0) {
    return null;
  }
  const screens = [
    ...(fixed.length > 0 ? [words.p("FixedActivity")] : []),
    ...(recurring.length > 0 ? [words.p("RecurringActivity")] : [])
  ].join(" or ");
  return `${YET}${quoted(names)}${oneOr(names, " is", " are")} set in it. Delete ${oneOr(names, "it", "them")} on the ${screens} screen first, then delete this.`;
}

function startsInIt(now: FullSetup, words: Words, id: string): string | null {
  const its = (
    rows: FullSetup["fixedActivities"] | FullSetup["recurringActivities"]
  ): string[] => namesOf(rows.filter(({ timeBlock }) => timeBlock === id));
  const names = [...its(now.fixedActivities), ...its(now.recurringActivities)];
  return names.length === 0
    ? null
    : `${YET}${quoted(names)}${oneOr(names, " starts", " start")} in it. First choose another ${words.sIn("TimeBlock")} for ${oneOr(names, "it", "them")}, then delete it.`;
}

function happensHere(now: FullSetup, words: Words, id: string): string | null {
  const at = (
    rows: readonly (NamedRow & { readonly location: string | null })[]
  ): string[] => namesOf(rows.filter(({ location }) => location === id));
  const activities = at(now.activities);
  const events = at(now.specialEvents);
  const setTimes = [...at(now.fixedActivities), ...at(now.recurringActivities)];
  const here = (names: readonly string[]): string =>
    `${quoted(names)}${oneOr(names, " happens", " happen")} here`;
  const another = `choose another ${words.sIn("Location")} for`;
  return firstFix([
    ...(activities.length > 0
      ? [
          {
            part: here(activities),
            fix: `${another} ${thatOrThose(words, "Activity", activities)}`
          }
        ]
      : []),
    ...(setTimes.length > 0
      ? [
          {
            part: here(setTimes),
            fix: `${another} ${oneOr(setTimes, "it", "them")} on the ${words.p("FixedActivity")} or ${words.p("RecurringActivity")} screen`
          }
        ]
      : []),
    ...(events.length > 0
      ? [
          {
            part: here(events),
            fix: `${another} ${thatOrThose(words, "SpecialEvent", events)}`
          }
        ]
      : [])
  ]);
}

function isRainPlan(now: FullSetup, words: Words, id: string): string | null {
  const names = namesOf(
    now.activities.filter(({ rainPlan }) => rainPlan === id)
  );
  return firstFix(
    names.length === 0
      ? []
      : [
          {
            part: `it is the ${words.sIn("RainPlan")} for ${quoted(names)}`,
            fix: `choose another ${words.sIn("RainPlan")} there`
          }
        ]
  );
}

function isOffered(now: FullSetup, words: Words, id: string): string | null {
  const names = namesOf(
    now.offerings
      .filter(({ activity }) => activity === id)
      .flatMap(({ electiveSet }) => nameIn(now.electiveSets, electiveSet))
  );
  return firstFix(
    names.length === 0
      ? []
      : [
          {
            part: `it is offered in ${quoted(names)}`,
            fix: `take it off ${thatOrThose(words, "ElectiveSet", names)}`
          }
        ]
  );
}

/** Null when nothing uses it, so it may go. */
export function whyInUse(
  now: FullSetup,
  words: Words,
  term: Term,
  id: string,
  runs: Runs
): string | null {
  if (term === "ElectiveSet") {
    return seatsInSet(now, words, id, runs);
  }
  const why =
    {
      Group: [inWhoCanDoIt, inWhoItCovers],
      Division: [inWhoCanDoIt, inWhoItCovers],
      Program: [inWhoCanDoIt]
    }[term as string]?.map((ask) => ask(now, words, term, id)) ?? [];
  if (term === "Program") {
    why.push(setInIt(now, words, id));
  } else if (term === "TimeBlock") {
    why.push(startsInIt(now, words, id));
  } else if (term === "Location") {
    why.push(happensHere(now, words, id));
  } else if (term === "Activity") {
    why.push(isRainPlan(now, words, id), isOffered(now, words, id));
  }
  if (term === "SpecialDay" || term === "SpecialEvent") {
    return specialItemInUse(term, id, now, words);
  }
  why.push(firstFix(electiveUses(now, words, term, id, runs)));
  const [first, ...more] = why.filter((one) => one !== null);
  return first === undefined
    ? null
    : [first, ...more.map((one) => one.slice(YET.length))].join(" Also, ");
}
