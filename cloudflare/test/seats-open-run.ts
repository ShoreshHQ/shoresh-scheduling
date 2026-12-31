/**
 * The seats screen, whole, twice: as today's own files open its runs and draw it, and as the online page
 * does (`screens/seats/`). Both are taken through the same steps by hand, their reads and saves answered when
 * the test says.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import {
  drawnFrom,
  drawnOn,
  type Drawn as Part,
  type Heard
} from "./todays-html.ts";
import type { DayNaming, DrawnRun } from "./todays-seats.ts";
import { CORES_CHOICES, LWC, ON_THE_PAGE, todaysCode } from "./todays.ts";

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
  createElement: (tag: string) => window.document.createElement(tag),
  createElementNS: (at: string, tag: string) =>
    window.document.createElementNS(at, tag),
  createTextNode: (text: string) => window.document.createTextNode(text)
});
/** Where two answers first part, by the way to it. */
export function firstDifference(
  a: unknown,
  b: unknown,
  at = "shown"
): string | null {
  if (Object.is(a, b)) {
    return null;
  }
  if (
    typeof a !== "object" ||
    typeof b !== "object" ||
    a === null ||
    b === null
  ) {
    return `${at}: ${JSON.stringify(a)} was, ${JSON.stringify(b)} is`;
  }
  const [was, is] = [a, b].map((one) => new Map(Object.entries(one)));
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const found = firstDifference(was?.get(key), is?.get(key), `${at}.${key}`);
    if (found !== null) {
      return found;
    }
  }
  return null;
}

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
  readonly assign: () => Promise<void>;
  readonly handleAssignAgain: () => Promise<void>;
  readonly handleErrorAction: () => Promise<void>;
  readonly finalize: () => Promise<void>;
  readonly openTime: (cell: string) => void;
  readonly showView: (view: string) => void;
  readonly handleAsk: (event: object) => void;
  readonly openClear: (from: string) => Promise<void>;
  readonly handleClearKey: (event: object) => void;
  readonly handleLock: (event: object) => Promise<void>;
  readonly handleMove: (event: object) => Promise<void>;
  readonly handleUndo: () => void;
  readonly handleRedo: () => void;
  readonly handleUndoKey: (event: object) => void;
};
interface Module {
  readonly makeScreen: () => Screen;
  readonly answerWith: (
    door: Readonly<Record<string, (sent: object) => Promise<unknown>>>
  ) => void;
  readonly buildTerms: (words: readonly object[]) => object;
  readonly runViewOfSeed: (seed: number) => DrawnRun;
  readonly setDayNaming: (naming: DayNaming | null) => void;
  readonly placed: (input: object) => object;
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
  /** Each value that couldn't be read, and over what: `MAY_FAIL`'s only. */
  readonly failed: ReadonlySet<string>;
  /** Everything it draws, and what its buttons act on. */
  readonly drawn: () => Readonly<Record<string, unknown>>;
  /** Another chosen in one of its pickers. */
  readonly picks: (picker: PickerId, value: string) => void;
  readonly picker: (of: PickerId) => HTMLElement | null;
  /** Its pickers' place is another now, and its board's. */
  readonly another: () => HTMLElement;
  /** One of its board's buttons pressed, or a camper's panel closed. False: it has none such. */
  readonly presses: (press: Press) => boolean;
  /** An element on its board. */
  readonly onBoard: (selector: string) => HTMLElement | null;
}
/** By what a button is of: its `data-` name and value. */
export type Press =
  | readonly ["cell" | "camper" | "seat", id: string]
  /** On Clear: how much of the season, and its two buttons. */
  | readonly ["scope" | "id", id: string]
  | readonly ["close", id: string, isBack: boolean]
  /**
   * On the bar: what has `data-<name>="<id>"`, pressed; or, with a value, that row chosen in the menu it is
   * (`name` and `id` are the menu's).
   */
  | readonly ["bar", name: string, id: string, value?: string];
export interface Opener {
  readonly visit: (words?: readonly object[]) => Visit;
  /** The camp's words as a screen is given them. */
  readonly termsOf: (words: readonly object[]) => object;
  readonly runViewOfSeed: Module["runViewOfSeed"];
  /** How its season names its days, from now on. */
  readonly names: Module["setDayNaming"];
  /** Who sits where, for what the engine is asked. */
  readonly placed: Module["placed"];
}

