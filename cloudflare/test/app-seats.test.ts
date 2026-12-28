/**
 * Seats assigned, moved, locked and unlocked on the app's page (app/door/seat-*.ts), asked as today's
 * screen asks, over the medium made-up camp. What is expected is what the Apex tests expect
 * (ElectiveSeatsTest, RootsSeats'), and the seats sent are the Rust core's.
 */
import assert from "node:assert/strict";
import { before, beforeEach, describe, it } from "node:test";
import { campWithTimes, type Camp } from "../app/camps.ts";
import type { CampInTab } from "../app/door/camp.ts";
import { limitOf } from "../app/door/elective-core.ts";
import {
  ask,
  doorOver,
  fileOf,
  hereIn,
  rootsSeats,
  tab,
  OPEN_SEASON,
  withElectivesOpen,
  refusedWith,
  openCamp
} from "./app-doors.ts";
import { answerTo, generated, replyTo } from "./engine.ts";
import type { RunGiven } from "../app/core/given.ts";
import {
  seatsOnThePage,
  todaysSeats,
  type AssignRequest,
  type DayNaming,
  type SeatIn,
  type TodaysSeats
} from "./todays-seats.ts";

const CAMP = withElectivesOpen(campWithTimes("medium"));
const SEASON = CAMP.season.id;
const SET = "a0K5g00000Chug1";
const RUN = `run-${SET}`;
const WEDNESDAY = "2026-07-08";
const THURSDAY = "2026-07-09";
const ARCHERY = "of1";
const DRAMA = "of2";
const NATURE = "of3";
const ROPES = "of4";

type Row = Readonly<Record<string, unknown>>;
interface SeatShown extends SeatIn {
  readonly id: string;
  readonly camperId: string;
  readonly locked: boolean;
  readonly byHand: boolean;
}
interface View extends Row {
  readonly revision: number;
  readonly seats: readonly SeatShown[];
  readonly times: readonly (Row & { readonly key: string })[];
}

let today: TodaysSeats;
let camp: CampInTab;
let storage: Storage;
const open = (
  askCore?: (request: string) => Promise<string>,
  file: Camp = CAMP
): void => {
  camp = openCamp(fileOf(file), storage, askCore);
};
const build = async (): Promise<void> => {
  const week = await hereIn(camp).opened("p2", "w2");
  const saved = await camp.records.save({
    ...generated(week, 1),
    season: SEASON
  });
  assert.ok("answer" in saved);
};
before(async () => {
  today = await todaysSeats();
});
beforeEach(async () => {
  storage = tab();
  open();
  await build();
});

const openRun = (): Promise<View> =>
  ask("ElectiveSeatsController.openRun", { runId: RUN }) as Promise<View>;
const send = (request: unknown): Promise<View> =>
  ask("ElectiveSeatsController.assignSeats", {
    request: typeof request === "string" ? request : JSON.stringify(request)
  }) as Promise<View>;
/** What the screen sends for a run: the seats the Rust core gives it. */
const planned = (view: View): AssignRequest =>
  today.requestOf(
    view,
    answerTo(
      JSON.stringify({ call: "assignSeats", input: today.inputOf(view) })
    ) as object
  );
const assign = async (): Promise<View> => send(planned(await openRun()));
const change = async (more: object): Promise<View> => {
  const { revision } = await openRun();
  return ask("ElectiveSeatsController.changeSeat", {
    request: JSON.stringify({
      runId: RUN,
      revision,
      camperId: "camper01",
      day: WEDNESDAY,
      blockId: "b2",
      ...more
    })
  }) as Promise<View>;
};
const seatOf = (view: View, camperId: string): SeatShown | undefined =>
  view.seats.find((one) => one.camperId === camperId);
/** The campers in one division's groups that week, in order. */
const campersIn = (...groups: string[]): string[] =>
  camp
    .kept("camperChoices")
    .filter(({ group }) => group !== null && groups.includes(group))
    .map(({ camper }) => camper)
    .sort();
const oneIn = (...groups: string[]): string => {
  const [first] = campersIn(...groups);
  assert.ok(first);
  return first;
};
const UPPER = ["g08", "g10"];
const sentSeat = (camperId: string, more: Partial<SeatIn> = {}): SeatIn => ({
  camperId,
  day: WEDNESDAY,
  blockId: "b2",
  offeringId: NATURE,
  linkedChoiceId: null,
  ...more
});
const request = (seats: readonly SeatIn[], more: object = {}): object => ({
  runId: RUN,
  revision: 1,
  seats,
  dropped: [],
  ...more
});
/** Refused in these words, and nothing kept. */
const refused = async (
  asked: () => Promise<unknown>,
  sentence: string
): Promise<void> => {
  const saves = camp.saves();
  await assert.rejects(asked(), refusedWith(sentence));
  assert.equal(camp.saves(), saves);
};
const run = () => {
  const found = camp.kept("electiveRuns").find(({ id }) => id === RUN);
  assert.ok(found);
  return found;
};
const keepRun = (more: object): void => {
  camp.keep([{ kind: "electiveRuns", id: RUN, row: { ...run(), ...more } }]);
};
/** Changes what a camper is to the run: their group that week, or whether they left. */
const changeCamper = (
  camper: string,
  { group, withdrawn }: { group?: string; withdrawn?: boolean }
): void => {
  camp.keep([
    ...(["campers", "camperChoices"] as const).flatMap((kind) =>
      camp.kept(kind).flatMap((row) => {
        const isTheirs =
          ("camper" in row ? row.camper : row.id) === camper &&
          (kind === "campers" ? withdrawn : group) !== undefined;
        const now = kind === "campers" ? { withdrawn } : { group };
        return isTheirs
          ? [{ kind, id: row.id, row: { ...row, ...now } as never }]
          : [];
      })
    )
  ]);
};
/** Changes rows of setup, as its screens do. */
const changeRow = (
  kind: "offerings" | "timeBlocks",
  id: string,
  more: object
): Promise<unknown> =>
  camp.changeSetup(
    (setup) => ({
      rows: [
        {
          do: "change",
          kind,
          row: { ...setup[kind].find((one) => one.id === id), ...more }
        } as never
      ]
    }),
    { of: OPEN_SEASON }
  );
const withWords = async (
  ...campWords: Camp["campWords"][number][]
): Promise<void> => {
  storage = tab();
  open(undefined, { ...CAMP, campWords: [...CAMP.campWords, ...campWords] });
  await build();
};
const CHANGED =
  "These seats have changed since you opened them. Reload the page to see them.";

