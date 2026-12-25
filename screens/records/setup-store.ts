/**
 * Reading and saving a season's setup, once, for every place that keeps it. A place brings its rows
 * (`SetupKept`): the camp's own store (cloudflare/src/camp-setup.ts) and records kept in the browser
 * (setup-in-memory.ts). What a change makes of the setup is setup-plan.ts's.
 */
import { changedSince, refused, type Answer } from "./failure.ts";
import type { Day } from "./records.ts";
import { clashQuestion, type ClashQuestion } from "./setup-clash.ts";
import {
  LIST_KINDS,
  type ListKind,
  type OpenedSetup,
  type SeasonSetup,
  type SetupChange,
  type SetupSaved,
  type SetupToRead,
  type Uses,
  type UsesToRead,
  type WeekStarted,
  type WeekToStart
} from "./setup.ts";
import { keyOf, planChange } from "./setup-plan.ts";
import { isSame } from "./setup-refusals.ts";
import type { CampWordsNow } from "./setup-words.ts";
import { startWeek, type SetTimed } from "./start.ts";
import { groupsAway } from "../setup/week-exceptions.ts";
import { weeksFollowedSays } from "../setup/weeks-follow.ts";

/** A started week as far as setup needs it: what its days name, by the names they were kept with. */
export interface KeptSchedule {
  readonly program: string;
  readonly week: string;
  readonly days: readonly {
    readonly date: string;
    readonly groups: readonly { readonly id: string }[];
    readonly items: readonly {
      readonly kind: string;
      readonly id: string | null;
    }[];
  }[];
}

/** What a save does to one kind: rows put as they are here, whether new or not, and keys taken out. */
export type Written = {
  readonly [K in ListKind]: {
    readonly put: readonly SeasonSetup[K][number][];
    readonly gone: readonly string[];
  };
};

/** One save, to be written whole. */
export interface SetupWrite {
  readonly season: string;
  /** The setup afterwards; null takes the season and everything in it, its schedules too. */
  readonly next: SeasonSetup | null;
  /**
   * What differs from before. A program or week that goes takes its schedules with it. Any camp word
   * among them is a change to every season's setup, so each gets a new revision.
   */
  readonly written: Written;
  /** The revision it was made from, "" for a new season, and the one it leaves. */
  readonly from: string;
  readonly to: string;
  /** What tells this save sent again from another one, and what it is answered then. */
  readonly print: string;
  readonly answer: SetupSaved;
}

/** A save worked out, and what the core must be asked before it is kept. */
interface ToKeep {
  readonly write: SetupWrite;
  readonly clash: ClashQuestion | null;
}

/** Where one camp's setup is kept: nothing here decides anything. */
export interface SetupKept {
  /** Runs it with nothing else in between, and puts back all it wrote if it throws. */
  readonly atOnce: <T>(work: () => T) => T;
  readonly season: (
    id: string
  ) => { readonly setup: SeasonSetup; readonly revision: string } | null;
  readonly campWords: () => SeasonSetup["campWords"];
  /** The names of the camp's other seasons. */
  readonly otherSeasons: (id: string) => string[];
  readonly schedules: (season: string) => readonly KeptSchedule[];
  /** The save already made from this revision of the season, if one was. */
  readonly savedFrom: (
    season: string,
    from: string
  ) => { readonly print: string; readonly answer: SetupSaved } | null;
  readonly write: (save: SetupWrite) => void;
  readonly start: (week: WeekToStart, days: readonly Day[]) => void;
}

/**
 * A short name for a request's text: the same text has the same one. Worked out before the save
 * begins, because a browser and a Worker only do it in their own time.
 */
export async function printOf(request: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(request)
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("");
}

/** One kind's rows by key. */
function byKey(
  setup: Partial<SeasonSetup> | null,
  kind: ListKind
): Map<string, object> {
  return new Map((setup?.[kind] ?? []).map((row) => [keyOf(kind, row), row]));
}

