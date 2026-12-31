/** The camps a visitor opens (app/camps/): the size of real ones, each week nearly full, its electives with room. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { appCamps, testCamps } from "../app/camps.ts";
import { WEEKS } from "../app/camps/made-up.ts";
import { mediumCamp } from "../app/camps/medium.ts";
import { smallCamp } from "../app/camps/small.ts";
import type { CamperChoices } from "../app/door/shared/elective-rows.ts";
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

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
/** The date of a weekday in the week that begins on this Monday. */
const dateOf = (monday: string, day: string): string => {
  const at = new Date(`${monday}T00:00:00Z`);
  at.setUTCDate(at.getUTCDate() + WEEKDAYS.indexOf(day));
  return at.toISOString().slice(0, 10);
};
/** A Name Like This: every word but a small joining one begins with a capital. */
const isTitled = (name: string): boolean =>
  name
    .split(" ")
    .every(
      (word) => ["&", "of", "and", "the"].includes(word) || /^[A-Z]/.test(word)
    );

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

for (const [key, about, bunks] of [
  ["small", 150, 11],
  ["medium", 300, 22]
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

    it("builds nearly full every week, a handful of lines to look at, none short, nothing kept for rain or for a special day in it", async () => {
      const app = await appModules();
      const forRain = setup.activities.filter(
        ({ timesPerWeekMax }) => timesPerWeekMax === 0
      );
      // Each is kept for a reason: a rain plan, or a special day's own schedule.
      const rainPlans = new Set(
        setup.activities.flatMap(({ rainPlan }) => rainPlan ?? [])
      );
      const inSpecialDays = new Set(
        setup.specialDays.flatMap(({ plan }) =>
          (plan?.items ?? []).flatMap(({ kind, id }) =>
            kind === "A" && id !== null ? [id] : []
          )
        )
      );
      const keptIds = new Set(forRain.map(({ id }) => id));
      for (const id of keptIds) {
        assert.ok(rainPlans.has(id) || inSpecialDays.has(id), id);
      }
      for (const id of inSpecialDays) {
        const own = setup.activities.find((one) => one.id === id);
        assert.ok(keptIds.has(id), id);
        assert.equal(own?.timesPerWeekMax, 0, id);
      }
      const replaced = new Set(
        setup.specialDates.flatMap(({ week, day, specialDay }) => {
          const its = setup.weeks.find(({ id }) => id === week);
          return its === undefined || specialDay === null
            ? []
            : [dateOf(its.startDate, day)];
        })
      );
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
        // Every activity has its times a week: a trip or Color War takes none of what a bunk is owed.
        assert.deepEqual(built.stillNeeded, [], `${week.name} has some short`);
        const items = built.days.flatMap(({ items: held }) => held);
        for (const { id, name } of forRain) {
          assert.ok(
            !items.some((one) => one.id === id),
            `${week.name} has ${name}`
          );
        }
        // A special day's date comes back as it was sent: nothing is built in it.
        for (const [d, day] of built.days.entries()) {
          const { dateValue } = day;
          if (replaced.has(dateValue)) {
            assert.deepEqual(
              day.rows,
              (input["days"] as readonly { rows: readonly string[] }[])[d]
                ?.rows,
              `${week.name} built on ${dateValue}`
            );
          }
        }
      }
    });

    it("builds each week round its trips, which stay where they were put and leave nothing to look at", async () => {
      const app = await appModules();
      const trips = file.camp.schedules;
      assert.ok(trips.length >= 5);
      for (const kept of trips) {
        const week = setup.weeks.find(({ id }) => id === kept.week);
        assert.ok(week);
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
        for (const was of kept.days) {
          const day: (typeof built.days)[number] | undefined = built.days.find(
            (one) => one.dateValue === was.date
          );
          assert.ok(day, `${week.name}: no ${was.date}`);
          for (const [g, row] of was.rows.entries()) {
            const cells = row.split(",");
            const now: string[] = (day.rows[g] ?? "").split(",");
            for (const [b, cell] of cells.entries()) {
              if (cell === "" || cell === "^") {
                continue;
              }
              const event = was.items[Number(cell) - 1];
              assert.equal(
                day.items[Number(now[b]) - 1]?.id,
                event?.id,
                `${week.name} · ${was.date} · ${was.groups[g]?.name ?? ""}`
              );
            }
          }
        }
        const lines = JSON.stringify([
          built.overlapping,
          built.leading,
          built.spread
        ]);
        for (const { name } of [...setup.specialEvents, ...setup.specialDays]) {
          assert.ok(
            !lines.includes(name),
            `${week.name}: ${name} is a line to look at`
          );
        }
      }
    });
  });
}