describe("Assign seats", () => {
  it("seats everyone there is room for, as today's engine does, and keeps it", async () => {
    const opened = await openRun();
    const sent = planned(opened);
    assert.deepEqual(sent, today.planSeats(opened));
    const view = await send(sent);
    assert.deepEqual(
      [view.revision, view["assigned"], view["scheduleChanged"]],
      [2, true, false]
    );
    const shown = view.seats.map(
      ({ camperId, day, blockId, offeringId, linkedChoiceId }) => ({
        camperId,
        day,
        blockId,
        offeringId,
        linkedChoiceId
      })
    );
    const inOrder = (seats: readonly SeatIn[]): SeatIn[] =>
      [...seats].sort((a, b) =>
        String(a.camperId).localeCompare(String(b.camperId))
      );
    assert.deepEqual(inOrder(shown), inOrder(sent.seats));
    assert.ok(view.seats.every((one) => !one.locked && !one.byHand));
    // Lower Camp has twelve campers and Nature Walk's ten seats: two are left without.
    const lower = campersIn("g00", "g01", "g02", "g03");
    assert.equal(lower.length, 12);
    assert.equal(lower.filter((one) => seatOf(view, one)).length, 10);
    // Each in the group they are in that week.
    const groups = new Map(
      camp.kept("camperChoices").map(({ camper, group }) => [camper, group])
    );
    for (const { camper, group } of camp.kept("seats")) {
      assert.equal(group, groups.get(camper));
    }
    open();
    assert.deepEqual((await openRun()).seats, view.seats);
  });

  it("again writes only what differs, keeps every lock, and places an unlocked hand move again", async () => {
    const first = await assign();
    const [one, other] = campersIn(...UPPER);
    assert.ok(one && other);
    const elsewhere = (camper: string): string =>
      seatOf(first, camper)?.offeringId === ARCHERY ? NATURE : ARCHERY;
    await change({ camperId: one, offeringId: elsewhere(one) });
    await change({ camperId: other, offeringId: elsewhere(other) });
    const moved = await change({ camperId: other, locked: false });
    assert.deepEqual(
      [seatOf(moved, other)?.locked, seatOf(moved, other)?.byHand],
      [false, false]
    );
    const again = await assign();
    const locked = seatOf(again, one);
    assert.deepEqual(
      [locked?.offeringId, locked?.locked, locked?.byHand],
      [elsewhere(one), true, true]
    );
    // The same seats as were there are the same rows.
    const same = again.seats.filter(
      ({ camperId, offeringId }) =>
        seatOf(moved, camperId)?.offeringId === offeringId
    );
    assert.ok(same.length > 20);
    for (const { id, camperId } of same) {
      assert.equal(id, seatOf(moved, camperId)?.id);
    }
    // One changed is changed in place; one no longer sent is taken out.
    const seats = planned(again).seats.filter(
      ({ camperId }) => camperId !== other
    );
    const without = await send(request(seats, { revision: again.revision }));
    assert.equal(seatOf(without, other), undefined);
    assert.equal(without.seats.length, again.seats.length - 1);
  });

  it("changes a seat in place, and it is no longer by hand", async () => {
    const camper = oneIn(...UPPER);
    await send(request([sentSeat(camper)]));
    const [kept] = camp.kept("seats");
    assert.ok(kept);
    const { id } = kept;
    camp.keep([{ kind: "seats", id, row: { ...kept, byHand: true } }]);
    const view = await send(
      request([sentSeat(camper, { offeringId: ROPES })], {
        revision: 2
      })
    );
    assert.deepEqual(view.seats, [
      {
        ...seatOf(view, camper),
        id,
        offeringId: ROPES,
        byHand: false
      }
    ]);
  });

  it("puts a seat in the group its camper is in now, though the seat is the same", async () => {
    const camper = oneIn("g08");
    const sent = [sentSeat(camper)];
    await send(request(sent));
    changeCamper(camper, { group: "g10" });
    const [before] = camp.kept("seats");
    await send(request(sent, { revision: 2 }));
    assert.deepEqual(camp.kept("seats"), [{ ...before, group: "g10" }]);
  });

  it("takes out the seat of a camper who left, but is refused while it is locked", async () => {
    const [gone, stays] = campersIn(...UPPER);
    assert.ok(gone && stays);
    await change({ camperId: gone, offeringId: NATURE });
    changeCamper(gone, { withdrawn: true });
    const { revision } = await openRun();
    const only = request([sentSeat(stays)], { revision });
    await refused(
      () => send(only),
      "That camper is not in these seats. Reload the page."
    );
    // Said first, whatever else is wrong with what was sent.
    await refused(
      () => send(request([sentSeat(stays, { blockId: "b0" })], { revision })),
      "That camper is not in these seats. Reload the page."
    );
    const [locked] = camp.kept("seats");
    assert.ok(locked);
    camp.keep([
      { kind: "seats", id: locked.id, row: { ...locked, locked: false } }
    ]);
    const { seats } = await send(only);
    assert.deepEqual(
      seats.map(({ camperId }) => camperId),
      [stays]
    );
  });

  it("keeps what did not run, when it names a time and an activity of the run", async () => {
    const { times } = await openRun();
    const time = times[0]?.key;
    const activity = CAMP.offerings.find(({ id }) => id === ARCHERY)?.activity;
    const ran = { t: time, a: activity, h: 2, m: 4 };
    const view = await send(
      request([], {
        dropped: [
          ran,
          { ...ran, t: "another" },
          { ...ran, a: "another" },
          { ...ran, h: -1 },
          { ...ran, m: -1 },
          { ...ran, h: null },
          { ...ran, m: null },
          { ...ran, t: null }
        ]
      })
    );
    assert.deepEqual(view["dropped"], [ran]);
    const next = await send(request([], { revision: 2, dropped: null }));
    assert.deepEqual(next["dropped"], []);
    // Assigned, though nobody has a seat.
    assert.equal(next["assigned"], true);
  });

  it("that can't be read is refused", async () => {
    const NOT_SENT = "The seats could not be sent. Try again.";
    for (const sent of [
      "{not json",
      "null",
      "7",
      request([], { runId: null }),
      { runId: RUN, revision: 1, seats: null },
      request([sentSeat("camper01", { day: "Wednesday" })]),
      request([{ camperId: "camper01" } as SeatIn]),
      request([], { more: 1 })
    ]) {
      await refused(() => send(sent), NOT_SENT);
    }
    await refused(
      () => send(request([], { runId: "another" })),
      "These seats are no longer there. Reload the page."
    );
  });

  it("that the schedule, the offerings or the campers don't allow is refused, in today's words", async () => {
    const lower = oneIn("g00");
    const upper = oneIn(...UPPER);
    const NOT_IN = "That camper is not in these seats. Reload the page.";
    const NO_TIME =
      "A seat is at a time when that camper has no Chugim on the schedule. Reload the page.";
    const NOT_OFFERED =
      "A seat is in something not offered then. Reload the page.";
    for (const [seats, sentence] of [
      [[sentSeat("nobody")], NOT_IN],
      [[sentSeat(lower, { camperId: null })], NOT_IN],
      [[sentSeat(lower, { blockId: "b0" })], NO_TIME],
      [[sentSeat(lower, { day: THURSDAY })], NO_TIME],
      [[sentSeat(lower, { day: null })], NO_TIME],
      // Not confirmed; not open to Lower Camp; not one at all.
      [[sentSeat(upper, { offeringId: DRAMA })], NOT_OFFERED],
      [[sentSeat(lower, { offeringId: ARCHERY })], NOT_OFFERED],
      [[sentSeat(lower, { offeringId: null })], NOT_OFFERED],
      [
        [sentSeat(lower), sentSeat(lower)],
        "Two seats were sent for one camper at one time. Assign Again."
      ],
      // The first that is wrong is the one said.
      [[sentSeat(lower, { blockId: "b0" }), sentSeat("nobody")], NO_TIME]
    ] as const) {
      await refused(() => send(request(seats)), sentence);
    }
    await refused(() => send(request([], { revision: 7 })), CHANGED);
    await refused(() => send(request([], { revision: null })), CHANGED);
    assert.deepEqual(camp.kept("seats"), []);
  });

  it("is refused once final, in the camp's own words", async () => {
    await withWords({ term: "Seats", singular: "Spot", plural: "Spots" });
    keepRun({ status: "Final" });
    await refused(
      () => send(request([])),
      `"Chugim · Week 1" is final, so its Spots can't change. Choose Change Spots first.`
    );
    keepRun({ status: "Committed" });
    await refused(
      () => send(request([sentSeat("camper01", { blockId: "b0" })])),
      "A Spot is at a time when that camper has no Chugim on the schedule. Reload the page."
    );
  });

  it("may not fill more than the seats locks leave free", async () => {
    const upper = campersIn(...UPPER);
    const OVER = `"Ropes Course" has more campers than seats on Day 3, Period 3. Assign Again.`;
    const inRopes = (campers: readonly string[]): SeatIn[] =>
      campers.map((camper) => sentSeat(camper, { offeringId: ROPES }));
    const [first = "", second] = upper;
    assert.ok(upper.length > 7);
    await refused(() => send(request(inRopes(upper.slice(0, 7)))), OVER);
    // Two there by hand leave four of its six.
    await change({ camperId: first, offeringId: ROPES });
    await change({ camperId: second, offeringId: ROPES });
    const more = { revision: 3 };
    await refused(() => send(request(inRopes(upper.slice(2, 7)), more)), OVER);
    // A lock sent as it is stays, and isn't counted twice.
    const view = await send(request(inRopes(upper.slice(0, 6)), more));
    assert.equal(view.seats.length, 6);
    assert.equal(seatOf(view, first)?.locked, true);
    await refused(
      () => send(request([sentSeat(first)], { revision: 4 })),
      "A locked seat was changed. Reload the page and assign again."
    );
  });

  it("has no limit where the seats are blank, none, or ticked as no limit", async () => {
    const upper = campersIn(...UPPER);
    const all = request(
      upper.map((camper) => sentSeat(camper, { offeringId: ROPES }))
    );
    const ropes = (await camp.setup(SEASON)).offerings.find(
      ({ id }) => id === ROPES
    );
    let revision = 1;
    for (const more of [
      { seats: null },
      { seats: 0 },
      { seats: 1, noSeatLimit: true }
    ]) {
      await camp.changeSetup(
        () => ({
          rows: [
            {
              do: "change",
              kind: "offerings",
              row: { ...ropes, ...more }
            } as never
          ]
        }),
        { of: OPEN_SEASON }
      );
      const view = await send({ ...all, revision });
      assert.equal(view.seats.length, upper.length);
      ({ revision } = view);
    }
  });

  it("isn't saved in an archived season", async () => {
    await ask("SeasonArchive.archive", { seasonId: SEASON });
    const saves = camp.saves();
    for (const asked of [assign, () => change({ offeringId: NATURE })]) {
      await assert.rejects(asked(), (error) => {
        const { body } = error as { body?: { message: string } };
        assert.match(
          body?.message ?? "",
          /is archived, so it can't be changed/
        );
        return true;
      });
    }
    assert.equal(camp.saves(), saves);
  });

  it("isn't saved when the core can't be asked, or over a seat changed while it was", async () => {
    const view = await openRun();
    const sent = planned(view);
    open(() => Promise.reject(new Error("no core")));
    // Known not to be saved: never "can't tell whether".
    await refused(() => send(sent), "That didn't work. Try again.");
    let meanwhile: (() => void) | null = () => {
      keepRun({ revision: 2 });
    };
    open((asked) => {
      if (asked.includes("seatDifference")) {
        meanwhile?.();
        meanwhile = null;
      }
      return Promise.resolve(replyTo(asked));
    });
    await assert.rejects(send(sent), refusedWith(CHANGED));
    assert.deepEqual(camp.kept("seats"), []);
  });
});

