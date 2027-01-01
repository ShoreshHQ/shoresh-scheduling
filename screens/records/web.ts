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
 * Something large is given the time to send it as well (`waitFor`).
 */
export const WAIT_MS = 30_000;
/** What a slow line sends in a second: half a megabit. */
const SLOW_LINE_BYTES = 62_500;
/** The most one save may be (kept-camp.ts) is waited for under five minutes. */
const waitFor = (sent: string): number =>
  WAIT_MS +
  Math.floor(new TextEncoder().encode(sent).length / SLOW_LINE_BYTES) * 1000;

/** A reply of the camp's own: what it answered, not yet read, or why not. */
type Reply = { readonly answered: unknown } | { readonly failure: Failure };

const browserSends: Send = (url, init) => fetch(url, init);

/** Posts to one of the camp's addresses, under `base`. */
export function asking(base: string, send: Send = browserSends) {
  return async (address: string, body: object): Promise<Reply> => {
    let reply: unknown;
    try {
      const sent = JSON.stringify(body);
      const response = await send(`${base}/${address}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: sent,
        redirect: "manual",
        signal: AbortSignal.timeout(waitFor(sent))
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
