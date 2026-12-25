/**
 * Camp records kept in the visitor's own browser (screens/records/in-browser.ts): the same cases
 * every place that keeps records must pass (screens/records/test/cases.ts), which the camp's own
 * Worker passes too (records.test.ts), and what only this one does: what it keeps, and when it
 * can't keep anything.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  recordsInThisBrowser,
  type Keeping
} from "../../screens/records/in-browser.ts";
import type { CampRecords, CampWeek } from "../../screens/records/records.ts";
import {
  cases,
  open,
  type CampUnderTest
} from "../../screens/records/test/cases.ts";
import { trialCamps } from "../build/trial-camps.ts";
import { generated } from "./engine.ts";
import { weekOf } from "./place.ts";

function never(): never {
  throw new Error("there are no trial camps");
}

/** What a browser's tab keeps, and what it forgets when the tab closes. */
function tab(): Keeping & { text: string | null } {
  const kept = { text: null as string | null };
  return {
    read: () => kept.text,
    write: (text) => {
      kept.text = text;
    },
    get text() {
      return kept.text;
    }
  };
}

/** The made-up camp as these records hold it; `change` is another person changing its setup. */
function made(keeping: Keeping = tab()): {
  camp: CampUnderTest;
  records: CampRecords;
  keeping: Keeping;
} {
  // The smallest of the trial's own camps: what these records keep is the week, not the engine's work.
  let setup: CampWeek = trialCamps()[0]?.camp ?? never();
  const records = recordsInThisBrowser(() => Promise.resolve(setup), keeping);
  const camp: CampUnderTest = {
    week: weekOf(setup),
    records,
    // The same records, with the reply lost on its way back, or the line never reaching them.
    repliesLost: {
      read: (what) => records.read(what),
      save: async (change) => {
        await records.save(change);
        return { failure: { kind: "noAnswer" } };
      }
    },
    unreachable: {
      read: () => Promise.resolve({ failure: { kind: "noAnswer" } }),
      save: () => Promise.resolve({ failure: { kind: "noAnswer" } })
    },
    built: generated,
    lock: () => Promise.reject(new Error("not here")),
    setLunch: () => Promise.reject(new Error("not here")),
    changeSetup: () => {
      setup = {
        ...setup,
        activities: setup.activities.map((one) => ({
          ...one,
          name: `${one.name}!`
        }))
      };
      return Promise.resolve();
    }
  };
  return { camp, records, keeping };
}

/**
 * Cases that need what only a camp with people at several screens has. Nothing in this page can
 * lock a cell or put a set time in a week, so nothing here has to keep one from being moved: the
 * core's own lock gate, which the Worker asks, is for that.
 */
const NOT_HERE: Readonly<Record<string, string>> = {
  "refused: a locked cell stays, whichever day and group it is in":
    "no cell can be locked here",
  "refused: a set time stays where it is and as it is":
    "no set time can be put in a week here"
};

describe("what every place that keeps camp records does", () => {
  for (const [name, run] of Object.entries(cases)) {
    it(name, { skip: name in NOT_HERE }, async () => {
      await run(made().camp);
    });
  }
  it("leaves out only what nothing here can do", () => {
    for (const name of Object.keys(NOT_HERE)) {
      assert.ok(name in cases, `${name} is no longer a case`);
    }
  });
});

describe("what it keeps in the tab", () => {
  it("a built week is there for a new copy of the records, as after a reload", async () => {
    const { camp, keeping } = made();
    const before = await open(camp);
    const saved = await camp.records.save(camp.built(before, 1));
    assert.ok("answer" in saved);
    const after = made(keeping).camp;
    const again = await open(after);
    assert.equal(again.seen, saved.answer.seen);
    assert.equal(again.schedule.option, 1);
    assert.deepEqual(
      again.schedule.days.map(({ items }) => items.length > 0),
      before.schedule.days.map(() => true)
    );
  });

  it("a week saved before is saved over again, with what the reload read", async () => {
    const { camp, keeping } = made();
    await camp.records.save(camp.built(await open(camp), 1));
    const reloaded = made(keeping).camp;
    const saved = await reloaded.records.save(
      reloaded.built(await open(reloaded), 2)
    );
    assert.ok("answer" in saved, JSON.stringify(saved));
  });

  it("what it can't read, or isn't this camp's, is ignored and the week starts unbuilt", async () => {
    for (const text of [
      "not json",
      "{}",
      '{"rev":1}',
      JSON.stringify({ rev: 3, option: 1, notes: null, days: [] })
    ]) {
      const { camp } = made({ read: () => text, write: () => undefined });
      const opened = await open(camp);
      assert.equal(opened.schedule.option, null, text);
    }
  });

  it("the setup is not kept: a camp that changed under it is read as changed", async () => {
    const { camp } = made();
    const old = await open(camp);
    await camp.records.save(camp.built(old, 1));
    await camp.changeSetup();
    const now = await open(camp);
    assert.notEqual(now.seen.split(".")[0], old.seen.split(".")[0]);
    assert.equal(now.seen.split(".")[1], "1");
  });
});

describe("when the browser keeps nothing", () => {
  const refusing: Keeping = {
    read: () => {
      throw new DOMException("denied", "SecurityError");
    },
    write: () => {
      throw new DOMException("full", "QuotaExceededError");
    }
  };

  it("every case still passes, as the week is held until the tab is reloaded", async () => {
    for (const [name, run] of Object.entries(cases)) {
      if (!(name in NOT_HERE)) {
        await run(made(refusing).camp);
      }
    }
  });

  it("and a reload forgets the week", async () => {
    const { camp } = made(refusing);
    await camp.records.save(camp.built(await open(camp), 1));
    assert.equal((await open(camp)).schedule.option, 1);
    const reloaded = made(refusing).camp;
    assert.equal((await open(reloaded)).schedule.option, null);
  });
});

describe("its camp", () => {
  it("not coming is no answer, not a crash", async () => {
    const records = recordsInThisBrowser(
      () => Promise.reject(new Error("the file didn't come")),
      tab()
    );
    const { week } = made().camp;
    assert.deepEqual(await records.read(week), {
      failure: { kind: "noAnswer" }
    });
  });
});
