/** The seats screen's engine, before and now, as one more request a test answers (seats-open-run.ts). */
import { apexCall } from "../app/door/shared/calls.ts";

const ask = apexCall("Engine.placeSeats") as (sent: object) => Promise<unknown>;
export const placeSeats = (input: object): Promise<unknown> => ask({ input });
