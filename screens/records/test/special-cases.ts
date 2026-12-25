/**
 * What every place that keeps a season's setup must do with special days, special events and the
 * days they are on (ADR 0014): refuse what Salesforce refuses, in its words (Apex
 * `SpecialItemTriggerHandler`, `SpecialDateTriggerHandler`; `SpecialDaysTest`). Run on a
 * `SetupUnderTest` beside the cases in setup-cases.ts.
 */
import assert from "node:assert/strict";
import type { OpenedSetup, SentRow } from "../setup.ts";
import {
  add,
  CARNIVAL,
  COLOR_WAR,
  full,
  gone,
  notAllowed,
  open,
  PLAN,
  put,
  refusedEach,
  saved,
  type SetupUnderTest
} from "./setup-cases.ts";

const onDay = (
  id: string,
  on: Partial<SentRow<"specialDates">>
): SentRow<"specialDates"> => ({
  id,
  week: "week-4",
  day: "Tuesday",
  specialDay: null,
  specialEvent: null,
  ...on
});
const war = { specialDay: "color-war" };
const carnival = { specialEvent: "carnival" };
const idsOf = (rows: readonly { readonly id: string }[]): string[] =>
  rows.map(({ id }) => id).sort();

/** The season's own row, changed. */
const numbered = async (camp: SetupUnderTest): Promise<OpenedSetup> => {
  const now = await open(camp.setup);
  await saved(camp, now, put("seasons", { ...now.season, numberedDays: true }));
  return open(camp.setup);
};

export const specialCases: Readonly<
  Record<string, (camp: SetupUnderTest) => Promise<void>>
