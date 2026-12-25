/**
 * The made-up camp this tab holds: the camp as its file has it, every row changed since, and the week
 * through the trial's own records (`recordsInThisBrowser`). All stay across a reload and go when the
 * tab closes.
 *
 * Whatever a call saves is a row of some kind, kept with `keep`. A kind of setup is then in what
 * `setup` answers; any other kind is a family's own, read back with `kept`.
 */
import { recordsInThisBrowser } from "../../../screens/records/in-browser.ts";
import {
  campWeek,
  type CampRecords,
  type Change
} from "../../../screens/records/records.ts";
import { readAs, type Shape } from "../../../screens/records/shape.ts";
import { refusalFromServer, type FromServer } from "./errors.ts";
import { inOrder } from "./order.ts";
import { schedule, SCHEDULES } from "./schedules.ts";
import { campKinds, setTimes, type Camp } from "./set-times.ts";

export interface KeptRow {
  /** A kind of setup, named as in the camp ("groups"), or a family's own ("schedules"). */
  readonly kind: string;
  readonly id: string;
  /** The row whole, as it is now; null once it is deleted. */
  readonly row: object | null;
}

export interface ChangedRow extends KeptRow {
  readonly was: object | null;
}

export interface CampInTab {
  /** The camp as it is now, changes and all; its week is not the built one (`records` has that). */
  readonly setup: () => Promise<Camp>;
  readonly records: Pick<CampRecords, "read"> & {
    /**
     * Saves the built week, and keeps these rows with it: both or neither, whatever the tab has room
     * for, so a version of the week it replaces is never lost, nor kept without it.
     */
    readonly save: (
      change: Change,
      beside?: readonly KeptRow[]
    ) => ReturnType<CampRecords["save"]>;
  };
  /**
   * Keeps these rows, all or none, added, changed or deleted. When the tab can't keep them, or a row
   * of setup or a schedule isn't one the camp can hold, it refuses as Apex would and nothing has
   * changed. So a call keeps all it changes at once.
   */
  readonly keep: (rows: readonly KeptRow[]) => void;
  /** Every row of a family's own kind that is there, in the order they were first kept. */
  readonly kept: <T>(kind: string, shape: Shape<T>) => T[];
  /** Every row of setup kept, as it is now and as the file has it (null: it hasn't). */
  readonly changes: () => Promise<readonly ChangedRow[]>;
}

const LONGEST_WAIT = 15_000;
/** One tab may open more than one camp, so each keeps its own, by its file's name. */
const WEEK = "app-week";
const ROWS = "app-rows";

const isSetup = (kind: string): kind is keyof typeof campKinds =>
  Object.hasOwn(campKinds, kind);

/** Every kind more than one family reads. Any other is for its own family to read. */
const SHARED: Readonly<Record<string, Shape<{ readonly id: string }>>> = {
  ...campKinds,
  [SCHEDULES]: schedule
};

/** What is wrong with a row of a shared kind, or null: checked as it is kept, never first as it is read. */
function whatIsWrong({ kind, id, row }: KeptRow): string | null {
  const shape = Object.hasOwn(SHARED, kind) ? SHARED[kind] : undefined;
  if (row === null || shape === undefined) {
    return null;
  }
  const read = readAs(shape, row);
  if ("failure" in read) {
    return JSON.stringify(read.failure);
  }
  return read.answer.id === id ? null : `its id is ${read.answer.id}`;
}

/** The tab is full, or keeps nothing: known, so never "can't tell whether". */
const notKept = (): FromServer =>
  refusalFromServer(
    "This browser didn't keep it. A private window may keep nothing."
  );

const keyOf = ({ kind, id }: KeptRow): string => `${kind} ${id}`;

const isKeptRow = (one: Readonly<Record<keyof KeptRow, unknown>>): boolean =>
  typeof one.kind === "string" &&
  typeof one.id === "string" &&
  typeof one.row === "object";

function rowsKept(tab: Storage, where: string): Map<string, KeptRow> {
  try {
    const rows = JSON.parse(tab.getItem(where) ?? "[]") as KeptRow[];
    if (rows.every((one) => isKeptRow(one) && whatIsWrong(one) === null)) {
      return new Map(rows.map((one) => [keyOf(one), one]));
    }
  } catch {
    // Not ours to read.
  }
  // One wrong row would stop every screen: none is taken, and the camp is as its file has it.
  console.error("What this tab kept can't be read, so it isn't used.");
  return new Map();
}

/** The file's camp: a week as the records hold one, and its set times. */
function campFrom(file: unknown): Camp | null {
  if (typeof file !== "object" || file === null) {
    return null;
  }
  const isTime = ([name]: [string, unknown]): boolean =>
    setTimes.fields.includes(name);
  const fields = Object.entries(file);
  const times = readAs(setTimes, Object.fromEntries(fields.filter(isTime)));
  const week = readAs(
    campWeek,
    Object.fromEntries(fields.filter((one) => !isTime(one)))
  );
  return "failure" in times || "failure" in week
    ? null
    : {
        ...week.answer,
        ...times.answer
      };
}

