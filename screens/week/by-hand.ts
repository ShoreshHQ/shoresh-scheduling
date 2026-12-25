/**
 * The changes a person makes to a week by hand, each with its words: a cell given something else, a
 * placement moved, swapped, taken out, or made longer or shorter. Nothing is saved here (save-queue.ts).
 *
 * The person knows what can happen in the real world, so a change by hand is always made, wherever it
 * goes: a set time moves or is covered (GEN-9.9, LOCK-4.9), and anything goes where a group is away.
 * The week's checks say so after. Only a lock stops one (LOCK-4.1). Today's: weekEditor/handEdits.js.
 */
import {
  isSetTime,
  locksIn,
  OPEN,
  ownerOf,
  placementAt,
  slotOf,
  slotsIn
} from "../records/slots.ts";
import type { CampWeek, Day, Item } from "../records/records.ts";
import type { CellAt } from "../records/edited.ts";
import type { Term } from "./camp-words.ts";
import { setName } from "./grid.ts";
import { namedApart, namedNow } from "./names.ts";
import { ChangedRows, clear, fill, type Spot, type Stretch } from "./runs.ts";
import type { Week } from "./week.ts";

/** A change worked out, or why it can't be made, or null when it changes nothing. */
export type Step =
  | { readonly changes: readonly Stretch[]; readonly label: string }
  | { readonly refused: string }
  | null;

/** What goes in a cell: an activity, or an elective set, by its id. */
export interface Placeable {
  readonly kind: "A" | "E";
  readonly id: string;
}

const REMOVED: Partial<Record<string, Term>> = {
  E: "ElectiveSet",
  S: "SpecialEvent"
};

/** What each name in setup is, for what a day doesn't list yet. */
function setupItems(week: CampWeek): Item[] {
  const of = (
    kind: Item["kind"],
    rows: readonly { readonly id: string; readonly name: string }[]
  ): Item[] => rows.map(({ id, name }) => ({ kind, id, name }));
  return [
    ...of("A", week.activities),
    ...of("E", week.electiveSets),
    ...of("F", week.fixedActivities),
    ...of("R", week.recurringActivities)
  ];
}

const canMove = (slot: string): boolean =>
  ownerOf(slot).startsWith("A") || isSetTime(slot);

/** An elective set or an event placed by its record: drawn as one across groups, and never swapped. */
const isPlacedOver = (slot: string): boolean => /^\^?[ES]:/.test(slot);

/** One week, as a person at its screen changes it. */
export class ByHand {
  readonly #week: Week;
  readonly #named: CampWeek;
  readonly #days: readonly Day[];

  constructor(week: Week) {
    this.#week = week;
    // Setup's names now, two groups of one name told apart (WEEK-6.21, DIV-1.4).
    this.#named = namedApart(namedNow(week.opened));
    this.#days = this.#named.schedule.days;
  }

  /** Where a cell is, or null when the week has no such cell. */
  spot({ date, group, timeBlock }: CellAt): Spot | null {
    const d = this.#days.findIndex((day) => day.date === date);
    const g = this.#days[d]?.groups.findIndex(({ id }) => id === group) ?? -1;
    const b =
      this.#days[d]?.blocks.findIndex(({ id }) => id === timeBlock) ?? -1;
    return d === -1 || g === -1 || b === -1 ? null : { d, g, b };
  }

