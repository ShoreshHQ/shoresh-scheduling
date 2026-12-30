/**
 * The open week (screens/week/open-week.ts), through what a screen sees and does: made-up camps kept
 * in a stand-in for camp records, and the real core. Nothing of a browser's or Cloudflare's.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  changedSince,
  refused,
  type Answer,
  type Failure
} from "../../screens/records/failure.ts";
import type {
  CampRecords,
  CampWeek,
  Change,
  Saved
} from "../../screens/records/records.ts";
import {
  CoreNotStarted,
  openWeek,
  type CoreAtWork,
  type OpenedState,
  type OpenWeek,
  type WeekState
} from "../../screens/week/open-week.ts";
import { benchCamp } from "../local/made-up.ts";
import { replyTo } from "./engine.ts";
import { lockCell, weekOf } from "./place.ts";

/** One camp's records, kept here: what every place that keeps them does (records.ts). */
class KeptHere implements CampRecords {
  week: CampWeek;
  saves = 0;
  /** What goes wrong next: before anything is done, or after it is, when the reply is lost. */
  next: { readonly failure: Failure } | "reply lost" | undefined;
  #setup = 0;
  #last: string | undefined;

  constructor(week: CampWeek) {
    this.week = week;
  }

  get #seen(): string {
    return `${String(this.#setup)}.${String(this.saves)}`;
  }

  changeSetup(change: Partial<CampWeek>): void {
    this.week = { ...this.week, ...change };
    this.#setup += 1;
  }

  read(): ReturnType<CampRecords["read"]> {
    const wrong = this.#wrong();
    return Promise.resolve(
      wrong ?? { answer: { ...structuredClone(this.week), seen: this.#seen } }
    );
  }

  save(change: Change): Promise<Answer<Saved>> {
    const { next } = this;
    const reply =
      this.#wrong(next !== "reply lost") ?? this.#save(structuredClone(change));
    return Promise.resolve(
      next === "reply lost" ? { failure: { kind: "noAnswer" } } : reply
    );
  }

  #wrong(whole = true): { readonly failure: Failure } | undefined {
    const { next } = this;
    this.next = undefined;
    return whole && next !== "reply lost" ? next : undefined;
  }

  #save(change: Change): Answer<Saved> {
    assert.equal(change.what, "builtWeek");
    const asText = JSON.stringify(change);
    if (this.#last === asText) {
      return {
        answer: { seen: change.seen, marksFound: [], nothingWritten: false }
      };
    }
    if (change.seen !== this.#seen) {
      return change.seen.endsWith(`.${String(this.saves)}`)
        ? changedSince("setupChangedSince", {})
        : changedSince("weekChangedSince", {});
    }
    const { schedule } = this.week;
    this.week = {
      ...this.week,
      schedule: {
        option: change.option,
        notes: change.notes,
        days: schedule.days.map((day, d) => ({ ...day, ...change.days[d] }))
      }
    };
    this.saves += 1;
    this.#last = asText;
    return {
      answer: { seen: this.#seen, marksFound: [], nothingWritten: false }
    };
  }
}

/** The core, answering at once. */
const atOnce: CoreAtWork = {
  ask: (request) => Promise.resolve(replyTo(request)),
  stop: () => undefined
};

/** A core whose Generate waits until the test lets it answer. */
function heldCore(): {
  core: CoreAtWork;
  hear: (part: number, now: object | null) => void;
  answer: () => void;
  fail: () => void;
  stops: () => number;
} {
  let heard: Parameters<CoreAtWork["ask"]>[1];
  let answer = (): void => undefined;
  let fail = (): void => undefined;
  let stops = 0;
  return {
    core: {
      ask: (request, listener) => {
        if (!request.startsWith('{"call":"generate"')) {
          return atOnce.ask(request);
        }
        heard = listener;
        return new Promise((resolve, reject) => {
          answer = () => {
            resolve(replyTo(request));
          };
          fail = () => {
            reject(new Error("stopped"));
          };
        });
      },
      stop: () => {
        stops += 1;
        fail();
      }
    },
    hear: (part, now) => heard?.(part, now && JSON.stringify(now)),
    answer: () => {
      answer();
    },
    fail: () => {
      fail();
    },
    stops: () => stops
  };
}

/** Everything already under way, done. */
const settled = (): Promise<void> =>
  new Promise((resolve) => setImmediate(resolve));

