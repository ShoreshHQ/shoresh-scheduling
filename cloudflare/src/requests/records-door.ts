/**
 * How the camp's own addresses, `/camp/...`, take a request and answer it: text in, text back.
 */
import { bytesOf } from "./body.ts";
import { isPastTheDay, logFailure } from "../log.ts";
import { HEADERS, refusal, refusalInWords } from "./replies.ts";
import { statusOf } from "./status.ts";

/**
 * Stops a runaway request while it still arrives. Cloudflare itself takes 100 MB a request
 * (docs/conversion/cloudflare.md).
 */
export const MOST_BYTES = 2 * 1024 * 1024;
/**
 * The save's own: a 600-camper, 8-week camp with everything assigned and final is about 10 MB in one save
 * (bench/kept-camp.ts). Under the 32 MiB one call to the camp's object takes.
 */
export const MOST_SAVE_BYTES = 16 * 1024 * 1024;

/** How a reply opens says what it is: camp.ts writes it, `kind` first. */
function statusOfReply(reply: string | ArrayBuffer): number {
  const opening =
    typeof reply === "string"
      ? reply.slice(0, 50)
      : new TextDecoder().decode(reply.slice(0, 50));
  const kind = /^\{"failure":\{"kind":"(\w+)"/.exec(opening)?.[1];
  switch (kind) {
    case undefined:
      return statusOf("answer");
    case "refused":
    case "changedSince":
      return statusOf(kind);
    default:
      return 500;
  }
}

/** No to anything more today, which the free account decides (../log.ts). */
export const pastTheDay = (): Response =>
  refusalInWords(
    429,
    "dayLimit",
    "Shoresh has reached today's limit on Cloudflare's free account. It works again after midnight UTC."
  );

/**
 * `ask` is the camp's records (camp.ts), as the Worker reaches them: the request's bytes in, and the
 * reply as it is to be sent, never read whole here.
 */
export async function answerRecords(
  request: Request,
  ask: (sent: Uint8Array) => Promise<string | ArrayBuffer>,
  most: number = MOST_BYTES
): Promise<Response> {
  const bytes = await bytesOf(request, most);
  if (bytes === null) {
    return refusal(413, "requestTooBig");
  }
  let reply: string | ArrayBuffer;
  try {
    reply = await ask(bytes);
  } catch (error) {
    // The camp's records didn't reply, so whether a save was done can't be known: no answer, as
    // from any gateway (core-shape.md, section 2). Sending it again is safe.
    logFailure("The camp's records did not answer", error);
    return isPastTheDay(error)
      ? pastTheDay()
      : new Response(null, { status: 502, headers: HEADERS });
  }
  return new Response(reply, {
    status: statusOfReply(reply),
    headers: { ...HEADERS, "content-type": "application/json" }
  });
}
