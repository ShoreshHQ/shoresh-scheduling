/**
 * The Worker: one call, build a week. `POST /week` (inside its base path) takes the core's own request,
 * `{"call":"generate","camp":{...}}`, and gives back the core's own reply, byte for byte.
 *
 * It keeps no records and has no sign-in yet, so it answers only on the computer it runs on: see
 * `RUNS_ON` below and README.md, "It can't go online by accident".
 */
import engine from "../../core/target/wasm32-unknown-unknown/release/engine.wasm";
import { insideBase } from "./base-path.ts";
import { Core, startEngine, type Reply } from "./core.ts";

export interface Env {
  /** Set only by local/server.ts, when it starts the Worker on this computer. */
  readonly RUNS_ON?: string;
  /** Where on its site the Worker lives (wrangler.jsonc; base-path.ts). */
  readonly BASE_PATH: string;
}

/** The biggest request taken: the large synthetic camp's is 17 KB (bench/camps/). */
const MOST_BYTES = 1024 * 1024;

const core = new Core(() => startEngine(engine));

/** The Worker's own no, in the shape the core refuses in (core-shape.md, section 2). */
function refusal(status: number, says: string, field?: string): Response {
  return Response.json(
    {
      failure: {
        kind: "refused",
        problem: field === undefined ? { says } : { field, says }
      }
    },
    { status, headers: { "cache-control": "no-store" } }
  );
}

/** The status a web door gives each kind of reply (core-shape.md, section 2). */
function statusOf(kind: Reply["kind"]): number {
  switch (kind) {
    case "answer":
      return 200;
    case "refused":
      return 400;
    case "changedSince":
      return 409;
  }
}

/** The request's bytes, or null once they pass the limit (whatever its headers claimed). */
async function bytesOf(request: Request): Promise<Uint8Array | null> {
  const chunks: Uint8Array[] = [];
  let length = 0;
  if (request.body !== null) {
    // Cloudflare's types leave a body's chunks open; they are always bytes.
    for await (const part of request.body) {
      const chunk: unknown = part;
      if (!(chunk instanceof Uint8Array)) {
        throw new TypeError("a request's body came as something but bytes");
      }
      length += chunk.length;
      if (length > MOST_BYTES) {
        return null;
      }
      chunks.push(chunk);
    }
  }
  const bytes = new Uint8Array(length);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.length;
  }
  return bytes;
}

/** The call a request names; undefined when it can't be read or names none. */
function callOf(bytes: Uint8Array): unknown {
  try {
    const request: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return typeof request === "object" && request !== null && "call" in request
      ? request.call
      : undefined;
  } catch {
    return undefined;
  }
}

async function buildWeek(request: Request): Promise<Response> {
  const bytes = await bytesOf(request);
  if (bytes === null) {
    return refusal(413, "requestTooBig");
  }
  // The core answers many calls; this route offers one. A request that names no call goes on to
  // the core, which refuses it in its own words.
  const call = callOf(bytes);
  if (typeof call === "string" && call !== "generate") {
    return refusal(400, "unknownCall", "call");
  }
  const reply = core.ask(bytes);
  return new Response(reply.json, {
    status: statusOf(reply.kind),
    headers: { "content-type": "application/json", "cache-control": "no-store" }
  });
}

async function respond(request: Request, env: Env): Promise<Response> {
  if (env.RUNS_ON !== "this computer") {
    return refusal(503, "notOnlineYet");
  }
  if (insideBase(env.BASE_PATH, new URL(request.url).pathname) !== "/week") {
    return refusal(404, "noSuchAddress");
  }
  if (request.method !== "POST") {
    const response = refusal(405, "wrongMethod");
    response.headers.set("allow", "POST");
    return response;
  }
  return buildWeek(request);
}

export default {
  async fetch(request, env) {
    try {
      return await respond(request, env);
    } catch (error) {
      // What went wrong stays in the Worker's own log; the caller hears only that it did.
      console.error("A request failed:", error);
      return Response.json(
        { failure: { kind: "unexplained" } },
        { status: 500, headers: { "cache-control": "no-store" } }
      );
    }
  }
} satisfies ExportedHandler<Env>;