/** The week once it has opened, or couldn't be. */
async function opened(
  records: KeptHere,
  core: CoreAtWork = atOnce
): Promise<OpenWeek> {
  const week = openWeek(records, core, weekOf(records.week));
  await settled();
  assert.notEqual(week.state.is, "opening");
  return week;
}

function shown(state: WeekState): OpenedState {
  assert.equal(state.is, "open");
  return state;
}

const small = (): KeptHere => new KeptHere(benchCamp("small"));

describe("opening a week", () => {
  it("is opening until its records are read, and then not built yet", async () => {
    const records = small();
    const week = openWeek(records, atOnce, weekOf(records.week));
    assert.deepEqual(week.state, { is: "opening", can: [] });
    await settled();
    const state = shown(week.state);
    assert.equal(state.season, "Summer 2026");
    assert.equal(state.program, "Main");
    assert.equal(state.week, "Week 1");
    assert.equal(state.checks, null);
    assert.equal(state.said, null);
    assert.deepEqual(state.can, ["generate"]);
  });

  const reasons: [string, Failure, string, boolean][] = [
    [
      "no answer",
      { kind: "noAnswer" },
      "Shoresh didn't answer, so the week couldn't be opened. Check your connection and try again.",
      false
    ],
    [
      "not signed in",
      refused("signInNeeded").failure,
      "The week couldn't be opened. Sign in to use Shoresh. If you just did, reload the page.",
      true
    ],
    [
      "not on the list",
      refused("notOnTheList").failure,
      "The week couldn't be opened. You're signed in, but you don't have access to Shoresh. Ask whoever looks after Shoresh at your camp to add you.",
      false
    ],
    [
      "no such week",
      refused("noSuchWeek").failure,
      "That week isn't in Shoresh any more.",
      false
    ],
    [
      "saved by a newer Shoresh",
      refused("savedByNewerVersion").failure,
      "The week couldn't be opened. A newer Shoresh saved this. Reload the page to use the newer one.",
      true
    ],
    [
      "a reason this Shoresh doesn't know",
      refused("somethingNew").failure,
      "The week couldn't be opened. Try again.",
      false
    ],
    [
      "a support code",
      { kind: "unexplained", code: "K7Q-4MX" },
      "The week couldn't be opened. Try again. For support: K7Q-4MX.",
      false
    ]
  ];
  for (const [name, failure, words, needsFreshPage] of reasons) {
    it(`says why it couldn't, and can try again: ${name}`, async () => {
      const records = small();
      records.next = { failure };
      const week = await opened(records);
      assert.deepEqual(week.state, {
        is: "notOpened",
        words,
        needsFreshPage,
        can: ["reload"]
      });
      await week.do("reload");
      assert.equal(week.state.is, "open");
    });
  }

  it("says it couldn't when the core can't answer", async () => {
    const week = await opened(small(), {
      ...atOnce,
      ask: () => Promise.reject(new Error("broken"))
    });
    assert.equal(week.state.is, "notOpened");
  });
});

/** A week built and saved, then its setup changed. */
async function builtThen(
  change: (week: CampWeek) => Partial<CampWeek>
): Promise<{ before: OpenedState; after: OpenedState }> {
  const records = small();
  const week = await opened(records);
  await week.do("generate");
  const before = shown((await opened(records)).state);
  records.changeSetup(change(records.week));
  return { before, after: shown((await opened(records)).state) };
}
const OFF = {
  activity: null,
  location: null,
  group: null,
  fixedActivity: null,
  recurringActivity: null
};
const lookOf = ({ checks }: OpenedState): string[] =>
  checks?.sections
    .find(({ kind }) => kind === "look")
    ?.lines.map(({ words }) => words) ?? [];

