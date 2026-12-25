/**
 * Linked choices beside the Electives list (Apex LinkedChoicesController): where a set sits in the
 * week, and one gesture saved. What a gesture may change is the core's to say (ELECT-4.12); this reads
 * what it asks, and says its no in today's words.
 */
import type { Failure } from "../../../screens/records/failure.ts";
import type { SeasonSetup } from "../../../screens/records/setup.ts";
import {
  archivedRefusal,
  BRING_IT_BACK
} from "../../../screens/setup/season.ts";
import {
  timeOf,
  dateOf,
  WEEKDAYS,
  weekdayOf,
  type Weekday
} from "../../../screens/setup/weekdays.ts";
import type { CampInTab } from "./camp.ts";
import { asked, electiveTimes } from "./elective-core.ts";
import { APPLIES_TO, type LinkedChoice, type Period } from "./elective-rows.ts";
import { byText } from "./elective-run.ts";
import { refusalFromServer, thrown, type FromServer } from "./errors.ts";
import type { Here, Row } from "./here.ts";
import { newId } from "./setup-edit.ts";
import { linkedChoicesOf } from "./setup-rows.ts";
import { sayDay } from "../../../screens/setup/day-words.ts";
import { setupWordsOf, type Words } from "./words.ts";

interface Cell {
  readonly weekday: Weekday;
  readonly blockId: string;
  readonly divisionIds: readonly string[];
}
export interface Places {
  readonly cells: readonly Cell[];
  readonly complete: boolean;
}

/** Every weekday and time block where some schedule that isn't a saved version holds the set. */
export async function placesOf(
  { camp, schedules }: Here,
  electiveSet: unknown
): Promise<Places> {
  const built = await schedules();
  const setup = (await camp.seasons()).find(({ electiveSets }) =>
    electiveSets.some(({ id }) => id === electiveSet)
  );
  if (setup === undefined) {
    return { cells: [], complete: true };
  }
  const days = built
    .filter(
      ({ status, program }) =>
        status !== "Version" && setup.programs.some(({ id }) => id === program)
    )
    .flatMap((one) => one.days);
  const divisionOf = new Map(
    setup.groups.map(({ id, division }) => [id, division])
  );
  // A group deleted since still says where the set sits, with no division.
  const groups = [
    ...new Set(days.flatMap((day) => day.groups.map(({ id }) => id)))
  ].map((id) => ({ id, division: divisionOf.get(id) ?? null }));
  const { cells } = await electiveTimes(camp, setup, {
    electiveSet: electiveSet as string,
    days,
    groups,
    offerings: []
  });
  const at = new Map<string, Set<string>>();
  for (const cell of cells) {
    const [day = "", block = "", , group = ""] = cell.split("|");
    const key = `${weekdayOf(day)}|${block}`;
    const divisions = at.get(key) ?? new Set();
    at.set(key, divisions);
    const division = divisionOf.get(group);
    if (division !== undefined) {
      divisions.add(division);
    }
  }
  return {
    cells: byText([...at], ([key]) => key).map(([key, divisions]) => {
      const [weekday, blockId = ""] = key.split("|");
      return {
        weekday: weekday as Weekday,
        blockId,
        divisionIds: [...divisions].sort()
      };
    }),
    complete: true
  };
}

/** One gesture as the screen sends it (LinkedChoiceSaves.Edit). */
interface Edit {
  readonly id: string | null;
  readonly offeringId: string | null;
  readonly name: string | null;
  readonly appliesTo: LinkedChoice["appliesTo"] | null;
  readonly seenName: string | null;
  readonly seenAppliesTo: string | null;
  readonly periodsOn: readonly Period[];
  readonly periodsOff: readonly Period[];
  readonly seenPeriods: readonly Period[];
  readonly divisionsOn: readonly string[];
  readonly divisionsOff: readonly string[];
}

