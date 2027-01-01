/**
 * The camp this tab holds: its seasons' setup and their weeks, in the camp's own store
 * (`campInThisBrowser`), which checks every save of either by the camp's rules. Until something is
 * changed it is as it started (the preview's made-up file, or nothing); after that it stays across a
 * reload (kept.ts, `Keeping`).
 *
 * What the store has no place for is a row of a family's own kind, kept with `keep` or beside a change
 * to setup, and read back with `kept`.
 */
import { campInThisBrowser } from "../../../../screens/records/camp-in-browser.ts";
import { refused, type Answer } from "../../../../screens/records/failure.ts";
import type { WhichWeek } from "../../../../screens/records/in-browser.ts";
import {
  day,
  MOST_DAYS,
  type RecordsKeptHere,
  type Change,
  type Day,
  type DayCells
} from "../../../../screens/records/records.ts";
import type { KeptCamp } from "../../../../screens/records/setup-in-memory.ts";
import {
  LIST_KINDS,
  type RowChange,
  type SeasonSetup,
  type SetupSaved
} from "../../../../screens/records/setup.ts";
import { keyOf } from "../../../../screens/records/setup-plan.ts";
import { fileAsItComes } from "../../../../screens/records/web.ts";
import { list, readAs } from "../../../../screens/records/shape.ts";
import {
  archivedRefusal,
  BRING_IT_BACK
} from "../../../../screens/setup/season.ts";
import { refusalFromServer, thrown, type FromServer } from "./errors.ts";
import type { LinkedChoice } from "./elective-rows.ts";
import {
  goingWith,
  isInRuns,
  type KeptAs,
  type KeptKind,
  type KindInRuns
} from "./kept-kinds.ts";
import {
  campFile,
  isSaid,
  KeptInTab,
  type HowLost,
  type Keeping,
  type KeptRow
} from "./kept.ts";
import type { Shelf } from "./shelf.ts";
import { by, inOrder } from "./order.ts";
import { RAIN, rainRow, standing } from "./rain-marks.ts";
import { draftOf, SCHEDULES } from "./schedules.ts";
import { askedOf, startedWeek, type Started } from "./start-week.ts";
import { eventDates } from "./week-specials.ts";

export type { KeptRow };

/** The most weeks a season holds in the preview. This copy's own setting: the camp's records have none. */
export const PREVIEW_WEEKS = 10;
export const PREVIEW_WEEKS_REFUSAL = `The preview holds up to ${String(PREVIEW_WEEKS)} weeks.`;

/** A row of setup that isn't as the camp's file has it. */
export interface ChangedRow {
  /** Which list of the season's it is in ("groups"). */
  readonly kind: string;
  readonly id: string;
  /** As it is now, and as the file has it; null where it isn't there. */
  readonly row: object | null;
  readonly was: object | null;
}

/** What one change makes of setup, and the families' rows that go with it, all or none. */
export interface SetupEdit {
  readonly rows: readonly RowChange[];
  readonly beside?: readonly KeptRow[];
  /** Fields a person picked in this change, even to the value they had ("Same location?" keeps one's count). */
  readonly picked?: readonly Picked[];
}

/** A field of a record a person had their say on. */
export interface Picked {
  readonly id: string;
  readonly field: string;
}

/** What a save of setup did: asked of every family that has something to keep along with it. */
export interface SetupDone {
  readonly before: SeasonSetup;
  readonly after: SeasonSetup;
  readonly rows: readonly RowChange[];
  readonly picked: readonly Picked[];
  /** The season's linked choices (they are kept beside setup, not in it), before and after. */
  readonly linked: {
    readonly before: readonly LinkedChoice[];
    readonly after: readonly LinkedChoice[];
  };
}

/** A new season: its own row, and whatever else it starts with. */
export interface NewSeason extends SetupEdit {
  readonly season: string;
}

/** A season that takes no change until it is brought back (WEEK-1.10), kept under its own id. */
const ARCHIVED = "archivedSeasons";

/**
 * Said where the season the screens open on is truly meant (a camp-wide read or change, or a call that
 * names no season). Every call that takes a season must be given one, so forgetting it doesn't compile.
 */
export const OPEN_SEASON = Symbol("the season the screens open on");

/**
 * What a screen sent for a season where Apex takes none to mean the one the screens open on (the setup
 * read). Everywhere else a blank is no season and is refused, never quietly the open one.
 */
export const seasonOrOpen = (sent: unknown): unknown =>
  sent === undefined || sent === null || sent === "" ? OPEN_SEASON : sent;