> = {
  "a special day's name is its own among the season's special days, and an event's among its events":
    async (camp) => {
      await full(camp);
      await refusedEach(camp, [
        [
          "a day, whatever its capitals and spaces",
          [
            add("specialDays", { ...COLOR_WAR, id: "two", name: " color WAR " })
          ],
          notAllowed(
            "specialDays",
            "two",
            'There is already a special day called " color WAR " in this season.',
            "name"
          )
        ],
        [
          "an event",
          [add("specialEvents", { ...CARNIVAL, id: "two" })],
          notAllowed(
            "specialEvents",
            "two",
            'There is already a special event called "Carnival" in this season.',
            "name"
          )
        ]
      ]);
      // One of each may have the same name, and two may swap theirs.
      await saved(
        camp,
        await open(camp.setup),
        add("specialEvents", { ...CARNIVAL, id: "two", name: "Color War" })
      );
      await saved(
        camp,
        await open(camp.setup),
        put("specialEvents", { ...CARNIVAL, name: "Color War" }),
        put("specialEvents", { ...CARNIVAL, id: "two", name: "Carnival" })
      );
      const { specialEvents } = await open(camp.setup);
      assert.deepEqual(
        specialEvents.map(({ id, name }) => [id, name]),
        [
          ["carnival", "Color War"],
          ["two", "Carnival"]
        ]
      );
    },

  "notes too long are refused, and blank ones are none": async (camp) => {
    const before = await full(camp);
    await refusedEach(camp, [
      [
        "32769",
        [put("specialDays", { ...COLOR_WAR, notes: "x".repeat(32_769) })],
        notAllowed(
          "specialDays",
          "color-war",
          '"Color War": Something typed is too long. Shorten it and save again.',
          "notes"
        )
      ]
    ]);
    await saved(
      camp,
      before,
      put("specialDays", { ...COLOR_WAR, notes: "  " }),
      put("specialEvents", { ...CARNIVAL, notes: "x".repeat(32_768) })
    );
    const { specialDays, specialEvents } = await open(camp.setup);
    assert.equal(specialDays[0]?.notes, null);
    assert.equal(specialEvents[0]?.notes?.length, 32_768);
  },

  "a schedule whose cells can't be told is refused, and one that can comes back as it was":
    async (camp) => {
      const before = await full(camp);
      const wrong: readonly (readonly [string, readonly string[]])[] = [
        ["a row too few", ["1,^"]],
        ["a cell too few", ["1,^", ""]],
        ["an item that isn't there", ["2,", ","]],
        ["carrying on from nothing", ["^,", ","]]
      ];
      for (const [what, rows] of wrong) {
        const plan = { ...PLAN, rows: [...rows] };
        const answer = await camp.setup.save({
          what: "setup",
          season: before.season.id,
          seen: before.seen,
          rows: [put("specialDays", { ...COLOR_WAR, plan })]
        });
        assert.ok(
          "failure" in answer && answer.failure.kind === "refused",
          what
        );
        assert.match(answer.failure.problem.field ?? "", /plan\.rows$/, what);
      }
      const plan = { ...PLAN, revision: 2, rows: ["1,", ",1"] };
      await saved(camp, before, put("specialEvents", { ...CARNIVAL, plan }));
      const now = await (
        await camp.again()
      ).read({
        what: "setup",
        season: before.season.id
      });
      assert.ok("answer" in now);
      assert.deepEqual(now.answer.specialEvents[0]?.plan, plan);
      assert.deepEqual(now.answer.specialDays, before.specialDays);
    },

  "one is put only on a day its week has, and a day holds one special day":
    async (camp) => {
      await full(camp);
      const no = (id: string, words: string): object =>
        notAllowed("specialDates", id, words);
      await refusedEach(camp, [
        [
          "a day the week lacks",
          [add("specialDates", onDay("x", { ...war, day: "Sunday" }))],
          no("x", '"Week 4" has no Sunday.')
        ],
        [
          "a second special day",
          [
            add("specialDays", { ...COLOR_WAR, id: "zoo", name: "Zoo" }),
            add("specialDates", onDay("x", { specialDay: "zoo" }))
          ],
          no(
            "x",
            'Week 4 · Tuesday already has the special day "Color War". Take it off first, or choose another day.'
          )
        ],
        [
          "the same event twice",
          [add("specialDates", onDay("x", carnival))],
          no("x", "This special event is already on Week 4 · Tuesday.")
        ],
        [
          "nothing",
          [add("specialDates", onDay("x", {}))],
          no(
            "x",
            "Choose the special day or the special event to put on this day."
          )
        ],
        [
          "both",
          [
            add(
              "specialDates",
              onDay("x", { ...war, ...carnival, day: "Monday" })
            )
          ],
          no(
            "x",
            "Choose the special day or the special event to put on this day."
          )
        ]
      ]);
      // The same day and event go on another day, another week, and beside another event.
      await saved(
        camp,
        await open(camp.setup),
        add("specialEvents", { ...CARNIVAL, id: "fair", name: "Fair" }),
        add("specialDates", onDay("a", { ...war, day: "Monday" })),
        add("specialDates", onDay("b", { ...war, week: "week-3" })),
        add("specialDates", onDay("c", { ...carnival, week: "week-3" })),
        add("specialDates", onDay("d", { specialEvent: "fair" }))
      );
      assert.equal((await open(camp.setup)).specialDates.length, 6);
    },

  "WEEK-1.6: a season that numbers its days says them so": async (camp) => {
    await full(camp);
    await numbered(camp);
    await refusedEach(camp, [
      [
        "a second special day",
        [
          add("specialDays", { ...COLOR_WAR, id: "zoo", name: "Zoo" }),
          add("specialDates", onDay("x", { specialDay: "zoo" }))
        ],
        notAllowed(
          "specialDates",
          "x",
          'Week 4 · Day 2 already has the special day "Color War". Take it off first, or choose another day.'
        )
      ]
    ]);
  },

  "one that is on a day can't be deleted, its week can, and an event's location can't":
    async (camp) => {
      await full(camp);
      const inUse = (kind: string, id: string, by: string, row: string) => ({
        kind,
        id,
        by,
        row,
        says: "inUse"
      });
      await refusedEach(camp, [
        [
          "a special day",
          [gone("specialDays", "color-war")],
          inUse("specialDays", "color-war", "specialDates", "war-on-tuesday")
        ],
        [
          "an event",
          [gone("specialEvents", "carnival")],
          inUse(
            "specialEvents",
            "carnival",
            "specialDates",
            "carnival-on-tuesday"
          )
        ],
        [
          "a location only the event is at",
          [gone("fixedActivities", "lunch"), gone("locations", "hall")],
          inUse("locations", "hall", "specialEvents", "carnival")
        ]
      ]);
      // They come off the week's days with it, and stay (ADR 0014 choice 9).
      await saved(camp, await open(camp.setup), gone("weeks", "week-4"));
      const now = await open(camp.setup);
      assert.deepEqual(now.specialDates, []);
      assert.deepEqual(idsOf(now.specialDays), ["color-war"]);
      await saved(
        camp,
        now,
        gone("specialDays", "color-war"),
        gone("specialEvents", "carnival")
      );
      const { specialDays, specialEvents } = await open(camp.setup);
      assert.deepEqual([specialDays, specialEvents], [[], []]);
    }
};
