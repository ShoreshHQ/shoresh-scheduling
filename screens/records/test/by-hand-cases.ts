/**
 * What every place that keeps camp records must do with a change made by hand (records.ts,
 * edited.ts). Run on a `CampUnderTest` beside the cases in cases.ts.
 */
import assert from "node:assert/strict";
import type {
  Change,
  Day,
  HandEdit,
  LockChange,
  OpenedWeek,
  Run
} from "../records.ts";
import {
  locksIn,
  markOf,
  marksIn,
  saysLocked,
  slotsIn,
  type Mark
} from "../slots.ts";
import { open, type CampUnderTest } from "./cases.ts";

type Cells = readonly string[];
type Marks = readonly boolean[];

/** One group's first day, as a test needs it: what a cell holds past the end of `cells` is Open. */
interface Row {
  readonly day: Day;
  readonly group: string;
  readonly slots: string[];
  readonly locks: boolean[];
  readonly marks: readonly Mark[];
}

function rowOf(opened: OpenedWeek, g = 0): Row {
  const [day] = opened.schedule.days;
  const group = day?.groups[g];
  assert.ok(day && group);
  return {
    day,
    group: group.id,
    slots: slotsIn(day, g),
    locks: locksIn(day, g),
    marks: marksIn(day, g)
  };
}

/** A whole row as given, from what it holds now. */
function runOf(opened: OpenedWeek, cells: Cells, g = 0, leaves?: Marks): Run {
  const { day, group, slots } = rowOf(opened, g);
  return {
    date: day.date,
    group,
    timeBlocks: day.blocks.map(({ id }) => id),
    before: slots,
    after: slots.map((_, b) => cells[b] ?? ""),
    locked: marksIn(day, g),
    leaves: leaves
      ? slots.map((_, b) => markOf(leaves[b] === true, false))
      : null
  };
}

function editOf(
  { season, program, week, seen, activities }: OpenedWeek,
  ...runs: Run[]
): HandEdit {
  return {
    what: "handEdit",
    season: season.id,
    program: program.id,
    week: week.id,
    seen,
    runs,
    items: activities
      .filter(({ id }) => runs.some(({ after }) => after.includes(`A:${id}`)))
      .map(({ id, name }) => ({ kind: "A", id, name }))
  };
}

function lockOf(
  { season, program, week, seen }: OpenedWeek,
  lock: boolean,
  where: Partial<Pick<LockChange, "date" | "group" | "timeBlock">>
): LockChange {
  return {
    what: "locks",
    season: season.id,
    program: program.id,
    week: week.id,
    seen,
    lock,
    date: null,
    group: null,
    timeBlock: null,
    ...where
  };
}

async function saved(camp: CampUnderTest, change: Change): Promise<string> {
  const reply = await camp.records.save(change);
  assert.ok("answer" in reply, JSON.stringify(reply));
  return reply.answer.seen;
}

/** The week built, then its first group's first day made just this, all of it unlocked. */
async function begun(
  camp: CampUnderTest,
  cells: (one: string, other: string) => Cells
): Promise<{ opened: OpenedWeek; one: string; other: string }> {
  if ((await open(camp)).schedule.option === null) {
    await saved(camp, camp.built(await open(camp), 1));
  }
  const now = await open(camp);
  const [first, second] = now.activities;
  assert.ok(first && second);
  const [one, other] = [`A:${first.id}`, `A:${second.id}`];
  await saved(camp, editOf(now, runOf(now, cells(one, other), 0, [])));
  return { opened: await open(camp), one, other };
}

/**
 * A week not built yet, its first group's first day given these marks, then built and made to hold
 * this: an Undo leaves the marks it names, where the cells have them.
 */
async function marked(
  camp: CampUnderTest,
  cells: (one: string, other: string) => Cells,
  marks: readonly Mark[]
): Promise<{ opened: OpenedWeek; one: string; other: string }> {
  await camp.mark(0, 0, marks);
  await saved(camp, camp.built(await open(camp), 1));
  const now = await open(camp);
  const [first, second] = now.activities;
  assert.ok(first && second);
  const [one, other] = [`A:${first.id}`, `A:${second.id}`];
  const run = runOf(now, cells(one, other));
  await saved(camp, editOf(now, { ...run, leaves: run.locked }));
  return { opened: await open(camp), one, other };
}

function marksNow({ schedule }: OpenedWeek): readonly Mark[] {
  const [day] = schedule.days;
  assert.ok(day);
  return marksIn(day, 0);
}