/** Chugim twice, Wednesday and Thursday, for everyone, and Nature Walk both days as one. */
const twice = async (
  more: object = {},
  isThere: (date: string, group: string) => boolean = () => true
): Promise<string> => {
  const { days } = (await hereIn(camp).ofSchedule("generated-p2-w2")).schedule;
  const row = {
    id: "by-hand",
    program: "p2",
    week: "w2",
    status: "Draft",
    origin: "Manual",
    name: "By Hand",
    revision: 1,
    option: null,
    notes: null,
    days: days.map((day) => ({
      ...day,
      items: [{ kind: "E", id: SET, name: "Chugim" }],
      rows: day.rows.map((_, g) =>
        [WEDNESDAY, THURSDAY].includes(day.date) &&
        isThere(day.date, day.groups[g]?.id ?? "")
          ? ",,1,,,"
          : ",,,,,"
      )
    }))
  };
  camp.keep([{ kind: "schedules", id: row.id, row }]);
  keepRun({ schedule: row.id });
  camp.keep([
    {
      kind: "linkedChoices",
      id: "both",
      row: {
        id: "both",
        name: "Nature Walk Twice",
        electiveSet: SET,
        offering: NATURE,
        appliesTo: "All",
        sortOrder: 1,
        divisions: [],
        periods: ["Wednesday", "Thursday"].map((weekday) => ({
          weekday,
          timeBlock: "b2"
        })),
        ...more
      }
    }
  ]);
  return "both";
};
const camper = "camper01";
const part = (day: string, more: Partial<SeatIn> = {}): SeatIn =>
  sentSeat(camper, { day, linkedChoiceId: "both", ...more });

/** These campers ask for it, and nothing else. */
const asksForBoth = (campers: readonly string[], more: object = {}): void => {
  for (const row of camp.kept("camperChoices")) {
    if (campers.includes(row.camper)) {
      const choices = [
        {
          n: "Twice",
          a: "a8",
          l: "both",
          add: null,
          r: 1,
          k: "ranked",
          d: null,
          p: null
        }
      ];
      camp.keep([
        { kind: "camperChoices", id: row.id, row: { ...row, choices, ...more } }
      ]);
    }
  }
};
const nameOfCamper = (id: string): string =>
  camp.kept("campers").find((one) => one.id === id)?.name ?? "";
/** The seats screen as the page has it: its runs come with what the core says of their linked choices. */
const onThePage = async (
  askCore = (text: string) => Promise.resolve(replyTo(text))
) => {
  const { withLinkedGiven, naming, ...shows } = await seatsOnThePage();
  const door = withLinkedGiven(doorOver(camp), askCore);
  return {
    ...shows,
    door,
    /** Another run in this one's place, as the door would answer it. */
    again: async (run: object) =>
      (await withLinkedGiven(
        {
          ...doorOver(camp),
          "ElectiveSeatsController.openRun": () => Promise.resolve(run)
        },
        askCore
      )["ElectiveSeatsController.openRun"]?.({})) as View,
    openRun: (days: DayNaming | null = null) =>
      naming(
        days,
        async () =>
          (await door["ElectiveSeatsController.openRun"]?.({
            runId: RUN
          })) as View
      )
  };
};

describe("an elective's limit, asked of the core", () => {
  it("ELECT-4.1: leaves every seat free where no locked ones are named, and those beside them otherwise", async () => {
    const ropes = { seats: 6, noSeatLimit: false };
    assert.deepEqual(
      [await limitOf(camp, ropes), await limitOf(camp, ropes, 2)],
      [
        { limit: 6, free: 6 },
        { limit: 6, free: 4 }
      ]
    );
  });
});

