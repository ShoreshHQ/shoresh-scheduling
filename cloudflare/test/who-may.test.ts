/**
 * Who may open and save the camp, with the list of people the camp keeps in its own
 * Durable Object: through the real Worker, signed in by the made-up Access (local/access.ts).
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { localCamp, MADE_BY_NEWER, type LocalCamp } from "../local/camp.ts";
import { OWNER, SCHEDULER } from "../local/server.ts";
import { onTheList as list } from "../local/tables.ts";
import { rightsOf, roleNamed } from "../src/access/roles.ts";
import { startPlace, type Place } from "./place.ts";

const ADMIN = "admin@camp.example";
let place: Place;
before(async () => {
  place = await startPlace();
});
after(() => place.stop());

/** A save that would keep something: one camper's row. */
const SAVE = {
  from: 0,
  saveId: "one",
  camp: null,
  rows: [
    { format: 1, kind: "campers", id: "c", bundle: null, row: { id: "c" } }
  ]
};
const READ = { what: "camp" };

/** A camp with an admin and a scheduler on its list. */
async function made(): Promise<LocalCamp> {
  const local = place.camp();
  await local.run(list(ADMIN, "admin"), list(SCHEDULER, "scheduler"));
  return local;
}

type Headers = Record<string, string>;

const as = (email: string): Headers => ({
  "cf-access-jwt-assertion": place.server().access.signIn(email)
});

async function ask(
  local: LocalCamp,
  address: string,
  body: object | null,
  headers: Headers
): Promise<{ status: number; says: string; text: string }> {
  const response = await local.send(`${place.server().url}${address}`, {
    headers,
    ...(body !== null && { method: "POST", body: JSON.stringify(body) })
  });
  const text = await response.text();
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.equal(
    response.headers.get("cross-origin-resource-policy"),
    "same-origin"
  );
  return {
    status: response.status,
    says: /"says":"(\w+)"/.exec(text)?.[1] ?? "",
    text
  };
}

/** The two addresses of the camp itself, and what each is sent. */
const CAMP = [
  ["/camp/read", READ],
  ["/camp/save", SAVE]
] as const;

async function kept(local: LocalCamp): Promise<unknown> {
  return local.run(
    { query: `SELECT * FROM "keptCamp"`, values: [] },
    { query: `SELECT * FROM "keptRow"`, values: [] }
  );
}

async function savedBy(local: LocalCamp): Promise<unknown> {
  const [ran] = await local.run({
    query: `SELECT "savedBy" FROM "keptCamp"`,
    values: []
  });
  return ran?.rows[0]?.["savedBy"];
}

