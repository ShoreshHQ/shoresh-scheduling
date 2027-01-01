/**
 * The schedule inside a special day or special event while it changes: its rows held as what each cell
 * is (slots.ts), so what is in a cell moves with its time block or station, then written back as cells
 * (Apex SpecialPlanShape, SpecialScheduleEdits). Nothing here reads or saves.
 */
import type { Plan } from "../../../../screens/records/plan.ts";
import type { Item } from "../../../../screens/records/records.ts";
import {
  carriesOn,
  cellsOf,
  OPEN,
  ownerOf,
  slotsOf
} from "../../../../screens/records/slots.ts";

/** A plan with each row's cells as what they hold, open to change until `planOf`. */
export interface Shape {
  blocks: Plan["blocks"][number][];
  groups: Plan["groups"][number][];
  items: Item[];
  slots: string[][];
}

/** An item as the week editor names it: by its id, or what an import noted by its name. */
export const called = ({ kind, id, name }: Item): string =>
  `${kind}:${id ?? name}`;

export const shapeOf = ({
  blocks,
  groups,
  items,
  rows
}: Omit<Plan, "revision">): Shape => ({
  blocks: [...blocks],
  groups: [...groups],
  items: [...items],
  slots: rows.map((row) => slotsOf(cellsOf(row, blocks.length), items, called))
});

/** Whether a cell goes on with what is just above it: nothing goes on from an Open cell. */
const goesOn = (row: readonly string[], b: number): boolean =>
  b > 0 &&
  carriesOn(row[b] ?? OPEN) &&
  ownerOf(row[b] ?? OPEN) !== OPEN &&
  ownerOf(row[b - 1] ?? OPEN) === ownerOf(row[b] ?? OPEN);

/** Written back as cells: a placement a change cut in two is two, and an item no cell holds goes. */
export function planOf({
  blocks,
  groups,
  items,
  slots
}: Shape): Omit<Plan, "revision"> {
  const held = new Set(slots.flat().map(ownerOf));
  const kept = items.filter(
    (item, i) =>
      held.has(called(item)) &&
      items.findIndex((one) => called(one) === called(item)) === i
  );
  const numbers = new Map(kept.map((item, i) => [called(item), String(i + 1)]));
  return {
    blocks,
    groups,
    items: kept,
    rows: slots.map((row) =>
      row
        .map((slot, b) =>
          goesOn(row, b) ? "^" : (numbers.get(ownerOf(slot)) ?? OPEN)
        )
        .join(",")
    )
  };
}

/** The item starting in each cell where one starts, row by row (SpecialPlanEntries). */
export const startsIn = (plan: Omit<Plan, "revision">): Item[] => {
  const { items, slots } = shapeOf(plan);
  return slots
    .flat()
    .filter((slot) => slot !== OPEN && !carriesOn(slot))
    .flatMap((slot) => items.find((item) => called(item) === slot) ?? []);
};
export const isSetTime = ({ kind }: Item): boolean =>
  kind === "F" || kind === "R";
/** Whether a person put anything in it: the fixed and recurring activities it started with aren't. */
export const hasEntries = (plan: Omit<Plan, "revision"> | null): boolean =>
  plan !== null && startsIn(plan).some((item) => !isSetTime(item));

/** The next id of the plan's own of a kind ("b8", "s3"), never one it has. */
export function nextId({ blocks, groups }: Shape, prefix: "b" | "s"): string {
  const taken = new Set([...blocks, ...groups].map(({ id }) => id));
  let n = 1;
  while (taken.has(`${prefix}${String(n)}`)) {
    n += 1;
  }
  return `${prefix}${String(n)}`;
}

/** A time block among the others by when it starts, Open in every row. */
export function addBlock(shape: Shape, block: Shape["blocks"][number]): void {
  const later = shape.blocks.findIndex(
    ({ startTime }) => startTime > block.startTime
  );
  const at = later === -1 ? shape.blocks.length : later;
  shape.blocks.splice(at, 0, block);
  for (const row of shape.slots) {
    row.splice(at, 0, OPEN);
  }
}

/** Changes places with the next one that way; at the end it stays. */
export function moved<T>(rows: readonly T[], at: number, step: number): T[] {
  const [one, other] = [rows[at], rows[at + step]];
  return one === undefined || other === undefined
    ? [...rows]
    : rows.map((row, i) => (i === at ? other : i === at + step ? one : row));
}

/** One run of cells as the week editor sends it (SlotEdits.Run). */
export interface Run {
  readonly group: string;
  readonly blocks: readonly string[];
  readonly before: readonly string[];
  readonly after: readonly string[];
}

/**
 * Makes one run: "made"; "conflict" when its cells no longer hold what the person saw; "cuts", it starts
 * partway through what is in the cell above; "unreadable", a cell goes on with what isn't above it.
 */
export function makeRun(
  { blocks, groups, slots }: Shape,
  { group, blocks: its, before, after }: Run
): "made" | "conflict" | "cuts" | "unreadable" {
  const row = slots[groups.findIndex(({ id }) => id === group)];
  const first = blocks.findIndex(({ id }) => id === its[0]);
  if (
    row === undefined ||
    first === -1 ||
    before.length !== after.length ||
    its.length !== after.length ||
    its.some((id, i) => blocks[first + i]?.id !== id) ||
    before.some((slot, i) => row[first + i] !== slot)
  ) {
    return "conflict";
  }
  if (carriesOn(row[first] ?? OPEN)) {
    return "cuts";
  }
  const next = first + after.length;
  const follows = carriesOn(row[next] ?? OPEN) ? row[next] : undefined;
  row.splice(first, after.length, ...after);
  if (after.some((slot, i) => carriesOn(slot) && !goesOn(row, first + i))) {
    return "unreadable";
  }
  return follows === undefined || goesOn(row, next) ? "made" : "conflict";
}
