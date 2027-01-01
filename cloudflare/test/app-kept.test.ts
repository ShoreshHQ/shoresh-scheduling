/**
 * How the tab keeps a camp (door/shared/kept.ts): an answer comes only once what it says is written, a write
 * that fails takes everything after it along, and the camp's own file is never kept again.
 */
import assert from "node:assert/strict";
import { beforeEach, describe, it, type Mock } from "node:test";
import { asFile, campWithTimes, type Camp } from "../app/camps.ts";
import type { KeptRow } from "../app/door/shared/kept.ts";
import type { Save, Shelf } from "../app/door/shared/shelf.ts";
import {
  answerWith,
  ask,
  campOver,
  doorOver,
  OPEN_SEASON,
  ownCampOver
} from "./app-doors.ts";

// After app-doors.ts, which says where the names it reads are.
const { KeptInTab } = await import("../app/door/shared/kept.ts");
const { forgetful } = await import("../app/door/shared/shelf.ts");
const CAMP = campWithTimes("medium");
const addressOf = (file: object): string =>
  `data:application/json,${encodeURIComponent(JSON.stringify(file))}`;
const fileOf = (camp: Camp): string => addressOf(asFile(camp));

/** A shelf that writes only when the test says how it went. */
class Slow implements Shelf {
  readonly isLost: boolean;
  readonly isForgetful = false;
  readonly started = 0;
  /** What it was asked to write, in order, and what of it was written. */
  readonly asked: Save[] = [];
  readonly written: Save[] = [];
  isCleared = false;
  readonly had: Shelf["had"];
  #end: ((error?: Error) => void) | undefined;
  constructor(had: Shelf["had"] = null, isLost = false) {
    this.had = had;
    this.isLost = isLost;
  }
  readonly keep = (save: Save): Promise<void> => {
    assert.equal(this.#end, undefined, "two saves at once");
    this.asked.push(save);
    return new Promise((resolve, reject) => {
      this.#end = (error) => {
        this.#end = undefined;
        if (error === undefined) {
          this.written.push(save);
          resolve();
        } else {
          reject(error);
        }
      };
    });
  };
  readonly clear = (): Promise<void> => {
    this.isCleared = true;
    return Promise.resolve();
  };
  /** Once `n` writes were asked for in all, the last ends so. */
  async ends(n: number, error?: Error): Promise<void> {
    for (let tries = 0; this.asked.length < n || !this.#end; tries++) {
      assert.ok(tries < 500, "it was never asked to write");
      await wait();
    }
    this.#end(error);
    await wait();
  }
  /** As a reload finds it. */
  after(): Slow {
    const last = this.written.at(-1);
    return new Slow(
      last === undefined
        ? null
        : { file: last.file, camp: last.camp, rows: last.all() }
    );
  }
}
const wait = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 1);
  });
const FULL = new DOMException("Full", "QuotaExceededError");
const refused =
  (says: RegExp) =>
  (error: unknown): boolean => {
    assert.match((error as { body: { message: string } }).body.message, says);
    return true;
  };
const NO_ROOM =
  /^This browser didn't keep it\. Make some room on this device, then try again\.$/;

let shelf: Slow;
let camp: ReturnType<typeof campOver>;
const open = (over: Slow, file = fileOf(CAMP)): void => {
  shelf = over;
  camp = campOver(file, over);
  answerWith(doorOver(camp));
};
/** Whether it has answered yet. */
function answered(work: Promise<unknown>): () => boolean {
  let is = false;
  const done = (): void => {
    is = true;
  };
  work.then(done, done);
  return () => is;
}
const firstGroup = async (): Promise<string | undefined> =>
  (await camp.setup(OPEN_SEASON)).groups[0]?.name;
const rename = (name: string): Promise<unknown> =>
  camp.changeSetup(
    ({ groups }) => ({
      rows: groups.slice(0, 1).map((row) => ({
        do: "change",
        kind: "groups",
        row: { ...row, name }
      }))
    }),
    { of: OPEN_SEASON }
  );
/** A week nobody opened yet. */
async function unbuilt(): Promise<{
  what: "week";
  season: string;
  program: string;
  week: string;
}> {
  const { season, programs, weeks } = await camp.setup(OPEN_SEASON);
  const there = await camp.weeks();
  const [which] = programs
    .flatMap((program) =>
      weeks.map((week) => ({
        what: "week" as const,
        season: season.id,
        program: program.id,
        week: week.id
      }))
    )
    .filter(
      (one) =>
        !there.some(
          ({ program, week }) => program === one.program && week === one.week
        )
    );
  assert.ok(which);
  return which;
}
const VERSION = {
  id: "v1",
  program: "p2",
  week: "w2",
  status: "Version",
  origin: "Generated",
  name: "First try",
  revision: 1,
  option: 1,
  notes: null,
  days: []
} as const;
const gone = (id: string): KeptRow => ({
  kind: "goneHolders",
  id,
  row: { id }
});

