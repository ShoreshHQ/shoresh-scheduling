/**
 * `POST /week` takes the core's own request, `{"call":"generate","camp":{...}}`, and gives back the
 * core's own reply, byte for byte.
 */
import { bytesOf } from "./body.ts";
import { core } from "../core/engine.ts";
import { HEADERS, refusal } from "./replies.ts";
import { statusOf } from "./status.ts";

/** The biggest request taken: the large synthetic camp's is 17 KB (bench/camps/). */
const MOST_BYTES = 1024 * 1024;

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
    headers: { ...HEADERS, "content-type": "application/json" }
  });
}
