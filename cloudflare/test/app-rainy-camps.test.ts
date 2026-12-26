/**
 * Rain in the two camps a visitor opens (app/camps/): a rainy day on any day of any week, and two or three
 * days running, as the week screen does it (weekEditor/rain.js), puts every outdoor activity on a rain plan
 * of its own that has room: no bunk is over a weekly limit, none has an activity twice in a day, and no
 * rain plan is full (CLOSE-4.5, CLOSE-4.9).
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { appCamps } from "../app/camps.ts";
import { appModules } from "./app-modules.ts";
import { replyTo } from "./engine.ts";

const RUNNING = [1, 2, 3];
const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];

for (const key of ["small", "medium"]) {
  describe(`the ${key} camp in the rain`, () => {
    const file = appCamps().find((one) => one.key === key)?.file;
    const setup = file?.camp.seasons[0]?.setup;
    assert.ok(file && setup);
    /** The days a special day takes the place of: nothing outdoors is switched there, for none is built. */
    const replaced = new Set(
      setup.specialDates.flatMap(({ week, day }) => {
        const start = setup.weeks.find(({ id }) => id === week)?.startDate;
        const at = new Date(`${start ?? ""}T00:00:00Z`);
        at.setUTCDate(at.getUTCDate() + WEEKDAYS.indexOf(day));
        return [at.toISOString().slice(0, 10)];
      })
    );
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

    it("leaves nothing over a weekly limit, no activity twice in a day and no rain plan full, for rain on any day and on two and three running, in every week", async () => {
      const app = await appModules();
      const askCore = (request: string): Promise<string> =>
        Promise.resolve(replyTo(request));
      const built = async (input: object) =>
        app.weekIn(replyTo(await app.requestFor(input)), input) as {
          readonly days: readonly object[];
        };
      const limit = new Map(
        setup.activities.map((one) => [one.id, one.timesPerWeekMax])
      );
      let tried = 0;
      for (const week of setup.weeks) {
        const camp: Parameters<typeof app.rainOver>[0] = {
          season: setup.season,
          program: { id: "program" },
          week
        };
        const dates: string[] = (
          await app.rainOver(camp, file, askCore, built, [])
        ).days.map(({ dateValue }) => dateValue);
        for (const length of RUNNING) {
          for (let at = 0; at + length <= dates.length; at++) {
            const on: string[] = dates.slice(at, at + length);
            const rained = await app.rainOver(camp, file, askCore, built, on);
            const where = `${week.name}, rain on ${on.join(" and ")}`;
            for (const { date, switched } of rained.said) {
              assert.equal(
                switched > 0,
                !replaced.has(date),
                `${where}: ${String(switched)} switched on ${date}`
              );
            }
            for (const { full, noPlan } of rained.said) {
              assert.equal(full + noPlan, 0, `${where}: a rain plan is full`);
            }
            const times = new Map<string, number>();
            for (const day of rained.days) {
              day.rows.forEach((row, g) => {
                const today = new Map<string, number>();
                for (const cell of row.split(",")) {
                  const item = /^[1-9]/.test(cell)
                    ? day.items[Number(cell) - 1]
                    : undefined;
                  if (item?.kind === "A" && item.id !== null) {
                    today.set(item.id, (today.get(item.id) ?? 0) + 1);
                    const k = `${day.groups[g]?.name ?? ""}|${item.id}`;
                    times.set(k, (times.get(k) ?? 0) + 1);
                  }
                }
                for (const [id, n] of today) {
                  assert.equal(
                    n,
                    1,
                    `${where}: ${day.groups[g]?.name ?? ""} has ${byId.get(id)?.name ?? id} ${String(n)} times on ${day.dateValue}`
                  );
                }
              });
            }
            for (const [k, n] of times) {
              const [bunk = "", id = ""] = k.split("|");
              const most = limit.get(id) ?? 0;
              assert.ok(
                most === 0 || n <= most,
                `${where}: ${bunk} has ${byId.get(id)?.name ?? id} ${String(n)} times, over ${String(most)}`
              );
            }
            tried += 1;
          }
        }
      }
      // 8 weeks, one of them a day short: 39 single days, 31 pairs and 23 threes.
      assert.equal(tried, 39 + 31 + 23);
    });
  });
}
