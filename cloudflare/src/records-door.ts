/**
 * The two addresses camp records are reached at, `/records/read` and `/records/save`
 * (screens/records/web.ts asks them).
 */
import { bytesOf } from "./body.ts";
import { logFailure } from "./log.ts";
import type { Person } from "./people.ts";
import { HEADERS, refusal } from "./replies.ts";
import { statusOf } from "./status.ts";

/** The camp's records as the Worker reaches them (camp.ts): text in, text back. */
interface Records {
  read(request: string): Promise<string>;
  save(request: string, person: Person): Promise<string>;
}

/** The benchmark's large camp saves 5 KB; the core keeps at most 120 KB of notes with a week. */
export const MOST_BYTES = 512 * 1024;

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

export async function answerRecords(
  action: "read" | "save",
  request: Request,
  person: Person,
  camp: Records
): Promise<Response> {
  const bytes = await bytesOf(request, MOST_BYTES);
  if (bytes === null) {
    return refusal(413, "requestTooBig");
  }
  const text = new TextDecoder().decode(bytes);
  let reply: string;
  try {
    reply = await (action === "read"
      ? camp.read(text)
      : camp.save(text, person));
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
