/**
 * An AI on a camp's own Shoresh, through the connector's front door: every action's cases, held to what each
 * must keep (ai-shared.ts); what the connector is never to send; no answer, and what can't be explained; two
 * people at once; and any actions in any order.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isDeepStrictEqual } from "node:util";
import {
  marksIn,
  saysByHand,
  saysLocked,
  slotsIn
} from "../../screens/records/slots.ts";
import { campWithTimes } from "../app/camps.ts";
import type { Shelf } from "../app/door/shared/shelf.ts";
import { openedCamp, theyPut } from "./ai-camps.ts";
import { CASES } from "./ai-cases.ts";
import { aiOn, type Ai } from "./ai-door.ts";
import { different, heldIn } from "./ai-kept.ts";
import { checks, everyActionHasACase, jsonIn } from "./ai-shared.ts";
import { ask, fileOf } from "./app-doors.ts";

const { NO_REPLY, thrown } = await import("../app/door/shared/errors.ts");
const { NOT_TOLD } = await import("../app/ai/answer.ts");
const { placeOver } = await import("../app/ai/place.ts");

const WEEK = { week: "Week 1" };
const [GENERATED, MANUAL] = ["Generated Schedule", "Manual Build"] as const;
const ON_MANUAL = { ...WEEK, schedule: MANUAL };
const PUT_ARCHERY = {
  group: "Badgers",
  day: "Day 1",
  time: "Period 1",
  was: "Open",
  activity: "Archery"
};
const ABOUT = { week: "Week 1", program: "Day Camp", screen: MANUAL };

/** What a clear of that cell leaves different, its version aside. */
const CLEARED = `${PUT_ARCHERY.group} · ${PUT_ARCHERY.day} · ${PUT_ARCHERY.time}: ${PUT_ARCHERY.activity} → Open`;
const ITS_VERSION = `Version "Before Clear ${PUT_ARCHERY.day}"`;

describe("what an AI asks of a camp kept online", () => {
  for (const [name, run] of checks(CASES)) it(name, run);
  it(
    "every action answered has a case, and every change one done and one the camp refuses",
    everyActionHasACase
  );
});

async function readDraft(ai: Ai) {
  const { said } = await ai.does("read_week_draft", {
    ...WEEK,
    schedule: GENERATED
  });
  return jsonIn(said) as unknown as {
    readonly seen: string;
    readonly rows: readonly (readonly string[])[];
  };
}

describe("what a case is told is different", () => {
  it("two versions with one name are both seen, and what is kept beside each", async () => {
    const ai = await openedCamp();
    const { camp } = ai.camps;
    for (let times = 0; times < 2; times += 1) {
      await ai.does("change_schedule_cell", { ...ON_MANUAL, ...PUT_ARCHERY });
      await ai.does("clear_day", { ...ON_MANUAL, day: "Day 1" }, () => "yes");
    }
    const ids = camp
      .kept("schedules")
      .filter(({ name }) => name === "Before Clear Day 1")
      .map(({ id }) => id);
    assert.equal(ids.length, 2);
    for (const [nth, id] of ids.entries()) {
      const before = await heldIn(camp, ABOUT);
      camp.keep([{ kind: "scheduleFacts", id, row: null }]);
      assert.deepEqual(different(before, await heldIn(camp, ABOUT)), [
        `Version "Before Clear Day 1"${nth === 0 ? "" : " #2"} · scheduleFacts: AutoSaved → none`
      ]);
    }
  });
});