const notSent = (what: string): FromServer =>
  refusalFromServer(`${what} could not be sent. Try again.`);

function editIn(sent: unknown): Edit {
  let read: unknown;
  try {
    read = JSON.parse(String(sent));
  } catch {
    // Said below, as anything else that isn't a change is.
  }
  if (typeof read !== "object" || read === null) {
    throw notSent("That change");
  }
  const edit = read as Row;
  const text = (field: string): string | null => {
    const value = edit[field];
    return typeof value === "string" && value !== "" ? value : null;
  };
  const listed = (field: string): readonly unknown[] =>
    (edit[field] ?? []) as readonly unknown[];
  const periods = (field: string): Period[] =>
    (listed(field) as readonly Row[]).map(({ weekday, blockId }) => ({
      weekday: weekday as Weekday,
      timeBlock: blockId as string
    }));
  const appliesTo = text("appliesTo");
  const known = APPLIES_TO.find((one) => one === appliesTo) ?? null;
  if (
    (text("id") === null && text("offeringId") === null) ||
    known !== appliesTo
  ) {
    throw notSent("That change");
  }
  const periodsOn = periods("periodsOn");
  if (
    periodsOn.some(
      ({ weekday, timeBlock }) => !WEEKDAYS.includes(weekday) || !timeBlock
    )
  ) {
    throw notSent("That time");
  }
  return {
    id: text("id"),
    offeringId: text("offeringId"),
    // Blank is a name too: one that is refused.
    name: typeof edit["name"] === "string" ? edit["name"] : null,
    appliesTo: known,
    seenName: (edit["seenName"] ?? null) as string | null,
    seenAppliesTo: (edit["seenAppliesTo"] ?? null) as string | null,
    periodsOn,
    periodsOff: periods("periodsOff"),
    seenPeriods: periods("seenPeriods"),
    divisionsOn: listed("divisionsOn") as readonly string[],
    divisionsOff: listed("divisionsOff") as readonly string[]
  };
}

/** The linked choice a gesture is about, or the offering a new one is made under. */
interface About {
  readonly setup: SeasonSetup;
  readonly offering: SeasonSetup["offerings"][number];
  readonly choice: LinkedChoice | null;
}

async function aboutOf(camp: CampInTab, edit: Edit): Promise<About> {
  const seasons = await camp.seasons();
  const choice =
    edit.id === null
      ? null
      : (camp.kept("linkedChoices").find(({ id }) => id === edit.id) ?? null);
  const offeringId = edit.id === null ? edit.offeringId : choice?.offering;
  for (const setup of seasons) {
    const offering = setup.offerings.find(({ id }) => id === offeringId);
    if (offering !== undefined) {
      return { setup, offering, choice };
    }
  }
  const words = setupWordsOf(edit.id === null ? [] : await camp.campWords());
  throw refusalFromServer(
    `That ${words.sIn(edit.id === null ? "Offering" : "LinkedChoice")} is no longer there. Reload the page.`
  );
}

const APPLIES_SAID = {
  All: "All",
  OnlyThese: "Only these",
  AllExcept: "All except"
} as const;

/** Refuses a name or who it applies to that someone changed since it was seen (LinkedChoiceSeen). */
function refuseChanged(edit: Edit, choice: LinkedChoice): void {
  const isChanged = (
    seen: string | null,
    now: string,
    wanted: string | null
  ): boolean => {
    if (wanted === null) {
      return false;
    }
    if (seen === null) {
      throw refusalFromServer("These screens can't save that.");
    }
    return now !== seen && now !== wanted;
  };
  const now = [
    ...(isChanged(edit.seenName, choice.name, edit.name?.trim() ?? null)
      ? [`it is now called "${choice.name}"`]
      : []),
    ...(isChanged(edit.seenAppliesTo, choice.appliesTo, edit.appliesTo)
      ? [`"${choice.name}" now applies to ${APPLIES_SAID[choice.appliesTo]}`]
      : [])
  ];
  if (now.length > 0) {
    throw refusalFromServer(
      `Changed by someone else since you opened it: ${now.join("; ")}.`
    );
  }
}

