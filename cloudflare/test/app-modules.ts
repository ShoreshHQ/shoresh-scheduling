/** The app's door and today's own c/generatedWeek, together, as the page has them: for tests. */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { asFile, type Camp } from "../app/camps.ts";
import { replyTo } from "./engine.ts";

const REPO = path.resolve(import.meta.dirname, "../..");
const LWC = path.join(REPO, "force-app/main/default/lwc");
const APP = path.join(REPO, "cloudflare/app");

/** One word of how a build is going: how far, 0 to 1, and what it is doing then (c/engine NOW). */
export type Step = readonly [part: number, now: unknown];

export interface AppModules {
  /** Everything today's engine says as it builds this, a step at a time. */
  readonly stepsOf: (input: object) => Step[];
  /** Getting started's steps, by key, on a page that answers only these calls. */
  readonly stepsShown: (answered: readonly string[]) => string[];
  /**
   * Generate's whole input for this camp's week, read through the door as the screen reads it, with a
   * special day put on each of its `replacedDates`.
   */
  readonly inputOf: (
    camp: Camp,
    option: number
  ) => Promise<Readonly<Record<string, unknown>>>;
  /** The same for one week of a camp's file, the core asked with `askCore`. */
  readonly inputOver: (
    of: Pick<Camp, "season" | "week" | "replacedDates"> & {
      readonly program: { readonly id: string };
    },
    file: object,
    askCore: (request: string) => Promise<string>,
    option: number
  ) => Promise<Readonly<Record<string, unknown>>>;
  /** A built week rained on, as the screen does it, and its checks. */
  readonly rainOver: (
    camp: Pick<Camp, "season" | "week"> & {
      readonly program: { readonly id: string };
    },
    file: object,
    askCore: (request: string) => Promise<string>,
    built: (input: object) => Promise<{ readonly days: readonly object[] }>,
    rainOn: readonly string[]
  ) => Promise<{
    readonly said: readonly {
      readonly date: string;
      readonly switched: number;
      readonly full: number;
      readonly noPlan: number;
      readonly switches: readonly {
        readonly group: string;
        readonly from: string;
        readonly to: string;
        readonly block: number;
        readonly day: string;
      }[];
    }[];
    readonly days: readonly {
      readonly dateValue: string;
      readonly groups: readonly {
        readonly id: string;
        readonly name: string;
      }[];
      readonly items: readonly {
        readonly kind: string;
        readonly id: string | null;
        readonly name: string;
      }[];
      readonly rows: readonly string[];
    }[];
    readonly checked: Readonly<Record<string, unknown>>;
  }>;
  /** What the Rust core is asked for that input, over the camp inputOf was last given. */
  readonly requestFor: (input: object) => Promise<string>;
  readonly weekIn: (
    reply: string,
    input: object
  ) => {
    readonly cells: { readonly filled: number; readonly total: number };
    readonly days: readonly {
      readonly dateValue: string;
      readonly items: readonly {
        readonly kind: string;
        readonly id: string | null;
        readonly name: string;
      }[];
      readonly rows: readonly string[];
    }[];
    /** Each activity a bunk is short of its times for, a line each; none when none is short. */
    readonly stillNeeded?: readonly string[];
    /** What the week's checks list to look at, a line each; some are left out when they have none. */
    readonly overlapping?: readonly object[];
    readonly leading?: readonly object[];
    readonly walks?: readonly object[];
    readonly spread?: readonly object[];
  } | null;
}

