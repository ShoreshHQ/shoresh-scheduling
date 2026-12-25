/**
 * The made-up camp this tab holds: one season's setup and its weeks, in the camp's own store
 * (`campInThisBrowser`), which checks every save of either by the camp's rules. Until something is
 * changed it is as its file has it; after that it stays across a reload and goes when the tab closes.
 *
 * What the store has no place for is a row of a family's own kind, kept with `keep` or beside a change
 * to setup, and read back with `kept`.
 */
import { campInThisBrowser } from "../../../screens/records/camp-in-browser.ts";
import type { Answer } from "../../../screens/records/failure.ts";
import type { WhichWeek } from "../../../screens/records/in-browser.ts";
import type { CampRecords, Change } from "../../../screens/records/records.ts";
import type { KeptCamp } from "../../../screens/records/setup-in-memory.ts";
import {
  LIST_KINDS,
  type RowChange,
  type SeasonSetup,
  type SetupSaved
} from "../../../screens/records/setup.ts";
import { keyOf } from "../../../screens/records/setup-plan.ts";
import { readAs } from "../../../screens/records/shape.ts";
import { thrown } from "./errors.ts";
import type { KeptAs, KeptKind } from "./kept-kinds.ts";
import { keptCamp, KeptInTab, type KeptRow } from "./kept.ts";
import { inOrder } from "./order.ts";
import { startedWeek, type Started } from "./start-week.ts";

export type { KeptRow };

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
}

/** One program's week as it is kept. */
export type KeptWeek = KeptCamp["schedules"][number];

export interface CampInTab {
  /** Whether what this tab kept couldn't be read when the page opened, so the camp is as its file has it. */
  readonly isLost: boolean;
  /** The season's whole setup as it is now, each list in the order a screen shows it. */
  readonly setup: () => Promise<SeasonSetup>;
  /**
   * One change to setup. `plan` is given setup as it is when its turn comes, and nothing else is saved
   * until the change is; it throws what the person is to be told instead of saving. The camp's own
   * rules are asked after it, and what they refuse is thrown in their words.
   */
  readonly changeSetup: (
    plan: (now: SeasonSetup) => SetupEdit
  ) => Promise<SetupSaved["weeksFollowed"]>;
  /** The camp's weeks, opened and saved one at a time. */
  readonly records: {
    readonly read: CampRecords["read"];
    /** Saves the week and keeps these rows of a family's own with it: both, or neither. */
    readonly save: (
      change: Change,
      beside?: readonly KeptRow[]
    ) => ReturnType<CampRecords["save"]>;
  };
  /** What had no room in this week as it was opened, a line each; none once anyone changes it. */
  readonly notPlaced: (program: string, week: string) => readonly string[];
  /** Every week that has been built or changed by hand. */
  readonly weeks: () => Promise<readonly KeptWeek[]>;
  /**
   * Keeps these rows of a family's own, all or none, added, changed or deleted. When the tab can't
   * keep them, or one isn't of its kind's shape (kept-kinds.ts), it refuses as Apex would and nothing has
   * changed. So a call keeps all it changes at once.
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
  /** Every row of a family's own kind that is there, in the order they were first kept. */
  readonly kept: <K extends KeptKind>(kind: K) => KeptAs<K>[];
  /** Every row of setup that isn't as the file has it. */
  readonly changes: () => Promise<readonly ChangedRow[]>;
  /** The Rust core, asked as the camp's own store asks it. */
  readonly askCore: (request: string) => Promise<string>;
}

const LONGEST_WAIT = 15_000;
/** One tab may open more than one camp, so each keeps its own, by its file's name. */
const KEPT = "app-kept";

type Store = ReturnType<typeof campInThisBrowser>;

/** A week no one has built or changed: it is worked out again from setup, never kept. */
const touched = ({ schedules }: KeptCamp): KeptWeek[] =>
  schedules.filter(({ rev, option }) => rev > 0 || option !== null);

const isSameRow = (one: object, other: object): boolean => {
  const said = (row: object): string =>
    JSON.stringify(Object.entries(row).sort(([a], [b]) => (a < b ? -1 : 1)));
  return said(one) === said(other);
};

function setupOf(camp: KeptCamp): SeasonSetup {
  const [season] = camp.seasons;
  if (season === undefined) {
    throw new Error("this camp has no season");
  }
  return inOrder({ ...season.setup, campWords: camp.campWords });
}

