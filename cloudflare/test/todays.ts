/**
 * Today's screens' own code for a week's check, its grid as drawn, the counter's lines and what a
 * build is doing (force-app/main/default/lwc), loaded as it is, so a test can hold the new screen to
 * it. Only what Salesforce itself gives a screen is stood in for: the names of its objects and
 * fields, its component class, and its server, which nothing here asks.
 */
import { writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const REPO = path.resolve(import.meta.dirname, "../..");
export const LWC = path.join(REPO, "force-app/main/default/lwc");

interface Terms {
  readonly s: (term: string) => string;
}
interface Item {
  readonly kind: string;
  readonly id: string | null;
  readonly name: string;
  readonly gone: boolean;
}
export interface TodaysDay {
  readonly dateValue: string;
  readonly blocks: readonly {
    readonly id: string;
    readonly name: string;
    readonly startTime: string;
    readonly endTime: string;
    readonly gone: boolean;
  }[];
  readonly groups: readonly {
    readonly id: string;
    readonly name: string;
    readonly gone: boolean;
  }[];
  readonly items: readonly Item[];
  readonly rows: readonly string[];
}
export interface View {
  readonly days: readonly TodaysDay[];
}
/** A cell as today's grid draws it, joined with those beside it. */
export interface TodaysCell {
  readonly row: number;
  readonly column: number;
  readonly length: number;
  readonly colSpan?: number | null;
  readonly text: string;
  readonly title: string;
  readonly note: string | null;
  readonly className: string;
  readonly activityKey?: string | null;
  readonly locked?: boolean;
  readonly gone?: boolean;
  readonly away?: boolean;
  readonly event?: boolean;
  readonly elective?: boolean;
}
export interface TodaysGrid {
  readonly columns: readonly {
    readonly label: string;
    readonly note: string | null;
    readonly name?: string;
    readonly division?: string;
  }[];
  readonly bodyRows: readonly {
    readonly time: string;
    readonly said: string;
    readonly gone: boolean;
    readonly slim: boolean;
    readonly cells: readonly TodaysCell[];
  }[];
}
/** What the server and the season's setup give today's Generated Schedule. */
export interface Loaded {
  readonly scheduleId: string;
  readonly engineNotes: object | null;
  readonly input: {
    readonly days: readonly TodaysDay[];
    readonly locks: readonly object[];
  };
}
export interface CounterWeek {
  readonly week: { readonly days: readonly TodaysDay[] };
  readonly draft: {
    readonly activities: readonly { readonly notFor: readonly string[] }[];
  };
  readonly checked: object;
}
/** The counter's list of lines. */
type Lines = readonly { readonly line: string }[];

export interface Todays {
  /** Every code the core says while it builds. */
  readonly NOW: Readonly<Record<string, string>>;
  readonly buildTerms: (words: readonly object[]) => Terms;
  readonly setDayNaming: (naming: {
    numbered: boolean;
    firstDay: number;
  }) => void;
  readonly dayLabel: (date: string) => {
    readonly label: string;
    readonly short: string;
    readonly sub: string;
  };
  readonly withDivisionsOf: (
    view: View,
    divisionOf: ReadonlyMap<string, string>
  ) => View;
  /** A neutral camp as today's engine takes it (rulebook/js/adapter.js). */
  readonly engineInput: (camp: object) => object;
  /** Today's engine builds a week, as the screens set the season's day names first. */
  readonly generateWeek: (input: object) => object;
  readonly inSeason: <T>(camp: object, run: () => T) => T;
  /** A week written as the rulebook compares it: keys in order, no spaces. */
  readonly canonical: (week: object) => string;
  /** The week checked and measured as Generated Schedule does when it is opened. */
  readonly counterWeek: (
    loaded: Loaded,
    how: { terms: Terms; setup: object }
  ) => CounterWeek;
  readonly weekMeasure: (from: {
    checked: object;
    draft: object;
    weekDays: readonly TodaysDay[];
    setupDots: ReadonlyMap<string, string>;
  }) => object;
  /** One day as the week editor and its grid draw it where nothing can be edited. */
  readonly drawnDay: (
    from: CounterWeek & {
      readonly terms: Terms;
      readonly setup: object;
      readonly locks: ReadonlySet<string>;
      readonly days: readonly TodaysDay[];
    },
    day: number
  ) => TodaysGrid;
  readonly counterWords: (
    measure: object,
    accepted: readonly never[],
    group: { one: string; many: string },
    activity: string
  ) => {
    readonly placed: string;
    readonly needs_a_look: boolean;
    readonly still_needed: number;
    readonly priorities: readonly string[];
    readonly spread?: string;
    readonly open?: Lines;
    readonly under?: { readonly count: number; readonly lines: Lines };
    readonly over?: { readonly count: number; readonly lines: Lines };
    readonly to_look_at?: Lines;
    readonly notes?: Lines;
  };
  readonly namesOf: (input: {
    groups: readonly object[];
    activities: readonly object[];
    days: readonly object[];
  }) => object;
  readonly progressLine: (
    now: object,
    names: object,
    terms: Terms
  ) => string | null;
}

const ENTRY = `
export { NOW } from "c/engine";
export { buildTerms } from "c/terms";
export { setDayNaming } from "c/dayNames";
export { dayLabel, withDivisionsOf } from "c/scheduleViews";
export { counterWeek } from "${LWC}/generatedSchedule/counter.js";
export { weekMeasure } from "${LWC}/weekEditor/measure.js";
export { counterWords } from "${LWC}/weekChecks/lines.js";
export { namesOf, progressLine } from "${LWC}/generatedSchedule/progressWords.js";
export { engineInput, inSeason } from "${REPO}/rulebook/js/adapter.js";
export { canonical } from "${REPO}/rulebook/js/canonical.js";
export { generateWeek } from "c/engine";
import { dailyGrid } from "c/scheduleViews";
import WeekEditor from "${LWC}/weekEditor/weekEditor.js";
import ScheduleGrid from "${LWC}/scheduleGrid/scheduleGrid.js";
export function drawnDay({ week, draft, terms, setup, locks, days }, day) {
  // The editor's own drawing of a cell, on this week; nothing of its screen is there.
  const editor = Object.create(WeekEditor.prototype, Object.fromEntries(
    Object.entries({
      schedule: { days: week.days }, draft, t: terms, setup, liveLocks: locks,
      ownPlan: false, pulseKeys: [], eventsMemo: {}, electivesMemo: {}
    }).map(([name, value]) => [name, { value, writable: true }])
  ));
  const grid = dailyGrid({ days }, day, terms);
  const drawn = new ScheduleGrid();
  drawn.grid = {
    ...grid,
    cells: grid.cells.map((cell) => editor.decorate(cell, new Set(), locks))
  };
  return drawn;
}
`;

/** What Salesforce gives a component: its class, and marks that do nothing on their own. */
const LWC_ITSELF = `
export class LightningElement { render() {} }
export const createElement = (tag) => document.createElement(tag);
export const api = () => undefined;
export const track = api;
export const wire = () => api;
`;

export async function todays(): Promise<Todays> {
  return (await todaysCode(ENTRY)) as Todays;
}

const SEATS = path.join(LWC, "electiveSeats");
/** What the seats screen says of choices is the core's, but its board is today's. */
export const CORES_CHOICES: Readonly<Record<string, string>> = {
  chosen: "cloudflare/app/core/chosen.ts",
  given: "cloudflare/app/core/given.ts"
};
/** The seats screen's files that give way on the page, as app/build.ts has it. */
export const ON_THE_PAGE: Readonly<Record<string, string>> = {
  ...CORES_CHOICES,
  reading: "screens/seats/reading.ts",
  board: "cloudflare/app/seats/board.ts",
  boardView: "cloudflare/app/seats/board-view.ts",
  clearing: "cloudflare/app/seats/clear.ts",
  filing: "cloudflare/app/seats/filing.ts",
  saves: "cloudflare/app/seats/saves.ts",
  whichRun: "cloudflare/app/seats/which-run.ts"
};

/**
 * Whatever `contents` takes from today's screens, which it imports as they do ("c/terms"). `instead`: which
 * of the seats screen's own files give way, and to what.
 */
export async function todaysCode(
  contents: string,
  instead: Readonly<Record<string, string>> = {}
): Promise<unknown> {
  const { outputFiles } = await build({
    stdin: { contents, resolveDir: LWC },
    bundle: true,
    format: "esm",
    platform: "neutral",
    // So its marks (@api) are made into plain JavaScript.
    target: "es2022",
    write: false,
    plugins: [
      {
        name: "salesforce",
        setup: (at) => {
          at.onResolve({ filter: /^c\// }, ({ path: name }) => {
            const module = name.slice("c/".length);
            return { path: path.join(LWC, module, `${module}.js`) };
          });
          at.onResolve(
            { filter: /^todays\/electiveSeats\// },
            ({ path: name }) => ({
              path: path.join(SEATS, `${path.basename(name)}.js`)
            })
          );
          at.onResolve({ filter: /^\.\/\w+$/ }, ({ importer, path: name }) => {
            const ours = instead[path.basename(name)];
            return ours !== undefined && path.dirname(importer) === SEATS
              ? { path: path.join(REPO, ours) }
              : undefined;
          });
          // What a page's own file asks the core through, where a test answers for it.
          at.onResolve(
            { filter: /^\.\.\/core\/\w+\.ts$/ },
            ({ path: name }) => {
              const ours = instead[name];
              return ours === undefined
                ? undefined
                : { path: path.join(REPO, ours) };
            }
          );
          at.onResolve({ filter: /^test-support\// }, ({ path: name }) => ({
            path: path.join(REPO, "jest", `${path.basename(name)}.js`)
          }));
          at.onResolve(
            { filter: /^(lwc$|lightning\/|@salesforce\/)/ },
            (asked) => ({
              path: asked.path,
              namespace: "salesforce"
            })
          );
          at.onLoad({ filter: /.*/, namespace: "salesforce" }, (asked) => {
            if (asked.path === "lwc") {
              return { contents: LWC_ITSELF };
            }
            const apex = /^@salesforce\/apex\/(.+)$/.exec(asked.path)?.[1];
            if (apex !== undefined) {
              // As on the page (app/build.ts): refused, unless the test answers it (answerWith).
              return {
                contents: `import { apexCall } from "${REPO}/cloudflare/app/door/shared/calls.ts"; export default apexCall(${JSON.stringify(apex)});`,
                resolveDir: REPO
              };
            }
            if (asked.path.startsWith("lightning/")) {
              // Whatever is taken from it isn't there, and would fail if it were used.
              return { contents: "module.exports = {}" };
            }
            if (asked.path === "@salesforce/i18n/timeZone") {
              return { contents: 'export default "America/New_York"' };
            }
            const [, object = "", field = ""] =
              /schema\/([^.]+)\.?(.*)$/.exec(asked.path) ?? [];
            const names = { objectApiName: object, fieldApiName: field };
            return { contents: `export default ${JSON.stringify(names)}` };
          });
        }
      }
    ]
  });
  const folder = mkdtempSync(path.join(tmpdir(), "todays-"));
  try {
    const file = path.join(folder, "todays.mjs");
    writeFileSync(file, outputFiles[0]?.contents ?? "");
    return await import(pathToFileURL(file).href);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
