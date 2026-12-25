/**
 * Camp records kept behind a web address: how a browser reaches the camp's own Worker. Any place
 * that answers `<base>/records/read` and `<base>/records/save` alike can be reached with it.
 */
import { refused, type Answer } from "./failure.ts";
import { failureIn, isFields, isSentToSignIn, NO_ANSWER } from "./not-sent.ts";
import {
  openedWeek,
  saved,
  type CampRecords,
  type Change,
  type WhatToRead
} from "./records.ts";
import { readAs, type Shape } from "./shape.ts";

/** The browser's own `fetch`, or a test's. */
export type Send = (url: string, init: RequestInit) => Promise<Response>;

/** Longer than any reply should take; past it, whether it was done can't be known. */
const WAIT_MS = 30_000;

export function recordsOnTheWeb(
  base: string,
  send: Send = (url, init) => fetch(url, init)
): CampRecords {
  async function ask<T>(
    address: string,
    body: WhatToRead | Change,
    shape: Shape<T>
  ): Promise<Answer<T>> {
    let reply: unknown;
    try {
      const response = await send(`${base}/records/${address}`, {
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
  }

  return {
    read: (what) => ask("read", what, openedWeek),
    save: (change) => ask("save", change, saved)
  };
}
