/**
 * End-of-season Clear (decision 59): the season drawn a column a week, what goes and what stays, and the
 * Clear itself.
 *
 * `clearShown` is what the panel says. What it draws going is just what Clear takes: of one week, only its
 * campers no other week has. `seatClear` opens the panel, reads the season, and sends the Clear of what is
 * drawn, once. Left meanwhile, by Cancel or for another week, the seats screen still says how it ended
 * (ELECT-5.12).
 */
import { isDoneUnshown } from "../records/failure.ts";
import type { OpenRun } from "./open-run.ts";
import type { SaveTold } from "./saves.ts";
import type { Named } from "./start-at.ts";
import type { SeatTerm, SeatWords } from "./words.ts";

/** One week as the camp counts it. */
export interface WeekPicture {
  readonly weekId: string;
  readonly name: string;
  readonly campers: number;
  /** Those no other week has. */
  readonly campersOnlyHere: number;
  readonly choices: number;
  readonly seats: number;
  readonly runs: number;
  readonly finals: number;
  readonly lastFinalized: string | null;
  /** The names of its seats still being worked on, for which Clear is refused. */
  readonly working: readonly string[];
  /** The same of those left on a schedule the week had published before (ELECT-2.12), and what is said of them. */
  readonly workingEarlier: readonly string[];
  readonly workingEarlierWhy: readonly string[];
}
export interface SeasonPicture {
  /** The camp clears only while this is still so. */
  readonly stamp: string;
  readonly campers: number;
  readonly weeks: readonly WeekPicture[];
  readonly sets: readonly string[];
  readonly offerings: readonly string[];
  readonly linked: readonly string[];
}
/** Clear, open. What it is about stays until it closes, whatever setup says meanwhile. */
export interface ClearPanel {
  readonly season: Named;
  /** The week that was on screen, which may be cleared alone. */
  readonly week: Named | null;
  readonly isOneWeek: boolean;
  /** Null until it is read. */
  readonly picture: SeasonPicture | null;
  readonly problem: string | null;
}

/** The whole season, among the scopes to choose from; else the week's id. */
export const SEASON = "season";

export interface CellShown {
  readonly key: string;
  readonly isGoing: boolean;
  /** Null: the week has nothing. */
  readonly says: {
    readonly spoken: string;
    readonly count: string;
    /** How many of them stay, when some go. */
    readonly stay: string | null;
  } | null;
}
export interface ClearShown {
  readonly title: string;
  readonly scopes: readonly {
    readonly key: string;
    readonly name: string;
    /** "7 weeks · 52 campers"; "" when there is nothing to say. */
    readonly what: string;
    readonly label: string;
    readonly isOn: boolean;
  }[];
  readonly problem: string | null;
  /** Why it can't be cleared yet. */
  readonly why: string | null;
  readonly canClear: boolean;
  readonly table: {
    readonly weeks: readonly { readonly key: string; readonly name: string }[];
    readonly goes: readonly {
      readonly key: string;
      readonly label: string;
      readonly cells: readonly CellShown[];
    }[];
    readonly stays: readonly {
      readonly key: string;
      readonly label: string;
      readonly count: string;
      readonly spoken: string;
    }[];
  } | null;
}

const scopeOf = ({ week, isOneWeek }: ClearPanel): Named | null =>
  isOneWeek ? week : null;
const goingIn = (
  { weeks }: SeasonPicture,
  scope: Named | null
): readonly WeekPicture[] =>
  weeks.filter(({ weekId }) => scope === null || weekId === scope.id);
/** Of the season every camper, once, those with no seats in any week too. */
const campersGoing = (picture: SeasonPicture, scope: Named | null): number =>
  scope === null
    ? picture.campers
    : goingIn(picture, scope).reduce((n, week) => n + week.campersOnlyHere, 0);

const grouped = (n: number): string => n.toLocaleString("en-US");
const counted = (n: number, words: SeatWords, term: SeatTerm): string =>
  `${grouped(n)} ${n === 1 ? words.sIn(term) : words.pIn(term)}`;

/** Seats still being worked on where Clear would go, in the words it would be refused with (API-1.181). */
function whyNot(going: readonly WeekPicture[]): string | null {
  const names = going.flatMap(({ working }) => working).sort();
  const said = [
    ...(names.length === 0
      ? []
      : [
          `"${names.join('", "')}" ${names.length === 1 ? "is" : "are"} still being worked on. Finalize first, then clear.`
        ]),
    ...going.flatMap(({ workingEarlierWhy }) => workingEarlierWhy)
  ];
  return said.length === 0 ? null : said.join(" ");
}

