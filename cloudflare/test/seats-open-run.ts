/**
 * Today's seats screen, whole, on the online page's board, twice: opening its runs as it did
 * (`lwc/electiveSeats/whichRun.js`) and as it does now (`screens/seats/open-run.ts`). Both are taken
 * through the same steps by hand, their reads and saves answered when the test says.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import type { DrawnRun } from "./todays-seats.ts";
import { LWC, ON_THE_PAGE, todaysCode } from "./todays.ts";

const REPO = path.resolve(import.meta.dirname, "../..");

/** What a page has given the screen, and what a step may call: all by the names today's screen has. */
export type Screen = Record<string, unknown> & {
  setup: object | null;
  opening: object | null;
  terms: object;
  readonly openWeek: (...ids: (string | undefined)[]) => boolean;
  readonly leave: () => void;
  readonly renderedCallback: () => void;
  readonly handleWeek: (event: object) => Promise<void>;
  readonly handleSet: (event: object) => Promise<void>;
  readonly handleSchedule: (event: object) => Promise<void>;
  readonly handleRunMenu: (event: object) => Promise<void>;
  readonly finalize: () => Promise<void>;
  readonly openTime: (cell: string) => void;
  readonly handleAsk: (event: object) => void;
  readonly openClear: (from: string) => Promise<void>;
  readonly handleClearGo: () => Promise<void>;
  readonly handleClearCancel: () => void;
  readonly change: (
    fields: object,
    said: string,
    label: string
  ) => Promise<void>;
  readonly takeBack: (which: string, from: null) => Promise<void>;
};
interface Module {
  readonly makeScreen: () => Screen;
  readonly answerWith: (
    door: Readonly<Record<string, (sent: object) => Promise<unknown>>>
  ) => void;
  readonly buildTerms: (words: readonly object[]) => object;
  readonly runViewOfSeed: (seed: number) => DrawnRun;
}
export interface Request {
  readonly name: string;
  readonly sent: Readonly<Record<string, unknown>>;
  readonly resolve: (answer: unknown) => void;
  readonly reject: (error: object) => void;
}
export interface Visit {
  readonly screen: Screen;
  /** Every request it made, in order. */
  readonly requests: Request[];
  /** Everything it told the page. */
  readonly events: unknown[];
  /** Everything it draws, and what its buttons act on. */
  readonly drawn: () => Readonly<Record<string, unknown>>;
}
export interface Opener {
  readonly visit: (words?: readonly object[]) => Visit;
  readonly runViewOfSeed: Module["runViewOfSeed"];
}

/** Each name the template takes from the screen itself. */
const TEMPLATE = [
  ...new Set(
    [
      ...readFileSync(
        `${LWC}/electiveSeats/electiveSeats.html`,
        "utf8"
      ).matchAll(/\{([a-z]\w*)[.}]/gi)
    ].map((found) => found[1] ?? "")
  )
];
const HELD = [
  "setId",
  "weekId",
  "scheduleId",
  "runId",
  "view",
  "loadTicket",
  "openCell",
  "openAsked",
  "error",
  "errorAction",
  "focusAfter",
  "clearing"
];
/** A support code is another one each time. */
const uncoded = (text: string): string =>
  text.replace(/For support: \w{3}-\w{3}\./g, "For support.");

const CALLS = [
  "seatsSetup",
  "openRun",
  "assignSeats",
  "changeSeat",
  "finalizeRun",
  "startNewVersion",
  "clearPicture",
  "clearElectives"
];

/** A save told to the page (`lwc/savingNow`). */
interface Saving {
  readonly save: Promise<unknown>;
  readonly isShown: () => boolean;
  readonly work: unknown;
  readonly done: (result: unknown) => string;
  readonly failed: (error: unknown) => string;
  readonly refused: (result: unknown) => string | null;
}
/** What the page can say of it: which work, and once it is answered, every sentence it holds. */
function toldOf({
  save,
  isShown,
  work,
  done,
  failed,
  refused
}: Saving): object {
  const told = { work, shown: isShown(), said: ["not answered"] as unknown[] };
  const say = (sentence: () => unknown): unknown => {
    try {
      return uncoded(String(sentence()));
    } catch (error) {
      return `threw ${String(error)}`;
    }
  };
  save.then(
    (result) => {
      told.said = [say(() => done(result)), say(() => refused(result))];
    },
    (error: unknown) => {
      told.said = [say(() => failed(error))];
    }
  );
  return told;
}

async function opener(
  instead: Readonly<Record<string, string>>
): Promise<Opener> {
  const { makeScreen, answerWith, buildTerms, runViewOfSeed } =
    (await todaysCode(
      `
import Screen from "${LWC}/electiveSeats/electiveSeats.js";
export const makeScreen = () => new Screen();
export { answerWith } from "${REPO}/cloudflare/app/door/calls.ts";
export { buildTerms } from "c/terms";
export { runViewOfSeed } from "${REPO}/rulebook/differential/boardCamps.js";
`,
      instead
    )) as Module;
  return {
    runViewOfSeed,
    visit(words = []) {
      const requests: Request[] = [];
      const events: unknown[] = [];
      answerWith({
        "ErrorCodes.keepFromScreen": () => Promise.resolve(true),
        ...Object.fromEntries(
          CALLS.map((name) => [
            `ElectiveSeatsController.${name}`,
            (sent: object) =>
              new Promise((resolve, reject) => {
                requests.push({ name, sent: { ...sent }, resolve, reject });
              })
          ])
        )
      });
      const screen = Object.assign(makeScreen(), {
        connected: true,
        // On the page, as every screen here: a save is answered only to a screen still there.
        isConnected: true,
        terms: buildTerms(words),
        template: { querySelector: () => null },
        dispatchEvent: ({ type, detail }: CustomEvent) => {
          events.push([
            type,
            type === "saving" ? toldOf(detail as Saving) : detail
          ]);
        }
      });
      const read = (name: string): unknown => {
        try {
          return screen[name];
        } catch (error) {
          return `threw ${String(error)}`;
        }
      };
      return {
        screen,
        requests,
        events,
        drawn: () =>
          JSON.parse(
            uncoded(
              JSON.stringify(
                Object.fromEntries(
                  [...new Set([...TEMPLATE, ...HELD])]
                    .map((name) => [name, read(name)] as const)
                    .filter(([, value]) => typeof value !== "function")
                    .map(([name, value]) => [name, value ?? null])
                )
              )
            )
          ) as Readonly<Record<string, unknown>>
      };
    }
  };
}

const AS_IT_DID = Object.fromEntries(
  Object.entries(ON_THE_PAGE).filter(([file]) => file !== "whichRun")
);
export const opensAsItDid = (): Promise<Opener> => opener(AS_IT_DID);
export const opensNow = (): Promise<Opener> => opener(ON_THE_PAGE);
/** Lets every answer given so far be heard. */
export const heard = (): Promise<void> =>
  new Promise((resolve) => setImmediate(resolve));
