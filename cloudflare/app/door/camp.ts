/**
 * The made-up camp this tab holds: the camp as its file has it, every row changed since, and the week
 * through the trial's own records (`recordsInThisBrowser`). All stay across a reload and go when the
 * tab closes.
 *
 * Whatever a call saves is a row of some kind, kept with `keep`. A kind of setup is then in what
 * `setup` answers; any other kind is a family's own, read back with `kept`.
 */
import {
  recordsInThisBrowser,
  type AskCore
} from "../../../screens/records/in-browser.ts";
import {
  campWeek,
  type CampRecords
} from "../../../screens/records/records.ts";
import { readAs, type Shape } from "../../../screens/records/shape.ts";
import { inOrder } from "./order.ts";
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
  readonly records: CampRecords;
  /**
   * Keeps these rows, all or none, added, changed or deleted. It throws, and nothing has changed,
   * when the tab can't keep them or a row of setup isn't one the camp can hold.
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

/** A row of setup is one the camp can hold; a family's own is for that family to read. */
const canBeKept = ({ kind, id, row }: KeptRow): boolean => {
  if (row === null || !isSetup(kind)) {
    return true;
  }
  const read = readAs<{ readonly id: string }>(campKinds[kind], row);
  return "answer" in read && read.answer.id === id;
};

const keyOf = ({ kind, id }: KeptRow): string => `${kind} ${id}`;

function rowsKept(tab: Storage, where: string): Map<string, KeptRow> {
  try {
    const rows = JSON.parse(tab.getItem(where) ?? "[]") as KeptRow[];
    if (rows.every(canBeKept)) {
      return new Map(rows.map((one) => [keyOf(one), one]));
    }
  } catch {
    // Nothing kept, or nothing of ours: the camp is as its file has it.
  }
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

/** `askCore`: the core, which says whether a save of the week leaves what is locked. */
export function campInThisTab(
  file: string,
  tab: Storage,
  askCore: AskCore
): CampInTab {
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
  return {
    setup,
    records: recordsInThisBrowser(
      setup,
      {
        read: () => tab.getItem(weekKept),
        write: (text) => {
          tab.setItem(weekKept, text);
        }
      },
      askCore
    ),
    keep(changed) {
      const wrong = changed.find((one) => !canBeKept(one));
      if (wrong !== undefined) {
        throw new Error(`Not a row the camp can hold: ${keyOf(wrong)}`);
      }
      const next = new Map(rows);
      for (const one of changed) {
        next.set(keyOf(one), one);
      }
      // Kept first: a tab that can't keep it refuses, and nothing has changed.
      tab.setItem(rowsAt, JSON.stringify([...next.values()]));
      rows = next;
    },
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
