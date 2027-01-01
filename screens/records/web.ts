/**
 * How a browser reaches the camp's own Worker: posts to one of its addresses, and what comes back.
 */
import { refused, type Failure } from "./failure.ts";
import {
  failureIn,
  isFields,
  isOutOfRequests,
  isSentToSignIn,
  NO_ANSWER
} from "./not-sent.ts";

/** The browser's own `fetch`, or a test's. */
export type Send = (url: string, init: RequestInit) => Promise<Response>;

/**
 * Longer than any reply should take to something small; past it, whether it was done can't be known.
 * Something large is given the time to send it as well, as if it weren't packed (`waitFor`).
 */
export const WAIT_MS = 30_000;
/** What a slow line sends in a second: half a megabit. */
const SLOW_LINE_BYTES = 62_500;
/** The most one save may be (kept-camp.ts) is waited for under five minutes. */
const waitFor = (said: string): number =>
  WAIT_MS +
  Math.floor(new TextEncoder().encode(said).length / SLOW_LINE_BYTES) * 1000;

/** Less than this goes as it is: packing it saves nothing a person would notice. */
const WORTH_PACKING = 20_000;

/** What is sent, packed when that makes a slow line's wait shorter; only a camp's save is ever so large. */
async function packed(text: string): Promise<string | Uint8Array<ArrayBuffer>> {
  const bytes = new TextEncoder().encode(text);
  // An older browser that can't pack sends it as it is.
  if (bytes.length < WORTH_PACKING || !("CompressionStream" in globalThis)) {
    return text;
  }
  const stream = new Blob([bytes])
    .stream()
    .pipeThrough(new CompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** A reply of the camp's own: what it answered, not yet read, or why not. */
type Reply = { readonly answered: unknown } | { readonly failure: Failure };

const browserSends: Send = (url, init) => fetch(url, init);

/** Posts to one of the camp's addresses, under `base`. */
export function asking(base: string, send: Send = browserSends) {
  return async (address: string, body: object): Promise<Reply> => {
    let reply: unknown;
    try {
      const asText = JSON.stringify(body);
      const sent = await packed(asText);
      const response = await send(`${base}/${address}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: sent,
        redirect: "manual",
        signal: AbortSignal.timeout(waitFor(asText))
      });
      if (isSentToSignIn(response)) {
        return refused("signInNeeded");
      }
      const said = await response.text();
      if (isOutOfRequests(said)) {
        return refused("dayLimit");
      }
      reply = JSON.parse(said);
    } catch {
      return NO_ANSWER;
    }
    if (!isFields(reply)) {
      return NO_ANSWER;
    }
    if ("answer" in reply) {
      return { answered: reply["answer"] };
    }
    const failure = failureIn(reply);
    return failure === null ? NO_ANSWER : { failure };
  };
}
