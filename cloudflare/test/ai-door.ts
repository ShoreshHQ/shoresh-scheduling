/**
 * The AI connector's front door over a made-up camp kept in memory: each call goes in as an AI app sends it
 * (connect/mcp.js, tools/call) and is answered by the camp's own door (app/ai), for real.
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { Camps, Latest } from "../app/ai/in-memory.ts";
import type { Shelf } from "../app/door/shared/shelf.ts";
import { answerWith, doorOver } from "./app-doors.ts";
import { replyTo } from "./engine.ts";

const { campInMemory, ownCamp } = await import("../app/ai/in-memory.ts");
const { placeOver } = await import("../app/ai/place.ts");

type Modules = Readonly<Record<string, unknown>>;
type Place = ReturnType<typeof placeOver>;
type Asked = Parameters<Place["ask"]>[0];
interface Said {
  readonly content: readonly { readonly text: string }[];
  readonly isError: boolean;
}
type Call = (name: string, input: object, options: object) => Promise<unknown>;

const load = createRequire(import.meta.url);
const { handle } = load("../../connect/mcp.js") as {
  handle: (message: object, options: object) => Promise<{ result: Said }>;
};
const { call } = load("../../connect/client.js") as { call: Call };
/** Every action there is, by the address it is asked at. */
export const { CAPABILITIES } = load("../../connect/capabilities.js") as {
  CAPABILITIES: readonly {
    readonly name: string;
    readonly api: string;
    readonly method: "GET" | "POST";
  }[];
};
const { FAMILIES } = load("../../connect/families.js") as {
  FAMILIES: Readonly<Record<string, { readonly modules: readonly string[] }>>;
};
const { forgetAll } = load("../../connect/undo.js") as {
  forgetAll: () => void;
};
const { engineFiles } = load("../../scripts/build-connect.js") as {
  engineFiles: () => Readonly<Record<string, string>>;
};

/** The screens' modules as the package ships them, loaded from a folder of their own. */
const folder = mkdtempSync(path.join(tmpdir(), "ai-door-"));
const familyOf = async (name: string): Promise<Modules> => {
  const its = FAMILIES[name]?.modules ?? [];
  const loaded = await Promise.all(
    its.map(
      (one) =>
        import(
          pathToFileURL(path.join(folder, `engine.${one}.mjs`)).href
        ) as Promise<Modules>
    )
  );
  return Object.fromEntries(loaded.flatMap((one) => Object.entries(one)));
};
let edits: Modules;
let checks: Modules;
try {
  for (const [name, text] of Object.entries(engineFiles())) {
    writeFileSync(path.join(folder, name), text);
  }
  [edits, checks] = [await familyOf("edits"), await familyOf("checks")];
} finally {
  rmSync(folder, { recursive: true });
}
export interface Heard {
  /** All the AI is told. */
  readonly said: string;
  readonly isRefused: boolean;
  /** Each question the person was shown. */
  readonly asked: readonly string[];
}

export interface Ai {
  readonly camps: Camps;
  /** Every address asked, as "POST move_cell". */
  readonly sent: string[];
  /** What the camp itself answered, in turn; null where no answer came. */
  readonly answers: ({
    readonly status: number;
    readonly body: Readonly<Record<string, unknown>>;
  } | null)[];
  /** Waited for as each copy of the camp is made: what fetching the latest brings. */
  fetching: () => Promise<void>;
  /** Done each time a change reads the camp, and as it is about to be kept: what someone else does meanwhile. */
  meanwhile: (isKept: boolean) => Promise<void>;
  /** Done with each request before it is asked: what a harness tries first. */
  first: (ask: Place["ask"], asked: Asked) => Promise<void>;
  /** How long the camp itself took to answer, added up. */
  readonly spent: { ms: number };
  /** One action; `person` answers Shoresh's question, and is never asked when it isn't given. */
  readonly does: (
    name: string,
    input?: object,
    person?: () => "yes" | "no" | Promise<"yes" | "no">
  ) => Promise<Heard>;
}

const askCore = (request: string) => Promise.resolve(replyTo(request));

/** An AI app just opened on a made-up camp, by its `file`. */
export function aiOn(file: string, shelf?: Shelf): Ai {
  const camps = campInMemory({ kind: "preview", file }, askCore, shelf);
  return aiOver(camps, () => Promise.resolve(camps));
}

/** One just opened on a camp of its own, kept where `open` opens it. */
export const aiOnOwn = async (open: () => Promise<Shelf>): Promise<Ai> =>
  aiOver(
    campInMemory({ kind: "own" }, askCore, await open()),
    ownCamp(open, askCore)
  );

/** The page (`ask`, app-doors.ts) is open on `camps` too, as someone else's. */
function aiOver(camps: Camps, latest: Latest): Ai {
  forgetAll();
  answerWith(doorOver(camps.camp));
  const watched = ({ camp: read, putBack, copy }: Camps): Camps => ({
    camp: read,
    putBack,
    copy: async () => {
      await ai.fetching();
      const { camp, keep } = await copy();
      const { records, asSetUp } = camp;
      return {
        camp: {
          ...camp,
          records: {
            ...records,
            read: async (what) => {
              await ai.meanwhile(false);
              return records.read(what);
            }
          },
          asSetUp: async (...of) => {
            const made = await asSetUp(...of);
            await ai.meanwhile(false);
            return made;
          }
        },
        keep: async () => {
          await ai.meanwhile(true);
          return keep();
        }
      };
    }
  });
  const over = placeOver(async () => watched(await latest()));
  const answers: Ai["answers"] = [];
  const sent: string[] = [];
  const spent = { ms: 0 };
  const place: Place = {
    ...over,
    ask: async (asked) => {
      await ai.first(over.ask, asked);
      sent.push(`${asked.method} ${asked.api}`);
      const from = performance.now();
      try {
        const got = await over.ask(asked);
        answers.push(
          got.kind === "answered"
            ? {
                status: got.status,
                body: JSON.parse(got.body) as object as Readonly<
                  Record<string, unknown>
                >
              }
            : null
        );
        return got;
      } finally {
        spent.ms += performance.now() - from;
      }
    }
  };
  const ai: Ai = {
    camps,
    fetching: () => Promise.resolve(),
    meanwhile: () => Promise.resolve(),
    first: () => Promise.resolve(),
    answers,
    sent,
    spent,
    does: async (name, input = {}, person) => {
      const asked: string[] = [];
      const { result } = await handle(
        {
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name, arguments: input }
        },
        {
          org: "made-up",
          log: () => undefined,
          callFn: (its: string, given: object, options: object) =>
            call(its, given, {
              ...options,
              place,
              edits: () => edits,
              checks: () => checks
            }),
          ask: async (words: string) => {
            assert.ok(person, `nobody was to be asked: ${words}`);
            asked.push(words);
            return person();
          }
        }
      );
      return {
        said: result.content.map(({ text }) => text).join("\n"),
        isRefused: result.isError,
        asked
      };
    }
  };
  return ai;
}
