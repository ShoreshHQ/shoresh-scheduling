/**
 * Camp records kept behind a web address: how a browser reaches the camp's own Worker. Any place
 * that answers `<base>/records/read` and `<base>/records/save` alike can be reached with it.
 */
import { refused, type Answer, type Failure, type Problem } from "./failure.ts";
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

const NO_ANSWER: { readonly failure: Failure } = {
  failure: { kind: "noAnswer" }
};

function isFields(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isProblem(value: unknown): value is Problem {
  return (
    isFields(value) &&
    typeof value["says"] === "string" &&
    Object.values(value).every((about) => typeof about === "string")
  );
}

/** A reply's failure, or null when what came isn't one of Shoresh's: a gateway's own page. */
function failureIn(reply: Record<string, unknown>): Failure | null {
  const failure = reply["failure"];
  if (!isFields(failure)) {
    return null;
  }
  const { kind, problem, code } = failure;
  if ((kind === "refused" || kind === "changedSince") && isProblem(problem)) {
    return { kind, problem };
  }
  if (kind === "unexplained") {
    return typeof code === "string" ? { kind, code } : { kind };
  }
  return null;
}

/** Nothing of Shoresh's sends a page elsewhere: the camp's sign-in does, once it has ended. */
function isSentToSignIn({ status, type }: Response): boolean {
  return type === "opaqueredirect" || (status >= 300 && status < 400);
}

/** Why one of Shoresh's own files didn't come, from the reply that came instead of it. */
export async function whyNotSent(response: Response): Promise<Failure> {
  if (isSentToSignIn(response)) {
    return refused("signInNeeded").failure;
  }
  const reply: unknown = await response.json().catch(() => null);
  return (isFields(reply) ? failureIn(reply) : null) ?? NO_ANSWER.failure;
}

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
