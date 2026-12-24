/**
 * What a browser hears when what comes back isn't the camp's own reply (screens/records/web.ts), and
 * the days a camp runs, which the core is told (screens/records/generate.ts).
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { campDays } from "../../screens/records/generate.ts";
import { recordsOnTheWeb, type Send } from "../../screens/records/web.ts";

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
      "an answer in a shape this page doesn't know",
      () => Response.json({ answer: { seen: "1.2" } }),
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
