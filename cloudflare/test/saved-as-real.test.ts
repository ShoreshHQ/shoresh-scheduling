/**
 * The stand-ins' saves go through the real records code (saved-as-real.ts): a reply the page can't
 * read is only ever a done save's, and a save never undoes what changed while the core was asked.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CampWeek } from "../../screens/records/records.ts";
import { HandRecords, handCamp } from "./by-hand.ts";
import { generated, replyTo } from "./engine.ts";
import { savedAsReal } from "./saved-as-real.ts";

const LOCKED_MONDAY = [
  "Swim*, , , , ",
  "Art, , Lunch, , ",
  "Chugim, , Lunch, , ",
  "Chugim, , Lunch, , "
];

describe("a stand-in's save, as the real code answers it", () => {
  it("a reply the page can't read is a done save's only: a refused one stays refused", async () => {
    const records = new HandRecords();
    const opened = await records.read();
    assert.ok("answer" in opened);
    records.byAnother((days) => days.slice().reverse().reverse());
    records.next.push("unshown");
    const reply = await records.save(generated(opened.answer, 2));
    assert.ok("failure" in reply, JSON.stringify(reply));
  });

  /** A week kept as a stand-in keeps it, and a core that answers only when let go. */
  function heldWait(): {
    week: { now: CampWeek; setup: number; revision: number };
    save: ReturnType<typeof savedAsReal>;
    letGo: () => void;
    asked: Promise<undefined>;
  } {
    const week = { now: handCamp(LOCKED_MONDAY), setup: 1, revision: 1 };
    const { promise: go, resolve: letGo } = Promise.withResolvers<undefined>();
    const { promise: asked, resolve: ask } = Promise.withResolvers<undefined>();
    const save = savedAsReal(
      {
        week: () => week.now,
        setup: () => week.setup,
        revision: () => week.revision,
        keep: (kept) => {
          week.now = kept;
          week.revision += 1;
        }
      },
      async (request) => {
        ask(undefined);
        await go;
        return replyTo(request);
      }
    );
    const waited = Promise.race([
      asked,
      new Promise<never>((_, fail) => {
        setTimeout(() => {
          fail(new Error("the save never asked the core"));
        }, 5000).unref();
      })
    ]);
    return {
      week,
      save,
      letGo: () => {
        letGo(undefined);
      },
      asked: waited
    };
  }

  const opened = (week: CampWeek): Parameters<typeof generated>[0] => ({
    ...structuredClone(week),
    seen: "1.1"
  });

  it("setup changed while the core was asked stays changed", async () => {
    const { week, save, letGo, asked } = heldWait();
    const saving = save(generated(opened(week.now), 2));
    await asked;
    const renamed = week.now.activities.map((one) => ({
      ...one,
      name: `${one.name} 2`
    }));
    week.now = { ...week.now, activities: renamed };
    week.setup += 1;
    letGo();
    const reply = await saving;
    assert.ok("answer" in reply, JSON.stringify(reply));
    assert.equal(reply.answer.nothingWritten, false);
    assert.deepEqual(week.now.activities, renamed);
  });

  it("the week changed by someone else while the core was asked is said, not undone", async () => {
    const { week, save, letGo, asked } = heldWait();
    const saving = save(generated(opened(week.now), 2));
    await asked;
    week.now = {
      ...week.now,
      schedule: { ...week.now.schedule, option: 7 }
    };
    week.revision += 1;
    letGo();
    await assert.rejects(saving, /changed while the core was asked/u);
    assert.equal(week.now.schedule.option, 7);
  });
});
