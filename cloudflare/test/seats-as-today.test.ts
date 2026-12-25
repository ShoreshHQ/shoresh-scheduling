/**
 * The app's elective seats are the Rust core's (app/core/place.ts), while the screen still explains a
 * linked choice with today's own linkedSetPlan. Over every shared case (rulebook/cases/seats), what it
 * explains is what the core seated; and the core's own answer, or why it gave none, reaches the screen.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { before, describe, it } from "node:test";
import { answerOf } from "../app/door/elective-core.ts";
import { thrown } from "../app/door/errors.ts";
import { CoreNotStarted } from "../../screens/week/open-week.ts";
import { answerTo, replyTo } from "./engine.ts";
import {
  todaysSeats,
  type EngineInput,
  type Placed,
  type TodaysSeats
} from "./todays-seats.ts";

const CASES = path.resolve(import.meta.dirname, "../../rulebook/cases/seats");
interface Case {
  readonly id: string;
  readonly input: EngineInput & {
    readonly linkedChoices?: readonly object[];
  };
}
const cases = readdirSync(CASES).flatMap(
  (file) =>
    (
      JSON.parse(readFileSync(path.join(CASES, file), "utf8")) as {
        cases: Case[];
      }
    ).cases
);

describe("a linked choice, explained and seated", () => {
  let today: TodaysSeats;
  before(async () => {
    today = await todaysSeats();
  });

  it("is given whole or not at all, and only when the screen says it is kept", (t) => {
    let whole = 0;
    let aside = 0;
    let left = 0;
    for (const { id, input } of cases) {
      if (!input.linkedChoices?.length) {
        continue;
      }
      const { sets, asideIds } = today.planOf(input);
      const { seats } = answerTo(
        JSON.stringify({ call: "assignSeats", input })
      ) as Placed;
      const given = new Map<string, string[]>();
      for (const seat of seats) {
        if (seat.linkedChoiceId !== undefined) {
          const key = `${seat.linkedChoiceId}\n${seat.camperId}`;
          given.set(key, [
            ...(given.get(key) ?? []),
            `${seat.timeId} ${seat.activityId}`
          ]);
        }
      }
      for (const [key, at] of given) {
        const [linked = ""] = key.split("\n");
        const set = sets.get(linked);
        assert.ok(set, `${id}: ${linked} is no set`);
        assert.ok(!asideIds.has(linked), `${id}: ${linked} was set aside`);
        assert.deepEqual(
          at.sort(),
          set.members
            .map(({ timeId, activityId }) => `${timeId} ${activityId}`)
            .sort(),
          `${id}: ${linked}`
        );
        whole += 1;
        left += set.left.length > 0 ? 1 : 0;
      }
      aside += asideIds.size;
    }
    // Enough of each kind for this to mean something.
    t.diagnostic(
      `${String(whole)} given whole, ${String(left)} of them over the periods there are, ${String(aside)} set aside`
    );
    assert.ok(whole > 50 && left > 0 && aside > 0);
  });
});

describe("the core, asked for seats", () => {
  it("answers as today's engine does, and a core that never came says so", async () => {
    const INPUT = cases[0]?.input ?? { times: [] };
    const request = { call: "assignSeats", input: INPUT };
    const today = await todaysSeats();
    assert.deepEqual(
      await answerOf(
        { askCoreRaw: (text) => Promise.resolve(replyTo(text)) },
        request
      ),
      today.assignSeats(INPUT)
    );
    // The reason it didn't start is said, not only that nothing answered.
    const saidOf = (why: Error): Promise<unknown> =>
      answerOf({ askCoreRaw: () => Promise.reject(why) }, request).catch(
        (error: unknown) => error
      );
    const broken = { kind: "unexplained" } as const;
    const nothing = { kind: "noAnswer" } as const;
    assert.deepEqual(await saidOf(new CoreNotStarted(broken)), thrown(broken));
    assert.deepEqual(await saidOf(new Error("it broke")), thrown(nothing));
    assert.notDeepEqual(thrown(broken), thrown(nothing));
  });
});