/** Color War's own activities are the ones no regular day holds, and every day is 9:00 to 4:00. */
for (const [key, colorWar] of [
  ["small", ["Color War"]],
  ["medium", ["Color War Break", "Color War Finale"]]
] as const) {
  describe(`the ${key} camp's special days and trips`, () => {
    const { file, setup } = setupIn(key);
    const [set] = setup.electiveSets;
    const monday = (week: string): string =>
      setup.weeks.find(({ id }) => id === week)?.startDate ?? "";
    const hasDay = (week: string, day: string): boolean => {
      const last = setup.weeks.find(({ id }) => id === week)?.endDate ?? "";
      return dateOf(monday(week), day) <= last;
    };
    const periods = setup.timeBlocks;
    // The stations the divisions take turns at on a special day, as the camp's table lists them.
    const stations: readonly string[] =
      (key === "small" ? smallCamp : mediumCamp).stations ?? [];
    const weekNumber = (week: string): number =>
      setup.weeks.findIndex(({ id }) => id === week) + 1;

    it(`has Color War, as ${colorWar.join(" and ")}, in the second half of the season`, () => {
      assert.deepEqual(
        setup.specialDays.map(({ name }) => name),
        colorWar
      );
      assert.equal(setup.specialDates.length, colorWar.length);
      for (const { week, specialDay, specialEvent } of setup.specialDates) {
        assert.ok(specialDay !== null && specialEvent === null);
        assert.ok(
          weekNumber(week) >= 5,
          `Color War in Week ${String(weekNumber(week))}`
        );
      }
    });

    it("takes the place of a day the week has, and of no day the electives meet, so no seats are given for a day that is replaced", () => {
      assert.ok(set);
      for (const { week, day } of setup.specialDates) {
        assert.ok(hasDay(week, day), `${week} has no ${day}`);
        assert.ok(
          !(set.days as readonly string[]).includes(day),
          `${week} · ${day} is an elective day`
        );
      }
      // One day to a day, and the same kind of day only once.
      const places = setup.specialDates.map(
        ({ week, day }) => `${week} ${day}`
      );
      assert.equal(new Set(places).size, places.length);
    });

    it("has a schedule of its own, filled in: the camp's day, every bunk in every period, with an opening, relays, tug of war, song and cheer, lunch and a closing", () => {
      for (const day of setup.specialDays) {
        const { plan } = day;
        assert.ok(plan, day.name);
        assert.equal(plan.groups.length, setup.groups.length);
        assert.deepEqual(
          plan.blocks.map(({ id, startTime, endTime }) => [
            id,
            startTime,
            endTime
          ]),
          periods.map(({ id, startTime, endTime }) => [id, startTime, endTime])
        );
        assert.equal(plan.blocks[0]?.startTime, "09:00");
        assert.equal(plan.blocks.at(-1)?.endTime, "16:00");
        for (const row of plan.rows) {
          const cells = row.split(",");
          assert.equal(cells.length, periods.length, day.name);
          assert.ok(
            cells.every((cell) => /^[1-9]\d*$/.test(cell)),
            `${day.name} has an empty cell`
          );
        }
        const said = (item: {
          kind: string;
          id: string | null;
        }): string | undefined =>
          setup.activities.find(({ id }) => id === item.id)?.name ??
          setup.fixedActivities.find(({ id }) => id === item.id)?.name;
        // Each item is the camp's own, and the camp's every-day ones are where they always are.
        for (const item of plan.items) {
          assert.ok(said(item), `${day.name}: ${item.name} isn't in the camp`);
        }
        for (const fixed of setup.fixedActivities) {
          const at = periods.findIndex(({ id }) => id === fixed.timeBlock);
          for (const row of plan.rows) {
            const item: { id: string | null } | undefined =
              plan.items[Number(row.split(",")[at]) - 1];
            assert.equal(item?.id, fixed.id, `${day.name}: ${fixed.name}`);
          }
        }
      }
      const held = new Set(
        setup.specialDays.flatMap(
          ({ plan }) => plan?.items.map(({ name }) => name) ?? []
        )
      );
      assert.ok(stations.length >= 4);
      for (const wanted of ["Color War Opening", ...stations, "Lunch"]) {
        assert.ok(held.has(wanted), `no ${wanted}`);
      }
      assert.ok(held.has("Final Ceremony"));
    });

    it("sends each division to every station once in a day, the four taking turns, so no two are at one together", () => {
      for (const day of setup.specialDays) {
        const { plan } = day;
        assert.ok(plan);
        for (const division of setup.divisions) {
          const bunk = setup.groups.find(
            ({ division: of }) => of === division.id
          );
          const at = plan.groups.findIndex(({ id }) => id === bunk?.id);
          const names: string[] = (plan.rows[at] ?? "")
            .split(",")
            .map((cell) => plan.items[Number(cell) - 1]?.name ?? "");
          const theirs: string[] = names.filter((name) =>
            stations.includes(name)
          );
          assert.equal(theirs.length, 4, `${day.name} · ${division.name}`);
          assert.equal(new Set(theirs).size, 4);
        }
        for (const [b] of periods.entries()) {
          const used: (string | undefined)[] = setup.divisions.map(
            (division) => {
              const bunk = setup.groups.find(
                ({ division: of }) => of === division.id
              );
              const cell =
                plan.rows[
                  plan.groups.findIndex(({ id }) => id === bunk?.id)
                ]?.split(",")[b];
              return plan.items[Number(cell) - 1]?.name;
            }
          );
          const stationed: (string | undefined)[] = used.filter((name) =>
            stations.includes(name ?? "")
          );
          assert.equal(new Set(stationed).size, stationed.length);
        }
      }
    });

    it("holds, in each period of a special day, no more bunks at an activity than it takes, nor than its place fits, and marks a field as outdoors", () => {
      assert.ok(setup.specialDays.length > 0);
      const byId = new Map(setup.activities.map((one) => [one.id, one]));
      const largest = Math.max(
        ...setup.divisions.map(
          ({ id }) =>
            setup.groups.filter(({ division }) => division === id).length
        )
      );
      for (const { name, plan } of setup.specialDays) {
        assert.ok(plan);
        for (let b = 0; b < periods.length; b++) {
          const bunks = new Map<string, number>();
          for (const row of plan.rows) {
            const item = plan.items[Number(row.split(",")[b]) - 1];
            if (item?.kind === "A" && item.id !== null) {
              bunks.set(item.id, (bunks.get(item.id) ?? 0) + 1);
            }
          }
          for (const [id, n] of bunks) {
            const one = byId.get(id);
            const there = setup.locations.find(
              ({ id: place }) => place === one?.location
            );
            assert.ok(one && there, `${name}: ${id}`);
            const where = `${name}, ${periods[b]?.name ?? ""}: ${one.name} at ${there.name}`;
            assert.ok(
              n <= (one.groupsAtOnce ?? 0),
              `${where}: ${String(n)} bunks`
            );
            assert.ok(
              n <= (there.groupsThatFit ?? 0),
              `${where}: ${String(n)} bunks, the place fits fewer`
            );
          }
        }
      }
      // Each station holds the largest division whole, so the camp's divisions can take turns.
      for (const station of stations) {
        const one = setup.activities.find((held) => held.name === station);
        const there = setup.locations.find(({ id }) => id === one?.location);
        assert.ok(one && there, station);
        assert.ok(
          (one.groupsAtOnce ?? 0) >= largest,
          `${station} holds fewer than a division`
        );
        assert.ok(
          (there.groupsThatFit ?? 0) >= largest,
          `${there.name} fits fewer than a division`
        );
        // What is played on a field, a lawn or a yard is outdoors, and has a plan for the rain.
        assert.equal(one.outdoor, /Field|Lawn|Yard/.test(there.name), station);
      }
    });

    it("has trips for some divisions, the first in Week 1 and the others through the season, the divisions taking turns", () => {
      const trips = file.camp.schedules;
      const weeks = new Set(trips.map(({ week }) => week));
      assert.ok(weeks.has(setup.weeks[0]?.id ?? ""), "none in Week 1");
      assert.ok(weeks.size >= 5, `trips in ${String(weeks.size)} weeks`);
      assert.ok(setup.specialEvents.length >= 5);
      const goers = trips.map(({ days }) =>
        [
          ...new Set(
            days.flatMap(({ rows, groups }) =>
              rows.flatMap((row, g) =>
                row.split(",").some((cell) => /^[1-9]/.test(cell))
                  ? (setup.groups.find(({ id }) => id === groups[g]?.id)
                      ?.division ?? [])
                  : []
              )
            )
          )
        ].sort()
      );
      // For some of the camp, never for all of it; and every division is on one.
      for (const going of goers) {
        assert.ok(going.length >= 1 && going.length < setup.divisions.length);
      }
      assert.ok(new Set(goers.map((one) => one.join())).size >= 3);
      assert.deepEqual(
        setup.divisions
          .map(({ id }) => id)
          .filter((id) => !goers.flat().includes(id)),
        []
      );
    });

    it("keeps each trip over part of a day, clear of lunch, the electives and the camp's own times, on a day its week has, and no bunk that is away", () => {
      assert.ok(set);
      for (const kept of file.camp.schedules) {
        // Not built or changed, so it is laid down from setup again and the trip goes back where it was locked.
        assert.equal(kept.rev, 0);
        assert.equal(kept.option, null);
        for (const day of kept.days) {
          const weekday =
            WEEKDAYS[new Date(`${day.date}T00:00:00Z`).getUTCDay() - 1] ?? "";
          assert.ok(
            hasDay(kept.week, weekday),
            `${kept.week} has no ${weekday}`
          );
          assert.equal(dateOf(monday(kept.week), weekday), day.date);
          assert.ok(
            !(set.days as readonly string[]).includes(weekday),
            `${day.date} is an elective day`
          );
          assert.ok(
            !setup.specialDates.some(
              (one) => one.week === kept.week && one.day === weekday
            ),
            `${day.date} is a special day`
          );
          for (const [g, row] of day.rows.entries()) {
            const cells = row.split(",");
            const trip = cells.flatMap((cell, b) => (cell === "" ? [] : [b]));
            if (trip.length === 0) {
              continue;
            }
            // Part of a day: two periods or more, and fewer than all.
            assert.ok(
              trip.length >= 2 && trip.length <= 4,
              `${String(trip.length)} periods`
            );
            const first = trip[0] ?? 0;
            // The season's last week, built, is the one the walks measure the first activity cell of: a trip
            // over the first bunk's first period would push that cell off across the page.
            assert.ok(
              kept.week !== setup.weeks.at(-1)?.id || g > 0 || first > 1,
              "the last week's trip does not cover the first bunk's first period"
            );
            assert.deepEqual(
              trip,
              trip.map((_, i) => first + i),
              "it is in one piece"
            );
            for (const b of trip) {
              const block = periods[b]?.id ?? "";
              assert.ok(
                !setup.fixedActivities.some(
                  ({ timeBlock }) => timeBlock === block
                ),
                `${day.date}: a trip over ${periods[b]?.name ?? ""}`
              );
              assert.ok(
                !setup.recurringActivities.some(
                  ({ timeBlock, days }) =>
                    timeBlock === block &&
                    (days as readonly string[]).includes(weekday)
                )
              );
            }
            const bunk = day.groups[g]?.id;
            assert.ok(
              !setup.weekExceptions.some(
                (off) => off.group === bunk && off.week === kept.week
              ),
              `${bunk ?? ""} is away in ${kept.week}`
            );
            assert.ok(
              day.locks[g]
                ?.split(",")
                .every((lock, b) => lock === (cells[b] === "" ? "" : "1"))
            );
          }
        }
      }
    });

    it("names its trips and its special days Like This", () => {
      for (const { name } of [...setup.specialEvents, ...setup.specialDays]) {
        assert.ok(isTitled(name), name);
      }
      for (const { name } of setup.activities) {
        assert.ok(isTitled(name), name);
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