describe("who may open and save the camp", () => {
  for (const [who, email] of [
    ["a scheduler", SCHEDULER],
    ["an admin", ADMIN],
    ["the owner, who isn't on the list", OWNER],
    ["a scheduler, in other capitals", "Scheduler@Camp.Example"]
  ] as const) {
    it(`${who}: both, and the camp says who saved it`, async () => {
      const local = await made();
      const read = await ask(local, "/camp/read", READ, as(email));
      assert.equal(read.status, 200);
      assert.match(read.text, /^\{"answer":\{"revision":/);
      const save = await ask(local, "/camp/save", SAVE, as(email));
      assert.equal(save.status, 200, save.text);
      assert.equal(await savedBy(local), email.toLowerCase());
    });
  }

  const signedOut = { "cf-access-jwt-assertion": "" };
  const refused: [string, () => Headers, string][] = [
    ["signed out", () => signedOut, "signInNeeded"],
    [
      "signed out, with the plain email header",
      () => ({ ...signedOut, "cf-access-authenticated-user-email": OWNER }),
      "signInNeeded"
    ],
    [
      "someone not on the list",
      () => as("stranger@camp.example"),
      "notOnTheList"
    ],
    [
      "from another site, as a scheduler",
      () => ({ ...as(SCHEDULER), origin: "https://elsewhere.example" }),
      "fromAnotherSite"
    ],
    [
      "from a plain form, as the owner",
      () => ({ "content-type": "text/plain" }),
      "fromAnotherSite"
    ]
  ];
  for (const [who, headers, says] of refused) {
    it(`${who}: neither, and nothing is written or told`, async () => {
      const local = await made();
      const before = await kept(local);
      for (const [address, body] of CAMP) {
        const got = await ask(local, address, body, headers());
        assert.equal(got.says, says, address);
        assert.equal(got.status, 403);
        assert.doesNotMatch(got.text, /answer/);
      }
      assert.deepEqual(await kept(local), before);
    });
  }

  it("the log holds no camper and no email, whether the whole camp's save is refused or kept", async () => {
    const local = await made();
    const row = {
      id: "c",
      season: "s",
      name: "Zelda Quackenbush",
      camperNumber: null,
      comment: "Write to parent@home.example",
      withdrawn: false
    };
    const body = { ...SAVE, rows: [{ ...SAVE.rows[0], row }] };
    for (const [email, saveId, status] of [
      ["stranger@camp.example", "one", 403],
      [SCHEDULER, "one", 200],
      // Made from before the one just kept.
      [SCHEDULER, "two", 409]
    ] as const) {
      const sent = { ...body, saveId };
      const got = await ask(local, "/camp/save", sent, as(email));
      assert.equal(got.status, status, got.text);
    }
    const read = await ask(local, "/camp/read", READ, as(SCHEDULER));
    assert.match(read.text, /Quackenbush/);
    await wait(500);
    assert.doesNotMatch(place.server().log(), /Zelda|Quackenbush|@home|@camp/);
  });

  it("a camp file is opened by an admin alone, since it replaces published weeks", async () => {
    // One right covers the file both ways; the screen's card asks it (app/page/camp-file.ts).
    assert.equal(rightsOf("admin").useCampFile, true);
    assert.equal(rightsOf("scheduler").useCampFile, false);
    const local = await made();
    assert.equal(
      (await ask(local, "/camp/save", SAVE, as(SCHEDULER))).status,
      200
    );
    const before = await kept(local);
    const revision = (await ask(local, "/camp/read", READ, as(SCHEDULER))).text;
    const from = Number(/"revision":(\d+)/.exec(revision)?.[1]);
    const camp = {
      format: 1,
      campWords: [],
      saves: [],
      seasons: [],
      schedules: [],
      goneSeasons: [],
      goneSchedules: []
    };
    const file = {
      part: 0,
      of: 1,
      save: { from, saveId: "file", camp, rows: [] }
    };
    const scheduler = await ask(local, "/camp/open", file, as(SCHEDULER));
    assert.deepEqual(
      [scheduler.status, scheduler.says],
      [403, "notAllowed"],
      scheduler.text
    );
    assert.deepEqual(await kept(local), before);
    const admin = await ask(local, "/camp/open", file, as(ADMIN));
    assert.equal(admin.status, 200, admin.text);
    assert.notDeepEqual(await kept(local), before);
  });

  it("what the browser says about who is asking is never believed", async () => {
    const local = await made();
    const claims = {
      "cf-access-authenticated-user-email": OWNER,
      "x-person": OWNER
    };
    const save = await ask(local, "/camp/save", SAVE, {
      ...as(SCHEDULER),
      ...claims
    });
    assert.equal(save.status, 200);
    assert.equal(await savedBy(local), SCHEDULER);
    for (const name of ["person", "savedBy", "email", "role"]) {
      const got = await ask(
        local,
        "/camp/save",
        { ...SAVE, saveId: "two", [name]: OWNER },
        as(SCHEDULER)
      );
      assert.equal(got.says, "unknownField");
    }
    assert.equal(await savedBy(local), SCHEDULER);
  });
});

describe("the camp's list of people", () => {
  it("someone taken off it is refused at the next request, someone put on let in", async () => {
    const local = await made();
    const read = (email: string): ReturnType<typeof ask> =>
      ask(local, "/camp/read", READ, as(email));
    assert.equal((await read(SCHEDULER)).status, 200);
    await local.run({
      query: `DELETE FROM "person" WHERE "email" = ?`,
      values: [SCHEDULER]
    });
    const before = await kept(local);
    assert.equal((await read(SCHEDULER)).says, "notOnTheList");
    const save = await ask(local, "/camp/save", SAVE, as(SCHEDULER));
    assert.equal(save.says, "notOnTheList");
    assert.deepEqual(await kept(local), before);
    await local.run(list("new@camp.example", "scheduler"));
    assert.equal((await read("new@camp.example")).status, 200);
  });

  it("a role changed on it counts at the next request", async () => {
    const local = await made();
    const people = (): ReturnType<typeof ask> =>
      ask(local, "/people", null, as(ADMIN));
    assert.deepEqual(JSON.parse((await people()).text), {
      answer: [
        { email: OWNER, role: "admin" },
        { email: ADMIN, role: "admin" },
        { email: SCHEDULER, role: "scheduler" }
      ]
    });
    await local.run({
      query: `UPDATE "person" SET "role" = 'scheduler' WHERE "email" = ?`,
      values: [ADMIN]
    });
    assert.equal((await people()).says, "notAllowed");
  });

  it("the owner is an admin whatever it says", async () => {
    const local = await made();
    await local.run(list("Owner@Camp.Example", "scheduler"));
    const me = await ask(local, "/me", null, as(OWNER));
    assert.match(me.text, /"email":"owner@camp\.example","role":"admin"/);
    assert.equal((await ask(local, "/people", null, as(OWNER))).status, 200);
  });

  it("can't be read: the owner still gets in, nobody else does, and the log names no one", async () => {
    const local = await made();
    await local.run({
      query: `ALTER TABLE "person" RENAME TO "away"`,
      values: []
    });
    const read = (email: string): ReturnType<typeof ask> =>
      ask(local, "/camp/read", READ, as(email));
    assert.equal((await read(OWNER)).status, 200);
    const got = await read(SCHEDULER);
    assert.equal(got.status, 500);
    assert.equal(got.text, '{"failure":{"kind":"unexplained"}}');
    await wait(500);
    const log = place.server().log();
    assert.match(log, /list of people could not be read \(\w*Error\)/);
    assert.doesNotMatch(log, /@camp|no such table|eyJ/);
  });

  it("holds a person once, whatever the capitals, with a role Shoresh knows", async () => {
    const local = await made();
    await assert.rejects(
      local.run(list("SCHEDULER@camp.example", "admin")),
      /UNIQUE/
    );
    for (const role of ["owner", "Admin", "", "helper"]) {
      assert.equal(roleNamed(role), null);
      await assert.rejects(local.run(list("x@camp.example", role)), /CHECK/);
    }
    for (const role of ["admin", "scheduler"] as const) {
      assert.equal(roleNamed(role), role);
      assert.ok(rightsOf(role).seeCamp);
    }
  });
});

describe("an admin changes the list", () => {
  const NEW = "new@camp.example";
  const send = (
    local: LocalCamp,
    address: string,
    body: object,
    who: string = ADMIN
  ): ReturnType<typeof ask> => ask(local, address, body, as(who));
  const add = (
    local: LocalCamp,
    email: string,
    role = "scheduler"
  ): ReturnType<typeof ask> => send(local, "/people/add", { email, role });
  const listed = async (local: LocalCamp): Promise<unknown> => {
    const [ran] = await local.run({
      query: `SELECT * FROM "person" ORDER BY "email"`,
      values: []
    });
    return ran?.rows.map(({ email, role }) => [email, role]);
  };
  const AS_MADE = [
    [ADMIN, "admin"],
    [SCHEDULER, "scheduler"]
  ];
  const mayRead = async (local: LocalCamp, who: string): Promise<string> => {
    const got = await send(local, "/camp/read", READ, who);
    return got.status === 200 ? "in" : got.says;
  };

  it("adds a scheduler, who then gets in", async () => {
    const local = await made();
    assert.equal(await mayRead(local, NEW), "notOnTheList");
    const got = await add(local, "New@Camp.Example");
    assert.equal(got.status, 200, got.text);
    assert.equal(await mayRead(local, NEW), "in");
    assert.deepEqual(await listed(local), [
      [ADMIN, "admin"],
      [NEW, "scheduler"],
      [SCHEDULER, "scheduler"]
    ]);
  });

  it("changes a role, which counts at that person's next request", async () => {
    const local = await made();
    const got = await send(local, "/people/role", {
      email: SCHEDULER,
      role: "admin"
    });
    assert.equal(got.status, 200, got.text);
    const added = await send(
      local,
      "/people/add",
      { email: NEW, role: "scheduler" },
      SCHEDULER
    );
    assert.equal(added.status, 200, added.text);
  });

  it("removes someone, who is refused at their next request", async () => {
    const local = await made();
    assert.equal(await mayRead(local, SCHEDULER), "in");
    const got = await send(local, "/people/remove", {
      email: "SCHEDULER@camp.example"
    });
    assert.equal(got.status, 200, got.text);
    // The role taken off, as the camp kept it: what Undo puts back.
    assert.deepEqual(JSON.parse(got.text), { answer: { role: "scheduler" } });
    assert.equal(await mayRead(local, SCHEDULER), "notOnTheList");
  });

  it("is refused a request too big to be one change", async () => {
    const local = await made();
    const got = await add(local, "a".repeat(2000));
    assert.deepEqual([got.status, got.says], [413, "requestTooBig"]);
    assert.deepEqual(await listed(local), AS_MADE);
  });

  it("changes nothing in tables a newer Shoresh made", async () => {
    const local = await made();
    await local.run(MADE_BY_NEWER);
    await local.restart();
    const got = await send(
      local,
      "/people/add",
      { email: NEW, role: "admin" },
      OWNER
    );
    assert.equal(got.status, 500, got.text);
    assert.deepEqual(await listed(local), AS_MADE);
  });

  it("is refused a second time for one person, whatever the capitals", async () => {
    const local = await made();
    for (const email of [SCHEDULER, "Scheduler@Camp.Example", OWNER]) {
      const got = await add(local, email, "admin");
      assert.deepEqual([got.status, got.says], [409, "alreadyListed"], email);
    }
    assert.deepEqual(await listed(local), AS_MADE);
  });

  it("takes one whole email and a role Shoresh knows", async () => {
    const local = await made();
    const refused: [object, string][] = [
      [{ email: "camp.example", role: "scheduler" }, "notAnEmail"],
      [{ email: "*@camp.example", role: "scheduler" }, "notAnEmail"],
      [{ email: "a@b.example, c@d.example", role: "admin" }, "notAnEmail"],
      [{ email: ` ${NEW}`, role: "admin" }, "notAnEmail"],
      [{ email: NEW, role: "owner" }, "notARole"]
    ];
    for (const [body, says] of refused) {
      const got = await send(local, "/people/add", body);
      assert.deepEqual([got.status, got.says], [400, says], got.text);
    }
    for (const body of [
      { email: NEW },
      { email: NEW, role: "admin", more: 1 },
      { email: `${"a".repeat(250)}@camp.example`, role: "admin" }
    ]) {
      const got = await send(local, "/people/add", body);
      assert.equal(got.status, 400, got.text);
    }
    assert.deepEqual(await listed(local), AS_MADE);
  });

  it("never removes or lowers the owner, listed or not", async () => {
    const local = await made();
    for (const withTheirRow of [false, true]) {
      if (withTheirRow) {
        await local.run(list("Owner@Camp.Example", "admin"));
      }
      const before = await listed(local);
      for (const [address, body] of [
        ["/people/remove", { email: OWNER }],
        ["/people/remove", { email: "Owner@Camp.Example" }],
        ["/people/role", { email: OWNER, role: "scheduler" }]
      ] as const) {
        const got = await send(local, address, body);
        assert.deepEqual([got.status, got.says], [409, "ownerStays"], address);
      }
      assert.deepEqual(await listed(local), before);
    }
  });

  it("says so when the person isn't on it", async () => {
    const local = await made();
    for (const [address, body] of [
      ["/people/remove", { email: NEW }],
      ["/people/role", { email: NEW, role: "admin" }]
    ] as const) {
      const got = await send(local, address, body);
      assert.deepEqual([got.status, got.says], [404, "notListed"], address);
    }
    assert.deepEqual(await listed(local), AS_MADE);
  });

  const changes = [
    ["/people/add", { email: NEW, role: "admin" }],
    ["/people/role", { email: SCHEDULER, role: "admin" }],
    ["/people/remove", { email: ADMIN }]
  ] as const;

  it("is for admins alone, from Shoresh's own page", async () => {
    const local = await made();
    for (const [address, body] of changes) {
      const scheduler = await send(local, address, body, SCHEDULER);
      assert.equal(scheduler.says, "notAllowed", address);
      assert.equal(scheduler.status, 403);
      const elsewhere = await ask(local, address, body, {
        ...as(ADMIN),
        origin: "https://elsewhere.example"
      });
      assert.equal(elsewhere.says, "fromAnotherSite", address);
      const stranger = await send(local, address, body, NEW);
      assert.equal(stranger.says, "notOnTheList", address);
    }
    assert.deepEqual(await listed(local), AS_MADE);
  });

  it("the log names no one when the list can't be changed", async () => {
    const local = await made();
    await local.run({
      query: `ALTER TABLE "person" RENAME TO "away"`,
      values: []
    });
    const got = await add(local, NEW);
    assert.notEqual(got.status, 200);
    const owner = await send(
      local,
      "/people/add",
      { email: NEW, role: "admin" },
      OWNER
    );
    assert.equal(owner.status, 500);
    assert.equal(owner.text, '{"failure":{"kind":"unexplained"}}');
    await wait(500);
    assert.doesNotMatch(place.server().log(), /@camp|no such table|eyJ/);
  });
});

describe("every address there is", () => {
  it("takes this method and needs this", async () => {
    const local = place.camp();
    const response = await local.send(`${place.server().url}/local/routes`, {});
    const routes = (await response.json()) as [string, string, string][];
    // The whole app's own files are in a folder named for its build, too many to list here and
    // named anew by each change: every one is asked for, and needs only to see the camp.
    const ofTheApp = routes.filter(([address]) =>
      /^\/v\/[0-9a-f]{12}\//.test(address)
    );
    assert.ok(ofTheApp.length > 10);
    for (const [address, method, needs] of ofTheApp) {
      assert.deepEqual([method, needs], ["GET", "seeCamp"], address);
    }
    const rest = routes.filter(
      ([address]) => !ofTheApp.some(([one]) => one === address)
    );
    assert.deepEqual(rest, [
      ["/", "GET", "seeCamp"],
      ["/camp/read", "POST", "seeCamp"],
      ["/camp/save", "POST", "changeCamp"],
      ["/camp/open", "POST", "useCampFile"],
      ["/camp/go-back", "POST", "choosePeople"],
      ["/me", "GET", "seeCamp"],
      ["/people", "GET", "choosePeople"],
      ["/people/add", "POST", "choosePeople"],
      ["/people/role", "POST", "choosePeople"],
      ["/people/remove", "POST", "choosePeople"]
    ]);
  });
});

describe("the local door to a camp's tables", () => {
  it("is shut to a page of another site: nothing is run without the camp's name", async () => {
    const { url } = place.server();
    // As such a page can send it unasked: a plain POST, to the camp `npm run dev` uses.
    const body = JSON.stringify([
      { query: `CREATE TABLE "left_behind" ("a" TEXT) STRICT`, values: [] }
    ]);
    const plain = { "content-type": "text/plain", origin: "https://a.example" };
    const got = await fetch(`${url}/local/run`, {
      method: "POST",
      headers: plain,
      body
    });
    assert.equal(got.status, 403);
    const asks = await fetch(`${url}/local/run`, {
      method: "OPTIONS",
      headers: {
        origin: "https://a.example",
        "access-control-request-method": "POST",
        "access-control-request-headers": "x-local-camp"
      }
    });
    assert.equal(asks.headers.get("access-control-allow-origin"), null);
    assert.equal(asks.headers.get("access-control-allow-headers"), null);
    const [found] = await localCamp(place.server(), "camp").run({
      query: `SELECT "name" FROM sqlite_schema WHERE "name" = 'left_behind'`,
      values: []
    });
    assert.deepEqual(found?.rows, []);
  });
});
