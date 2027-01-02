/**
 * What this tab keeps of a camp: the camp itself (`KeptCamp`, once anything in it is changed) and
 * every family's own rows. Whatever one call changes is kept together or not at all, and it stays
 * across a reload, on its shelf (shelf.ts).
 *
 * How a camp is kept (`Keeping`) says what its records go over, and what becomes of ones that can't be
 * read. The preview's go over its made-up camp's file: the rows that file starts with aren't kept again,
 * only what was added, changed or deleted here, with a print of the file. A camp of its own has no file.
 *
 * A change is here at once, so the next one starts from it, and is written after. So whoever answers
 * a screen does its work in `whole`, which answers only once all of it is written. After a save that may
 * or may not have been done, or one refused for someone else's, `whole` first takes the camp as its
 * shelf reads it again.
 */
import {
  campWord,
  day,
  MANY,
  MOST_DAYS,
  notes
} from "../../../../screens/records/records.ts";
import type { KeptCamp } from "../../../../screens/records/setup-in-memory.ts";
import { seasonSetup, setupSaved } from "../../../../screens/records/setup.ts";
import {
  id,
  list,
  orNull,
  readAs,
  record,
  text,
  typed,
  whole,
  type Shape
} from "../../../../screens/records/shape.ts";
import { NO_REPLY, refusalFromServer, type FromServer } from "./errors.ts";
import { isInRuns, shapeOf, type KeptKind } from "./kept-kinds.ts";
import type { Shelf } from "./shelf.ts";

/** How a camp is kept: said by whoever opens it. */
export type Keeping =
  /**
   * The preview's: its made-up camp's file, with what was changed here over it. When that can't be
   * read, or the file is another now, it is taken away and the camp starts again. It holds 10 weeks.
   */
  | { readonly kind: "preview"; readonly file: string }
  /**
   * A camp's own: it starts from nothing and its records are all there is of it. They are never taken
   * away: when any of them can't be read, the camp answers nothing and keeps nothing. No week limit.
   */
  | { readonly kind: "own" };

/** A row of a family's own. */
export interface KeptRow {
  readonly kind: KeptKind;
  readonly id: string;
  /** The row whole, as it is now; null once it is deleted. */
  readonly row: object | null;
}

const revision = text(100);
const keptCamp: Shape<KeptCamp> = record({
  format: (value: unknown, at: string) => whole(1, 1)(value, at) as 1,
  campWords: list(campWord, MANY),
  seasons: list(record({ setup: seasonSetup, revision }), 1000),
  schedules: list(
    record({
      season: id,
      program: id,
      week: id,
      rev: whole(0, 1_000_000_000),
      option: orNull(whole(1, 9999)),
      notes: orNull(notes),
      days: list(day, MOST_DAYS)
    }),
    MANY
  ),
  saves: list(
    // A new season is made from no revision.
    record({ season: id, from: typed, print: revision, answer: setupSaved }),
    MANY
  )
});

/** What is wrong with a row, or null: checked as it is kept, never first as it is read. */
function whatIsWrong({ kind, id, row }: KeptRow): string | null {
  const shape = shapeOf(kind);
  if (shape === undefined) {
    return "no such kind (kept-kinds.ts)";
  }
  if (row === null) {
    return null;
  }
  const read = readAs(shape, row);
  if ("failure" in read) {
    return JSON.stringify(read.failure);
  }
  return read.answer.id === id ? null : `its id is ${read.answer.id}`;
}

const keyOf = ({ kind, id }: KeptRow): string => `${kind} ${id}`;

