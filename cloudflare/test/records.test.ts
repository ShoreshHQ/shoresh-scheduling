/**
 * Camp records through the real Worker and Durable Object, in workerd: what every place must do
 * (screens/records/test/cases.ts), every rulebook week saved and read back, and what a save that is
 * wrong, cut off or sent to a crashing Worker leaves behind.
 */
import assert from "node:assert/strict";
import { request as httpRequest } from "node:http";
import { after, before, describe, it } from "node:test";
import {
  generateRequest,
  whyOfBuilt,
  whyOfKept,
  saveOf,
  type BuiltWeek
} from "../../screens/records/generate.ts";
import { refused, type Failure } from "../../screens/records/failure.ts";
import type {
  CampWeek,
  Change,
  Notes,
  OpenedWeek
} from "../../screens/records/records.ts";
import { asSent, changeSent } from "../../screens/records/sent.ts";
import { readAs } from "../../screens/records/shape.ts";
import { marksIn, slotsIn } from "../../screens/records/slots.ts";
import { cases, open } from "../../screens/records/test/cases.ts";
import {
  campWordsIn,
  campWordsRequest,
  type CampWordsAnswer
} from "../../screens/week/camp-words.ts";
import { needsFreshPage, notSaved } from "../../screens/week/failures.ts";
import type { LocalCamp } from "../local/camp.ts";
import {
  campOfSize,
  everyCellChanged,
  filled,
  LONGEST
} from "../local/long-week.ts";
import { benchCamp, campOf } from "../local/made-up.ts";
import { otherProgramsOf } from "../local/other-programs.ts";
import { workerdsOf } from "../local/processes.ts";
import { OWNER } from "../local/server.ts";
import { answerTo, generated } from "./engine.ts";
import {
  campUnderTest,
  lockCell,
  startPlace,
  weekOf,
  type Place
} from "./place.ts";
import { plain, weekCases, weekFiles, workCounts } from "./rulebook.ts";

/** The most a request may hold (src/requests/records-door.ts). */
const MOST_BYTES = 2 * 1024 * 1024;

let place: Place;
before(async () => {
  place = await startPlace();
});
after(() => place.stop());

async function opened(local: LocalCamp, camp: CampWeek): Promise<OpenedWeek> {
  const read = await local.records.read(weekOf(camp));
  assert.ok("answer" in read, JSON.stringify(read));
  return read.answer;
}

/** A camp of its own holding this one, and that camp opened. */
async function put(
  camp: CampWeek
): Promise<{ local: LocalCamp; opened: OpenedWeek }> {
  const local = place.camp();
  await local.put(camp);
  return { local, opened: await opened(local, camp) };
}

/** The status and text of a save sent as it is, whatever it holds. */
async function sent(
  local: LocalCamp,
  body: string | Uint8Array<ArrayBuffer>,
  address = "save"
): Promise<{ status: number; text: string; headers: Headers }> {
  const response = await local.send(
    `${place.server().url}/records/${address}`,
    { method: "POST", body }
  );
  return {
    status: response.status,
    text: await response.text(),
    headers: response.headers
  };
}

const refusedWith = (problem: object): string =>
  JSON.stringify({ failure: { kind: "refused", problem } });

describe("what every place that keeps camp records does", () => {
  for (const [name, run] of Object.entries(cases)) {
    it(name, async () => {
      await run(await campUnderTest(place));
    });
  }
});

