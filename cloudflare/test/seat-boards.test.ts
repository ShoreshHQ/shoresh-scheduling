/**
 * The seats screen on the online page before its board was typed and now (`screens/seats/`), on made-up
 * runs of every kind (`rulebook/differential/boardCamps.js`): every field its drawing reads, every
 * sentence, every camper's panel, every elective opened and every file, the same; and what today's html draws of
 * it, in both views, is what the page draws. `SEAT_BOARDS` runs
 * (default 300; more on GitHub, skills/engine-proof), from `SEAT_BOARDS_FROM`; one run in five is read with no answer from the core.
 */
import assert from "node:assert/strict";
import { it } from "node:test";
import {
  linkedQuestion,
  seating,
  strayLocks,
  type AskedView
} from "../../screens/seats/asking.ts";
import { readRun, type RunView } from "../../screens/seats/reading.ts";
import type { Door } from "../app/door/shared/calls.ts";
import { limitOf } from "../app/door/elective-core.ts";
import { answerTo, replyTo } from "./engine.ts";
import {
  asToday,
  firstDifference,
  heard,
  opensAsItDid,
  opensNow,
  pageOf,
  type Opener
} from "./seats-open-run.ts";
import {
  seatsBeforeTyped,
  seatsOnThePage,
  todaysSeats,
  type DrawnRun,
  type SeatsOnThePage,
  type Shown
} from "./todays-seats.ts";
import { ALL_READ, withoutComing } from "./seats-coming-drawn.ts";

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

