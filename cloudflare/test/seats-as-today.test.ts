/**
 * The app's elective seats are the Rust core's (app/core/place.ts), and so is what the screen says of a
 * linked choice (app/core/given.ts). Over every shared case (rulebook/cases/seats), what the core says is
 * what it seated, and what today's engine says; and the core's own answer, or why it gave none, reaches the screen.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { before, describe, it } from "node:test";
import type { LinkedGiven } from "../app/core/given.ts";
import { answerOf } from "../app/door/elective-core.ts";
import { thrown } from "../app/door/shared/errors.ts";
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
    readonly linkedChoices?: readonly {
      readonly id: string;
      readonly key?: string | null;
    }[];
    readonly linkedChoiceTimes?: readonly {
      readonly linkedChoiceId: string;
      readonly timeId: string;
      readonly activityId: string;
      readonly offeringId?: string | null;
    }[];
    readonly offerings?: readonly {
      readonly timeId: string;
      readonly activityId: string;
      readonly offeringId?: string | null;
    }[];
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

  it("is given whole or not at all, never to a camper said not to have it so, nor when it was set aside", (t) => {
    let whole = 0;
    let left = 0;
    let not = 0;
    let aside = 0;
    for (const { id, input } of cases) {
      const { linkedChoices } = input;
      if (!linkedChoices?.length) {
        continue;
      }
      // A linked choice's own periods, from the rule (ELECT-4.2): those the run can give, and those left out.
      const periodsOf = (
        copy: string
      ): { readonly own: string[]; readonly left: number } => {
        const all = (input.linkedChoiceTimes ?? []).filter(
          (one) => one.linkedChoiceId === copy
        );
        const own = all.filter(
          (one) =>
            input.times.some((time) => time.id === one.timeId) &&
            input.offerings?.some(
              (offering) =>
                offering.timeId === one.timeId &&
                (one.offeringId == null
                  ? offering.activityId === one.activityId
                  : offering.offeringId === one.offeringId)
            )
        );
        return {
          own: own.map((one) => `${one.timeId} ${one.activityId}`).sort(),
          left: all.length - own.length
        };
      };
      const ask = (call: string): unknown =>
        answerTo(JSON.stringify({ call, input }));
      const { seats } = ask("assignSeats") as Placed;
      const given = ask("linkedGiven") as LinkedGiven;
      assert.deepEqual(given, today.linkedGiven(input), id);
      // Its copies, one for each division, share a key.
      const keyOf = (copy: string): string =>
        linkedChoices.findLast((one) => one.id === copy)?.key ?? copy;
      const refused = new Set(
        given.split.map((one) => `${one.camperId}\n${keyOf(one.id)}`)
      );
      const taken = new Map<string, string[]>();
      for (const { camperId, linkedChoiceId, timeId, activityId } of seats) {
        if (linkedChoiceId !== undefined) {
          const key = `${linkedChoiceId}\n${camperId}`;
          taken.set(key, [
            ...(taken.get(key) ?? []),
            `${timeId} ${activityId}`
          ]);
          assert.ok(
            !refused.has(`${camperId}\n${keyOf(linkedChoiceId)}`),
            `${id}: ${camperId} was given ${linkedChoiceId}`
          );
          assert.ok(
            !given.setAside.some((one) => one.id === linkedChoiceId),
            `${id}: ${linkedChoiceId} was set aside`
          );
        }
      }
      for (const [key, at] of taken) {
        const [copy = ""] = key.split("\n");
        const { own, left: out } = periodsOf(copy);
        assert.deepEqual(at.sort(), own, `${id}: ${key}`);
        whole += 1;
        left += out > 0 ? 1 : 0;
      }
      not += refused.size;
      aside += given.setAside.length;
    }
    // Enough of each kind for this to mean something.
    t.diagnostic(
      `${String(whole)} given whole, ${String(left)} of them over the periods there are, ${String(not)} campers not, ${String(aside)} set aside`
    );
    assert.ok(whole > 50 && left > 0 && not > 50 && aside > 0);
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
