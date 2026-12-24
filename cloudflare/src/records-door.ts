/**
 * The two addresses camp records are reached at, `/records/read` and `/records/save`
 * (screens/records/web.ts asks them).
 */
import { bytesOf } from "./body.ts";
import type { Camp } from "./camp.ts";
import { refusal } from "./replies.ts";
import type { Who } from "./who.ts";

/** The benchmark's large camp saves 5 KB; the core keeps at most 120 KB of notes with a week. */
export const MOST_BYTES = 512 * 1024;

const STATUS = { refused: 400, changedSince: 409, unexplained: 500 } as const;

/** How a reply opens says what it is: camp.ts writes it, `kind` first. */
function statusOf(reply: string): number {
  const kind = /^\{"failure":\{"kind":"(\w+)"/.exec(reply)?.[1];
  return kind === undefined ? 200 : STATUS[kind as keyof typeof STATUS];
}

export async function answerRecords(
  action: "read" | "save",
  request: Request,
  who: Who,
  camp: DurableObjectStub<Camp>
): Promise<Response> {
  const bytes = await bytesOf(request, MOST_BYTES);
  if (bytes === null) {
    return refusal(413, "requestTooBig");
  }
  const text = new TextDecoder().decode(bytes);
  let reply: string;
  try {
    reply = await (action === "read" ? camp.read(text) : camp.save(text, who));
  } catch (error) {
    // The camp's records didn't reply, so whether a save was done can't be known: no answer, as
    // from any gateway (core-shape.md, section 2). Sending it again is safe.
    console.error("The camp's records did not answer:", error);
    return new Response(null, { status: 502 });
  }
  return new Response(reply, {
    status: statusOf(reply),
    headers: { "content-type": "application/json", "cache-control": "no-store" }
  });
}
