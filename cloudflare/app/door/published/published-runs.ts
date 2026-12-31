/**
 * A week's elective runs worked against its published schedule go where that schedule goes (Apex
 * PublishedRuns, ELECT-2.12): to the one published in its place, or back to its draft on Unpublish.
 */
import type { CampInTab, KeptRow } from "../shared/camp.ts";
import type { ElectiveRun } from "../shared/elective-rows.ts";
import type { Schedule } from "../shared/schedules.ts";
import { listed } from "../shared/version-rows.ts";

/** The screen a schedule was made on, as a run's name says it (ChoicesImportPlace.SCHEDULE_WORDS). */
const SCREENS = {
  Generated: " · Generated Schedule",
  Manual: " · Manual Build",
  Imported: null
} as const;

/** The name with its schedule's word the new one's; any other name stays. */
function nameOn(
  name: string,
  from: Schedule["origin"],
  to: Schedule["origin"]
): string {
  const [was, is] = [SCREENS[from], SCREENS[to]];
  return was !== null && is !== null && name.endsWith(was)
    ? (name.slice(0, -was.length) + is).slice(0, 80)
    : name;
}

/**
 * The rows that move them to `target`: each set's from the newest schedule with any, one being worked on
 * and a final one each. A set with runs there already keeps its own where they are (`left`), never mixed.
 */
export function runsGoingTo(
  camp: CampInTab,
  { program, week }: Pick<Schedule, "program" | "week">,
  target: Pick<Schedule, "id" | "origin">
): { readonly rows: KeptRow[]; readonly left: ReadonlySet<string> } {
  const runs = camp.kept("electiveRuns");
  // Newest first; those the week had before too.
  const published = listed(camp).filter(
    (one) =>
      one.program === program &&
      one.week === week &&
      (one.status === "Published" || one.publishedAt !== null)
  );
  const there = new Set(
    runs
      .filter(({ schedule }) => schedule === target.id)
      .map(({ electiveSet }) => electiveSet)
  );
  const left = new Set<string>();
  const rows: KeptRow[] = [];
  const newestWith = ({ electiveSet, status }: ElectiveRun) =>
    published.find(({ id }) =>
      runs.some(
        (one) =>
          one.schedule === id &&
          one.electiveSet === electiveSet &&
          one.status === status
      )
    );
  for (const run of runs) {
    const from = published.find(({ id }) => id === run.schedule);
    if (from === undefined) {
      continue;
    }
    if (there.has(run.electiveSet)) {
      left.add(run.electiveSet);
    } else if (newestWith(run) === from) {
      rows.push({
        kind: "electiveRuns",
        id: run.id,
        row: {
          ...run,
          schedule: target.id,
          name: nameOn(run.name, from.origin, target.origin),
          revision: run.revision + 1
        }
      });
    }
  }
  return { rows, left };
}