const keptRow: Shape<KeptRow> = (value, at) => {
  const one = record({
    kind: text(100),
    id,
    row: (row: unknown) => row
  })(value, at);
  if (typeof one.row !== "object" || whatIsWrong(one as KeptRow) !== null) {
    // Refused as any other row that can't be read.
    id(null, at);
  }
  return one as KeptRow;
};
/** As many as there are: a long summer's campers each have choices and seats in every week. */
const rows = list(keptRow, Infinity);
const keptText = record({
  file: orNull(text(100)),
  camp: orNull(keptCamp),
  rows,
  apart: (value: unknown, at: string): readonly string[] =>
    value === undefined ? [] : list(id, Infinity)(value, at)
});
/** A row that is kept with its run, and may be apart. */
const runOf = ({ kind, row }: KeptRow): string | null =>
  isInRuns(kind) && row !== null ? (row as { readonly run: string }).run : null;
/** Rows there can't be without a season, so never without the camp that has it, deleted ones too. */
const NEEDS_CAMP: ReadonlySet<string> = new Set<KeptKind>([
  "campers",
  "electiveRuns",
  "schedules"
]);
/** Whether this is all of a camp of its own: never changes over a file, nor rows that lost their camp. */
const isWholeCamp = ({
  file,
  camp,
  rows
}: {
  readonly file: string | null;
  readonly camp: KeptCamp | null;
  readonly rows: readonly KeptRow[];
}): boolean =>
  file === null &&
  (camp !== null || !rows.some(({ kind }) => NEEDS_CAMP.has(kind)));
/**
 * Whether a camp of its own could open these and answer every screen: the checks it makes as it opens.
 * For a camp file, before any of it is kept.
 */
export function isReadable(camp: unknown, rows: unknown): boolean {
  const read = readAs(keptText, { file: null, camp, rows });
  return "answer" in read && isWholeCamp(read.answer);
}

/** A made-up camp's file: the camp, and the families' rows it starts with (its campers, say). */
export const campFile = record({ camp: keptCamp, rows });

/** A shelf that knows why says so itself (web-shelf.ts): no reply came, or someone saved first. */
export const isSaid = (error: unknown): error is FromServer =>
  typeof error === "object" && error !== null && "body" in error;

/** The browser's own is known, so never "can't tell whether". */
const notKept = (error: unknown): FromServer => {
  if (isSaid(error)) {
    return error;
  }
  return refusalFromServer(
    error instanceof DOMException && error.name === "QuotaExceededError"
      ? "This browser didn't keep it. Make some room on this device, then try again."
      : "This browser didn't keep it. Try again."
  );
};

export const UNREAD =
  "This camp's records can't be read, so nothing was changed.";

interface Held {
  readonly camp: KeptCamp | null;
  /** The runs whose seats and choices there are but aren't here yet: never read, or kept to, as none. */
  readonly apart: ReadonlySet<string>;
  /** What was made of rows here: added, changed or deleted. */
  readonly made: ReadonlyMap<string, KeptRow>;
}
const NOTHING: Held = { camp: null, made: new Map(), apart: new Set() };
/** With the rows of these runs, which were apart: nothing was made of them here. */
const withRuns = (
  { camp, made, apart }: Held,
  runs: readonly string[],
  rows: readonly KeptRow[]
): Held => ({
  camp,
  made: new Map([...made, ...byKey(rows)]),
  apart: new Set([...apart].filter((run) => !runs.includes(run)))
});
const byKey = (rows: readonly KeptRow[]): Map<string, KeptRow> =>
  new Map(rows.map((one) => [keyOf(one), one]));

/** How often work is done in all while someone else's save keeps coming first. */
const TRIES = 3;

/** Why what a tab kept isn't used: it can't be read, or the camp's own file was updated since. */
export type HowLost = "unread" | "updated";

