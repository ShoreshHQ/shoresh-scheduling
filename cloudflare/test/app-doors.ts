/**
 * The app's door, loaded for tests: its names come from the app's own c/schema, given Salesforce's
 * names as app/build.ts gives them.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { asFile, type Camp } from "../app/camps.ts";
import { replyTo } from "./engine.ts";

/** The app's own modules the door reads, by the name a screen gives them. */
const MODULES = new Map(
  ["schema", "setupKinds", "newRows"].map((name) => [
    `c/${name}`,
    pathToFileURL(
      path.resolve(
        import.meta.dirname,
        `../../force-app/main/default/lwc/${name}/${name}.js`
      )
    ).href
  ])
);
const URLS = new Set(MODULES.values());

registerHooks({
  resolve(id, context, next) {
    const url = MODULES.get(id);
    if (url !== undefined) {
      return { url, format: "module", shortCircuit: true };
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
    URLS.has(url)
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
/** Said where a test means the season the screens open on. */
export const OPEN_SEASON = door.OPEN_SEASON;

/**
 * The camp with its electives' places left open. The made-up camps close Nature Walk's place in a
 * week (we3), and a closed elective is offered at no time (ELECT-4.13): tests of what is not about
 * closing take it open. "a closed elective" in electives-finish.test.ts closes things itself.
 */
export const withElectivesOpen = (camp: Camp): Camp => ({
  ...camp,
  weekExceptions: camp.weekExceptions.filter(
    ({ location }) => location !== "loc2"
  )
});
const { doorOver, FAMILIES } = await import("../app/door/door.ts");
const { hereIn } = await import("../app/door/here.ts");
const { rootsSeats } = await import("../app/door/seat-counts.ts");
const { learned } = await import("../app/door/learned.ts");
const { FILES } = await import("../app/door/table.ts");
/** The camp in a tab, over the core itself unless the test gives another. */
export const campInThisTab = (
  file: string,
  storage: Storage,
  askCore = (request: string) => Promise.resolve(replyTo(request))
): ReturnType<typeof door.campInThisTab> =>
  door.campInThisTab(file, storage, askCore);
export { answerWith, doorOver, FAMILIES, FILES, hereIn, learned, rootsSeats };

type Call = (sent?: object) => Promise<unknown>;

const CLASSES = path.resolve(
  import.meta.dirname,
  "../../force-app/main/default/classes"
);
/** What the Apex method a screen calls returns, as its class says: `List<String>`. */
function returnedBy(call: string): string {
  const [name = "", method = ""] = call.split(".");
  const source = readFileSync(path.join(CLASSES, `${name}.cls`), "utf8");
  const found = new RegExp(
    `@AuraEnabled[^{};]*?\\bstatic\\s+([\\w.<>, ]+?)\\s+${method}\\s*\\(`
  ).exec(source)?.[1];
  assert.ok(found, `${call} is no call the Apex answers`);
  return found;
}

const isOf: Readonly<Record<string, (answer: unknown) => boolean>> = {
  void: () => false,
  Boolean: (answer) => typeof answer === "boolean",
  String: (answer) => typeof answer === "string",
  Id: (answer) => typeof answer === "string",
  Integer: (answer) => typeof answer === "number",
  List: Array.isArray
};
/** Whether an answer has the shape the Apex returns: today's screens read both. */
export function isAsApexAnswers(call: string, answer: unknown): boolean {
  const [type = ""] = returnedBy(call).split("<");
  const isShaped =
    isOf[type] ??
    ((one: unknown) => typeof one === "object" && !Array.isArray(one));
  return answer === null || answer === undefined || isShaped(answer);
}

/** Asks the door, as a screen asks it; its answer has the shape the Apex's has. */
export async function ask(name: string, sent?: object): Promise<unknown> {
  const answer = await (apexCall(name) as Call)(sent);
  assert.ok(
    isAsApexAnswers(name, answer),
    `${name} answers ${JSON.stringify(answer)}, and the Apex a ${returnedBy(name)}`
  );
  return answer;
}

/** Takes away every camper's choices and seats, which keep the week they are in from being deleted. */
export const withoutSeats = async (
  camp: ReturnType<typeof campInThisTab>
): Promise<void> => {
  // Its file brings them.
  await camp.weeks();
  camp.keep(
    (["electiveRuns", "camperChoices", "seats"] as const).flatMap((kind) =>
      camp.kept(kind).map(({ id }) => ({ kind, id, row: null }))
    )
  );
};

/** A camp as the address of its file. */
export const fileOf = (camp: Camp): string =>
  `data:application/json,${encodeURIComponent(JSON.stringify(asFile(camp)))}`;

/**
 * One tab's keeping; opening again is a reload. What `isFull` says of a key, it can't keep; `already`
 * is what it held before, by the start of its key.
 */
export function tab(
  isFull: (key: string, text: string) => boolean = () => false,
  already: Readonly<Record<string, string>> = {}
): Storage {
  const kept = new Map<string, string | null>();
  const keys = (): string[] => [
    ...Object.keys(already),
    ...[...kept].flatMap(([key, text]) => (text === null ? [] : [key]))
  ];
  return {
    get length() {
      return keys().length;
    },
    key: (at: number) => keys()[at] ?? null,
    getItem: (key: string) =>
      kept.has(key)
        ? (kept.get(key) ?? null)
        : (already[key.split(" ")[0] ?? ""] ?? null),
    setItem: (key: string, text: string) => {
      if (isFull(key, text)) {
        throw new DOMException("Full", "QuotaExceededError");
      }
      kept.set(key, text);
    },
    removeItem: (key: string) => {
      kept.set(key, null);
    }
  } as unknown as Storage;
}

/** What the page says of each of these calls that no family answers yet, in the order given. */
export function notYet(...calls: string[]): string[] {
  answerWith(doorOver(campInThisTab("", tab())));
  return calls
    .filter((call) => !isAnswered(call))
    .map((call) => `Not answered here yet: ${call}`);
}