describe("a built week whose setup changed since", () => {
  const nothingRuns: [string, (week: CampWeek) => Partial<CampWeek>, string][] =
    [
      [
        "every activity deleted",
        () => ({
          activities: [],
          eligibilities: [],
          offTimes: [],
          leaders: []
        }),
        "No activities are set up yet."
      ],
      [
        "every activity closed this week",
        ({ activities }) => ({
          weekExceptions: activities.map(({ id }) => ({
            ...OFF,
            id: `off-${id}`,
            activity: id
          }))
        }),
        "No activities run this week."
      ],
      [
        "every activity and time block deleted, said once",
        () => ({
          activities: [],
          eligibilities: [],
          offTimes: [],
          leaders: [],
          timeBlocks: []
        }),
        "Add time blocks to Main first."
      ]
    ];
  for (const [name, change, why] of nothingRuns) {
    it(`${name}: the week is still there, and says why its checks aren't`, async () => {
      const { before, after } = await builtThen(change);
      assert.equal(after.isBuilt, true);
      assert.deepEqual(after.can, [], "a built week isn't built over");
      const places = ({ days }: OpenedState): unknown =>
        days.map(({ cells }) =>
          cells.map(({ row, rows, column, text }) => [row, rows, column, text])
        );
      assert.deepEqual(places(after), places(before));
      assert.equal(
        after.notice,
        `This week's checks couldn't be worked out. ${why}`
      );
      assert.equal(after.checks?.filled, null);
      const placed = after.days
        .flatMap(({ cells }) => cells)
        .filter(({ kind }) => kind === "activity").length;
      assert.ok(placed > 0);
      if (!why.startsWith("Add time blocks")) {
        assert.equal(lookOf(after).length, placed, "each is said");
      }
    });
  }

  it("a group away isn't Open, and isn't counted among those to fill", async () => {
    const { before, after } = await builtThen(({ groups }) => ({
      weekExceptions: [{ ...OFF, id: "off", group: groups[0]?.id ?? "" }]
    }));
    const cells = after.days
      .flatMap((day) => day.cells)
      .filter(({ column }) => column === 0);
    assert.ok(cells.every(({ kind }) => kind !== "open"));
    const { filled } = before.checks ?? {};
    // Four groups of the same day: three are left.
    assert.equal(after.checks?.filled?.total, ((filled?.total ?? 0) * 3) / 4);
    assert.deepEqual(
      lookOf(after).filter((line) => !line.endsWith("Not at camp this week")),
      []
    );
  });

  it("a group at camp for part of the day isn't Open for the rest", async () => {
    const camp = benchCamp("small");
    const week = await opened(
      new KeptHere({
        ...camp,
        groups: camp.groups.map((group, g) =>
          g === 0 ? { ...group, availability: "AfternoonOnly" } : group
        )
      })
    );
    const [day] = shown(week.state).days;
    const parts = camp.timeBlocks.map(({ partOfDay }) => partOfDay);
    assert.deepEqual(new Set(parts), new Set(["Morning", "Afternoon"]));
    assert.deepEqual(
      day?.cells.filter(({ column }) => column === 0).map(({ kind }) => kind),
      parts.map((part) => (part === "Morning" ? "away" : "open"))
    );
  });

  it("what setup calls something now is what the week calls it (WEEK-6.21)", async () => {
    const { after } = await builtThen(({ activities, groups, timeBlocks }) => ({
      activities: activities.map((one) => ({ ...one, name: `New ${one.id}` })),
      groups: groups.slice(1).map((one) => ({ ...one, name: `New ${one.id}` })),
      timeBlocks: timeBlocks.map((one, i) => ({
        ...one,
        name: `New ${one.id}`,
        // At another time now, its new name isn't this row's.
        ...(i === 0 && { startTime: "07:00" })
      }))
    }));
    const [day] = after.days;
    assert.deepEqual(
      day?.columns.map(({ label, removed }) => [label, removed]),
      [
        ["Bunk g00", true],
        ["New g01", false],
        ["New g02", false],
        ["New g03", false]
      ]
    );
    assert.deepEqual(
      day.rows.map(({ said }) => said.split(",")[0]),
      ["Period 1", "New b1", "New b2", "New b3", "New b4"]
    );
    for (const { kind, text } of day.cells) {
      assert.ok(kind !== "activity" || /^New a\d$/.test(text), text);
    }
  });

  it("each change is said with its place", async () => {
    const { before, after } = await builtThen(({ activities }) => ({
      weekExceptions: [{ ...OFF, id: "off", activity: activities[0]?.id ?? "" }]
    }));
    assert.deepEqual(lookOf(before), []);
    assert.ok(lookOf(after).length > 0);
    for (const line of lookOf(after)) {
      assert.match(
        line,
        /^Bunk g0\d · (Mon|Tues|Wednes)day · Period \d · a0: Not running this week$/
      );
    }
    assert.equal(after.notice, null);
  });

  it("one it can't be compared with is said once", async () => {
    const { after } = await builtThen(({ program }) => ({
      program: { ...program, days: ["Sunday"] }
    }));
    assert.equal(after.notice, "Main does not run on any day of Week 1.");
    assert.deepEqual(lookOf(after), []);
  });

  it("a week with something set in it, but never built, is still one to generate", async () => {
    const records = small();
    const [first, ...rest] = records.week.schedule.days;
    assert.ok(first);
    records.week = {
      ...records.week,
      fixedActivities: [
        { id: "lunch", name: "Lunch", location: null, sortOrder: null }
      ],
      schedule: {
        ...records.week.schedule,
        days: [
          {
            ...first,
            items: [{ kind: "F", id: "lunch", name: "Lunch" }],
            rows: first.groups.map(() => ",,1,,")
          },
          ...rest
        ]
      }
    };
    const state = shown((await opened(records)).state);
    assert.equal(state.isBuilt, false);
    assert.equal(state.checks, null);
    assert.equal(state.notice, null);
    assert.deepEqual(state.can, ["generate"]);
  });
});

