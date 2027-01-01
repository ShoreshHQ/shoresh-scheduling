/**
 * One request of an AI's, start to end (Apex AgentRequest, AgentAskFirst): a read answers what it read; a
 * change is done and answers a sentence, or is asked about first. What any action is refused for, it is
 * refused for the same way.
 */
import type { Row } from "../door/shared/here.ts";
import type { Camps } from "./in-memory.ts";
import { opened, type Body, type Opened } from "./opened.ts";
import { changedSince, Refused, whyNot } from "./refused.ts";

export interface Done {
  readonly message: string;
  /** What its Undo needs, for the connector to hold. */
  readonly undo?: Row;
}

export interface Read {
  readonly fields: readonly string[];
  readonly read: (on: Opened, body: Body) => Promise<object>;
}

export interface Change {
  /** What it takes, `confirm` aside. */
  readonly fields: readonly string[];
  /**
   * What the person is asked before it is done, and what that was read from, unsaid; null when this takes
   * nothing away. An action that has this is never run without their Yes to these words.
   */
  readonly asks?: (
    on: Opened,
    body: Body
  ) => Promise<{ readonly question: string; readonly state: string } | null>;
  readonly run: (on: Opened, body: Body) => Promise<Done>;
}

export interface Answered {
  readonly status: number;
  readonly body: object;
}

const NOT_YET = "Nothing has been done yet.";
/** ScreenErrors.COULD_NOT_SAVE. */
export const NOT_TOLD = "Shoresh couldn't tell why. Try again.";

/** Every record's fields in one order, so the order they come in never changes the ticket. */
const inOrder = (value: unknown): string =>
  JSON.stringify(value, (_key, held: unknown) =>
    typeof held === "object" && held !== null && !Array.isArray(held)
      ? Object.fromEntries(
          Object.entries(held).sort(([a], [b]) => (a < b ? -1 : 1))
        )
      : held
  );

/** What the person's Yes is a Yes to: this address, this request, these words, over the camp as it was read. */
async function ticketFor(...of: readonly unknown[]): Promise<string> {
  const print = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(inOrder(of))
  );
  return [...new Uint8Array(print).slice(0, 6)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Done, or asked first. Either way it is made whole on a copy of the camp as it is now, so what it is refused
 * for is said before anyone is asked (API-1.181). Only with the Yes to the very question it asks now, or with
 * none to ask, is that kept: in one step, and only while the camp is still as it was copied. Changed
 * meanwhile, it starts again once, and asks again when the question is another.
 */
async function change(
  { camp: kept, copy }: Camps,
  uses: Opened["uses"],
  api: string,
  { asks, run }: Change,
  { confirm, ...body }: Body
): Promise<Answered> {
  for (let tries = 0; tries < 2; tries += 1) {
    // Someone else's save came first: theirs is taken before another copy is made (kept.ts).
    await kept.whole(() => Promise.resolve());
    const { camp, keep } = await copy();
    const on = opened(camp, uses);
    const asked = (await asks?.(on, body)) ?? null;
    const done = await run(on, body);
    if (asked !== null) {
      const { question, state } = asked;
      const ticket = await ticketFor(api, body, question, state);
      if (confirm !== ticket) {
        return askedFirst(question, ticket, (confirm ?? "") !== "");
      }
    }
    if (await keep()) {
      return { status: 200, body: done };
    }
  }
  throw changedSince();
}

/** The question; `isAgain`: it was asked before, and this is another. */
function askedFirst(
  question: string,
  ticket: string,
  isAgain: boolean
): Answered {
  const parts = { preview: question, confirm: ticket };
  return isAgain
    ? {
        status: 409,
        body: {
          message: `Nothing was done: confirm is not the one for this, or something changed since it was shown. Now it would be: ${question}`,
          ...parts
        }
      }
    : { status: 200, body: { message: `${NOT_YET} ${question}`, ...parts } };
}

/** Nothing sent is dropped unsaid: done without it, more might be changed than was asked. */
function refuseUnknown(body: Body, { fields, ...its }: Read | Change): void {
  const takes = [...fields, ...("asks" in its ? ["confirm"] : [])];
  const unknown = Object.keys(body).find((name) => !takes.includes(name));
  if (unknown !== undefined) {
    throw new Refused(
      `Shoresh doesn't know the field "${unknown.slice(0, 40)}". The fields are: ${[...fields].sort().join(", ")}.`
    );
  }
}

/** Null when no answer came from where the camp is kept, so whether it was done can't be told. */
export async function answer(
  camps: Camps,
  api: string,
  action: Read | Change,
  body: Body
): Promise<Answered | null> {
  const { camp } = camps;
  let used: { readonly season?: string } = {};
  const uses = (season: string): void => {
    used = { season };
  };
  try {
    refuseUnknown(body, action);
    // After a save here that got no answer, or one refused for someone else's, the camp is read again
    // before anything is said of it (kept.ts).
    await camp.whole(() => Promise.resolve());
    const { status, body: said } =
      "read" in action
        ? { status: 200, body: await action.read(opened(camp, uses), body) }
        : await change(camps, uses, api, action, body);
    return { status, body: { ...used, ...said } };
  } catch (error) {
    const why = whyNot(error);
    if (why === "noAnswer") {
      return null;
    }
    if (why === "unexplained") {
      console.error(error);
      return { status: 500, body: { ...used, message: NOT_TOLD } };
    }
    return { status: why.status, body: { ...used, message: why.message } };
  }
}