describe("the board of a run opened over the door", () => {
  it("ELECT-4.1: takes 0 seats as not chosen yet, and No limit over a number typed before", async () => {
    const setTo: Readonly<Record<string, object>> = {
      [ARCHERY]: { seats: 0, noSeatLimit: false },
      [NATURE]: { seats: 9, noSeatLimit: true },
      [ROPES]: { seats: 6, noSeatLimit: false }
    };
    storage = tab();
    open(undefined, {
      ...CAMP,
      offerings: CAMP.offerings.map((one) => ({
        ...one,
        ...setTo[one.id],
        proposed: false
      }))
    });
    await build();
    const page = await onThePage();
    const view = await page.openRun();
    const limits = new Map(
      (
        view["offerings"] as readonly {
          readonly id: string;
          readonly limit: number | null;
        }[]
      ).map(({ id, limit }) => [id, limit])
    );
    assert.deepEqual(
      [ARCHERY, NATURE, ROPES].map((id) => limits.get(id)),
      [null, null, 6]
    );
    const { offerings, problems } = page.shown(view);
    const said = new Map(
      offerings.map(({ key, subs, cells }) => [
        key,
        [subs[0]?.text, new Set(cells.map(({ seats }) => seats))]
      ])
    );
    assert.deepEqual(
      [ARCHERY, NATURE, ROPES].map((id) => said.get(id)),
      [
        ["Choose seats", new Set([null])],
        ["No limit", new Set([null])],
        ["6 seats", new Set([6])]
      ]
    );
    assert.deepEqual(
      problems.noSeats.map(({ id }) => id),
      [ARCHERY]
    );
  });

  it("draws a dot for each of up to 40 seats, and none beyond", async () => {
    storage = tab();
    open(undefined, {
      ...CAMP,
      offerings: CAMP.offerings.map((one) => ({
        ...one,
        seats: one.id === ROPES ? 40 : 41,
        noSeatLimit: false,
        proposed: false
      }))
    });
    await build();
    const page = await onThePage();
    const { offerings } = page.shown(await page.openRun());
    const drawn = (id: string): Set<number> =>
      new Set(
        offerings
          .find(({ key }) => key === id)
          ?.cells.flatMap(({ offered, dots }) => (offered ? [dots.length] : []))
      );
    assert.deepEqual(
      [drawn(ROPES), drawn(NATURE)],
      [new Set([40]), new Set([0])]
    );
  });

  it("CORE-6.1: is never opened with what was dropped misread: the tab says its changes couldn't be read", async () => {
    const { times } = await openRun();
    const activity = CAMP.offerings.find(({ id }) => id === ARCHERY)?.activity;
    const ran = { t: times[0]?.key, a: activity, h: 2, m: 4 };
    await send(request([], { dropped: [ran] }));
    const key = storage.key(0) ?? "";
    const kept = storage.getItem(key) ?? "";
    const broken = kept.replace('"h":2,"m":4', '"h":"two","m":4');
    assert.notEqual(broken, kept);
    storage.setItem(key, broken);
    open();
    await camp.seasons();
    assert.equal(camp.howLost, "unread");
  });
});

describe("a linked choice's seats", () => {
  const MISMATCH =
    "A seat sent as part of a linked choice doesn't match it. Reload the page and assign again.";

  it("are kept whole, and moving one by hand takes that one out of it", async () => {
    await twice();
    const view = await send(request([part(WEDNESDAY), part(THURSDAY)]));
    assert.deepEqual(
      view.seats.map(({ day, linkedChoiceId }) => [day, linkedChoiceId]),
      [
        [WEDNESDAY, "both"],
        [THURSDAY, "both"]
      ]
    );
    const upper = oneIn(...UPPER);
    const own = { camperId: upper };
    await send(
      request([part(WEDNESDAY, own), part(THURSDAY, own)], { revision: 2 })
    );
    const moved = await change({ camperId: upper, offeringId: ARCHERY });
    assert.deepEqual(
      moved.seats.map(({ day, linkedChoiceId }) => [day, linkedChoiceId]),
      [
        [WEDNESDAY, null],
        [THURSDAY, "both"]
      ]
    );
  });

  it("a seat put back is part of its linked choice again, where that still has it (ELECT-5.16)", async () => {
    await twice();
    const upper = oneIn(...UPPER);
    const own = { camperId: upper };
    const row = camp.kept("camperChoices").find((one) => one.camper === upper);
    const { times } = await openRun();
    const time = times.find(({ groupIds }) =>
      (groupIds as unknown[]).includes(row?.group)
    );
    const divisionId = time?.["divisionId"];
    const before = await send(
      request([part(WEDNESDAY, own), part(THURSDAY, own)])
    );
    await change({ ...own, offeringId: ARCHERY });
    const putBack = {
      offeringId: NATURE,
      locked: false,
      byHand: false,
      linkedChoiceId: "both"
    };
    const undo = (more: object = {}): Promise<View> =>
      change({ ...own, putBack: { ...putBack, ...more } });
    await refused(() => undo({ linkedChoiceId: "gone" }), MISMATCH);
    for (const more of [
      { offering: ARCHERY },
      { appliesTo: "OnlyThese", divisions: ["div1"] },
      { appliesTo: "AllExcept", divisions: [divisionId] },
      { periods: [{ weekday: "Thursday", timeBlock: "b2" }] },
      { periods: [{ weekday: "Wednesday", timeBlock: "b1" }] }
    ]) {
      await twice(more);
      await refused(() => undo(), MISMATCH);
    }
    await twice({ appliesTo: "OnlyThese", divisions: [divisionId] });
    assert.deepEqual((await undo()).seats, before.seats);
  });

  it("are refused by halves, elsewhere than its own, or for a division it isn't for", async () => {
    await twice();
    const upper = oneIn(...UPPER);
    const away = { camperId: upper, offeringId: ARCHERY };
    for (const seats of [
      [part(WEDNESDAY)],
      [part(WEDNESDAY, away), part(THURSDAY, away)],
      [part(WEDNESDAY, { linkedChoiceId: "gone" })]
    ]) {
      await refused(() => send(request(seats)), MISMATCH);
    }
    const whole = request([part(WEDNESDAY), part(THURSDAY)]);
    await twice({ appliesTo: "AllExcept", divisions: ["div1"] });
    await refused(() => send(whole), MISMATCH);
    await twice({ appliesTo: "OnlyThese", divisions: ["div2"] });
    await refused(() => send(whole), MISMATCH);
    // A period it has that the run doesn't is left out, not refused.
    await twice({
      periods: [
        { weekday: "Wednesday", timeBlock: "b2" },
        { weekday: "Friday", timeBlock: "b2" }
      ]
    });
    assert.equal((await send(request([part(WEDNESDAY)]))).seats.length, 1);
  });

  it("are refused when only one half of a seated choice is sent, the other half not simply deleted", async () => {
    await twice();
    await send(request([part(WEDNESDAY), part(THURSDAY)]));
    await refused(
      () => send(request([part(WEDNESDAY)], { revision: 2 })),
      MISMATCH
    );
    assert.equal(camp.kept("seats").length, 2);
  });

  it("given whole to a camper in no group by one division's copy, aren't said to be split (ELECT-6.9)", async () => {
    // Everyone on Wednesday, one division alone on Thursday: a camper in no group takes the first
    // division's time each day, so Wednesday's copy is theirs whole, and Thursday is a choice like any.
    await twice(
      {},
      (date, group) => date === WEDNESDAY || UPPER.includes(group)
    );
    asksForBoth([camper], { group: null });
    const page = await onThePage();
    const opened = await page.openRun();
    const view = await send(planned(opened));
    assert.deepEqual(
      view.seats
        .filter(({ camperId }) => camperId === camper)
        .map(({ day, offeringId, linkedChoiceId }) => [
          day,
          offeringId,
          linkedChoiceId
        ]),
      [
        [WEDNESDAY, NATURE, "both"],
        [THURSDAY, NATURE, null]
      ]
    );
    assert.deepEqual(page.said(await page.openRun(), "split"), []);
  });

  it("and the choices are read by the core in every answer that holds a run, asked once each", async () => {
    const asked: string[] = [];
    const listen = (text: string): Promise<string> => {
      asked.push((JSON.parse(text) as { call: string }).call);
      return Promise.resolve(replyTo(text));
    };
    // A camp with no linked choice has choices all the same.
    const plain = await (await onThePage(listen)).openRun();
    const read = plain["linkedGiven"] as RunGiven["linkedGiven"];
    assert.ok(read?.campers.some(({ ranks }) => ranks.length > 0));
    assert.deepEqual(read?.linked, []);
    assert.deepEqual(asked.splice(0), ["linkedGiven"]);
    await twice();
    asksForBoth([camper]);
    const { door } = await onThePage(listen);
    const call = async (name: string, sent: Row): Promise<Row> =>
      (await door[`ElectiveSeatsController.${name}`]?.(sent)) as Row;
    const explained = (run: unknown): void => {
      const given = (run as Row)["linkedGiven"] as RunGiven["linkedGiven"];
      assert.deepEqual([given?.setAside, given?.split], [[], []]);
      assert.equal(
        given?.campers.find(({ id }) => id === camper)?.choices.length,
        1
      );
      assert.deepEqual(asked.splice(0), ["linkedGiven"]);
    };
    const opened = (await call("openRun", { runId: RUN })) as unknown as View;
    explained(opened);
    const assigned = await call("assignSeats", {
      request: JSON.stringify(planned(opened))
    });
    explained(assigned);
    const changed = await call("changeSeat", {
      request: JSON.stringify({
        runId: RUN,
        revision: assigned["revision"],
        camperId: "camper02",
        day: WEDNESDAY,
        blockId: "b2",
        locked: true
      })
    });
    // Still nobody who asked for it is without it.
    explained(changed);
    const final = await call("finalizeRun", {
      runId: RUN,
      revision: changed["revision"]
    });
    explained(final);
    explained((await call("runDownload", { runId: RUN }))["view"]);
    explained(await call("startNewVersion", { runId: RUN }));
  });

  it("unexplained by the core, still open, assign, lock, finalize and download, and the screen says so", async () => {
    await twice();
    asksForBoth([camper]);
    const isSaid = (
      { said }: Awaited<ReturnType<typeof onThePage>>,
      run: Row
    ) => {
      assert.equal(run["linkedGiven"], null);
      assert.deepEqual(said(run, "split"), []);
      assert.deepEqual(said(run, "others").at(-1), [
        "Linked choices couldn't be checked",
        ""
      ]);
    };
    // The core refuses, or never answers.
    const refusing = await onThePage(() =>
      Promise.resolve(JSON.stringify({ failure: { kind: "unexplained" } }))
    );
    isSaid(refusing, await refusing.openRun());
    const silent = await onThePage(() => Promise.reject(new Error("it broke")));
    const call = async (name: string, sent: Row): Promise<Row> =>
      (await silent.door[`ElectiveSeatsController.${name}`]?.(sent)) as Row;
    const opened = await silent.openRun();
    isSaid(silent, opened);
    const assigned = await call("assignSeats", {
      request: JSON.stringify(planned(opened))
    });
    isSaid(silent, assigned);
    const moved = await call("changeSeat", {
      request: JSON.stringify({
        runId: RUN,
        revision: assigned["revision"],
        camperId: camper,
        day: WEDNESDAY,
        blockId: "b2",
        locked: true
      })
    });
    isSaid(silent, moved);
    assert.equal(seatOf(moved as unknown as View, camper)?.locked, true);
    isSaid(
      silent,
      await call("finalizeRun", { runId: RUN, revision: moved["revision"] })
    );
    const { view } = await call("runDownload", { runId: RUN });
    isSaid(silent, view as Row);
  });

  it("are explained the same in the camp's own words as today's screen explains them", async () => {
    await twice();
    asksForBoth([camper]);
    await change({ camperId: camper, offeringId: NATURE });
    const words = [
      ["TimeBlock", "Perek", "Prakim"],
      ["Seats", "Makom", "Mekomot"],
      ["LinkedChoice", "Kesher", "Ksharim"]
    ].map(([term, singular, plural]) => ({
      term,
      singular,
      plural,
      isCustom: true
    }));
    const page = await onThePage();
    const run = await page.openRun();
    const said = page.said(run, "split", words);
    assert.match(said[0]?.[1] ?? "", /has a locked \S+ in one of its Prakim/i);
    assert.deepEqual(said, today.said(run, "split", words));
  });

  it("are placed by the core as the screen explains them", async () => {
    await twice();
    // Two ask for it: one can't have it whole, holding a lock on one of its days.
    const asks = [camper, "camper02"];
    asksForBoth(asks);
    await change({ camperId: "camper02", offeringId: NATURE });
    const opened = await openRun();
    const page = await onThePage();
    const said = page.said(await page.openRun(), "split");
    assert.deepEqual(said, [
      [
        nameOfCamper("camper02"),
        'Asked for "Nature Walk Twice" but has a locked seat in one of its time blocks'
      ]
    ]);
    assert.deepEqual(said, today.said(opened, "split"));
    const sent = planned(opened);
    assert.deepEqual(sent, today.planSeats(opened));
    const view = await send(sent);
    assert.deepEqual(
      asks.map((one) =>
        view.seats
          .filter(({ camperId }) => camperId === one)
          .map(({ linkedChoiceId }) => linkedChoiceId)
      ),
      [
        ["both", "both"],
        [null, null]
      ]
    );
  });
});