const HTML = readFileSync(`${LWC}/electiveSeats/electiveSeats.html`, "utf8");
const namesIn = (html: string): string[] =>
  [...html.matchAll(/\{([a-z]\w*)[.}]/gi)].map((found) => found[1] ?? "");
/** The parts the page draws itself (app/build.ts, CUT); compared as `heading`, `board`, the bar and Clear's own. */
const CUT =
  /<!-- (heading|where|board|bar|main|clear-rail|clear):[^>]*-->[^]*?<!-- \/\1 -->/g;
/** Each name the rest of the template takes from the screen itself. */
const TEMPLATE = [
  ...new Set(
    namesIn(
      // The bar's names are still read, from the screen's own members, which the page keeps for Salesforce's.
      HTML.replace(CUT, (whole, mark: string) =>
        mark === "bar" || mark === "main" ? whole : ""
      )
    )
  )
];
const PARTS = [...HTML.matchAll(CUT)];
/** What the heading takes; a name new to it has to be compared below. */
export const IN_HEADING = [
  ...new Set(
    PARTS.filter(([, mark]) => mark === "heading" || mark === "where").flatMap(
      ([html]) => namesIn(html)
    )
  )
].sort();
/** The html of the board and of Clear, as today's screen has it. */
type Panel = "board" | "bar" | "main" | "clear-rail" | "clear";
const htmlOf = (of: Panel): Element => {
  const template = window.document.createElement("template");
  template.innerHTML = PARTS.find(([, mark]) => mark === of)?.[0] ?? "";
  return template.content as unknown as Element;
};
const TODAYS_HTML: Readonly<Record<Panel, Element>> = {
  board: htmlOf("board"),
  bar: htmlOf("bar"),
  main: htmlOf("main"),
  "clear-rail": htmlOf("clear-rail"),
  clear: htmlOf("clear")
};
const PANELS = Object.keys(TODAYS_HTML) as readonly Panel[];
const BAR: readonly Panel[] = ["bar", "main"];
const isOnClear = (panel: Panel): boolean => panel.startsWith("clear");
/** Where its place is that element itself, and not only a place for what it holds. */
const isItself = (panel: Panel): boolean =>
  panel !== "board" && panel !== "bar";
/** What the bar takes from the screen, which the page draws itself. */
export const IN_BAR = [
  ...new Set(
    PARTS.filter(([, mark]) => mark === "bar" || mark === "main").flatMap(
      ([html]) => namesIn(html)
    )
  )
].sort();
/** What each component on the board is given. */
const GIVEN = {
  "c-asked-for": ["name", "asked"],
  "c-empty-state": ["title"],
  "c-lock": ["label"],
  "c-rail-picker": ["label", "value", "options", "disabled", "steady"],
  "c-rail-pop": [
    ...["label", "mark", "alternativeText", "menu", "align", "disabled"],
    "primary"
  ],
  "c-rail-sub": ["label", "mark"]
};
/** The run as today's own board reads it: what was dropped is text there, as Salesforce keeps it. */
export const asToday = <View extends object>(view: View): View => {
  const { dropped } = view as { readonly dropped?: unknown };
  return Array.isArray(dropped)
    ? {
        ...view,
        dropped: dropped.length === 0 ? null : JSON.stringify(dropped)
      }
    : view;
};
const HELD = [
  "readOnly",
  "setId",
  "weekId",
  "scheduleId",
  "runId",
  "viewMode",
  "openCell",
  "openAsked",
  "error",
  "errorAction",
  "focusAfter",
  "clearing",
  "clearWords"
];
/**
 * The values that fail when they are read here, before and now: the test reads every one each time, the
 * html only some. `over`: the property it couldn't read. Any other failure fails the test, and so does
 * one here that no longer happens (seats-open-as-today.test.ts), so this can only get shorter.
 */
export const MAY_FAIL: Readonly<
  Record<string, { readonly over: readonly string[]; readonly why: string }>
