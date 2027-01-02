/**
 * How records kept in an earlier form come up to this one, as the page reads them. Nothing is written
 * for it: each is kept the new way when it is next saved, and until then is brought up at every read.
 *
 * When the shape of anything kept changes (a family's row, a season's setup, a week, the camp's words),
 * records kept before can't be read as they are. So: add a step below, raise `KEPT_FORMAT`
 * (screens/records/kept-camp.ts) to match, and keep a sample of the new form in test/kept-samples/.
 * test/safe-updates.test.ts fails until all three are there. A step is never changed once released.
 * No shape looks inside an import's kept files (`importFiles.text`, the screen's readings as JSON): a
 * change to how they are written needs a step too.
 */
import type { KeptKind } from "./shared/kept-kinds.ts";
import { NewerCamp } from "./shared/shelf.ts";

type Fields = Readonly<Record<string, unknown>>;
type Change = (was: Fields) => Fields;

/** What changed from one form to the next. A row keeps its id, and a seat or a choice its run. */
export interface Step {
  readonly rows?: Partial<Readonly<Record<KeptKind, Change>>>;
  readonly season?: Change;
  readonly week?: Change;
  /** The camp's words and recent setup saves. */
  readonly words?: Change;
}

/** The first brings form 1 to form 2, the next 2 to 3, and so on. */
export const STEPS: readonly Step[] = [];

/** A camp as its object gives it: the camp itself and each row say which form they are kept in. */
interface Given<R> {
  /** Null until anything of the camp itself was saved; its `format` is the words'. */
  readonly camp: unknown;
  readonly rows: readonly R[];
}

interface GivenCamp extends Fields {
  /** One says its `format` only when it isn't 1. */
  readonly seasons: readonly Fields[];
  readonly schedules: readonly Fields[];
}

/**
 * All of it in this page's form, which is one past the steps there are. Throws `NewerCamp` for anything
 * kept in a later one: nothing of such a camp is used, so nothing is written over it. What says no form
 * that can be told is left as it is, for the shapes to judge (kept.ts).
 */
export function broughtUp<
  R extends {
    readonly format: unknown;
    readonly kind: string;
    readonly row: unknown;
  }
>(given: Given<R>, steps: readonly Step[]): Given<R> {
  const newest = steps.length + 1;
  const up = (
    was: Fields,
    form: unknown,
    of: (step: Step) => Change | undefined
  ): Fields => {
    const from =
      typeof form === "number" && Number.isInteger(form) && form >= 1
        ? form
        : newest;
    if (from > newest) {
      throw new NewerCamp("kept by a newer version");
    }
    return steps
      .slice(from - 1)
      .reduce((now, step) => of(step)?.(now) ?? now, was);
  };

  const rows = given.rows.map((one) => {
    const row = up(
      one.row as Fields,
      one.format,
      (step) => step.rows?.[one.kind as KeptKind]
    );
    return { ...one, row };
  });

  if (given.camp === null) {
    return { camp: null, rows };
  }
  const { format, seasons, schedules, ...words } = given.camp as GivenCamp & {
    readonly format: unknown;
  };
  const each = (
    all: readonly Fields[],
    of: (step: Step) => Change | undefined
  ): Fields[] => all.map(({ format: own = 1, ...one }) => up(one, own, of));
  return {
    camp: {
      // The shape the app holds a camp in has its own `format`, which is always 1 (kept.ts).
      format: 1,
      ...up(words, format, (step) => step.words),
      seasons: each(seasons, (step) => step.season),
      schedules: each(schedules, (step) => step.week)
    },
    rows
  };
}