describe("two people at once, at each moment of a clear", () => {
  /** What someone else does once the person said Yes, at the nth time the clear waits; and what was there. */
  const clearing = async (theirs: (ai: Ai) => Promise<void>, nth: number) => {
    const ai = await openedCamp();
    await ai.does("change_schedule_cell", { ...ON_MANUAL, ...PUT_ARCHERY });
    const before = await heldIn(ai.camps.camp, ABOUT);
    let waits = -1;
    const heard = await ai.does(
      "clear_day",
      { ...ON_MANUAL, day: "Day 1" },
      () => {
        ai.meanwhile = async () => {
          waits += 1;
          if (waits === nth) {
            await theirs(ai);
          }
        };
        return "yes";
      }
    );
    const undo = ai.answers.at(-1)?.body["undo"] as
      { version?: string } | undefined;
    const changed = different(before, await heldIn(ai.camps.camp, ABOUT));
    return { ai, heard, undo, changed, isOver: waits < nth };
  };
  const atEach = async (
    theirs: (ai: Ai) => Promise<void>,
    check: (came: Awaited<ReturnType<typeof clearing>>) => void
  ): Promise<void> => {
    for (let nth = 0; ; nth += 1) {
      const came = await clearing(theirs, nth);
      if (came.isOver) {
        assert.ok(nth > 2, "it waits at several places");
        return;
      }
      check(came);
    }
  };

  it("someone else clears the same cell: no version is said to be kept that isn't", async () => {
    await atEach(
      (ai) => theyPut(ai, MANUAL, ["Badgers", "Day 1", "Period 1"], "Open"),
      ({ ai, heard, undo, changed }) => {
        assert.equal(heard.isRefused, true, heard.said);
        assert.equal(ai.answers.at(-1)?.status, 409);
        assert.equal(undo, undefined);
        // Nor is it asked about as if there were still something to clear.
        assert.equal(ai.answers.at(-1)?.body["preview"], undefined, heard.said);
        assert.deepEqual(changed, [CLEARED]);
      }
    );
  });

  it("another AI clears it too: one of them did, and its version is the week as it was", async () => {
    await atEach(
      async (ai) => {
        const { meanwhile } = ai;
        ai.meanwhile = () => Promise.resolve();
        const other = await ai.does(
          "clear_day",
          { ...ON_MANUAL, day: "Day 1" },
          () => "yes"
        );
        assert.equal(other.isRefused, false, other.said);
        ai.meanwhile = meanwhile;
      },
      ({ heard, changed }) => {
        assert.equal(heard.isRefused, true, heard.said);
        assert.deepEqual(changed.sort(), [
          CLEARED,
          `${ITS_VERSION} · scheduleFacts: none → AutoSaved`,
          `${ITS_VERSION}: none → Manual Build as it was`
        ]);
      }
    );
  });

  it("someone changes another day: theirs stays, and the question is asked again", async () => {
    await atEach(
      (ai) => theyPut(ai, MANUAL, ["Acorns", "Day 2", "Period 1"], "Music"),
      ({ heard, changed }) => {
        assert.equal(heard.isRefused, true, heard.said);
        assert.deepEqual(changed, ["Acorns · Day 2 · Period 1: Open → Music"]);
      }
    );
  });

  it("the clear and the version it keeps are one save", async () => {
    const ai = await openedCamp();
    await ai.does("change_schedule_cell", { ...ON_MANUAL, ...PUT_ARCHERY });
    const before = ai.camps.camp.saves();
    await ai.does("clear_day", { ...ON_MANUAL, day: "Day 1" }, () => {
      assert.equal(ai.camps.camp.saves(), before, "asked, and nothing done");
      return "yes";
    });
    assert.equal(ai.camps.camp.saves(), before + 1);
  });
});

