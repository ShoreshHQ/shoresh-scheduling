/**
 * What the seats screen says of a run's linked choices, in the place of `lwc/electiveSeats/given.js`
 * (app/build.ts): the Rust core's answer, which came with the run (`linked-given.ts`).
 */
import type { ChoicesGiven } from "./chosen.ts";

/** Ids and reasons, in the core's order; the screen names them (chosenWords.js namedGiven). */
export interface LinkedGiven {
  readonly setAside: readonly {
    readonly id: string;
    readonly keptId: string;
    readonly timeId: string;
  }[];
  readonly split: readonly ({
    readonly camperId: string;
    readonly id: string;
  } & (
    | { readonly reason: "absent" | "locked" }
    | {
        readonly reason: "shared";
        readonly keptId: string;
        readonly timeId: string;
      }
  ))[];
}
/** A run as the door here answers it, in as much as is read here. */
export interface RunGiven {
  /** With what was read of the choices (`chosen.ts`). Null when the core gave no answer. */
  readonly linkedGiven: (LinkedGiven & ChoicesGiven) | null;
}

export const givenOf = ({
  view
}: {
  readonly view: RunGiven;
}): LinkedGiven | null => view.linkedGiven;
