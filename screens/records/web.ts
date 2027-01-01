/**
 * Camp records kept behind a web address: how a browser reaches the camp's own Worker. Any place
 * that answers `<base>/records/...` and `<base>/setup/...` alike can be reached with it.
 */
import {
  refused,
  type Answer,
  type Done,
  type Failure,
  type Saving
} from "./failure.ts";
import { failureIn, isFields, isSentToSignIn, NO_ANSWER } from "./not-sent.ts";
import { openedWeek, saved, type CampRecords } from "./records.ts";
import {
  openedSetup,
  setupSaved,
  uses,
  weekStarted,
  type CampSetup
} from "./setup.ts";
import { asSent } from "./sent.ts";
import { readAs, type Shape } from "./shape.ts";

/** The browser's own `fetch`, or a test's. */
export type Send = (url: string, init: RequestInit) => Promise<Response>;

/** Longer than any reply should take; past it, whether it was done can't be known. */
const WAIT_MS = 30_000;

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
      reply = await response.json();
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

/** A read's answer. One in a shape this page doesn't know is a read that failed. */
function asRead<T>(shape: Shape<T>, reply: Reply): Answer<T> {
  if ("failure" in reply) {
    return reply;
  }
  const read = readAs(shape, reply.answered);
  return "answer" in read ? read : { failure: { kind: "unexplained" } };
}

/** What was answered to a save was done, whether or not this page can read it: `Done` has no failure. */
function done<T>(shape: Shape<T>, answered: unknown): Done<T> {
  const read = readAs(shape, answered);
  return "answer" in read ? read : { unshown: true };
}

function asSaved<T>(shape: Shape<T>, reply: Reply): Saving<T> {
  return "failure" in reply ? reply : done(shape, reply.answered);
}

export function recordsOnTheWeb(
  base: string,
  send: Send = browserSends
): CampRecords {
  const ask = asking(base, send);
  return {
    read: async (what) => asRead(openedWeek, await ask("records/read", what)),
    save: async (change) =>
      asSaved(saved, await ask("records/save", asSent(change)))
  };
}

export function setupOnTheWeb(
  base: string,
  send: Send = browserSends
): CampSetup {
  const ask = asking(base, send);
  return {
    read: async (what) => asRead(openedSetup, await ask("setup/read", what)),
    uses: async (of) => asRead(uses, await ask("setup/uses", of)),
    save: async (change) =>
      asSaved(setupSaved, await ask("setup/save", change)),
    startWeek: async (week) =>
      asSaved(weekStarted, await ask("setup/start-week", week))
  };
}