describe("what the campers chose", () => {
  const NAMED = { n: "Nature Walk", l: null, add: null, k: "ranked" as const };
  /** The first campers' choices, each written another way: a day and time block, half, neither, twice. */
  const choose = async (): Promise<void> => {
    const { offerings, times } = await openRun();
    const [archery, nature] = [ARCHERY, NATURE].map(
      (id) =>
        (offerings as readonly Row[]).find((one) => one["id"] === id)?.[
          "activityId"
        ]
    );
    assert.ok(archery !== undefined && nature !== undefined);
    const one = (more: object) => ({
      ...NAMED,
      a: nature,
      r: 1,
      d: null,
      p: null,
      ...more
    });
    const name = String(
      times.find((time) => time["blockId"] === "b2")?.["blockName"]
    );
    const ways: (readonly object[])[] = [
      [one({ d: "Wednesday", p: name }), one({ r: 3 }), one({ a: archery })],
      [one({ d: "Wed", p: name.toUpperCase(), k: "cell" })],
      [one({ d: "Day 3", p: name }), one({ d: "thursday", p: name, r: 2 })],
      [one({ d: "Wednesday" }), one({ p: name, a: archery, r: 2 })],
      [one({ d: "Sunday", p: name }), one({ d: "Wednesday", p: "Period 99" })],
      [one({ r: 2 }), one({ r: 1 }), one({ r: 2 })],
      [one({ k: "unordered", r: null }), one({ k: "unordered", a: archery })],
      [one({ l: "both" })],
      [one({ l: "both", d: "Thursday", p: name, r: 2 }), one({ a: archery })],
      [],
      [one({ a: null, add: "Pottery" })]
    ];
    camp.keep(
      camp.kept("camperChoices").map((row, i) => ({
        kind: "camperChoices" as const,
        id: row.id,
        row: {
          ...row,
          choices: (ways[i % ways.length] ?? []) as typeof row.choices
        }
      }))
    );
  };

  it("are shown as today's screen shows them, on every view and in every file, and seated the same", async () => {
    await twice({ appliesTo: "OnlyThese", divisions: ["div1"] });
    await choose();
    const page = await onThePage();
    const opened = await page.openRun();
    const sent = answerTo(
      JSON.stringify({ call: "assignSeats", input: page.inputOf(opened) })
    ) as object;
    assert.deepEqual(today.requestOf(opened, sent), today.planSeats(opened));
    await send(today.requestOf(opened, sent));
    await change({ camperId: camper, offeringId: NATURE, locked: true });
    const run = await page.openRun();
    const words = [
      { term: "TimeBlock", singular: "Perek", plural: "Prakim", isCustom: true }
    ];
    for (const naming of [null, { numbered: true, firstDay: 1 }]) {
      // The run is opened again as the days are now said, as the screen does.
      const now = await page.openRun(naming);
      const [here, todays] = [page, today].map(({ shown }) =>
        shown(now, words, naming)
      );
      assert.deepEqual(here, todays);
      const kinds = here?.problems as Record<string, readonly unknown[]>;
      for (const kind of ["unmatched", "uncovered"]) {
        assert.ok(kinds[kind]?.length, kind);
      }
    }
    assert.ok(run.seats.length > 0);
    // Not confirmed any more, what it is of can't be linked: the choice counts as its activity.
    const offerings = (run["offerings"] as readonly Row[]).map((one) =>
      one["id"] === NATURE ? { ...one, proposed: true } : one
    );
    const waiting = await page.again({ ...run, offerings });
    const [here, todays] = [page, today].map(({ shown }) => shown(waiting));
    assert.deepEqual(here, todays);
    assert.deepEqual(here?.problems["uncovered"], []);
  });

  it("not read by the core, are said not to be, and nothing is said of how anyone ranked their seat", async () => {
    await twice();
    await choose();
    await assign();
    const silent = await onThePage(() => Promise.reject(new Error("it broke")));
    const run = await silent.openRun();
    const [here, todays] = [silent, today].map(({ shown }) => shown(run));
    assert.ok(here && todays);
    const cells = here.campers
      .flatMap(({ rows }) => rows)
      .flatMap((row) => row.cells);
    assert.deepEqual([...new Set(cells.map(({ words }) => words ?? ""))], [""]);
    const said = silent.said(run, "others").map(([text]) => text);
    assert.ok(said.some((text) => text.includes("couldn't be read")));
    assert.equal(said.at(-1), "Linked choices couldn't be checked");
    // Where today's would count them, not a word.
    assert.ok(today.said(run, "ranks").length > 0);
    assert.deepEqual(silent.said(run, "ranks"), []);
    // Whoever nothing was written for is still said to have no choices; nobody else is.
    const wrote = (run["campers"] as readonly Row[]).map(
      (one) => one["choices"] !== "[]"
    );
    assert.ok(wrote.includes(true) && wrote.includes(false));
    assert.deepEqual(
      here.panels.map(({ none, unreadable }) => [none, unreadable]),
      wrote.map((is) => [!is, is])
    );
    const reported = here.report.flatMap(({ rows }) =>
      rows.map(([one]) => one)
    );
    assert.ok(reported.includes("Choices couldn't be read"));
    assert.ok(!reported.includes("Not one they chose"));
    const wroteOne = wrote.filter(Boolean).length;
    assert.deepEqual(
      here.report
        .find(({ name }) => name === "Summary")
        ?.rows.filter(([one]) => one === "Choices couldn't be read"),
      [["Choices couldn't be read", wroteOne]]
    );
    // Who chose an activity and is placed elsewhere isn't known, never nobody.
    assert.deepEqual(
      [here, todays].map(({ times }) => [
        ...new Set(times.flatMap((time) => (time ? [time.unread] : [])))
      ]),
      [["Choices couldn't be read"], [""]]
    );
    // Never a file of the campers without their choices.
    assert.equal(here.campersFile, "Choices couldn't be read.");
    assert.ok(Array.isArray(todays.campersFile));
    // Whether a seat can go back to its linked choice is the save's to say.
    const LINKED = "Nature Walk isn't linked the same way any more.";
    assert.ok(here.back.includes(null) && !here.back.includes(LINKED));
  });

  it("CORE-6.1: of a camper the core's answer leaves out couldn't be read, never none", async () => {
    await choose();
    const page = await onThePage();
    const run = await page.openRun();
    const given = run["linkedGiven"] as NonNullable<RunGiven["linkedGiven"]>;
    const gone = given.campers.find(({ read }) => read === "some")?.id;
    assert.ok(gone);
    const less = {
      ...run,
      linkedGiven: {
        ...given,
        campers: given.campers.filter(({ id }) => id !== gone)
      }
    };
    const at = (run["campers"] as readonly Row[]).findIndex(
      ({ id }) => id === gone
    );
    const [before, after] = [run, less].map((one) => page.shown(one).panels);
    assert.equal(before?.[at]?.unreadable, false);
    assert.deepEqual(
      [after?.[at]?.none, after?.[at]?.unreadable],
      [false, true]
    );
    assert.deepEqual(after?.toSpliced(at, 1), before.toSpliced(at, 1));
  });
});