function differences(
  was: Partial<SeasonSetup> | null,
  next: SeasonSetup | null
): Written {
  return Object.fromEntries(
    LIST_KINDS.map((kind) => {
      const before = byKey(was, kind);
      const after = byKey(next, kind);
      return [
        kind,
        {
          put: [...after]
            .filter(([key, row]) => !isSame(before.get(key), row))
            .map(([, row]) => row),
          gone: [...before.keys()].filter((key) => !after.has(key))
        }
      ];
    })
  ) as unknown as Written;
}

/** A season that goes leaves the camp its words. */
function withoutWords(written: Written): Written {
  return { ...written, campWords: { put: [], gone: [] } };
}

function changesNothing(written: Written): boolean {
  return Object.values(written).every(
    ({ put, gone }) => put.length === 0 && gone.length === 0
  );
}

export class SetupStore {
  readonly #kept: SetupKept;
  readonly #wordsOf: (campWords: SeasonSetup["campWords"]) => CampWordsNow;

  /** `wordsOf` asks the core (setup-words.ts); it is asked only when a sentence needs it. */
  constructor(
    kept: SetupKept,
    wordsOf: (campWords: SeasonSetup["campWords"]) => CampWordsNow
  ) {
    this.#kept = kept;
    this.#wordsOf = wordsOf;
  }

  read({ season }: SetupToRead): Answer<OpenedSetup> {
    const now = this.#kept.season(season);
    return now === null
      ? refused("noSuchSeason", { season })
      : { answer: { ...now.setup, seen: now.revision } };
  }

