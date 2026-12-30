/**
 * How a change to a week is written to be sent to the camp's own Worker, and read there: `asSent` and
 * `changeSent` undo each other. An activity, a slot or a time block is said once and pointed to by its
 * number, from 1, so a save grows with what it changes and not with how many days say the same
 * activities. Only these two know the form; everything else has the `Change` itself.
 */
import { carriesOn, MARKS, OPEN, ownerOf, type Mark } from "./slots.ts";
import {
  builtWeek,
  dayCells,
  handEdit,
  item,
  lockChange,
  MANY,
  MOST_DAYS,
  startingSlot,
  type Change,
  type HandEdit,
  type Item,
  type WholeWeekSave
} from "./records.ts";
import {
  anything,
  date,
  id,
  kindsOf,
  list,
  ofFormat,
  oneOf,
  orNull,
  record,
  recordAnd,
  tooBig,
  whole,
  type Shape
} from "./shape.ts";

/** A page that writes it another way is an older or newer one: it is told to reload. */
const FORMAT = 2;

/**
 * The most letters the days may come to once each says its own activities, as sent: ten times what 100
 * days of 60 activities take. Pointing is short, so without it a small save could ask for any size. What is
 * kept has setup's names, and is held to a size of its own (cloudflare/src/storage/camp-week.ts).
 */
const MOST_SAID = 6_000_000;

/** Gives each thing its number, the same one again for the same thing. */
class Said<T> {
  readonly all: T[] = [];
  readonly #numbers = new Map<string, number>();
  number(thing: T): number {
    const key = JSON.stringify(thing);
    const before = this.#numbers.get(key);
    if (before !== undefined) {
      return before;
    }
    const next = this.all.push(thing);
    this.#numbers.set(key, next);
    return next;
  }
}

/** What a number points to; one that isn't in the list is refused. */
function pointedTo<T>(all: readonly T[], number: number, at: string): T {
  return all[whole(1, all.length)(number, at) - 1] as T;
}

/** A built or restored week, each day's own activities pointed to. */
const wholeWeekSent = recordAnd(builtWeek, {
  what: oneOf("builtWeek", "restoredWeek"),
  items: list(anything, MANY),
  days: list(
    record({
      date,
      items: list(whole(1, MANY), MANY),
      rows: dayCells.shapes.rows
    }),
    MOST_DAYS
  )
});
const wholeWeek: Shape<WholeWeekSave> = (value, at) => {
  const { items, days, ...rest } = wholeWeekSent(value, at);
  // Each is read once, where a day first has it, so what is wrong with it is said as the week's own.
  const read: { one: Item; length: number }[] = [];
  const itemAt = (number: number, where: string): (typeof read)[number] => {
    const sent = pointedTo(items, number, where);
    return (read[number] ??= {
      one: item(sent, where),
      length: JSON.stringify(sent).length
    });
  };
  let said = 0;
  const made = days.map((day, d) => ({
    ...day,
    items: day.items.map((number, i) => {
      const where = `days[${String(d)}].items[${String(i)}]`;
      const { one, length } = itemAt(number, where);
      said += length;
      return said > MOST_SAID ? tooBig(where) : one;
    })
  }));
  for (let n = 1; n <= items.length; n += 1) {
    itemAt(n, `items[${String(n - 1)}]`);
  }
  return { ...rest, days: made };
};

/** A cell of a run: 0 is Open, 3 has the third slot said, -3 carries on from it. */
const cells = list(whole(-MANY, MANY), 1000);
/** A cell's mark (slots.ts), as a number: 0 is none. */
const marks = list(whole(0, MARKS.length - 1), 1000);
const markAt = (number: number): Mark => MARKS[number] ?? "";
const handEditSent = recordAnd(handEdit, {
  /** What the cells hold, said as slots.ts does, none of them carrying on. */
  slots: list(startingSlot, MANY),
  timeBlocks: list(id, MANY),
  runs: list(
    record({
      date,
      group: id,
      timeBlocks: list(whole(1, MANY), 1000),
      before: cells,
      after: cells,
      locked: marks,
      leaves: orNull(marks)
    }),
    MANY
  )
});
const edit: Shape<HandEdit> = (value, at) => {
  const { slots, timeBlocks, runs, ...rest } = handEditSent(value, at);
  return {
    ...rest,
    runs: runs.map(({ before, after, locked, leaves, ...run }, r) => {
      const where = `runs[${String(r)}]`;
      const held = (sent: readonly number[], name: string): string[] =>
        sent.map((number, i) => {
          if (number === 0) {
            return OPEN;
          }
          const slot = pointedTo(
            slots,
            Math.abs(number),
            `${where}.${name}[${String(i)}]`
          );
          return number < 0 ? `^${slot}` : slot;
        });
      return {
        ...run,
        timeBlocks: run.timeBlocks.map((number, i) =>
          pointedTo(timeBlocks, number, `${where}.timeBlocks[${String(i)}]`)
        ),
        before: held(before, "before"),
        after: held(after, "after"),
        locked: locked.map(markAt),
        leaves: leaves?.map(markAt) ?? null
      };
    })
  };
};

/** A change as `asSent` wrote it, read back into itself. */
export const changeSent: Shape<Change> = kindsOf("what", {
  builtWeek: ofFormat(FORMAT, "savedByNewerVersion", wholeWeek),
  restoredWeek: ofFormat(FORMAT, "savedByNewerVersion", wholeWeek),
  handEdit: ofFormat(FORMAT, "savedByNewerVersion", edit),
  locks: lockChange
});

function weekSent(change: WholeWeekSave): object {
  const items = new Said<Item>();
  const days = change.days.map((day) => ({
    ...day,
    items: day.items.map((one) => items.number(one))
  }));
  return { ...change, items: items.all, days };
}

function editSent(change: HandEdit): object {
  const slots = new Said<string>();
  const timeBlocks = new Said<string>();
  const numbered = (slot: string): number =>
    slot === OPEN
      ? 0
      : slots.number(ownerOf(slot)) * (carriesOn(slot) ? -1 : 1);
  const runs = change.runs.map((run) => ({
    ...run,
    timeBlocks: run.timeBlocks.map((block) => timeBlocks.number(block)),
    before: run.before.map(numbered),
    after: run.after.map(numbered),
    locked: run.locked.map(Number),
    leaves: run.leaves?.map(Number) ?? null
  }));
  return { ...change, slots: slots.all, timeBlocks: timeBlocks.all, runs };
}

/** The change as it is sent, ready for JSON. */
export function asSent(change: Change): object {
  if (change.what === "builtWeek" || change.what === "restoredWeek") {
    return { format: FORMAT, ...weekSent(change) };
  }
  return change.what === "handEdit"
    ? { format: FORMAT, ...editSent(change) }
    : change;
}