describe("one seat by hand", () => {
  it("is moved and locked, a new one or the one there, then unlocked", async () => {
    const camper = oneIn(...UPPER);
    const made = await change({ camperId: camper, offeringId: ARCHERY });
    const seat = seatOf(made, camper);
    assert.deepEqual(seat, {
      id: seat?.id,
      camperId: camper,
      day: WEDNESDAY,
      blockId: "b2",
      offeringId: ARCHERY,
      linkedChoiceId: null,
      locked: true,
      byHand: true,
      activityName: null,
      locationName: null,
      groupName: null
    });
    assert.equal(made.revision, 2);
    await change({ camperId: camper, locked: false });
    const moved = await change({ camperId: camper, offeringId: ROPES });
    assert.deepEqual(moved.seats, [{ ...seat, offeringId: ROPES }]);
    const unlocked = await change({ camperId: camper, locked: false });
    assert.deepEqual(unlocked.seats, [
      { ...seat, offeringId: ROPES, locked: false, byHand: false }
    ]);
    // Locked as it is, it wasn't moved by hand.
    const locked = await change({ camperId: camper, locked: true });
    assert.deepEqual(
      [seatOf(locked, camper)?.locked, seatOf(locked, camper)?.byHand],
      [true, false]
    );
    open();
    assert.deepEqual((await openRun()).seats, locked.seats);
  });

  it("isn't moved while it is locked, and nothing changes (ELECT-5.2)", async () => {
    const camper = oneIn(...UPPER);
    const before = await change({ camperId: camper, offeringId: ARCHERY });
    await assert.rejects(
      () => change({ camperId: camper, offeringId: ROPES }),
      (error: { body?: { message?: string } }) => {
        assert.match(error.body?.message ?? "", /^Locked: .+ · .+ · .+$/);
        return true;
      }
    );
    const after = await openRun();
    assert.deepEqual(after.seats, before.seats);
    assert.equal(after.revision, before.revision);
  });

  it("is locked when its lock is sent with the offering they are already in", async () => {
    const camper = oneIn(...UPPER);
    await send(request([sentSeat(camper)]));
    const view = await change({
      camperId: camper,
      offeringId: NATURE,
      locked: true
    });
    // Not moved, so not by hand.
    assert.deepEqual(
      view.seats.map(({ offeringId, locked, byHand }) => [
        offeringId,
        locked,
        byHand
      ]),
      [[NATURE, true, false]]
    );
  });

  it("is the one on that day, when they have one on another", async () => {
    const camper = oneIn(...UPPER);
    await send(request([sentSeat(camper)]));
    const [seat] = camp.kept("seats");
    assert.ok(seat);
    // First in the run's order, at the same hour of the day before.
    const row = { ...seat, id: "day-before", date: "2026-07-07" };
    camp.keep([{ kind: "seats", id: row.id, row }]);
    await change({ camperId: camper, locked: true });
    assert.deepEqual(
      camp.kept("seats").flatMap(({ date, locked }) => (locked ? [date] : [])),
      [WEDNESDAY]
    );
  });

  it("is at a time block said by its name now", async () => {
    await changeRow("timeBlocks", "b2", { name: "Late Morning" });
    const { times } = await openRun();
    assert.deepEqual(
      [...new Set(times.map((one) => one["blockName"]))],
      ["Late Morning"]
    );
  });

  /** Undo and Redo: the seat as it was, or none. */
  const back = (camperId: string, seat?: Partial<SeatShown>) =>
    change({
      camperId,
      putBack: {
        offeringId: seat?.offeringId ?? null,
        locked: seat?.locked ?? false,
        byHand: seat?.byHand ?? false,
        linkedChoiceId: seat?.linkedChoiceId ?? null
      }
    });

  it("is put back as it was in one save, over its own lock, and made again (ELECT-5.16)", async () => {
    const camper = oneIn(...UPPER);
    const before = await send(request([sentSeat(camper)]));
    const moved = await change({ camperId: camper, offeringId: ARCHERY });
    const undone = await back(camper, seatOf(before, camper));
    assert.deepEqual(undone.seats, before.seats);
    assert.equal(undone.revision, moved.revision + 1);
    const redone = await back(camper, seatOf(moved, camper));
    assert.deepEqual(redone.seats, moved.seats);
    // It is kept that way.
    open();
    assert.deepEqual((await openRun()).seats, moved.seats);
  });

  it("is taken away again when they had none, and given again (ELECT-5.16)", async () => {
    const camper = oneIn(...UPPER);
    const placed = await change({ camperId: camper, offeringId: ARCHERY });
    assert.deepEqual((await back(camper)).seats, []);
    open();
    assert.deepEqual((await openRun()).seats, []);
    await refused(
      () => back(camper),
      "That seat is no longer there. Reload the page."
    );
    const again = seatOf(await back(camper, seatOf(placed, camper)), camper);
    assert.deepEqual(
      { ...again, id: "" },
      { ...seatOf(placed, camper), id: "" }
    );
  });

  it("gets its lock back as it was, by hand only while it is locked (ELECT-5.16)", async () => {
    const camper = oneIn(...UPPER);
    const moved = await change({ camperId: camper, offeringId: ARCHERY });
    await change({ camperId: camper, locked: false });
    const undone = await back(camper, seatOf(moved, camper));
    assert.deepEqual(undone.seats, moved.seats);
    // Held by its padlock alone, it isn't by hand after either.
    await change({ camperId: camper, locked: false });
    const padlocked = await change({ camperId: camper, locked: true });
    assert.equal(seatOf(padlocked, camper)?.byHand, false);
    await change({ camperId: camper, locked: false });
    const again = await back(camper, seatOf(padlocked, camper));
    assert.deepEqual(again.seats, padlocked.seats);
    const loose = await back(camper, { offeringId: ARCHERY, byHand: true });
    assert.equal(seatOf(loose, camper)?.byHand, false);
  });

  it("isn't put back once the seats changed, or where it isn't offered now (ELECT-5.16)", async () => {
    const camper = oneIn(...UPPER);
    const moved = await change({ camperId: camper, offeringId: ARCHERY });
    await refused(
      () =>
        change({
          camperId: camper,
          revision: moved.revision - 1,
          putBack: {
            offeringId: null,
            locked: false,
            byHand: false,
            linkedChoiceId: null
          }
        }),
      CHANGED
    );
    await refused(
      () => back(camper, { offeringId: "gone" }),
      "A seat is in something not offered then. Reload the page."
    );
    assert.deepEqual((await openRun()).seats, moved.seats);
  });

  it("may go over an offering's seats", async () => {
    const upper = campersIn(...UPPER).slice(0, 7);
    let view: View | undefined;
    for (const camperId of upper) {
      view = await change({ camperId, offeringId: ROPES });
    }
    assert.equal(
      view?.seats.filter(({ offeringId }) => offeringId === ROPES).length,
      7
    );
  });

  it("is refused in today's words", async () => {
    const GONE = "That seat is no longer there. Reload the page.";
    const NOT_SENT = "The change could not be sent. Try again.";
    await change({ offeringId: NATURE });
    for (const [more, sentence] of [
      [
        { offeringId: NATURE },
        "Pickle Moonbeam is already in Nature Walk then; nothing changed."
      ],
      [{}, GONE],
      [{ camperId: "camper02", locked: true }, GONE],
      [{ runId: null }, NOT_SENT],
      [{ camperId: null }, NOT_SENT],
      [{ day: null }, NOT_SENT],
      [{ blockId: null }, NOT_SENT],
      [{ day: "Wednesday" }, "The seats could not be sent. Try again."],
      [{ revision: 1, locked: false }, CHANGED],
      [
        { camperId: "nobody", locked: true },
        "That camper is not in these seats. Reload the page."
      ],
      [
        { offeringId: ARCHERY },
        "A seat is in something not offered then. Reload the page."
      ],
      [
        { offeringId: NATURE, blockId: "b0" },
        "A seat is at a time when that camper has no Chugim on the schedule. Reload the page."
      ]
    ] as const) {
      await refused(() => change(more), sentence);
    }
  });

  it("of a camper in no group is at the first time there", async () => {
    const row = camp
      .kept("camperChoices")
      .find((one) => one.camper === "camper01");
    assert.ok(row);
    camp.keep([
      { kind: "camperChoices", id: row.id, row: { ...row, group: null } }
    ]);
    // Lower Camp's, which has Nature Walk and not Archery.
    await refused(
      () => change({ offeringId: ARCHERY }),
      "A seat is in something not offered then. Reload the page."
    );
    const view = await change({ offeringId: NATURE });
    assert.equal(view.seats.length, 1);
  });
});

