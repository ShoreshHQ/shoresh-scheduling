/**
 * All a camp holds, a line for each thing, in the names its screens say; and what came to be different. So a
 * case says everything an action did, and anything else it did fails it.
 */
import {
  marksIn,
  saysByHand,
  saysLocked,
  slotsIn
} from "../../screens/records/slots.ts";
import type { Day } from "../../screens/records/records.ts";
import type { SeasonSetup } from "../../screens/records/setup.ts";
import { sayDay } from "../../screens/setup/day-words.ts";
import type { CampInTab } from "../app/door/shared/camp.ts";
import type { Facts } from "../app/door/shared/schedule-facts.ts";
import type { KeptKind } from "../app/door/shared/kept-kinds.ts";
// Once its names can be found (app-doors.ts).
import "./app-doors.ts";

const { KINDS } = await import("../app/door/shared/kept-kinds.ts");

/** Manual Build's draft in one piece. */
const WHOLE = "Manual Build, whole";

type Held = ReadonlyMap<string, string>;

/** What a cell holds and its marks: "Archery, locked, by hand". */
function cellsOf(
  day: Day,
  setup: SeasonSetup,
  where: string
): [string, string][] {
  const twins = setup.groups.filter(
    ({ name }, _, all) => all.filter((one) => one.name === name).length > 1
  );
  return day.groups.flatMap(({ id, name }, g) => {
    const twin = twins.find((one) => one.id === id);
    const division = setup.divisions.find((one) => one.id === twin?.division);
    const group = division === undefined ? name : `${name} (${division.name})`;
    const marks = marksIn(day, g);
    const row = (day.rows[g] ?? "").split(",");
    return slotsIn(day, g).map((_, b): [string, string] => {
      let from = b;
      while (row[from] === "^") {
        from -= 1;
      }
      const item = day.items[Number(row[from]) - 1];
      const mark = marks[b] ?? "";
      return [
        `${where}${group} · ${sayDay(setup, day.date)} · ${day.blocks[b]?.name ?? ""}`,
        [
          `${item?.name ?? "Open"}${from === b ? "" : " goes on"}`,
          ...(saysLocked(mark) ? ["locked"] : []),
          ...(saysByHand(mark) ? ["by hand"] : [])
        ].join(", ")
      ];
    });
  });
}

/** Why a schedule was kept, and whether it says when, and that it was published: the times differ each run. */
const factsOf = ({ reason, savedAt, publishedAt }: Omit<Facts, "id">): string =>
  [
    reason ?? "no reason",
    ...(savedAt === null ? ["not when"] : []),
    ...(publishedAt === null ? [] : ["published"])
  ].join(", ");

/** The name, or with " #2", " #3" when others have it already. */
function untaken(name: string, taken: Iterable<string>): string {
  const all = new Set(taken);
  let free = name;
  for (let nth = 2; all.has(free); nth += 1) {
    free = `${name} #${String(nth)}`;
  }
  return free;
}

/** `about`: the schedule and week a case is about, whose cells are then named alone. */
export async function heldIn(
  camp: CampInTab,
  about: {
    readonly screen: string;
    readonly week: string;
    readonly program: string;
  }
): Promise<Held> {
  const seasons = await camp.seasons();
  const held = new Map<string, string>();
  const cells = (
    days: readonly Day[],
    { week, program }: { readonly week: string; readonly program: string },
    screen: string
  ): [string, string][] => {
    const setup = seasons.find(({ weeks }) =>
      weeks.some(({ id }) => id === week)
    );
    if (setup === undefined) {
      throw new Error("A schedule of no season.");
    }
    const [weekName, programName] = [
      setup.weeks.find(({ id }) => id === week)?.name ?? "",
      setup.programs.find(({ id }) => id === program)?.name ?? ""
    ];
    const isIts =
      screen === about.screen &&
      weekName === about.week &&
      programName === about.program;
    return days.flatMap((day) =>
      cellsOf(
        day,
        setup,
        isIts ? "" : `${screen} · ${weekName} · ${programName} · `
      )
    );
  };
  for (const { season, campWords, specialDates, ...lists } of seasons) {
    held.set(
      `season ${season.id}`,
      JSON.stringify([season, campWords, specialDates])
    );
    for (const [kind, rows] of Object.entries(lists)) {
      for (const row of rows as readonly object[]) {
        held.set(
          `${season.name} · ${kind} · ${"id" in row ? String(row.id) : JSON.stringify(row)}`,
          JSON.stringify(row)
        );
      }
    }
  }
  for (const one of await camp.weeks()) {
    for (const [cell, holds] of cells(one.days, one, "Generated Schedule")) {
      held.set(cell, holds);
    }
  }
  const schedules = camp.kept("schedules");
  /** Each schedule by what its screen calls it, for all that is kept beside it under its id. */
  const names = new Map<string, string>();
  for (const one of schedules) {
    const isDraft = one.status === "Draft";
    const screen = isDraft ? "Manual Build" : one.status;
    const its = cells(one.days, one, screen);
    const name = untaken(
      isDraft ? screen : `${screen} "${one.name ?? ""}"`,
      names.values()
    );
    names.set(one.id, name);
    if (isDraft) {
      its.forEach(([cell, holds]) => held.set(cell, holds));
    }
    // A version or a published one, whole; and the draft so, for what is kept of it to be known by.
    held.set(
      isDraft ? WHOLE : name,
      JSON.stringify(
        one.days.map(({ date, rows, items }) => [date, rows, items])
      )
    );
  }
  // A camp of its own opens without its runs' seats and choices.
  await camp.bring(camp.kept("electiveRuns").map(({ id }) => id));
  // Every other kind there is, so none is left out unsaid; the schedules themselves are above.
  for (const kind of Object.keys(KINDS) as KeptKind[]) {
    for (const { id, ...row } of kind === "schedules" ? [] : camp.kept(kind)) {
      const name = names.get(id);
      held.set(
        name === undefined ? `${kind} ${id}` : `${name} · ${kind}`,
        "publishedAt" in row ? factsOf(row) : JSON.stringify(row)
      );
    }
  }
  return held;
}

/** Each thing that is different: "Badgers · Day 1 · Period 1: Open → Archery, by hand". */
export const different = (before: Held, after: Held): string[] =>
  [...new Set([...before.keys(), ...after.keys()])].flatMap((key) => {
    const [was, now] = [before.get(key) ?? "none", after.get(key) ?? "none"];
    const is = now === before.get(WHOLE) ? "Manual Build as it was" : now;
    return key === WHOLE || was === now ? [] : [`${key}: ${was} → ${is}`];
  });