describe("every rulebook week camp records can hold", () => {
  /**
   * Why each other case isn't here, by id. A case that stops fitting, or stops for another reason,
   * or a new one that doesn't fit, fails until someone looks at it and writes it here. A case that
   * fits needs no edit anywhere.
   */
  const DONT_FIT: Record<string, string[]> = {
    // Not in this piece: special days and imports.
    "special days": [
      "core-012",
      "oddCamps-020",
      "rules-072",
      "specials-002",
      "specials-003"
    ],
    "an imported week": [
      "floor-002",
      "floor-003",
      "floor-004",
      "floor-005",
      "floor-006",
      "floor-007",
      "floor-008",
      "floor-009",
      "swap-001",
      "swap-002",
      "swap-003",
      "swap-004",
      "synthetic-007",
      "trade-005"
    ],
    // These tables keep nothing published; other-programs.test.ts has them in the tab.
    "an activity another program's published week does": [
      "oddCamps-019",
      "ported-015",
      "rules-023",
      "rules-061",
      "rules-065",
      "search-004",
      "search-011",
      "search-027",
      "search-045"
    ],
    // An activity is always at its own place, so no camp's other programs do this.
    "another program's activity somewhere other than its own place": [
      "rules-064",
      "search-009",
      "search-015",
      "search-029",
      "search-042"
    ],
    // Setup no camp can have: Salesforce's own rules refuse it too.
    "not a value setup takes: activities.length": ["core-026"],
    "not a value setup takes: activities.timesPerWeekMin": [
      "protocolPlace-011"
    ],
    "an eligibility with no division field, not even null": ["synthetic-006"],
    "a first day of the week that isn't a whole number 1 to 7": [
      "rules-086",
      "rules-088",
      "rules-090",
      "rules-091"
    ],
    "a first day of the week given as text": ["rules-087", "rules-089"],
    "numbered days that name the first day as text": ["synthetic-003"],
    "numbered days that name no first day": ["synthetic-004"],
    "a group in two divisions": ["synthetic-005"],
    // An offering of an activity, or a location, the case never made.
    "a link to nothing: offerings.activity": [
      "electives-002",
      "electives-003",
      "electives-004",
      "electives-005",
      "electives-006",
      "electives-007",
      "electives-009",
      "electives-010"
    ],
    "a link to nothing: activities.location": ["rules-055"],
    // A group deleted after the week was started: setup-store.test.ts has one.
    "a deleted group's row": ["steps-002"]
  };
  /** Cases a fit camp is refused on when its week is built: setup stops them, so there is no week to save. */
  const STOPPED_BY_SETUP = ["core-001", "rules-037", "rules-038", "steps-001"];
  /**
   * Cases that ask for an option in a way records can't hold, so they are compared with a fresh
   * full build. Every case that isn't a full build (Fill Open cells, which isn't kept yet) is too,
   * and that is read from the case itself.
   */
  const ODD_OPTION = ["rules-079", "rules-080"];

  // The week files give every case; work.json, which the core's own runner reads, lists them again.
  const work = workCounts();
  const all = weekFiles().flatMap((file) => weekCases(file, work));
  const dontFit: Record<string, string[]> = {};
  const fit: { id: string; ask: string; reply: string; camp: CampWeek }[] = [];
  for (const { id, ask, reply } of all) {
    const { camp } = JSON.parse(ask) as { camp: Record<string, unknown> };
    const made = campOf(camp);
    if ("why" in made) {
      (dontFit[made.why] ??= []).push(id);
      continue;
    }
    const others = otherProgramsOf(made.camp);
    if (others === null) {
      (dontFit[
        "another program's activity somewhere other than its own place"
      ] ??= []).push(id);
    } else if (others.published.length > 0) {
      (dontFit["an activity another program's published week does"] ??=
        []).push(id);
    } else {
      fit.push({ id, ask, reply, camp: made.camp });
    }
  }
  const sorted = (ids: Iterable<string>): string[] => [...ids].toSorted();

  /** Weeks that setup stopped, those saved and opened again, and those of them that are the rulebook's own week. */
  const stopped: string[] = [];
  const kept: string[] = [];
  const own: string[] = [];

  /**
   * Week files the rulebook has, and may not lose. A floor, never a count: adding a file or cases
   * needs no edit here, and nothing is lowered, so a loss is seen.
   */
  const WEEK_FILES = [
    "across.json",
    "areas.json",
    "closures.json",
    "core.json",
    "desktopDifferential.json",
    "determinism.json",
    "electives.json",
    "floor.json",
    "oddCamps.json",
    "otherWeeks.json",
    "ported.json",
    "progress.json",
    "properties.json",
    "protocolChoice.json",
    "protocolPlace.json",
    "rules.json",
    "search.json",
    "shortWeek.json",
    "specials.json",
    "steps.json",
    "swap.json",
    "synthetic.json",
    "trade.json",
    "whenItRuns.json",
    "whoLeadsIt.json"
  ];
  /**
   * A floor on the number of week cases (443 on 2026-12-25): it fails only on a loss, so adding
   * cases never means editing it. Never lower it.
   */
  const MIN_CASES = 443;

  it("every rulebook case is read, once", () => {
    const ids = all.map(({ id }) => id);
    assert.deepEqual(
      WEEK_FILES.filter((name) => !weekFiles().includes(name)),
      [],
      "a rulebook week file is gone"
    );
    assert.ok(
      ids.length >= MIN_CASES,
      `the rulebook has ${String(ids.length)} week cases, and had ${String(MIN_CASES)}: some were lost`
    );
    assert.equal(new Set(ids).size, ids.length, "a case id is used twice");
    assert.deepEqual(
      sorted(ids),
      sorted([...work.keys()].map(String)),
      "the week files and work.json list different cases"
    );
  });

  it("leaves out only these", () => {
    const left = Object.entries(dontFit).map(([why, ids]) => [
      why,
      sorted(ids)
    ]);
    const listed = Object.entries(DONT_FIT).map(([why, ids]) => [
      why,
      sorted(ids)
    ]);
    assert.deepEqual(
      Object.fromEntries(left),
      Object.fromEntries(listed),
      "a case that doesn't fit isn't listed, or is listed for another reason"
    );
    assert.ok(fit.length > 0, "no case fits");
    assert.equal(
      fit.length + left.flatMap(([, ids]) => ids).length,
      all.length
    );
  });

  for (const { id, ask, reply, camp } of fit) {
    it(id, async () => {
      const { local, opened: first } = await put(camp);
      const { seen, ...week } = first;
      assert.notEqual(seen, "");
      assert.deepEqual(week, camp, "reads back the camp that was put in");

      // What Generate is given gives the rulebook's own week.
      const asked = JSON.parse(ask) as {
        camp: { mode: string; option?: unknown };
      };
      const option = Number(asked.camp.option) || 1;
      const isBuild =
        asked.camp.mode === "full" && (asked.camp.option ?? 1) === option;
      const want = isBuild
        ? reply
        : // Fill Open cells isn't kept yet: the same camp, built.
          JSON.stringify({
            answer: answerTo(
              JSON.stringify({
                call: "generate",
                camp: { ...asked.camp, mode: "full", option }
              })
            )
          });
      const built = answerTo(generateRequest(first, option)) as BuiltWeek & {
        ok: boolean;
      };
      assert.deepEqual(
        plain(JSON.stringify({ answer: built })),
        plain(want),
        "the core builds the rulebook's week from it"
      );
      if (!built.ok) {
        stopped.push(id); // Setup stops this one, so there is no week to save.
        return;
      }

      const why = answerTo(whyOfBuilt(first, option, built)) as {
        notes: Notes;
      };
      const change = saveOf(first, option, built, why.notes);
      const saved = await local.records.save(change);
      assert.ok("answer" in saved, JSON.stringify(saved));
      const again = await opened(local, camp);
      assert.deepEqual(again, {
        ...first,
        seen: saved.answer.seen,
        schedule: {
          option,
          notes: why.notes,
          days: first.schedule.days.map((day, d) => ({
            ...day,
            items: change.days[d]?.items.map((one) => ({
              ...one,
              // By the name setup has: one case's week has another.
              name:
                camp.activities.find(
                  ({ id }) => one.kind === "A" && id === one.id
                )?.name ?? one.name
            })),
            rows: built.days[d]?.rows
          }))
        }
      });
      // And reloaded, Shoresh says the same of it.
      assert.deepEqual(answerTo(whyOfKept(again)), why);
      kept.push(id);
      if (isBuild) {
        own.push(id);
      }
    });
  }

  // As docs/conversion/cloudflare.md says; the others are compared with a fresh full build.
  it("setup stops only these from being built; the rest are saved, and these are the rulebook's own week", () => {
    assert.deepEqual(sorted(stopped), sorted(STOPPED_BY_SETUP));
    assert.deepEqual(
      sorted(kept),
      sorted(fit.map(({ id }) => id).filter((id) => !stopped.includes(id)))
    );
    // Not the rulebook's own week: not a full build (read from the case), or an odd option.
    const fresh = new Set(ODD_OPTION);
    for (const { id, ask } of fit) {
      const { camp } = JSON.parse(ask) as { camp: { mode: string } };
      if (camp.mode !== "full") {
        fresh.add(id);
      }
    }
    assert.deepEqual(
      sorted(own),
      sorted(kept.filter((id) => !fresh.has(id))),
      "a case is compared with a fresh build when it should be the rulebook's own week, or the other way round"
    );
    for (const id of ODD_OPTION) {
      assert.ok(
        kept.includes(id) && !own.includes(id),
        `${id} is built as its own week`
      );
    }
  });
});