describe("no answer, and what can't be explained (API-1.126, API-1.177)", () => {
  const file = fileOf(campWithTimes("medium"));
  const shelf = (keep: Shelf["keep"]): Shelf => ({
    had: null,
    isLost: false,
    isForgetful: true,
    started: 0,
    keep,
    clear: () => Promise.resolve()
  });

  it("a camp that doesn't come is no answer, and nothing was changed by a read", async () => {
    const { said, isRefused } = await aiOn(
      "data:application/json,nothing"
    ).does("list_seasons");
    assert.equal(isRefused, true);
    assert.match(said, /Nothing was changed/);
    assert.doesNotMatch(said, /can't tell/);
  });

  it("a change whose save got no reply: nobody can tell whether it was done", async () => {
    let isLost = false;
    const ai = aiOn(
      file,
      shelf(() =>
        isLost
          ? Promise.reject(NO_REPLY as unknown as Error)
          : Promise.resolve()
      )
    );
    await ask("ManualBuildController.startBlankWeek", {
      programId: "p2",
      weekId: "w2"
    });
    isLost = true;
    const { said, isRefused } = await ai.does("change_schedule_cell", {
      ...ON_MANUAL,
      ...PUT_ARCHERY
    });
    assert.equal(isRefused, true);
    assert.match(said, /can't tell whether/);
    assert.equal(ai.answers.at(-1), null);
  });

  it("a save the browser says it didn't keep is known not to be done", async () => {
    let isFull = false;
    const ai = aiOn(
      file,
      shelf(() =>
        isFull
          ? Promise.reject(new Error("full of secrets"))
          : Promise.resolve()
      )
    );
    await ask("ManualBuildController.startBlankWeek", {
      programId: "p2",
      weekId: "w2"
    });
    isFull = true;
    await ai.does("change_schedule_cell", { ...ON_MANUAL, ...PUT_ARCHERY });
    assert.equal(ai.answers.at(-1)?.status, 400);
  });

  /** A camp whose storage says someone saved first, as often as `times` once its week is begun. */
  const savedFirst = async (times: number) => {
    let left = 0;
    const ai = aiOn(
      file,
      shelf(() => {
        left -= 1;
        return left >= 0
          ? Promise.reject(
              thrown({
                kind: "changedSince",
                problem: { says: "changedSince" }
              }) as unknown as Error
            )
          : Promise.resolve();
      })
    );
    await ask("ManualBuildController.startBlankWeek", {
      programId: "p2",
      weekId: "w2"
    });
    left = times;
    return ai;
  };
  const putArchery = (ai: Ai) =>
    ai.does("change_schedule_cell", { ...ON_MANUAL, ...PUT_ARCHERY });

  it("storage that says someone saved first: started again on the latest, theirs kept too", async () => {
    const ai = await savedFirst(1);
    const before = await heldIn(ai.camps.camp, ABOUT);
    let copies = 0;
    ai.fetching = async () => {
      copies += 1;
      if (copies === 2) {
        await theyPut(ai, MANUAL, ["Badgers", "Day 2", "Period 3"], "Music");
      }
    };
    const { said, isRefused } = await putArchery(ai);
    assert.equal(isRefused, false, said);
    assert.equal(copies, 2);
    assert.deepEqual(
      different(before, await heldIn(ai.camps.camp, ABOUT)).sort(),
      [
        "Badgers · Day 1 · Period 1: Open → Archery",
        "Badgers · Day 2 · Period 3: Open → Music"
      ]
    );
  });

  it("storage that says so each time: someone else changed it, and nothing is kept", async () => {
    const ai = await savedFirst(2);
    const before = await heldIn(ai.camps.camp, ABOUT);
    const { said } = await putArchery(ai);
    assert.equal(ai.answers.at(-1)?.status, 409, said);
    assert.match(said, /Someone else changed/);
    assert.deepEqual(different(before, await heldIn(ai.camps.camp, ABOUT)), []);
  });

  it("a mistake of ours is 500 in Shoresh's words, its own never said", async (t) => {
    const ai = await openedCamp();
    t.mock.method(console, "error", () => undefined);
    ai.meanwhile = () =>
      Promise.reject(new TypeError("undefined is not a cell"));
    const { said, isRefused } = await ai.does("change_schedule_cell", {
      ...ON_MANUAL,
      ...PUT_ARCHERY
    });
    assert.equal(isRefused, true);
    assert.equal(ai.answers.at(-1)?.status, 500);
    assert.ok(said.startsWith(NOT_TOLD), said);
    assert.doesNotMatch(said, /undefined/);
  });

  for (const schedule of [GENERATED, MANUAL]) {
    it(`${schedule}: whichever read of a change fails, after its save too, it isn't done and nothing is kept`, async (t) => {
      t.mock.method(console, "error", () => undefined);
      /** The change, with its nth read failing; whether it came to that many. */
      const failing = async (nth: number): Promise<boolean> => {
        const ai = await openedCamp();
        const seen =
          schedule === GENERATED ? { seen: (await readDraft(ai)).seen } : {};
        const before = ai.camps.camp.saves();
        let reads = 0;
        ai.meanwhile = (isKept) => {
          reads += isKept ? 0 : 1;
          return !isKept && reads === nth
            ? Promise.reject(new TypeError("undefined is not a week"))
            : Promise.resolve();
        };
        const { said } = await ai.does("change_schedule_cell", {
          ...WEEK,
          schedule,
          ...seen,
          ...PUT_ARCHERY
        });
        const isOver = reads < nth;
        const last = ai.answers.at(-1);
        assert.equal(
          last?.status,
          isOver ? 200 : 500,
          `${String(nth)}: ${said}`
        );
        assert.equal(ai.camps.camp.saves() > before, isOver);
        assert.doesNotMatch(said, /undefined/);
        return !isOver;
      };
      let nth = 1;
      while (await failing(nth)) {
        nth += 1;
      }
      assert.ok(nth > 2, "its save is read back");
    });
  }
});

describe("what the connector is never to send is refused by the camp too", () => {
  const sending = async (
    run: object,
    more: object = {},
    before: (ai: Ai) => Promise<void> = () => Promise.resolve()
  ) => {
    const ai = await openedCamp();
    await before(ai);
    const { seen } = await readDraft(ai);
    const kept = ai.camps.camp.saves();
    const got = await placeOver(() => Promise.resolve(ai.camps)).ask({
      api: "schedule_cell",
      method: "POST",
      fields: {
        ...WEEK,
        schedule: GENERATED,
        change: "A change",
        revision: seen,
        runs: [
          {
            day: "2026-07-06",
            groupId: "g00",
            firstBlockId: "b1",
            blockIds: ["b1"],
            before: ["A:a0"],
            after: ["A:a1"],
            ...run
          }
        ],
        ...more
      }
    });
    assert.ok(got.kind === "answered");
    const body = JSON.parse(got.body) as {
      message: string;
      undo?: { marks_found?: object[] };
    };
    return { body, status: got.status, isKept: ai.camps.camp.saves() > kept };
  };

  it("a run over a locked cell, whatever locks it says it saw", async () => {
    for (const [mark, facts, status] of [
      ["1", ["Locked: Acorns", "Day 1", "Period 2"], 400],
      // Said to be unlocked, it isn't as it was seen.
      ["", ["by someone else", "A change"], 409]
    ] as const) {
      const { body, isKept, ...got } = await sending({ locksBefore: [mark] });
      assert.equal(isKept, false);
      assert.equal(got.status, status);
      for (const fact of facts) {
        assert.ok(body.message.includes(fact), body.message);
      }
    }
  });

  it("a change that doesn't say what was read", async () => {
    const { body, status, isKept } = await sending(
      { locksBefore: ["1"] },
      { revision: "" }
    );
    assert.deepEqual([status, isKept], [400, false]);
    assert.ok(body.message.includes("(seen)"), body.message);
  });

  it("a change that says which locks to leave, as only an Undo does (LOCK-4.13)", async () => {
    const { status, isKept } = await sending({
      locksBefore: ["1"],
      locksAfter: [""]
    });
    assert.deepEqual([status, isKept], [400, false]);
  });

  it("a hand edit's mark it didn't see is told, for its Undo to put back", async () => {
    const { body, isKept } = await sending(
      {
        groupId: "g01",
        firstBlockId: "b0",
        blockIds: ["b0"],
        before: ["A:a5"],
        locksBefore: [""]
      },
      {},
      (ai) => theyPut(ai, GENERATED, ["Badgers", "Day 1", "Period 1"], "Music")
    );
    assert.equal(isKept, true, body.message);
    assert.equal(body.undo?.marks_found?.length, 1);
  });
});

describe("any actions in any order", () => {
  /** The same numbers for the same seed. */
  const numbers = (seed: number) => {
    let at = seed;
    return (below: number): number => {
      at = (Math.imul(at, 1_103_515_245) + 12_345) & 0x7f_ff_ff_ff;
      return (at >> 8) % below;
    };
  };
  interface Kept {
    readonly slot: string;
    readonly isLocked: boolean;
    readonly isByHand: boolean;
  }
  /** Every cell of the built week as the camp has it, by its group, day and time block. */
  const cellsNow = async (ai: Ai): Promise<Map<string, Kept>> =>
    new Map(
      (await ai.camps.camp.weeks()).flatMap(({ days }) =>
        days.flatMap((day, d) =>
          day.groups.flatMap(({ name }, g) => {
            const marks = marksIn(day, g);
            return slotsIn(day, g).map((slot, b): [string, Kept] => [
              `${name}|Day ${String(d + 1)}|Period ${String(b + 1)}`,
              {
                slot,
                isLocked: saysLocked(marks[b] ?? ""),
                isByHand: saysByHand(marks[b] ?? "")
              }
            ]);
          })
        )
      )
    );

  for (const seed of [1, 2, 3, 4, 5, 6]) {
    it(`lose no lock and no hand edit: seed ${String(seed)}`, async () => {
      const next = numbers(seed);
      const pick = <T>(of: readonly T[]): T => of[next(of.length)] as T;
      const ai = await openedCamp();
      let { rows, seen } = await readDraft(ai);
      const counts = new Map<string, number>();
      /** The groups' days each change by the AI reached, newest last: all its Undo may touch. */
      const steps: (readonly (readonly string[])[])[] = [];
      for (let step = 0; step < 40; step += 1) {
        // Three times in four the AI reads first; otherwise what it read may be old.
        if (next(4) !== 0) {
          ({ rows, seen } = await readDraft(ai));
        }
        const [one, other] = [pick(rows), pick(rows)];
        const from = { group: one[2], day: one[1], time: one[3] };
        const was = one[6];
        const [tool, input, mayChange] = pick([
          [
            "change_schedule_cell",
            {
              ...from,
              was,
              activity: pick(["Open", "Archery", "Canoeing", "Chugim"])
            },
            [one]
          ],
          [
            "move_cell",
            {
              ...from,
              was,
              to_group: other[2],
              to_day: other[1],
              to_time: other[3]
            },
            [one, other]
          ],
          ["lock_cells", from, []],
          ["unlock_cells", from, []],
          ["undo_last_change", {}, null]
        ] as const);
        const before = await cellsNow(ai);
        const heard = await ai.does(
          tool,
          {
            ...WEEK,
            schedule: GENERATED,
            ...(tool !== "undo_last_change" && { seen }),
            ...input
          },
          () => "yes"
        );
        const after = await cellsNow(ai);
        const key = `${tool} ${heard.isRefused ? "refused" : "done"}`;
        counts.set(key, (counts.get(key) ?? 0) + 1);
        const why = `seed ${String(seed)}, step ${String(step)}: ${tool} ${JSON.stringify(input)}: ${heard.said}`;
        if (heard.isRefused) {
          assert.deepEqual(after, before, why);
          continue;
        }
        const reached = new Set(
          (mayChange ?? steps.pop() ?? []).map((row) =>
            [row[2], row[1]].join("|")
          )
        );
        if (
          mayChange !== null &&
          mayChange.length > 0 &&
          // What the cell held already is no step, as in the screen's history.
          !isDeepStrictEqual(after, before)
        ) {
          steps.push(mayChange);
        }
        for (const [at, had] of before) {
          const has = after.get(at);
          const day = at.slice(0, at.lastIndexOf("|"));
          const isIts = at === [from.group, from.day, from.time].join("|");
          if (had.isLocked && mayChange === null) {
            // The screen's Undo puts back what a cell held, and leaves the lock a person chose since.
            assert.equal(has?.isLocked, true, `${at} was locked. ${why}`);
          } else if (had.isLocked && tool !== "unlock_cells") {
            assert.deepEqual(
              { slot: has?.slot, isLocked: has?.isLocked },
              { slot: had.slot, isLocked: true },
              `${at} was locked. ${why}`
            );
          }
          if (!reached.has(day)) {
            assert.equal(
              has?.slot,
              had.slot,
              `${at} isn't its to change. ${why}`
            );
            assert.equal(has.isByHand, had.isByHand, `${at}: ${why}`);
          }
          if (tool === "unlock_cells" && had.isLocked && !has?.isLocked) {
            assert.ok(
              isIts ||
                had.slot.startsWith("^") ||
                day === `${String(from.group)}|${String(from.day)}`,
              why
            );
          }
        }
      }
      for (const key of [
        "change_schedule_cell done",
        "move_cell done",
        "lock_cells done",
        "unlock_cells done",
        "undo_last_change done"
      ]) {
        assert.ok(counts.has(key), `${key}: ${JSON.stringify([...counts])}`);
      }
    });
  }
});
