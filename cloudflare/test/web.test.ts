/**
 * What a browser hears when what comes back isn't the camp's own reply (screens/records/web.ts), and
 * the days a camp runs and the placements it locked, which the core is told
 * (screens/records/generate.ts).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { describe, it } from "node:test";
import {
  campDays,
  whyOfBuilt,
  type BuiltWeek
} from "../../screens/records/generate.ts";
import type { SetupChange, WeekToStart } from "../../screens/records/setup.ts";
import { OPEN_REASONS, type Change } from "../../screens/records/records.ts";
import {
  recordsOnTheWeb,
  setupOnTheWeb,
  type Send
} from "../../screens/records/web.ts";
import { benchCamp } from "../local/made-up.ts";
import { answerRecords } from "../src/requests/records-door.ts";

const WEEK = {
  what: "week",
  season: "s",
  program: "p",
  week: "w"
} as const;

const readBack = (send: Send): Promise<unknown> =>
  recordsOnTheWeb("/try", send).read(WEEK);

describe("a reply that isn't the camp's own", () => {
  const replies: [string, () => Response, object][] = [
    [
      "a gateway's page",
      () => new Response("<h1>Bad gateway</h1>", { status: 502 }),
      { kind: "noAnswer" }
    ],
    [
      "a gateway's page that says it is fine",
      () => new Response("<h1>Sign in</h1>"),
      { kind: "noAnswer" }
    ],
    [
      "nothing at all",
      () => new Response(null, { status: 502 }),
      { kind: "noAnswer" }
    ],
    [
      "JSON of someone else's",
      () => Response.json({ error: "too many requests" }, { status: 429 }),
      { kind: "noAnswer" }
    ],
    [
      "a failure of a kind Shoresh doesn't have",
      () => Response.json({ failure: { kind: "new" } }, { status: 500 }),
      { kind: "noAnswer" }
    ],
    [
      "an answer to a read in a shape this page doesn't know is a failed read (CORE-6.25)",
      () =>
        Response.json({
          answer: { seen: "1.2", marksFound: [], nothingWritten: false }
        }),
      { kind: "unexplained" }
    ],
    [
      "a support code",
      () =>
        Response.json(
          { failure: { kind: "unexplained", code: "K7Q-4MX" } },
          { status: 500 }
        ),
      { kind: "unexplained", code: "K7Q-4MX" }
    ]
  ];
  for (const [name, reply, failure] of replies) {
    it(name, async () => {
      assert.deepEqual(await readBack(() => Promise.resolve(reply())), {
        failure
      });
    });
  }

  it("sent to the sign-in page, as Access does once a sign-in has ended", async () => {
    const access = createServer((request, response) => {
      if (request.url === "/login") {
        response.end("<h1>Sign in</h1>");
      } else {
        response.writeHead(302, { location: "/login" }).end();
      }
    });
    await new Promise<void>((resolve) => {
      access.listen(0, "127.0.0.1", resolve);
    });
    try {
      const { port } = access.address() as AddressInfo;
      assert.deepEqual(
        await recordsOnTheWeb(`http://127.0.0.1:${String(port)}`).read(WEEK),
        { failure: { kind: "refused", problem: { says: "signInNeeded" } } }
      );
    } finally {
      access.closeAllConnections();
      access.close();
    }
  });

  it("asks inside the site's own part, in a way another site can't", async () => {
    let asked: [string, RequestInit] | undefined;
    await readBack((url, init) => {
      asked = [url, init];
      return Promise.resolve(Response.json({}));
    });
    assert.ok(asked);
    const [url, init] = asked;
    assert.equal(url, "/try/records/read");
    assert.equal(
      new Headers(init.headers).get("content-type"),
      "application/json"
    );
    assert.ok(init.signal, "and never waits for ever");
  });
});

describe("what a save is answered with", () => {
  const saves: [string, (send: Send) => Promise<unknown>][] = [
    [
      "a week",
      (send) => recordsOnTheWeb("/try", send).save({} as unknown as Change)
    ],
    [
      "setup",
      (send) => setupOnTheWeb("/try", send).save({} as unknown as SetupChange)
    ],
    [
      "a week started",
      (send) =>
        setupOnTheWeb("/try", send).startWeek({} as unknown as WeekToStart)
    ]
  ];
  const sent =
    (reply: Response): Send =>
    () =>
      Promise.resolve(reply);
  for (const [name, save] of saves) {
    it(`${name}: an answer this page can't read is done, never unsaved (CORE-6.25)`, async () => {
      for (const answer of [{ more: "than this page knows" }, null, "saved"]) {
        assert.deepEqual(await save(sent(Response.json({ answer }))), {
          unshown: true
        });
      }
    });

    it(`${name}: neither an answer nor a refusal says nothing of whether it was saved (CORE-6.25)`, async () => {
      for (const reply of [
        {},
        { done: true },
        { failure: { kind: "new" } },
        { failure: { kind: "refused" } },
        null
      ]) {
        assert.deepEqual(await save(sent(Response.json(reply))), {
          failure: { kind: "noAnswer" }
        });
      }
    });
  }
});

describe("the most and least an activity's numbers can be", () => {
  const limits = [
    ["length", 1, 99],
    ["timesPerWeekMin", 0, 99],
    ["timesPerWeekMax", 0, 99],
    ["groupsAtOnce", 1, 999],
    ["earlyWeekCount", 1, 99]
  ] as const;
  const camp = benchCamp("small");
  /** Whether a week is read when its first activity has this number. */
  const isRead = async (field: string, value: number): Promise<boolean> => {
    const activities = camp.activities.map((one, a) =>
      a === 0 ? { ...one, [field]: value } : one
    );
    const read = await readBack(() =>
      Promise.resolve(
        Response.json({ answer: { ...camp, activities, seen: "1.2" } })
      )
    );
    return "answer" in (read as object);
  };
  for (const [field, least, most] of limits) {
    it(`${field}: ${String(least)} to ${String(most)}, and nothing past either`, async () => {
      assert.deepEqual(
        await Promise.all(
          [least - 1, least, most, most + 1].map((value) =>
            isRead(field, value)
          )
        ),
        [false, true, true, false]
      );
    });
  }
});

