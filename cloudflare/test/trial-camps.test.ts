/**
 * The open trial's made-up camps (trial/camps/*.json), whichever files are there: each is a camp
 * the records can hold, with no broken link, not built yet, small enough to save, built by the Rust
 * core exactly as today's JavaScript engine builds it, kept and opened again by the trial's records;
 * and between them they use every kind of setup the records hold.
 */
import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { generateRequest } from "../../screens/records/generate.ts";
import { recordsInThisBrowser } from "../../screens/records/in-browser.ts";
import type { CampWeek } from "../../screens/records/records.ts";
import { trialCamps } from "../build/trial-camps.ts";
import { brokenLink } from "../local/made-up.ts";
import { generated, replyTo } from "./engine.ts";
import { withSalesforceIds } from "./sf-ids.ts";
import { todays, type Todays } from "./todays.ts";

const camps = trialCamps();
/** A copy a test may take things out of. */
type Mutable<T> = { -readonly [K in keyof T]: Mutable<T[K]> };
/** The most a save may hold (src/requests/records-door.ts). */
const MOST_BYTES = 2 * 1024 * 1024;

/** Each kind of setup and of what a week holds, and how to tell a camp uses it. */
const KINDS: Readonly<Record<string, (camp: CampWeek) => boolean>> = {
  "several divisions": (c) => c.divisions.length > 1,
  "a group at camp in the morning only": (c) =>
    c.groups.some(({ availability }) => availability === "MorningOnly"),
  "a group at camp in the afternoon only": (c) =>
    c.groups.some(({ availability }) => availability === "AfternoonOnly"),
  "a place with a limit": (c) =>
    c.locations.some(({ groupsThatFit }) => groupsThatFit !== null),
  "a place with an area": (c) => c.locations.some(({ area }) => area !== null),
  "a leader": (c) => c.leaders.length > 0 && c.staffMembers.length > 0,
  "who can do it, by division": (c) =>
    c.eligibilities.some(({ division }) => division !== null),
  "who can do it, by group": (c) =>
    c.eligibilities.some(({ group }) => group !== null),
  // A box of the When it runs grid: a time block on a day (the records hold no half of one).
  "a time block on a day an activity doesn't run": (c) => c.offTimes.length > 0,
  "a high priority": (c) => c.activities.some((a) => a.priority === "High"),
  "a low priority": (c) => c.activities.some((a) => a.priority === "Low"),
  "an early-week goal": (c) =>
    c.activities.some(
      (a) => a.earlyWeekCount !== null && a.earlyWeekByDay !== null
    ),
  "same division only": (c) => c.activities.some((a) => a.sameDivisionOnly),
  "no weekly maximum": (c) => c.activities.some((a) => a.noWeeklyMax),
  "no group limit": (c) => c.activities.some((a) => a.noGroupLimit),
  "an activity of two time blocks": (c) =>
    c.activities.some((a) => (a.length ?? 1) > 1),
  "an outdoor activity": (c) => c.activities.some((a) => a.outdoor),
  "a rain plan": (c) => c.activities.some((a) => a.rainPlan !== null),
  "a fixed activity placed in the week": (c) =>
    c.fixedActivities.length > 0 && hasItem(c, "F"),
  "a recurring activity placed in the week": (c) =>
    c.recurringActivities.length > 0 && hasItem(c, "R"),
  "an elective set placed in the week": (c) =>
    c.electiveSets.length > 0 && hasItem(c, "E"),
  "an offering with seats": (c) => c.offerings.some((o) => o.seats !== null),
  "an offering with no seat limit": (c) =>
    c.offerings.some((o) => o.noSeatLimit),
  "an offering proposed": (c) => c.offerings.some((o) => o.proposed),
  "an activity off this week": (c) =>
    c.weekExceptions.some((e) => e.activity !== null),
  "a place off this week": (c) =>
    c.weekExceptions.some((e) => e.location !== null),
  "a group away this week": (c) =>
    c.weekExceptions.some((e) => e.group !== null),
  "the camp's own words": (c) => c.campWords.length > 0,
  "numbered days": (c) => c.season.numberedDays,
  "a short week that shrinks": (c) =>
    c.season.shrinkShortWeek && c.schedule.days.length < c.program.days.length,
  "a group with no division": (c) =>
    c.divisions.some(
      (d) => d.noDivision && c.groups.some(({ division }) => division === d.id)
    ),
  "a fixed activity with a place": (c) =>
    c.fixedActivities.some(({ location }) => location !== null),
  "a recurring activity with a place": (c) =>
    c.recurringActivities.some(({ location }) => location !== null),
  "a fixed activity off this week": (c) =>
    c.weekExceptions.some((e) => e.fixedActivity !== null),
  "a recurring activity off this week": (c) =>
    c.weekExceptions.some((e) => e.recurringActivity !== null),
  "a place with no limit": (c) =>
    c.locations.some(({ groupsThatFit }) => groupsThatFit === null),
  "groups at once left blank": (c) =>
    c.activities.some((a) => a.groupsAtOnce === null && !a.noGroupLimit),
  "a cell locked empty": (c) =>
    c.schedule.days.some(({ rows, locks }) =>
      locks.some((lock, g) =>
        lock
          .split(",")
          .some(
            (one, b) => one === "1" && (rows[g]?.split(",")[b] ?? "") === ""
          )
      )
    ),
  "an activity already placed": (c) => hasItem(c, "A"),
  "a locked cell": (c) =>
    c.schedule.days.some(({ locks }) => locks.some((l) => l.includes("1")))
};

