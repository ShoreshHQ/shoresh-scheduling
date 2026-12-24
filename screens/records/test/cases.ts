/**
 * What every place that keeps camp records must do, whichever it is (records.ts). A place's own
 * tests make a `CampUnderTest` and run these on it: `cloudflare/test/records.test.ts` today, a
 * Salesforce adapter's next. Nothing here knows where the records are.
 */
import assert from "node:assert/strict";
import type {
  CampRecords,
  Change,
  OpenedWeek,
  WhatToRead
} from "../records.ts";

/** A made-up camp, new for each case, with one started week nobody has built yet. */
export interface CampUnderTest {
  readonly week: WhatToRead;
  readonly records: CampRecords;
  /** The same records down a line that drops every reply on its way back. */
  readonly repliesLost: CampRecords;
  /** The same records down a line nothing gets through. */
  readonly unreachable: CampRecords;
  /** A week Generate could have built from it: `option` 1, 2 and 3 are different weeks. */
  readonly built: (opened: OpenedWeek, option: number) => Change;
  /** Locks the first cell of the week's first group, as a person does. */
  readonly lockFirstCell: () => Promise<void>;
  /** Changes the season's setup, as another person at another screen does. */
  readonly changeSetup: () => Promise<void>;
}

export async function open(camp: CampUnderTest): Promise<OpenedWeek> {
  const read = await camp.records.read(camp.week);
  assert.ok("answer" in read, JSON.stringify(read));
  return read.answer;
}

/** What the week holds, without the `seen` that says when it was read. */
function held({ seen, ...week }: OpenedWeek): object {
  assert.notEqual(seen, "");
  return week;
}

async function unchanged(
  camp: CampUnderTest,
  work: (opened: OpenedWeek) => Promise<void>
): Promise<void> {
  const before = await open(camp);
  await work(before);
  assert.deepEqual(await open(camp), before);
}

export const cases: Readonly<
  Record<string, (camp: CampUnderTest) => Promise<void>>
> = {
  "saved: reading again gives the same week": async (camp) => {
    const before = await open(camp);
    const change = camp.built(before, 1);
    const saved = await camp.records.save(change);
    assert.ok("answer" in saved, JSON.stringify(saved));
    const after = await open(camp);
    assert.equal(after.seen, saved.answer.seen);
    assert.notEqual(after.seen, before.seen);
    assert.deepEqual(held(after), {
      ...held(before),
      schedule: {
        option: change.option,
        notes: change.notes,
        days: before.schedule.days.map((day, d) => ({
          ...day,
          ...change.days[d]
        }))
      }
    });
  },

  "saved: what a save answers is enough to save again": async (camp) => {
    const before = await open(camp);
    const first = await camp.records.save(camp.built(before, 1));
    assert.ok("answer" in first);
    const second = await camp.records.save(
      camp.built({ ...before, ...first.answer }, 2)
    );
    assert.ok("answer" in second, JSON.stringify(second));
    assert.equal((await open(camp)).schedule.option, 2);
  },

  "refused: a locked cell stays, and nothing is saved": async (camp) => {
    const unlocked = camp.built(await open(camp), 1);
    await camp.lockFirstCell();
    await unchanged(camp, async ({ seen, schedule }) => {
      const [day] = schedule.days;
      assert.deepEqual(await camp.records.save({ ...unlocked, seen }), {
        failure: {
          kind: "refused",
          problem: {
            says: "cellLocked",
            day: day?.date,
            group: day?.groups[0]?.id,
            timeBlock: day?.blocks[0]?.id
          }
        }
      });
    });
  },

  "refused: a week that isn't there": async (camp) => {
    const { program } = camp.week;
    const missing = { ...camp.week, week: "nobody" };
    const failure = {
      kind: "refused",
      problem: { says: "noSuchWeek", program, week: "nobody" }
    };
    assert.deepEqual(await camp.records.read(missing), { failure });
    await unchanged(camp, async (opened) => {
      const change = { ...camp.built(opened, 1), week: "nobody" };
      assert.deepEqual(await camp.records.save(change), { failure });
    });
  },

  "changed since: a save from an older copy": async (camp) => {
    const old = await open(camp);
    await camp.records.save(camp.built(old, 1));
    await unchanged(camp, async () => {
      assert.deepEqual(await camp.records.save(camp.built(old, 2)), {
        failure: {
          kind: "changedSince",
          problem: {
            says: "weekChangedSince",
            program: camp.week.program,
            week: camp.week.week
          }
        }
      });
    });
  },

  "changed since: two saves at once, one is kept and the other hears why":
    async (camp) => {
      const old = await open(camp);
      const both = await Promise.all(
        [1, 2].map((option) => camp.records.save(camp.built(old, option)))
      );
      const kept = both.findIndex((reply) => "answer" in reply);
      const other = both[1 - kept];
      assert.ok(other && "failure" in other, JSON.stringify(both));
      assert.equal(other.failure.kind, "changedSince");
      assert.equal((await open(camp)).schedule.option, kept + 1);
    },

  "changed since: the setup it was built from": async (camp) => {
    const old = await open(camp);
    await camp.changeSetup();
    await unchanged(camp, async (now) => {
      assert.notEqual(now.seen, old.seen);
      assert.deepEqual(await camp.records.save(camp.built(old, 1)), {
        failure: {
          kind: "changedSince",
          problem: {
            says: "setupChangedSince",
            program: camp.week.program,
            week: camp.week.week
          }
        }
      });
    });
  },

  "no answer: the reply was lost, and the same save sent again is safe": async (
    camp
  ) => {
    const change = camp.built(await open(camp), 1);
    assert.deepEqual(await camp.repliesLost.save(change), {
      failure: { kind: "noAnswer" }
    });
    const once = await open(camp);
    assert.equal(once.schedule.option, 1);
    const again = await camp.records.save(change);
    assert.deepEqual(again, { answer: { seen: once.seen } });
    assert.deepEqual(await open(camp), once);
  },

  "no answer: the request never arrived": async (camp) => {
    await unchanged(camp, async (opened) => {
      const failure = { kind: "noAnswer" };
      assert.deepEqual(await camp.unreachable.read(camp.week), { failure });
      assert.deepEqual(await camp.unreachable.save(camp.built(opened, 1)), {
        failure
      });
    });
  }
};