/** What the runs came to, so that none of it passes by never being there. */
function reached({
  problems,
  counter,
  offerings,
  campers,
  panels,
  back
}: Shown) {
  const cells = offerings.flatMap((row) => row.cells);
  return [
    ...Object.entries(problems).flatMap(([kind, rows]) =>
      Array.isArray(rows) && rows.length > 0 ? [kind] : []
    ),
    ...counter.map(({ key }) => `counter ${key}`),
    ...back.map((why) =>
      why === null ? "goes back" : (why as string).replace(/^.* isn't/, "isn't")
    ),
    ...counter.flatMap(({ key, rows }) =>
      key === "others" || key === "ranks"
        ? rows.map(({ text }) => text.replace(/^(No session|Day or).*/, "$1"))
        : []
    ),
    ...cells.flatMap(({ offered, count }) =>
      offered ? [] : [count > 0 ? "seats not offered" : "not offered"]
    ),
    ...campers.map(({ noBunk, name }) =>
      noBunk ? "no bunk" : name.endsWith(")") ? "a bunk told apart" : "a bunk"
    ),
    ...panels.map(({ none, unreadable }) =>
      unreadable ? "unreadable" : none ? "no choices" : "choices"
    )
  ];
}

/** What Assign Seats asks, sends and says it moved: as today's files have it, and as they are typed. */
function asksTheSame(before: SeatsOnThePage, view: RunView, seed: number) {
  const run: AskedView = {
    ...view,
    run: { id: "r1" },
    revision: seed,
    seats: view.seats.map((seat, i) => ({
      ...seat,
      linkedChoiceId: i % 3 === 0 ? "k1" : null
    }))
  };
  const was = before.asks(asToday(run), (input) =>
    answerTo(JSON.stringify({ call: "assignSeats", input }))
  );
  const { saved } = was.input;
  const matched = readRun(run);
  const asked = seating(matched, { saved });
  assert.deepEqual(asked.question, was.input, `asked ${String(seed)}`);
  assert.deepEqual(linkedQuestion(matched, { saved }), was.linked);
  assert.deepEqual(strayLocks(matched), was.stray);
  const { request, moved } = asked.answered(was.placed);
  assert.deepEqual(request, was.request, `sent ${String(seed)}`);
  assert.deepEqual(moved, was.moved, `moved ${String(seed)}`);
  return [
    ...(was.stray.length > 0 ? ["asked over a stray lock"] : []),
    ...moved.map(({ to }) => (to ? "moved" : "moved nowhere")),
    ...(request.dropped.length > 0 ? ["sent as dropped"] : [])
  ];
}

const pair = <T>([a, b]: readonly T[]): readonly [
  T | undefined,
  T | undefined
] => [a, b];
/** What a run is drawn as in both views, with a camper's panel open, and what a press on a cell opens. */
async function drawnBy(
  by: Opener,
  { view, words, naming }: DrawnRun,
  seed: number
): Promise<readonly unknown[]> {
  by.names(naming);
  try {
    const visit = by.visit(words);
    const { screen, requests } = visit;
    const run = {
      id: "r1",
      setId: "e1",
      weekId: "w1",
      scheduleId: "s1",
      name: "Seats",
      revision: 1,
      createdAt: "2027-07-01T12:00:00.000Z",
      status: seed % 4 === 1 ? "Final" : "Committed",
      finalizedAt: "2027-07-02T12:00:00.000Z",
      finalizedBy: null
    };
    screen["readOnly"] = seed % 7 === 1;
    screen.setup = {
      season: { Id: "se1", Name: "Summer" },
      weeks: [{ Id: "w1", Name: "Week 1" }],
      programs: [],
      schedules: [{ Id: "s1", Week__c: "w1", Status__c: "Published" }],
      electives: { sets: [{ Id: "e1", Name: "Chugim" }] }
    };
    requests[0]?.resolve({ runs: [run] });
    await heard();
    requests[1]?.resolve({
      ...view,
      // The set is on no schedule of the week's.
      ...(seed % 11 === 2 && { times: [], seats: [], linkedGiven: null }),
      run,
      assigned: true,
      scheduleChanged: false,
      save: null
    });
    await heard();
    const offering = visit.drawn()["board"];
    screen.showView("camper");
    const camper = visit.drawn()["board"];
    const panels = view.campers.slice(0, 3).map(({ id }) => {
      visit.presses(["camper", id]);
      const open = visit.drawn()["board"];
      visit.presses(["close", id, true]);
      const { openAsked, focusAfter } = visit.drawn();
      return [open, openAsked, focusAfter];
    });
    screen.showView("offering");
    visit.drawn();
    const opened = view.times.flatMap(({ key }) =>
      view.offerings.slice(0, 2).map(({ id }) => {
        const isOpened = visit.presses(["cell", `${key}|${id}`]);
        return [isOpened, visit.drawn()["openCell"]];
      })
    );
    return [offering, camper, panels, opened];
  } finally {
    by.names(null);
  }
}
/** What there is to look at, in the drawings themselves. */
const LOOKS = [
  "Dropped",
  "Not offered",
  "dot dot_on",
  // Said in a cell's name, since no dot or title draws them (CORE-6.14).
  ", below its minimum",
  ", over its ",
  "time-groups",
  "no-times",
  "c-lock",
  "c-asked-for",
  "Unlock",
  '"dots","aria-hidden":"true"},"has":{},"holds":[]'
];
const looksOf = (drawn: unknown): readonly string[] => {
  const all = JSON.stringify(drawn);
  return LOOKS.filter((look) => all.includes(look));
};

it(`draws and says ${String(RUNS)} made-up runs as it did before, from ${String(FROM)}`, async (t) => {
  Object.assign(globalThis, { document: pageOf() });
  const [before, now, today, asItDid, asNow] = await Promise.all([
    seatsBeforeTyped(),
    seatsOnThePage(),
    todaysSeats(),
    opensAsItDid(),
    opensNow()
  ]);
  // The page notes each run the core gave no answer about.
  t.mock.method(console, "warn", () => undefined);
  const got = new Map<string, number>();
  for (let seed = FROM; seed < FROM + RUNS; seed += 1) {
    const isSilent = seed % 5 === 0;
    const { view, words, naming } = await answered(now, seed, isSilent);
    const was = before.shown(asToday(view), words, naming);
    const is = now.shown(view, words, naming);
    assert.equal(
      firstDifference(was, withoutComing(is, ALL_READ)),
      null,
      `run ${String(seed)}`
    );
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
    const drawn = await Promise.all(
      [asItDid, asNow].map((by) => drawnBy(by, { view, words, naming }, seed))
    );
    assert.equal(
      firstDifference(pair(drawn)[0], withoutComing(pair(drawn)[1], ALL_READ)),
      null,
      `drawn ${String(seed)}`
    );
    const asks = asksTheSame(before, view, seed);
    for (const what of new Set([
      ...reached(is),
      ...looksOf(drawn[1]),
      ...asks
    ])) {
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
      ...LOOKS,
      ...[
        "asked over a stray lock",
        "moved",
        "moved nowhere",
        "sent as dropped"
      ],
      "goes back",
      "isn't offered then any more.",
      "isn't linked the same way any more.",
      "a bunk told apart",
      "no bunk",
      "no choices",
      "unreadable"
    ].filter((what) => !got.has(what));
    assert.deepEqual(never, []);
  }
});
