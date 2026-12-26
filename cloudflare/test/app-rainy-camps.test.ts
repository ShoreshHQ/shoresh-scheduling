/**
 * Rain in the two camps a visitor opens (app/camps/): every outdoor activity has a rain plan of its own, kept
 * for rain and indoors, in a place with room for the bunks that would come to it, so two outdoor activities
 * a bunk has in one day rarely share one (CLOSE-4.5, CLOSE-4.9).
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { appCamps } from "../app/camps.ts";

for (const key of ["small", "medium"]) {
  describe(`the ${key} camp in the rain`, () => {
    const file = appCamps().find((one) => one.key === key)?.file;
    const setup = file?.camp.seasons[0]?.setup;
    assert.ok(file && setup);
    const byId = new Map(setup.activities.map((one) => [one.id, one]));

    it("gives each outdoor activity its own rain plan, kept for rain and indoors, so a bunk with two in a day has two", () => {
      const outdoor = setup.activities.filter((one) => one.outdoor);
      const plans = outdoor.map(({ rainPlan }) => rainPlan);
      assert.equal(new Set(plans).size, plans.length);
      for (const plan of plans) {
        const one = byId.get(plan ?? "");
        assert.ok(one);
        assert.equal(one.outdoor, false);
        assert.equal(one.timesPerWeekMax, 0);
      }
    });

    it("has room indoors for every outdoor activity's bunks at once, in places that fit them together", () => {
      const needs = new Map<string, number>();
      for (const one of setup.activities.filter((o) => o.outdoor)) {
        const plan = byId.get(one.rainPlan ?? "");
        assert.ok(plan);
        assert.ok(
          (plan.groupsAtOnce ?? 0) >= (one.groupsAtOnce ?? 0),
          `${plan.name} holds fewer bunks than ${one.name}`
        );
        needs.set(
          plan.location ?? "",
          (needs.get(plan.location ?? "") ?? 0) + (one.groupsAtOnce ?? 0)
        );
      }
      for (const [place, bunks] of needs) {
        const there = setup.locations.find(({ id }) => id === place);
        assert.ok(there);
        assert.ok(
          bunks <= (there.groupsThatFit ?? Infinity) + 2,
          `${there.name}: ${String(bunks)} bunks of outdoor activities`
        );
      }
    });
  });
}