  #day({ d }: Pick<Spot, "d">): Day {
    const day = this.#days[d];
    if (day === undefined) {
      throw new Error("no such day in the week");
    }
    return day;
  }

  /** "Bunk 1 · Monday" */
  rowName(at: Pick<Spot, "d" | "g">): string {
    const day = this.#day(at);
    const { long } = this.#week.dayName(day.date);
    return `${day.groups[at.g]?.name ?? ""} · ${long}`;
  }

  /** "Bunk 1 · Monday · Period 2" */
  cellName(at: Spot): string {
    return `${this.rowName(at)} · ${this.#day(at).blocks[at.b]?.name ?? ""}`;
  }

  /** What a cell's item is called: as its day has it, else as setup does, else as `once` known. */
  itemName(slot: string, d: number, once: readonly Item[] = []): string {
    if (slot === OPEN) {
      return "Open";
    }
    const item = ownerOf(slot);
    const { words } = this.#week;
    return (
      [...this.#day({ d }).items, ...setupItems(this.#named), ...once].find(
        (one) => slotOf(one) === item
      )?.name ?? `${words.one(REMOVED[item.charAt(0)] ?? "Activity")} (removed)`
    );
  }

  /** The items these changes place, as a save sends them; `once`: any that were known before. */
  itemsOf(changes: readonly Stretch[], once: readonly Item[] = []): Item[] {
    const { opened } = this.#week;
    const known = [
      ...opened.schedule.days.flatMap(({ items }) => items),
      ...setupItems(opened),
      ...once
    ];
    const placed = new Set(changes.flatMap(({ after }) => after.map(ownerOf)));
    return [...placed].flatMap(
      (slot) => known.find((one) => slotOf(one) === slot) ?? []
    );
  }

  placementAt(at: Spot): ReturnType<typeof placementAt> {
    return placementAt(slotsIn(this.#day(at), at.g), at.b);
  }

  canMove(at: Spot): boolean {
    return canMove(this.placementAt(at).slot);
  }

  /** Any time block of its placement locked locks a cell (LOCK-4.1). */
  isLocked(at: Spot): boolean {
    const { first, length } = this.placementAt(at);
    return locksIn(this.#day(at), at.g)
      .slice(first, first + length)
      .includes(true);
  }

  lockedWords(at: Spot): string {
    return `${this.cellName(at)} is locked.`;
  }

  /** The step, unless it touches a locked cell. */
  #step(rows: ChangedRows, label: string): Step {
    const changes = rows.changes();
    for (const { date, group, timeBlocks } of changes) {
      for (const timeBlock of timeBlocks) {
        const at = this.spot({ date, group, timeBlock });
        if (at !== null && this.isLocked(at)) {
          return { refused: this.lockedWords(at) };
        }
      }
    }
    return changes.length === 0 ? null : { changes, label };
  }

  /** The placement at `from` put on another cell: moved there when it is Open, else swapped. */
  move(from: Spot, to: Spot): Step {
    const rows = new ChangedRows(this.#days);
    const [source, target] = [rows.at(from), rows.at(to)];
    const moved = placementAt(source, from.b);
    if (
      !canMove(moved.slot) ||
      (source === target &&
        to.b >= moved.first &&
        to.b < moved.first + moved.length)
    ) {
      return null;
    }
    const name = this.itemName(moved.slot, from.d);
    const there = placementAt(target, to.b);
    if (there.slot === OPEN) {
      clear(source, moved.first);
      // It keeps its length: somewhere too short for it is refused, not cut.
      return fill(target, to.b, moved.slot, moved.length) < moved.length
        ? { refused: `${name} doesn't fit there.` }
        : this.#step(rows, `Moved ${name} to ${this.cellName(to)}`);
    }
    const other = this.itemName(there.slot, to.d);
    const { words } = this.#week;
    if (isPlacedOver(there.slot)) {
      return {
        refused:
          words.one("Elective") === "Elective"
            ? "Can’t swap with an elective or an event. Move it to an empty cell instead."
            : `Can’t swap with ${words.manyIn("Elective")} or events. Move it to an empty cell instead.`
      };
    }
    if (!canMove(there.slot)) {
      return { refused: `${other} stays where it is.` };
    }
    if (moved.length > 1 || there.length > 1) {
      return { refused: `Longer ${words.manyIn("Activity")} don't swap.` };
    }
    source[moved.first] = there.slot;
    target[there.first] = moved.slot;
    return this.#step(rows, `Swapped ${name} and ${other}`);
  }

  /** The placement at a cell taken out of the week, as one dragged off it is. */
  takeOut(at: Spot): Step {
    const { slot } = this.placementAt(at);
    if (!canMove(slot)) {
      return null;
    }
    const rows = new ChangedRows(this.#days);
    clear(rows.at(at), at.b);
    return this.#step(
      rows,
      `Cleared ${this.itemName(slot, at.d)} · ${this.cellName(at)}`
    );
  }

  /** The placement at a cell made to end at another time block of its day. */
  resize(at: Spot, to: Spot): Step {
    const { first, length, slot } = this.placementAt(at);
    if (!canMove(slot)) {
      return null;
    }
    const name = this.itemName(slot, at.d);
    if (to.d !== at.d || to.g !== at.g) {
      return {
        refused: `${name} can only change length within ${this.rowName(at)}.`
      };
    }
    const last = to.b;
    if (last < first) {
      return { refused: `${name} can't end before it starts.` };
    }
    const rows = new ChangedRows(this.#days);
    const row = rows.at(at);
    const runs = last - first + 1;
    row.fill(OPEN, first, first + length);
    if (fill(row, first, slot, runs) < runs) {
      return { refused: `${name} doesn't fit there.` };
    }
    const { words } = this.#week;
    return this.#step(
      rows,
      `${name} runs ${String(runs)} ${runs === 1 ? words.oneIn("TimeBlock") : words.manyIn("TimeBlock")} · ${this.cellName({ ...at, b: first })}`
    );
  }

  /** The cell emptied: an elective set or event drawn as one across groups goes from all of them. */
  clear(at: Spot): Step {
    const { first, slot } = this.placementAt(at);
    const start = { ...at, b: first };
    if (this.isLocked(start)) {
      return { refused: this.lockedWords(start) };
    }
    if (slot === OPEN) {
      return null;
    }
    const cells = this.#drawnWith(start);
    const rows = new ChangedRows(this.#days);
    cells.forEach((cell) => {
      clear(rows.at(cell), cell.b);
    });
    return this.#step(
      rows,
      cells.length === 1
        ? `Cleared ${this.cellName(start)}`
        : `Cleared ${this.#shownName(slot, at.d)} · ${this.#rangeName(cells)}`
    );
  }

  /** The cell given something, over whatever it holds. */
  place(at: Spot, { kind, id }: Placeable): Step {
    const item = `${kind}:${id}`;
    if (kind === "E") {
      return this.#placeOver(at, item);
    }
    const { first, length, slot } = this.placementAt(at);
    const activity = this.#named.activities.find((one) => one.id === id);
    if (activity === undefined) {
      return null;
    }
    const most = Math.max(1, activity.length ?? 1);
    const rows = new ChangedRows(this.#days);
    const row = rows.at(at);
    row.fill(OPEN, first, first + length);
    const taken = fill(row, first, item, most, (b) =>
      this.isLocked({ ...at, b })
    );
    const cut = taken < most ? ` (${String(taken)} of ${String(most)})` : "";
    return this.#step(
      rows,
      `Placed ${activity.name} · ${this.cellName({ ...at, b: first })}${cut}${this.#inPlaceOf(slot, at.d)}`
    );
  }

  /** A set time covered by hand is said, never replaced silently (LOCK-4.9). */
  #inPlaceOf(slot: string, d: number): string {
    return isSetTime(slot) ? ` in place of ${this.itemName(slot, d)}` : "";
  }

  /** An elective set over all the cells drawn as one with this one, each time block on its own. */
  #placeOver(at: Spot, item: string): Step {
    const { first, length, slot } = this.placementAt(at);
    const cells = this.#drawnWith({ ...at, b: first });
    const rows = new ChangedRows(this.#days);
    for (const cell of cells) {
      const start = { ...cell, b: first };
      if (this.isLocked(start)) {
        return { refused: this.lockedWords(start) };
      }
      rows.at(cell).fill(item, first, first + length);
    }
    return this.#step(
      rows,
      `Placed ${this.itemName(item, at.d)} · ${this.#rangeName(cells)}${this.#inPlaceOf(slot, at.d)}`
    );
  }

  /** "Chugim (4)", as its cell shows it. */
  #shownName(slot: string, d: number): string {
    const set = this.#named.electiveSets.find(({ id }) => slot === `E:${id}`);
    return set === undefined
      ? this.itemName(slot, d)
      : setName(this.#named, set);
  }

  /** The first cells of the placements drawn as one with the one that starts here, in order. */
  #drawnWith(start: Spot): Spot[] {
    const at = this.placementAt(start);
    if (!isPlacedOver(at.slot)) {
      return [start];
    }
    const isWith = (g: number): boolean => {
      const other = { ...start, g };
      const there = this.placementAt(other);
      return (
        there.slot === at.slot &&
        there.first === at.first &&
        there.length === at.length &&
        this.isLocked(other) === this.isLocked(start)
      );
    };
    let [first, last] = [start.g, start.g];
    while (first > 0 && isWith(first - 1)) {
      first -= 1;
    }
    while (last + 1 < this.#day(start).groups.length && isWith(last + 1)) {
      last += 1;
    }
    return Array.from({ length: last - first + 1 }, (_, i) => ({
      ...start,
      g: first + i
    }));
  }

  /** "Bunk 1 to Bunk 3 · Monday · Period 1 to Period 2" */
  #rangeName(cells: readonly Spot[]): string {
    const [from, to] = [cells[0], cells.at(-1)];
    if (from === undefined || to === undefined) {
      return "";
    }
    const { groups, blocks, date } = this.#day(from);
    const { first, length } = this.placementAt(from);
    const range = (
      all: readonly { readonly name: string }[],
      one: number,
      other: number
    ): string =>
      (one === other ? [one] : [one, other])
        .map((i) => all[i]?.name ?? "")
        .join(" to ");
    return [
      range(groups, from.g, to.g),
      this.#week.dayName(date).long,
      range(blocks, first, first + length - 1)
    ].join(" · ");
  }
}