describe("Roots' elective seats", () => {
  interface RootsSeats extends Row {
    readonly seats: readonly Row[];
    readonly shortSeats: readonly Row[];
  }
  const roots = async (): Promise<RootsSeats> =>
    (await rootsSeats(hereIn(camp), await camp.setup(SEASON))) as RootsSeats;

  it("are the shown week's, each with the most campers it has at one time", async () => {
    storage = tab();
    open();
    const none = await roots();
    assert.deepEqual([none.seats, none.shortSeats], [[], []]);
    await build();
    const empty = await roots();
    assert.deepEqual(
      [
        empty["seatsSetId"],
        empty["seatsWeekId"],
        empty["seatsScheduleId"],
        empty["seatsRunId"]
      ],
      [SET, "w2", "generated-p2-w2", RUN]
    );
    const row = (name: string, seats: number, more: object = {}): object => ({
      name,
      seats,
      minimum: null,
      taken: 0,
      fewest: 0,
      ...more
    });
    // Drama isn't confirmed.
    assert.deepEqual(empty.seats, [
      row("Archery", 12),
      row("Nature Walk", 10),
      row("Ropes Course", 6)
    ]);
    // Two of Lower Camp and one of Upper at one hour: never three, as each division is its own time.
    const [one, two] = campersIn("g00", "g01");
    for (const camperId of [one, two, oneIn(...UPPER)]) {
      await change({ camperId, offeringId: NATURE });
    }
    assert.deepEqual(
      (await roots()).seats[1],
      row("Nature Walk", 10, { taken: 2, fewest: 1 })
    );
  });

  it("count nobody who left", async () => {
    const [one, two] = campersIn(...UPPER);
    assert.ok(one && two);
    for (const camperId of [one, two]) {
      await change({ camperId, offeringId: ROPES });
    }
    changeCamper(two, { withdrawn: true });
    assert.equal((await roots()).seats[2]?.["taken"], 1);
  });

  it("are the first four, and every short one, past the fourth too", async () => {
    // Drama, confirmed, is the fourth by name after Archery; Ropes Course is then last of five.
    await changeRow("offerings", DRAMA, { proposed: false });
    const another = CAMP.activities.find(
      ({ id, name }) =>
        name < "Ropes" &&
        !CAMP.offerings.some(({ activity }) => activity === id)
    );
    assert.ok(another);
    await camp.changeSetup(
      ({ offerings }) => ({
        rows: [
          {
            do: "add",
            kind: "offerings",
            row: { ...offerings[0], id: "fifth", activity: another.id }
          } as never
        ]
      }),
      { of: OPEN_SEASON }
    );
    await changeRow("offerings", ROPES, { minimumToRun: 2 });
    await change({ camperId: oneIn(...UPPER), offeringId: ROPES });
    const { seats, shortSeats } = await roots();
    assert.equal(seats.length, 4);
    assert.ok(seats.every(({ name }) => name !== "Ropes Course"));
    assert.deepEqual(
      shortSeats.map(({ name }) => name),
      ["Ropes Course"]
    );
  });

  it("say what is kept below its minimum, and only once someone is in it", async () => {
    await changeRow("offerings", ROPES, { minimumToRun: 2 });
    const short = async (): Promise<unknown[]> =>
      (await roots()).shortSeats.map(({ name }) => name);
    assert.deepEqual(await short(), []);
    const [one, two] = campersIn(...UPPER);
    await change({ camperId: one, offeringId: ROPES });
    assert.deepEqual(await short(), ["Ropes Course"]);
    await change({ camperId: two, offeringId: ROPES });
    assert.deepEqual(await short(), []);
  });

  it("are the run being worked on, not a final one, and never another week's", async () => {
    const again = {
      ...run(),
      id: "again",
      createdAt: "2030-01-01T00:00:00.000Z",
      status: "Final"
    };
    const keepAgain = (more: object = {}): void => {
      const row = { ...again, ...more };
      camp.keep([{ kind: "electiveRuns", id: row.id, row }]);
    };
    keepAgain();
    assert.equal((await roots())["seatsRunId"], RUN);
    // One being worked on of another set, or on another schedule of the week, isn't beside it.
    keepAgain({ electiveSet: "another" });
    assert.equal((await roots())["seatsRunId"], "again");
    const [built] = await hereIn(camp).schedules();
    assert.ok(built);
    camp.keep([
      {
        kind: "schedules",
        id: "published",
        row: {
          id: "published",
          program: built.program,
          week: built.week,
          status: "Published",
          origin: "Generated",
          name: null,
          revision: 1,
          option: 1,
          notes: null,
          days: built.days
        }
      }
    ]);
    keepAgain({ schedule: "published" });
    assert.equal((await roots())["seatsRunId"], "again");
    keepAgain();
    keepRun({ status: "Final" });
    assert.equal((await roots())["seatsRunId"], "again");
    keepAgain({ status: "Committed" });
    keepRun({ status: "Committed" });
    assert.equal((await roots())["seatsRunId"], "again");
    keepAgain({ week: "w1" });
    keepRun({ week: "w1" });
    assert.deepEqual((await roots()).seats, []);
  });
});

