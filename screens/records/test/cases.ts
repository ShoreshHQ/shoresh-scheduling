/**
 * What every place that keeps camp records must do, whichever it is (records.ts). A place's own
 * tests make a `CampUnderTest` and run these on it: `cloudflare/test/records.test.ts` today, a
 * Salesforce adapter's next. Nothing here knows where the records are.
 */
import assert from "node:assert/strict";
import type {
  BuiltWeekSave,
  CampRecords,
  DayCells,
  Item,
  Notes,
  OpenedWeek,
  WhatToRead
} from "../records.ts";
import { marksIn, slotsIn } from "../slots.ts";

/** A made-up camp, new for each case, with one started week nobody has built yet. */
export interface CampUnderTest {
  readonly week: WhatToRead;
  readonly records: CampRecords;
  /** The same records down a line that drops every reply on its way back. */
  readonly repliesLost: CampRecords;
  /** The same records down a line nothing gets through. */
  readonly unreachable: CampRecords;
  /** A week Generate could have built from it: `option` 1, 2 and 3 are different weeks. */
  readonly built: (opened: OpenedWeek, option: number) => BuiltWeekSave;
  /** Locks a group's first cell on a day, each by where it is in the week, as a person does. */
  readonly lock: (day: number, group: number) => Promise<void>;
  /**
   * Puts Lunch, a Fixed activity, in the first group's second time block on the first day, lasting
   * this many time blocks (one unless said).
   */
  readonly setLunch: (periods?: number) => Promise<void>;
  /** Changes the season's setup, as another person at another screen does: every activity's name, to one with markup in it. */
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

/** Each of these saves is refused for this, and leaves the week as it was. */
async function refusedEach(
  camp: CampUnderTest,
  saves: readonly (readonly [string, BuiltWeekSave, object])[]
): Promise<void> {
  await unchanged(camp, async () => {
    for (const [what, change, problem] of saves) {
      assert.deepEqual(
        await camp.records.save(change),
        { failure: { kind: "refused", problem } },
        what
      );
    }
  });
}

/** The change with its first day's cells changed. */
function firstDay(
  change: BuiltWeekSave,
  spoil: (day: DayCells) => Partial<DayCells>
): BuiltWeekSave {
  return {
    ...change,
    days: change.days.map((day, d) =>
      d === 0 ? { ...day, ...spoil(day) } : day
    )
  };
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

  "saved: built again after an activity is renamed, it has its new name":
    async (camp) => {
      await camp.records.save(camp.built(await open(camp), 1));
      await camp.changeSetup();
      const renamed = await open(camp);
      const change = camp.built(renamed, 1);
      assert.ok("answer" in (await camp.records.save(change)));
      const { activities, schedule } = await open(camp);
      assert.deepEqual(
        schedule.days.map(({ items }) => items),
        change.days.map(({ items }) => items)
      );
      const names = new Set(activities.map(({ name }) => name));
      // An activity is called what setup calls it; a fixed one or an elective set has its own name.
      const kept = schedule.days
        .flatMap(({ items }) => items)
        .filter(({ kind }) => kind === "A");
      assert.ok(kept.length > 0);
      assert.deepEqual(
        kept.filter(({ name }) => !names.has(name)),
        []
      );
    },

  "refused: a locked cell stays, whichever day and group it is in": async (
    camp
  ) => {
    const before = await open(camp);
    const unlocked = camp.built(before, 1);
    const last = before.schedule.days.length - 1;
    const lastGroup = (before.schedule.days[last]?.groups.length ?? 0) - 1;
    // The later one first, so the earlier isn't what refuses it.
    for (const [d, g] of [
      [last, lastGroup],
      [0, 0]
    ] as const) {
      await camp.lock(d, g);
      const { seen, schedule } = await open(camp);
      const day = schedule.days[d];
      await refusedEach(camp, [
        [
          `day ${String(d)}`,
          { ...unlocked, seen },
          {
            says: "cellLocked",
            day: day?.date,
            group: day?.groups[g]?.id,
            timeBlock: day?.blocks[0]?.id
          }
        ]
      ]);
    }
  },

  "refused: a build that takes a cell changed by hand for its own": async (
    camp
  ) => {
    await camp.records.save(camp.built(await open(camp), 1));
    const { season, program, week, seen, schedule } = await open(camp);
    const [day] = schedule.days;
    const [group] = day?.groups ?? [];
    assert.ok(day && group);
    const slots = slotsIn(day, 0);
    const first = slots.findIndex((slot) => slot !== "");
    assert.notEqual(first, -1);
    const reply = await camp.records.save({
      what: "handEdit",
      season: season.id,
      program: program.id,
      week: week.id,
      seen,
      runs: [
        {
          date: day.date,
          group: group.id,
          timeBlocks: day.blocks.map(({ id }) => id),
          before: slots,
          after: slots,
          locked: marksIn(day, 0),
          leaves: slots.map((slot) => (slot === "" ? "" : "2"))
        }
      ],
      items: []
    });
    assert.ok("answer" in reply, JSON.stringify(reply));
    // As a page that can't read the mark builds: it empties the cells and fills them its own way.
    await refusedEach(camp, [
      [
        "emptied",
        firstDay(camp.built(await open(camp), 1), ({ rows }) => ({
          rows: rows.with(0, slots.map(() => "").join(","))
        })),
        {
          day: day.date,
          group: group.id,
          timeBlock: day.blocks[first]?.id,
          says: "cellByHand"
        }
      ]
    ]);
  },

  "refused: a set time stays where it is and as it is": async (camp) => {
    await camp.setLunch();
    const opened = await open(camp);
    const [day] = opened.schedule.days;
    const built = camp.built(opened, 1);
    const lunch = built.days[0]?.items.find(({ kind }) => kind === "F");
    assert.ok(lunch, "Generate keeps it");
    const stays = {
      says: "staysWhereItIs",
      day: day?.date,
      group: day?.groups[0]?.id,
      timeBlock: day?.blocks[1]?.id
    };
    const put = (one: Partial<Item>): BuiltWeekSave =>
      firstDay(built, ({ items }) => ({
        items: items.map((item) =>
          item === lunch ? { ...item, ...one } : item
        )
      }));
    const extra = built.days[0]?.items.length ?? 0;
    await refusedEach(camp, [
      ["renamed", put({ name: "Not lunch" }), stays],
      ["another one", put({ id: "another" }), stays],
      ["another kind", put({ kind: "R" }), stays],
      [
        "taken away",
        firstDay(built, ({ items, rows }) => ({
          items: items.filter((item) => item !== lunch),
          rows: rows.map((row) => row.replace(/[^,]+/g, ""))
        })),
        stays
      ],
      [
        "one no cell uses",
        firstDay(built, ({ items }) => ({
          items: [...items, { ...lunch, id: "unused", name: "Unused" }]
        })),
        { says: "notThisWeek", field: `days[0].items[${String(extra)}]` }
      ]
    ]);
    assert.ok("answer" in (await camp.records.save(built)));
  },

  "refused: a set time of two periods can't be shortened or split": async (
    camp
  ) => {
    await camp.setLunch(2);
    const opened = await open(camp);
    const [day] = opened.schedule.days;
    const built = camp.built(opened, 1);
    const lunch =
      (built.days[0]?.items.findIndex(({ kind }) => kind === "F") ?? -1) + 1;
    assert.ok(lunch > 0, "Generate keeps it");
    const cells = (built.days[0]?.rows[0] ?? "").split(",");
    assert.deepEqual(cells.slice(1, 3), [String(lunch), "^"]);
    const change = (second: string): BuiltWeekSave =>
      firstDay(built, ({ rows }) => ({
        rows: rows.map((row, g) =>
          g === 0
            ? cells.map((cell, b) => (b === 2 ? second : cell)).join(",")
            : row
        )
      }));
    const stays = {
      says: "staysWhereItIs",
      day: day?.date,
      group: day?.groups[0]?.id,
      timeBlock: day?.blocks[2]?.id
    };
    await refusedEach(camp, [
      ["shortened to one period", change(""), stays],
      ["split in two, the second a new start", change(String(lunch)), stays]
    ]);
    assert.ok("answer" in (await camp.records.save(built)));
  },

  "refused: a set time can't be stretched over the cell after it": async (
    camp
  ) => {
    await camp.setLunch();
    const opened = await open(camp);
    const [day] = opened.schedule.days;
    const built = camp.built(opened, 1);
    const lunch =
      (built.days[0]?.items.findIndex(({ kind }) => kind === "F") ?? -1) + 1;
    assert.ok(lunch > 0, "Generate keeps it");
    const cells = (built.days[0]?.rows[0] ?? "").split(",");
    assert.equal(cells[1], String(lunch));
    assert.notEqual(cells[2], "^", "one period, as set");
    const stretched = firstDay(built, ({ rows }) => ({
      rows: rows.map((row, g) =>
        g === 0 ? cells.map((cell, b) => (b === 2 ? "^" : cell)).join(",") : row
      )
    }));
    await refusedEach(camp, [
      [
        "lunch carried on into the cell after it",
        stretched,
        {
          says: "staysWhereItIs",
          day: day?.date,
          group: day?.groups[0]?.id,
          timeBlock: day?.blocks[2]?.id
        }
      ]
    ]);
    assert.ok("answer" in (await camp.records.save(built)));
  },

  "refused: a grid that isn't the week's": async (camp) => {
    const built = camp.built(await open(camp), 1);
    const { days } = built;
    const wide = (days[0]?.rows[0] ?? "").split(",").length;
    const rowOf = (...cells: string[]): string =>
      Array.from({ length: wide }, (_, b) => cells[b] ?? "").join(",");
    const rows = (spoil: (row: string) => string): BuiltWeekSave =>
      firstDay(built, (day) => ({ rows: day.rows.map(spoil) }));
    const whole = { says: "notThisWeek", field: "days" };
    const firstRow = { says: "notThisWeek", field: "days[0].rows[0]" };
    const past = String((days[0]?.items.length ?? 0) + 1);
    await refusedEach(camp, [
      ["a day short", { ...built, days: days.slice(1) }, whole],
      [
        "a day too many",
        {
          ...built,
          days: [...days, { date: "2099-07-20", items: [], rows: [] }]
        },
        whole
      ],
      [
        "a day of another week",
        firstDay(built, () => ({ date: "2099-07-05" })),
        whole
      ],
      ["its days out of order", { ...built, days: days.toReversed() }, whole],
      [
        "a group short",
        firstDay(built, (day) => ({ rows: day.rows.slice(1) })),
        { says: "notThisWeek", field: "days[0].rows" }
      ],
      ["a time block too many", rows((row) => `${row},`), firstRow],
      ["a cell one past the last item", rows(() => rowOf(past)), firstRow],
      ["a row that starts by carrying on", rows(() => rowOf("^")), firstRow],
      [
        "a cell carrying on from an Open one",
        rows(() => rowOf("", "^")),
        firstRow
      ]
    ]);
  },

  "refused: an activity that isn't set up": async (camp) => {
    const built = camp.built(await open(camp), 1);
    const adding = (id: string | null): BuiltWeekSave =>
      firstDay(built, ({ items }) => ({
        items: [...items, { kind: "A", id, name: "Nobody's" }]
      }));
    await refusedEach(camp, [
      ["by id", adding("nobody"), { says: "notSetUp", activity: "nobody" }],
      ["by name", adding(null), { says: "notSetUp", activity: "Nobody's" }]
    ]);
  },

  "restored: a week of the camp's own has back an activity no longer set up, and nothing else unasked":
    async (camp) => {
      const built = camp.built(await open(camp), 1);
      const adding = (id: string, name: string): BuiltWeekSave =>
        firstDay(built, ({ items }) => ({
          items: [...items, { kind: "A", id, name }]
        }));
      const version = adding("gone", "Archery");
      await refusedEach(camp, [
        ["built", version, { says: "notSetUp", activity: "gone" }]
      ]);
      const back = await camp.records.save({
        ...version,
        what: "restoredWeek"
      });
      assert.ok("answer" in back, JSON.stringify(back));
      const now = await open(camp);
      assert.deepEqual(now.schedule.days[0]?.items.at(-1), {
        kind: "A",
        id: "gone",
        name: "Archery"
      });
      // There now, it may stay; another still can't come.
      const { seen } = now;
      assert.ok(
        "answer" in (await camp.records.save({ ...version, option: 2, seen }))
      );
      const again = await open(camp);
      await refusedEach(camp, [
        [
          "another",
          { ...adding("nobody", "Nobody's"), seen: again.seen },
          { says: "notSetUp", activity: "nobody" }
        ]
      ]);
    },

  "restored: everything else a built week is held to, it is too": async (
    camp
  ) => {
    const before = await open(camp);
    const unlocked = camp.built(before, 1);
    await camp.lock(0, 0);
    const { seen, schedule } = await open(camp);
    const [day] = schedule.days;
    const restored = { ...unlocked, what: "restoredWeek", seen } as const;
    const spoiled = (spoil: Parameters<typeof firstDay>[1]) => ({
      ...restored,
      days: firstDay(unlocked, spoil).days
    });
    const items = unlocked.days[0]?.items.length ?? 0;
    await unchanged(camp, async () => {
      for (const [change, problem] of [
        [
          restored,
          {
            says: "cellLocked",
            day: day?.date,
            group: day?.groups[0]?.id,
            timeBlock: day?.blocks[0]?.id
          }
        ],
        [
          { ...restored, days: restored.days.slice(1) },
          { says: "notThisWeek", field: "days" }
        ],
        [
          spoiled(({ rows }) => ({ rows: rows.slice(1) })),
          { says: "notThisWeek", field: "days[0].rows" }
        ],
        [
          spoiled(({ rows: [first, ...rows] }) => ({
            rows: [`${first ?? ""},`, ...rows]
          })),
          { says: "notThisWeek", field: "days[0].rows[0]" }
        ],
        // A set time it lists must be in some cell.
        [
          spoiled((day) => ({
            items: [...day.items, { kind: "F", id: "lunch", name: "Lunch" }]
          })),
          { says: "notThisWeek", field: `days[0].items[${String(items)}]` }
        ]
      ] as const) {
        assert.deepEqual(await camp.records.save(change), {
          failure: { kind: "refused", problem }
        });
      }
      const stale = await camp.records.save({ ...restored, seen: "an.older" });
      assert.ok("failure" in stale && stale.failure.kind === "changedSince");
    });
  },

  'refused: an id with a "|" in it': async (camp) => {
    const built = camp.built(await open(camp), 1);
    const at = built.days[0]?.items.length ?? 0;
    const change = firstDay(built, ({ items }) => ({
      items: [...items, { kind: "A", id: "a|b", name: "Swim" }]
    }));
    await refusedEach(camp, [
      [
        "an activity's",
        change,
        { says: "requestMissing", field: `days[0].items[${String(at)}].id` }
      ]
    ]);
  },

  "refused: notes about another week, or for no reason Shoresh gives": async (
    camp
  ) => {
    const opened = await open(camp);
    const built = camp.built(opened, 1);
    const [day] = opened.schedule.days;
    const cell = [
      day?.date ?? "",
      day?.groups[0]?.id ?? "",
      day?.blocks[0]?.id ?? "",
      "full"
    ];
    const noting = (...row: string[]): BuiltWeekSave => ({
      ...built,
      notes: {
        v: 1,
        // As text: a wrong reason isn't one the types let through.
        open: [cell, row] as unknown as Notes["open"],
        blank: [],
        floor: null,
        cut: 0
      }
    });
    const but = (at: number, is: string): string[] => cell.with(at, is);
    const problem = { says: "notThisWeek", field: "notes.open[1]" };
    await refusedEach(camp, [
      ["a day", noting(...but(0, "2099-07-05")), problem],
      ["a group", noting(...but(1, "nobody")), problem],
      ["a time block", noting(...but(2, "never")), problem],
      [
        "the group it was left short for",
        noting(...cell, "nobody", opened.activities[0]?.id ?? ""),
        problem
      ],
      [
        "the activity it was left short for",
        noting(...cell, day?.groups[0]?.id ?? "", "nobody"),
        problem
      ],
      [
        "a reason",
        noting(...but(3, "because")),
        { says: "requestMissing", field: "notes.open[1][3]" }
      ]
    ]);
  },

  "refused, several things wrong: the days, each day's cells, the notes, then what stays, day by day":
    async (camp) => {
      const before = await open(camp);
      const unlocked = camp.built(before, 1);
      await camp.setLunch();
      await camp.lock(1, 0);
      const opened = await open(camp);
      const { days } = opened.schedule;
      const last = days.length - 1;
      const shut = { seen: opened.seen, option: 1 };
      const note = (group: string): Notes => ({
        v: 1,
        open: [
          [days[0]?.date ?? "", group, days[0]?.blocks[0]?.id ?? "", "full"]
        ],
        blank: [],
        floor: null,
        cut: 0
      });
      // Made before Lunch and the lock were there: it moves both.
      const moves = { ...unlocked, ...shut, notes: note("nobody") };
      const short = {
        ...moves,
        days: moves.days.map((day, d) =>
          d === last ? { ...day, rows: day.rows.slice(1) } : day
        )
      };
      await refusedEach(camp, [
        [
          "all of it",
          { ...short, days: short.days.toReversed() },
          { says: "notThisWeek", field: "days" }
        ],
        [
          "the last day's cells",
          short,
          { says: "notThisWeek", field: `days[${String(last)}].rows` }
        ],
        ["the notes", moves, { says: "notThisWeek", field: "notes.open[0]" }],
        [
          "the first day's set time, before the second's lock",
          { ...moves, notes: null },
          {
            says: "staysWhereItIs",
            day: days[0]?.date,
            group: days[0]?.groups[0]?.id,
            timeBlock: days[0]?.blocks[1]?.id
          }
        ]
      ]);
    },

  "refused, a lock and a set time in one group's day: the lock is said (LOCK-4.13)":
    async (camp) => {
      const unlocked = camp.built(await open(camp), 1);
      await camp.setLunch();
      await camp.lock(0, 0);
      const { seen, schedule } = await open(camp);
      const [day] = schedule.days;
      assert.ok(day && slotsIn(day, 0)[1] === "F:lunch");
      await refusedEach(camp, [
        [
          "both moved",
          { ...unlocked, seen },
          {
            says: "cellLocked",
            day: day.date,
            group: day.groups[0]?.id,
            timeBlock: day.blocks[0]?.id
          }
        ]
      ]);
    },

  "refused: a season, program or week that isn't there": async (camp) => {
    await unchanged(camp, async (opened) => {
      const built = camp.built(opened, 1);
      for (const other of ["season", "program", "week"].flatMap((which) =>
        ["nobody", `x' OR '1'='1`, `x" OR "1"="1`].map((id) => ({
          [which]: id
        }))
      )) {
        const { program, week } = { ...camp.week, ...other };
        const failure = {
          kind: "refused",
          problem: { says: "noSuchWeek", program, week }
        };
        const what = JSON.stringify(other);
        assert.deepEqual(
          await camp.records.read({ ...camp.week, ...other }),
          { failure },
          `read ${what}`
        );
        assert.deepEqual(
          await camp.records.save({ ...built, ...other }),
          { failure },
          `save ${what}`
        );
      }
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

  "changed since: a week saved again as it once was is still a newer one":
    async (camp) => {
      const before = await open(camp);
      const seen = [before.seen];
      for (const option of [1, 2, 1]) {
        const saved = await camp.records.save(
          camp.built({ ...before, seen: seen.at(-1) ?? "" }, option)
        );
        assert.ok("answer" in saved, JSON.stringify(saved));
        seen.push(saved.answer.seen);
      }
      assert.equal(new Set(seen).size, seen.length);
      await unchanged(camp, async () => {
        const late = await camp.records.save(
          camp.built({ ...before, seen: seen[1] ?? "" }, 3)
        );
        assert.ok("failure" in late, "the first save's seen is an old one");
        assert.equal(late.failure.kind, "changedSince");
      });
    },

  "changed since: nearly the same save again isn't the same save": async (
    camp
  ) => {
    const change = camp.built(await open(camp), 1);
    assert.ok("answer" in (await camp.records.save(change)));
    const [one, two] = change.days[0]?.items ?? [];
    assert.ok(one?.kind === "A" && two?.kind === "A");
    assert.notEqual(change.notes, null);
    await unchanged(camp, async () => {
      for (const [only, other] of [
        ["its notes", { ...change, notes: null }],
        ["its option", { ...change, option: 2 }],
        [
          "its items",
          firstDay(change, ({ items }) => ({
            items: [two, one, ...items.slice(2)]
          }))
        ]
      ] as const) {
        const reply = await camp.records.save(other);
        assert.ok("failure" in reply, `${only} differ`);
        assert.equal(reply.failure.kind, "changedSince");
      }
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
      // One brought back is held to it as one built is.
      for (const what of ["builtWeek", "restoredWeek"] as const) {
        assert.deepEqual(
          await camp.records.save({ ...camp.built(old, 1), what }),
          {
            failure: {
              kind: "changedSince",
              problem: {
                says: "setupChangedSince",
                program: camp.week.program,
                week: camp.week.week
              }
            }
          },
          what
        );
      }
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
    // Its own `seen` back: what is there now it hasn't read, whoever saved it.
    assert.deepEqual(again, { answer: { seen: change.seen } });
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
