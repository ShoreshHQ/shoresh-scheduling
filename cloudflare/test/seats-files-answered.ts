/** A made-up final run as the page's door answers a download (`runDownload`), for the tests of the files. */
import { limitOf } from "../app/door/elective-core.ts";
import { replyTo } from "./engine.ts";
import type { SeatsOnThePage } from "./todays-seats.ts";
import type { filesNow } from "./todays-files.ts";

const OPEN = "ElectiveSeatsController.runDownload";
const nothing = (): Promise<never> => Promise.reject(new Error("unasked"));

export type Answered = ReturnType<
  Awaited<ReturnType<typeof filesNow>>["downloadOfSeed"]
>;

/** The run as the page's door answers a download: its view with what the core read of the choices. */
export async function answered(
  { withLinkedGiven, naming }: SeatsOnThePage,
  run: Answered,
  isSilent: boolean
): Promise<Answered["download"]> {
  const askCoreRaw = (ask: string): Promise<string> =>
    Promise.resolve(replyTo(ask));
  const { view } = run.download;
  const offerings = await Promise.all(
    view.offerings.map(async (one) => ({
      ...one,
      limit: (
        await limitOf(
          { askCoreRaw },
          { seats: one.seats, noSeatLimit: one.noLimit }
        )
      ).limit
    }))
  );
  const door = {
    ...Object.fromEntries(
      [
        "openRun",
        "assignSeats",
        "changeSeat",
        "finalizeRun",
        "startNewVersion"
      ].map((name) => [`ElectiveSeatsController.${name}`, nothing])
    ),
    [OPEN]: () =>
      Promise.resolve({ ...run.download, view: { ...view, offerings } })
  };
  const got = await naming(run.naming, () =>
    Promise.resolve(
      withLinkedGiven(door, isSilent ? nothing : askCoreRaw)[OPEN]?.({})
    )
  );
  return got as Answered["download"];
}
