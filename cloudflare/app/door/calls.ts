/**
 * What a screen's `import x from "@salesforce/apex/Class.method"` gets on this page: a call that
 * goes to the door, and comes back in the shapes Salesforce uses.
 */
import { refusalFromServer } from "./errors.ts";

export type Door = Readonly<
  Record<string, (sent: Readonly<Record<string, unknown>>) => Promise<unknown>>
>;
let door: Door = {};
export function answerWith(answers: Door): void {
  door = answers;
}

type Told = (answer: {
  readonly data: unknown;
  readonly error: unknown;
}) => void;

export function apexCall(name: string): unknown {
  const call = async (
    sent: Readonly<Record<string, unknown>> = {}
  ): Promise<unknown> => {
    const answer = Object.hasOwn(door, name) ? door[name] : undefined;
    if (answer === undefined) {
      console.error(`Not answered here yet: ${name}`);
      throw refusalFromServer(`This copy can't do that yet (${name}).`);
    }
    // Copied both ways, as going over the network does: neither side holds the other's objects.
    const given: unknown = JSON.parse(JSON.stringify(sent));
    const back = await answer(given as Readonly<Record<string, unknown>>);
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
    update(sent: Readonly<Record<string, unknown>>): void {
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