/** What a change is about, and so which season's it is. */
export interface About {
  /** The season's own id, or any row's of it; `OPEN_SEASON` where the season the screens open on is truly meant. */
  readonly of: unknown;
  /** What to say when that is nowhere any more. */
  readonly gone?: FromServer;
  /**
   * A change to what belongs to the camp, in no season (its words): an archived season doesn't stop it,
   * as Apex's CampLabelTrigger asks no season (WEEK-1.10 holds a season's own records).
   */
  readonly ofCamp?: true;
  /** What a refusal names. Unsaid, it is the row `of` is; blank, nothing. */
  readonly named?: string;
}

/** One program's week as it is kept. */
export type KeptWeek = KeptCamp["schedules"][number];

/** What a person's own action on the whole week makes of it, and the families' rows that go with it. */
export interface WeekReplaced {
  readonly week: Pick<KeptWeek, "option" | "notes" | "days">;
  readonly beside?: readonly KeptRow[];
}

/** All that was kept in a copy of a camp; no `camp` when that came out as it was. */
export interface MadeOfACopy {
  readonly camp: KeptCamp | null;
  readonly rows: readonly KeptRow[];
}

export interface CampInTab {
  /**
   * Whether what was kept couldn't be read when the page opened. The preview's camp is then as its file
   * has it; a camp of its own refuses every call.
   */
  readonly isLost: boolean;
  /** Why it was lost, for the words that say so: null when it was not. */
  readonly howLost: HowLost | null;
  /** One question to the core, by its call; what it refuses is thrown. */
  readonly askCore: (
    request: Readonly<Record<string, unknown>>
  ) => Promise<unknown>;
  /**
   * The core's reply as it came, a refusal's details too, for a family that reads them (the learned
   * screen's refusals, Camp words'). `askCore` throws a refusal in its words and loses them.
   */
  readonly askCoreRaw: (request: string) => Promise<string>;
  /** Every season's whole setup as it is now, the last to start first, as a screen lists them. */
  readonly seasons: () => Promise<readonly SeasonSetup[]>;
  readonly campWords: () => Promise<KeptCamp["campWords"]>;
  /** What the camp's file calls it: its season's name there. None for a camp not begun. */
  readonly nameInFile: () => Promise<string | null>;
  /**
   * The setup of the season `of` is: its own id, or any row's of it. With `OPEN_SEASON`, the season the
   * screens open on. One that is nowhere (deleted since, say) is refused, as `gone` says it.
   */
  readonly setup: (of: unknown, gone?: FromServer) => Promise<SeasonSetup>;
  /** Whether nothing in this season may change until it is brought back (WEEK-1.10). */
  readonly isArchived: (season: string) => boolean;
  /** Archives a season, or brings it back. */
  readonly archive: (season: unknown, isArchived: boolean) => Promise<void>;
  /**
   * One change to a season's setup. `plan` is given it as it is when its turn comes, may ask the core
   * about it, and nothing else is saved until the change is; it throws what the person is to be told
   * instead of saving. The camp's own rules are asked after it, and what they refuse is thrown in
   * their words. An archived season takes none. `weeks`: every week of the season that is built or changed by hand,
   * as it is then. A schedule goes with its season, program or week, and so does all kept under its id.
   */
  readonly changeSetup: (
    plan: (
      now: SeasonSetup,
      weeks: readonly KeptWeek[]
    ) => SetupEdit | Promise<SetupEdit>,
    about: About
  ) => Promise<SetupSaved["weeksFollowed"]>;
  /** Makes a season in its turn, from the seasons there are then; refused as any change is. */
  readonly addSeason: (
    plan: (seasons: readonly SeasonSetup[]) => NewSeason
  ) => Promise<void>;
  /** The camp's weeks, opened and saved one at a time. */
  readonly records: {
    readonly read: RecordsKeptHere["read"];
    /**
     * Saves the week and keeps these rows of a family's own with it: both, or neither. `check` is given
     * the week and setup as they are when its turn comes, if the change was made from them, and throws
     * what the person is to be told instead of saving.
     */
    readonly save: (
      change: Change,
      beside?: readonly KeptRow[],
      check?: (now: KeptWeek, setup: SeasonSetup) => void
    ) => ReturnType<RecordsKeptHere["save"]>;
    /**
     * The whole week as a person chose to have it, its locks, time blocks and groups too (Start over,
     * Restore, Apply to other weeks, Update to match setup): what the lock gate leaves to them
     * (LockGate, LOCK-4.13), and `save` can't do. `plan` is given the week as it is when its turn
     * comes; null changes nothing. Answers the week's new `seen`, or null when nothing was kept.
     */
    readonly replace: (
      which: WhichWeek,
      plan: (now: KeptWeek) => WeekReplaced | null
    ) => Promise<string | null>;
  };
  /** This week as setup alone lays it down now, whatever is built in it. */
  readonly asSetUp: (program: string, week: string) => Promise<Started>;
  /** What had no room in this week as it was opened, a line each; none once anyone changes it. */
  readonly notPlaced: (program: string, week: string) => readonly string[];
  /** Every week that has been built or changed by hand. */
  readonly weeks: () => Promise<readonly KeptWeek[]>;
  /**
   * Keeps these rows of a family's own, all or none, added, changed or deleted. When the tab can't
   * keep them, or one isn't of its kind's shape (kept-kinds.ts), it refuses as Apex would and nothing has
   * changed. So a call keeps all it changes at once. That they are written is `whole`'s to wait for.
   */
  readonly keep: (rows: readonly KeptRow[]) => void;
  /**
   * A family's say on every save of setup, whoever makes it: given what the save did, it answers the
   * rows to keep in the same step, so no save can miss it. One per name; a second replaces the first.
   */
  readonly alongSetup: (
    name: string,
    along: (save: SetupDone) => readonly KeptRow[]
  ) => void;
  /** What the families keep along with a change to setup that isn't a save of it (a linked choice's). */
  readonly alongside: (save: SetupDone) => readonly KeptRow[];
  /**
   * Every row of a family's own kind that is there, in the order they were first kept. Seats and choices
   * are `inRuns`'s: asked for here while any run's are apart, it throws rather than leave those out.
   */
  readonly kept: <K extends KeptKind>(kind: K) => KeptAs<K>[];
  /**
   * The seats or choices of these runs, a run after another. A camp of several summers opens without them,
   * so they are brought first (`bring`): any still apart, and this throws, never answers that there are none.
   */
  readonly inRuns: <K extends KindInRuns>(
    kind: K,
    runs: Iterable<string>
  ) => KeptAs<K>[];
  /** Has the seats and choices of these runs here, from where the camp is kept if need be. */
  readonly bring: (runs: Iterable<string>) => Promise<void>;
  /** Does what answers a screen, and gives the answer once all it kept, or read, is written (kept.ts). */
  readonly whole: <T>(
    work: () => Promise<T>,
    isSafeAgain?: boolean
  ) => Promise<T>;
  /** How many times anything of this camp was kept: the same after a wait, and nothing changed in it. */
  readonly saves: () => number;
  /**
   * The camp as it is now, for another to open with, and the one step that keeps here all that one kept
   * since: false, and nothing is, when anything was kept meanwhile, here or where it is stored. So what
   * takes several saves is worked out on a copy, and is kept whole or not at all. No screen asks for it.
   */
  readonly copied: () => {
    readonly had: NonNullable<Shelf["had"]>;
    readonly bring: NonNullable<Shelf["bring"]>;
    readonly keep: (made: MadeOfACopy) => Promise<boolean>;
  };
  /** Every row of the season `of` is that isn't as the file has it. */
  readonly changes: (of: unknown) => Promise<readonly ChangedRow[]>;
}