describe("what a tab keeps", () => {
  beforeEach(() => {
    open(new Slow());
  });

  it("is answered only once it is written, and so is what is read meanwhile", async () => {
    const saving = rename("Owls");
    const isSaved = answered(saving);
    for (let n = 0; shelf.asked.length === 0; n++) {
      assert.ok(n < 500);
      await wait();
    }
    const reading = ask("SeasonSetupController.getSeasonSetupInCamp");
    const isRead = answered(reading);
    await wait();
    await wait();
    assert.deepEqual([isSaved(), isRead()], [false, false]);
    await shelf.ends(1);
    await saving;
    assert.match(JSON.stringify(await reading), /"Owls"/);
  });

  it("is refused with all that was read or kept on top of it when it can't be written, and is as it was", async () => {
    const was = await firstGroup();
    const saving = rename("Owls");
    for (let n = 0; shelf.asked.length === 0; n++) {
      assert.ok(n < 500);
      await wait();
    }
    const read = ask("SeasonSetupController.getSeasonSetupInCamp");
    const next = camp.whole(() => {
      camp.keep([gone("t1")]);
      return Promise.resolve();
    });
    const all = [saving, read, next].map((one) =>
      assert.rejects(one, refused(NO_ROOM))
    );
    await wait();
    await shelf.ends(1, FULL);
    await Promise.all(all);
    assert.equal(shelf.asked.length, 1, "nothing is written after it");
    assert.equal(await firstGroup(), was);
    assert.deepEqual(camp.kept("goneHolders"), []);
    // And the next one goes, from what there is.
    const again = rename("Hawks");
    await shelf.ends(2);
    await again;
    assert.equal(await firstGroup(), "Hawks");
  });

  it("lays no week out from a change that was refused", async () => {
    const saving = rename("Owls");
    for (let n = 0; shelf.asked.length === 0; n++) {
      assert.ok(n < 500);
      await wait();
    }
    const which = await unbuilt();
    // Opened while the change is on its way, so laid out from it.
    const early = camp.whole(() => camp.records.read(which));
    const both = [saving, early].map((one) =>
      assert.rejects(one, refused(NO_ROOM))
    );
    for (let n = 0; n < 20; n++) {
      await wait();
    }
    await shelf.ends(1, FULL);
    await Promise.all(both);
    assert.doesNotMatch(JSON.stringify(await camp.records.read(which)), /Owls/);
  });

  it("counts a change that was refused as one: what was read meanwhile is old", async () => {
    await camp.weeks();
    const failing = assert.rejects(
      camp.whole(() => {
        camp.keep([gone("t1")]);
        return Promise.resolve();
      }),
      refused(NO_ROOM)
    );
    await wait();
    const seen = camp.saves();
    await shelf.ends(1, FULL);
    await failing;
    assert.notEqual(camp.saves(), seen);
  });

  it("keeps nothing for an answer that will be refused, and says so of any other failure", async () => {
    await camp.weeks();
    let go: () => void = () => undefined;
    const waits = new Promise<void>((resolve) => {
      go = resolve;
    });
    // It read before the write failed, and would keep after.
    const slow = camp.whole(async () => {
      await waits;
      camp.keep([gone("t2")]);
    });
    const failing = camp.whole(() => {
      camp.keep([gone("t1")]);
      return Promise.resolve();
    });
    const both = [slow, failing].map((one) =>
      assert.rejects(
        one,
        refused(/^This browser didn't keep it\. Try again\.$/)
      )
    );
    await shelf.ends(1, new Error("the disk went"));
    go();
    await Promise.all(both);
    assert.deepEqual(camp.kept("goneHolders"), []);
    assert.equal(shelf.asked.length, 1);
  });

  it("never says of a change already written that it wasn't, when one after it can't be", async () => {
    await camp.weeks();
    let go: () => void = () => undefined;
    const waits = new Promise<void>((resolve) => {
      go = resolve;
    });
    const mine = camp.whole(async () => {
      camp.keep([gone("t1")]);
      await waits;
    });
    await shelf.ends(1);
    // Whose the second is can't be told apart from here, so what is said is that it can't be known.
    const isUnsure = assert.rejects(
      mine,
      ({ kind }: { kind: string }) => kind === "noAnswer"
    );
    const next = camp.whole(() => {
      camp.keep([gone("t2")]);
      return Promise.resolve();
    });
    const isToldWhy = assert.rejects(
      next,
      ({ kind }: { kind: string }) => kind === "refused"
    );
    await shelf.ends(2, FULL);
    go();
    await Promise.all([isUnsure, isToldWhy]);
    assert.deepEqual(
      camp.kept("goneHolders").map(({ id }) => id),
      ["t1"]
    );
  });

  it("is written one save after another, each with only what it changed", async () => {
    await camp.weeks();
    const work = ["t1", "t2", "t3"].map((id) =>
      camp.whole(() => {
        camp.keep([gone(id)]);
        return Promise.resolve();
      })
    );
    for (const n of [1, 2, 3]) {
      await shelf.ends(n);
    }
    await Promise.all(work);
    assert.deepEqual(
      shelf.written.map(({ rows }) => rows.map(({ id }) => id)),
      [["t1"], ["t2"], ["t3"]]
    );
  });

  it("is only what was made of the camp's file, never the file's own campers and choices again", async () => {
    await camp.weeks();
    const [first, second, ...others] = camp.kept("campers");
    assert.ok(first && second && others.length > 30);
    const changed = { ...first, comment: "Changed" };
    const saving = camp.whole(() => {
      camp.keep([
        { kind: "campers", id: first.id, row: changed },
        { kind: "campers", id: second.id, row: null }
      ]);
      return Promise.resolve();
    });
    await shelf.ends(1);
    await saving;
    const setup = rename("Owls");
    await shelf.ends(2);
    await setup;
    assert.deepEqual(
      shelf.written
        .at(-1)
        ?.all()
        .map(({ id }) => id),
      [first.id, second.id]
    );
    // The camp is kept now too, and its file is still read for the others.
    open(shelf.after());
    assert.equal(await firstGroup(), "Owls");
    assert.deepEqual(camp.kept("campers"), [changed, ...others]);
    assert.ok(camp.kept("camperChoices").length > 30);
    assert.equal(camp.isLost, false);
  });

  it("isn't laid over another file than it was made of: the camp starts again, said once", async (t) => {
    const { mock } = t.mock.method(console, "error", () => undefined);
    const saving = rename("Owls");
    await shelf.ends(1);
    await saving;
    const file = asFile(CAMP);
    const newer = addressOf({ ...file, rows: file.rows.slice(1) });
    open(shelf.after(), newer);
    assert.notEqual(await firstGroup(), "Owls");
    assert.equal(camp.isLost, true);
    assert.equal(shelf.isCleared, true, "it is taken away");
    assert.equal(mock.callCount(), 1);
    assert.equal(
      camp.kept("campers").length + 1,
      file.rows.filter(({ kind }) => kind === "campers").length
    );
    // What is made here now is of the newer one.
    const next = rename("Hawks");
    await shelf.ends(1);
    await next;
    open(shelf.after(), newer);
    assert.equal(await firstGroup(), "Hawks");
    assert.equal(camp.isLost, false);
  });

  it("has room for a summer's rows, and for a whole summer as one week", async () => {
    await camp.weeks();
    const many = Array.from({ length: 120_000 }, (_, n) =>
      gone(`t${String(n)}`)
    );
    const day = (n: number): object => ({
      date: new Date(Date.UTC(2026, 5, 1 + n)).toISOString().slice(0, 10),
      blocks: [],
      groups: [],
      items: [],
      rows: [],
      locks: []
    });
    const long = {
      id: "v1",
      program: "p2",
      week: "w2",
      status: "Version",
      origin: "Generated",
      name: "Whole summer",
      revision: 1,
      option: 1,
      notes: null,
      days: Array.from({ length: 56 }, (_, n) => day(n))
    };
    const saving = camp.whole(() => {
      camp.keep([...many, { kind: "schedules", id: "v1", row: long }]);
      return Promise.resolve();
    });
    await shelf.ends(1);
    await saving;
    open(shelf.after());
    await camp.weeks();
    assert.equal(camp.isLost, false);
    assert.equal(camp.kept("goneHolders").length, 120_000);
    assert.equal(camp.kept("schedules")[0]?.days.length, 56);
  });
});

describe("what a camp of its own keeps", () => {
  const UNREAD =
    /^This camp's records can't be read, so nothing was changed\.$/;
  const RECORDS = {
    file: null,
    camp: asFile(CAMP).camp,
    rows: [gone("t1")]
  };

  /** Opens it, and sees that nothing of it opens, is kept or is taken away. */
  const staysShut = async (
    what: string,
    over: Slow,
    mock: Mock<typeof console.error>["mock"]
  ): Promise<void> => {
    const before = mock.callCount();
    const own = ownCampOver(over);
    answerWith(doorOver(own));
    assert.equal(over.isCleared, false, what);
    assert.equal(own.howLost, "unread", what);
    for (const read of [
      own.seasons(),
      own.campWords(),
      own.setup(OPEN_SEASON),
      own.weeks(),
      ask("SeasonSetupController.getSeasons"),
      own.whole(() => Promise.resolve())
    ]) {
      await assert.rejects(read, refused(UNREAD), what);
    }
    for (const touch of [
      () => own.kept("goneHolders"),
      () => {
        own.keep([gone("t3")]);
      }
    ]) {
      assert.throws(touch, refused(UNREAD), what);
    }
    // Whoever holds its records keeps nothing either, though it never asked what they are.
    const held = new KeptInTab(
      "own",
      over,
      () => [],
      () => undefined
    );
    assert.throws(
      () => {
        held.keep(null, [gone("t3")]);
      },
      refused(UNREAD),
      what
    );
    assert.deepEqual([over.asked.length, over.isCleared], [0, false], what);
    // Only that they can't be read: never a word of the records themselves.
    const said = ["This camp's records can't be read. They are left as is."];
    assert.deepEqual(
      mock.calls.slice(before).map((call) => call.arguments),
      [said, said],
      what
    );
  };

  it("is never cleared or written over when any of it can't be read, and nothing of it opens", async (t) => {
    const { mock } = t.mock.method(console, "error", () => undefined);
    const unreadable: readonly (readonly [string, Slow])[] = [
      [
        "one row",
        new Slow({
          ...RECORDS,
          rows: [
            ...RECORDS.rows,
            { kind: "goneHolders", id: "t2", row: { id: "another" } }
          ]
        })
      ],
      [
        "the camp",
        new Slow({ ...RECORDS, camp: { ...RECORDS.camp, format: 2 } })
      ],
      [
        "changes over a starting file, not the whole camp",
        new Slow({ ...RECORDS, file: "a print" })
      ],
      ["what the shelf couldn't read", new Slow(null, true)]
    ];
    for (const [what, over] of unreadable) {
      await staysShut(what, over, mock);
    }
  });

  // One row each, so that no kind stands in for another.
  const rowOf = (kind: KeptRow["kind"]): KeptRow => {
    const one = asFile(CAMP).rows.find((row) => row.kind === kind);
    assert.ok(one, kind);
    return one;
  };
  const LEFT: readonly (readonly [string, KeptRow])[] = [
    ["a camper", rowOf("campers")],
    ["a deleted camper", { ...rowOf("campers"), row: null }],
    ["an elective run", rowOf("electiveRuns")],
    ["a schedule", { kind: "schedules", id: "v1", row: VERSION }]
  ];
  for (const [what, row] of LEFT) {
    it(`is left shut when its camp is missing and ${what} is still there`, async (t) => {
      const { mock } = t.mock.method(console, "error", () => undefined);
      // With its camp the same row opens, so what shuts it is the missing camp.
      const whole = ownCampOver(new Slow({ ...RECORDS, rows: [row] }));
      assert.equal(whole.howLost, null);
      await staysShut(
        what,
        // Beside a row that needs no camp: one that does is enough to shut it.
        new Slow({ file: null, camp: null, rows: [gone("t1"), row] }),
        mock
      );
    });
  }

  it("is never opened over a shelf that keeps nothing: a save there would only seem kept", () => {
    assert.throws(
      () => ownCampOver(forgetful(false)),
      /^Error: A camp of its own needs a shelf that keeps it\.$/
    );
  });

  it("opens what can be read, and starts from nothing when there is none, asking for no camp file", async (t) => {
    const { mock } = t.mock.method(globalThis, "fetch", () =>
      Promise.reject(new Error("no file is asked for"))
    );
    const begun = ownCampOver(new Slow());
    assert.deepEqual(
      [await begun.seasons(), await begun.campWords(), begun.howLost],
      [[], [], null]
    );
    assert.equal(await begun.nameInFile(), null);
    // A camp can be named before its first season: rows, and no camp part.
    const named = ownCampOver(
      new Slow({
        file: null,
        camp: null,
        rows: [
          { kind: "campNamed", id: "camp", row: { id: "camp", name: "Pines" } }
        ]
      })
    );
    assert.deepEqual([await named.seasons(), named.howLost], [[], null]);
    const read = ownCampOver(new Slow(RECORDS));
    assert.equal((await read.seasons())[0]?.season.name, CAMP.season.name);
    assert.deepEqual(read.kept("goneHolders"), [{ id: "t1" }]);
    assert.equal(mock.callCount(), 0);
  });
});
