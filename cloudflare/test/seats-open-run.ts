/**
 * Today's seats screen, whole, on the online page's board, twice: opening its runs as it did
 * (`lwc/electiveSeats/whichRun.js`) and as it does now (`screens/seats/open-run.ts`). Both are taken
 * through the same steps by hand, their reads and saves answered when the test says.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import type { DrawnRun } from "./todays-seats.ts";
import { LWC, ON_THE_PAGE, todaysCode } from "./todays.ts";

const REPO = path.resolve(import.meta.dirname, "../..");
/** The page Jest gives the repo's own component tests. */
const { JSDOM } = createRequire(path.join(REPO, "package.json"))("jsdom") as {
  readonly JSDOM: new () => { readonly window: Window & typeof globalThis };
};
const { window } = new JSDOM();
/** A page to draw on, whose cursor is where a test puts it: the floating refusal asks. */
export const pageOf = (): object => ({
  activeElement: null,
  body: null,
  createElement: (tag: string) => window.document.createElement(tag)
});
export interface HeadingDrawn {
  readonly title: unknown;
  readonly parts:
    | readonly (readonly [
        look: string,
        shown: string | { readonly id: PickerId }
      ])[]
    | null;
}

/** What a page has given the screen, and what a step may call: all by the names today's screen has. */
export type Screen = Record<string, unknown> & {
  setup: object | null;
  opening: object | null;
  terms: object;
  readonly openWeek: (...ids: (string | undefined)[]) => boolean;
  readonly leave: () => void;
  readonly renderedCallback: () => void;
  readonly render: () => unknown;
  readonly whereShown: () => string;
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
export type PickerId = "week" | "set" | "schedule";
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
  /** Another chosen in one of its pickers. */
  readonly picks: (picker: PickerId, value: string) => void;
  readonly picker: (of: PickerId) => HTMLElement | null;
  /** Its pickers' place is another now. */
  readonly another: () => HTMLElement;
}
export interface Opener {
  readonly visit: (words?: readonly object[]) => Visit;
  /** The camp's words as a screen is given them. */
  readonly termsOf: (words: readonly object[]) => object;
  readonly runViewOfSeed: Module["runViewOfSeed"];
}

const HTML = readFileSync(`${LWC}/electiveSeats/electiveSeats.html`, "utf8");
const namesIn = (html: string): string[] =>
  [...html.matchAll(/\{([a-z]\w*)[.}]/gi)].map((found) => found[1] ?? "");
/** The part the page draws itself (app/build.ts, CUT); compared as `heading`. */
const CUT = /<!-- (heading|where):[^>]*-->[^]*?<!-- \/\1 -->/g;
/** Each name the rest of the template takes from the screen itself. */
const TEMPLATE = [...new Set(namesIn(HTML.replace(CUT, "")))];
/** What the part cut takes; a name new to it has to be compared below. */
export const IN_HEADING = [
  ...new Set(namesIn((HTML.match(CUT) ?? []).join()))
].sort();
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

/** The name and pickers as today's html draws them, by the names it gives them. */
function headingOfTodays(read: (name: string) => unknown): object {
  const isHeld = read("busy") === true;
  const picker = (of: string, label: unknown, more: object = {}): object => ({
    id: of,
    label,
    value: read(`${of}Id`),
    options: (read(`${of}Options`) as { label: string; value: string }[]).map(
      ({ label: name, value }) => ({ label: name, value })
    ),
    steady: false,
    disabled: isHeld,
    hoverText: null,
    look: "",
    ...more
  });
  return {
    title: read("screenTitle"),
    parts:
      read("showsPickers") === true
        ? [
            ["bar-week", picker("week", read("weekWord"), { steady: true })],
            [
              "bar-gives",
              read("asksSet") === true
                ? picker("set", read("setWord"))
                : read("setName")
            ],
            ...(read("asksSchedule") === true
              ? [
                  [
                    "bar-week",
                    picker("schedule", "Schedule", {
                      hoverText: read("scheduleName"),
                      look: "schedule-picker"
                    })
                  ]
                ]
              : [])
          ]
        : null
  };
}