> = {};
/** The property a failure names, however the line that failed was written. */
const failedOver = (error: unknown): string | null =>
  /(?:\(reading |destructure property )'(\w+)'/.exec(String(error))?.[1] ??
  null;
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
  /** Where the cursor is; a test puts it there. */
  activeElement: object | null = null;
  #heading: HTMLElement | null = null;
  #where: HTMLElement | null = null;
  readonly #panels = new Map<Panel, HTMLElement>();
  readonly #read: (name: string) => unknown;

  constructor(read: (name: string) => unknown) {
    this.#read = read;
  }
  querySelector(of: string): HTMLElement | null {
    const panel = PANELS.find((one) => of === `[data-id="${one}"]`);
    return panel !== undefined
      ? (this.#panels.get(panel) ?? null)
      : of === '[data-id="heading"]'
        ? this.#heading
        : of === '[data-id="where"]'
          ? this.#where
          : null;
  }
  onBoard(selector: string): HTMLElement | null {
    return (
      [...this.#panels.values()]
        .map((panel) => panel.querySelector<HTMLElement>(selector))
        .find((found) => found !== null) ?? null
    );
  }
  inBar(selector: string): HTMLElement | null {
    return (
      BAR.map((panel) =>
        this.#panels.get(panel)?.querySelector<HTMLElement>(selector)
      ).find((found) => found !== undefined && found !== null) ?? null
    );
  }
  picker(of: PickerId): HTMLElement | null {
    return this.#where?.querySelector<HTMLElement>(`[data-id="${of}"]`) ?? null;
  }
  /** Another place for each, as when all of it is drawn anew. */
  another(): HTMLElement {
    for (const panel of ["board", ...BAR] as const) {
      this.#panels.set(panel, document.createElement("div"));
    }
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
    for (const panel of PANELS) {
      const now = place(
        this.#panels.get(panel) ?? null,
        isOnClear(panel) !== isThere
      );
      if (now === null) {
        this.#panels.delete(panel);
      } else {
        this.#panels.set(panel, now);
      }
    }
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
  /** What is drawn there; `heading` draws it. */
  panel(of: Panel): readonly Part[] | null {
    const at = this.#panels.get(of);
    if (at === undefined) {
      return null;
    }
    // Clear's are its bar and its body themselves, and the main button's its part; the board's and the bar's
    // are only a place.
    assert.equal(at.style.display, isItself(of) ? "" : "contents");
    // The bar's first and last parts are never a part of the bar (a part's looks come of its place).
    const unseen = (held: Part): boolean =>
      typeof held === "object" &&
      held.tag === "span" &&
      held.attributes["hidden"] === "" &&
      held.holds.length === 0;
    const drawn = drawnOn(at, GIVEN);
    if (of !== "bar") {
      return drawn;
    }
    // The bar's first and last parts are the hidden spans, and no others are.
    const [first, ...rest] = drawn;
    const last = rest.pop();
    assert.ok(first !== undefined && unseen(first), "the bar's first part");
    assert.ok(last !== undefined && unseen(last), "the bar's last part");
    assert.ok(!rest.some(unseen), "no hidden span between them");
    return rest;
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
  "placeSeats",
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
  refused,
  ...others
}: Saving): object {
  const told = {
    ...others,
    work,
    shown: isShown(),
    said: ["not answered"] as unknown[]
  };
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
  const {
    makeScreen,
    answerWith,
    buildTerms,
    runViewOfSeed,
    setDayNaming,
    placed
  } = (await todaysCode(
    `
import Screen from "${LWC}/electiveSeats/electiveSeats.js";
export const makeScreen = () => new Screen();
export { answerWith } from "${REPO}/cloudflare/app/door/shared/calls.ts";
export { buildTerms } from "c/terms";
export { setDayNaming } from "c/dayNames";
export { assignSeats as placed } from "c/electiveEngine";
export { runViewOfSeed } from "${REPO}/rulebook/differential/boardCamps.js";
`,
    instead
  )) as Module;
  return {
    runViewOfSeed,
    termsOf: buildTerms,
    names: setDayNaming,
    placed,
    visit(words = []) {
      const requests: Request[] = [];
      const events: unknown[] = [];
      answerWith({
        "ErrorCodes.keepFromScreen": () => Promise.resolve(true),
        ...Object.fromEntries(
          CALLS.map((name) => [
            name === "placeSeats"
              ? `Engine.${name}`
              : `ElectiveSeatsController.${name}`,
            (sent: object) =>
              new Promise((resolve, reject) => {
                requests.push({
                  name,
                  sent: { ...sent },
                  resolve: (answer) => {
                    resolve(
                      drawsItself ||
                        answer === undefined ||
                        name === "placeSeats"
                        ? answer
                        : asToday(answer as object)
                    );
                  },
                  reject
                });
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
      const failed = new Set<string>();
      const read = (name: string): unknown => {
        try {
          return screen[name];
        } catch (error) {
          const over = failedOver(error);
          if (over === null || !MAY_FAIL[name]?.over.includes(over)) {
            throw new Error(`${name} failed`, { cause: error });
          }
          failed.add(`${name} over ${over}`);
          return `failed over ${over}`;
        }
      };
      const rooms = new Rooms(read);
      screen["template"] = rooms;
      const heardOn = new Map<Panel, readonly Heard[]>();
      const panelOfTodays = (of: Panel): unknown => {
        // Not drawn, nothing on it can be pressed.
        heardOn.delete(of);
        if (isOnClear(of) !== (read("clearing") === true)) {
          return null;
        }
        const from = drawnFrom(TODAYS_HTML[of], read);
        heardOn.set(of, from.heard);
        if (!isItself(of)) {
          return from.drawn;
        }
        // The place left for it is that element itself.
        const [whole] = from.drawn.filter((one) => typeof one !== "string");
        return whole?.holds;
      };
      /** Today's: the function its html names, given what a browser gives it. */
      const tells = (
        type: string,
        [name, id]: readonly [string, string],
        detail?: object,
        among: readonly Panel[] = PANELS
      ): boolean => {
        const its = among
          .flatMap((panel) => heardOn.get(panel) ?? [])
          .find(
            ({ element, handlers }) =>
              type in handlers && element.attributes[`data-${name}`] === id
          );
        if (!its || "disabled" in its.element.attributes) {
          return false;
        }
        const handler = its.handlers[type] ?? "";
        const dataset = Object.fromEntries(
          Object.entries(its.element.attributes)
            .filter(([attribute]) => attribute.startsWith("data-"))
            .map(([attribute, value]) => [
              attribute
                .slice("data-".length)
                .replace(/-(\w)/g, (_, c: string) => c.toUpperCase()),
              value
            ])
        );
        void (screen[handler] as (event: object) => unknown)({
          currentTarget: { dataset },
          detail
        });
        return true;
      };
      return {
        screen,
        requests,
        events,
        failed,
        picker: (of) => rooms.picker(of),
        another: () => rooms.another(),
        onBoard: (selector) => rooms.onBoard(selector),
        presses(press) {
          const [what, id, isBack] = press;
          if (what === "bar") {
            const [, , menu, value] = press;
            const chosen = value === undefined ? undefined : { value };
            if (!drawsItself) {
              return chosen === undefined
                ? tells("click", [id, menu], undefined, BAR)
                : tells("select", [id, menu], chosen, BAR);
            }
            const at = rooms.inBar(`[data-${id}="${menu}"]`);
            if (at === null || at.hasAttribute("disabled")) {
              return false;
            }
            if (chosen === undefined) {
              at.click();
            } else {
              at.dispatchEvent(
                new window.CustomEvent("select", { detail: chosen })
              );
            }
            return true;
          }
          const isClose = what === "close";
          const name = isClose ? "camper" : what;
          const detail = { back: isBack === true };
          if (!drawsItself) {
            return isClose
              ? tells("close", [name, id], detail)
              : tells("click", [name, id]);
          }
          const kind = isClose ? "c-asked-for" : "button";
          const at = rooms.onBoard(`${kind}[data-${name}="${id}"]`);
          if (at === null || at.hasAttribute("disabled")) {
            return false;
          }
          if (isClose) {
            at.dispatchEvent(new window.CustomEvent("close", { detail }));
          } else {
            at.click();
          }
          return true;
        },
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
                  ...PANELS.map((of) => [
                    of,
                    drawsItself ? rooms.panel(of) : panelOfTodays(of)
                  ]),
                  // Whether there is one, and which: what it says, the board shows.
                  [
                    "view",
                    (read("view") as { run: object } | null)?.run ?? null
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

const PLACED = "cloudflare/test/placed-when-told.ts";
export const opensAsItDid = (): Promise<Opener> =>
  opener({ ...CORES_CHOICES, place: PLACED });
export const opensNow = (): Promise<Opener> =>
  opener({ ...ON_THE_PAGE, "../core/place.ts": PLACED });
/** Lets every answer given so far be heard. */
export const heard = (): Promise<void> =>
  new Promise((resolve) => setImmediate(resolve));