describe("Generate", () => {
  it("builds the week, saves it, and it is there when opened again", async () => {
    const records = small();
    const week = await opened(records);
    const states: OpenedState[] = [];
    week.onChange(() => states.push(shown(week.state)));
    await week.do("generate");
    assert.deepEqual(
      states.map(({ busy, can }) => [busy?.doing, can]),
      [
        ["building", ["cancel"]],
        ["saving", []],
        [undefined, []]
      ]
    );
    const done = shown(week.state);
    assert.ok(done.checks?.filled);
    const { placed, total } = done.checks.filled;
    assert.ok(placed > 0 && placed <= total);
    assert.deepEqual(done.said, {
      tone: "done",
      words: `Week 1 generated. ${String(placed)} of ${String(total)} placed.`,
      needsFreshPage: false
    });
    assert.equal(records.saves, 1);
    const again = shown((await opened(records)).state);
    assert.deepEqual(again.days, done.days);
    assert.deepEqual(again.checks, done.checks);
    assert.deepEqual(again.can, [], "a built week isn't built over");
  });

  it("shows the built week before it is saved, but never says it is saved", async () => {
    const records = small();
    const week = await opened(records);
    const saving = new Promise<OpenedState>((resolve) => {
      week.onChange(() => {
        const state = shown(week.state);
        if (state.busy?.doing === "saving") {
          resolve(state);
        }
      });
    });
    const all = week.do("generate");
    const state = await saving;
    assert.ok(state.checks);
    assert.equal(state.said, null);
    await all;
  });

  it("keeps a locked cell as the person left it", async () => {
    const records = new KeptHere(lockCell(benchCamp("small"), 0));
    const week = await opened(records);
    await week.do("generate");
    const cell = shown(week.state).days[0]?.cells.find(
      ({ row, column }) => row === 0 && column === 0
    );
    assert.equal(cell?.kind, "lockedEmpty");
    assert.equal(cell.locked, true);
  });

  it("says how far it is and what it is doing", async () => {
    const { core, hear, answer } = heldCore();
    const records = small();
    const week = await opened(records, core);
    const all = week.do("generate");
    assert.deepEqual(shown(week.state).busy, {
      doing: "building",
      part: null,
      line: null
    });
    hear(0.25, { code: "read" });
    hear(0.5, null);
    assert.deepEqual(shown(week.state).busy, {
      doing: "building",
      part: 0.5,
      line: "Reading your setup"
    });
    answer();
    await all;
    assert.equal(shown(week.state).busy, null);
  });

  it("a setup it can't build from: says the core's own words, and saves nothing", async () => {
    const records = small();
    records.changeSetup({
      activities: [],
      eligibilities: [],
      offTimes: [],
      leaders: []
    });
    const week = await opened(records);
    await week.do("generate");
    const state = shown(week.state);
    assert.equal(state.said?.tone, "problem");
    assert.match(
      state.said.words,
      /^Week 1 wasn't generated\. No activities are set up yet\.$/
    );
    assert.deepEqual(state.can, ["generate"]);
    assert.equal(records.saves, 0);
  });

  it("a core that breaks: says so, and can be tried again", async () => {
    const { core, fail, answer } = heldCore();
    const records = small();
    const week = await opened(records, core);
    const all = week.do("generate");
    fail();
    await all;
    assert.equal(
      shown(week.state).said?.words,
      "Week 1 wasn't generated. Try again."
    );
    const again = week.do("generate");
    answer();
    await again;
    assert.equal(records.saves, 1);
  });

  it("starts again from nothing after Cancel", async () => {
    const { core, hear, answer } = heldCore();
    const week = await opened(small(), core);
    const first = week.do("generate");
    hear(0.75, { code: "read" });
    await week.do("cancel");
    await first;
    const second = week.do("generate");
    assert.deepEqual(shown(week.state).busy, {
      doing: "building",
      part: null,
      line: null
    });
    answer();
    await second;
  });

  for (const [name, failure, words, can, fresh] of [
    [
      "the sign-in ended",
      refused("signInNeeded").failure,
      "Week 1 wasn't generated. Sign in to use Shoresh. If you just did, reload the page.",
      ["reload"],
      true
    ],
    [
      "nothing answers",
      { kind: "noAnswer" },
      "Week 1 wasn't generated. Shoresh didn't answer. Check your connection and try again.",
      ["reload", "generate"],
      false
    ]
  ] as const) {
    it(`a core that can't be started: ${name}`, async () => {
      const records = small();
      const week = await opened(records, {
        ...atOnce,
        ask: (request) =>
          request.startsWith('{"call":"generate"')
            ? Promise.reject(new CoreNotStarted(failure))
            : atOnce.ask(request)
      });
      await week.do("generate");
      const state = shown(week.state);
      assert.deepEqual(state.said, {
        tone: "problem",
        words,
        needsFreshPage: fresh
      });
      assert.deepEqual(state.can, can);
      assert.equal(records.saves, 0);
    });
  }

  it("a camp the core refuses: a plain sentence, never its code or the field it named", async () => {
    const records = small();
    const week = await opened(records, {
      ...atOnce,
      ask: (request) => {
        const asked = JSON.parse(request) as {
          call: string;
          camp?: { groups: object[] };
        };
        // Two groups with one id (GEN-1.14).
        asked.camp?.groups.push({ ...asked.camp.groups[0] });
        const reply = replyTo(JSON.stringify(asked));
        if (asked.call === "generate") {
          assert.match(reply, /"field":"groups","says":"idTwice"/);
        }
        return Promise.resolve(reply);
      }
    });
    await week.do("generate");
    assert.deepEqual(shown(week.state).said, {
      tone: "problem",
      words: "Week 1 wasn't generated. Try again.",
      needsFreshPage: false
    });
    assert.equal(records.saves, 0);
  });

  it("Cancel stops the core, changes nothing, and a late answer is dropped", async () => {
    const { core, answer, hear, stops } = heldCore();
    const records = small();
    const week = await opened(records, {
      ...core,
      // Doesn't reject, so its answer comes after Cancel.
      stop: () => undefined
    });
    const all = week.do("generate");
    await week.do("cancel");
    const state = week.state;
    assert.equal(shown(state).said?.words, "Stopped. Week 1 wasn't changed.");
    assert.deepEqual(state.can, ["generate"]);
    hear(0.9, { code: "read" });
    answer();
    await all;
    assert.equal(week.state, state);
    assert.equal(records.saves, 0);
    assert.equal(stops(), 0);
    const other = heldCore();
    const second = await opened(records, other.core);
    const stopped = second.do("generate");
    await second.do("cancel");
    await stopped;
    assert.equal(other.stops(), 1);
    assert.equal(
      shown(second.state).said?.words,
      "Stopped. Week 1 wasn't changed."
    );
  });

  it("ignores what it doesn't offer: a second press, Cancel with nothing under way", async () => {
    const { core, answer } = heldCore();
    const records = small();
    const week = await opened(records, core);
    const before = week.state;
    await week.do("cancel");
    await week.do("saveAgain");
    await week.do("reload");
    assert.equal(week.state, before);
    const first = week.do("generate");
    await week.do("generate");
    answer();
    await first;
    await week.do("generate");
    assert.equal(records.saves, 1);
  });

  it("stops telling whoever stopped listening", async () => {
    const week = await opened(small());
    let told = 0;
    const stop = week.onChange(() => (told += 1));
    stop();
    await week.do("generate");
    assert.equal(told, 0);
  });
});

