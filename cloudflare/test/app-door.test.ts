/**
 * The door that answers today's screens' Apex calls (app/door/), asked as a screen asks it.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import type { AskCore } from "../../screens/records/in-browser.ts";
import { campWithTimes } from "../app/camps.ts";
import type { CampInTab } from "../app/door/camp.ts";
import type { KeptKind } from "../app/door/kept-kinds.ts";
import type { Family } from "../app/door/door.ts";
import {
  answerWith,
  ask,
  campInThisTab,
  doorOver,
  FAMILIES,
  fileOf,
  FILES,
  hereIn,
  tab,
  OPEN_SEASON,
  written
} from "./app-doors.ts";
import { appModules } from "./app-modules.ts";
import { builtWeeksOf, holdsPlaced } from "../app/door/placed.ts";
import { generated, replyTo } from "./engine.ts";

const LWC = path.resolve(
  import.meta.dirname,
  "../../force-app/main/default/lwc"
);
const { stepsShown } = await appModules();

const MEDIUM = fileOf(campWithTimes("medium"));
const open = (
  storage: Storage,
  camp = MEDIUM,
  askCore?: AskCore
): CampInTab => {
  const here = campInThisTab(camp, storage, askCore);
  answerWith(doorOver(here));
  return here;
};
const rename = (name: string, seen: string, more?: object): Promise<unknown> =>
  ask("SetupTablesController.saveRow", {
    record: { sobjectType: "Group__c", Id: "g00", Name: name },
    seen: { Name: seen },
    ...more
  });
const setupText = async (): Promise<string> =>
  JSON.stringify(await ask("SeasonSetupController.getSeasonSetupInCamp"));

const refused = (says: RegExp) => (error: unknown) => {
  const { ok, body } = error as {
    ok: boolean;
    body: { message: string; exceptionType?: string };
  };
  assert.equal(ok, false);
  assert.match(body.message, says);
  assert.equal(body.exceptionType, "System.AuraHandledException");
  return true;
};

const DRAFT = "generated-p2-w2";
/** A version as its family keeps it: every fact a schedule has, and no other. */
const VERSION = {
  id: "v1",
  program: "p2",
  week: "w2",
  status: "Version",
  origin: "Generated",
  name: "First try",
  revision: 1,
  option: 1,
  notes: null,
  days: []
} as const;