const NOTHING = " Nothing was changed.";
const MOST_NAME = 80;

/** The core's no, in the sentence today's checks say it with. */
function sentence(
  failure: Failure,
  edit: Edit,
  about: About | null,
  words: Words
): FromServer {
  if (failure.kind !== "refused") {
    return thrown(failure);
  }
  const { problem } = failure;
  if (problem.says === "nameTooLong") {
    return refusalFromServer(
      `"${edit.name?.trim().slice(0, MOST_NAME) ?? ""}…" is longer than ${String(MOST_NAME)} characters.${NOTHING}`
    );
  }
  if (about === null) {
    return thrown(failure);
  }
  const { setup, choice, offering } = about;
  const set =
    setup.electiveSets.find(({ id }) => id === offering.electiveSet)?.name ??
    "";
  if (problem.says === "divisionsWhileAll") {
    return refusalFromServer(
      `${choice === null ? "It" : `"${choice.name}"`} applies to All, so it names no ${words.pIn("Division")}.${NOTHING}`
    );
  }
  const said = problem as unknown as {
    readonly period?: { readonly weekday: Weekday; readonly block: string };
    readonly division?: string;
  };
  if (said.period !== undefined) {
    const { weekday, block } = said.period;
    const named = setup.timeBlocks.find(({ id }) => id === block)?.name;
    return refusalFromServer(
      `${set} isn't at ${weekdaySaid(setup, weekday)}${named === undefined ? "" : ` ${named}`} on any schedule.${NOTHING}`
    );
  }
  if (said.division !== undefined) {
    const named = setup.divisions.find(({ id }) => id === said.division)?.name;
    return refusalFromServer(
      `${set} has no ${words.sIn("Division")}${named === undefined ? "" : ` "${named}"`} to choose here.${NOTHING}`
    );
  }
  return thrown(failure);
}

const A_MONDAY = "2024-01-01";
/** "Friday", or "Day 5" where the season numbers its days (DayWords.sayWeekday). */
const weekdaySaid = (setup: SeasonSetup, weekday: Weekday): string =>
  sayDay(
    setup,
    dateOf(timeOf(A_MONDAY) + WEEKDAYS.indexOf(weekday) * 86_400_000)
  );

const periodAsAsked = ({ weekday, timeBlock }: Period): Row => ({
  weekday,
  block: timeBlock
});

/** Why the core won't have this gesture, or null. */
async function whyNot(
  camp: CampInTab,
  edit: Pick<Edit, "name"> & Partial<Edit>,
  about: About | null,
  places: Places
): Promise<Failure | null> {
  const choice = about?.choice ?? null;
  const reply = await asked<object>(camp, {
    call: "linkedChoiceEdit",
    name: edit.name,
    choice:
      choice === null
        ? null
        : {
            appliesTo: choice.appliesTo,
            periods: choice.periods.map(periodAsAsked),
            divisions: choice.divisions
          },
    appliesTo: edit.appliesTo ?? null,
    periodsOn: (edit.periodsOn ?? []).map(periodAsAsked),
    seenPeriods: (edit.seenPeriods ?? []).map(periodAsAsked),
    divisionsOn: edit.divisionsOn ?? [],
    divisionsOff: edit.divisionsOff ?? [],
    placed: {
      complete: places.complete,
      cells: places.cells.map(({ weekday, blockId, divisionIds }) => ({
        weekday,
        block: blockId,
        divisions: divisionIds
      }))
    },
    set: { season: about?.setup.season.id ?? null },
    // Every division found is of the set's season.
    divisions: (about?.setup.divisions ?? []).map(({ id, noDivision }) => ({
      id,
      season: about?.setup.season.id,
      noDivision
    }))
  });
  return "failure" in reply ? reply.failure : null;
}