describe("a save that isn't done", () => {
  it("two people at once, the same week built: one save, and both are told it is done (CORE-6.26)", async () => {
    const records = small();
    const one = await opened(records);
    const two = await opened(records);
    await Promise.all([one.do("generate"), two.do("generate")]);
    assert.equal(records.saves, 1);
    assert.equal(shown(one.state).said?.tone, "done");
    assert.deepEqual(one.state, two.state);
  });

  it("two people at once, another week built: the second is told, writes nothing, and can see the first's", async () => {
    const records = small();
    const two = await opened(records);
    // The first opened it after setup changed, so theirs is another week.
    records.changeSetup({ activities: records.week.activities.slice(1) });
    const one = await opened(records);
    await Promise.all([one.do("generate"), two.do("generate")]);
    assert.equal(records.saves, 1);
    const kept = structuredClone(records.week);
    const [first, second] = [shown(one.state), shown(two.state)];
    assert.equal(first.said?.tone, "done");
    assert.notDeepEqual(second.days, first.days);
    assert.deepEqual(second.said, {
      tone: "changedSince",
      words: "Someone else changed this schedule since you opened it.",
      needsFreshPage: false
    });
    assert.deepEqual(second.can, ["reload"], "never save over it");
    await two.do("reload");
    assert.deepEqual(records.week, kept);
    const now = shown(two.state);
    assert.deepEqual(now.days, first.days);
    assert.equal(now.said?.words, "Week 1 as saved now.");
  });

  it("setup changed: says that, and Reload builds from the setup as it is now", async () => {
    const records = small();
    const week = await opened(records);
    records.changeSetup({
      activities: records.week.activities.map((one) => ({
        ...one,
        name: `${one.name} now`
      }))
    });
    await week.do("generate");
    assert.equal(
      shown(week.state).said?.words,
      "Setup changed since you opened this week."
    );
    assert.equal(records.saves, 0);
    await week.do("reload");
    assert.deepEqual(week.state.can, ["generate"]);
    await week.do("generate");
    const names = shown(week.state)
      .days.flatMap(({ cells }) => cells)
      .filter(({ kind }) => kind === "activity")
      .map(({ text }) => text);
    assert.ok(names.length > 0);
    assert.ok(names.every((name) => name.endsWith(" now")));
  });

  for (const [name, next] of [
    ["the reply was lost", "reply lost"],
    ["it never got there", { failure: { kind: "noAnswer" } }]
  ] as const) {
    it(`no answer, ${name}: can't tell, and saving again is safe`, async () => {
      const records = small();
      const week = await opened(records);
      records.next = next;
      await week.do("generate");
      const state = shown(week.state);
      assert.equal(
        state.said?.words,
        "Shoresh can't tell whether Week 1 was saved."
      );
      assert.deepEqual(state.can, ["saveAgain", "reload"]);
      assert.ok(state.checks, "the built week stays on the screen");
      await week.do("saveAgain");
      assert.equal(shown(week.state).said?.tone, "done");
      assert.equal(records.saves, 1);
    });
  }

  it("refused: says it isn't saved and why", async () => {
    const records = small();
    const week = await opened(records);
    records.next = refused("notAllowed");
    await week.do("generate");
    assert.equal(
      shown(week.state).said?.words,
      "Week 1 isn't saved. Only a Shoresh admin at your camp can do that."
    );
    records.next = refused("signInNeeded");
    await week.do("saveAgain");
    const { said } = shown(week.state);
    assert.match(said?.words ?? "", /^Week 1 isn't saved\. Sign in/);
    assert.equal(said?.needsFreshPage, true);
  });

  it("a week too big to save says so, not 'Try again'", async () => {
    const records = small();
    const week = await opened(records);
    records.next = refused("requestTooBig");
    await week.do("generate");
    assert.equal(
      shown(week.state).said?.words,
      "Week 1 isn't saved. It holds more than Shoresh can save at once."
    );
  });

  it("a cell locked since: names it", async () => {
    const records = small();
    const week = await opened(records);
    const [day] = records.week.schedule.days;
    records.next = refused("cellLocked", {
      day: day?.date ?? "",
      group: day?.groups[1]?.id ?? "",
      timeBlock: day?.blocks[0]?.id ?? ""
    });
    await week.do("generate");
    assert.equal(
      shown(week.state).said?.words,
      `Week 1 isn't saved. Locked: ${day?.groups[1]?.name ?? ""} · Monday · Period 1`
    );
  });

  it("a cell changed by hand that the build would change: names it, and says what to do", async () => {
    const records = small();
    const week = await opened(records);
    const [day] = records.week.schedule.days;
    records.next = refused("cellByHand", {
      day: day?.date ?? "",
      group: day?.groups[1]?.id ?? "",
      timeBlock: day?.blocks[0]?.id ?? ""
    });
    await week.do("generate");
    assert.equal(
      shown(week.state).said?.words,
      `Week 1 isn't saved. Changed by hand: ${day?.groups[1]?.name ?? ""} · Monday · Period 1. Reload the page and try again.`
    );
  });
});