describe("today's screens' door, over the camp in this tab", () => {
  it("keeps a renamed group across a reload", async () => {
    const storage = tab();
    open(storage);
    assert.deepEqual(await rename("Acorn Owls", "Acorns"), {
      id: "g00",
      changed: []
    });
    open(storage);
    const text = await setupText();
    assert.match(text, /"Acorn Owls"/);
    assert.doesNotMatch(text, /"Acorns"/);
  });

  it("shows a name someone else changed, and writes nothing over it", async () => {
    open(tab());
    await rename("Acorn Owls", "Acorns");
    assert.deepEqual(await rename("Oak Owls", "Acorns"), {
      id: null,
      changed: ["Name"],
      theirs: { Id: "g00", Name: "Acorn Owls" }
    });
    assert.match(await setupText(), /"Acorn Owls"/);
  });

  it("refuses a blank name in Salesforce's shape", async () => {
    open(tab());
    await assert.rejects(rename("  ", "Acorns"), refused(/required is blank/));
  });

  it("names a group that was removed", async () => {
    const camp = open(tab());
    await camp.changeSetup(
      ({ eligibilities, whoRows }) => {
        const its = (rows: readonly { id: string; group: string | null }[]) =>
          rows.filter(({ group }) => group === "g00").map(({ id }) => id);
        return {
          rows: [
            { do: "delete", kind: "groups", id: "g00" },
            ...its(eligibilities).map(
              (id) => ({ do: "delete", kind: "eligibilities", id }) as const
            ),
            ...its(whoRows).map(
              (id) => ({ do: "delete", kind: "whoRows", id }) as const
            )
          ]
        };
      },
      { of: OPEN_SEASON }
    );
    await assert.rejects(
      rename("Acorn Owls", "Acorns"),
      refused(/^"Acorn Owls" was deleted by someone else\.$/)
    );
  });

  it("says plainly what isn't here yet, with the call's name in the console", async (t) => {
    const { mock } = t.mock.method(console, "error", () => undefined);
    open(tab());
    // No screen makes this call, so no family will ever answer it.
    await assert.rejects(ask("MadeUpController.neverMade"), (error) => {
      assert.equal(
        (error as { body: { stackTrace: string } }).body.stackTrace,
        "MadeUpController.neverMade"
      );
      return refused(/^That isn't here yet\.$/)(error);
    });
    assert.deepEqual(mock.calls[0]?.arguments, [
      "Not answered here yet: MadeUpController.neverMade"
    ]);
  });

  it("changes setup and a family's rows together or not at all, one change at a time", async () => {
    let full = false;
    // Full for the camp itself; a small row alone would still go in.
    const storage = tab((_, text) => full && text.includes('"seasons"'));
    const camp = open(storage);
    const { groups } = await camp.setup(OPEN_SEASON);
    const [first] = groups;
    assert.ok(first);
    const named = (name: string) => () => ({
      rows: [
        { do: "change", kind: "groups", row: { ...first, name } } as const
      ],
      beside: [{ kind: "goneHolders", id: name, row: { id: name } } as const]
    });
    const nameNow = async (one: CampInTab): Promise<string | undefined> =>
      (await one.setup(OPEN_SEASON)).groups.find(({ id }) => id === first.id)
        ?.name;

    // The camp's rules refuse it: nothing beside it is kept either.
    await assert.rejects(
      camp.changeSetup(named(" "), { of: OPEN_SEASON }),
      refused(/required is blank/)
    );
    full = true;
    await assert.rejects(
      camp.changeSetup(named("Owls"), { of: OPEN_SEASON }),
      refused(/keep it/)
    );
    full = false;
    assert.equal(await nameNow(camp), first.name);
    assert.deepEqual(camp.kept("goneHolders"), []);

    // Each is planned from what the one before it left.
    const seen: (string | undefined)[] = [];
    await Promise.all(
      ["Owls", "Bats"].map((name) =>
        camp.changeSetup(
          (now) => {
            seen.push(now.groups.find(({ id }) => id === first.id)?.name);
            return named(name)();
          },
          { of: OPEN_SEASON }
        )
      )
    );
    assert.deepEqual(seen, [first.name, "Owls"]);
    for (const one of [camp, open(storage)]) {
      assert.equal(await nameNow(one), "Bats");
      assert.deepEqual(one.kept("goneHolders"), [
        { id: "Owls" },
        { id: "Bats" }
      ]);
    }
  });

  it("saves a week and a family's rows together or not at all, one save at a time", async (t) => {
    t.mock.method(console, "error", () => undefined);
    let full = false;
    // Full for the camp itself; a small row alone would still go in.
    const storage = tab((_, text) => full && text.includes('"seasons"'));
    const camp = open(storage);
    const { seen, schedule } = await hereIn(camp).opened();
    const week = (at: string, option: number) =>
      ({
        what: "builtWeek",
        season: "season",
        program: "p2",
        week: "w2",
        seen: at,
        option,
        notes: null,
        days: schedule.days.map(({ date, items, rows }) => ({
          date,
          items,
          rows
        }))
      }) as const;
    const fact = (id: string) =>
      ({ kind: "goneHolders", id, row: { id } }) as const;
    const isThere = async (option: number | null, ids: string[]) => {
      for (const one of [camp, open(storage)]) {
        const [built, ...more] = await one.weeks();
        assert.deepEqual([built?.option ?? null, more], [option, []]);
        assert.deepEqual(
          one.kept("goneHolders").map(({ id }) => id),
          ids
        );
      }
    };

    full = true;
    await assert.rejects(
      camp.records.save(week(seen, 1), [fact("full")]),
      refused(/didn't keep it/)
    );
    full = false;
    await isThere(null, []);
    // Something wrong beside it, and the week isn't saved either.
    await assert.rejects(
      camp.records.save(week(seen, 1), [
        { kind: "schedules", id: "v1", row: { ...VERSION, published: null } }
      ]),
      refused(/nothing was changed/)
    );
    await isThere(null, []);

    // Asked at once: the second is of a week the first has changed.
    const [first, second] = await Promise.all([
      camp.records.save(week(seen, 1), [fact("first")]),
      camp.records.save(week(seen, 2), [fact("second")])
    ]);
    assert.ok("answer" in first);
    assert.ok("failure" in second);
    await isThere(1, ["first"]);
    // The very same week again: nothing of it is written, and what goes with it still is.
    const again = await camp.records.save(week(first.answer.seen, 1), [
      fact("again")
    ]);
    assert.ok("answer" in again);
    await isThere(1, ["first", "again"]);
  });

  it("replaces a whole week as a person chose, its locks and frame too, with a family's rows or not at all", async (t) => {
    t.mock.method(console, "error", () => undefined);
    let full = false;
    const storage = tab(() => full);
    const camp = open(storage);
    const which = { season: "season", program: "p2", week: "w2" };
    const fact = (id: string) =>
      ({ kind: "goneHolders", id, row: { id } }) as const;
    const opened = () => hereIn(camp).opened();
    const [first] = (await opened()).schedule.days;
    assert.ok(first);
    assert.ok(first.locks.some((row) => row.includes("1")));
    const bare = {
      ...first,
      groups: first.groups.slice(1),
      rows: first.rows.slice(1).map((row) => row.replace(/[^,]/g, "")),
      items: [],
      locks: []
    };
    const week = { option: 3, notes: null, days: [bare] };

    // Given the week as it is; null changes nothing.
    assert.equal(
      await camp.records.replace(which, ({ rev, option, days }) => {
        assert.deepEqual([rev, option], [0, null]);
        assert.deepEqual(days[0], first);
        return null;
      }),
      null
    );
    full = true;
    await assert.rejects(
      camp.records.replace(which, () => ({ week, beside: [fact("full")] })),
      refused(/didn't keep it/)
    );
    full = false;
    await assert.rejects(
      camp.records.replace(which, () => ({
        week: { ...week, days: [{ ...bare, date: "today" }] },
        beside: [fact("wrong")]
      })),
      /Not a week/
    );
    for (const other of [
      { ...which, week: "w9" },
      { ...which, program: "p9" },
      { ...which, season: "s9" }
    ]) {
      await assert.rejects(
        camp.records.replace(other, () => ({ week })),
        refused(/nothing was changed/)
      );
    }
    assert.deepEqual(await camp.weeks(), []);
    assert.deepEqual(camp.kept("goneHolders"), []);

    const seen = await camp.records.replace(which, () => ({
      week,
      beside: [fact("kept")]
    }));
    for (const one of [camp, open(storage)]) {
      const now = await hereIn(one).opened();
      assert.equal(now.seen, seen);
      assert.deepEqual(now.schedule, week);
      assert.deepEqual(one.kept("goneHolders"), [{ id: "kept" }]);
    }
    // In turn: the second is given what the first left.
    const revs: number[] = [];
    await Promise.all(
      [1, 2].map(() =>
        camp.records.replace(which, ({ rev }) => {
          revs.push(rev);
          return { week };
        })
      )
    );
    assert.deepEqual(revs, [1, 2]);
  });

  it("lays a week down once for each setup, and one of a setup since changed isn't saved", async () => {
    let laid = 0;
    const camp = open(tab(), MEDIUM, (request) => {
      laid += request.includes('"startWeek"') ? 1 : 0;
      return Promise.resolve(replyTo(request));
    });
    const here = hereIn(camp);
    const { seen, schedule } = await here.opened();
    await here.opened();
    assert.equal(laid, 1);
    await rename("Acorn Owls", "Acorns");
    const old = await camp.records.save({
      what: "builtWeek",
      season: "season",
      program: "p2",
      week: "w2",
      seen,
      option: 1,
      notes: null,
      days: schedule.days.map(({ date, items, rows }) => ({
        date,
        items,
        rows
      }))
    });
    assert.ok("failure" in old);
    assert.equal(old.failure.kind, "changedSince");
    await here.opened();
    assert.equal(laid, 2);
    // One that isn't in setup is never asked for.
    await assert.rejects(here.opened("p2", "w9"), refused(/Reload the page/));
    assert.equal(laid, 2);
  });

  it("still saves a built week once what is in it is renamed or moved in setup", async () => {
    const storage = tab();
    const camp = open(storage);
    const here = hereIn(camp);
    const save = async (option: number): Promise<unknown> => {
      const { seen, schedule } = await here.opened();
      return camp.records.save({
        what: "builtWeek",
        season: "season",
        program: "p2",
        week: "w2",
        seen,
        option,
        notes: null,
        days: schedule.days.map(({ date, items, rows }) => ({
          date,
          items,
          rows
        }))
      });
    };
    assert.ok("answer" in ((await save(1)) as object));
    const change = (object: string, fields: object, seen: object) =>
      ask("SetupTablesController.saveRow", {
        record: { sobjectType: `${object}__c`, ...fields },
        seen
      });
    await change(
      "FixedActivity",
      { Id: "fix1", Name: "Big Lunch" },
      { Name: "Lunch" }
    );
    await change(
      "RecurringActivity",
      { Id: "rec1", Name: "Tidy-Up" },
      { Name: "Cabin Clean-Up" }
    );
    const [b0, b1] = (await camp.setup(OPEN_SEASON)).timeBlocks;
    assert.ok(b0 && b1);
    const earlier = b1.endTime.replace(/\d$/, (last) =>
      last === "0" ? "1" : "0"
    );
    await change("TimeBlock", { Id: b0.id, Name: "First" }, { Name: b0.name });
    await change(
      "TimeBlock",
      { Id: b1.id, Name: "Second", EndTime__c: `${earlier}:00.000Z` },
      { Name: b1.name, EndTime__c: `${b1.endTime}:00.000Z` }
    );
    const [day] = (await here.opened()).schedule.days;
    assert.ok(day?.items.some(({ name }) => name === "Big Lunch"));
    // One at other times than setup's keeps the name it was built with (WEEK-6.21).
    assert.deepEqual(
      day?.blocks.slice(0, 2).map(({ name }) => name),
      ["First", b1.name]
    );
    assert.ok("answer" in ((await save(2)) as object));
    assert.equal((await camp.weeks())[0]?.option, 2);
    // A person's own change of the whole week keeps those names too, so the next build is saved.
    const { schedule } = await here.opened();
    await camp.records.replace(
      { season: "season", program: "p2", week: "w2" },
      () => ({ week: schedule })
    );
    assert.ok("answer" in ((await save(3)) as object));
  });

  it("refuses a schedule with anything wrong or more in it as it is kept, so the camp still opens", async (t) => {
    t.mock.method(console, "error", () => undefined);
    const storage = tab();
    const camp = open(storage);
    for (const wrong of [
      { savedAt: "2026-07-01" },
      { published: null },
      { week: undefined },
      { program: null },
      { id: "another" }
    ]) {
      assert.throws(
        () => {
          camp.keep([
            { kind: "goneHolders", id: "v1", row: { id: "v1" } },
            { kind: "schedules", id: "v1", row: { ...VERSION, ...wrong } }
          ]);
        },
        refused(/nothing was changed/),
        JSON.stringify(wrong)
      );
    }
    assert.deepEqual(await hereIn(open(storage)).schedules(), []);
    assert.deepEqual(camp.kept("goneHolders"), []);
    // What else is known of it is a row of the family's own, kept with it.
    camp.keep([
      { kind: "schedules", id: "v1", row: VERSION },
      { kind: "goneHolders", id: "v1", row: { id: "v1" } }
    ]);
    await written(camp);
    const again = open(storage);
    assert.deepEqual(await hereIn(again).schedules(), [VERSION]);
    assert.deepEqual(again.kept("goneHolders"), [{ id: "v1" }]);
  });

  it("holds every kind of row to its shape as it is kept, and keeps no kind without one", async (t) => {
    t.mock.method(console, "error", () => undefined);
    const storage = tab();
    const camp = open(storage);
    const choice = {
      n: "Archery",
      a: "a1",
      l: null,
      add: null,
      r: 1,
      k: "ranked",
      d: null,
      p: null
    };
    const good = {
      schedules: {
        ...VERSION,
        days: [
          {
            date: "2026-07-06",
            blocks: [
              {
                id: "b0",
                name: "Period 1",
                startTime: "09:00",
                endTime: "09:45"
              }
            ],
            groups: [{ id: "g00", name: "Acorns" }],
            items: [{ kind: "A", id: "a1", name: "Archery" }],
            rows: ["1"],
            locks: []
          }
        ]
      },
      rainMarks: {
        id: "v1",
        days: [{ date: "2026-07-06", cells: ["g00|b0|a1"] }]
      },
      scheduleFacts: {
        id: "v1",
        savedAt: "2026-07-01T14:05:09.120Z",
        reason: "SavedByHand",
        publishedAt: null
      },
      acceptedLines: { id: "v1", lines: [{ k: "short|a1", s: null, n: 2 }] },
      campNamed: { id: "v1", name: "Maple Grove" },
      archivedSeasons: { id: "v1" },
      locationTypes: {
        id: "v1",
        season: "season",
        name: "Water",
        sortOrder: null
      },
      goneHolders: { id: "v1" },
      copiedFrom: { id: "v1", season: "season" },
      publishedSpecials: { id: "v1", specials: [] },
      setupMore: { id: "v1", locationType: null, notes: "Slippery" },
      learned: {
        id: "v1",
        question: "kind|Lunch",
        answer: "fixed",
        shape: null,
        fromSuggestion: false,
        fromLearned: false,
        guess: null,
        savedAt: "2026-07-03T12:00:00.000Z",
        answeredOn: "2026-07-03",
        byYou: true,
        byName: null,
        inBin: false
      },
      learnedEvents: {
        id: "v1",
        what: "forgotten",
        question: "kind|Lunch",
        answer: null,
        shape: null,
        fromSuggestion: false,
        answerId: null,
        savedAt: "2026-07-03T12:00:00.000Z",
        answeredOn: "2026-07-03",
        byYou: true,
        byName: null
      },
      campers: {
        id: "v1",
        season: "season",
        name: "Pickle Moonbeam",
        camperNumber: "101",
        comment: null,
        withdrawn: false
      },
      electiveRuns: {
        id: "v1",
        season: "season",
        name: "Chugim · Week 1",
        electiveSet: "set",
        week: "w2",
        schedule: "generated-p2-w2",
        status: "Committed",
        revision: 1,
        createdAt: "2026-07-01T14:05:09.120Z",
        sourceFile: "choices.csv",
        sourceFingerprint: "f1",
        timesFingerprint: "f2",
        dropped: [{ t: "2026-07-08|b2|div1", a: "a1", h: 2, m: 4 }],
        finalSchedule: null,
        finalizedAt: null,
        newVersionOf: null
      },
      camperChoices: {
        id: "v1",
        run: "r1",
        camper: "c1",
        group: null,
        choices: [choice],
        importedChoices: null,
        manualChange: false
      },
      seats: {
        id: "v1",
        run: "r1",
        camper: "c1",
        group: "g01",
        date: "2026-07-08",
        timeBlock: "b2",
        offering: "of1",
        linkedChoice: null,
        locked: false,
        byHand: true,
        activityName: null,
        locationName: null,
        groupName: null
      },
      linkedChoices: {
        id: "v1",
        name: "Archery all week",
        electiveSet: "set",
        offering: "of1",
        appliesTo: "OnlyThese",
        sortOrder: 1,
        divisions: ["div1"],
        periods: [{ weekday: "Wednesday", timeBlock: "b2" }]
      },
      imports: {
        id: "v1",
        season: "s1",
        files: "list.csv",
        createdAt: "2026-07-03T12:00:00.000Z",
        undoneAt: null,
        made: [{ term: "Location", id: "x", wrote: { name: "Field" } }],
        changed: [
          {
            what: "values",
            term: "Week",
            id: "w2",
            name: "Week 1",
            before: { startDate: "2026-07-06" },
            after: { startDate: "2026-07-07" }
          },
          {
            what: "who",
            term: "Activity",
            id: "a0",
            name: "Swim",
            before: ["div1"],
            after: []
          },
          {
            what: "out",
            term: "ActivityOffTime",
            id: "ot1",
            name: "Swim",
            row: { id: "ot1" },
            parts: []
          }
        ],
        versions: [{ id: "v2", name: "Imported from week.csv" }],
        left: [{ id: "a0", holds: "Swim" }],
        open: [{ key: "kind|Lunch", title: "What is Lunch?" }]
      },
      importFiles: { id: "v1", text: "[]" }
    } satisfies Record<KeptKind, object>;
    const bad: [string, object][] = [
      ["schedules", { ...VERSION, days: null }],
      [
        "scheduleFacts",
        { id: "v1", savedAt: "2026-07-01", reason: null, publishedAt: null }
      ],
      [
        "scheduleFacts",
        { id: "v1", savedAt: null, reason: "Lost", publishedAt: null }
      ],
      ["acceptedLines", { id: "v1", lines: [{ k: "short|a1", s: null }] }],
      ["locationTypes", { id: "v1", name: "Water" }],
      ["goneHolders", { id: 1 }],
      ["rainMarks", { id: "v1", days: [{ date: "2026-07-06", cells: [""] }] }],
      ["setupMore", { id: "v1", locationType: null, notes: 7 }],
      ["learned", { ...good.learned, inBin: "no" }],
      ["learnedEvents", { ...good.learnedEvents, what: "invented" }],
      [
        "camperChoices",
        { ...good.camperChoices, choices: [{ ...choice, k: "maybe" }] }
      ],
      ["seats", { ...good.seats, date: "Wednesday" }],
      [
        "linkedChoices",
        {
          ...good.linkedChoices,
          periods: [{ weekday: "Wed", timeBlock: "b2" }]
        }
      ],
      ["imports", { ...good.imports, made: [{ term: "Season" }] }],
      ["imports", { ...good.imports, versions: ["v2"] }],
      ["imports", { ...good.imports, left: null }],
      ["imports", { ...good.imports, open: [{ key: "x" }] }],
      ["importFiles", { id: "v1", text: null }],
      ["imports", { ...good.imports, changed: [{ what: "other" }] }],
      ...Object.entries(good).flatMap(([kind, row]): [string, object][] => [
        [kind, { ...row, more: 1 }],
        [kind, { ...row, id: "another" }]
      ]),
      ["groups", { id: "v1" }],
      ["toString", { id: "v1" }]
    ];
    const keep = (kind: string, row: object) => {
      camp.keep([{ kind: kind as KeptKind, id: "v1", row }]);
    };
    for (const [kind, row] of bad) {
      const said = JSON.stringify([kind, row]);
      assert.throws(
        () => {
          keep(kind, row);
        },
        refused(/nothing was changed/),
        said
      );
      // Damaged since, it is found as the page opens, and none of it is used.
      const rows = [{ kind, id: "v1", row }];
      const held = tab(undefined, {
        "app-kept": JSON.stringify({ camp: null, rows })
      });
      assert.equal(open(held).isLost, true, said);
    }
    open(storage);
    for (const [kind, row] of Object.entries(good)) {
      keep(kind, row);
      await written(camp);
      const again = open(storage);
      assert.equal(again.isLost, false, kind);
      assert.deepEqual(again.kept(kind as KeptKind), [row]);
    }
  });

  it("doesn't read a family's row once it is deleted, before a reload or after", async () => {
    const storage = tab();
    const camp = open(storage);
    camp.keep([
      { kind: "goneHolders", id: "v1", row: { id: "v1" } },
      { kind: "goneHolders", id: "v2", row: { id: "v2" } }
    ]);
    camp.keep([{ kind: "goneHolders", id: "v1", row: null }]);
    await written(camp);
    for (const one of [camp, open(storage)]) {
      assert.deepEqual(one.kept("goneHolders"), [{ id: "v2" }]);
    }
  });

  it("uses nothing it kept once any of it is damaged, and still opens", async (t) => {
    const { mock } = t.mock.method(console, "error", () => undefined);
    const storage = tab();
    await open(storage).changeSetup(
      ({ groups }) => ({
        rows: groups.slice(0, 1).map((row) => ({
          do: "change",
          kind: "groups",
          row: { ...row, name: "Owls" }
        }))
      }),
      { of: OPEN_SEASON }
    );
    const kept = storage.getItem(`app-kept ${MEDIUM}`) ?? "";
    assert.equal(
      open(tab(undefined, { "app-kept": kept })).isLost,
      false,
      "what isn't damaged is used"
    );
    const facts = { kind: "goneHolders", id: "v1", row: { id: "v1" } };
    const withRows = (...rows: object[]): string =>
      JSON.stringify({ ...(JSON.parse(kept) as object), rows });
    for (const damaged of [
      "[{",
      "{}",
      "null",
      kept.replace('"Owls"', "7"),
      kept.replace('"format":1', '"format":2'),
      withRows(facts, { kind: "schedules", id: "v1", row: { id: "v1" } }),
      withRows(facts, { kind: "goneHolders", id: "v2" }),
      withRows(facts, { kind: "goneHolders", row: { id: "v2" } })
    ]) {
      const before = mock.callCount();
      const held = tab(undefined, { "app-kept": damaged });
      const camp = open(held);
      assert.equal(camp.isLost, true, damaged);
      assert.equal(
        (await camp.setup(OPEN_SEASON)).groups[0]?.name,
        "Acorns",
        damaged
      );
      assert.deepEqual(await hereIn(camp).schedules(), []);
      assert.equal(mock.callCount(), before + 1, damaged);
      // The person is told once.
      assert.equal(open(held).isLost, false, damaged);
    }
  });

  it("says a full tab didn't keep it, and shows what it did keep", async () => {
    let full = false;
    const storage = tab(() => full);
    const camp = open(storage);
    await rename("Acorn Owls", "Acorns");
    full = true;
    await assert.rejects(
      rename("Oak Owls", "Acorn Owls"),
      refused(
        /^This browser didn't keep it\. Make some room on this device, then try again\.$/
      )
    );
    camp.keep([{ kind: "schedules", id: "v1", row: VERSION }]);
    await assert.rejects(
      written(camp),
      refused(
        /^This browser didn't keep it\. Make some room on this device, then try again\.$/
      )
    );
    assert.deepEqual(await hereIn(camp).schedules(), []);
    assert.match(await setupText(), /"Acorn Owls"/);
  });

  it("stops when two families give the same fact or answer the same call", async () => {
    const camp = campInThisTab(MEDIUM, tab());
    const giving = (published: unknown) => (): Family => ({
      answers: {},
      parts: { weekInputs: () => ({ generated: { published } }) }
    });
    const inputs = (...made: (() => Family)[]): Promise<unknown> => {
      answerWith(doorOver(camp, [FAMILIES.weeks, ...made]));
      return ask("GeneratedScheduleController.getInputs", {
        programId: "p2",
        weekId: "w2"
      });
    };
    await inputs(giving(null));
    for (const first of [null, undefined, "v1"]) {
      await assert.rejects(
        inputs(giving(first), giving("v2")),
        /Two families both give published/
      );
    }
    assert.throws(
      () => doorOver(camp, [FAMILIES.versions, FAMILIES.versions]),
      /Two families both give SchedulesController\.getVersions/
    );
  });

  it("has one file for every call a screen makes, and answers no other", (t) => {
    const made = new Set(
      readdirSync(LWC, { recursive: true, encoding: "utf8" })
        .filter((file) => file.endsWith(".js") && !file.includes("__tests__"))
        .flatMap((file) => [
          ...readFileSync(path.join(LWC, file), "utf8").matchAll(
            /@salesforce\/apex\/([\w.]+)/g
          )
        ])
        .map(([, name = ""]) => name)
    );
    const listed = Object.values(FILES).flat() as string[];
    assert.deepEqual([...listed].sort(), [...made].sort());

    const here = hereIn(campInThisTab(MEDIUM, tab()));
    let answered = 0;
    for (const [file, family] of Object.entries(FAMILIES)) {
      const own: readonly string[] = FILES[file as keyof typeof FILES];
      const answers = Object.keys(family(here).answers);
      answered += answers.length;
      assert.deepEqual(
        answers.filter((call) => !own.includes(call)),
        [],
        `${file}.ts answers a call table.ts doesn't give it`
      );
      t.diagnostic(
        `${file}: ${String(answers.length)} of ${String(own.length)} answered`
      );
    }
    t.diagnostic(`${String(answered)} of ${String(listed.length)} in all`);
  });

  it("says no answer came, not what is wrong, when the camp doesn't come", async () => {
    open(tab(), "data:application/json,{}");
    await assert.rejects(ask("SeasonSetupController.getSeasons"), (error) => {
      const { body } = error as { body: Record<string, unknown> };
      assert.deepEqual(body, { message: "Disconnected or Canceled" });
      return true;
    });
  });

  it("gets started with a step only once every call it needs is answered", () => {
    const all = Object.values(FILES).flat() as string[];
    const without = (...calls: string[]) =>
      stepsShown(all.filter((call) => !calls.includes(call)));
    // Giving people access is a Salesforce admin's: never here.
    assert.deepEqual(without(), [
      "sample",
      "season",
      "week",
      "electives",
      "publish"
    ]);
    assert.deepEqual(stepsShown([]), []);
    assert.deepEqual(without("GeneratedScheduleController.publish"), [
      "sample",
      "season",
      "week",
      "electives"
    ]);
    assert.deepEqual(without("ImportController.saveSetup"), [
      "week",
      "electives",
      "publish"
    ]);
    assert.deepEqual(
      without(
        "ElectiveSeatsController.finalizeRun",
        "GeneratedScheduleController.saveWeek"
      ),
      ["sample", "season", "publish"]
    );
  });

  describe("a week", () => {
    const WEEK = { programId: "p2", weekId: "w2" };
    interface Inputs {
      readonly revision: string;
      readonly option: number | null;
      readonly days: readonly { readonly rows: string[] }[];
    }
    const inputs = async (): Promise<Inputs> =>
      (await ask("GeneratedScheduleController.getInputs", WEEK)) as Inputs;
    const save = async (
      camp: CampInTab,
      revision: string,
      more?: object
    ): Promise<unknown> => {
      const week = await hereIn(camp).opened();
      const built = generated(week, 1);
      return ask("GeneratedScheduleController.saveWeek", {
        request: {
          ...WEEK,
          revision,
          scheduleId: null,
          action: "Generate",
          option: 1,
          days: built.days.map(({ date, ...day }) => ({
            ...day,
            dateValue: date
          })),
          engineNotes: JSON.stringify(built.notes),
          ...more
        }
      });
    };
    const conflict = async (answer: Promise<unknown>): Promise<string> => {
      const { conflict, message } = (await answer) as {
        conflict: boolean;
        message: string;
      };
      assert.equal(conflict, true);
      return message;
    };

    it("is built, is on Roots as it is, and is there after a reload", async () => {
      const storage = tab();
      const camp = open(storage);
      const roots = async () =>
        (await ask("RootsController.getTable")) as {
          builtWeekIds: string[];
          generated: {
            groups: string[];
            rows: {
              startTime: string;
              fixed: string | null;
              cells: { name: string; locked: boolean }[];
            }[];
          } | null;
        };
      assert.deepEqual((await roots()).builtWeekIds, []);
      assert.equal((await roots()).generated, null);
      const saved = (await save(camp, (await inputs()).revision)) as {
        scheduleId: string;
        locks: object[];
      };
      assert.deepEqual(saved.locks[0], {
        dateValue: "2026-07-06",
        groupId: "g00",
        blockId: "b1"
      });
      open(storage);
      const { builtWeekIds, generated } = await roots();
      assert.deepEqual(builtWeekIds, ["w2"]);
      const flags = (await ask("RootsController.getTable")) as Record<
        string,
        unknown
      >;
      assert.equal(flags["generatedLeads"], true);
      assert.deepEqual(generated?.groups.slice(0, 2), ["Acorns", "Badgers"]);
      assert.equal(generated.rows[0]?.startTime, "08:00");
      assert.deepEqual(generated.rows[1]?.cells[0], {
        name: "Swim",
        locked: true
      });
      const { schedules } = (await ask(
        "SeasonSetupController.getSeasonSetupInCamp"
      )) as { schedules: object[] };
      assert.deepEqual(schedules, [
        {
          Id: saved.scheduleId,
          Program__c: "p2",
          Week__c: "w2",
          Status__c: "Draft",
          Origin__c: "Generated"
        }
      ]);

      // Both hold the week: the hand-built one leads once something is placed in it, not before.
      const generatedLeads = async () =>
        ((await ask("RootsController.getTable")) as Record<string, unknown>)[
          "generatedLeads"
        ];
      await ask("ManualBuildController.startBlankWeek", WEEK);
      assert.equal(await generatedLeads(), true);
      const { conflicts } = (await ask("ManualBuildController.saveSlots", {
        scheduleId: "manual-p2-w2",
        edits: [
          {
            runs: [
              {
                day: "2026-07-06",
                groupId: "g00",
                firstBlockId: "b0",
                blockIds: ["b0"],
                before: [""],
                after: ["A:a1"]
              }
            ]
          }
        ]
      })) as { conflicts: number[] };
      assert.deepEqual(conflicts, []);
      assert.equal(await generatedLeads(), false);
    });

    // RootsPlaced: a week is built on Roots only when a schedule of it holds a placed cell.
    // The wiring of RootsPlaced in the door (weeks.ts builds the Weeks card's dark bars from it).
    it("gives no built week for a draft holding only a fixed item, one for a draft with a trip", () => {
      const weeks = [{ id: "w1" }, { id: "w2" }];
      const draft = (week: string, kind: string) => ({
        week,
        days: [
          {
            rows: ["1,^,"],
            items: [{ kind, id: "x", name: "x" }]
          }
        ] as unknown as Parameters<typeof holdsPlaced>[0]
      });
      assert.deepEqual(builtWeeksOf(weeks, [draft("w1", "F")]), []);
      assert.deepEqual(
        builtWeeksOf(weeks, [draft("w1", "F"), draft("w2", "T")]),
        ["w2"]
      );
    });

    // The visitors' camps keep trip weeks as started (rev 0): the schedule screens show their start
    // button, so Roots shows no week built and leads with neither draft on first opening.
    for (const size of ["small", "medium"] as const) {
      it(`shows nothing built on Roots when ${size} first opens, trip weeks and all`, async () => {
        open(tab(), fileOf(campWithTimes(size)));
        const table = (await ask("RootsController.getTable")) as Record<
          string,
          unknown
        >;
        assert.deepEqual(table["builtWeekIds"], []);
        assert.equal(table["generatedLeads"], false);
        assert.equal(table["generated"], null);
      });
    }

    it("counts a cell as placed unless setup laid it down", () => {
      const day = (kind: string, cell: string) =>
        [
          {
            rows: [cell],
            items: [{ kind, id: null, name: "x" }]
          }
        ] as unknown as Parameters<typeof holdsPlaced>[0];
      assert.equal(holdsPlaced(day("T", ",1")), true);
      assert.equal(holdsPlaced(day("A", "1,^")), true);
      assert.equal(holdsPlaced(day("F", "1,^")), false);
      assert.equal(holdsPlaced(day("R", "1")), false);
      // An elective set is laid down from setup in a fresh week; a trip, special day and event are placed.
      assert.equal(holdsPlaced(day("E", "1")), false);
      for (const kind of ["A", "D", "S", "T"]) {
        assert.equal(holdsPlaced(day(kind, "1")), true, kind);
      }
      assert.equal(holdsPlaced(day("A", ",,")), false);
      // A cell naming no item holds nothing.
      assert.equal(holdsPlaced(day("A", "2")), false);
      assert.equal(holdsPlaced([]), false);
    });

    it("is never replaced by a beaten save, whatever the build", async () => {
      const camp = open(tab());
      const { revision } = await inputs();
      await save(camp, revision);
      const built = await inputs();
      // Another tab of thought: made from the week as it was before.
      for (const action of [
        "Generate",
        "FillOpen",
        "Rebuild",
        "TryAnother",
        "StartOver"
      ]) {
        assert.match(
          await conflict(
            save(camp, revision, {
              action,
              option: 2,
              scheduleId: DRAFT
            })
          ),
          /^Someone else changed this schedule/
        );
      }
      assert.equal((await hereIn(camp).schedules()).length, 1);
      assert.deepEqual(await inputs(), built);
    });

    it("keeps no build that moves what is locked, and none while the core can't be asked", async () => {
      const storage = tab();
      const camp = open(storage);
      const { revision, days } = await inputs();
      // The week as it is built, but for its one locked cell, left Open.
      const week = await hereIn(camp).opened();
      const moved = generated(week, 1).days.map(({ date, ...day }, d) => ({
        ...day,
        dateValue: date,
        rows: day.rows.map((row, g) => {
          const locks = week.schedule.days[d]?.locks[g]?.split(",") ?? [];
          let isLocked = false;
          return row
            .split(",")
            .map((cell, b) => {
              isLocked = cell === "^" ? isLocked : locks[b] === "1";
              return isLocked ? "" : cell;
            })
            .join(",");
        })
      }));
      await assert.rejects(
        save(camp, revision, { days: moved, engineNotes: null }),
        // The sentence a change by hand gets for the same cell.
        refused(/^Locked: [^·]+ · Day \d+ · [^·]+$/)
      );
      const without = open(storage, MEDIUM, () =>
        Promise.reject(new Error("the core didn't come"))
      );
      await assert.rejects(save(without, revision), { status: 0 });
      const after = open(storage);
      assert.deepEqual((await inputs()).days, days);
      assert.equal((await inputs()).option, null);
      // Once it can be, the same build is kept.
      await save(after, revision);
      assert.equal((await inputs()).option, 1);
    });

    it("refuses a build holding anything it wouldn't keep", async (t) => {
      t.mock.method(console, "error", () => undefined);
      const camp = open(tab());
      await assert.rejects(
        save(camp, (await inputs()).revision, { clearedLocks: ["g00"] }),
        refused(/^Nothing was saved/)
      );
      assert.equal((await inputs()).option, null);
    });

    it("says what changed in setup since it was opened", async () => {
      const camp = open(tab());
      const { revision } = await inputs();
      await rename("Acorn Owls", "Acorns");
      assert.equal(
        await conflict(save(camp, revision)),
        "Acorn Owls changed since you opened this Session. Open it again, then generate."
      );
      await save(camp, (await inputs()).revision);
    });

    it("is kept whole or not at all by a full tab, which says so and shows the week it has", async () => {
      {
        let full = false;
        const storage = tab(() => full);
        const camp = open(storage);
        const { revision } = await inputs();
        full = true;
        await assert.rejects(
          save(camp, revision),
          refused(
            /^This browser didn't keep it\. Make some room on this device, then try again\.$/
          )
        );
        assert.equal((await inputs()).option, null);
        assert.deepEqual(await hereIn(camp).schedules(), []);
        // Full of another camp opened in it, it isn't a private window's doing.
        full = false;
        storage.setItem("app-kept another", "much");
        full = true;
        await assert.rejects(
          save(camp, revision),
          refused(
            /^This browser didn't keep it\. Make some room on this device, then try again\.$/
          )
        );
        full = false;
        await save(camp, revision);
        const built = await inputs();
        assert.equal(built.option, 1);

        // Over a week it has, too.
        const { revision: now } = await inputs();
        full = true;
        await assert.rejects(
          save(camp, now, { option: 2 }),
          refused(/keep it/)
        );
        full = false;
        for (const one of [camp, open(storage)]) {
          answerWith(doorOver(one));
          assert.equal((await inputs()).option, 1);
        }
      }
    });

    it("answers a build with what the versions family says is published", async () => {
      const camp = campInThisTab(MEDIUM, tab());
      const published = { id: "v1", changedSince: true };
      answerWith(
        doorOver(camp, [
          FAMILIES.weeks,
          () => ({
            answers: {},
            parts: {
              weekInputs: ({ schedule }) => ({
                published: schedule.option === null ? null : published
              })
            }
          })
        ])
      );
      const saved = await save(camp, (await inputs()).revision);
      assert.deepEqual((saved as { published: unknown }).published, published);
    });

    it("is never opened for a schedule of another program or week", async () => {
      const camp = open(tab());
      for (const other of [{ week: "w3" }, { program: "p9" }]) {
        camp.keep([
          { kind: "schedules", id: "v1", row: { ...VERSION, ...other } }
        ]);
        await assert.rejects(
          hereIn(camp).ofSchedule("v1"),
          refused(/[Rr]eload|Nothing/),
          JSON.stringify(other)
        );
      }
    });

    it("is found by its schedule's id, whichever family made it", async () => {
      const camp = open(tab());
      const here = hereIn(camp);
      const { schedule } = await here.opened();
      camp.keep([
        {
          kind: "schedules",
          id: "by-hand",
          row: {
            id: "by-hand",
            program: "p2",
            week: "w2",
            status: "Draft",
            origin: "Manual",
            name: null,
            revision: 3,
            option: null,
            notes: null,
            days: schedule.days.slice(0, 1)
          }
        }
      ]);
      const found = await here.ofSchedule("by-hand");
      assert.equal(found.schedule.days.length, 1);
      assert.equal(found.seen, "3");
      const { manual, generated } = (await ask("RootsController.getTable")) as {
        manual: { groups: string[] } | null;
        generated: null;
      };
      assert.equal(manual?.groups[0], "Acorns");
      assert.equal(generated, null);
      await assert.rejects(here.ofSchedule(DRAFT), refused(/wasn't found/));
    });
  });
});
