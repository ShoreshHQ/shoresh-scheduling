/** Today's own seat code, as its screen and its engine have it (lwc/electiveSeats, lwc/electiveEngine): for tests. */
import { LWC, todaysCode } from "./todays.ts";

export interface SeatIn {
  readonly camperId: string | null;
  readonly day: string | null;
  readonly blockId: string | null;
  readonly offeringId: string | null;
  readonly linkedChoiceId: string | null;
}
export interface AssignRequest {
  readonly runId: string;
  readonly revision: number;
  readonly seats: readonly SeatIn[];
  readonly dropped: readonly object[];
  readonly closedOfferingIds: readonly string[];
}
export interface EngineInput {
  readonly times: readonly { readonly id: string }[];
  readonly attendance?: Readonly<Record<string, readonly string[]>> | null;
}
export interface Placed {
  readonly seats: readonly {
    readonly camperId: string;
    readonly timeId: string;
    readonly activityId: string;
    readonly linkedChoiceId?: string;
  }[];
  readonly dropped: readonly object[];
}
interface Plan {
  readonly sets: ReadonlyMap<
    string,
    {
      readonly members: readonly {
        readonly timeId: string;
        readonly activityId: string;
      }[];
      readonly left: readonly string[];
    }
  >;
  readonly setAside: readonly { readonly id: string }[];
  readonly asideIds: ReadonlySet<string>;
}
export interface TodaysSeats {
  /** What the screen gives its engine for a run as it was opened, and what it then sends. */
  readonly inputOf: (view: object) => EngineInput;
  readonly requestOf: (view: object, placed: object) => AssignRequest;
  /** Today's whole answer to Assign seats, by its own engine. */
  readonly planSeats: (view: object) => AssignRequest;
  readonly assignSeats: (input: object) => Placed;
  /** Which linked choices are placed whole, as the screen explains it. */
  readonly planOf: (input: object) => Plan;
  /** Who asked for a linked choice and is told they can't have it whole. */
  readonly splitOf: (view: object) => readonly {
    readonly camperId: string;
    readonly linkedChoiceId: string;
  }[];
}

const ENTRY = `
import { assignSeats, linkedSetPlan } from "c/electiveEngine";
import { buildTerms } from "c/terms";
import * as seats from "${LWC}/electiveSeats/seats.js";
import * as linked from "${LWC}/electiveSeats/linked.js";
export { assignSeats };
const words = buildTerms([]);
export const inputOf = (view) => seats.engineInput(seats.readRun(view), words).input;
export const requestOf = (view, placed) => seats.assignRequest(seats.readRun(view), placed);
export const planSeats = (view) => seats.planSeats(view, words);
export const planOf = ({ times, ...input }) =>
  linkedSetPlan({ ...input, timeIds: times.map(({ id }) => id) });
export const splitOf = (view) => {
  const run = seats.readRun(view);
  const { choices, attendance, locks } = inputOf(view);
  return linked.splitOf(linked.linkedOf(run), choices, attendance, locks);
};
`;

export const todaysSeats = (): Promise<TodaysSeats> =>
  todaysCode(ENTRY) as Promise<TodaysSeats>;