export function campInThisTab(file: string, tab: Storage): CampInTab {
  let there: Promise<Camp> | undefined;
  const [weekKept, rowsAt] = [`${WEEK} ${file}`, `${ROWS} ${file}`];
  let rows = rowsKept(tab, rowsAt);
  const got = async (): Promise<Camp> => {
    // Too long is a refusal like any other: the screen says so, with its own Try again.
    const reply = await fetch(file, {
      credentials: "omit",
      signal: AbortSignal.timeout(LONGEST_WAIT)
    });
    const camp = reply.ok ? campFrom(await reply.json()) : null;
    if (camp === null) {
      throw new Error("the camp didn't come");
    }
    return camp;
  };
  const asItCame = (): Promise<Camp> =>
    (there ??= got().catch((error: unknown) => {
      there = undefined;
      throw error;
    }));
  const changes = async (): Promise<ChangedRow[]> => {
    const file = await asItCame();
    return [...rows.values()].flatMap((one) =>
      isSetup(one.kind)
        ? [
            {
              ...one,
              was: file[one.kind].find(({ id }) => id === one.id) ?? null
            }
          ]
        : []
    );
  };
  const setup = async (): Promise<Camp> => {
    const camp: Record<string, unknown> = { ...(await asItCame()) };
    for (const { kind, id, row } of rows.values()) {
      if (!isSetup(kind)) {
        continue;
      }
      const before = camp[kind] as readonly { readonly id: string }[];
      const isThere = before.some((one) => one.id === id);
      camp[kind] =
        row === null
          ? before.filter((one) => one.id !== id)
          : isThere
            ? before.map((one) => (one.id === id ? row : one))
            : [...before, row];
    }
    // Every row was read as its own kind's before it was kept.
    return inOrder(camp as unknown as Camp);
  };
  const refuseWrong = (changed: readonly KeptRow[]): void => {
    for (const one of changed) {
      const wrong = whatIsWrong(one);
      if (wrong !== null) {
        console.error(`Not kept: ${keyOf(one)}: ${wrong}`);
        throw refusalFromServer(
          "That didn't work, and nothing was changed.",
          `${keyOf(one)}: ${wrong}`
        );
      }
    }
  };
  const keep = (changed: readonly KeptRow[]): void => {
    refuseWrong(changed);
    const next = new Map(rows);
    for (const one of changed) {
      next.set(keyOf(one), one);
    }
    try {
      tab.setItem(rowsAt, JSON.stringify([...next.values()]));
    } catch {
      throw notKept();
    }
    rows = next;
  };

  /** The rows a save of the week keeps with it, until it has. */
  let waiting: readonly KeptRow[] = [];
  const keepWaiting = (): void => {
    if (waiting.length > 0) {
      keep(waiting);
      waiting = [];
    }
  };
  let wasFull = false;
  /** They go on without a tab that keeps nothing, so whether it kept is noted here. */
  const weekAsKept = (): CampRecords =>
    recordsInThisBrowser(setup, {
      read: () => tab.getItem(weekKept),
      write: (text) => {
        const before = rows;
        try {
          keepWaiting();
          tab.setItem(weekKept, text);
        } catch (error) {
          wasFull = true;
          if (rows !== before) {
            // They were there a moment ago, so there is room for them.
            rows = before;
            tab.setItem(rowsAt, JSON.stringify([...before.values()]));
          }
          throw error;
        }
      }
    });
  let week = weekAsKept();
  /**
   * A fixed or recurring activity by the name the week has it with: renamed since in setup, it is
   * still the one that was there, and the records would take it for another.
   */
  const asNamedThere = async (change: Change): Promise<Change> => {
    const read = await week.read({ ...change, what: "week" });
    if ("failure" in read) {
      return change;
    }
    const names = new Map(
      read.answer.schedule.days.flatMap(({ items }) =>
        items
          .filter(({ kind }) => kind !== "A")
          .map(({ id, name }) => [id, name] as const)
      )
    );
    return {
      ...change,
      days: change.days.map((day) => ({
        ...day,
        items: day.items.map((item) =>
          item.id === null || item.kind === "A"
            ? item
            : { ...item, name: names.get(item.id) ?? item.name }
        )
      }))
    };
  };
  const saveWeek = async (
    change: Change,
    beside: readonly KeptRow[]
  ): ReturnType<CampRecords["save"]> => {
    refuseWrong(beside);
    waiting = beside;
    try {
      const answer = await week.save(await asNamedThere(change));
      if (wasFull) {
        // As the tab still has it: a week it didn't keep is never shown as saved.
        wasFull = false;
        week = weekAsKept();
        throw notKept();
      }
      if (!("failure" in answer)) {
        // The same week again writes nothing.
        keepWaiting();
      }
      return answer;
    } finally {
      waiting = [];
    }
  };
  /** One save at a time: each has rows of its own waiting. */
  let last: Promise<unknown> = Promise.resolve();
  return {
    setup,
    records: {
      read: (what) => week.read(what),
      save(change, beside = []) {
        const saved = last.then(() => saveWeek(change, beside));
        last = saved.catch(() => undefined);
        return saved;
      }
    },
    keep,
    kept: (kind, shape) =>
      [...rows.values()]
        .filter((one) => one.kind === kind && one.row !== null)
        .map(({ row }) => {
          const read = readAs(shape, row);
          if ("failure" in read) {
            throw new Error(`Not kept as ${kind}: ${JSON.stringify(read)}`);
          }
          return read.answer;
        }),
    changes
  };
}
