/**
 * The seats screen on the online page before its board was typed and now (`screens/seats/`), on made-up
 * runs of every kind (`rulebook/differential/boardCamps.js`): every field its drawing reads, every
 * sentence, every camper's panel, every elective opened and every file, the same. `SEAT_BOARDS` runs
 * (default 300; more on GitHub, skills/engine-proof), from `SEAT_BOARDS_FROM`; one run in five is read with no answer from the core.
 */
import assert from "node:assert/strict";
import { it } from "node:test";
import type { Door } from "../app/door/calls.ts";
import { limitOf } from "../app/door/elective-core.ts";
import { answerTo, replyTo } from "./engine.ts";
import {
  seatsBeforeTyped,
  seatsOnThePage,
  todaysSeats,
  type DrawnRun,
  type SeatsOnThePage,
  type Shown
} from "./todays-seats.ts";

const RUNS = Number(process.env["SEAT_BOARDS"] ?? 300);
const FROM = Number(process.env["SEAT_BOARDS_FROM"] ?? 1);

const OPEN = "ElectiveSeatsController.openRun";
const nothing = (): Promise<never> => Promise.reject(new Error("unasked"));
const others = Object.fromEntries(
  [
    "assignSeats",
    "changeSeat",
    "finalizeRun",
    "startNewVersion",
    "runDownload"
  ].map((name) => [`ElectiveSeatsController.${name}`, nothing])
);

/** The run as the page's door answers it. */
async function answered(
  { withLinkedGiven, naming, runViewOfSeed }: SeatsOnThePage,
  seed: number,
  isSilent: boolean
) {
  const askCoreRaw = (ask: string): Promise<string> =>
    Promise.resolve(replyTo(ask));
  const run = runViewOfSeed(seed);
  const offerings = await Promise.all(
    run.view.offerings.map(async (one) => ({
      ...one,
      limit: (
        await limitOf(
          { askCoreRaw },
          { seats: one.seats, noSeatLimit: one.noLimit }
        )
      ).limit
    }))
  );
  const door: Door = {
    ...others,
    [OPEN]: () => Promise.resolve({ ...run.view, offerings })
  };
  const view = await naming(run.naming, () =>
    Promise.resolve(
      withLinkedGiven(door, isSilent ? nothing : askCoreRaw)[OPEN]?.({})
    )
  );
  return { ...run, view: view as typeof run.view };
}

/** The same as today's board takes it: what was dropped is text there, as Salesforce keeps it. */
const asToday = (view: DrawnRun["view"]): object => ({
  ...view,
  dropped: view.dropped.length === 0 ? null : JSON.stringify(view.dropped)
});

/** Where two answers first part, by the way to it. */
function firstDifference(a: unknown, b: unknown, at = "shown"): string | null {
  if (Object.is(a, b)) {
    return null;
  }
  if (
    typeof a !== "object" ||
    typeof b !== "object" ||
    a === null ||
    b === null
  ) {
    return `${at}: ${JSON.stringify(a)} was, ${JSON.stringify(b)} is`;
  }
  const [was, is] = [a, b].map((one) => new Map(Object.entries(one)));
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const found = firstDifference(was?.get(key), is?.get(key), `${at}.${key}`);
    if (found !== null) {
      return found;
    }
  }
  return null;
}

/** What the runs came to, so that none of it passes by never being there. */
function reached({ problems, counter, offerings, campers, panels }: Shown) {
  const cells = offerings.flatMap((row) => row.cells);
  return [
    ...Object.entries(problems).flatMap(([kind, rows]) =>
      Array.isArray(rows) && rows.length > 0 ? [kind] : []
    ),
    ...counter.map(({ key }) => `counter ${key}`),
    ...counter.flatMap(({ key, rows }) =>
      key === "others" || key === "ranks"
        ? rows.map(({ text }) => text.replace(/^(No session|Day or).*/, "$1"))
        : []
    ),
    ...cells.flatMap(({ dots, offered, count }) => [
      ...(offered ? [] : [count > 0 ? "seats not offered" : "not offered"]),
      ...(offered && dots.length === 0 ? ["no dots"] : [])
    ]),
    ...campers.map(({ noBunk, name }) =>
      noBunk ? "no bunk" : name.endsWith(")") ? "a bunk told apart" : "a bunk"
    ),
    ...panels.map(({ none, unreadable }) =>
      unreadable ? "unreadable" : none ? "no choices" : "choices"
    )
  ];
}

it(`draws and says ${String(RUNS)} made-up runs as it did before, from ${String(FROM)}`, async (t) => {
  const [before, now, today] = await Promise.all([
    seatsBeforeTyped(),
    seatsOnThePage(),
    todaysSeats()
  ]);
  // The page notes each run the core gave no answer about.
  t.mock.method(console, "warn", () => undefined);
  const got = new Map<string, number>();
  for (let seed = FROM; seed < FROM + RUNS; seed += 1) {
    const isSilent = seed % 5 === 0;
    const { view, words, naming } = await answered(now, seed, isSilent);
    const was = before.shown(asToday(view), words, naming);
    const is = now.shown(view, words, naming);
    assert.equal(firstDifference(was, is), null, `run ${String(seed)}`);
    if (isSilent) {
      assert.equal(is.needsLook, true);
    } else {
      const js = today.shown(asToday(view), words, naming);
      assert.equal(firstDifference(js, is), null, `run ${String(seed)}, today`);
    }
    // ELECT-4.11: a cell's count is the core's own for that elective then.
    const { counted } = answerTo(
      JSON.stringify({
        call: "seatCounts",
        times: view.times,
        seated: view.seats.flatMap((seat) => {
          const camper = view.campers.find(({ id }) => id === seat.camperId);
          const isStray = is.problems.stray.some(
            (one) => one.seat.id === seat.id
          );
          return camper && !isStray
            ? [
                {
                  day: seat.day,
                  blockId: seat.blockId,
                  group: camper.groupId,
                  offering: seat.offeringId
                }
              ]
            : [];
        }),
        added: [],
        at: []
      })
    ) as { counted: { time: string; offering: string; count: number }[] };
    const counts = new Map(
      counted.map(({ time, offering, count }) => [`${time}|${offering}`, count])
    );
    for (const { key, offered, count } of is.offerings.flatMap(
      (row) => row.cells
    )) {
      assert.equal(offered ? count : 0, counts.get(key) ?? 0, `${key} counted`);
    }
    for (const what of new Set(reached(is))) {
      got.set(what, (got.get(what) ?? 0) + 1);
    }
  }
  t.diagnostic(
    [...got]
      .sort()
      .map(([what, n]) => `${what}: ${String(n)}`)
      .join(", ")
  );
  if (RUNS >= 300) {
    const never = [
      ...Object.keys(now.shown(now.runViewOfSeed(1).view).problems),
      ...[
        "unplaced",
        "dropped",
        "below",
        "over",
        "stray",
        "noSeats",
        "linked",
        "split",
        "uncovered",
        "nothing",
        "ranks",
        "others"
      ].map((key) => `counter ${key}`),
      "Second choice",
      "One of their choices",
      "Not one they chose",
      "Choices couldn't be read",
      "Linked choices couldn't be checked",
      "No session",
      "Day or",
      "seats not offered",
      "no dots",
      "a bunk told apart",
      "no bunk",
      "no choices",
      "unreadable"
    ].filter((what) => !got.has(what));
    assert.deepEqual(never, []);
  }
});