type Drawn = HTMLElement & Readonly<Record<string, unknown>>;
/** The places today's html leaves, as it is drawn; new ones each time they come back. */
class Rooms {
  #heading: HTMLElement | null = null;
  #where: HTMLElement | null = null;
  readonly #read: (name: string) => unknown;

  constructor(read: (name: string) => unknown) {
    this.#read = read;
  }
  querySelector(of: string): HTMLElement | null {
    return of === '[data-id="heading"]'
      ? this.#heading
      : of === '[data-id="where"]'
        ? this.#where
        : null;
  }
  picker(of: PickerId): HTMLElement | null {
    return this.#where?.querySelector<HTMLElement>(`[data-id="${of}"]`) ?? null;
  }
  /** Another place for the pickers, as when the bar itself is drawn anew. */
  another(): HTMLElement {
    this.#where = document.createElement("div");
    return this.#where;
  }
  /** Draws it as Lightning does: the rest of the html, then the screen is told. */
  heading(screen: Screen): object | null {
    const isThere = this.#read("clearing") !== true;
    const place = (now: HTMLElement | null, isShown: boolean) =>
      isShown ? (now ?? document.createElement("div")) : null;
    this.#heading = place(this.#heading, isThere);
    this.#where = place(
      this.#where,
      isThere && this.#read("showsPickers") === true
    );
    screen.render();
    screen.whereShown();
    if (this.#heading === null) {
      return null;
    }
    const name = this.#heading.querySelector("h2[data-heading]");
    // Read out, and somewhere for the cursor to land, but never seen or stopped at.
    assert.equal(name?.className, "slds-assistive-text");
    assert.equal(name.getAttribute("tabindex"), "-1");
    // Its parts are the bar's own.
    assert.equal(this.#where?.style.display ?? "contents", "contents");
    return {
      title: name.textContent,
      parts:
        this.#where === null
          ? null
          : [...this.#where.children].flatMap((part, i, all) => {
              if (i === all.length - 1) {
                // So that none of the pickers is drawn as the bar's last part.
                assert.ok(part.hasAttribute("hidden"));
                return [];
              }
              const [line, shown] =
                i === 0 ? [null, part.children[0]] : part.children;
              if (line !== null) {
                assert.equal(line?.className, "scheduler-rail-line");
                assert.equal(line.getAttribute("role"), "presentation");
              }
              const [is, how] = part.className.split(" ");
              assert.equal(is, "bar-part");
              return [[how, this.#drawn(shown as Drawn | undefined)]];
            })
    };
  }
  #drawn(shown: Drawn | undefined): unknown {
    if (shown?.localName !== "c-rail-picker") {
      return shown?.textContent;
    }
    const { label, value, options, steady, disabled, className } = shown;
    return {
      id: shown.dataset["id"],
      label,
      value,
      options,
      steady,
      disabled,
      hoverText: shown["hoverText"] ?? null,
      look: className
    };
  }
}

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
  const drawsItself = "whichRun" in instead;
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
    termsOf: buildTerms,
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
        barFit: { fit: () => undefined, stop: () => undefined },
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
      const rooms = new Rooms(read);
      screen["template"] = rooms;
      return {
        screen,
        requests,
        events,
        picker: (of) => rooms.picker(of),
        another: () => rooms.another(),
        picks(picker, value) {
          const chosen = { detail: { value } };
          if (drawsItself) {
            const at = rooms.picker(picker);
            assert.ok(at, `no ${picker} to choose in`);
            at.dispatchEvent(new window.CustomEvent("change", chosen));
            return;
          }
          const handler = `handle${picker.charAt(0).toUpperCase()}${picker.slice(1)}`;
          void (screen[handler] as (event: object) => Promise<void>)(chosen);
        },
        drawn: () =>
          JSON.parse(
            uncoded(
              JSON.stringify(
                Object.fromEntries([
                  [
                    "heading",
                    drawsItself
                      ? rooms.heading(screen)
                      : read("clearing") === true
                        ? null
                        : headingOfTodays(read)
                  ],
                  ...[...new Set([...TEMPLATE, ...HELD])]
                    .map((name) => [name, read(name)] as const)
                    .filter(([, value]) => typeof value !== "function")
                    .map(([name, value]) => [name, value ?? null])
                ])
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