/** Draft or Final, and what is seen beside it. */
interface State {
  readonly state: string;
  readonly more: string;
}
/** A row that goes: its number in a week, how many of those stay, and how it is said. */
interface Row {
  readonly key: string;
  readonly label: string;
  /** Inside a sentence. */
  readonly spoken: string;
  readonly of: (week: WeekPicture, isGoing: boolean) => number | State | null;
  readonly stay?: (week: WeekPicture, isGoing: boolean) => number;
}

function tableOf(
  picture: SeasonPicture,
  scope: Named | null,
  words: SeatWords,
  shortDay: (moment: string) => string
): NonNullable<ClearShown["table"]> {
  const going = new Set(goingIn(picture, scope));
  const has = ({ runs, campers }: WeekPicture): boolean =>
    runs > 0 || campers > 0;
  const seats = words.pIn("Seats");
  const isPart = (isGoing: boolean): boolean => isGoing && scope !== null;
  const rows: readonly Row[] = [
    {
      key: "campers",
      label: words.p("Camper"),
      spoken: words.pIn("Camper"),
      of: ({ campers, campersOnlyHere }, isGoing) =>
        isPart(isGoing) ? campersOnlyHere : campers,
      stay: ({ campers, campersOnlyHere }, isGoing) =>
        isPart(isGoing) ? campers - campersOnlyHere : 0
    },
    {
      key: "choices",
      label: "Choices",
      spoken: "choices",
      of: ({ choices }) => choices
    },
    {
      key: "seats",
      label: words.p("Seats"),
      spoken: seats,
      of: (week) => week.seats
    },
    {
      key: "runs",
      label: "Draft / Final",
      spoken: seats,
      of({ working, workingEarlier, finals, lastFinalized }) {
        if (working.length + workingEarlier.length > 0) {
          return { state: "Draft", more: "" };
        }
        // Never assigned or finalized: nothing to say.
        if (finals === 0) return null;
        // Its day never on two lines, in a narrow week.
        const more =
          lastFinalized === null
            ? ""
            : ` · ${shortDay(lastFinalized).replace(" ", "\u00a0")}`;
        return { state: "Final", more };
      }
    }
  ];
  const cellOf = (row: Row, week: WeekPicture): CellShown => {
    const key = `${row.key}|${week.weekId}`;
    if (!has(week)) {
      return { key, isGoing: false, says: null };
    }
    const isGoing = going.has(week);
    const it = row.of(week, isGoing);
    if (it === null) {
      return { key, isGoing: false, says: null };
    }
    const stay = row.stay?.(week, isGoing) ?? 0;
    const [said, count] =
      typeof it === "number"
        ? [String(it), grouped(it)]
        : [it.state, it.state + it.more];
    return {
      key,
      isGoing,
      says: {
        spoken: `${week.name}, ${row.spoken}: ${said}, ${isGoing ? "goes" : "stays"}${stay > 0 ? `; ${String(stay)} stay` : ""}`,
        count,
        stay: stay > 0 ? grouped(stay) : null
      }
    };
  };
  const setsName =
    words.p("ElectiveSet") === words.p("Elective")
      ? `${words.s("Elective")} Sets`
      : words.p("ElectiveSet");
  return {
    weeks: picture.weeks.map(({ weekId, name }) => ({ key: weekId, name })),
    // One that is 0 in every week is left out.
    goes: rows
      .map((row) => ({
        key: row.key,
        label: row.label,
        cells: picture.weeks.map((week) => cellOf(row, week))
      }))
      .filter(({ cells }) =>
        cells.some(
          ({ says }) =>
            says !== null && (says.count !== "0" || says.stay !== null)
        )
      ),
    stays: [
      { key: "sets", label: setsName, names: picture.sets },
      {
        key: "offerings",
        label: words.pFirst("Elective"),
        names: picture.offerings
      },
      {
        key: "linked",
        label: words.p("LinkedChoice"),
        names: picture.linked
      }
    ]
      .filter(({ names }) => names.length > 0)
      .map(({ key, label, names }) => ({
        key,
        label,
        count: String(names.length),
        spoken: `${label}: ${String(names.length)}, stay`
      }))
  };
}

