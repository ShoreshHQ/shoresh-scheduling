/**
 * Who may open and save the camp's records, with the list of people the camp keeps in its own
 * Durable Object: through the real Worker, signed in by the made-up Access (local/access.ts).
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { asSent } from "../../screens/records/sent.ts";
import { localCamp, type LocalCamp } from "../local/camp.ts";
import { benchCamp } from "../local/made-up.ts";
import { OWNER, SCHEDULER } from "../local/server.ts";
import type { Statement } from "../local/tables.ts";
import { rightsOf, roleNamed } from "../src/access/roles.ts";
import { generated } from "./engine.ts";
import { startPlace, weekOf, type Place } from "./place.ts";

const ADMIN = "admin@camp.example";
const camp = benchCamp("small");
const week = weekOf(camp);

let place: Place;
before(async () => {
  place = await startPlace();
});
after(() => place.stop());

const list = (email: string, role: string): Statement => ({
  query: `INSERT INTO "person" ("email", "role") VALUES (?, ?)`,
  values: [email, role]
});

/** A camp with an admin and a scheduler on its list, and a week built from it, not saved yet. */
async function made(): Promise<{ local: LocalCamp; change: object }> {
  const local = place.camp();
  await local.put(camp);
  await local.run(list(ADMIN, "admin"), list(SCHEDULER, "scheduler"));
  const read = await local.records.read(week);
  assert.ok("answer" in read);
  return { local, change: asSent(generated(read.answer, 1)) };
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

/** The camp's whole week as kept, and who saved it. */
async function kept(local: LocalCamp): Promise<unknown> {
  return local.run(
    { query: `SELECT * FROM "schedule"`, values: [] },
    { query: `SELECT * FROM "scheduleDay"`, values: [] }
  );
}

/** The whole camp's two addresses, and a save that would keep something. */
const WHOLE = [
  ["/camp/read", { what: "camp" }],
  [
    "/camp/save",
    {
      from: 0,
      saveId: "one",
      camp: null,
      rows: [
        {
          format: 1,
          kind: "campers",
          id: "c",
          bundle: null,
          row: { id: "c" }
        }
      ]
    }
  ]
] as const;

async function keptWhole(local: LocalCamp): Promise<unknown> {
  return local.run(
    { query: `SELECT * FROM "keptCamp"`, values: [] },
    { query: `SELECT * FROM "keptRow"`, values: [] }
  );
}

async function savedBy(local: LocalCamp): Promise<unknown> {
  const [ran] = await local.run({
    query: `SELECT "savedBy" FROM "schedule"`,
    values: []
  });
  return ran?.rows[0]?.["savedBy"];
}

describe("who may open and save the camp's records", () => {
  for (const [who, email] of [
    ["a scheduler", SCHEDULER],
    ["an admin", ADMIN],
    ["the owner, who isn't on the list", OWNER],
    ["a scheduler, in other capitals", "Scheduler@Camp.Example"]
  ] as const) {
    it(`${who}: both, and the week says who saved it`, async () => {
      const { local, change } = await made();
      const read = await ask(local, "/records/read", week, as(email));
      assert.equal(read.status, 200);
      assert.match(read.text, /^\{"answer":\{"seen":/);
      const save = await ask(local, "/records/save", change, as(email));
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
      const { local, change } = await made();
      const before = [await kept(local), await keptWhole(local)];
      for (const [address, body] of [
        ["/records/read", week],
        ["/records/save", change],
        ...WHOLE
      ] as const) {
        const got = await ask(local, address, body, headers());
        assert.equal(got.says, says, address);
        assert.equal(got.status, 403);
        assert.doesNotMatch(got.text, /answer/);
      }
      assert.deepEqual([await kept(local), await keptWhole(local)], before);
    });
  }

  it("a scheduler reads and saves the whole camp", async () => {
    const { local } = await made();
    for (const [address, body] of WHOLE) {
      const got = await ask(local, address, body, as(SCHEDULER));
      assert.equal(got.status, 200, got.text);
    }
  });

  it("what the browser says about who is asking is never believed", async () => {
    const { local, change } = await made();
    const claims = {
      "cf-access-authenticated-user-email": OWNER,
      "x-person": OWNER
    };
    const save = await ask(local, "/records/save", change, {
      ...as(SCHEDULER),
      ...claims
    });
    assert.equal(save.status, 200);
    assert.equal(await savedBy(local), SCHEDULER);
    for (const name of ["person", "savedBy", "email", "role"]) {
      const got = await ask(
        local,
        "/records/save",
        { ...change, [name]: OWNER },
        as(SCHEDULER)
      );
      assert.equal(got.says, "unknownField");
    }
    assert.equal(await savedBy(local), SCHEDULER);
  });
});

describe("the camp's list of people", () => {
  it("someone taken off it is refused at the next request, someone put on let in", async () => {
    const { local, change } = await made();
    const read = (email: string): ReturnType<typeof ask> =>
      ask(local, "/records/read", week, as(email));
    assert.equal((await read(SCHEDULER)).status, 200);
    await local.run({
      query: `DELETE FROM "person" WHERE "email" = ?`,
      values: [SCHEDULER]
    });
    const before = await kept(local);
    assert.equal((await read(SCHEDULER)).says, "notOnTheList");
    const save = await ask(local, "/records/save", change, as(SCHEDULER));
    assert.equal(save.says, "notOnTheList");
    assert.deepEqual(await kept(local), before);
    await local.run(list("new@camp.example", "scheduler"));
    assert.equal((await read("new@camp.example")).status, 200);
  });

  it("a role changed on it counts at the next request", async () => {
    const { local } = await made();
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
    const { local } = await made();
    await local.run(list("Owner@Camp.Example", "scheduler"));
    const me = await ask(local, "/me", null, as(OWNER));
    assert.match(me.text, /"email":"owner@camp\.example","role":"admin"/);
    assert.equal((await ask(local, "/people", null, as(OWNER))).status, 200);
  });

  it("can't be read: the owner still gets in, nobody else does, and the log names no one", async () => {
    const { local } = await made();
    await local.run({
      query: `ALTER TABLE "person" RENAME TO "away"`,
      values: []
    });
    const read = (email: string): ReturnType<typeof ask> =>
      ask(local, "/records/read", week, as(email));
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
    const { local } = await made();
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
      ["/page.css", "GET", "seeCamp"],
      ["/page.js", "GET", "seeCamp"],
      ["/core-worker.js", "GET", "seeCamp"],
      ["/engine.wasm", "GET", "seeCamp"],
      ["/files/inter-latin-400-normal.woff2", "GET", "seeCamp"],
      ["/files/inter-latin-ext-400-normal.woff2", "GET", "seeCamp"],
      ["/files/inter-latin-500-normal.woff2", "GET", "seeCamp"],
      ["/files/inter-latin-ext-500-normal.woff2", "GET", "seeCamp"],
      ["/files/inter-latin-600-normal.woff2", "GET", "seeCamp"],
      ["/files/inter-latin-ext-600-normal.woff2", "GET", "seeCamp"],
      ["/files/jetbrains-mono-latin-400-normal.woff2", "GET", "seeCamp"],
      ["/files/jetbrains-mono-latin-500-normal.woff2", "GET", "seeCamp"],
      ["/files/OFL-Inter.txt", "GET", "seeCamp"],
      ["/files/OFL-JetBrainsMono.txt", "GET", "seeCamp"],
      ["/app", "GET", "seeCamp"],
      ["/app/", "GET", "seeCamp"],
      ["/records/read", "POST", "seeCamp"],
      ["/records/save", "POST", "changeCamp"],
      ["/camp/read", "POST", "seeCamp"],
      ["/camp/save", "POST", "changeCamp"],
      ["/camp/go-back", "POST", "choosePeople"],
      ["/setup/read", "POST", "seeCamp"],
      ["/setup/uses", "POST", "seeCamp"],
      ["/setup/save", "POST", "changeCamp"],
      ["/setup/start-week", "POST", "changeCamp"],
      ["/week", "POST", "changeCamp"],
      ["/me", "GET", "seeCamp"],
      ["/people", "GET", "choosePeople"]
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