  /** Decision 15: "Bunk 3 is in 2 schedules. Delete anyway?" (Apex `ScheduleUses`). */
  uses({ season, kind, id }: UsesToRead): Answer<Uses> {
    const now = this.#kept.season(season);
    if (now === null) {
      return refused("noSuchSeason", { season });
    }
    if (!now.setup[kind].some((row) => row.id === id)) {
      return refused("noSuchRow", { kind, id });
    }
    const isIn = ({ program, week, days }: KeptSchedule): boolean => {
      switch (kind) {
        case "programs":
          return program === id;
        case "weeks":
          return week === id;
        case "groups":
          return days.some(({ groups }) => groups.some((one) => one.id === id));
        case "activities":
          return days.some(({ items }) =>
            items.some((item) => item.kind === "A" && item.id === id)
          );
      }
    };
    return {
      answer: { schedules: this.#kept.schedules(season).filter(isIn).length }
    };
  }

  /**
   * `print` is `printOf` the request as it came; `ask` asks the core. The core is asked last, about
   * the setup as the whole save leaves it (Apex `SetupWrite`, rule 1), and before anything is written:
   * when it can't be, this throws and nothing is.
   */
  save(
    change: SetupChange,
    print: string,
    ask: (request: string) => Answer<unknown>
  ): Answer<SetupSaved> {
    return this.#kept.atOnce(() => {
      const planned = this.#plan(change, print);
      return "write" in planned
        ? this.#keep(planned, planned.clash && ask(planned.clash.request))
        : planned;
    });
  }

  /**
   * The same where the core answers in its own time. Whoever calls it keeps every other save of the
   * camp waiting meanwhile (one-at-a-time.ts).
   */
  async saveInTurn(
    change: SetupChange,
    print: string,
    ask: (request: string) => Promise<Answer<unknown>>
  ): Promise<Answer<SetupSaved>> {
    const planned = this.#plan(change, print);
    return "write" in planned
      ? this.#keep(planned, planned.clash && (await ask(planned.clash.request)))
      : planned;
  }

  #keep(
    { write, clash }: ToKeep,
    reply: Answer<unknown> | null
  ): Answer<SetupSaved> {
    const refusal = clash && reply && clash.refusal(reply);
    if (refusal) {
      return refusal;
    }
    this.#kept.write(write);
    return { answer: write.answer };
  }

  /** What a save comes to, with nothing written: its answer, or what is to be kept. */
  #plan(change: SetupChange, print: string): Answer<SetupSaved> | ToKeep {
    const { season } = change;
    const from = change.seen ?? "";
    const already = this.#kept.savedFrom(season, from);
    if (already?.print === print) {
      return { answer: already.answer };
    }
    const now = this.#kept.season(season);
    if (already !== null || (now?.revision ?? "") !== from) {
      return changedSince("setupChangedSince", { season });
    }
    const campWords = now?.setup.campWords ?? this.#kept.campWords();
    const words = this.#wordsOnce(campWords);
    const planned = planChange(
      {
        now: now?.setup ?? null,
        campWords,
        otherSeasons: this.#kept.otherSeasons(season),
        scheduled: () =>
          this.#kept
            .schedules(season)
            .flatMap(({ week, days }) =>
              days.map(({ date }) => ({ week, date }))
            ),
        words
      },
      change
    );
    if ("failure" in planned) {
      return planned;
    }
    const { next, weeksFollowed: did } = planned.answer;
    const weeksFollowed =
      did === null || next === null
        ? null
        : {
            ...did,
            said: weeksFollowedSays(
              did,
              next.season,
              now?.setup.weeks ?? [],
              words().words
            )
          };
    const all = differences(now?.setup ?? { campWords }, next);
    const written = next === null ? withoutWords(all) : all;
    if (
      now !== null &&
      next !== null &&
      isSame(now.setup.season, next.season) &&
      changesNothing(written)
    ) {
      return { answer: { seen: from, weeksFollowed } };
    }
    const to = crypto.randomUUID();
    const answer = { seen: next === null ? null : to, weeksFollowed };
    return {
      write: { season, next, written, from, to, print, answer },
      clash:
        next === null
          ? null
          : clashQuestion(
              now?.setup ?? null,
              next,
              written,
              () => words().words
            )
    };
  }

  /**
   * Starts a program's week from blank (start.ts). One started already is left as it is, as today
   * (Apex `ManualDrafts.startWith`): so sending it twice, or two people at once, start it once.
   */
  startWeek(asked: WeekToStart): Answer<WeekStarted> {
    return this.#kept.atOnce(() => {
      const { season, program, week } = asked;
      const now = this.#kept.season(season);
      if (now === null) {
        return refused("noSuchSeason", { season });
      }
      if (
        this.#kept
          .schedules(season)
          .some((one) => one.program === program && one.week === week)
      ) {
        return { answer: { started: false } };
      }
      const { setup } = now;
      const weeksOff = (
        kind: "fixedActivity" | "recurringActivity",
        id: string
      ): string[] =>
        setup.weekExceptions
          .filter((mark) => mark[kind] === id)
          .map(({ week: off }) => off);
      const started = startWeek(
        {
          ...setup,
          groupsAway: groupsAway(setup.weekExceptions),
          fixedActivities: setup.fixedActivities.map(
            ({ id, program: its, timeBlock }): SetTimed => ({
              program: its,
              timeBlock,
              weeksOff: weeksOff("fixedActivity", id),
              days: null
            })
          ),
          recurringActivities: setup.recurringActivities.map(
            ({ id, program: its, timeBlock, days }): SetTimed => ({
              program: its,
              timeBlock,
              weeksOff: weeksOff("recurringActivity", id),
              days
            })
          ),
          specialDays: setup.specialDates.filter(
            ({ specialDay }) => specialDay !== null
          )
        },
        program,
        week,
        this.#wordsOnce(setup.campWords)().words
      );
      if ("failure" in started) {
        const { failure } = started;
        // start.ts says why in a whole sentence.
        return failure.kind === "refused"
          ? refused("cantStartWeek", {
              program,
              week,
              words: failure.problem.says
            })
          : started;
      }
      this.#kept.start(asked, started.answer.days);
      return { answer: { started: true } };
    });
  }

  #wordsOnce(campWords: SeasonSetup["campWords"]): () => CampWordsNow {
    let asked: CampWordsNow | undefined;
    return () => (asked ??= this.#wordsOf(campWords));
  }
}
