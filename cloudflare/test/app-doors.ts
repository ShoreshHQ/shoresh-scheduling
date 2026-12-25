/**
 * The app's door, loaded for tests: its names come from the app's own c/schema, given Salesforce's
 * names as app/build.ts gives them.
 */
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { AskCore } from "../../screens/records/in-browser.ts";
import type { CampInTab } from "../app/door/camp.ts";
import type { Camp } from "../app/door/set-times.ts";
import { replyTo } from "./engine.ts";

const SCHEMA = pathToFileURL(
  path.resolve(
    import.meta.dirname,
    "../../force-app/main/default/lwc/schema/schema.js"
  )
).href;

registerHooks({
  resolve(id, context, next) {
    if (id === "c/schema") {
      return { url: SCHEMA, format: "module", shortCircuit: true };
    }
    if (id.startsWith("@salesforce/schema/")) {
      const [objectApiName, fieldApiName] =
        id.split("/").at(-1)?.split(".") ?? [];
      return {
        url: `data:text/javascript,export default ${JSON.stringify({ objectApiName, fieldApiName })}`,
        shortCircuit: true
      };
    }
    return next(id, context);
  },
  load: (url, context, next) =>
    url === SCHEMA
      ? {
          format: "module",
          source: readFileSync(new URL(url), "utf8"),
          shortCircuit: true
        }
      : next(url, context)
});
const { answerWith, apexCall, isAnswered } =
  await import("../app/door/calls.ts");
const door = await import("../app/door/camp.ts");
const { doorOver, FAMILIES } = await import("../app/door/door.ts");
const { hereIn } = await import("../app/door/here.ts");
const { FILES } = await import("../app/door/table.ts");
export { answerWith, doorOver, FAMILIES, FILES, hereIn };

/** A camp in a tab, with the core in Node unless another is given. */
export const campInThisTab = (
  file: string,
  storage: Storage,
  askCore: AskCore = (request) => Promise.resolve(replyTo(request))
): CampInTab => door.campInThisTab(file, storage, askCore);

type Call = (sent?: object) => Promise<unknown>;
/** Asks the door, as a screen asks it. */
export const ask = (name: string, sent?: object): Promise<unknown> =>
  (apexCall(name) as Call)(sent);

/** A camp as the address of its file. */
export const fileOf = (camp: Camp): string =>
  `data:application/json,${encodeURIComponent(JSON.stringify(camp))}`;

/** One tab's keeping; opening again is a reload. */
export function tab(): Storage {
  const kept = new Map<string, string>();
  return {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, text: string) => void kept.set(key, text)
  } as unknown as Storage;
}

/** What the page says of each of these calls that no family answers yet, in the order given. */
export function notYet(...calls: string[]): string[] {
  answerWith(doorOver(campInThisTab("", tab())));
  return calls
    .filter((call) => !isAnswered(call))
    .map((call) => `Not answered here yet: ${call}`);
}
