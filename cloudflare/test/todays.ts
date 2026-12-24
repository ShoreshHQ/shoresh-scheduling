/**
 * Today's screens' own code for a day's grid, the counter's lines and what a build is doing
 * (force-app/main/default/lwc), loaded as it is, so a test can hold the new screen to it. Only the
 * names Salesforce gives its objects and fields are stood in for.
 */
import { writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const LWC = path.resolve(
  import.meta.dirname,
  "../../force-app/main/default/lwc"
);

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
export interface TodaysCell {
  readonly row: number;
  readonly column: number;
  readonly length: number;
  readonly text: string;
  readonly title: string;
  readonly note: string | null;
  readonly className: string;
  readonly activityKey?: string | null;
}
interface Line {
  readonly kind: string;
  readonly text: string;
}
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
  readonly dailyGrid: (
    view: View,
    day: number,
    terms: Terms
  ) => {
    readonly columns: readonly {
      readonly label: string;
      readonly note: string | null;
      readonly name?: string;
      readonly division?: string;
    }[];
    readonly rows: readonly {
      readonly time: string;
      readonly said: string;
      readonly gone: boolean;
    }[];
    readonly cells: readonly TodaysCell[];
  };
  readonly openCells: (
    days: readonly TodaysDay[],
    isAway: (group: string, block: string) => boolean,
    terms: Terms,
    shortest: number | null,
    lockedOpen: (date: string, group: string, block: string) => boolean,
    engineWhy: ReadonlyMap<string, string>
  ) => readonly object[];
  readonly weekMeasure: (from: {
    checked: object;
    draft: { activities: readonly object[] };
    weekDays: readonly TodaysDay[];
  }) => {
    readonly look: readonly Line[];
    readonly open: readonly Line[];
    readonly notes: readonly Line[];
  };
  readonly shortWeekLines: (
    activities: readonly { name: string; min: number; fullMin: number }[],
    terms: Terms
  ) => string[];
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
export { dayLabel, withDivisionsOf, dailyGrid } from "c/scheduleViews";
export { openCells } from "${LWC}/generatedSchedule/week.js";
export { weekMeasure } from "${LWC}/weekEditor/measure.js";
export { shortWeekLines } from "${LWC}/engine/setup.js";
export { counterWords } from "${LWC}/weekChecks/lines.js";
export { namesOf, progressLine } from "${LWC}/generatedSchedule/progressWords.js";
`;

export async function todays(): Promise<Todays> {
  const { outputFiles } = await build({
    stdin: { contents: ENTRY, resolveDir: LWC },
    bundle: true,
    format: "esm",
    platform: "neutral",
    write: false,
    plugins: [
      {
        name: "salesforce",
        setup: (at) => {
          at.onResolve({ filter: /^c\// }, ({ path: name }) => {
            const module = name.slice("c/".length);
            return { path: path.join(LWC, module, `${module}.js`) };
          });
          at.onResolve({ filter: /^@salesforce\// }, (asked) => ({
            path: asked.path,
            namespace: "salesforce"
          }));
          at.onLoad({ filter: /.*/, namespace: "salesforce" }, (asked) => {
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
    return (await import(pathToFileURL(file).href)) as Todays;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
