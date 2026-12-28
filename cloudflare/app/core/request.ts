/**
 * What the Rust core is asked for a build, and its answer as the screen reads it. The screen brings
 * what the person has in front of them (the week, its locks, the option, all of it or only the open
 * cells); setup comes from the camp, and the request is the one the camp's own pages make
 * (screens/records/generate.ts), so both build the same week.
 */
import { generateRequest } from "../../../screens/records/generate.ts";
import type { CampWeek, Day } from "../../../screens/records/records.ts";

type Fields = Readonly<Record<string, unknown>>;
type Opened = (program: unknown, week: unknown) => Promise<CampWeek>;

let opened: Opened | undefined;
/** Where setup is read from (page/start.ts). */
export function buildsFrom(open: Opened): void {
  opened = open;
}

/** Everything today's builder is given: from the camp here, or taken from the screen. */
const CARRIED = new Set([
  "programId",
  "weekId",
  "option",
  "mode",
  "days",
  "locks",
  "terms",
  "groups",
  "timeBlocks",
  "activities",
  "eligibilities",
  "locations",
  "fixedActivities",
  "recurringActivities",
  "weekExceptions",
  "electiveOfferings",
  "replacedDates",
  // Their own schedules, which only the screen's check of the finished week reads (GEN-9.12).
  "specials",
  "programs",
  "otherPrograms",
  "firstDay",
  "shortWeek",
  // The week as it was imported, which the build is held to (GEN-8.19).
  "imported",
  "importedName"
]);
const isNothing = (value: unknown): boolean =>
  value === null ||
  value === undefined ||
  (typeof value === "object" && Object.values(value).every(isNothing));

interface ShownDay extends Omit<Day, "date" | "locks"> {
  readonly dateValue: string;
}
interface Lock {
  readonly date: string;
  readonly groupId: string;
  readonly blockId: string;
}

/** A day as the core reads it. The screen's locks name every cell a build keeps, locked or changed by hand. */
function dayOf(day: ShownDay, locks: readonly Lock[]): Day {
  const isKept = (group: string, block: string): boolean =>
    locks.some(
      (one) =>
        one.date === day.dateValue &&
        one.groupId === group &&
        one.blockId === block
    );
  // Its time blocks, groups and items go as they are, and come back so.
  return {
    ...day,
    date: day.dateValue,
    locks: day.groups.map((group) =>
      day.blocks
        .map((block) => (isKept(group.id, block.id) ? "1" : ""))
        .join(",")
    )
  };
}

/** The request for this build. It stops at anything that changes a week and isn't sent yet. */
export async function requestFor(input: Fields): Promise<string> {
  const more = Object.keys(input).filter(
    (name) => !CARRIED.has(name) && !isNothing(input[name])
  );
  if (more.length > 0 || opened === undefined) {
    throw new Error(`The core isn't sent this yet: ${more.join(", ")}`);
  }
  const week = await opened(input["programId"], input["weekId"]);
  const locks = input["locks"] as readonly Lock[];
  const days = (input["days"] as readonly ShownDay[]).map((day) =>
    dayOf(day, locks)
  );
  return generateRequest(
    {
      ...week,
      schedule: { ...week.schedule, days },
      // As the screen read them, for its own check of the finished week is against the same.
      otherPrograms: (input["otherPrograms"] ?? []) as CampWeek["otherPrograms"]
    },
    Number(input["option"]),
    input["mode"] === "fillOpen" ? "fillOpen" : "full",
    {
      name: (input["importedName"] ?? null) as string | null,
      days: ((input["imported"] ?? []) as readonly ShownDay[]).map((day) =>
        dayOf(day, [])
      )
    }
  );
}

/**
 * The core's reply to this input as c/engine's generateWeek answers it: each day with all the
 * screen's own day has (its locks, its rain), and no elective set with the mark the core was given
 * on it. Null when the core refused the request.
 */
export function weekIn(reply: string, input: Fields): Fields | null {
  const { answer } = JSON.parse(reply) as { readonly answer?: Fields };
  if (answer === undefined) {
    return null;
  }
  const days = answer["days"] as { readonly items: Fields[] }[] | undefined;
  const shown = input["days"] as readonly Fields[];
  return {
    ...answer,
    ...(days !== undefined && {
      days: days.map((day, d) => ({
        ...shown[d],
        ...day,
        items: day.items.map((item) =>
          Object.fromEntries(
            Object.entries(item).filter(([name]) => name !== "placed")
          )
        )
      }))
    })
  };
}
