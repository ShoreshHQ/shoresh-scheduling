/**
 * What a screen's `import x from "@salesforce/apex/Class.method"` gets on this page: a call that
 * goes to the door, and comes back in the shapes Salesforce uses.
 */
import { isDoneUnshown } from "../../../../screens/records/failure.ts";
import { refusalFromServer } from "./errors.ts";

export type Sent = Readonly<Record<string, unknown>>;
export type Door = Readonly<Record<string, (sent: Sent) => Promise<unknown>>>;
/** Said of anything this copy doesn't answer. */
export const NOT_HERE_YET = "That isn't here yet.";
let door: Door = {};
export function answerWith(answers: Door): void {
  door = answers;
}
/** Whether this page answers it yet. */
export const isAnswered = (name: string): boolean => Object.hasOwn(door, name);

type Told = (answer: {
  readonly data: unknown;
  readonly error: unknown;
}) => void;

export function apexCall(name: string): unknown {
  const call = async (sent: Sent = {}): Promise<unknown> => {
    // Copied both ways, as going over the network does: neither side holds the other's objects.
    const given: unknown = JSON.parse(JSON.stringify(sent));
    const answer = isAnswered(name) ? door[name] : undefined;
    if (answer === undefined) {
      console.error(`Not answered here yet: ${name}`);
      throw refusalFromServer(NOT_HERE_YET, name);
    }
    const back = await answer(given as Sent);
    // Rejects, so a screen shows nothing of it: c/errors says it was done (build.ts).
    if (isDoneUnshown(back)) {
      console.error(back.cause);
      throw back;
    }
    return back === undefined ? undefined : JSON.parse(JSON.stringify(back));
  };
  /** The same, for `@wire(method)`. */
  class Wired {
    readonly #tell: Told;
    constructor(tell: Told) {
      this.#tell = tell;
      tell({ data: undefined, error: undefined });
    }
    connect(): void {
      // Nothing to do until it is given what to send.
    }
    update(sent: Sent): void {
      call(sent).then(
        (data) => {
          this.#tell({ data, error: undefined });
        },
        (error: unknown) => {
          this.#tell({ data: undefined, error });
        }
      );
    }
    disconnect(): void {
      // Nothing is kept open.
    }
  }
  return Object.assign(call, { adapter: Wired });
}
