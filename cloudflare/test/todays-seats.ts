/** Today's own seat code, as its screen and its engine have it (lwc/electiveSeats, lwc/electiveEngine): for tests. */
import type { LinkedGiven } from "../app/core/given.ts";
import type { withLinkedGiven } from "../app/core/linked-given.ts";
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
export interface TodaysSeats {
  /** What the screen gives its engine for a run as it was opened, and what it then sends. */
  readonly inputOf: (view: object) => EngineInput;
  readonly requestOf: (view: object, placed: object) => AssignRequest;
  /** Today's whole answer to Assign seats, by its own engine. */
  readonly planSeats: (view: object) => AssignRequest;
  readonly assignSeats: (input: object) => Placed;
  /** What today's engine says became of the linked choices, from the same input. */
  readonly linkedGiven: (input: object) => LinkedGiven;
  /** One section of what the seats screen's counter says ("split", "others"), in the camp's words. */
  readonly said: (
    view: object,
    section: string,
    terms?: readonly object[]
  ) => readonly (readonly [string, string])[];
}
/** The seats screen as the app's page has it: what it says of linked choices comes with the run, from the core. */
export interface SeatsOnThePage extends Pick<TodaysSeats, "said"> {
  readonly withLinkedGiven: typeof withLinkedGiven;
}

const SAID = `
export const said = (view, section, terms = []) => {
  const words = buildTerms(terms);
  return problemSections(buildBoard(reading.readRun(view), words), words)
    .filter(({ key }) => key === section)
    .flatMap(({ rows }) => rows.map(({ text, aside }) => [text, aside]));
};
`;
const ENTRY = `
export { assignSeats, linkedGiven } from "c/electiveEngine";
import { buildTerms } from "c/terms";
import * as asking from "${LWC}/electiveSeats/asking.js";
import { buildBoard, problemSections } from "${LWC}/electiveSeats/board.js";
import * as reading from "${LWC}/electiveSeats/reading.js";
const words = buildTerms([]);
export const inputOf = (view) => asking.engineInput(reading.readRun(view), words).input;
export const requestOf = (view, placed) => asking.assignRequest(reading.readRun(view), placed);
export const planSeats = (view) => asking.planSeats(view, words);
${SAID}`;
const ON_THE_PAGE = `
import { buildTerms } from "c/terms";
import { buildBoard, problemSections } from "${LWC}/electiveSeats/board.js";
import * as reading from "${LWC}/electiveSeats/reading.js";
export { withLinkedGiven } from "${LWC}/../../../../cloudflare/app/core/linked-given.ts";
${SAID}`;

export const todaysSeats = (): Promise<TodaysSeats> =>
  todaysCode(ENTRY) as Promise<TodaysSeats>;
export const seatsOnThePage = (): Promise<SeatsOnThePage> =>
  todaysCode(ON_THE_PAGE, true) as Promise<SeatsOnThePage>;
