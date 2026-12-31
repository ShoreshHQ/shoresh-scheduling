/** What the elective downloads are made from: a final run, and its groups' week (Apex ElectiveDownloads). */
import type { Day } from "../../../screens/records/records.ts";
import { FINAL, runNow, viewOf, type RunNow } from "./elective-run.ts";
import { refusalFromServer } from "./shared/errors.ts";
import type { Here, Row } from "./shared/here.ts";

interface Cell {
  readonly blockId: string;
  readonly name: string;
  readonly kind: string;
  /** How many time blocks it takes. */
  blocks: number;
  /** This run's own set: where a camper's seat goes. */
  readonly thisSet: boolean;
}

/** What one group does that day, each thing once however many time blocks it takes. */
function cellsOf(day: Day, g: number, set: string): Cell[] {
  const cells: Cell[] = [];
  let open: Cell | undefined;
  for (const [b, cell] of (day.rows[g] ?? "").split(",").entries()) {
    const block = day.blocks[b];
    if (cell === "^") {
      if (open !== undefined) {
        open.blocks += 1;
      }
      continue;
    }
    open = undefined;
    const item = day.items[Number(cell) - 1];
    if (item !== undefined && block !== undefined) {
      const { kind, id, name } = item;
      open = {
        blockId: block.id,
        name,
        kind,
        blocks: 1,
        thisSet: kind === "E" && id === set
      };
      cells.push(open);
    }
  }
  return cells;
}

const dayOf = (day: Day, { groups, run }: RunNow): Row => ({
  day: day.date,
  blocks: day.blocks.map(({ id, name, startTime }) => ({
    id,
    name,
    startTime
  })),
  bunks: day.groups.flatMap(({ id }, g) =>
    groups.some((one) => one.id === id)
      ? [{ groupId: id, cells: cellsOf(day, g, run.electiveSet) }]
      : []
  )
});

export async function runDownload(here: Here, runId: unknown): Promise<Row> {
  const now = await runNow(here, runId);
  if (now.run.status !== FINAL) {
    throw refusalFromServer(
      "Downloads come once seats are final. Finalize first."
    );
  }
  return {
    view: await viewOf(here, now),
    weekName: now.setup.weeks.find(({ id }) => id === now.run.week)?.name,
    days: now.days.map((day) => dayOf(day, now))
  };
}