describe("a save the camp's records never finished, told by the Worker", () => {
  /** The Worker's door, in front of records that reply like this. */
  const through =
    (save: () => Promise<string>, statuses: number[] = []): Send =>
    async (url, init) => {
      const response = await answerRecords(
        new Request(`https://camp.example${url}`, init),
        save
      );
      statuses.push(response.status);
      return response;
    };
  const change: Change = {
    ...WEEK,
    what: "builtWeek",
    seen: "1.2",
    option: 1,
    days: [],
    notes: null
  };

  it("no reply from them: 502 with nothing in it, which is no answer", async () => {
    const statuses: number[] = [];
    const send = through(() => Promise.reject(new Error("gone")), statuses);
    assert.deepEqual(await recordsOnTheWeb("", send).save(change), {
      failure: { kind: "noAnswer" }
    });
    assert.deepEqual(statuses, [502]);
    const reply = await send("/records/save", { method: "POST", body: "{}" });
    assert.equal(await reply.text(), "");
    assert.equal(reply.headers.get("cache-control"), "no-store");
    assert.equal(reply.headers.get("x-content-type-options"), "nosniff");
  });

  it("a failure they can't explain: 500, never 200", async () => {
    const statuses: number[] = [];
    const failure = { kind: "unexplained" };
    const send = through(
      () => Promise.resolve(JSON.stringify({ failure })),
      statuses
    );
    assert.deepEqual(await recordsOnTheWeb("", send).save(change), { failure });
    assert.deepEqual(statuses, [500]);
  });
});