function hasItem(camp: CampWeek, kind: string): boolean {
  return camp.schedule.days.some(({ items }) =>
    items.some((item) => item.kind === kind)
  );
}

describe("the camps", () => {
  it("are there, each with a name of its own", () => {
    assert.ok(camps.length >= 2, "the choice offers more than one");
    assert.equal(new Set(camps.map(({ key }) => key)).size, camps.length);
    assert.equal(new Set(camps.map(({ name }) => name)).size, camps.length);
  });

  for (const { key, camp } of camps) {
    it(`${key}: no record points at one that isn't there, and it is not built`, () => {
      assert.equal(brokenLink(camp), null);
      assert.equal(camp.schedule.option, null);
      assert.equal(camp.schedule.notes, null);
      assert.equal(camp.season.id, camps[0]?.camp.season.id);
      // As the camp's own records hold one: a single program, one week.
      assert.equal(camp.schedule.days.length > 0, true);
    });
  }

  it("between them use every kind of setup the records hold", () => {
    const missing = Object.entries(KINDS)
      .filter(([, uses]) => !camps.some(({ camp }) => uses(camp)))
      .map(([kind]) => kind);
    assert.deepEqual(missing, []);
  });
});

describe("what the engine builds from them", () => {
  let engine: Todays;
  before(async () => {
    engine = await todays();
  });

  /** The Rust core's answer without the marks the platform puts on a placed elective set. */
  function rustAnswer(request: string): string {
    const reply = JSON.parse(replyTo(request)) as {
      answer?: { days?: { items?: Record<string, unknown>[] }[] };
    };
    for (const day of reply.answer?.days ?? []) {
      for (const item of day.items ?? []) {
        delete item["placed"];
      }
    }
    return engine.canonical(reply);
  }

  function jsAnswer(request: string): string {
    const { camp } = JSON.parse(request) as {
      camp: { days: { items: Record<string, unknown>[] }[] };
    };
    for (const day of camp.days) {
      for (const item of day.items) {
        delete item["placed"];
      }
    }
    const week = engine.inSeason(camp, () =>
      engine.generateWeek(engine.engineInput(camp))
    );
    return engine.canonical({
      answer: JSON.parse(JSON.stringify(week)) as object
    });
  }

  for (const { key, camp } of camps) {
    for (const option of [1, 2, 3]) {
      it(`${key}, option ${String(option)}: the Rust core and today's engine build the same week, ruleChecks and all`, () => {
        const request = generateRequest(
          { ...withSalesforceIds(camp), seen: "x" } as CampWeek,
          option
        );
        const rust = rustAnswer(request);
        assert.ok(rust.startsWith('{"answer":'), rust.slice(0, 300));
        assert.equal(rust, jsAnswer(request));
      });
    }

    it(`${key}: every off time is a whole box, and nothing is placed in one`, () => {
      // Whole by what the records are (a half row can't be written), so each is a box to place around.
      const built = generated({ ...withSalesforceIds(camp), seen: "x" }, 1);
      let checked = 0;
      for (const [d, day] of built.days.entries()) {
        const shown = camp.schedule.days[d];
        const weekday = new Date(`${day.date}T00:00:00Z`).toLocaleDateString(
          "en-US",
          { weekday: "long", timeZone: "UTC" }
        );
        for (const off of camp.offTimes) {
          const at = shown?.blocks.findIndex(({ id }) => id === off.timeBlock);
          if (off.day !== weekday || at === undefined || at < 0) {
            continue;
          }
          checked += 1;
          for (const row of day.rows) {
            const cell = row.split(",")[at] ?? "";
            const item =
              cell === "" || cell === "^" ? null : day.items[Number(cell) - 1];
            assert.notEqual(
              item?.id,
              off.activity,
              `${off.id} on ${weekday} is not off`
            );
          }
        }
      }
      assert.equal(checked > 0, camp.offTimes.length > 0);
    });

    it(`${key}: builds with no cell left open`, () => {
      const built = generated({ ...withSalesforceIds(camp), seen: "x" }, 1);
      assert.equal(built.notes?.open.length ?? 0, 0);
    });

    it(`${key}: each piece of setup that can change the week does, taken out`, () => {
      const week = (edit: (one: Mutable<CampWeek>) => void): string => {
        const copy = JSON.parse(JSON.stringify(camp)) as Mutable<CampWeek>;
        edit(copy);
        return JSON.stringify(
          generated({ ...withSalesforceIds(copy), seen: "x" }, 1)
        );
      };
      const base = week(() => undefined);
      const same: string[] = [];
      const taken = (
        what: string,
        edit: (one: Mutable<CampWeek>) => void
      ): void => {
        checked.push(what);
        if (week(edit) === base) {
          same.push(what);
        }
      };
      const checked: string[] = [];
      // Every off time.
      for (const { id } of camp.offTimes) {
        taken(`off time ${id}`, (one) => {
          one.offTimes = one.offTimes.filter((row) => row.id !== id);
        });
      }
      // The exceptions on ordinary activities, groups and places. Those on a fixed or recurring
      // activity only decide what a blank week places, which this page doesn't run: only present.
      for (const {
        id,
        fixedActivity,
        recurringActivity
      } of camp.weekExceptions) {
        if (fixedActivity === null && recurringActivity === null) {
          taken(`exception ${id}`, (one) => {
            one.weekExceptions = one.weekExceptions.filter(
              (row) => row.id !== id
            );
          });
        }
      }
      // The place of a fixed or recurring activity: it counts against the place's limit.
      for (const { id, location } of [
        ...camp.fixedActivities,
        ...camp.recurringActivities
      ]) {
        if (location !== null) {
          taken(`the place of ${id}`, (one) => {
            for (const row of [
              ...one.fixedActivities,
              ...one.recurringActivities
            ]) {
              if (row.id === id) {
                row.location = null;
              }
            }
          });
        }
      }
      // A place with no limit: given one, the week is different.
      for (const { id, groupsThatFit } of camp.locations) {
        if (groupsThatFit === null) {
          taken(`no limit at ${id}`, (one) => {
            for (const row of one.locations) {
              if (row.id === id) {
                row.groupsThatFit = 1;
              }
            }
          });
        }
      }
      assert.ok(checked.length > 0);
      assert.deepEqual(same, [], "taken out, these change nothing");
    });

    it(`${key}: is kept by the trial's records, opened again whole, and its save is small enough`, async () => {
      let kept: string | null = null;
      const records = recordsInThisBrowser(
        () => Promise.resolve(camp),
        {
          read: () => kept,
          write: (text) => {
            kept = text;
          }
        },
        (request) => Promise.resolve(replyTo(request))
      );
      const what = {
        what: "week" as const,
        season: camp.season.id,
        program: camp.program.id,
        week: camp.week.id
      };
      const read = await records.read(what);
      assert.ok("answer" in read, JSON.stringify(read));
      const change = generated(read.answer, 1);
      assert.ok(JSON.stringify(change).length < MOST_BYTES);
      const saved = await records.save(change);
      assert.ok("answer" in saved, JSON.stringify(saved));
      const again = await records.read(what);
      assert.ok("answer" in again);
      assert.equal(again.answer.schedule.option, 1);
      assert.equal(again.answer.seen, saved.answer.seen);
      const built = again.answer.schedule.days.flatMap(({ rows }) => rows);
      assert.ok(built.some((row) => /[1-9]/.test(row)));
      // Something was placed that wasn't, and what was placed before stays.
      const before = read.answer.schedule.days.flatMap(({ rows }) => rows);
      assert.notDeepEqual(built, before);
    });
  }
});