/** `shortDay`: "Jul 2". */
export function clearShown(
  panel: ClearPanel,
  words: SeatWords,
  shortDay: (moment: string) => string
): ClearShown {
  const { season, week, picture } = panel;
  const scope = scopeOf(panel);
  const scopeShown = (of: Named | null) => {
    const campers = picture === null ? 0 : campersGoing(picture, of);
    const what = [
      ...(of === null && picture !== null
        ? [counted(picture.weeks.length, words, "Week")]
        : []),
      ...(campers > 0 ? [counted(campers, words, "Camper")] : [])
    ].join(" · ");
    const name = of?.name ?? "Whole Season";
    return {
      key: of?.id ?? SEASON,
      name,
      what,
      label: what === "" ? name : `${name} · ${what}`,
      isOn: of === scope
    };
  };
  const going = picture === null ? [] : goingIn(picture, scope);
  const why = whyNot(going);
  const isAnything =
    (picture !== null && campersGoing(picture, scope) > 0) ||
    going.some(({ runs, choices }) => runs > 0 || choices > 0);
  return {
    title: `Clear ${season.name}`,
    scopes: [null, ...(week === null ? [] : [week])].map(scopeShown),
    problem: panel.problem,
    why,
    canClear: isAnything && why === null,
    table: picture && tableOf(picture, scope, words, shortDay)
  };
}

/** What a Clear answers. */
interface Went {
  readonly campers: number;
  readonly campersLeft?: number;
}
/** An answer that doesn't say what went is as none: it can't be told what was cleared (CORE-6.25). */
function whatWent(answer: unknown): Went {
  const { campers, campersLeft = 0 } = (answer ?? {}) as Partial<Went>;
  if (typeof campers !== "number" || typeof campersLeft !== "number") {
    throw new TypeError("The Clear's answer couldn't be read.");
  }
  return { campers, campersLeft };
}

/** Where the season is read and cleared. One that fails rejects. */
export interface ClearPlace {
  readonly picture: (seasonId: string) => Promise<SeasonPicture>;
  /** All or none of what the picture with this stamp showed. */
  readonly clear: (request: {
    readonly seasonId: string;
    /** Null: the whole season. */
    readonly weekId: string | null;
    readonly stamp: string;
    /** `campersLeft`: campers too many for one request; a further Clear takes them. */
  }) => Promise<Went>;
}
export interface ClearPage {
  readonly words: () => SeatWords;
  /** The season the page is on now. */
  readonly season: () => Named | null;
  /** Why the season couldn't be drawn. */
  readonly notDrawn: (error: unknown) => string;
  /** Why nothing was cleared, or that it can't be told (CORE-6.25). `whether`: what may have been done. */
  readonly failed: (notDone: string, error: unknown, whether: string) => string;
  /** That it was done, and couldn't be shown. */
  readonly unshown: (error: unknown) => string;
  readonly sends: <Answer>(
    clear: Promise<Answer>,
    told: SaveTold
  ) => Promise<Answer>;
  /** The panel is another now; null: closed. */
  readonly changed: (panel: ClearPanel | null) => void;
  /** Nothing else can be started until it has `ended`. */
  readonly started: () => void;
  readonly says: (status: string) => void;
  /** Seats have gone, as the panel is about to. `isHere`: those on screen. */
  readonly cleared: (isHere: boolean) => void;
  /** It failed after the panel was left. `isElsewhere`: said after what is said there already. */
  readonly problem: (problem: {
    readonly words: string;
    readonly isElsewhere: boolean;
  }) => void;
  /** `isDone`: the seats have gone. `wasOpen`: the panel, until then or still. */
  readonly ended: (how: {
    readonly isDone: boolean;
    readonly wasOpen: boolean;
  }) => void;
}
export interface SeatClear {
  /** On the whole season. Ends once it is read. */
  readonly open: () => Promise<void>;
  /** `SEASON`, or the week. */
  readonly pick: (scope: string) => void;
  /** The season again, when it couldn't be read. */
  readonly readAgain: () => Promise<void>;
  /** Whatever was sent still goes on. */
  readonly leave: () => void;
  /** Ends once all of it is said. */
  readonly clear: () => Promise<void>;
}