const ENTRY = `
import { guideSteps } from "${APP}/words/guide.ts";
import { answerWith, apexCall } from "${APP}/door/calls.ts";
import { campInThisTab } from "${APP}/door/camp.ts";
import { doorOver } from "${APP}/door/door.ts";
import { hereIn } from "${APP}/door/here.ts";
import { forgetful } from "${APP}/door/shelf.ts";
import { buildsFrom } from "${APP}/core/request.ts";
export { requestFor, weekIn } from "${APP}/core/request.ts";
import { buildInputOf, loadedOf } from "${LWC}/generatedWeek/build.js";
import { counterWeek } from "${LWC}/generatedSchedule/counter.js";
import { rainModel } from "${LWC}/weekEditor/rain.js";
import { toolRuns } from "${LWC}/weekEditor/tools.js";
import { applyRun } from "${LWC}/weekEditor/slotEdits.js";
import { buildTerms } from "c/terms";
import { generateWeekSteps } from "c/engine";
export function stepsOf(input) {
  const watch = {};
  const said = [];
  for (const part of generateWeekSteps(input, watch)) {
    said.push([part, JSON.parse(JSON.stringify(watch.now ?? null))]);
  }
  return said;
}
export function stepsShown(answered) {
  answerWith(Object.fromEntries(answered.map((call) => [call, () => Promise.resolve(null)])));
  return guideSteps(buildTerms([])).map((step) => step.key);
}
/**
 * One week of a camp's file as the Generated Schedule screen holds it once built, then rained on the
 * dates given, one after another as a person does it (the editor's own rainy day: weekEditor/rain.js),
 * and checked as the screen checks it. Says what each rainy day did and what the checks then list.
 */
export async function rainOver(camp, file, askCore, built, rainOn) {
  const held = campInThisTab("data:application/json," + encodeURIComponent(JSON.stringify(file)), forgetful(false), askCore);
  answerWith(doorOver(held));
  buildsFrom(hereIn(held).opened);
  const loaded = loadedOf(await apexCall("GeneratedScheduleController.getInputs")({ programId: camp.program.id, weekId: camp.week.id }));
  const setup = await apexCall("SeasonSetupController.getSeasonSetupInCamp")();
  const terms = buildTerms(await apexCall("SeasonSetupController.getLabels")());
  const input = buildInputOf(loaded, { action: "Generate", option: 1, terms, setup: setup });
  const week = await built(input);
  loaded.input = { ...loaded.input, days: week.days, locks: [] };
  const counted = counterWeek(loaded, { terms, setup });
  const draft = counted.draft;
  let days = counted.week.days;
  const isAway = (_w, d, g, b) => counted.week.isAway(days[d].groups[g].id, days[d].blocks[b].id);
  const said = [];
  for (const date of rainOn) {
    const model = rainModel(draft, days, new Map());
    const result = toolRuns({ kind: "rain", dates: [date], model, locks: new Set() }, days, { isAway });
    const next = days.map((day) => ({ ...day, rows: [...day.rows] }));
    for (const run of result.runs) {
      next[run.day] = applyRun(next[run.day], run.group, run, (slot) => {
        const id = slot.slice(2);
        const one = loaded.input.activities.find((a) => a.Id === id);
        return { kind: "A", id, name: one ? one.Name : id };
      });
    }
    days = next;
    said.push({ date, switched: result.rain.switches.length, full: result.rain.full.length, noPlan: result.rain.noPlan.length, switches: result.rain.switches.map((s) => ({ day: date, group: days[0].groups[s.g].id, block: s.b, from: s.from, to: s.to })) });
  }
  const after = (await import_checks(loaded, { terms, setup }, days));
  return { said, days, checked: after };
}
function import_checks(loaded, how, days) {
  return counterWeek({ ...loaded, input: { ...loaded.input, days, locks: [] } }, how).checked;
}
export async function inputOver(camp, file, askCore, option) {
  const held = campInThisTab("data:application/json," + encodeURIComponent(JSON.stringify(file)), forgetful(false), askCore);
  answerWith(doorOver(held));
  buildsFrom(hereIn(held).opened);
  for (const date of camp.replacedDates) {
    const record = { sobjectType: "SpecialDay__c", Season__c: camp.season.id, Name: "Special " + date };
    const { id } = await apexCall("SetupTablesController.saveRow")({ record });
    const day = new Date(date).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
    await apexCall("SpecialPlacingController.putOnDay")({ request: { specialDayId: id, weekId: camp.week.id, day } });
  }
  const loaded = loadedOf(await apexCall("GeneratedScheduleController.getInputs")({ programId: camp.program.id, weekId: camp.week.id }));
  const setup = await apexCall("SeasonSetupController.getSeasonSetupInCamp")();
  const terms = buildTerms(await apexCall("SeasonSetupController.getLabels")());
  return buildInputOf(loaded, { action: "Generate", option, terms, setup: setup });
}
`;

/** Salesforce's names for the app's objects and fields, and the app's own modules by name. */
export async function appModules(): Promise<AppModules> {
  const { outputFiles } = await build({
    stdin: { contents: ENTRY, resolveDir: APP },
    bundle: true,
    format: "esm",
    platform: "neutral",
    write: false,
    plugins: [
      {
        name: "app",
        setup: (at) => {
          at.onResolve({ filter: /^c\// }, ({ path: asked }) => {
            const module = asked.slice("c/".length);
            return { path: path.join(LWC, module, `${module}.js`) };
          });
          at.onResolve({ filter: /^todays\/guideSteps$/ }, () => ({
            path: path.join(LWC, "guide/guideSteps.js")
          }));
          at.onResolve({ filter: /^@salesforce\// }, (asked) => ({
            path: asked.path,
            namespace: "salesforce"
          }));
          at.onLoad({ filter: /.*/, namespace: "salesforce" }, (asked) => {
            const [, object = "", field = ""] =
              /schema\/([^.]+)\.?(.*)$/.exec(asked.path) ?? [];
            return {
              contents: `export default ${JSON.stringify({ objectApiName: object, fieldApiName: field })}`
            };
          });
        }
      }
    ]
  });
  const folder = mkdtempSync(path.join(tmpdir(), "app-modules-"));
  try {
    const file = path.join(folder, "app.mjs");
    writeFileSync(file, outputFiles[0]?.contents ?? "");
    const loaded = (await import(pathToFileURL(file).href)) as AppModules & {
      readonly inputOver: (
        camp: Camp,
        file: object,
        askCore: (request: string) => Promise<string>,
        option: number
      ) => ReturnType<AppModules["inputOf"]>;
    };
    return {
      ...loaded,
      inputOf: (camp, option) =>
        loaded.inputOver(
          camp,
          asFile(camp),
          (request) => Promise.resolve(replyTo(request)),
          option
        )
    };
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
