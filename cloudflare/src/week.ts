/**
 * `POST /week` takes the core's own request, `{"call":"generate","camp":{...}}`, and gives back the
 * core's own reply, byte for byte.
 */
import engine from "../../core/target/wasm32-unknown-unknown/release/engine.wasm";
import { Core, startEngine, type Reply } from "./core.ts";
import { refusal } from "./replies.ts";

/** The biggest request taken: the large synthetic camp's is 17 KB (bench/camps/). */
const MOST_BYTES = 1024 * 1024;

const core = new Core(() => startEngine(engine));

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

export async function buildWeek(request: Request): Promise<Response> {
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
