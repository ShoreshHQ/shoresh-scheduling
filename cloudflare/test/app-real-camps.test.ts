/** The camps a visitor opens (app/camps/): the size of real ones, each week nearly full, its electives with room. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { appCamps, testCamps } from "../app/camps.ts";
import { WEEKS } from "../app/camps/made-up.ts";
import type { CamperChoices } from "../app/door/elective-rows.ts";
import { ask, answerWith, campInThisTab, doorOver, tab } from "./app-doors.ts";
import { appModules } from "./app-modules.ts";
import { replyTo } from "./engine.ts";

const setupIn = (key: string) => {
  const file = appCamps().find((one) => one.key === key)?.file;
  const setup = file?.camp.seasons[0]?.setup;
  assert.ok(file && setup);
  return { file, setup };
};

/** Each camper's choices for one week. */
const choicesIn = (
  { rows }: ReturnType<typeof setupIn>["file"],
  week: string
): CamperChoices[] =>
  rows.flatMap((one) => {
    const row = one.row as CamperChoices;
    return one.kind === "camperChoices" && row.run === `run-${week}`
      ? [row]
      : [];
  });

it("a visitor and the walks choose from the same addresses", () => {
  const keys = ["small", "medium", "blank"];
  assert.deepEqual(
    appCamps().map(({ key }) => key),
    keys
  );
  assert.deepEqual(
    testCamps().map(({ key }) => key),
    // Its second program is only for the walks.
    [...keys, "two-programs"]
  );
});

it("both programs' days end when the Small Camp's does", () => {
  const ends = (key: string): string[] => {
    const camp = testCamps().find((one) => one.key === key);
    const setup = camp?.file.camp.seasons[0]?.setup;
    assert.ok(setup);
    return setup.programs.map(
      ({ id }) =>
        setup.timeBlocks
          .filter(({ program }) => program === id)
          .map(({ endTime }) => endTime)
          .sort()
          .at(-1) ?? ""
    );
  };
  const [small] = appCamps();
  assert.equal(small?.key, "small");
  const dayEnds = small.file.camp.seasons[0]?.setup.timeBlocks.at(-1)?.endTime;
  assert.deepEqual(ends("two-programs"), [dayEnds, dayEnds]);
});

for (const [key, about, bunks, keptForRain] of [
  ["small", 150, 11, 5],
  ["medium", 300, 22, 6]
] as const) {
  describe(`the ${key} camp`, () => {
    const { file, setup } = setupIn(key);

    it(`has about ${String(about)} campers a week, for ${String(WEEKS)} weeks in a row`, () => {
      assert.equal(setup.groups.length, bunks);
      for (const { id, name } of setup.weeks) {
        const campers = new Set(choicesIn(file, id).map((one) => one.camper));
        assert.ok(
          Math.abs(campers.size - about) <= about / 10,
          `${name}: ${String(campers.size)} campers`
        );
      }
      assert.equal(setup.weeks.length, 8);
      const days = setup.weeks.map(({ startDate, endDate }, at) => {
        const [start, end] = [startDate, endDate].map((one) =>
          Date.parse(`${one}T00:00:00Z`)
        );
        assert.ok(start !== undefined && end !== undefined);
        const first = Date.parse(
          `${setup.weeks[0]?.startDate ?? ""}T00:00:00Z`
        );
        assert.equal(start - first, at * 7 * 86_400_000);
        assert.equal(new Date(start).getUTCDay(), 1);
        return (end - start) / 86_400_000 + 1;
      });
      // One is short, for a holiday.
      assert.deepEqual(days, [5, 4, 5, 5, 5, 5, 5, 5]);
    });

    it("opens, as a file of this shape", async () => {
      answerWith(
        doorOver(
          campInThisTab(
            `data:application/json,${encodeURIComponent(JSON.stringify(file))}`,
            tab()
          )
        )
      );
      const named = (await ask("SeasonSetupController.getCamps")) as {
        readonly Name: string;
      }[];
      assert.deepEqual(
        named.map(({ Name }) => Name),
        [appCamps().find((one) => one.key === key)?.name]
      );
    });

    it("has something indoors for each outdoor activity in the rain", () => {
      const byId = new Map(setup.activities.map((one) => [one.id, one]));
      const outdoor = setup.activities.filter((one) => one.outdoor);
      assert.ok(outdoor.length > 5);
      for (const { name, rainPlan } of outdoor) {
        assert.equal(byId.get(rainPlan ?? "")?.outdoor, false, name);
      }
    });

    it("builds nearly full every week, a handful of lines to look at, nothing kept for rain in it", async () => {
      const app = await appModules();
      const forRain = setup.activities.filter(
        ({ timesPerWeekMax }) => timesPerWeekMax === 0
      );
      assert.equal(forRain.length, keptForRain);
      for (const week of setup.weeks) {
        const input = await app.inputOver(
          {
            season: setup.season,
            program: { id: "program" },
            week,
            replacedDates: []
          },
          file,
          (request) => Promise.resolve(replyTo(request)),
          1
        );
        const built = app.weekIn(replyTo(await app.requestFor(input)), input);
        assert.ok(built);
        assert.ok(
          built.cells.filled >= built.cells.total * 0.97,
          `${week.name}: ${String(built.cells.filled)} of ${String(built.cells.total)}`
        );
        // Changes of area (built.walks) are Build's Movement list, never something to look at.
        const toLookAt = [
          built.overlapping,
          built.leading,
          built.spread
        ].flatMap((lines) => lines ?? []);
        assert.ok(
          toLookAt.length <= 8,
          `${week.name} opens with ${String(toLookAt.length)} lines to look at`
        );
        const days = JSON.stringify(built.days);
        for (const { id, name } of forRain) {
          assert.ok(!days.includes(`A:${id}`), `${week.name} has ${name}`);
        }
      }
    });
  });
}

