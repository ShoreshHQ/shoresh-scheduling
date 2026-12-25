/**
 * Camp records kept behind a web address: how a browser reaches the camp's own Worker. Any place
 * that answers `<base>/records/...` and `<base>/setup/...` alike can be reached with it.
 */
import { refused, type Answer } from "./failure.ts";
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

type Ask = <T>(
  address: string,
  body: object,
  shape: Shape<T>
) => Promise<Answer<T>>;

function asking(base: string, send: Send): Ask {
  return async (address, body, shape) => {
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
      const read = readAs(shape, reply["answer"]);
      // Its own Worker, answering in a shape this page doesn't know: the page is older or newer.
      return "answer" in read ? read : { failure: { kind: "unexplained" } };
    }
    const failure = failureIn(reply);
    return failure === null ? NO_ANSWER : { failure };
  };
}

const browserSends: Send = (url, init) => fetch(url, init);

export function recordsOnTheWeb(
  base: string,
  send: Send = browserSends
): CampRecords {
  const ask = asking(base, send);
  return {
    read: (what) => ask("records/read", what, openedWeek),
    save: (change) => ask("records/save", asSent(change), saved)
  };
}

export function setupOnTheWeb(
  base: string,
  send: Send = browserSends
): CampSetup {
  const ask = asking(base, send);
  return {
    read: (what) => ask("setup/read", what, openedSetup),
    uses: (of) => ask("setup/uses", of, uses),
    save: (change) => ask("setup/save", change, setupSaved),
    startWeek: (week) => ask("setup/start-week", week, weekStarted)
  };
}
