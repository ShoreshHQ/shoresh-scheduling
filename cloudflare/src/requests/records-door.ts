/**
 * The addresses camp records are reached at: `/records/...` for a week and `/setup/...` for a
 * season's setup (screens/records/web.ts asks them).
 */
import { bytesOf } from "./body.ts";
import { logFailure } from "../log.ts";
import { HEADERS, refusal } from "./replies.ts";
import { statusOf } from "./status.ts";

/**
 * Stops a runaway request while it still arrives. A camp's own never comes near: 100 groups with 16 time
 * blocks for 100 days, built whole with all the notes the core keeps, are about 590 KB. Cloudflare
 * itself takes 100 MB a request, and 8 MB a stored row (docs/conversion/cloudflare.md).
 */
export const MOST_BYTES = 2 * 1024 * 1024;

/** How a reply opens says what it is: camp.ts writes it, `kind` first. */
function statusOfText(reply: string): number {
  const kind = /^\{"failure":\{"kind":"(\w+)"/.exec(reply)?.[1];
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

/** `ask` is the camp's records (camp.ts), as the Worker reaches them: text in, text back. */
export async function answerRecords(
  request: Request,
  ask: (text: string) => Promise<string>
): Promise<Response> {
  const bytes = await bytesOf(request, MOST_BYTES);
  if (bytes === null) {
    return refusal(413, "requestTooBig");
  }
  const text = new TextDecoder().decode(bytes);
  let reply: string;
  try {
    reply = await ask(text);
  } catch (error) {
    // The camp's records didn't reply, so whether a save was done can't be known: no answer, as
    // from any gateway (core-shape.md, section 2). Sending it again is safe.
    logFailure("The camp's records did not answer", error);
    return new Response(null, { status: 502, headers: HEADERS });
  }
  return new Response(reply, {
    status: statusOfText(reply),
    headers: { ...HEADERS, "content-type": "application/json" }
  });
}