for (const [key, everyone, away] of [
  ["small", 154, ["Week 6", "Wolves"]],
  ["medium", 308, ["Week 5", "Orcas"]]
] as const)
  describe(`the ${key} camp's electives`, () => {
    const { file, setup } = setupIn(key);
    const inIt = setup.divisions;
    const [set] = setup.electiveSets;
    const offered = setup.offerings.map(({ activity, seats }) => {
      const only = setup.eligibilities.filter(
        (one) => one.activity === activity
      );
      return {
        activity: setup.activities.find(({ id }) => id === activity),
        seats: seats ?? 0,
        divisions: inIt
          .map(({ id }) => id)
          .filter(
            (id) =>
              only.length === 0 || only.some(({ division }) => division === id)
          )
      };
    });

    /** Every camper's bunk, from the choices of all weeks; none: not in a bunk yet. */
    const bunkOf = new Map(
      setup.weeks
        .flatMap(({ id }) => choicesIn(file, id))
        .map(({ camper, group }) => [camper, group])
    );

    /** An elective's seats are for each division apart: how many campers it has, and what it is offered. */
    const choosing = inIt.map(({ id, name }) => {
      const bunks = new Set<string | null>(
        setup.groups
          .filter(({ division }) => division === id)
          .map((one) => one.id)
      );
      return {
        name,
        bunks,
        campers: [...bunkOf.values()].filter((bunk) => bunks.has(bunk)).length,
        offered: offered.filter(({ divisions }) => divisions.includes(id))
      };
    });

    it("are for every division, with a seat for each of its campers and as many to choose from as a camper may choose", () => {
      assert.ok(set);
      // Said for nobody, it is for everyone.
      assert.deepEqual(
        setup.whoRows.filter(({ electiveSet }) => electiveSet === set.id),
        []
      );
      for (const { name, campers, offered: theirs } of choosing) {
        assert.ok(campers > 0, name);
        assert.ok(theirs.length >= 5, `${name}: ${String(theirs.length)}`);
        const seats = theirs.reduce((sum, one) => sum + one.seats, 0);
        assert.ok(
          seats >= campers,
          `${name}: ${String(seats)} seats, ${String(campers)} campers`
        );
      }
    });

    it("have places that fit a group of each division they are offered to (ELECT-5.15)", () => {
      for (const { id, name, groupsThatFit } of setup.locations) {
        const at = offered
          .filter(({ activity }) => activity?.location === id)
          .reduce((sum, { divisions }) => sum + divisions.length, 0);
        assert.ok(at <= (groupsThatFit ?? Infinity), `${name}: ${String(at)}`);
      }
    });

    it("are never closed in a week, since campers have chosen them", () => {
      const off = setup.weekExceptions.flatMap(({ activity, location }) =>
        offered.filter(
          (one) =>
            one.activity?.id === activity ||
            (location !== null && one.activity?.location === location)
        )
      );
      assert.deepEqual(off, []);
    });

    it("are each somebody's first choice, and more want the favorites than they seat", () => {
      for (const { id, name } of setup.weeks) {
        const rows = choicesIn(file, id);
        const firsts = new Set(rows.map(({ choices }) => choices[0]?.a));
        assert.equal(firsts.size, offered.length, name);
        const without = choosing.flatMap(({ bunks, offered: theirs }) =>
          theirs.map(({ activity, seats }) => {
            const wants = rows.filter(
              ({ group, choices }) =>
                bunks.has(group) && choices[0]?.a === activity?.id
            ).length;
            return Math.max(0, wants - seats);
          })
        );
        const share = without.reduce((sum, one) => sum + one, 0) / rows.length;
        assert.ok(share > 0.05 && share < 0.3, `${name}: ${String(share)}`);
      }
    });

    it("are wanted unevenly: of those everyone may choose, the first offered at least twice as much as the last", () => {
      const forAll = offered.filter(
        ({ divisions }) => divisions.length === inIt.length
      );
      const wants = (of: string | undefined): number =>
        file.rows.filter(
          (one) =>
            one.kind === "camperChoices" &&
            (one.row as CamperChoices).choices[0]?.a === of
        ).length;
      const [most, least] = [forAll[0], forAll.at(-1)].map((one) =>
        wants(one?.activity?.id)
      );
      assert.ok(most !== undefined && least !== undefined);
      assert.ok(most >= 2 * least, `${String(most)} and ${String(least)}`);
    });

    it("have 3 to 5 choices from every camper at camp that week, and none from a bunk that is away", () => {
      const [awayWeek, awayBunk] = away;
      const people = file.rows.flatMap((one) =>
        one.kind === "campers" ? [one.row as { id: string; name: string }] : []
      );
      assert.equal(people.length, everyone);
      assert.equal(new Set(people.map(({ name }) => name)).size, everyone);
      for (const { id: week, name } of setup.weeks) {
        const gone = setup.groups.find(
          (one) => one.name === awayBunk && name === awayWeek
        )?.id;
        const rows = choicesIn(file, week);
        assert.deepEqual(
          rows.map(({ camper }) => camper).sort(),
          people
            .map(({ id }) => id)
            .filter((id) => gone === undefined || bunkOf.get(id) !== gone)
            .sort(),
          name
        );
        assert.equal(rows.length < everyone, name === awayWeek, name);
        const many = new Set(rows.map(({ choices }) => choices.length));
        assert.deepEqual([...many].sort(), [3, 4, 5], name);
      }
    });

    it("are chosen once each, only of what the camper's division is offered", () => {
      const rows = setup.weeks.flatMap(({ id }) => choicesIn(file, id));
      const divisionOf = new Map(
        setup.groups.map(({ id, division }) => [id, division])
      );
      const names = new Map(
        offered.map(({ activity, divisions }) => [activity?.id, divisions])
      );
      for (const { id, group, choices } of rows) {
        assert.equal(
          new Set(choices.map(({ a }) => a)).size,
          choices.length,
          id
        );
        for (const { a } of choices) {
          const divisions = names.get(a ?? "");
          assert.ok(divisions, `${id} chose ${String(a)}`);
          const division = group === null ? null : divisionOf.get(group);
          assert.ok(
            division === null || divisions.includes(division ?? ""),
            `${id} chose ${String(a)}`
          );
        }
      }
    });
  });