function differences(was: SeasonSetup, now: SeasonSetup): ChangedRow[] {
  return LIST_KINDS.flatMap((kind) => {
    const byId = (setup: SeasonSetup): Map<string, object> =>
      new Map(setup[kind].map((row) => [keyOf(kind, row), row]));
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
 * A build with every fixed and recurring activity by the name this week was kept with: one renamed
 * in setup since is still the one that was there, and the store would take it for another.
 */
function asNamedThere(change: Change, there: KeptWeek | undefined): Change {
  if (change.what !== "builtWeek") {
    return change;
  }
  const names = new Map(
    (there?.days ?? []).flatMap(({ items }) =>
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
}

export function campInThisTab(
  file: string,
  tab: Storage,
  askCore: (request: string) => Promise<string>
): CampInTab {
  const kept = new KeptInTab(tab, `${KEPT} ${file}`);

  let there: Promise<KeptCamp> | undefined;
  const got = async (): Promise<KeptCamp> => {
    // Too long is a refusal like any other: the screen says so, with its own Try again.
    const reply = await fetch(file, {
      credentials: "omit",
      signal: AbortSignal.timeout(LONGEST_WAIT)
    });
    const camp = reply.ok ? readAs(keptCamp, await reply.json()) : null;
    if (camp === null || "failure" in camp) {
      throw new Error("the camp didn't come");
    }
    return camp.answer;
  };
  const asItCame = (): Promise<KeptCamp> =>
    (there ??= got().catch((error: unknown) => {
      there = undefined;
      throw error;
    }));
  const campNow = async (): Promise<KeptCamp> => {
    try {
      return kept.camp ?? (await asItCame());
    } catch {
      throw thrown({ kind: "noAnswer" });
    }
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
  /** Setup as the save under way found it, and what its change says a person picked. */
  let before: SeasonSetup | null = null;
  let picks: SetupDone["picked"] = [];
  let changes: SetupDone["rows"] = [];
  const alongs = new Map<string, (save: SetupDone) => readonly KeptRow[]>();
  /** What the families keep along with the save under way, given setup as it came out. */
  const alongOf = (after: SeasonSetup): KeptRow[] => {
    const was = before;
    return was === null
      ? []
      : [...alongs.values()].flatMap((one) =>
          one({ before: was, after, rows: changes, picked: picks })
        );
  };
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
          try {
            const along = alongOf(setupOf(next));
            kept.keep({ ...next, schedules: touched(next) }, [
              ...beside,
              ...along
            ]);
            outcome = {};
          } catch (error) {
            outcome = { error };
          }
        }
      },
      askCore
    );

  let last: Promise<unknown> = Promise.resolve();
  /** One at a time: a save waits for the core between looking at the camp and keeping it. */
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const mine = last.then(work);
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
    const camp = await campNow();
    store ??= storeOver(camp);
    before = setupOf(camp);
    beside = rows;
    outcome = null;
    const answer = await save(store);
    const wrote = outcome as { readonly error?: unknown } | null;
    beside = [];
    const along = wrote === null ? alongOf(setupOf(await campNow())) : [];
    before = null;
    picks = [];
    changes = [];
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
    const isThis = (one: WhichWeek): boolean =>
      one.season === season && one.program === program && one.week === week;
    const setup = setupOf(camp);
    if (
      [...touched(camp), ...started.map((one) => one.week)].some(isThis) ||
      setup.season.id !== season ||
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

  return {
    isLost: kept.isLost,
    setup: async () => setupOf(await campNow()),
    alongSetup: (name, along) => {
      alongs.set(name, along);
    },
    changeSetup: (plan) =>
      inTurn(async () => {
        const camp = await campNow();
        const { rows, beside: more = [], picked = [] } = plan(setupOf(camp));
        if (rows.length === 0) {
          if (more.length > 0) {
            kept.keep(kept.camp, more);
          }
          return null;
        }
        const [season] = camp.seasons;
        picks = picked;
        changes = rows;
        const answer = await saved(
          ({ setup }) =>
            setup.save({
              what: "setup",
              season: season?.setup.season.id ?? "",
              seen: season?.revision ?? null,
              rows: [...rows]
            }),
          more
        );
        if ("failure" in answer) {
          throw thrown(answer.failure);
        }
        started = [];
        store = undefined;
        return answer.answer.weeksFollowed;
      }),
    records: {
      read: (what) =>
        inTurn(async () => {
          await startIfNew(what);
          store ??= storeOver(await campNow());
          return store.records.read(what);
        }),
      save: (change, rows = []) =>
        inTurn(async () => {
          await startIfNew(change);
          const there = touched(await campNow()).find(
            ({ program, week }) =>
              program === change.program && week === change.week
          );
          const named = asNamedThere(change, there);
          return saved(({ records }) => records.save(named), rows);
        })
    },
    notPlaced: (program, week) =>
      started.find(
        (one) => one.week.program === program && one.week.week === week
      )?.notPlaced ?? [],
    weeks: async () => touched(await campNow()),
    keep(rows) {
      kept.keep(kept.camp, rows);
    },
    // Each was held to its kind's shape as it was kept, or as this page opened.
    kept: <K extends KeptKind>(kind: K) =>
      kept.rows.flatMap((one) =>
        one.kind === kind && one.row !== null ? [one.row as KeptAs<K>] : []
      ),
    changes: async () =>
      differences(setupOf(await asItCame()), setupOf(await campNow())),
    askCore
  };
}
