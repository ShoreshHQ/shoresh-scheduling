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
import type { Camps } from "../app/ai/answer.ts";
import { answerWith, doorOver } from "./app-doors.ts";
import { replyTo } from "./engine.ts";

const { campInMemory } = await import("../app/ai/in-memory.ts");
const { placeOver } = await import("../app/ai/place.ts");

type Modules = Readonly<Record<string, unknown>>;
type Place = ReturnType<typeof placeOver>;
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
  /** How long the camp itself took to answer, added up. */
  readonly spent: { ms: number };
  /** One action; `person` answers Shoresh's question, and is never asked when it isn't given. */
  readonly does: (
    name: string,
    input?: object,
    person?: () => "yes" | "no" | Promise<"yes" | "no">
  ) => Promise<Heard>;
}

/** An AI app just opened on this camp. The page (`ask`, app-doors.ts) is open on it too, as someone else's. */
export function aiOn(file: string): Ai {
  forgetAll();
  const camps = campInMemory(file, (request) =>
    Promise.resolve(replyTo(request))
  );
  answerWith(doorOver(camps.camp));
  const over = placeOver(camps);
  const sent: string[] = [];
  const spent = { ms: 0 };
  const place: Place = {
    ...over,
    ask: async (asked) => {
      sent.push(`${asked.method} ${asked.api}`);
      const from = performance.now();
      try {
        return await over.ask(asked);
      } finally {
        spent.ms += performance.now() - from;
      }
    }
  };
  return {
    camps,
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
}
