/**
 * The app's elective seats are the Rust core's (app/core/seats.ts), while the screen still explains a
 * linked choice with today's own linkedSetPlan. Over every shared case (rulebook/cases/seats), what it
 * explains is what the core seated; and a core that never answers is given up on.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { before, describe, it } from "node:test";
import { seatsFrom } from "../app/core/seats.ts";
import type { CoreInBackground } from "../page/core-in-background.ts";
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
  const INPUT = cases[0]?.input ?? { times: [] };
  const coreThat = (
    forSaves: CoreInBackground["forSaves"]
  ): CoreInBackground & { stops: number } => {
    const core = {
      stops: 0,
      forSaves,
      forBuilds: {
        ask: forSaves,
        stop: () => {
          core.stops += 1;
        }
      }
    };
    return core;
  };

  it("answers as today's engine does, and is left running", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const core = coreThat((request) => Promise.resolve(replyTo(request)));
    const today = await todaysSeats();
    assert.deepEqual(await seatsFrom(core, INPUT), today.assignSeats(INPUT));
    t.mock.timers.tick(120_000);
    assert.equal(core.stops, 0);
  });

  it("is given up on after a minute, in the words of a week that never came, and stopped", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const core = coreThat(() => new Promise(() => undefined));
    const asked = seatsFrom(core, INPUT);
    let isOver = false;
    const over = asked.catch((error: unknown) => {
      isOver = true;
      return error as { body: { message: string } };
    });
    t.mock.timers.tick(59_999);
    await Promise.resolve();
    assert.deepEqual([isOver, core.stops], [false, 0]);
    t.mock.timers.tick(1);
    const error = await over;
    assert.equal(core.stops, 1);
    const never = await seatsFrom(
      coreThat(() => Promise.reject(new Error("it broke"))),
      INPUT
    ).catch((why: unknown) => why);
    assert.deepEqual(error, never);
  });
});