export class KeptInTab {
  readonly #kind: Keeping["kind"];
  readonly #shelf: Shelf;
  readonly #follows: (
    camp: KeptCamp | null,
    rows: readonly KeptRow[]
  ) => readonly KeptRow[];
  readonly #undone: () => void;
  /** As it is now, and as it was last written. */
  #now = NOTHING;
  #written = NOTHING;
  /** The file's own rows, its print, and every row there is now: what was made here over the file's. */
  #start: readonly KeptRow[] = [];
  #file: string | null = null;
  #rows: ReadonlyMap<string, KeptRow> = new Map();
  #writing: Promise<void> = Promise.resolve();
  /** The last write asked for: an answer waits for it, and for no seats being read that it didn't ask. */
  #lastWrite: Promise<void> = Promise.resolve();
  #saves = 0;
  /** How many writes failed: what was to be written after one goes with it. */
  #failed = 0;
  /**
   * The answers being worked on, each with why it can't stand once a write failed under it, and whether
   * anything was written that was kept while it was worked on, so may be its own.
   */
  readonly #under = new Set<{ why: FromServer | null; hasWritten: boolean }>();
  #howLost: HowLost | null = null;
  /** The camp being read again; null when it isn't. */
  #reading: Promise<void> | null = null;
  /** Why a camp of its own answers and keeps nothing: what it kept can't be read. */
  #stopped: FromServer | null = null;

  /**
   * `follows`: the rows that change because of what is kept, given all there would then be.
   * `undone`: told when a write failed, and all is again as it was last written.
   */
  constructor(
    kind: Keeping["kind"],
    shelf: Shelf,
    follows: (
      camp: KeptCamp | null,
      rows: readonly KeptRow[]
    ) => readonly KeptRow[],
    undone: () => void
  ) {
    // No page does this: said to whoever writes one, before a save that would only seem kept.
    if (kind === "own" && shelf.isForgetful) {
      throw new Error("A camp of its own needs a shelf that keeps it.");
    }
    this.#kind = kind;
    this.#shelf = shelf;
    this.#follows = follows;
    this.#undone = undone;
    this.#take(shelf);
  }

  /** What is here is what the shelf has, checked: as it opens, and each time it is read again. */
  #take(shelf: Pick<Shelf, "had" | "isLost">): void {
    const kind = this.#kind;
    const read = shelf.had === null ? null : readAs(keptText, shelf.had);
    const isWhole =
      read === null || ("answer" in read && isWholeCamp(read.answer));
    if (kind === "own" && (shelf.isLost || !isWhole)) {
      console.error("This camp's records can't be read. They are left as is.");
      this.#howLost = "unread";
      this.#stopped = refusalFromServer(UNREAD);
      return;
    }
    this.#howLost = shelf.isLost ? "unread" : null;
    if (read !== null && "answer" in read) {
      const { file, camp, rows, apart } = read.answer;
      this.#now = { camp, made: byKey(rows), apart: new Set(apart) };
      this.#written = this.#now;
      this.#rows = this.#now.made;
      this.#file = file;
    } else if (read !== null) {
      this.#lose(
        "What this tab kept can't be read, so it isn't used.",
        "unread"
      );
    }
  }

  /**
   * Whether what was kept before couldn't be used: it can't be read, or the camp's file is another now.
   * None of it is used then, since one wrong row would stop every screen. The preview's is taken away,
   * so that this is so only once, and is known once its file came. A camp of its own stops instead.
   */
  get isLost(): boolean {
    return this.#howLost !== null;
  }
  /** Why it was: "unread" (damaged, or another shape) or "updated" (the camp's own file is another now). */
  get howLost(): HowLost | null {
    return this.#howLost;
  }
  #lose(why: string, how: HowLost): void {
    console.error(why);
    this.#howLost = how;
    this.#now = NOTHING;
    this.#written = NOTHING;
    this.#writing = this.#shelf.clear().catch(() => undefined);
    this.#lastWrite = this.#writing;
  }

  #refuseIfStopped(): void {
    if (this.#stopped !== null) {
      throw this.#stopped;
    }
  }

  /** Null until anything in the camp is changed: it is then as it started. */
  get camp(): KeptCamp | null {
    this.#refuseIfStopped();
    return this.#now.camp;
  }

  /** Every row here: not the seats and choices of a run that is apart (`isApart`). */
  get rows(): readonly KeptRow[] {
    this.#refuseIfStopped();
    return [...this.#rows.values()];
  }

  isApart(run: string): boolean {
    return this.#now.apart.has(run);
  }
  get isAnyApart(): boolean {
    return this.#now.apart.size > 0;
  }

  /**
   * Has the seats and choices of these runs here, asking the shelf for those that are apart. Between two
   * saves, so that what comes is of the camp as it was last written. Someone else's save first, and what
   * is being worked on can't stand, as when a save is refused for it.
   */
  async bring(runs: readonly string[]): Promise<void> {
    this.#refuseIfStopped();
    if (!runs.some((run) => this.isApart(run))) {
      return;
    }
    const coming = this.#writing.then(async () => {
      const wanted = runs.filter((run) => this.isApart(run));
      if (wanted.length === 0) {
        return;
      }
      try {
        const came = readAs(rows, await this.#shelf.bring?.(wanted));
        if (
          "failure" in came ||
          !came.answer.every((one) => wanted.includes(runOf(one) ?? ""))
        ) {
          console.error("Some of this camp's seats can't be read.");
          throw refusalFromServer(UNREAD);
        }
        this.#now = withRuns(this.#now, wanted, came.answer);
        this.#written = withRuns(this.#written, wanted, came.answer);
        this.#rows = this.#withStart(this.#now);
      } catch (error) {
        const why = notKept(error);
        if (why.kind === "changedSince") {
          for (const one of this.#under) {
            // What is written stays so: only what it keeps after this is refused, as it is written.
            if (!one.hasWritten) {
              one.why ??= why;
            }
          }
        }
        throw why;
      }
    });
    this.#writing = coming.catch(() => undefined);
    await coming;
  }

  /** All of it, as a shelf would have it. */
  get asHeld(): NonNullable<Shelf["had"]> {
    this.#refuseIfStopped();
    const { camp, made, apart } = this.#now;
    return {
      file: this.#file,
      camp,
      rows: [...made.values()],
      apart: [...apart]
    };
  }

  /** How many times anything changed here: the same twice, and nothing has changed between. */
  get saves(): number {
    return this.#saves;
  }

  /**
   * The rows the camp's file starts with, wherever nothing was made of them here yet. `file`: its
   * print. What was kept over another file isn't laid over this one: the two would be mixed.
   */
  startFrom(rows: readonly KeptRow[], file: string): void {
    if (this.#file !== null && this.#file !== file) {
      this.#lose(
        "The camp's file is another now, so what this tab kept isn't used.",
        "updated"
      );
    }
    this.#file = file;
    this.#start = rows;
    this.#rows = this.#withStart(this.#now);
  }
  #withStart({ made }: Held): Map<string, KeptRow> {
    return new Map([...byKey(this.#start), ...made]);
  }

  /**
   * Keeps the camp and these rows, added, changed or deleted. When a row isn't of its
   * kind's shape it refuses as Apex would and nothing has changed; when it can't be written, `whole` does.
   */
  keep(camp: KeptCamp | null, changed: readonly KeptRow[]): void {
    this.#refuseIfStopped();
    // An answer that will be refused keeps nothing more. Whose this is can't be told, so none does.
    for (const { why } of this.#under) {
      if (why !== null) {
        throw why;
      }
    }
    for (const one of changed) {
      const wrong = whatIsWrong(one) ?? this.#whatIsApart(one);
      if (wrong !== null) {
        console.error(`Not kept: ${keyOf(one)}: ${wrong}`);
        throw refusalFromServer(
          "That didn't work, and nothing was changed.",
          `${keyOf(one)}: ${wrong}`
        );
      }
    }
    const rows = new Map([...this.#rows, ...byKey(changed)]);
    const given = [...changed, ...this.#follows(camp, [...rows.values()])];
    const here = byKey(given);
    const { apart } = this.#now;
    const next = { camp, made: new Map([...this.#now.made, ...here]), apart };
    this.#rows = new Map([...rows, ...here]);
    this.#now = next;
    this.#saves += 1;
    const failed = this.#failed;
    const by = [...this.#under];
    this.#writing = this.#writing.then(() =>
      failed === this.#failed ? this.#write(next, given, by) : undefined
    );
    this.#lastWrite = this.#writing;
  }

  /** A seat or choice made, changed or deleted in a run nobody here has looked at. */
  #whatIsApart(one: KeptRow): string | null {
    const run = runOf(one);
    const isUnseen =
      run === null
        ? one.row === null && isInRuns(one.kind) && !this.#rows.has(keyOf(one))
        : this.isApart(run);
    return isUnseen && this.isAnyApart ? "its run isn't here" : null;
  }

  /**
   * Null unless the shelf has a newer camp than this: then it is taken. Never under work that can still
   * keep, which would put what it was made from over what is taken.
   */
  #readAgain(): Promise<void> | null {
    if (
      this.#reading === null &&
      [...this.#under].every(({ why }) => why !== null)
    ) {
      const read = this.#shelf.readAgain?.() ?? null;
      if (read !== null) {
        this.#reading = read
          .then((shelf) => {
            this.#take(shelf);
            this.#saves += 1;
            this.#undone();
          })
          .finally(() => {
            this.#reading = null;
          });
      }
    }
    return this.#reading;
  }

  /**
   * Does what answers a screen, and gives the answer once all that is kept by then is written. When a
   * write failed meanwhile it refuses instead, even one that only read: it may have read what is gone.
   *
   * `isSafeAgain`: work that may be done over on a newer camp (again.ts). When someone else's save came
   * first, theirs is taken and it is done again, unless anything of it was already written.
   */
  async whole<T>(work: () => Promise<T>, isSafeAgain = false): Promise<T> {
    for (let tries = 1; ; tries += 1) {
      const done = await this.#once(work);
      if ("answer" in done) {
        return done.answer;
      }
      const { error, mine } = done;
      if (
        !isSafeAgain ||
        tries === TRIES ||
        mine.hasWritten ||
        mine.why?.kind !== "changedSince"
      ) {
        throw error;
      }
    }
  }

  async #once<T>(work: () => Promise<T>): Promise<
    | { readonly answer: T }
    | {
        readonly error: unknown;
        readonly mine: {
          readonly why: FromServer | null;
          readonly hasWritten: boolean;
        };
      }
  > {
    const reading = this.#readAgain();
    if (reading !== null) {
      await reading;
    }
    this.#refuseIfStopped();
    const mine: { why: FromServer | null; hasWritten: boolean } = {
      why: null,
      hasWritten: false
    };
    this.#under.add(mine);
    try {
      const answer = await work();
      await this.#lastWrite;
      if (mine.why !== null) {
        throw mine.why;
      }
      return { answer };
    } catch (error) {
      return { error, mine };
    } finally {
      this.#under.delete(mine);
    }
  }

  /** `by`: the answers being worked on as it was kept, one of which keeps it. */
  async #write(
    next: Held,
    rows: readonly KeptRow[],
    by: readonly { hasWritten: boolean }[]
  ): Promise<void> {
    try {
      await this.#shelf.keep({
        camp: next.camp,
        isCampNew: next.camp !== this.#written.camp,
        rows,
        all: () => [...next.made.values()],
        file: this.#file
      });
      this.#written = next;
      for (const one of by) {
        one.hasWritten = true;
      }
    } catch (error) {
      const why = notKept(error);
      for (const one of this.#under) {
        const isItsOwn = by.length === 1 && by[0] === one;
        // Something of it may be written and this may be another's: neither done nor not done is known.
        one.why = one.hasWritten && !isItsOwn ? NO_REPLY : why;
      }
      this.#now = this.#written;
      this.#rows = this.#withStart(this.#now);
      this.#failed += 1;
      this.#saves += 1;
      this.#undone();
    }
  }
}