describe("a save cut off", () => {
  it("half way through its days: the old week is still there, whole", async () => {
    const camp = benchCamp("medium");
    const { local, opened: first } = await put(camp);
    const last = camp.schedule.days.at(-1)?.date ?? "";
    // The days before it are written; then the database fails.
    await local.run({
      query: `CREATE TRIGGER "breaks" BEFORE UPDATE ON "scheduleDay"
              WHEN NEW."date" = '${last}' BEGIN SELECT RAISE(ABORT, 'cut off'); END`,
      values: []
    });
    const change = generated(first, 1);
    assert.deepEqual(await local.records.save(change), {
      failure: { kind: "unexplained" }
    });
    assert.equal(
      (await sent(local, JSON.stringify(asSent(change)))).status,
      500
    );
    assert.deepEqual(await opened(local, camp), first);
    // The log comes a moment after the reply. It says what kind of failure, never its text.
    const failed = /A camp records request failed \(\w*Error\)/;
    for (let i = 0; i < 50 && !failed.test(place.server().log()); i++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.match(place.server().log(), failed);
    assert.doesNotMatch(place.server().log(), /cut off/);
    await local.restart();
    assert.deepEqual(await opened(local, camp), first);
    await local.run({ query: `DROP TRIGGER "breaks"`, values: [] });
    assert.ok("answer" in (await local.records.save(change)));
  });

  it("by a crash: afterwards it is the old week or the new one, never part of each", async () => {
    const camp = benchCamp("medium");
    const { local, opened: first } = await put(camp);
    let now = first;
    for (let round = 0; round < 5; round++) {
      const change = generated(now, (round % 2) + 1);
      const reply = local.records.save(change);
      // From before it arrives to after it is answered.
      await new Promise((resolve) => setTimeout(resolve, round * 4));
      await place.crash(() => {
        workerdsOf(place.server().pid).forEach((pid) => {
          process.kill(pid, "SIGKILL");
        });
      });
      const answered = await reply;
      const after = await opened(local, camp);
      const isNew = after.seen !== now.seen;
      assert.ok(isNew || !("answer" in answered), "an answered save is kept");
      assert.deepEqual(
        after.schedule.days.map(({ rows }) => rows),
        isNew
          ? change.days.map(({ rows }) => rows)
          : now.schedule.days.map(({ rows }) => rows)
      );
      now = after;
    }
  });

  it("once answered, a week survives a crash", async () => {
    const camp = benchCamp("small");
    const { local, opened: first } = await put(camp);
    const saved = await local.records.save(generated(first, 1));
    await place.crash(() => {
      workerdsOf(place.server().pid).forEach((pid) => {
        process.kill(pid, "SIGKILL");
      });
    });
    assert.ok("answer" in saved);
    assert.equal((await opened(local, camp)).seen, saved.answer.seen);
  });
});

describe("the same save twice", () => {
  it("at the same moment: both are answered saved, and it is saved once", async () => {
    const camp = benchCamp("small");
    const { local, opened: first } = await put(camp);
    const change = generated(first, 1);
    const [one, two] = await Promise.all([
      local.records.save(change),
      local.records.save(change)
    ]);
    assert.ok("answer" in one && "answer" in two);
    const { seen } = await opened(local, camp);
    // The one that came second reads the week again.
    assert.deepEqual(
      new Set([one.answer.seen, two.answer.seen]),
      new Set([seen, change.seen])
    );
  });

  it("the second writes nothing", async () => {
    const camp = benchCamp("small");
    const { local, opened: first } = await put(camp);
    const change = generated(first, 1);
    await local.records.save(change);
    const kept = {
      query: `SELECT "revision", "savedBy", "savedAt" FROM "schedule"`,
      values: []
    };
    const before = await local.run(kept);
    assert.equal(before[0]?.rows[0]?.["savedBy"], OWNER);
    await local.records.save(change);
    assert.deepEqual(await local.run(kept), before);
  });

  it("a week kept with no reasons, saved again with none: nothing is written", async () => {
    const camp = benchCamp("small");
    const built = generated({ ...camp, seen: "" }, 1);
    const { local, opened: first } = await put({
      ...camp,
      schedule: {
        option: 1,
        notes: null,
        days: camp.schedule.days.map((day, d) => ({
          ...day,
          items: built.days[d]?.items ?? [],
          rows: built.days[d]?.rows ?? []
        }))
      }
    });
    assert.deepEqual(
      await local.records.save({ ...built, seen: first.seen, notes: null }),
      { answer: { seen: first.seen, marksFound: [], nothingWritten: true } }
    );
  });

  it("after setup changed: nothing is saved, and it isn't told of a setup it never saw", async () => {
    const under = await campUnderTest(place);
    const old = await open(under);
    const saved = await under.records.save(under.built(old, 1));
    await under.changeSetup();
    assert.deepEqual(await under.records.save(under.built(old, 1)), {
      answer: { seen: old.seen, marksFound: [], nothingWritten: true }
    });
    assert.ok("answer" in saved);
    const next = await under.records.save({
      ...under.built(old, 2),
      seen: saved.answer.seen
    });
    assert.ok("failure" in next);
    assert.equal(next.failure.kind, "changedSince");
  });
});

describe("a save that isn't this week's", () => {
  it("a locked set time can't be renamed", async () => {
    const camp = lockCell(benchCamp("small"), 1);
    const [day, ...rest] = camp.schedule.days;
    assert.ok(day);
    const { local, opened: first } = await put({
      ...camp,
      schedule: {
        ...camp.schedule,
        days: [
          {
            ...day,
            items: [{ kind: "F", id: "lunch", name: "Lunch" }],
            rows: day.rows.map(() => ",1,^,,")
          },
          ...rest
        ]
      }
    });
    const built = generated(first, 1);
    const reply = await local.records.save({
      ...built,
      days: built.days.map((one) => ({
        ...one,
        items: one.items.map((item) =>
          item.kind === "F" ? { ...item, name: "HACKED" } : item
        )
      }))
    });
    assert.deepEqual(reply, {
      failure: {
        kind: "refused",
        problem: {
          day: day.date,
          group: "g00",
          timeBlock: "b1",
          says: "cellLocked"
        }
      }
    });
    assert.deepEqual(await opened(local, camp), first);
    assert.ok("answer" in (await local.records.save(built)));
  });

  it("what is only noted from a file stays where it is locked: saved", async () => {
    const camp = lockCell(benchCamp("small"), 1);
    const [day, ...rest] = camp.schedule.days;
    assert.ok(day);
    const { local, opened: first } = await put({
      ...camp,
      schedule: {
        ...camp.schedule,
        days: [
          {
            ...day,
            items: [{ kind: "A", id: null, name: "Pottery" }],
            rows: day.rows.map((row, g) => (g === 0 ? ",1,,," : row))
          },
          ...rest
        ]
      }
    });
    const built = generated(first, 1);
    assert.ok(built.days[0]?.items.some(({ name }) => name === "Pottery"));
    const saved = await local.records.save(built);
    assert.ok("answer" in saved, JSON.stringify(saved));
  });

  it("a locked cell in the middle: the core's own lock gate says which", async () => {
    const plainCamp = benchCamp("small");
    const camp = lockCell(plainCamp, 2);
    const { local, opened: first } = await put(camp);
    const unlocked = generated({ ...first, schedule: plainCamp.schedule }, 1);
    assert.deepEqual(await local.records.save(unlocked), {
      failure: {
        kind: "refused",
        problem: {
          day: plainCamp.schedule.days[0]?.date,
          group: "g00",
          timeBlock: "b2",
          says: "cellLocked"
        }
      }
    });
    assert.ok("answer" in (await local.records.save(generated(first, 1))));
  });

  it("a set time renamed in setup since the week was started: built and saved as it was", async () => {
    const camp = benchCamp("small");
    const [day, ...rest] = camp.schedule.days;
    assert.ok(day);
    const { local, opened: first } = await put({
      ...camp,
      fixedActivities: [
        { id: "lunch", name: "Big lunch", location: null, sortOrder: null }
      ],
      schedule: {
        ...camp.schedule,
        days: [
          {
            ...day,
            items: [{ kind: "F", id: "lunch", name: "Lunch" }],
            rows: day.rows.map(() => ",,1,^,")
          },
          ...rest
        ]
      }
    });
    const saved = await local.records.save(generated(first, 1));
    assert.ok("answer" in saved, JSON.stringify(saved));
  });

  it("an activity is kept by the name setup gives it", async () => {
    const camp = benchCamp("small");
    const { local, opened: first } = await put(camp);
    const built = generated(first, 1);
    await local.records.save({
      ...built,
      days: built.days.map((day) => ({
        ...day,
        items: day.items.map((one) => ({ ...one, name: "Made up" }))
      }))
    });
    const { schedule } = await opened(local, camp);
    assert.deepEqual(
      schedule.days.map(({ items }) => items),
      built.days.map(({ items }) => items)
    );
  });
});

const NO_PROGRAM = [undefined, null, 7, [], "", " "] as const;

describe("a request that can't be read", () => {
  it("a week opened with no program that is one: refused", async () => {
    const camp = benchCamp("small");
    const { local } = await put(camp);
    for (const program of NO_PROGRAM) {
      const got = await sent(
        local,
        JSON.stringify({ ...weekOf(camp), program }),
        "read"
      );
      assert.equal(
        got.text,
        refusedWith({ field: "program", says: "requestMissing" })
      );
      assert.equal(got.status, 400);
    }
  });

  const badly: [
    string,
    (change: Record<string, unknown>) => unknown,
    object
  ][] = [
    ["a list", () => [], { field: "", says: "requestMissing" }],
    ["null", () => null, { field: "", says: "requestMissing" }],
    [
      "a kind of change Shoresh doesn't know",
      (change) => ({ ...change, what: "everything" }),
      { field: "what", says: "requestMissing" }
    ],
    [
      "no seen",
      ({ seen, ...rest }) => (seen === undefined ? {} : rest),
      { field: "seen", says: "requestMissing" }
    ],
    [
      "a field Shoresh doesn't know",
      (change) => ({ ...change, locks: [] }),
      { field: "locks", says: "unknownField" }
    ],
    [
      "an id that is a number",
      (change) => ({ ...change, week: 7 }),
      { field: "week", says: "requestMissing" }
    ],
    ...["|", "\0"].map((joint): (typeof badly)[number] => [
      `an id with ${JSON.stringify(joint)} in it, which the core joins ids with`,
      (change) => ({ ...change, week: `week${joint}1` }),
      { field: "week", says: "requestMissing" }
    ]),
    [
      "an id longer than 100 characters",
      (change) => ({ ...change, week: "w".repeat(101) }),
      { field: "week", says: "requestMissing" }
    ],
    ...NO_PROGRAM.map((program): (typeof badly)[number] => [
      `program sent as ${program === undefined ? "nothing" : JSON.stringify(program)}`,
      (change) => ({ ...change, program }),
      { field: "program", says: "requestMissing" }
    ]),
    [
      "an option that isn't whole",
      (change) => ({ ...change, option: 1.5 }),
      { field: "option", says: "requestMissing" }
    ],
    [
      "a day that isn't a date",
      (change) => ({
        ...change,
        days: [{ date: "2026-02-30", items: [], rows: [] }]
      }),
      { field: "days[0].date", says: "requestMissing" }
    ],
    [
      "a cell that isn't one",
      (change) => ({
        ...change,
        days: [{ date: "2026-07-06", items: [], rows: ["1,swim"] }]
      }),
      { field: "days[0].rows[0]", says: "requestMissing" }
    ],
    [
      "an item of a kind Shoresh doesn't know",
      (change) => ({
        ...change,
        items: [{ kind: "Z", id: "a", name: "A" }]
      }),
      { field: "days[0].items[0].kind", says: "requestMissing" }
    ],
    [
      "the same in no day",
      (change) => ({
        ...change,
        items: [{ kind: "Z", id: "a", name: "A" }],
        days: []
      }),
      { field: "items[0].kind", says: "requestMissing" }
    ],
    ...[0, 3, 1.5].map((number): (typeof badly)[number] => [
      `an activity pointed to that isn't in the list: ${String(number)}`,
      (change) => ({
        ...change,
        items: [
          { kind: "A", id: "a0", name: "a0" },
          { kind: "A", id: "a1", name: "a1" }
        ],
        days: [{ date: "2026-07-06", items: [2, number], rows: [] }]
      }),
      { field: "days[0].items[1]", says: "requestMissing" }
    ]),
    [
      "days that come to far more than was sent",
      (change) => ({
        ...change,
        items: [{ kind: "T", id: null, name: "n".repeat(250) }],
        days: [
          {
            date: "2026-07-06",
            items: Array.from({ length: 40_000 }, () => 1),
            rows: []
          }
        ]
      }),
      { field: "days[0].items[21276]", says: "requestTooBig" }
    ],
    [
      "notes in another version's shape",
      (change) => ({
        ...change,
        notes: { v: 2, open: [], blank: [], floor: null, cut: 0 }
      }),
      { field: "notes.v", says: "requestMissing" }
    ]
  ];
  for (const [name, spoil, problem] of badly) {
    it(`${name}: refused, and nothing is saved`, async () => {
      const camp = benchCamp("small");
      const { local, opened: first } = await put(camp);
      const change = { ...asSent(generated(first, 1)) };
      const got = await sent(local, JSON.stringify(spoil(change)));
      assert.equal(got.text, refusedWith(problem));
      assert.equal(got.status, 400);
      assert.deepEqual(await opened(local, camp), first);
    });
  }

  it("text that is not JSON: refused, reading and saving", async () => {
    const local = place.camp();
    for (const address of ["read", "save"]) {
      for (const body of ["", "{", new Uint8Array([0x7b, 0xff, 0x7d])]) {
        const got = await sent(local, body, address);
        assert.equal(got.text, refusedWith({ says: "requestNotJson" }));
        assert.equal(got.status, 400);
      }
    }
  });

  it("a change by hand that points to a cell's activity, time block or mark that isn't there: refused", async () => {
    const { local, opened: first } = await put(benchCamp("small"));
    const good = asSent({
      ...everyCellChanged(first),
      seen: first.seen
    }) as { runs: Record<string, number[]>[]; slots: string[] };
    for (const [field, number] of [
      ["timeBlocks", 6],
      ["before", good.slots.length + 1],
      ["after", -good.slots.length - 1],
      // A mark there is none of: 3 is the last (slots.ts MARKS).
      ["locked", 4],
      ["leaves", 4]
    ] as const) {
      const [run, ...rest] = good.runs;
      const got = await sent(
        local,
        JSON.stringify({
          ...good,
          runs: [{ ...run, [field]: [number] }, ...rest]
        })
      );
      assert.equal(
        got.text,
        refusedWith({ field: `runs[0].${field}[0]`, says: "requestMissing" })
      );
    }
  });

  it("a save from a page opened before saves were written this way: told to reload, nothing saved", async () => {
    const camp = benchCamp("small");
    const { local, opened: first } = await put(camp);
    const words = campWordsIn(
      answerTo(campWordsRequest(first)) as CampWordsAnswer
    );
    const built = generated(first, 1);
    for (const old of [
      built,
      { ...built, what: "restoredWeek" },
      everyCellChanged(first),
      { ...asSent(built), format: 3 }
    ]) {
      const got = await sent(local, JSON.stringify(old));
      assert.equal(
        got.text,
        refusedWith({ field: "format", says: "savedByNewerVersion" })
      );
      const { failure } = JSON.parse(got.text) as { failure: Failure };
      assert.equal(needsFreshPage(failure), true);
      assert.match(
        notSaved(failure, first, words, () => ({ long: "" })),
        /Reload the page/
      );
    }
    assert.deepEqual(await opened(local, camp), first);
  });

  it("one byte over the limit: refused; at the limit, read", async () => {
    const camp = benchCamp("small");
    const { local, opened: first } = await put(camp);
    const change = JSON.stringify(asSent(generated(first, 1)));
    const over = await sent(local, change.padEnd(MOST_BYTES + 1, " "));
    assert.equal(over.text, refusedWith({ says: "requestTooBig" }));
    assert.equal(over.status, 413);
    assert.deepEqual(await opened(local, camp), first);
    const at = await sent(local, change.padEnd(MOST_BYTES, " "));
    assert.equal(at.status, 200);
  });

  it("one that never says its size is stopped at the limit too", async () => {
    const status = await new Promise<number | undefined>((resolve, reject) => {
      const request = httpRequest(
        `${place.server().url}/records/save`,
        { method: "POST", headers: place.server().headers },
        (response) => {
          response.resume();
          resolve(response.statusCode);
        }
      );
      request.on("error", reject);
      request.write(" ".repeat(MOST_BYTES));
      request.end(" ");
    });
    assert.equal(status, 413);
  });

  it("only POST, and each failure's own status", async () => {
    const { local, opened: first } = await put(benchCamp("small"));
    for (const address of ["read", "save"]) {
      const got = await local.send(`${place.server().url}/records/${address}`, {
        method: "GET"
      });
      assert.equal(got.status, 405);
    }
    const good = await sent(local, JSON.stringify(asSent(generated(first, 1))));
    assert.equal(good.status, 200);
    assert.equal(good.headers.get("content-type"), "application/json");
    assert.equal(good.headers.get("cache-control"), "no-store");
    const late = await sent(local, JSON.stringify(asSent(generated(first, 2))));
    assert.equal(late.status, 409);
  });
});

describe("a group away this week", () => {
  it("nothing is built for it; the others are, and it is saved", async () => {
    const camp = benchCamp("small");
    const [away, ...others] = camp.groups;
    assert.ok(away);
    const exception = {
      id: "away",
      activity: null,
      location: null,
      group: away.id,
      fixedActivity: null,
      recurringActivity: null
    };
    const { local, opened: first } = await put({
      ...camp,
      weekExceptions: [exception]
    });
    const change = generated(first, 1);
    const at = first.schedule.days[0]?.groups.findIndex(
      ({ id }) => id === away.id
    );
    assert.ok(at !== undefined && at >= 0);
    change.days.forEach(({ rows }, d) => {
      assert.equal(rows[at], first.schedule.days[d]?.rows[at]);
      assert.equal(rows.filter((row) => /\d/.test(row)).length, others.length);
    });
    assert.ok("answer" in (await local.records.save(change)));
  });
});

describe("a camp over the years", () => {
  it("another season, and another week, are never mixed in or touched", async () => {
    const camp = benchCamp("medium");
    const { local, opened: first } = await put(camp);
    // Next year's: a copy, so every id is there twice.
    const nextYear: CampWeek = {
      ...camp,
      season: { ...camp.season, id: "season-2", name: "Summer 2027" },
      activities: camp.activities.map((one) => ({
        ...one,
        name: `${one.name} 2`
      }))
    };
    await local.put(nextYear);
    // And another week this year, with a group away.
    await local.run(
      {
        query: `INSERT INTO "week" ("season", "id", "name", "startDate", "endDate")
                SELECT "season", 'week-2', 'Week 2', "startDate", "endDate"
                FROM "week" WHERE "season" = ?`,
        values: [camp.season.id]
      },
      {
        query: `INSERT INTO "schedule" SELECT "season", "program", 'week-2', "revision", "option", "notes", NULL, NULL
                FROM "schedule" WHERE "season" = ?`,
        values: [camp.season.id]
      },
      {
        query: `INSERT INTO "scheduleDay"
                SELECT "season", "program", 'week-2', "date", "format", "blocks", "groups", "items", "rows", "locks"
                FROM "scheduleDay" WHERE "season" = ?`,
        values: [camp.season.id]
      },
      {
        query: `INSERT INTO "weekException" ("season", "week", "id", "group") VALUES (?, 'week-2', 'away', ?)`,
        values: [camp.season.id, camp.groups[0]?.id ?? ""]
      }
    );
    assert.deepEqual(await opened(local, camp), first);
    const others = [
      weekOf(nextYear),
      { ...weekOf(camp), week: "week-2" }
    ] as const;
    const before = await Promise.all(
      others.map((one) => local.records.read(one))
    );
    const [year, week] = before;
    assert.ok(year && "answer" in year && week && "answer" in week);
    assert.deepEqual(year.answer.activities, nextYear.activities);
    assert.deepEqual(week.answer.schedule.days, first.schedule.days);
    assert.deepEqual(
      week.answer.weekExceptions.map(({ group }) => group),
      [camp.groups[0]?.id]
    );
    assert.ok("answer" in (await local.records.save(generated(first, 1))));
    assert.deepEqual(
      await Promise.all(others.map((one) => local.records.read(one))),
      before
    );
  });
});

describe("a very large camp", () => {
  it("20,000 rows of who can do what: the week still opens", async () => {
    const camp = benchCamp("small");
    const { local } = await put(camp);
    await local.run({
      query: `INSERT INTO "eligibility" ("season", "id", "activity", "group")
              WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 20000)
              SELECT ?, 'many-' || i, ?, ? FROM n`,
      values: [
        camp.season.id,
        camp.activities[0]?.id ?? "",
        camp.groups[0]?.id ?? ""
      ]
    });
    const { eligibilities } = await opened(local, camp);
    assert.equal(eligibilities.length, camp.eligibilities.length + 20000);
  });
});

describe("a week Generate can't be given yet", () => {
  it("one that was never started: refused", async () => {
    const camp = benchCamp("small");
    const { local } = await put(camp);
    await local.run({ query: `DELETE FROM "schedule"`, values: [] });
    const read = await local.records.read(weekOf(camp));
    assert.ok("failure" in read && read.failure.kind === "refused");
    assert.equal(read.failure.problem.says, "weekNotStarted");
  });
});

describe("the tables' own rules", () => {
  const camp = benchCamp("small");
  const refusals: [string, string, RegExp][] = [
    [
      "an activity at a location that isn't there",
      `UPDATE "activity" SET "location" = 'nowhere'`,
      /FOREIGN KEY/
    ],
    [
      "a group in no division",
      `UPDATE "group" SET "division" = 'nowhere'`,
      /FOREIGN KEY/
    ],
    ["a division with groups deleted", `DELETE FROM "division"`, /FOREIGN KEY/],
    [
      "a day of a week that isn't there",
      `UPDATE "scheduleDay" SET "week" = 'nobody'`,
      /FOREIGN KEY/
    ],
    [
      "a week exception for two things",
      `INSERT INTO "weekException" ("season", "week", "id", "group", "location")
       SELECT "season", '${camp.week.id}', 'x', "id", 'any' FROM "group" LIMIT 1`,
      /CHECK/
    ],
    [
      "a half day Shoresh doesn't know",
      `UPDATE "group" SET "availability" = 'Sometimes'`,
      /CHECK/
    ],
    [
      "a time block that starts at 29:00",
      `UPDATE "timeBlock" SET "startTime" = '29:00'`,
      /CHECK/
    ],
    [
      "a time block that ends at 24:00",
      `UPDATE "timeBlock" SET "endTime" = '24:00'`,
      /CHECK/
    ],
    [
      "a day that can't be read",
      `UPDATE "scheduleDay" SET "rows" = 'not json'`,
      /CHECK/
    ],
    [
      "text for a number",
      `UPDATE "activity" SET "length" = 'two'`,
      /cannot store TEXT/
    ],
    [
      "an early-week count of 0",
      `UPDATE "activity" SET "earlyWeekCount" = 0`,
      /CHECK/
    ],
    [
      "two seasons of one name",
      `INSERT INTO "season" SELECT 's2', upper("name"), "startDate", "endDate", 0, 0, 'r' FROM "season"`,
      /UNIQUE/
    ]
  ];
  for (const [name, query, why] of refusals) {
    it(`${name}: refused`, async () => {
      const { local, opened: first } = await put(camp);
      await assert.rejects(local.run({ query, values: [] }), why);
      assert.deepEqual(await opened(local, camp), first);
    });
  }

  describe("an off time is a whole box of the When it runs grid", () => {
    it("one with only a day, or only a time block, is never stored: today's setup can't make one", async () => {
      const camp = benchCamp("small");
      const { local } = await put(camp);
      const [activity] = camp.activities;
      const [block] = camp.timeBlocks;
      assert.ok(activity && block);
      const halves: [string | null, string | null][] = [
        ["Monday", null],
        [null, block.id]
      ];
      for (const [day, timeBlock] of halves) {
        await assert.rejects(
          local.run({
            query: `INSERT INTO "offTime" ("season", "id", "activity", "day", "timeBlock") VALUES (?, 'half', ?, ?, ?)`,
            values: [camp.season.id, activity.id, day, timeBlock]
          })
        );
      }
    });
  });
});

describe("a week with more in it than any camp's: 60 groups, 10 time blocks, 56 days", () => {
  it("is built, put back whole and changed in every cell, each read back the same, with room to spare", async () => {
    const camp = campOfSize(LONGEST);
    const { local, opened: first } = await put(camp);
    const save = async (
      change: Change,
      most: number
    ): Promise<OpenedWeek["schedule"]["days"]> => {
      const size = JSON.stringify(asSent(change)).length;
      assert.ok(size < most, `${change.what}: ${String(size)} letters`);
      const reply = await local.records.save(change);
      assert.ok("answer" in reply, JSON.stringify(reply));
      return (await opened(local, camp)).schedule.days;
    };
    const cellsOf = (
      days: readonly { items: readonly object[]; rows: readonly string[] }[]
    ): object[] => days.map(({ items, rows }) => ({ items, rows }));
    for (const [option, what] of [
      [1, "builtWeek"],
      [2, "restoredWeek"]
    ] as const) {
      const change = filled(first, option, what);
      const { seen } = await opened(local, camp);
      const days = await save({ ...change, seen }, MOST_BYTES / 10);
      assert.deepEqual(cellsOf(days), cellsOf(change.days));
    }
    const edit = everyCellChanged(await opened(local, camp));
    const days = await save(edit, MOST_BYTES / 2);
    assert.deepEqual(
      days.flatMap((day) => day.groups.map((_, g) => slotsIn(day, g))),
      edit.runs.map(({ after: now }) => now)
    );
    assert.ok(
      days.every((day) =>
        day.groups.every((_, g) => marksIn(day, g).every((one) => one === "2"))
      ),
      "what a person placed is changed by hand"
    );
  });

  it("is refused, and nothing of it kept, when what it holds comes to over 6 MB as it is kept, however little was sent", async () => {
    const camp = benchCamp("small");
    const [first] = camp.activities;
    assert.ok(first);
    // Setup's name for it is what is kept: three bytes a letter, and none of them sent.
    const activities = camp.activities.map((one) =>
      one === first ? { ...one, name: "\u20ac".repeat(80) } : one
    );
    const { local, opened: week } = await put({ ...camp, activities });
    const listed = (times: number): Change => {
      const change = generated(week, 1);
      const [monday, ...others] = change.days;
      assert.ok(monday);
      const again = Array.from({ length: times }, () => ({
        kind: "A" as const,
        id: first.id,
        name: "a"
      }));
      const items = [...monday.items, ...again];
      return { ...change, days: [{ ...monday, items }, ...others] };
    };
    const over = listed(25_000);
    assert.ok(JSON.stringify(asSent(over)).length < 100_000);
    assert.deepEqual(
      await local.records.save(over),
      refused("requestTooBig", { field: "days[0].items" })
    );
    assert.equal((await opened(local, camp)).seen, week.seen);
    assert.ok("answer" in (await local.records.save(listed(15_000))));
  });

  it("is refused a change by hand that comes to over 6 MB as it is kept", async () => {
    const camp = campOfSize({ groups: 60, timeBlocks: 10, days: 14 });
    const { local, opened: first } = await put(camp);
    assert.ok("answer" in (await local.records.save(filled(first, 1))));
    const built = await opened(local, camp);
    const edit = everyCellChanged(built);
    // As an Undo of a file's own names: another in every cell of a day, the same ones each day.
    const seen = new Map<string, number>();
    const runs = edit.runs.map((run) => ({
      ...run,
      leaves: run.locked,
      after: run.after.map(() => {
        const n = seen.get(run.date) ?? 0;
        seen.set(run.date, n + 1);
        return `T=${String(n).padEnd(255, "\u20ac")}`;
      })
    }));
    const change = { ...edit, runs, items: [] };
    assert.ok(JSON.stringify(asSent(change)).length < 400_000);
    assert.deepEqual(
      await local.records.save(change),
      refused("requestTooBig", { field: "runs" })
    );
    assert.equal((await opened(local, camp)).seen, built.seen);
  });

  it("keeps two things of one id and two names apart as it is sent", () => {
    const first = { ...campOfSize(LONGEST), seen: "1.1" };
    const change = filled(first, 1);
    const [monday, ...others] = change.days;
    const [one] = monday?.items ?? [];
    assert.ok(monday && one);
    const items = [...monday.items, { ...one, name: "Its Old Name" }];
    const both = { ...change, days: [{ ...monday, items }, ...others] };
    assert.deepEqual(
      readAs(changeSent, JSON.parse(JSON.stringify(asSent(both)))),
      { answer: both }
    );
  });

  it("a page from before a cell could say it was changed by hand is understood, its locks as they were, and writes the same", () => {
    // What the preview's build ba8f512bf8a9 (commit b6d8ca01) sent.
    const theirs =
      '{"format":2,"what":"handEdit","season":"s","program":"p","week":"w","seen":"1.1","runs":[{"date":"2026-07-06","group":"g00","timeBlocks":[1,2],"before":[1,2],"after":[0,2],"locked":[1,0],"leaves":[0,1]}],"items":[{"kind":"A","id":"swim","name":"Swim"}],"slots":["A:art","A:swim"],"timeBlocks":["b0","b1"]}';
    const read = readAs(changeSent, JSON.parse(theirs));
    assert.ok("answer" in read && read.answer.what === "handEdit");
    const [run] = read.answer.runs;
    assert.deepEqual(run?.locked, ["1", ""]);
    assert.deepEqual(run.leaves, ["", "1"]);
    assert.deepEqual(
      JSON.parse(JSON.stringify(asSent(read.answer))),
      JSON.parse(theirs)
    );
  });

  it("sends an activity once however many days have it, so a longer week is hardly bigger", () => {
    const sizes = [5, 6].map(
      (days) =>
        JSON.stringify(
          asSent(
            filled({ ...campOfSize({ ...LONGEST, days }), seen: "1.1" }, 1)
          )
        ).length
    );
    const [five = 0, six = 0] = sizes;
    // One more day's cells and its pointers: far less than its 60 activities said again.
    assert.ok(six - five < 2200, String(six - five));
  });
});
