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
import { answerWith, apexCall } from "${APP}/door/shared/calls.ts";
import { campInThisTab } from "${APP}/door/shared/camp.ts";
import { doorOver } from "${APP}/door/door.ts";
import { hereIn } from "${APP}/door/shared/here.ts";
import { forgetful } from "${APP}/door/shared/shelf.ts";
import { buildsFrom } from "${APP}/core/request.ts";
export { requestFor, weekIn } from "${APP}/core/request.ts";
import { buildInputOf, loadedOf } from "${LWC}/generatedWeek/build.js";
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
export async function inputOver(camp, file, askCore, option) {
  const held = campInThisTab({ kind: "preview", file: "data:application/json," + encodeURIComponent(JSON.stringify(file)) }, forgetful(false), askCore);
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

/** What the screens take from lwc itself: their base class and marks. */
const LWC_ITSELF = `
export class LightningElement {}
export const api = () => undefined;
export const track = api;
export const wire = () => api;
`;

/** Salesforce's names for the app's objects and fields, and the app's own modules by name. */
export async function appModules(): Promise<AppModules> {
  const { outputFiles } = await build({
    stdin: { contents: ENTRY, resolveDir: APP },
    bundle: true,
    format: "esm",
    platform: "neutral",
    // So the screens' marks (@api) are made into plain JavaScript.
    target: "es2022",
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
          at.onResolve(
            { filter: /^(@salesforce\/|lwc$|lightning\/)/ },
            (asked) => ({
              path: asked.path,
              namespace: "salesforce"
            })
          );
          at.onLoad({ filter: /.*/, namespace: "salesforce" }, (asked) => {
            // Getting started's steps read button words from the screens that own them, which import these.
            if (asked.path === "lwc") {
              return { contents: LWC_ITSELF };
            }
            if (asked.path.startsWith("lightning/")) {
              return { contents: "module.exports = {}" };
            }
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
