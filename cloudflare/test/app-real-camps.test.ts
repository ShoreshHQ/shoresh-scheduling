/** The camps a visitor opens (app/camps/): the size of real ones, each week nearly full, its electives with room. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { appCamps, testCamps } from "../app/camps.ts";
import { CAMPERS_PER_BUNK, WEEKS } from "../app/camps/made-up.ts";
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

/** Every group of these, the empty one left out. */
const everyMixOf = <T>(all: readonly T[]): T[][] =>
  all.reduce<T[][]>(
    (so, one) => [...so, ...so.map((mix) => [...mix, one])],
    [[]]
  );

it("a visitor and the walks choose from the same addresses", () => {
  const keys = ["small", "medium", "blank"];
  assert.deepEqual(
    appCamps().map(({ key }) => key),
    keys
  );
  assert.deepEqual(
    testCamps().map(({ key }) => key),
    keys
  );
});

for (const [key, about, bunks, keptForRain] of [
  ["small", 150, 11, 5],
  ["medium", 300, 22, 6]
] as const) {
  describe(`the ${key} camp`, () => {
    const { file, setup } = setupIn(key);

    it(`has about ${String(about)} campers a week, for ${String(WEEKS)} weeks in a row`, () => {
      assert.equal(setup.groups.length, bunks);
      assert.ok(Math.abs(bunks * CAMPERS_PER_BUNK - about) <= about / 10);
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

    it("builds nearly full every week, with nothing kept for rain in it", async () => {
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
        const days = JSON.stringify(built.days);
        for (const { id, name } of forRain) {
          assert.ok(!days.includes(`A:${id}`), `${week.name} has ${name}`);
        }
      }
    });
  });
}

describe("the medium camp's electives", () => {
  const { file, setup } = setupIn("medium");
  const [set] = setup.electiveSets;
  const offered = setup.offerings.map(({ activity, seats }) => {
    const only = setup.eligibilities.filter((one) => one.activity === activity);
    return {
      activity: setup.activities.find(({ id }) => id === activity),
      seats: seats ?? 0,
      divisions: setup.divisions
        .map(({ id }) => id)
        .filter(
          (id) =>
            only.length === 0 || only.some(({ division }) => division === id)
        )
    };
  });

  it("have a seat for every camper, whichever divisions choose together", () => {
    assert.ok(set);
    // Nobody is left out: the set is for everyone.
    assert.deepEqual(setup.whoRows, []);
    for (const mix of everyMixOf(setup.divisions.map(({ id }) => id))) {
      const campers =
        CAMPERS_PER_BUNK *
        setup.groups.filter(({ division }) => mix.includes(division)).length;
      const seats = offered
        .filter(({ divisions }) => divisions.some((one) => mix.includes(one)))
        .reduce((sum, one) => sum + one.seats, 0);
      assert.ok(
        seats >= campers,
        `${mix.join()}: ${String(seats)} seats, ${String(campers)} campers`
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

  it("have every camper's choices in every week, only of what their division is offered", () => {
    const rows = file.rows.flatMap((one) =>
      one.kind === "camperChoices" ? [one.row as CamperChoices] : []
    );
    const campers = setup.groups.length * CAMPERS_PER_BUNK;
    assert.equal(rows.length, campers * WEEKS);
    const divisionOf = new Map(
      setup.groups.map(({ id, division }) => [id, division])
    );
    const names = new Map(
      offered.map(({ activity, divisions }) => [activity?.id, divisions])
    );
    for (const { id, group, choices } of rows) {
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
    const people = file.rows.flatMap((one) =>
      one.kind === "campers" ? [(one.row as { name: string }).name] : []
    );
    assert.equal(new Set(people).size, campers);
  });
});