/** Every mark at once: changed by hand on one block of two, both, cleared by hand, and locked. */
const MIXED = ["", "2", "3", "2", "1"] as const;
const mixedCells = (one: string, other: string): Cells => [
  one,
  `^${one}`,
  other,
  "",
  other
];

async function refuses(
  camp: CampUnderTest,
  change: Change,
  failure: object
): Promise<void> {
  const before = await open(camp);
  assert.deepEqual(await camp.records.save(change), { failure });
  assert.deepEqual(await open(camp), before, "nothing is written");
}

/** A row's cells, and its marks in one word: "-" for none. */
function shown({ slots, marks }: Row): [string[], string] {
  return [slots, marks.map((one) => one || "-").join("")];
}

export const byHandCases: Readonly<
  Record<string, (camp: CampUnderTest) => Promise<void>>
> = {
  "by hand: what is placed is marked changed by hand, what is emptied isn't, and nothing else changes (LOCK-1.1)":
    async (camp) => {
      const { opened, one, other } = await begun(camp, (a, b) => [a, b]);
      const seen = await saved(
        camp,
        editOf(opened, runOf(opened, ["", other, one]))
      );
      const after = await open(camp);
      assert.equal(after.seen, seen);
      assert.notEqual(seen, opened.seen);
      const [slots, locks] = shown(rowOf(after));
      assert.deepEqual(slots.slice(0, 4), ["", other, one, ""]);
      assert.equal(locks.slice(0, 4), "--2-");
      const others = ({ schedule }: OpenedWeek): object =>
        schedule.days.map((day) =>
          day.groups.map((_, g) => slotsIn(day, g)).slice(1)
        );
      assert.deepEqual(others(after), others(opened));
      assert.deepEqual(
        after.schedule.days.slice(1),
        opened.schedule.days.slice(1)
      );
      assert.deepEqual(after.activities, opened.activities);
    },

  "by hand: a placement is marked whole, made longer or shorter (LOCK-4.1)":
    async (camp) => {
      const { opened, one } = await begun(camp, (a) => [a]);
      await saved(
        camp,
        editOf(opened, runOf(opened, [one, `^${one}`, `^${one}`]))
      );
      const longer = await open(camp);
      assert.equal(shown(rowOf(longer))[1].slice(0, 4), "222-");
      await saved(camp, editOf(longer, runOf(longer, [one, `^${one}`])));
      assert.equal(shown(rowOf(await open(camp)))[1].slice(0, 4), "22--");
      const { opened: unlocked } = await begun(camp, (a) => [
        a,
        `^${a}`,
        `^${a}`
      ]);
      await saved(camp, editOf(unlocked, runOf(unlocked, [one, `^${one}`])));
      assert.equal(shown(rowOf(await open(camp)))[1].slice(0, 4), "22--");
    },

  "by hand: moved from one day to another, then a group unlocked in all its days: every day is kept":
    async (camp) => {
      const { opened, one } = await begun(camp, (a) => [a]);
      const whole = runOf(opened, [""]);
      const next = opened.schedule.days[1];
      assert.ok(next);
      const slots = slotsIn(next, 0);
      const there: Run = {
        date: next.date,
        group: whole.group,
        timeBlocks: next.blocks.map(({ id }) => id),
        before: slots,
        after: slots.map((_, b) => (b === 1 ? one : "")),
        locked: marksIn(next, 0),
        leaves: null
      };
      await saved(camp, editOf(opened, whole, there));
      const moved = await open(camp);
      const [first, second] = moved.schedule.days;
      assert.ok(first && second);
      assert.equal(slotsIn(first, 0)[0], "");
      assert.deepEqual(slotsIn(second, 0), there.after);
      assert.equal(marksIn(second, 0)[1], "2");
      const isLocked = async (): Promise<boolean[]> =>
        (await open(camp)).schedule.days.map((day) =>
          locksIn(day, 0).includes(true)
        );
      await saved(camp, lockOf(moved, true, { group: whole.group }));
      const locked = await open(camp);
      assert.ok((await isLocked()).slice(1).every(Boolean));
      await saved(camp, lockOf(locked, false, { group: whole.group }));
      assert.ok((await isLocked()).every((is) => !is));
    },

  "by hand: a set time moves, is never marked, and leaves its cell kept empty (LOCK-1.3, LOCK-4.6, GEN-9.9)":
    async (camp) => {
      await camp.setLunch();
      await saved(camp, camp.built(await open(camp), 1));
      const opened = await open(camp);
      const lunch = rowOf(opened).slots[1] ?? "";
      assert.match(lunch, /^F:/);
      await saved(camp, editOf(opened, runOf(opened, ["", "", lunch])));
      const after = await open(camp);
      const [slots, locks] = shown(rowOf(after));
      assert.deepEqual(slots.slice(0, 3), ["", "", lunch]);
      assert.equal(locks.slice(0, 3), "-2-");
      const item = after.schedule.days[0]?.items.find(
        ({ kind }) => kind === "F"
      );
      assert.equal(item?.name, "Lunch");
    },

  "by hand: an Undo leaves the locks it names, over locked cells (LOCK-5.2)":
    async (camp) => {
      const { opened, one, other } = await begun(camp, (a) => [a]);
      await saved(camp, editOf(opened, runOf(opened, [other, one])));
      const made = await open(camp);
      assert.equal(shown(rowOf(made))[1].slice(0, 3), "22-");
      await saved(
        camp,
        editOf(made, runOf(made, [one], 0, [false, false, true]))
      );
      const [slots, locks] = shown(rowOf(await open(camp)));
      assert.deepEqual(slots.slice(0, 3), [one, "", ""]);
      assert.equal(locks.slice(0, 3), "--1");
    },

  "by hand: a locked cell stays, and no placement grows out of one (LOCK-4.3, LOCK-4.13)":
    async (camp) => {
      const { opened, one, other } = await begun(camp, (a) => [a]);
      await saved(
        camp,
        editOf(opened, runOf(opened, ["", "", one], 0, [false, false, true]))
      );
      const now = await open(camp);
      const { day, group } = rowOf(now);
      const locked = (b: number): object => ({
        kind: "refused",
        problem: {
          says: "cellLocked",
          day: day.date,
          group,
          timeBlock: day.blocks[b]?.id
        }
      });
      for (const cells of [
        ["", "", other],
        ["", "", "", one],
        ["", "", one, `^${one}`]
      ]) {
        await refuses(camp, editOf(now, runOf(now, cells)), locked(2));
      }
    },

  "by hand: over two groups at once, a lock in the second alone stops both (LOCK-4.13)":
    async (camp) => {
      const { opened, one } = await begun(camp, (a) => [a]);
      // The first group's lock is on a cell the change leaves as it is.
      await saved(
        camp,
        editOf(
          opened,
          runOf(opened, ["", "", one], 0, [false, false, true]),
          runOf(opened, ["", one], 1, [false, true])
        )
      );
      const now = await open(camp);
      assert.deepEqual(
        [0, 1].map((g) => shown(rowOf(now, g))[1].slice(0, 3)),
        ["--1", "-1-"]
      );
      const { day, group } = rowOf(now, 1);
      await refuses(
        camp,
        editOf(now, runOf(now, ["", one, one]), runOf(now, [one], 1)),
        {
          kind: "refused",
          problem: {
            says: "cellLocked",
            day: day.date,
            group,
            timeBlock: day.blocks[1]?.id
          }
        }
      );
    },

  "by hand: one part that names its locks doesn't take the rest past a lock (LOCK-4.13)":
    async (camp) => {
      const { opened, one, other } = await begun(camp, (a) => [a]);
      await saved(camp, editOf(opened, runOf(opened, [other], 0, [true])));
      const now = await open(camp);
      const { day, group } = rowOf(now);
      const others = runOf(now, [], 1, []);
      await refuses(camp, editOf(now, others, runOf(now, [one])), {
        kind: "refused",
        problem: {
          says: "cellLocked",
          day: day.date,
          group,
          timeBlock: day.blocks[0]?.id
        }
      });
    },

  "built again just the same: a lock put on it since stays, and isn't passed off as seen (LOCK-4.4)":
    async (camp) => {
      const before = await open(camp);
      const change = camp.built(before, 1);
      await saved(camp, change);
      const built = await open(camp);
      const { day, group } = rowOf(built);
      await saved(
        camp,
        lockOf(built, true, {
          date: day.date,
          group,
          timeBlock: day.blocks[0]?.id ?? ""
        })
      );
      const locked = await open(camp);
      assert.equal(rowOf(locked).locks[0], true);
      // Someone else who opened it before it was built, or the same person after no answer.
      assert.equal(await saved(camp, change), change.seen, "read it again");
      assert.deepEqual(await open(camp), locked);
    },

  "built over an activity only noted from a file, not locked: Generate may move it (GEN-9.9)":
    async (camp) => {
      const { opened } = await begun(camp, (a) => [a]);
      const pottery = { kind: "A", id: null, name: "Pottery" } as const;
      await saved(camp, {
        ...editOf(opened, runOf(opened, ["A=Pottery"], 0, [])),
        items: [pottery]
      });
      const noted = await open(camp);
      assert.equal(rowOf(noted).slots[0], "A=Pottery");
      const built = camp.built({ ...noted, schedule: opened.schedule }, 2);
      await saved(camp, built);
      assert.notEqual(rowOf(await open(camp)).slots[0], "A=Pottery");
    },

  "marks: a build keeps every cell locked or changed by hand, and its mark (LOCK-4.1, LOCK-4.3)":
    async (camp) => {
      await marked(camp, mixedCells, MIXED);
      const { slots } = rowOf(await open(camp));
      for (const option of [2, 3, 1]) {
        await saved(camp, camp.built(await open(camp), option));
        const after = await open(camp);
        assert.equal(after.schedule.option, option);
        assert.deepEqual(rowOf(after).slots, slots);
        assert.deepEqual(marksNow(after), MIXED);
      }
    },

  "marks: a cell changed by hand is anyone's to change, one locked too isn't (LOCK-4.13)":
    async (camp) => {
      const { opened, one, other } = await marked(camp, (a, b) => [a, b], [
        "2",
        "3"
      ]);
      // Seen as only what a page that can't read "changed by hand" sees.
      const run = runOf(opened, [other, other]);
      const locked = run.locked.map((mark) => markOf(saysLocked(mark), false));
      assert.deepEqual(locked.slice(0, 2), ["", "1"]);
      await saved(camp, editOf(opened, { ...run, locked }));
      const after = await open(camp);
      assert.equal(rowOf(after).slots[0], other);
      assert.deepEqual(marksNow(after).slice(0, 2), ["2", "3"]);
      await refuses(camp, editOf(after, runOf(after, [other, one])), {
        kind: "refused",
        problem: {
          says: "cellLocked",
          day: run.date,
          group: run.group,
          timeBlock: run.timeBlocks[1]
        }
      });
    },

  "marks: an Undo puts back that a cell was changed by hand, where it isn't now (LOCK-5.2)":
    async (camp) => {
      const { opened, one, other } = await begun(camp, (a) => [a]);
      await saved(camp, editOf(opened, runOf(opened, [other])));
      for (const mark of ["2", "3"] as const) {
        // Cleared, which leaves no mark; then the clearing is undone.
        const now = await open(camp);
        const cleared = runOf(now, [""]);
        const leaves = cleared.after.map((): Mark => "");
        await saved(camp, editOf(now, { ...cleared, leaves }));
        const empty = await open(camp);
        assert.deepEqual(marksNow(empty)[0], "");
        const back = { ...runOf(empty, [one]), leaves: leaves.with(0, mark) };
        await saved(camp, editOf(empty, back));
        const after = await open(camp);
        assert.equal(rowOf(after).slots[0], one);
        assert.equal(marksNow(after)[0], mark);
      }
    },

  "marks: a lock on one block of an activity stays when another block is cleared by hand (LOCK-4.1)":
    async (camp) => {
      const { opened, one } = await marked(camp, (a) => [a, `^${a}`, `^${a}`], [
        "1"
      ]);
      await saved(camp, editOf(opened, runOf(opened, [one, `^${one}`])));
      assert.deepEqual(marksNow(await open(camp)).slice(0, 3), ["3", "2", ""]);
    },

  "marks: a cell changed by hand and cleared again is any Open cell, which a build fills (LOCK-4.6)":
    async (camp) => {
      const { opened, one } = await begun(camp, () => []);
      await saved(camp, editOf(opened, runOf(opened, [one])));
      const placed = await open(camp);
      assert.equal(marksNow(placed)[0], "2");
      await saved(camp, editOf(placed, runOf(placed, [""])));
      const cleared = await open(camp);
      assert.equal(marksNow(cleared)[0], "");
      const built = camp.built(cleared, 2);
      await saved(camp, built);
      assert.notEqual(rowOf(await open(camp)).slots[0], "");
    },

  "marks: every build keeps what was changed by hand, and that it was (LOCK-4.3)":
    async (camp) => {
      const { opened, one, other } = await begun(camp, () => []);
      await saved(camp, editOf(opened, runOf(opened, [other, one, `^${one}`])));
      for (const option of [2, 3, 1]) {
        await saved(camp, camp.built(await open(camp), option));
        const after = await open(camp);
        assert.deepEqual(rowOf(after).slots.slice(0, 3), [
          other,
          one,
          `^${one}`
        ]);
        assert.deepEqual(marksNow(after).slice(0, 3), ["2", "2", "2"]);
      }
    },

  "marks: an edit is told the marks it didn't see, so its Undo can put them back (LOCK-5.2)":
    async (camp) => {
      const { opened, one, other } = await marked(camp, (a) => [a], ["2", "2"]);
      const run = runOf(opened, [other, one]);
      const found = async (change: Change): Promise<unknown> => {
        const reply = await camp.records.save(change);
        assert.ok("answer" in reply, JSON.stringify(reply));
        return reply.answer.marksFound;
      };
      const locked = run.locked.with(0, "").with(1, "");
      assert.deepEqual(
        await found(editOf(opened, { ...run, locked })),
        [0, 1].map((b) => ({
          date: run.date,
          group: run.group,
          timeBlock: run.timeBlocks[b],
          mark: "2"
        }))
      );
      const now = await open(camp);
      assert.deepEqual(await found(editOf(now, runOf(now, [one, other]))), []);
    },

  "marks: a cell an edit changes twice is told as it was before the edit, not between (LOCK-5.2)":
    async (camp) => {
      const { opened, one, other } = await marked(camp, (a) => [a], [""]);
      const whole = runOf(opened, [other]);
      const again = { ...whole, before: whole.after, after: whole.before };
      const third = { ...whole, after: whole.after.with(0, "") };
      const reply = await camp.records.save(
        editOf(opened, whole, again, third)
      );
      assert.ok("answer" in reply, JSON.stringify(reply));
      assert.deepEqual(
        new Set(reply.answer.marksFound.map(({ mark }) => mark)),
        new Set([""]),
        `${one} was there, with no mark`
      );
    },

  "marks: an Undo that didn't see a cell's mark is a change since, one that did leaves its own (LOCK-5.2)":
    async (camp) => {
      const { opened, other } = await marked(camp, (a) => [a], ["2"]);
      const run = runOf(opened, [other]);
      const none = run.after.map((): Mark => "");
      for (const saw of ["", "1", "3"] as const) {
        await refuses(
          camp,
          editOf(opened, { ...run, locked: none.with(0, saw), leaves: none }),
          {
            kind: "changedSince",
            problem: {
              says: "cellChangedSince",
              day: run.date,
              group: run.group,
              timeBlock: run.timeBlocks[0]
            }
          }
        );
      }
      await saved(camp, editOf(opened, { ...run, leaves: none.with(0, "3") }));
      assert.equal(marksNow(await open(camp))[0], "3");
    },

  "marks: Lock and Unlock leave a cell changed by hand": async (camp) => {
    const { opened } = await marked(camp, (one) => [one, one], ["2"]);
    const { day, group } = rowOf(opened);
    const where = { date: day.date, group };
    const after = async (lock: boolean): Promise<readonly Mark[]> => {
      await saved(camp, lockOf(await open(camp), lock, where));
      return marksNow(await open(camp)).slice(0, 3);
    };
    assert.deepEqual(await after(true), ["3", "1", ""]);
    assert.deepEqual(await after(false), ["2", "", ""]);
  },

  "by hand: all of it or none": async (camp) => {
    const { opened, other } = await begun(camp, (a) => [a]);
    const second = runOf(opened, [other], 1);
    const { before } = second;
    await refuses(
      camp,
      editOf(opened, runOf(opened, [other]), {
        ...second,
        before: before.map((_, b) => (b === 0 ? "A:never" : ""))
      }),
      {
        kind: "changedSince",
        problem: {
          says: "cellChangedSince",
          day: second.date,
          group: second.group,
          timeBlock: second.timeBlocks[0]
        }
      }
    );
  },

  "by hand, changed since: a cell someone else changed, or its lock, is named (LOCK-4.4)":
    async (camp) => {
      const { opened, one, other } = await begun(camp, (a) => [a]);
      const mine = editOf(opened, runOf(opened, ["", other]));
      const { day, group } = rowOf(opened);
      const failure = {
        kind: "changedSince",
        problem: {
          says: "cellChangedSince",
          day: day.date,
          group,
          timeBlock: day.blocks[1]?.id
        }
      };
      await saved(camp, editOf(opened, runOf(opened, [one, one], 0, [])));
      await refuses(camp, mine, failure);
      const { opened: again } = await begun(camp, (a) => [a]);
      await saved(
        camp,
        lockOf(again, true, {
          date: day.date,
          group,
          timeBlock: day.blocks[1]?.id ?? ""
        })
      );
      await refuses(camp, mine, failure);
    },

  "by hand, changed since: a placement someone made longer isn't cut": async (
    camp
  ) => {
    const { opened, one, other } = await begun(camp, (a) => [a]);
    const whole = runOf(opened, [other]);
    const first: Run = {
      ...whole,
      timeBlocks: whole.timeBlocks.slice(0, 1),
      before: [one],
      after: [other],
      locked: [""]
    };
    await saved(camp, editOf(opened, runOf(opened, [one, `^${one}`], 0, [])));
    await refuses(camp, editOf(opened, first), {
      kind: "changedSince",
      problem: {
        says: "cellChangedSince",
        day: whole.date,
        group: whole.group,
        timeBlock: whole.timeBlocks[1]
      }
    });
  },

  "by hand: someone else's change elsewhere doesn't stop it, and isn't passed off as seen":
    async (camp) => {
      const { opened, one, other } = await begun(camp, (a) => [a]);
      await saved(camp, editOf(opened, runOf(opened, [one], 1, [])));
      const seen = await saved(camp, editOf(opened, runOf(opened, [other])));
      assert.equal(seen, opened.seen, "read again to see theirs");
      const after = await open(camp);
      assert.notEqual(after.seen, seen);
      assert.equal(rowOf(after, 0).slots[0], other);
      assert.equal(rowOf(after, 1).slots[0], one);
    },

  "by hand: a second part of one change goes on from what the first left":
    async (camp) => {
      const { opened, one, other } = await begun(camp, (a) => [a]);
      const first = runOf(opened, [other]);
      const { after } = first;
      const second = {
        ...runOf(opened, ["", one]),
        before: after,
        locked: after.map((slot) => markOf(false, slot !== ""))
      };
      const late = await camp.records.save(
        editOf(opened, first, { ...second, before: first.before })
      );
      assert.ok("failure" in late && late.failure.kind === "changedSince");
      await saved(camp, editOf(opened, first, second));
      const { slots, marks } = rowOf(await open(camp));
      assert.deepEqual(
        slots,
        after.map((_, b) => (b === 1 ? one : ""))
      );
      assert.deepEqual(
        marks,
        after.map((_, b) => (b === 1 ? "2" : ""))
      );
    },

  "by hand: setup changed since doesn't stop it, and isn't passed off as seen (GEN-9.9)":
    async (camp) => {
      const { opened: full, other } = await begun(camp, (a) => [a]);
      // Off the day, so that it is placed anew and takes the name setup gives it now.
      const groups = full.schedule.days[0]?.groups ?? [];
      await saved(
        camp,
        editOf(full, ...groups.map((_, g) => runOf(full, [], g, [])))
      );
      const opened = await open(camp);
      await camp.changeSetup();
      const seen = await saved(camp, editOf(opened, runOf(opened, [other])));
      assert.equal(seen, opened.seen);
      const { activities, schedule } = await open(camp);
      const name = activities.find(({ id }) => `A:${id}` === other)?.name;
      assert.ok(
        schedule.days[0]?.items.some((item) => item.name === name),
        "called what setup calls it now"
      );
    },

  "by hand, no answer: the same change sent again is safe (CORE-6.26)": async (
    camp
  ) => {
    const { opened, one, other } = await begun(camp, (a) => [a]);
    for (const change of [
      editOf(opened, runOf(opened, ["", other, `^${other}`])),
      editOf(opened, runOf(opened, [one, other], 0, [true]))
    ]) {
      const from = await begun(camp, (a) => [a]);
      assert.deepEqual(await camp.repliesLost.save(change), {
        failure: { kind: "noAnswer" }
      });
      const once = await open(camp);
      assert.notEqual(once.seen, from.opened.seen);
      await saved(camp, change);
      assert.deepEqual(await open(camp), once);
    }
  },

  "by hand, sent again after someone else's lock: answered with its sender's own `seen` (LOCK-4.4)":
    async (camp) => {
      const { opened, one, other } = await begun(camp, (a) => [a]);
      const change = editOf(opened, runOf(opened, [one, other]));
      await saved(camp, change);
      const now = await open(camp);
      const { day, group } = rowOf(now, 1);
      await saved(camp, lockOf(now, true, { date: day.date, group }));
      const locked = await open(camp);
      assert.notEqual(locked.seen, now.seen);
      assert.equal(await saved(camp, change), opened.seen);
      assert.deepEqual(await open(camp), locked);
    },

  "by hand, someone else made it already: answered as nothing written, so no Undo takes theirs out (LOCK-5.2)":
    async (camp) => {
      const { opened, other } = await begun(camp, (a) => [a]);
      const change = editOf(opened, runOf(opened, [other]));
      const theirs = await camp.records.save(change);
      assert.ok("answer" in theirs && !theirs.answer.nothingWritten);
      const now = await open(camp);
      const mine = await camp.records.save(change);
      assert.ok("answer" in mine, JSON.stringify(mine));
      assert.equal(mine.answer.nothingWritten, true);
      assert.deepEqual(await open(camp), now);
    },

  "by hand, refused: what no screen sends": async (camp) => {
    const { opened, one } = await begun(camp, (a) => [a]);
    const run = runOf(opened, ["", one]);
    const wrong = (field: string): object => ({
      kind: "refused",
      problem: { says: "notThisWeek", field }
    });
    await refuses(camp, editOf(opened), wrong("runs"));
    const spoiltRuns: readonly (readonly [string, Partial<Run>])[] = [
      ["runs[0].date", { date: "2099-07-05" }],
      ["runs[0].timeBlocks", { after: run.after.slice(1) }],
      ["runs[0].timeBlocks", { locked: [] }],
      ["runs[0].timeBlocks", { leaves: ["1"] }],
      ["runs[0].after[0]", { after: run.after.with(0, `^${one}`) }],
      ["runs[0].after[3]", { after: run.after.with(3, `^${one}`) }]
    ];
    for (const [field, spoilt] of spoiltRuns) {
      await refuses(camp, editOf(opened, { ...run, ...spoilt }), wrong(field));
    }
    await refuses(
      camp,
      editOf(opened, { ...run, after: run.after.with(0, "A:nobody") }),
      {
        kind: "refused",
        problem: { says: "notSetUp", activity: "nobody", kind: "A" }
      }
    );
    // An Undo is no way round it: setup no longer has what it would put back.
    await refuses(
      camp,
      editOf(opened, {
        ...run,
        after: run.after.with(0, "A:nobody"),
        leaves: run.locked
      }),
      {
        kind: "refused",
        problem: { says: "notSetUp", activity: "nobody", kind: "A" }
      }
    );
    await refuses(
      camp,
      { ...editOf(opened, run), what: "nonsense" } as unknown as Change,
      { kind: "refused", problem: { says: "requestMissing", field: "what" } }
    );
  },

  "by hand, refused: a week not built yet (LOCK-1.2)": async (camp) => {
    const opened = await open(camp);
    const { program, week } = camp.week;
    const failure = {
      kind: "refused",
      problem: { says: "notBuiltYet", program, week }
    };
    const activity = `A:${opened.activities[0]?.id ?? ""}`;
    await refuses(camp, editOf(opened, runOf(opened, [activity])), failure);
    const { day } = rowOf(opened);
    await refuses(camp, lockOf(opened, true, { date: day.date }), failure);
  },

  "locks: one cell, an empty one too, and a placement whole (LOCK-1.2, LOCK-4.1)":
    async (camp) => {
      const { opened } = await begun(camp, (a) => [a, `^${a}`]);
      const { day, group } = rowOf(opened);
      const at = (b: number): Partial<LockChange> => ({
        date: day.date,
        group,
        timeBlock: day.blocks[b]?.id ?? ""
      });
      const seen = await saved(camp, lockOf(opened, true, at(1)));
      await saved(camp, lockOf({ ...opened, seen }, true, at(3)));
      const now = await open(camp);
      assert.equal(shown(rowOf(now))[1].slice(0, 4), "11-1");
      assert.deepEqual(rowOf(now).slots, rowOf(opened).slots);
      await saved(camp, lockOf(now, false, at(0)));
      assert.equal(shown(rowOf(await open(camp)))[1].slice(0, 4), "---1");
    },

  "locks: a group's day locks what is placed, never a set time or an Open cell (LOCK-1.3)":
    async (camp) => {
      await camp.setLunch();
      const { opened } = await begun(camp, (a) => [a, "F:lunch", ""]);
      const { day, group } = rowOf(opened);
      const where = { date: day.date, group };
      await saved(camp, lockOf(opened, true, where));
      const now = await open(camp);
      assert.equal(shown(rowOf(now))[1].slice(0, 3), "1--");
      assert.equal(rowOf(now, 1).locks.includes(true), false, "no other group");
      await saved(camp, lockOf(now, false, where));
      assert.deepEqual(
        (await open(camp)).schedule.days[0]?.locks,
        opened.schedule.days[0]?.locks
      );
    },

  "locks: refused from an older week, and safe to send again": async (camp) => {
    const { opened, other } = await begun(camp, (a) => [a]);
    const { day, group } = rowOf(opened);
    const change = lockOf(opened, true, { date: day.date, group });
    assert.deepEqual(await camp.repliesLost.save(change), {
      failure: { kind: "noAnswer" }
    });
    const once = await open(camp);
    await saved(camp, change);
    assert.deepEqual(await open(camp), once);
    await saved(camp, editOf(once, runOf(once, [other], 1, [])));
    const { program, week } = camp.week;
    await refuses(
      camp,
      { ...change, lock: false },
      {
        kind: "changedSince",
        problem: { says: "weekChangedSince", program, week }
      }
    );
  },

  "locks, refused: no cell of this week": async (camp) => {
    const { opened } = await begun(camp, (a) => [a]);
    const { day } = rowOf(opened);
    const failure = {
      kind: "refused",
      problem: { says: "notThisWeek", field: "timeBlock" }
    };
    for (const where of [
      {},
      { group: "nobody" },
      { date: "2099-07-05" },
      { date: day.date, timeBlock: day.blocks[0]?.id ?? "" }
    ]) {
      await refuses(camp, lockOf(opened, true, where), failure);
    }
  },

  "by hand: the engine's reason for a cell goes once a person changed it":
    async (camp) => {
      const before = await open(camp);
      const { day, group } = rowOf(before);
      const built = camp.built(before, 1);
      const note = (b: number): [string, string, string, "full"] => [
        day.date,
        group,
        day.blocks[b]?.id ?? "",
        "full"
      ];
      await saved(camp, {
        ...built,
        notes: {
          v: 1,
          open: [note(0), note(1)],
          blank: [],
          floor: { kind: "emptier", name: "Week 1", built: 2, imported: 3 },
          cut: 0
        }
      });
      const opened = await open(camp);
      assert.deepEqual(opened.schedule.notes?.floor, {
        kind: "emptier",
        name: "Week 1",
        built: 2,
        imported: 3
      });
      const whole = runOf(opened, []);
      const { slots } = rowOf(opened);
      // As many cells as the first placement is long, and never the last.
      const length = slots.findIndex(
        (slot, b) => b > 0 && !slot.startsWith("^")
      );
      const cut = <T>(list: readonly T[]): T[] => list.slice(0, length);
      const activity = opened.activities.find(
        ({ id }) => `A:${id}` !== slots[0]
      );
      await saved(
        camp,
        editOf(opened, {
          ...whole,
          timeBlocks: cut(whole.timeBlocks),
          before: cut(whole.before),
          after: cut(whole.after).with(0, `A:${activity?.id ?? ""}`),
          locked: cut(whole.locked)
        })
      );
      assert.deepEqual(
        (await open(camp)).schedule.notes?.open,
        [note(0), note(1)].slice(length)
      );
      // Its counts are the build's.
      assert.equal((await open(camp)).schedule.notes?.floor, null);
    }
};

/** A build that takes the last block off a longer activity marked on its first block alone. */
const shortened =
  (mark: Mark, says: "cellByHand" | "cellLocked") =>
  async (camp: CampUnderTest): Promise<void> => {
    const { opened } = await marked(camp, (a) => [a, `^${a}`, `^${a}`], [
      mark,
      "",
      ""
    ]);
    const { day, group } = rowOf(opened);
    const days = opened.schedule.days.map(({ date, items, rows }, d) => ({
      date,
      items,
      rows: rows.map((row, g) =>
        d === 0 && g === 0 ? row.split(",").with(2, "").join(",") : row
      )
    }));
    await refuses(
      camp,
      { ...camp.built(opened, 2), days },
      {
        kind: "refused",
        problem: { says, day: day.date, group, timeBlock: day.blocks[2]?.id }
      }
    );
  };

/** Builds no Shoresh as it is now sends, for the places that check one (the stand-in doesn't). */
export const shorterBuildCases: typeof byHandCases = {
  "refused: a build that shortens an activity changed by hand on its first block alone (LOCK-4.1)":
    shortened("2", "cellByHand"),
  "refused: a build that shortens an activity locked on its first block alone (LOCK-4.1)":
    shortened("1", "cellLocked")
};
