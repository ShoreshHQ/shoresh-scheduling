/**
 * A whole camp kept in the browser: plain, in memory, and written as text to whatever keeps it
 * (`Keeping`; a tab's own storage), so it is still there after a reload, for as long as that
 * keeps it. Nothing here decides anything: `camp-in-browser.ts` answers a screen from it.
 */
import type { Day, Notes } from "./records.ts";
import type { SeasonSetup, SetupSaved } from "./setup.ts";
import type { SetupKept } from "./setup-store.ts";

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

/** One program's week, started and maybe built. */
export interface KeptWeek {
  readonly season: string;
  readonly program: string;
  readonly week: string;
  /** How many times it has been saved since it was started. */
  readonly rev: number;
  readonly option: number | null;
  readonly notes: Notes | null;
  readonly days: readonly Day[];
}

/** The whole camp, as it is kept. */
export interface KeptCamp {
  /** How it is written: a tab that kept it another way starts afresh. */
  readonly format: 1;
  readonly campWords: SeasonSetup["campWords"];
  readonly seasons: readonly KeptSeason[];
  readonly schedules: readonly KeptWeek[];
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
export class InMemory implements SetupKept {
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
    const started = { season, program, week, days };
    this.keepWeek({ ...started, rev: 0, option: null, notes: null });
  };

  /** Keeps a week in place of the one it was. */
  keepWeek(kept: KeptWeek): void {
    const isIt = ({ season, program, week }: KeptWeek): boolean =>
      season === kept.season && program === kept.program && week === kept.week;
    this.#keep({
      ...this.#camp,
      schedules: [...this.#camp.schedules.filter((one) => !isIt(one)), kept]
    });
  }

  #keep(camp: KeptCamp): void {
    this.#camp = camp;
    try {
      this.#keeping.write(JSON.stringify(camp));
    } catch {
      // Kept for this page only: it is gone when the page is.
    }
  }
}
