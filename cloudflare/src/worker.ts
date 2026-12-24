/**
 * The Worker. Inside its base path: `POST /week` takes the core's own request,
 * `{"call":"generate","camp":{...}}`, and gives back the core's own reply, byte for byte;
 * `/records/read` and `/records/save` read and save the camp's records (records-door.ts).
 *
 * It has no sign-in yet, so it answers only on the computer it runs on: see
 * `RUNS_ON` below and README.md, "It can't go online by accident".
 */
import { insideBase } from "./base-path.ts";
import { bytesOf } from "./body.ts";
import type { Camp } from "./camp.ts";
import type { Reply } from "./core.ts";
import { core } from "./engine.ts";
import { answerRecords } from "./records-door.ts";
import { refusal } from "./replies.ts";
import type { Who } from "./who.ts";

export { Camp } from "./camp.ts";

export interface Env {
  /** Set only by local/server.ts, when it starts the Worker on this computer. */
  readonly RUNS_ON?: string;
  /** Where on its site the Worker lives (wrangler.jsonc; base-path.ts). */
  readonly BASE_PATH: string;
  /** The camp's records (camp.ts). */
  readonly CAMP: DurableObjectNamespace<Camp>;
}

/** The biggest request taken: the large synthetic camp's is 17 KB (bench/camps/). */
const MOST_BYTES = 1024 * 1024;

/**
 * Where sign-in hands over the signed-in person. There is no sign-in yet, and this runs on this
 * computer only, so everyone is this made-up scheduler.
 */
const WHO: Who = { email: "scheduler@example.com", role: "scheduler" };

/** The camp's records: one object for the whole camp, always by this name. */
const CAMP = "camp";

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
  const bytes = await bytesOf(request, MOST_BYTES);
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
  const address = insideBase(env.BASE_PATH, new URL(request.url).pathname);
  if (
    address !== "/week" &&
    address !== "/records/read" &&
    address !== "/records/save"
  ) {
    return refusal(404, "noSuchAddress");
  }
  if (request.method !== "POST") {
    const response = refusal(405, "wrongMethod");
    response.headers.set("allow", "POST");
    return response;
  }
  return address === "/week"
    ? buildWeek(request)
    : answerRecords(
        address === "/records/read" ? "read" : "save",
        request,
        WHO,
        env.CAMP.getByName(CAMP)
      );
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