describe("a seat held beside a closed elective (ELECT-4.13)", () => {
  const closeActivityOf = (offering: string, id = "we-closed") => {
    const activity = CAMP.offerings.find(
      (one) => one.id === offering
    )?.activity;
    assert.ok(activity);
    return camp.changeSetup(
      () =>
        ({
          rows: [
            {
              do: "add",
              kind: "weekExceptions",
              row: {
                id,
                activity,
                location: null,
                group: null,
                fixedActivity: null,
                recurringActivity: null,
                week: "w2"
              }
            }
          ],
          beside: []
        }) as never,
      { of: OPEN_SEASON }
    );
  };
  const CLOSED_CHANGED =
    "What is closed that week has changed since you opened these seats. Reload the page and assign again.";

  it("moves a camper by hand whose lock is in something closed, as Assign seats such a camper again (ELECT-4.13)", async () => {
    const camper = oneIn(...UPPER);
    await change({ camperId: camper, offeringId: ARCHERY });
    // Open, the lock holds: a locked seat isn't moved until it is unlocked (ELECT-5.2).
    await assert.rejects(
      () => change({ camperId: camper, offeringId: ROPES }),
      (error: { body?: { message?: string } }) => {
        assert.match(error.body?.message ?? "", /^Locked: /);
        return true;
      }
    );
    await closeActivityOf(ARCHERY);
    const moved = await change({ camperId: camper, offeringId: ROPES });
    assert.deepEqual(
      [seatOf(moved, camper)?.offeringId, seatOf(moved, camper)?.locked],
      [ROPES, true]
    );
  });

  it("is kept as it is when its offering's seats were lowered since, and a new camper still never goes over", async () => {
    const [one, two, three] = campersIn(...UPPER);
    assert.ok(one && two && three);
    await send(
      request([
        sentSeat(one),
        sentSeat(two),
        sentSeat(three, { offeringId: ARCHERY })
      ])
    );
    await changeRow("offerings", NATURE, { seats: 1 });
    await closeActivityOf(ARCHERY);
    const view = await assign();
    assert.deepEqual(
      [seatOf(view, one)?.offeringId, seatOf(view, two)?.offeringId],
      [NATURE, NATURE],
      "the two held there stay, though it has one seat now"
    );
    assert.equal(
      view.seats.filter(
        ({ offeringId, day, camperId }) =>
          offeringId === NATURE &&
          day === WEDNESDAY &&
          campersIn(...UPPER).includes(camperId)
      ).length,
      2,
      "nobody new is put over its seats"
    );
    assert.equal(
      view.seats.filter(({ offeringId }) => offeringId === ARCHERY).length,
      0
    );
  });

  for (const how of ["moved by hand", "locked"] as const) {
    it(`is kept as it is when half of its linked choice is ${how}`, async () => {
      await twice();
      const [linked, other] = campersIn(...UPPER);
      assert.ok(linked && other);
      const own = { camperId: linked };
      await send(
        request([
          part(WEDNESDAY, own),
          part(THURSDAY, own),
          sentSeat(other, { offeringId: ROPES })
        ])
      );
      await change(
        how === "locked"
          ? { camperId: linked, day: THURSDAY, locked: true }
          : { camperId: linked, day: THURSDAY, offeringId: ARCHERY }
      );
      await closeActivityOf(ROPES);
      const view = await assign();
      const wednesday = view.seats.find(
        (seat) => seat.camperId === linked && seat.day === WEDNESDAY
      );
      assert.deepEqual(
        [wednesday?.offeringId, wednesday?.linkedChoiceId],
        [NATURE, "both"]
      );
      assert.equal(
        view.seats.filter(({ offeringId }) => offeringId === ROPES).length,
        0
      );
    });
  }

  it("is refused, nothing changed, when what is closed is not what the screen saw", async () => {
    const [one, two] = campersIn(...UPPER);
    assert.ok(one && two);
    await send(
      request([sentSeat(one, { offeringId: ARCHERY }), sentSeat(two)])
    );
    // A lock the screen counts, and so does not send.
    await change({ camperId: one, locked: true });
    const seen = planned(await openRun());
    await closeActivityOf(ARCHERY);
    await refused(() => send(seen), CLOSED_CHANGED);
    assert.equal(
      camp.kept("seats").find(({ camper }) => camper === one)?.locked,
      true,
      "the lock is still there"
    );
    // Read again, it is seated again, unlocked.
    const view = await assign();
    assert.notEqual(seatOf(view, one)?.offeringId, ARCHERY);
    // And opened again afterwards, what was closed then is not closed now.
    const later = planned(await openRun());
    await camp.changeSetup(
      () =>
        ({
          rows: [{ do: "delete", kind: "weekExceptions", id: "we-closed" }],
          beside: []
        }) as never,
      { of: OPEN_SEASON }
    );
    await refused(() => send(later), CLOSED_CHANGED);
  });
});
