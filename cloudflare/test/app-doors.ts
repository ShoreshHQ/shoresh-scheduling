/**
 * The app's door, loaded for tests: its names come from the app's own c/schema, given Salesforce's
 * names as app/build.ts gives them.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { asFile, withElectivesOpen, type Camp } from "../app/camps.ts";
import type { CampInTab } from "../app/door/shared/camp.ts";
import type { KeptRow } from "../app/door/shared/kept.ts";
import type { Shelf } from "../app/door/shared/shelf.ts";
import { nameOf } from "../app/door/shared/tab.ts";
import { replyTo } from "./engine.ts";

export { withElectivesOpen };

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
  await import("../app/door/shared/calls.ts");
const door = await import("../app/door/shared/camp.ts");
/** Said where a test means the season the screens open on. */
export const OPEN_SEASON = door.OPEN_SEASON;
const { doorOver, FAMILIES } = await import("../app/door/door.ts");
const { hereIn } = await import("../app/door/shared/here.ts");
const { rootsSeats } = await import("../app/door/seat-counts.ts");
const { learned } = await import("../app/door/learned.ts");
const { FILES } = await import("../app/door/table.ts");
/**
 * The shelf (door/shared/shelf.ts) as a test's tab has it: one text. It holds each save to its word, that what
 * it gives makes all there is; the browser's own is walked in app/test/shelf-walk.test.ts.
 */
function shelfIn(storage: Storage, where: string): Shelf {
  const text = storage.getItem(where);
  let had: Shelf["had"] = null;
  let isLost = false;
  try {
    const said = text === null ? null : (JSON.parse(text) as Shelf["had"]);
    had =
      said === null
        ? null
        : { ...said, file: "file" in said ? said.file : null };
    isLost = text !== null && had === null;
  } catch {
    isLost = true;
  }
  if (isLost) {
    console.error("What this tab kept can't be read, so it isn't used.");
    storage.removeItem(where);
  }
  const keyOf = ({ kind, id }: KeptRow): string => `${kind} ${id}`;
  let rows = new Map<string, KeptRow>();
  let camp: unknown = null;
  let isSure = true;
  if (Array.isArray(had?.rows)) {
    rows = new Map((had.rows as KeptRow[]).map((one) => [keyOf(one), one]));
    camp = had.camp;
  }
  return {
    had,
    isLost,
    isForgetful: false,
    started: 0,
    keep: async (save) => {
      // A disk takes a moment.
      await Promise.resolve();
      const all = new Map(save.all().map((one) => [keyOf(one), one]));
      const next = new Map([
        ...rows,
        ...save.rows.map((one) => [keyOf(one), one] as const)
      ]);
      if (isSure) {
        assert.deepEqual(next, all, "a save gives every row it changes");
        if (!save.isCampNew) {
          assert.deepEqual(
            save.camp,
            camp,
            "a save says when it changes the camp"
          );
        }
      }
      isSure = false;
      storage.setItem(
        where,
        JSON.stringify({
          file: save.file,
          camp: save.camp,
          rows: [...all.values()]
        })
      );
      isSure = true;
      rows = all;
      camp = save.camp;
    },
    clear: () => {
      storage.removeItem(where);
      return Promise.resolve();
    }
  };
}

/** The camp over a shelf of the test's own. */
export const campOver = (file: string, shelf: Shelf): CampInTab =>
  door.campInThisTab({ kind: "preview", file }, shelf, (request) =>
    Promise.resolve(replyTo(request))
  );
/** A camp of its own over a shelf of the test's own. */
export const ownCampOver = (shelf: Shelf): CampInTab =>
  door.campInThisTab({ kind: "own" }, shelf, (request) =>
    Promise.resolve(replyTo(request))
  );
/** A camp of its own in a tab; opening again is a reload. */
export const ownCampInThisTab = (storage: Storage): CampInTab =>
  door.campInThisTab(
    { kind: "own" },
    shelfIn(storage, "app-kept own"),
    (request) => Promise.resolve(replyTo(request))
  );

/** The camp in a tab, over the core itself unless the test gives another. */
export const campInThisTab = (
  file: string,
  storage: Storage,
  askCore = (request: string) => Promise.resolve(replyTo(request))
): ReturnType<typeof door.campInThisTab> =>
  door.campInThisTab(
    { kind: "preview", file },
    shelfIn(storage, `app-kept ${file}`),
    askCore
  );
/** A camp opened in a tab, and every family of the door answering over it, as a screen's page opens it. */
export const openCamp = (
  file: string,
  storage: Storage,
  askCore?: (request: string) => Promise<string>
): ReturnType<typeof campInThisTab> => {
  const camp = campInThisTab(file, storage, askCore);
  answerWith(doorOver(camp));
  return camp;
};
/** A camp kept as the page keeps it: by the camp's own key (app/page/start.ts), whatever its file's address. */
export const campKeptAs = (
  key: string,
  file: string,
  storage: Storage,
  askCore = (request: string) => Promise.resolve(replyTo(request))
): ReturnType<typeof door.campInThisTab> =>
  door.campInThisTab(
    { kind: "preview", file },
    shelfIn(storage, nameOf(key)),
    askCore
  );
export { answerWith, doorOver, FAMILIES, FILES, hereIn, learned, rootsSeats };

/** Once all kept so far is written; else it refuses, as the door does. */
export const written = (
  camp: ReturnType<typeof campInThisTab>
): Promise<void> => camp.whole(() => Promise.resolve());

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

/**
 * What a refusal from the door must be, for `assert.rejects(call, refusedWith(...))`: the error a screen
 * gets (not ok, the Aura kind, a message), whose message is exactly the sentence given, or matches the
 * pattern given. A call that isn't refused fails there, and so does a refusal in other words.
 */
export const refusedWith =
  (said: string | RegExp) =>
  (error: unknown): true => {
    const { ok, body } = error as {
      ok?: boolean;
      body?: { message: string; exceptionType?: string };
    };
    assert.ok(body, String(error));
    assert.equal(ok, false);
    if (typeof said === "string") {
      assert.equal(body.message, said);
    } else {
      assert.match(body.message, said);
    }
    assert.equal(body.exceptionType, "System.AuraHandledException");
    return true;
  };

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
