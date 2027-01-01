/**
 * How a browser reaches the camp's own Worker: posts to one of its addresses, and what comes back.
 */
import { refused, type Failure } from "./failure.ts";
import { failureIn, isFields, isSentToSignIn, NO_ANSWER } from "./not-sent.ts";

/** The browser's own `fetch`, or a test's. */
export type Send = (url: string, init: RequestInit) => Promise<Response>;

/** Longer than any reply should take; past it, whether it was done can't be known. */
export const WAIT_MS = 30_000;

/** A reply of the camp's own: what it answered, not yet read, or why not. */
type Reply = { readonly answered: unknown } | { readonly failure: Failure };

const browserSends: Send = (url, init) => fetch(url, init);

/** Posts to one of the camp's addresses, under `base`. */
export function asking(base: string, send: Send = browserSends) {
  return async (address: string, body: object): Promise<Reply> => {
    let reply: unknown;
    try {
      const response = await send(`${base}/${address}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        redirect: "manual",
        signal: AbortSignal.timeout(WAIT_MS)
      });
      if (isSentToSignIn(response)) {
        return refused("signInNeeded");
      }
      const said = await response.text();
      // Cloudflare's own page once the free account's requests for the day are used up.
      if (/^\s*error code: 1027\b/.test(said)) {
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