/** What is ticked is added once, what is unticked is taken away, and nothing else moves. */
function ticked<T>(
  had: readonly T[],
  on: readonly T[],
  off: readonly T[],
  keyOf: (one: T) => string
): T[] {
  const isOff = new Set(off.map(keyOf));
  const kept = had.filter((one) => !isOff.has(keyOf(one)));
  return [
    ...new Map([...kept, ...on].map((one) => [keyOf(one), one])).values()
  ];
}

/** The linked choice as this gesture makes it. */
function changed(camp: CampInTab, edit: Edit, about: About): LinkedChoice {
  const { offering, choice } = about;
  const others = linkedChoicesOf(camp, [{ id: offering.electiveSet }]);
  const was: LinkedChoice = choice ?? {
    id: newId(),
    name: "",
    electiveSet: offering.electiveSet,
    offering: offering.id,
    appliesTo: "All",
    sortOrder:
      Math.max(0, ...others.map(({ sortOrder }) => sortOrder ?? 0)) + 1,
    divisions: [],
    periods: []
  };
  return {
    ...was,
    name: edit.name?.trim() ?? was.name,
    appliesTo: edit.appliesTo ?? was.appliesTo,
    periods: ticked(
      was.periods,
      edit.periodsOn,
      edit.periodsOff,
      ({ weekday, timeBlock }) => `${weekday}|${timeBlock}`
    ),
    divisions: ticked(
      was.divisions,
      edit.divisionsOn,
      edit.divisionsOff,
      (id) => id
    )
  };
}

function refuseBlankName(edit: Edit, about: About, words: Words): void {
  const isNamed = edit.name === null ? about.choice !== null : edit.name.trim();
  if (!isNamed) {
    throw refusalFromServer(
      `Give the ${words.sIn("LinkedChoice")} a name: it is what a sheet says to choose it.`
    );
  }
}

/** Refuses any change in an archived season (WEEK-1.10). */
function refuseArchived(camp: CampInTab, { season }: SeasonSetup): void {
  if (camp.isArchived(season.id)) {
    throw refusalFromServer(`${archivedRefusal(season.name)} ${BRING_IT_BACK}`);
  }
}

const NOWHERE: Places = { cells: [], complete: true };

/** Saves one gesture, all or none, and answers the linked choice's id. */
export async function saveLinkedChoice(
  here: Here,
  sent: unknown
): Promise<string> {
  const { camp } = here;
  const edit = editIn(sent);
  const words = setupWordsOf(await camp.campWords());
  const tooLong = await whyNot(camp, { name: edit.name }, null, NOWHERE);
  if (tooLong !== null) {
    throw sentence(tooLong, edit, null, words);
  }
  for (;;) {
    // The core is waited for between looking and keeping: looked at again if anything was kept since.
    const seen = camp.saves();
    const about = await aboutOf(camp, edit);
    if (about.choice !== null) {
      refuseChanged(edit, about.choice);
    }
    refuseBlankName(edit, about, words);
    const places = await placesOf(here, about.offering.electiveSet);
    const why = await whyNot(camp, edit, about, places);
    if (camp.saves() !== seen) {
      continue;
    }
    if (why !== null) {
      throw sentence(why, edit, about, words);
    }
    refuseArchived(camp, about.setup);
    const row = changed(camp, edit, about);
    // A guess about its periods is forgotten in the same step when they change (SetupGuessTriggers).
    const before = linkedChoicesOf(camp, about.setup.electiveSets);
    camp.keep([
      { kind: "linkedChoices", id: row.id, row },
      ...camp.alongside({
        before: about.setup,
        after: about.setup,
        rows: [],
        picked: [],
        linked: {
          before,
          after: [...before.filter(({ id }) => id !== row.id), row]
        }
      })
    ]);
    return row.id;
  }
}
