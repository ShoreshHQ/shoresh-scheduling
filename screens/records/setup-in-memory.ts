/**
 * A camp's setup kept in the browser: plain, in memory, and written as text to whatever keeps it
 * (`Keeping`; a tab's own storage), so it is still there after a reload and gone when the tab
 * closes. It reaches no web address.
 *
 * It keeps started weeks as they were started. A week's own records in the browser join it there:
 * they read the camp from `KeptCamp` and save the week's days back to its `schedules`.
 */
import type { Answer } from "./failure.ts";
import type { Day } from "./records.ts";
import type { CampSetup, SeasonSetup, SetupSaved } from "./setup.ts";
import { setupChange, setupToRead, usesToRead, weekToStart } from "./setup.ts";
import { printOf, SetupStore, type SetupKept } from "./setup-store.ts";
import {
  setupWordsIn,
  setupWordsRequest,
  type CampWordsNow,
  type SetupWordsAnswer
} from "./setup-words.ts";
import { readAs, type Shape } from "./shape.ts";

/**
 * What keeps the camp's text. It may throw, as a browser does when it keeps nothing: the camp then
 * lasts as long as the page. Whoever brings `write` sees it fail, and is who can say so on a screen.
 */
export interface Keeping {
  readonly read: () => string | null;
  readonly write: (text: string) => void;
}

interface KeptSeason {
  /** Its camp words are none here: they are the camp's, beside its seasons. */
  readonly setup: SeasonSetup;
  readonly revision: string;
}

/** The whole camp, as it is kept. */
export interface KeptCamp {
  /** How it is written: a tab that kept it another way starts afresh. */
  readonly format: 1;
  readonly campWords: SeasonSetup["campWords"];
  readonly seasons: readonly KeptSeason[];
  readonly schedules: readonly {
    readonly season: string;
    readonly program: string;
    readonly week: string;
    readonly days: readonly Day[];
  }[];
  readonly saves: readonly {
    readonly season: string;
    readonly from: string;
    readonly print: string;
    readonly answer: SetupSaved;
  }[];
}

const NOTHING: KeptCamp = {
  format: 1,
  campWords: [],
  seasons: [],
  schedules: [],
  saves: []
};

function kept(keeping: Keeping): KeptCamp {
  try {
    const camp = JSON.parse(keeping.read() ?? "null") as KeptCamp | null;
    return camp?.format === NOTHING.format ? camp : NOTHING;
  } catch {
    // It keeps nothing, or nothing of ours.
    return NOTHING;
  }
}

/** A tab's storage is small, and written whole at every save. */
const SAVES_REMEMBERED = 50;

/**
 * The latest saves, and every one that made a season: sent again, that one would make it again.
 * Any other forgotten one is refused as changed since, as its revision is never the season's again.
 */
function remembered(saves: KeptCamp["saves"]): KeptCamp["saves"] {
  return saves.filter(
    ({ from }, i) => from === "" || i >= saves.length - SAVES_REMEMBERED
  );
}

/** The rows as they are, for `SetupStore`. */
class InMemory implements SetupKept {
  readonly #keeping: Keeping;
  #camp: KeptCamp;

  constructor(keeping: Keeping) {
    this.#keeping = keeping;
    this.#camp = kept(keeping);
  }

  /** Nothing else runs meanwhile, and `#keep` puts the whole camp in place at once, or not at all. */
  readonly atOnce = <T>(work: () => T): T => work();

  readonly season = (id: string): ReturnType<SetupKept["season"]> => {
    const { campWords, seasons } = this.#camp;
    const found = seasons.find(({ setup }) => setup.season.id === id);
    return found === undefined
      ? null
      : { setup: { ...found.setup, campWords }, revision: found.revision };
  };

  readonly campWords = (): SeasonSetup["campWords"] => this.#camp.campWords;

  readonly otherSeasons = (id: string): string[] =>
    this.#camp.seasons
      .map(({ setup }) => setup.season)
      .filter((season) => season.id !== id)
      .map(({ name }) => name);

  readonly schedules = (season: string): KeptCamp["schedules"] =>
    this.#camp.schedules.filter((one) => one.season === season);

  readonly savedFrom = (
    season: string,
    from: string
  ): KeptCamp["saves"][number] | null =>
    this.#camp.saves.find(
      (save) => save.season === season && save.from === from
    ) ?? null;

  readonly write: SetupKept["write"] = (save) => {
    const { season, next, written, from, to, print, answer } = save;
    const words = written.campWords;
    const wordsChanged = words.put.length + words.gone.length > 0;
    const others = this.#camp.seasons
      .filter(({ setup }) => setup.season.id !== season)
      .map((one) => (wordsChanged ? { ...one, revision: to } : one));
    const isLeft = (id: string, kept: readonly { id: string }[]): boolean =>
      kept.some((row) => row.id === id);
    const seasons = [...others];
    if (next !== null) {
      seasons.push({ setup: { ...next, campWords: [] }, revision: to });
    }
    this.#keep({
      ...this.#camp,
      campWords: next?.campWords ?? this.#camp.campWords,
      seasons,
      schedules: this.#camp.schedules.filter(
        (one) =>
          one.season !== season ||
          (next !== null &&
            isLeft(one.program, next.programs) &&
            isLeft(one.week, next.weeks))
      ),
      saves: remembered([...this.#camp.saves, { season, from, print, answer }])
    });
  };

  readonly start: SetupKept["start"] = ({ season, program, week }, days) => {
    this.#keep({
      ...this.#camp,
      schedules: [...this.#camp.schedules, { season, program, week, days }]
    });
  };

  #keep(camp: KeptCamp): void {
    this.#camp = camp;
    try {
      this.#keeping.write(JSON.stringify(camp));
    } catch {
      // Kept for this page only: it is gone when the page is.
    }
  }
}

/** `askCore` sends the core one request and gives back its answer; it may be a worker's. */
export function setupInThisBrowser(
  keeping: Keeping,
  askCore: (request: string) => Promise<unknown>
): CampSetup {
  const rows = new InMemory(keeping);

  /** As at the camp's own door: what isn't a request is refused, saying which field is wrong. */
  async function ask<T, R>(
    shape: Shape<T>,
    sent: T,
    work: (store: SetupStore, asked: T) => Answer<R>,
    saysWhy = false
  ): Promise<Answer<R>> {
    const asked = readAs(shape, sent);
    if ("failure" in asked) {
      return asked;
    }
    let words: CampWordsNow | undefined;
    try {
      if (saysWhy) {
        // The core answers in its own time, and what follows must not wait half way.
        const answer = await askCore(setupWordsRequest(rows.campWords()));
        words = setupWordsIn(answer as SetupWordsAnswer);
      }
    } catch {
      return { failure: { kind: "unexplained" } };
    }
    const store = new SetupStore(rows, () => {
      if (words === undefined) {
        throw new Error("a read has no sentence to say");
      }
      return words;
    });
    // A copy: what a screen does to its own must not reach what is kept.
    return structuredClone(work(store, asked.answer));
  }

  return {
    read: (what) => ask(setupToRead, what, (store, asked) => store.read(asked)),
    uses: (of) => ask(usesToRead, of, (store, asked) => store.uses(asked)),
    save: async (change) => {
      const print = await printOf(JSON.stringify(change));
      return ask(
        setupChange,
        change,
        (store, asked) => store.save(asked, print),
        true
      );
    },
    startWeek: (week) =>
      ask(weekToStart, week, (store, asked) => store.startWeek(asked), true)
  };
}