/** The camp's file is given up on only once nothing of it has come for this long. */
const LONGEST_WAIT = 30_000;
/** The same for the same text, and no other's. */
async function printOf(text: string): Promise<string> {
  const print = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text)
  );
  return [...new Uint8Array(print)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

type Store = ReturnType<typeof campInThisBrowser>;

/** What a camp of its own starts as. */
const NOT_BEGUN: KeptCamp = {
  format: 1,
  campWords: [],
  seasons: [],
  schedules: [],
  saves: []
};

/** A week no one has built or changed: it is worked out again from setup, never kept. */
const touched = ({ schedules }: KeptCamp): KeptWeek[] =>
  schedules.filter(({ rev, option }) => rev > 0 || option !== null);

/** The kinds of setup whose delete can take seats or choices along, itself or by what goes with it. */
const TAKES_SEATS: ReadonlySet<RowChange["kind"]> = new Set([
  "seasons",
  "programs",
  "divisions",
  "groups",
  "weeks",
  "electiveSets"
] as const);

/** Every id a camp has in its setup. */
const idsIn = (camp: KeptCamp): Set<string> =>
  new Set(
    camp.seasons.flatMap(({ setup }) => [
      setup.season.id,
      ...LIST_KINDS.flatMap((kind): readonly object[] => setup[kind]).flatMap(
        (row) => ("id" in row ? [row.id as string] : [])
      )
    ])
  );

const isSameRow = (one: object, other: object): boolean => {
  const said = (row: object): string =>
    JSON.stringify(Object.entries(row).sort(([a], [b]) => (a < b ? -1 : 1)));
  return said(one) === said(other);
};

/** Every season, the last to start first (SeasonSetupController.getSeasons); two that start together, by name. */
const seasonsOf = (
  camp: KeptCamp,
  drafts: readonly { readonly week: string; readonly days: readonly Day[] }[]
): SeasonSetup[] =>
  by(
    camp.seasons.map(({ setup }) =>
      inOrder({
        ...setup,
        campWords: camp.campWords,
        specialDates: [...setup.specialDates, ...eventDates(setup, drafts)]
      })
    ),
    ({ season: { name, id } }) => [name.toLowerCase(), id]
  ).sort((a, b) => b.season.startDate.localeCompare(a.season.startDate));

/** The row this is, in whichever list of the season's it is. */
const rowIn = (setup: SeasonSetup, id: unknown): object | undefined =>
  LIST_KINDS.flatMap((kind): readonly object[] => setup[kind]).find(
    (row) => "id" in row && row.id === id
  );
/** Only that is the open season: a blank value from a screen is no season, and is refused as one not found. */
const isNone = (of: unknown): boolean => of === OPEN_SEASON;

const NOT_FOUND = "That was not found, or you do not have access to it.";
export const notFound = (): FromServer => refusalFromServer(NOT_FOUND);

/** From nothing, for a season the camp's file doesn't have. */
function differences(
  was: SeasonSetup | undefined,
  now: SeasonSetup
): ChangedRow[] {
  return LIST_KINDS.flatMap((kind) => {
    const byId = (setup: SeasonSetup | undefined): Map<string, object> =>
      new Map(setup?.[kind].map((row) => [keyOf(kind, row), row]));
    const [before, after] = [byId(was), byId(now)];
    return [...new Set([...before.keys(), ...after.keys()])].flatMap((id) => {
      const [one, other] = [before.get(id) ?? null, after.get(id) ?? null];
      return one !== null && other !== null && isSameRow(one, other)
        ? []
        : [{ kind, id, row: other, was: one }];
    });
  });
}

/**
 * Days with every fixed and recurring activity by the name this week was kept with: one renamed in
 * setup since is still the one that was there, and the store would take it for another.
 */
function asNamedThere<T extends DayCells>(
  days: readonly T[],
  there: readonly Day[]
): T[] {
  const names = new Map(
    there.flatMap(({ items }) =>
      items
        .filter(({ kind }) => kind !== "A")
        .map(({ id, name }) => [id, name] as const)
    )
  );
  return days.map((day) => ({
    ...day,
    items: day.items.map((item) =>
      item.id === null || item.kind === "A"
        ? item
        : { ...item, name: names.get(item.id) ?? item.name }
    )
  }));
}

/** What a screen says back of a week at this save, and of its season's setup, as the store says it. */
const seenOf = ({ seasons }: KeptCamp, season: string, rev: number): string =>
  `${seasons.find(({ setup }) => setup.season.id === season)?.revision ?? ""}.${String(rev)}`;

const isWeek =
  ({ season, program, week }: WhichWeek) =>
  (one: WhichWeek): boolean =>
    one.season === season && one.program === program && one.week === week;

const rowsOf = <K extends KeptKind>(
  rows: readonly KeptRow[],
  kind: K
): KeptAs<K>[] =>
  rows.flatMap((one) =>
    one.kind === kind && one.row !== null ? [one.row as KeptAs<K>] : []
  );

/** Every rain mark whose cell, in the schedules as they now are, still holds what it marks. */
function marksStanding(
  camp: KeptCamp | null,
  rows: readonly KeptRow[]
): KeptRow[] {
  const days = new Map<string, readonly Day[]>([
    ...(camp === null ? [] : touched(camp)).map(
      (one) => [draftOf(one.program, one.week), one.days] as const
    ),
    ...rowsOf(rows, SCHEDULES).map((one) => [one.id, one.days] as const)
  ]);
  return rowsOf(rows, RAIN).map((one) =>
    rainRow(one.id, standing(one.days, days.get(one.id) ?? []))
  );
}

export function campInThisTab(
  keeping: Keeping,
  shelf: Shelf,
  askCore: (request: string) => Promise<string>
): CampInTab {
  const kept = new KeptInTab(keeping.kind, shelf, marksStanding, () => {
    started = [];
    store = undefined;
  });
  // Each was held to its kind's shape as it was kept, or as this page opened.
  const keptOf = <K extends KeptKind>(kind: K): KeptAs<K>[] => {
    if (isInRuns(kind) && kept.isAnyApart) {
      throw new Error(`Not every run's ${kind} are here.`);
    }
    return rowsOf(kept.rows, kind);
  };
  const inRuns = <K extends KindInRuns>(
    kind: K,
    runs: Iterable<string>
  ): KeptAs<K>[] => {
    const asked = [...new Set(runs)];
    const apart = asked.find((run) => kept.isApart(run));
    if (apart !== undefined) {
      throw new Error(`The ${kind} of ${apart} aren't here.`);
    }
    const byRun = Map.groupBy(rowsOf(kept.rows, kind), ({ run }) => run);
    return asked.flatMap((run) => byRun.get(run) ?? []);
  };
  /** The runs whose seats or choices a change to setup that takes these ids away would take too. */
  const runsLosing = (camp: KeptCamp, gone: ReadonlySet<string>): string[] => {
    const inGroup = new Set(
      camp.seasons.flatMap(({ setup }) =>
        setup.groups.some(({ id }) => gone.has(id)) ? [setup.season.id] : []
      )
    );
    return keptOf("electiveRuns").flatMap((run) =>
      inGroup.has(run.season) ||
      [run.season, run.week, run.electiveSet].some((id) => gone.has(id))
        ? [run.id]
        : []
    );
  };

  /** With the days each event is on, by every draft there is now. */
  const seasonsIn = (camp: KeptCamp): SeasonSetup[] =>
    seasonsOf(camp, [
      ...touched(camp),
      ...keptOf(SCHEDULES).filter(({ status }) => status === "Draft")
    ]);

  let there: Promise<KeptCamp> | undefined;
  const got = async (file: string): Promise<KeptCamp> => {
    // Too long is a refusal like any other: the screen says so, with its own Try again.
    const { ok, text } = await fileAsItComes(
      file,
      { credentials: "omit" },
      LONGEST_WAIT
    );
    const read = ok ? readAs(campFile, JSON.parse(text)) : null;
    if (read === null || "failure" in read) {
      throw new Error("the camp didn't come");
    }
    kept.startFrom(read.answer.rows, await printOf(text));
    return read.answer.camp;
  };
  const asItCame = (): Promise<KeptCamp> =>
    (there ??= (
      keeping.kind === "own" ? Promise.resolve(NOT_BEGUN) : got(keeping.file)
    ).catch((error: unknown) => {
      there = undefined;
      throw error;
    }));
  const campNow = async (): Promise<KeptCamp> => {
    // Its file first, whatever is kept: it has the rows nothing was made of here.
    const came = await asItCame().catch(() => {
      throw thrown({ kind: "noAnswer" });
    });
    return kept.camp ?? came;
  };

  /** Made again whenever what is kept changed under it: it holds a copy of its own. */
  let store: Store | undefined;
  /** Each week opened with nothing built or changed in it, as setup lays it down now. */
  let started: readonly {
    readonly week: KeptWeek;
    readonly notPlaced: Started["notPlaced"];
  }[] = [];
  /** What goes with the save under way, and what became of keeping it. */
  let beside: readonly KeptRow[] = [];
  let outcome: { readonly error?: unknown } | null = null;
  /** The season a setup save is for, as it was found, and what its change says a person picked. */
  let saving: { readonly season: string; readonly before: SeasonSetup } | null =
    null;
  let picks: SetupDone["picked"] = [];
  let changes: SetupDone["rows"] = [];
  const alongs = new Map<string, (save: SetupDone) => readonly KeptRow[]>();
  /** What the families keep along with the save under way, given setup as it came out. */
  const alongOf = (camp: KeptCamp): KeptRow[] => {
    const now = saving;
    // A season that is gone has no guesses left to forget.
    if (
      now === null ||
      !camp.seasons.some(({ setup }) => setup.season.id === now.season)
    ) {
      return [];
    }
    const sets = new Set(now.before.electiveSets.map(({ id }) => id));
    const linkedBefore = keptOf("linkedChoices").filter(({ electiveSet }) =>
      sets.has(electiveSet)
    );
    // What the save keeps beside setup, as it will be once kept.
    const linkedAfter = [
      ...linkedBefore.filter(
        ({ id }) =>
          !beside.some((one) => one.kind === "linkedChoices" && one.id === id)
      ),
      ...beside.flatMap((one) =>
        one.kind === "linkedChoices" && one.row !== null
          ? [one.row as LinkedChoice]
          : []
      )
    ];
    return alongside({
      before: now.before,
      after: setupOf(camp, now.season),
      rows: changes,
      picked: picks,
      linked: { before: linkedBefore, after: linkedAfter }
    });
  };
  const alongside = (save: SetupDone): KeptRow[] =>
    [...alongs.values()].flatMap((one) => one(save));
  const storeOver = (camp: KeptCamp): Store =>
    campInThisBrowser(
      {
        read: () =>
          JSON.stringify({
            ...camp,
            schedules: [...touched(camp), ...started.map(({ week }) => week)]
          }),
        write: (text) => {
          const next = JSON.parse(text) as KeptCamp;
          const there = idsIn(next);
          const gone = [...idsIn(camp)].filter((id) => !there.has(id));
          try {
            const apart = runsLosing(camp, new Set(gone)).find((run) =>
              kept.isApart(run)
            );
            if (apart !== undefined) {
              // What goes with it would stay: saveSetup brings them first.
              throw new Error(`The seats of ${apart} go too, and aren't here.`);
            }
            kept.keep({ ...next, schedules: touched(next) }, [
              ...beside,
              ...alongOf(next),
              ...goingWith(gone, kept.rows)
            ]);
            outcome = {};
          } catch (error) {
            outcome = { error };
          }
        }
      },
      askCore,
      ({ week }) =>
        keptOf(SCHEDULES).filter(
          (one) => one.week === week && one.status === "Published"
        )
    );

  /** The week as it is now: laid down by setup's names now when no one has built it. */
  const weekThere = (camp: KeptCamp, which: WhichWeek): KeptWeek | undefined =>
    [...touched(camp), ...started.map(({ week }) => week)].find(isWeek(which));

  let last: Promise<unknown> = Promise.resolve();
  /**
   * One at a time, and each written before the next: a save waits for the core between looking at the
   * camp and keeping it.
   */
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const mine = last.then(() => kept.whole(work));
    last = mine.catch(() => undefined);
    return mine;
  };

  /**
   * A save the store makes, and the rows that go with it. What the tab didn't keep is never shown as
   * saved: the store went on without it, so another is made of what the tab still has.
   */
  async function saved<T>(
    save: (store: Store) => Promise<Answer<T>>,
    rows: readonly KeptRow[]
  ): Promise<Answer<T>> {
    store ??= storeOver(await campNow());
    beside = rows;
    outcome = null;
    let answer: Answer<T>;
    try {
      answer = await save(store);
    } finally {
      beside = [];
    }
    const wrote = outcome as { readonly error?: unknown } | null;
    const along = wrote === null ? alongOf(await campNow()) : [];
    if (wrote !== null && "error" in wrote) {
      store = undefined;
      throw wrote.error;
    }
    if (
      wrote === null &&
      "answer" in answer &&
      rows.length + along.length > 0
    ) {
      // Nothing of the store's changed, so it kept nothing: these still are. A person's say on a
      // field still counts, though it came out the same (MEMO-8.2).
      kept.keep(kept.camp, [...rows, ...along]);
    }
    return answer;
  }

  /**
   * Starts this week if no one has built or changed it. It is laid down again after every change to
   * setup, so it is always as setup is now. One that isn't in setup is the store's to refuse.
   */
  async function startIfNew(which: WhichWeek): Promise<void> {
    const camp = await campNow();
    const { season, program, week } = which;
    const setup = seasonsIn(camp).find((one) => one.season.id === season);
    if (
      weekThere(camp, which) !== undefined ||
      setup === undefined ||
      !setup.programs.some(({ id }) => id === program) ||
      !setup.weeks.some(({ id }) => id === week)
    ) {
      return;
    }
    const { days, notPlaced } = await startedWeek(
      setup,
      which,
      (await asItCame()).schedules,
      askCore
    );
    started = [
      ...started,
      {
        week: {
          season,
          program,
          week,
          days,
          rev: 0,
          option: null,
          notes: null
        },
        notPlaced
      }
    ];
    store = undefined;
  }

  const isArchived = (season: string): boolean =>
    kept.rows.some(
      ({ kind, id, row }) => kind === ARCHIVED && id === season && row !== null
    );
  const setupOf = (
    camp: KeptCamp,
    of: unknown,
    gone = notFound()
  ): SeasonSetup => {
    const seasons = seasonsIn(camp);
    const setup = isNone(of)
      ? // The season the screens open on is never an archived one, while there is another (WEEK-1.11).
        (seasons.find(({ season }) => !isArchived(season.id)) ?? seasons[0])
      : seasons.find(
          (one) => one.season.id === of || rowIn(one, of) !== undefined
        );
    if (setup === undefined) {
      throw gone;
    }
    return setup;
  };
  /** Refuses a change to an archived season, naming what it was about. */
  const refuseArchived = (setup: SeasonSetup, about: About): void => {
    const { id, name } = setup.season;
    if (!isArchived(id)) {
      return;
    }
    const row = rowIn(setup, about.of);
    const named =
      about.named ??
      (row !== undefined && "name" in row ? String(row.name) : "");
    throw refusalFromServer(
      `${archivedRefusal(name, named.trim() === "" ? undefined : named)} ${BRING_IT_BACK}`
    );
  };
  /** Before a week is changed, or laid down to be. */
  const refuseIfArchived = async ({
    season
  }: Pick<WhichWeek, "season">): Promise<void> => {
    if (isArchived(season)) {
      const about = { of: season };
      refuseArchived(setupOf(await campNow(), season), about);
    }
  };
  /**
   * Refuses any change to a schedule of an archived season, a built week too, or to what is known of
   * one (WEEK-1.10).
   */
  const refuseTheirSchedules = (rows: readonly KeptRow[]): void => {
    const ids = new Set(rows.map(({ id }) => id));
    const built = (kept.camp?.schedules ?? []).map(({ program, week }) => ({
      id: draftOf(program, week),
      program
    }));
    const programs = new Set(
      [...built, ...keptOf(SCHEDULES), ...rowsOf(rows, SCHEDULES)]
        .filter(({ id }) => ids.has(id))
        .map(({ program }) => program)
    );
    for (const setup of kept.camp === null ? [] : seasonsIn(kept.camp)) {
      if (setup.programs.some(({ id }) => programs.has(id))) {
        refuseArchived(setup, { of: setup.season.id });
      }
    }
  };
  /** Every row kept under the id of a schedule that goes with what this deletes. */
  const withTheirSchedules = (
    camp: KeptCamp,
    rows: readonly RowChange[]
  ): KeptRow[] => {
    const gone = new Set(
      rows.flatMap((one) => (one.do === "delete" ? [one.id] : []))
    );
    const goes = (one: {
      readonly season?: string;
      readonly program: string;
      readonly week: string;
    }): boolean =>
      [one.season, one.program, one.week].some(
        (id) => id !== undefined && gone.has(id)
      );
    const seasonOf = new Map(
      camp.seasons.flatMap(({ setup }) =>
        setup.programs.map(({ id }) => [id, setup.season.id] as const)
      )
    );
    const ids = new Set([
      ...camp.schedules
        .filter(goes)
        .map(({ program, week }) => draftOf(program, week)),
      ...keptOf(SCHEDULES)
        .filter((one) =>
          goes({ ...one, season: seasonOf.get(one.program) ?? "" })
        )
        .map(({ id }) => id)
    ]);
    return kept.rows
      .filter(({ id, row }) => ids.has(id) && row !== null)
      .map((one) => ({ ...one, row: null }));
  };
  const saveSetup = async (
    season: string,
    seen: string | null,
    { rows, beside: ownRows = [], picked = [] }: SetupEdit
  ): Promise<SetupSaved["weeksFollowed"]> => {
    const more = [...ownRows, ...withTheirSchedules(await campNow(), rows)];
    // Before anything is kept, so no season ever has an eleventh week, and nothing is half made.
    const had = new Set(
      (await campNow()).seasons
        .find(({ setup }) => setup.season.id === season)
        ?.setup.weeks.map(({ id }) => id)
    );
    const weeksNow = new Set(had);
    for (const one of rows) {
      if (one.kind !== "weeks") {
        continue;
      }
      if (one.do === "delete") {
        weeksNow.delete(one.id);
      } else {
        weeksNow.add((one.row as { id: string }).id);
      }
    }
    const added = [...weeksNow].some((id) => !had.has(id));
    if (keeping.kind === "preview" && added && weeksNow.size > PREVIEW_WEEKS) {
      throw refusalFromServer(PREVIEW_WEEKS_REFUSAL);
    }
    const going = rows.filter((one) => one.do === "delete");
    if (going.some(({ kind }) => TAKES_SEATS.has(kind))) {
      await kept.bring(
        keptOf("electiveRuns").flatMap((run) =>
          run.season === season ? [run.id] : []
        )
      );
    }
    if (rows.length === 0) {
      if (more.length > 0) {
        kept.keep(kept.camp, more);
      }
      return null;
    }
    // A season not made yet has no guesses to forget.
    const before = (await campNow()).seasons.some(
      ({ setup }) => setup.season.id === season
    )
      ? setupOf(await campNow(), season)
      : null;
    saving = before === null ? null : { season, before };
    picks = picked;
    changes = rows;
    let answer: Awaited<ReturnType<typeof saved<SetupSaved>>>;
    try {
      answer = await saved(
        ({ setup }) =>
          setup.save({ what: "setup", season, seen, rows: [...rows] }),
        more
      );
    } finally {
      // Whatever became of the save, the next one starts from nothing of this one's.
      saving = null;
      picks = [];
      changes = [];
    }
    if ("failure" in answer) {
      throw thrown(answer.failure);
    }
    started = [];
    store = undefined;
    return answer.answer.weeksFollowed;
  };

  return {
    get isLost() {
      return kept.isLost;
    },
    get howLost() {
      return kept.howLost;
    },
    askCore: (request) => askedOf(askCore, request),
    askCoreRaw: askCore,
    alongside,
    alongSetup: (name, along) => {
      alongs.set(name, along);
    },
    seasons: async () => seasonsIn(await campNow()),
    campWords: async () => (await campNow()).campWords,
    nameInFile: async () => {
      const { seasons } = await asItCame().catch(() => {
        throw thrown({ kind: "noAnswer" });
      });
      return seasons[0]?.setup.season.name ?? null;
    },
    setup: async (of, gone) => setupOf(await campNow(), of, gone),
    isArchived,
    archive: (of, isNow) =>
      inTurn(async () => {
        const camp = await campNow();
        const id = camp.seasons
          .map(({ setup }) => setup.season.id)
          .find((one) => one === of);
        if (id === undefined) {
          throw notFound();
        }
        // The camp too, so that `keep` can tell whose schedule a row is without waiting for the file.
        kept.keep(camp, [{ kind: ARCHIVED, id, row: isNow ? { id } : null }]);
      }),
    changeSetup: (plan, about) =>
      inTurn(async () => {
        const camp = await campNow();
        const now = setupOf(camp, about.of, about.gone);
        if (about.ofCamp !== true) {
          refuseArchived(now, about);
        }
        const { id } = now.season;
        const seen = camp.seasons.find(({ setup }) => setup.season.id === id);
        return saveSetup(
          id,
          seen?.revision ?? null,
          await plan(
            now,
            touched(camp).filter((one) => one.season === id)
          )
        );
      }),
    addSeason: (plan) =>
      inTurn(async () => {
        const made = plan(seasonsIn(await campNow()));
        await saveSetup(made.season, null, made);
      }),
    records: {
      read: (what) =>
        inTurn(async () => {
          await startIfNew(what);
          store ??= storeOver(await campNow());
          return store.records.read(what);
        }),
      save: (change, rows = [], check?) =>
        inTurn(async () => {
          await refuseIfArchived(change);
          await startIfNew(change);
          const camp = await campNow();
          const there = weekThere(camp, change);
          if (
            there !== undefined &&
            change.seen === seenOf(camp, change.season, there.rev)
          ) {
            check?.(there, setupOf(camp, change.season));
          }
          const named =
            change.what === "builtWeek" || change.what === "restoredWeek"
              ? {
                  ...change,
                  days: asNamedThere(change.days, there?.days ?? [])
                }
              : change;
          return saved(({ records }) => records.save(named), rows);
        }),
      replace: (which, plan) =>
        inTurn(async () => {
          await refuseIfArchived(which);
          await startIfNew(which);
          const camp = await campNow();
          const isThis = isWeek(which);
          const now = weekThere(camp, which);
          if (now === undefined) {
            const { program, week } = which;
            throw thrown(refused("noSuchWeek", { program, week }).failure);
          }
          const planned = plan(now);
          if (planned === null) {
            return null;
          }
          const { week, beside: rows = [] } = planned;
          const days = readAs(
            list(day, MOST_DAYS),
            asNamedThere(week.days, now.days)
          );
          if ("failure" in days) {
            throw new Error(`Not a week: ${JSON.stringify(days.failure)}`);
          }
          const next = {
            ...now,
            option: week.option,
            notes: week.notes,
            days: days.answer,
            rev: now.rev + 1
          };
          kept.keep(
            {
              ...camp,
              schedules: [...touched(camp).filter((one) => !isThis(one)), next]
            },
            rows
          );
          started = started.filter((one) => !isThis(one.week));
          store = undefined;
          return seenOf(camp, which.season, next.rev);
        })
    },
    asSetUp: async (program, week) => {
      const setup = setupOf(await campNow(), week);
      const which = { season: setup.season.id, program, week };
      return startedWeek(setup, which, [], askCore);
    },
    notPlaced: (program, week) =>
      started.find(
        (one) => one.week.program === program && one.week.week === week
      )?.notPlaced ?? [],
    weeks: async () => touched(await campNow()),
    keep(rows) {
      refuseTheirSchedules(rows);
      kept.keep(kept.camp, rows);
    },
    kept: keptOf,
    inRuns,
    bring: (runs) => kept.bring([...new Set(runs)]),
    whole: (work, isSafeAgain) => kept.whole(work, isSafeAgain),
    saves: () => kept.saves,
    copied: () => {
      const { saves, asHeld } = kept;
      return {
        had: asHeld,
        bring: async (runs) => {
          await kept.bring(runs);
          const asked = new Set(runs);
          return kept.rows.filter(
            ({ kind, row }) =>
              isInRuns(kind) &&
              row !== null &&
              asked.has((row as { readonly run: string }).run)
          );
        },
        // In its turn: a save under way would otherwise write the camp it began from over this one.
        keep: ({ camp, rows }) =>
          inTurn(() => {
            const isAsItWas = kept.saves === saves;
            if (isAsItWas && (camp !== null || rows.length > 0)) {
              kept.keep(camp ?? kept.camp, rows);
              started = [];
              store = undefined;
            }
            return Promise.resolve(isAsItWas);
          }).catch((error: unknown) => {
            // Someone else's save came first where it is kept: as one kept here meanwhile.
            if (isSaid(error) && error.kind === "changedSince") {
              return false;
            }
            throw error;
          })
      };
    },
    changes: async (of) => {
      const now = setupOf(await campNow(), of);
      const was = seasonsOf(await asItCame(), []).find(
        ({ season }) => season.id === now.season.id
      );
      return differences(was, now);
    }
  };
}
