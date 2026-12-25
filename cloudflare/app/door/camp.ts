/**
 * The made-up camp this tab holds: one season's setup and its weeks, in the camp's own store
 * (`campInThisBrowser`), which checks every save of either by the camp's rules. Until something is
 * changed it is as its file has it; after that it stays across a reload and goes when the tab closes.
 *
 * What the store has no place for is a row of a family's own kind, kept with `keep` or beside a change
 * to setup, and read back with `kept`.
 */
import { campInThisBrowser } from "../../../screens/records/camp-in-browser.ts";
import { refused, type Answer } from "../../../screens/records/failure.ts";
import type { WhichWeek } from "../../../screens/records/in-browser.ts";
import {
  day,
  MOST_DAYS,
  type CampRecords,
  type Change,
  type Day,
  type DayCells
} from "../../../screens/records/records.ts";
import type { KeptCamp } from "../../../screens/records/setup-in-memory.ts";
import {
  LIST_KINDS,
  type RowChange,
  type SeasonSetup,
  type SetupSaved
} from "../../../screens/records/setup.ts";
import { keyOf } from "../../../screens/records/setup-plan.ts";
import { list, readAs } from "../../../screens/records/shape.ts";
import { thrown } from "./errors.ts";
import type { KeptAs, KeptKind } from "./kept-kinds.ts";
import { keptCamp, KeptInTab, type KeptRow } from "./kept.ts";
import { inOrder } from "./order.ts";
import { draftOf, SCHEDULES } from "./schedules.ts";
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
}

/** One program's week as it is kept. */
export type KeptWeek = KeptCamp["schedules"][number];

/** What a person's own action on the whole week makes of it, and the families' rows that go with it. */
export interface WeekReplaced {
  readonly week: Pick<KeptWeek, "option" | "notes" | "days">;
  readonly beside?: readonly KeptRow[];
}

export interface CampInTab {
  /** Whether what this tab kept couldn't be read when the page opened, so the camp is as its file has it. */
  readonly isLost: boolean;
  /** The season's whole setup as it is now, each list in the order a screen shows it. */
  readonly setup: () => Promise<SeasonSetup>;
  /**
   * One change to setup. `plan` is given setup as it is when its turn comes, and nothing else is saved
   * until the change is; it throws what the person is to be told instead of saving. The camp's own
   * rules are asked after it, and what they refuse is thrown in their words. A schedule goes with its
   * program or week, and so does all kept under its id.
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
   * changed. So a call keeps all it changes at once.
   */
  readonly keep: (rows: readonly KeptRow[]) => void;
  /** Every row of a family's own kind that is there, in the order they were first kept. */
  readonly kept: <K extends KeptKind>(kind: K) => KeptAs<K>[];
  /** Every row of setup that isn't as the file has it. */
  readonly changes: () => Promise<readonly ChangedRow[]>;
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

const isWeek =
  ({ season, program, week }: WhichWeek) =>
  (one: WhichWeek): boolean =>
    one.season === season && one.program === program && one.week === week;

export function campInThisTab(
  file: string,
  tab: Storage,
  askCore: (request: string) => Promise<string>
): CampInTab {
  const kept = new KeptInTab(tab, `${KEPT} ${file}`);
  // Each was held to its kind's shape as it was kept, or as this page opened.
  const keptOf = <K extends KeptKind>(kind: K): KeptAs<K>[] =>
    kept.rows.flatMap((one) =>
      one.kind === kind && one.row !== null ? [one.row as KeptAs<K>] : []
    );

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
            kept.keep({ ...next, schedules: touched(next) }, beside);
            outcome = {};
          } catch (error) {
            outcome = { error };
          }
        }
      },
      askCore
    );

  /** The week as it is now: laid down by setup's names now when no one has built it. */
  const weekThere = (camp: KeptCamp, which: WhichWeek): KeptWeek | undefined =>
    [...touched(camp), ...started.map(({ week }) => week)].find(isWeek(which));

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
    store ??= storeOver(await campNow());
    beside = rows;
    outcome = null;
    const answer = await save(store);
    const wrote = outcome as { readonly error?: unknown } | null;
    beside = [];
    if (wrote !== null && "error" in wrote) {
      store = undefined;
      throw wrote.error;
    }
    if (wrote === null && "answer" in answer && rows.length > 0) {
      // Nothing of the store's changed, so it kept nothing: these still are.
      kept.keep(kept.camp, rows);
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
    const setup = setupOf(camp);
    if (
      weekThere(camp, which) !== undefined ||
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

  return {
    isLost: kept.isLost,
    setup: async () => setupOf(await campNow()),
    changeSetup: (plan) =>
      inTurn(async () => {
        const camp = await campNow();
        const { rows, beside: ownRows = [] } = plan(setupOf(camp));
        const more = [...ownRows, ...withTheirSchedules(camp, rows)];
        if (rows.length === 0) {
          if (more.length > 0) {
            kept.keep(kept.camp, more);
          }
          return null;
        }
        const [season] = camp.seasons;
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
          const there = weekThere(await campNow(), change);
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
          const revision =
            camp.seasons.find(({ setup }) => setup.season.id === which.season)
              ?.revision ?? "";
          return `${revision}.${String(next.rev)}`;
        })
    },
    asSetUp: async (program, week) => {
      const setup = setupOf(await campNow());
      const which = { season: setup.season.id, program, week };
      return startedWeek(setup, which, [], askCore);
    },
    notPlaced: (program, week) =>
      started.find(
        (one) => one.week.program === program && one.week.week === week
      )?.notPlaced ?? [],
    weeks: async () => touched(await campNow()),
    keep(rows) {
      kept.keep(kept.camp, rows);
    },
    kept: keptOf,
    changes: async () =>
      differences(setupOf(await asItCame()), setupOf(await campNow()))
  };
}