export function seatClear(
  open: Pick<OpenRun<unknown, unknown>, "state" | "closed" | "read">,
  place: ClearPlace,
  page: ClearPage
): SeatClear {
  let panel: ClearPanel | null = null;
  let isSending = false;
  /** The latest read: an earlier one's answer is dropped. */
  let reads = 0;

  const now = (is: ClearPanel | null): void => {
    panel = is;
    page.changed(is);
  };
  const change = (to: Partial<ClearPanel>): void => {
    if (panel !== null) {
      now({ ...panel, ...to });
    }
  };
  const close = (): void => {
    reads += 1;
    now(null);
  };
  const weekNow = (): string | null => {
    const { state } = open;
    return state.is === "open" ? state.at.weekId : null;
  };

  async function read(season: Named): Promise<void> {
    reads += 1;
    const mine = reads;
    try {
      const picture = await place.picture(season.id);
      if (mine === reads) {
        change({ picture });
      }
    } catch (error) {
      if (mine === reads) {
        // Why a Clear failed stays: drawing the season again can't take its place.
        change({ problem: panel?.problem ?? page.notDrawn(error) });
      }
    }
  }

  async function clear(): Promise<void> {
    if (panel === null || panel.picture === null || isSending) {
      return;
    }
    const { season, picture } = panel;
    const scope = scopeOf(panel);
    const words = page.words();
    if (!clearShown(panel, words, String).canClear) {
      return;
    }
    const isHere = (): boolean =>
      page.season()?.id === season.id &&
      (scope === null || weekNow() === scope.id);
    const named = (said: string): string =>
      isHere() ? said : `${(scope ?? season).name}: ${said}`;
    const cleared = `Cleared these ${words.pIn("Seats")}`;
    const failed = (error: unknown): string =>
      page.failed(
        "Nothing was cleared.",
        error,
        `these ${words.pIn("Seats")} were cleared`
      );
    const weekId = scope?.id ?? null;

    let isDone = false;
    let wasOpen = true;
    /** The seats have gone: the panel closes, and they are on screen no more. */
    function takeAway(): void {
      isDone = true;
      wasOpen = panel !== null;
      const wasHere = isHere();
      page.cleared(wasHere);
      close();
      if (wasHere) {
        open.closed();
      }
    }
    /** What is left is read. Another week's stay on screen. */
    async function gone(campers: number): Promise<void> {
      const also =
        campers > 0 ? ` and ${counted(campers, words, "Camper")}` : "";
      page.says(named(`${cleared}${also}.`));
      takeAway();
      await open.read(page.unshown);
    }
    /** Cleared, by the camp's word, with no word of how many. */
    async function goneUnshown(error: unknown): Promise<void> {
      const isElsewhere = !isHere();
      const said = named(page.unshown(error));
      takeAway();
      await open.read(page.unshown);
      page.problem({ words: said, isElsewhere });
    }
    async function stays(why: string): Promise<void> {
      wasOpen = panel !== null;
      if (wasOpen) {
        change({ problem: why });
        await read(season);
      } else {
        page.problem({ words: named(why), isElsewhere: !isHere() });
      }
    }

    isSending = true;
    page.started();
    change({ problem: null });
    try {
      const sent = page.sends(
        place
          .clear({ seasonId: season.id, weekId, stamp: picture.stamp })
          .then(whatWent),
        {
          work: `clear seats ${season.id} ${String(weekId)}`,
          done: `${cleared}.`,
          failed
        }
      );
      await sent.then(
        ({ campers, campersLeft = 0 }) =>
          campersLeft > 0
            ? stays(
                `Cleared ${grouped(campers)} of ${grouped(campers + campersLeft)} ${words.pIn("Camper")}. Press Clear again for the rest.`
              )
            : gone(campers),
        (error: unknown) =>
          isDoneUnshown(error) ? goneUnshown(error) : stays(failed(error))
      );
    } finally {
      isSending = false;
      page.ended({ isDone, wasOpen });
    }
  }

  return {
    async open() {
      const season = page.season();
      if (season !== null && !isSending) {
        const { state } = open;
        const weekId = weekNow();
        const weeks = state.is === "open" ? state.weeks : [];
        now({
          season,
          week: weeks.find(({ id }) => id === weekId) ?? null,
          isOneWeek: false,
          picture: null,
          problem: null
        });
        await read(season);
      }
    },
    pick(scope) {
      const wasNotRead = panel?.picture === null && panel.problem !== null;
      change({ isOneWeek: scope !== SEASON, problem: null });
      // A season that couldn't be read is read again: nothing else would end the wait.
      if (wasNotRead && panel !== null) {
        void read(panel.season);
      }
    },
    async readAgain() {
      if (panel?.picture === null) {
        change({ problem: null });
        await read(panel.season);
      }
    },
    leave: close,
    clear
  };
}