describe("the reasons a cell is left Open", () => {
  it("are the core's own, every one", () => {
    const source = readFileSync(
      path.resolve(import.meta.dirname, "../../core/engine/src/week_rules.rs"),
      "utf8"
    );
    // `OpenWhy::code`, one arm a reason: the compiler holds each to its words (words.rs).
    const [, arms = ""] =
      /impl OpenWhy \{.*?pub fn code\(.*?match self \{(.*?)\}/s.exec(source) ??
      [];
    assert.deepEqual(
      [...arms.matchAll(/Self::\w+ => "(\w+)"/g)]
        .map(([, code]) => code)
        .sort(),
      [...OPEN_REASONS].sort()
    );
  });
});

describe("the days a camp runs (WEEK-1.2)", () => {
  const cases: [string[], string, number, number][] = [
    [[], "2026-07-06", 5, 1],
    [
      ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday"],
      "2026-07-05",
      5,
      7
    ],
    [["Monday", "Wednesday", "Friday"], "2026-07-06", 3, 1],
    [["Wednesday"], "2026-07-08", 1, 3],
    [
      [
        "Monday",
        "Tuesday",
        "Wednesday",
        "Thursday",
        "Friday",
        "Saturday",
        "Sunday"
      ],
      "2026-07-08",
      7,
      3
    ],
    // Two gaps as long: the earlier, as c/importEngine firstDayOf.
    [["Monday", "Tuesday", "Thursday", "Friday"], "2026-07-06", 4, 1],
    [["Tuesday", "Friday", "Saturday"], "2026-07-07", 3, 2]
  ];
  for (const [days, start, count, first] of cases) {
    it(`${days.join(", ") || "none set"}, from ${start}`, () => {
      assert.deepEqual(campDays(days, start), { count, first });
    });
  }
});

it("nobody waits longer than 30 seconds to hear", async (t) => {
  const limits: number[] = [];
  const over = new AbortController();
  t.mock.method(AbortSignal, "timeout", (ms: number) => {
    limits.push(ms);
    return over.signal;
  });
  // A server that never answers, given up on as a browser does.
  const never: Send = (_address, { signal }) =>
    new Promise((_resolve, reject) => {
      signal?.addEventListener("abort", () => {
        reject(new DOMException("timed out", "TimeoutError"));
      });
    });
  const reply = readBack(never);
  over.abort();
  assert.deepEqual(await reply, { failure: { kind: "noAnswer" } });
  assert.deepEqual(limits, [30_000]);
});

describe("the placements a build is told the person locked", () => {
  const camp = benchCamp("small");
  /** What the core is told, for these rows of cells and locks on the first groups of the second day. */
  const lockedFor = (cells: string[], locks: string[]): unknown => {
    const days = camp.schedule.days.map((day, d) =>
      d === 1
        ? {
            ...day,
            rows: day.rows.map((row, g) => cells[g] ?? row),
            locks: day.groups.map((_, g) => locks[g] ?? ",,,,")
          }
        : day
    );
    const built: BuiltWeek = {
      days: [],
      openCells: [],
      setupBlank: [],
      floor: {
        importedName: null,
        imported: null,
        built: 0,
        reason: null
      }
    };
    const asked = JSON.parse(
      whyOfBuilt({ ...camp, schedule: { ...camp.schedule, days } }, 1, built)
    ) as { given: { locked: unknown } };
    return asked.given.locked;
  };
  const day = camp.schedule.days[1];
  assert.ok(day);
  assert.equal(day.blocks.length, 5);
  const at = (g: number, b: number): string =>
    `${day.date}|${day.groups[g]?.id ?? ""}|${day.blocks[b]?.id ?? ""}`;

  it("each by its own day, group and time block", () => {
    assert.deepEqual(
      lockedFor(["1,2,3,4,5", "1,2,3,4,5"], [",,1,,", "1,,,,1"]),
      [at(0, 2), at(1, 0), at(1, 4)]
    );
  });

  it("a longer one by its first time block, once, whichever of its cells are locked", () => {
    assert.deepEqual(lockedFor(["1,2,^,^,3"], [",,,1,"]), [at(0, 1)]);
    assert.deepEqual(lockedFor(["1,2,^,^,3"], [",1,1,1,"]), [at(0, 1)]);
  });

  it("not an Open cell, which holds no placement", () => {
    assert.deepEqual(lockedFor(["1,,2,,"], [",1,1,,"]), [at(0, 2)]);
  });
});
