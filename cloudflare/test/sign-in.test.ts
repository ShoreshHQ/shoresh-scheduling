/**
 * Nothing is answered without a genuine Cloudflare Access sign-in for this app, from a person
 * Shoresh knows, whose role allows it (README.md, "What is defended"). Through the Worker in workerd, with
 * made-up people and keys made when the test starts.
 */
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import {
  base64url,
  newPair,
  published,
  sign,
  type Pair
} from "../local/access.ts";
import {
  OWNER,
  SCHEDULER,
  startLocal,
  type LocalServer
} from "../local/server.ts";

const ADMIN = "admin@camp.example";
const HOUR = 3600;

const WORDS = {
  signInNeeded: "Sign in to use Shoresh. If you just did, reload the page.",
  cantCheckSignIn:
    "Shoresh can't check your sign-in right now. Try again in a minute.",
  signInNotSetUp:
    "Shoresh isn't ready to use yet. Ask whoever looks after Shoresh at your camp to finish setting it up.",
  notOnTheList:
    "You're signed in, but you don't have access to Shoresh. Ask whoever looks after Shoresh at your camp to add you.",
  notAllowed: "Only a Shoresh admin at your camp can do that.",
  fromAnotherSite:
    "That didn't come from Shoresh's own page, so nothing was done. Open Shoresh and try again."
};

/** The whole of what a refused person is told, so nothing else can slip in. */
function no(says: keyof typeof WORDS): string {
  return JSON.stringify({
    failure: { kind: "refused", problem: { says }, words: WORDS[says] }
  });
}

type Headers = Record<string, string>;

async function send(
  server: LocalServer,
  address: string,
  headers: Headers,
  body?: string
): Promise<{ status: number; text: string; headers: globalThis.Headers }> {
  const response = await fetch(`${server.url}${address}`, {
    headers,
    redirect: "manual",
    ...(body === undefined ? {} : { method: "POST", body })
  });
  return {
    status: response.status,
    text: await response.text(),
    headers: response.headers
  };
}

const token = (value: string): Headers => ({
  "cf-access-jwt-assertion": value
});

const later = (seconds: number): Headers => ({
  "x-local-seconds-later": String(seconds)
});

describe("the sign-in", () => {
  let server: LocalServer;
  const stranger = newPair("first");
  before(async () => {
    server = await startLocal({ minutes: 10 });
  });
  after(() => server.stop());

  const signedInAs = (
    changes: Record<string, unknown>,
    header: object = {},
    pair: Pair = server.access.pair
  ): string =>
    sign(pair, { ...server.access.claims(OWNER), ...changes }, header);

  it("a good one is let in", async () => {
    const got = await send(server, "/me", token(server.access.signIn(OWNER)));
    assert.equal(got.status, 200);
    assert.equal(got.headers.get("cache-control"), "no-store");
  });

  it("one for several apps, this one among them, is let in", async () => {
    const aud = ["b2".repeat(32), server.access.audience];
    const got = await send(server, "/me", token(signedInAs({ aud })));
    assert.equal(got.status, 200);
  });

  it("one that names its app as text, not a list, is let in", async () => {
    const aud = server.access.audience;
    const got = await send(server, "/me", token(signedInAs({ aud })));
    assert.equal(got.status, 200);
  });

  const now = (): number => Math.floor(Date.now() / 1000);
  /** An HMAC made with the public key as its secret: the classic swapped algorithm. */
  const swapped = (): string => {
    const { pair, claims } = server.access;
    const secret = pair.publicKey.export({ format: "pem", type: "spki" });
    const text = `${base64url({ alg: "HS256", kid: pair.kid })}.${base64url(claims(OWNER))}`;
    const mac = createHmac("sha256", secret).update(text).digest("base64url");
    return `${text}.${mac}`;
  };
  const partsOf = (value: string): [string, string, string] => {
    const [head = "", body = "", signature = ""] = value.split(".");
    return [head, body, signature];
  };
  const good = (): [string, string, string] =>
    partsOf(server.access.signIn(OWNER));

  const whole = (): string => server.access.signIn(OWNER);
  /** A good token with this much extra in it, and how long it came out. */
  const padded = (letters: number, from: number, to: number): string => {
    const value = signedInAs({ padding: "x".repeat(letters) });
    assert.ok(value.length > from && value.length <= to, String(value.length));
    return value;
  };
  const LONGEST = 16 * 1024;

  const refused: [string, () => string][] = [
    ["expired an hour ago", () => signedInAs({ exp: now() - HOUR })],
    ["expired this second", () => signedInAs({ exp: now() })],
    ["with no expiry", () => signedInAs({ exp: undefined })],
    ["with an expiry that is text", () => signedInAs({ exp: "9999999999" })],
    // Past the 30 seconds two clocks may differ, and not by much.
    ["not valid for 45 seconds yet", () => signedInAs({ nbf: now() + 45 })],
    ["two good ones in one header", () => `${whole()}, ${whole()}`],
    [
      "a good one, then another",
      () => `${whole()}, ${signedInAs({}, {}, stranger)}`
    ],
    ["a good one, then a word", () => `${whole()},token`],
    [
      "a good one longer than 16 KB",
      () => padded(12_000, LONGEST, LONGEST + 1000)
    ],
    ["with a start that is text", () => signedInAs({ nbf: "0" })],
    ["for another app", () => signedInAs({ aud: ["b2".repeat(32)] })],
    ["for no app", () => signedInAs({ aud: undefined })],
    [
      "for an app whose tag only starts like this one's",
      () => signedInAs({ aud: `${server.access.audience}00` })
    ],
    [
      "from another team",
      () => signedInAs({ iss: "https://other-camp.cloudflareaccess.com" })
    ],
    ["from no team", () => signedInAs({ iss: undefined })],
    ["signed with another key", () => signedInAs({}, {}, stranger)],
    [
      "naming a key the team doesn't have",
      () => signedInAs({}, { kid: "nobody" })
    ],
    ["naming no key", () => signedInAs({}, { kid: undefined })],
    [
      "alg none, unsigned",
      () =>
        `${base64url({ alg: "none", kid: "first" })}.${base64url(server.access.claims(OWNER))}.`
    ],
    ["alg none, signed", () => signedInAs({}, { alg: "none" })],
    ["the algorithm swapped for HMAC", swapped],
    ["another algorithm named, RS512", () => signedInAs({}, { alg: "RS512" })],
    ["no algorithm named", () => signedInAs({}, { alg: undefined })],
    [
      "with a rule Shoresh doesn't know",
      () => signedInAs({}, { crit: ["other"], other: 1 })
    ],
    [
      "someone else's claims under a good signature",
      () => {
        const [head, , signature] = good();
        const claims = server.access.claims(ADMIN);
        return `${head}.${base64url(claims)}.${signature}`;
      }
    ],
    [
      "a good token with its signature cut short",
      () => {
        const [head, body, signature] = good();
        return `${head}.${body}.${signature.slice(0, -8)}`;
      }
    ],
    ["a signature that can't be read", () => `${good()[0]}.${good()[1]}.a`],
    ["for a program, with no email", () => signedInAs({ email: undefined })],
    ["an email that is a list", () => signedInAs({ email: [OWNER] })],
    ["nothing", () => ""],
    ["one word", () => "token"],
    ["two parts", () => good().slice(0, 2).join(".")],
    ["four parts", () => [...good(), "more"].join(".")],
    ["parts that are not JSON", () => "abcd.abcd.abcd"],
    ["claims that are a list", () => sign(server.access.pair, [])],
    ["claims that are null", () => sign(server.access.pair, null)]
  ];
  for (const [name, make] of refused) {
    it(`refused: ${name}`, async () => {
      const got = await send(server, "/me", token(make()));
      assert.equal(got.text, no("signInNeeded"));
      assert.equal(got.status, 403);
    });
  }

  it("one just under 16 KB is let in", async () => {
    const value = padded(11_500, LONGEST - 1000, LONGEST);
    assert.equal((await send(server, "/me", token(value))).status, 200);
  });

  it("refused: none, whatever the plain email header or the cookie says", async () => {
    const got = await send(server, "/me", {
      "cf-access-authenticated-user-email": OWNER,
      cookie: `CF_Authorization=${server.access.signIn(OWNER)}`
    });
    assert.equal(got.text, no("signInNeeded"));
  });

  it("the token says who it is, not the plain email header", async () => {
    const got = await send(server, "/me", {
      ...token(server.access.signIn(SCHEDULER)),
      "cf-access-authenticated-user-email": OWNER
    });
    assert.match(got.text, /"email":"scheduler@camp\.example"/);
  });

  it("is let in until it expires, not after", async () => {
    const headers = token(server.access.signIn(OWNER, 600));
    const at = (seconds: number): Promise<{ status: number }> =>
      send(server, "/me", { ...headers, ...later(seconds) });
    assert.equal((await at(590)).status, 200);
    assert.equal((await at(601)).status, 403);
  });

  it("why goes to the log, with no email and no token", async () => {
    const value = signedInAs({ aud: ["b2".repeat(32)] });
    await send(server, "/me", token(value));
    await send(server, "/me", token(server.access.signIn("x@camp.example")));
    const notAllowed = await send(
      server,
      "/people",
      token(server.access.signIn(SCHEDULER))
    );
    assert.equal(notAllowed.text, no("notAllowed"));
    // The log can trail the last answer.
    await wait(500);
    const lines = server.log();
    assert.match(lines, /Refused: for another app/);
    assert.doesNotMatch(lines, /@camp\.example|eyJ/);
  });

  it("one made by a clock a few seconds ahead is let in", async () => {
    const got = await send(
      server,
      "/me",
      token(signedInAs({ nbf: now() + 10 }))
    );
    assert.equal(got.status, 200);
  });
});

describe("the team's keys", () => {
  let server: LocalServer;
  beforeEach(async () => {
    server = await startLocal({ minutes: 5 });
  });
  afterEach(() => server.stop());

  const me = (
    value: string,
    seconds = 0
  ): Promise<{ status: number; text: string }> =>
    send(server, "/me", { ...token(value), ...later(seconds) });
  const signIn = (pair: Pair): string =>
    sign(pair, server.access.claims(OWNER, 10 * HOUR));
  const publish = (...keys: unknown[]): void => {
    server.access.answers = (response) => {
      response.end(JSON.stringify({ keys }));
    };
  };

  it("are asked for once, then kept for an hour", async () => {
    const value = signIn(server.access.pair);
    for (const seconds of [0, 1, 60, HOUR - 60]) {
      assert.equal((await me(value, seconds)).status, 200);
    }
    assert.equal(server.access.asked, 1);
    assert.equal((await me(value, HOUR + 60)).status, 200);
    assert.equal(server.access.asked, 2);
  });

  it("when changed, the new one is let in at once and the old while it is published", async () => {
    const old = server.access.pair;
    const next = newPair("second");
    assert.equal((await me(signIn(old))).status, 200);
    publish(published(next), published(old));
    assert.equal((await me(signIn(next), 11)).status, 200);
    assert.equal((await me(signIn(old), 11)).status, 200);
    publish(published(next));
    assert.equal((await me(signIn(old), HOUR + 60)).status, 403);
    assert.equal((await me(signIn(next), HOUR + 60)).status, 200);
  });

  it("made-up key names can't make the Worker ask again and again", async () => {
    const madeUp = signIn(newPair("made-up"));
    for (let i = 0; i < 20; i++) {
      assert.equal((await me(madeUp)).status, 403);
    }
    assert.equal(server.access.asked, 1);
    assert.equal((await me(signIn(server.access.pair))).status, 200);
  });

  it("made-up key names sent at once ask once each at most, and keep nobody else out", async () => {
    const good = signIn(server.access.pair);
    assert.equal((await me(good)).status, 200);
    const madeUp = signIn(newPair("made-up"));
    // Access answers nobody until all have asked, or for two seconds.
    const waiting: (() => void)[] = [];
    server.access.answers = (response) => {
      waiting.push(() => {
        response.end(JSON.stringify({ keys: [published(server.access.pair)] }));
      });
    };
    const all = Array.from({ length: 40 }, () => me(madeUp, 11));
    for (let i = 0; i < 40 && waiting.length < 40; i++) {
      await wait(50);
    }
    // The rest limits repeats, not this: more than one asks.
    assert.ok(waiting.length > 1, String(waiting.length));
    assert.equal((await me(good, 11)).status, 200);
    server.access.answers = undefined;
    for (const answer of waiting) {
      answer();
    }
    for (const { status } of await Promise.all(all)) {
      assert.equal(status, 403);
    }
    // One was the good sign-in's, before them.
    assert.ok(server.access.asked <= 41, String(server.access.asked));
    const asked = server.access.asked;
    assert.equal((await me(madeUp, 12)).status, 403);
    assert.equal(server.access.asked, asked);
  });

  it("a page's first requests, sent together, are all let in", async () => {
    const value = signIn(server.access.pair);
    const all = await Promise.all(Array.from({ length: 6 }, () => me(value)));
    assert.deepEqual(
      all.map(({ status }) => status),
      [200, 200, 200, 200, 200, 200]
    );
  });

  const failures: [string, NonNullable<LocalServer["access"]["answers"]>][] = [
    ["an error", (response) => response.writeHead(500).end()],
    [
      "an error that holds the right keys",
      (response) =>
        response
          .writeHead(500)
          .end(JSON.stringify({ keys: [published(server.access.pair)] }))
    ],
    ["a dropped line", (response) => response.destroy()],
    [
      "another address",
      (response) => {
        server.access.answers = undefined;
        response.writeHead(302, { location: "/cdn-cgi/access/certs" }).end();
      }
    ],
    ["not JSON", (response) => response.end("<html>")],
    ["no list", (response) => response.end("{}")],
    ["an empty list", (response) => response.end('{"keys":[]}')],
    ["only broken keys", (response) => response.end('{"keys":[null,{}]}')]
  ];
  for (const [name, answers] of failures) {
    it(`refused when Access gives ${name}, then let in once it is back`, async () => {
      server.access.answers = answers;
      const value = signIn(server.access.pair);
      const got = await me(value);
      assert.equal(got.text, no("cantCheckSignIn"));
      assert.equal(got.status, 503);
      server.access.answers = undefined;
      // It rests before asking again, so a failing Access isn't asked on every request.
      assert.equal((await me(value, 5)).status, 503);
      assert.equal(server.access.asked, 1);
      assert.equal((await me(value, 11)).status, 200);
    });
  }

  for (const [name, start] of [
    ["never answers", false],
    ["starts to answer and never ends", true]
  ] as const) {
    it(`refused within seconds when Access ${name}`, async () => {
      server.access.answers = (response) => {
        if (start) {
          response.write('{"keys":[');
        }
      };
      const from = Date.now();
      const got = await me(signIn(server.access.pair));
      assert.equal(got.text, no("cantCheckSignIn"));
      assert.ok(Date.now() - from < 5000);
    });
  }

  it("kept ones are not trusted past their hour when Access can't be reached", async () => {
    const value = signIn(server.access.pair);
    assert.equal((await me(value)).status, 200);
    server.access.answers = (response) => response.destroy();
    assert.equal((await me(value, HOUR - 60)).status, 200);
    assert.equal((await me(value, HOUR + 60)).status, 503);
  });

  it("a sign-in must name its own key, not just be signed by one of them", async () => {
    const { pair, claims } = server.access;
    const value = sign(pair, claims(OWNER), { kid: "nobody" });
    assert.equal((await me(value)).status, 403);
  });

  it("one broken key beside a good one does no harm", async () => {
    const { pair } = server.access;
    publish({ kid: "broken", kty: "RSA", n: "!", e: "!" }, published(pair));
    assert.equal((await me(signIn(pair))).status, 200);
  });
});

describe("people and roles", () => {
  let server: LocalServer;
  before(async () => {
    server = await startLocal({ minutes: 5 });
  });
  after(() => server.stop());

  const as = (email: string): Headers => ({
    ...server.headers,
    ...token(server.access.signIn(email))
  });

  const everything = { seeCamp: true, changeCamp: true };
  const TABLE: [string, string, Record<string, boolean>][] = [
    [
      OWNER,
      "admin",
      {
        ...everything,
        acceptTerms: true,
        choosePeople: true,
        openCampFile: true
      }
    ],
    [
      ADMIN,
      "admin",
      {
        ...everything,
        acceptTerms: true,
        choosePeople: true,
        openCampFile: true
      }
    ],
    [
      SCHEDULER,
      "scheduler",
      {
        ...everything,
        acceptTerms: false,
        choosePeople: false,
        openCampFile: false
      }
    ]
  ];
  for (const [email, role, may] of TABLE) {
    it(`${email} is a ${role}, and may do just what the table says`, async () => {
      const me = await send(server, "/me", as(email));
      assert.deepEqual(JSON.parse(me.text), { answer: { email, role, may } });
      const camp = await send(
        server,
        "/camp/read",
        as(email),
        '{"what":"camp"}'
      );
      assert.match(camp.text, /^\{"answer":\{"revision":/);
      const people = await send(server, "/people", as(email));
      if (may["choosePeople"]) {
        assert.equal(people.status, 200);
        assert.match(people.text, /^\{"answer":\[\{"email":"owner@camp/);
      } else {
        assert.equal(people.text, no("notAllowed"));
        assert.equal(people.status, 403);
      }
    });
  }

  it("the owner stays an admin, listed once, when the list has them as less", async () => {
    // local/server.ts lists them as a scheduler, in other capitals.
    const people = await send(server, "/people", as(OWNER));
    const { answer } = JSON.parse(people.text) as {
      answer: { email: string; role: string }[];
    };
    assert.deepEqual(
      answer.filter(({ email }) => email.toLowerCase() === OWNER),
      [{ email: OWNER, role: "admin" }]
    );
  });

  it("the list shows emails and roles, and nothing else kept about a person", async () => {
    const people = await send(server, "/people", as(OWNER));
    assert.match(people.text, /look@camp\.example/);
    assert.doesNotMatch(people.text, /note|made up/);
  });

  it("no answer or refusal is kept by a browser, or taken for another type", async () => {
    const signedIn = as(OWNER);
    const kinds: [number, string, Headers, string?][] = [
      [200, "/me", signedIn],
      [200, "/people", signedIn],
      [403, "/me", {}],
      [403, "/me", as("stranger@camp.example")],
      [403, "/people", as(SCHEDULER)],
      [403, "/camp/read", token(server.access.signIn(OWNER)), "{}"],
      [404, "/nowhere", signedIn],
      [405, "/me", signedIn, "{}"],
      [400, "/camp/read", signedIn, "{}"],
      [400, "/camp/read", signedIn, '{"what":"other"}']
    ];
    for (const [status, address, headers, body] of kinds) {
      const got = await send(server, address, headers, body);
      const what = `${address} ${got.text}`;
      assert.equal(got.status, status, what);
      assert.equal(got.headers.get("cache-control"), "no-store", what);
      assert.equal(got.headers.get("x-content-type-options"), "nosniff", what);
      assert.equal(
        got.headers.get("cross-origin-resource-policy"),
        "same-origin",
        what
      );
      assert.match(got.headers.get("content-type") ?? "", /^application\/json/);
    }
  });

  it("when something breaks, neither the caller nor the log hears whose request it was", async () => {
    // Not JSON, so reading the list throws, with this text in the error.
    const broken = await startLocal({
      minutes: 2,
      settings: { LOCAL_PEOPLE: "x@camp.example" }
    });
    try {
      const got = await send(broken, "/me", {
        ...broken.headers,
        ...token(broken.access.signIn(SCHEDULER))
      });
      assert.equal(got.status, 500);
      assert.equal(got.text, '{"failure":{"kind":"unexplained"}}');
      assert.equal(got.headers.get("cache-control"), "no-store");
      assert.equal(got.headers.get("x-content-type-options"), "nosniff");
      assert.equal(
        got.headers.get("cross-origin-resource-policy"),
        "same-origin"
      );
      await wait(500);
      assert.match(broken.log(), /A request failed \(SyntaxError\)\./);
      assert.doesNotMatch(broken.log(), /@camp|not valid JSON/);
      // The owner doesn't need the list, so a broken one can't lock them out.
      assert.equal((await send(broken, "/me", broken.headers)).status, 200);
    } finally {
      await broken.stop();
    }
  });

  it("capitals in an email make no difference", async () => {
    const got = await send(server, "/me", as("Scheduler@Camp.Example"));
    assert.match(got.text, /"email":"scheduler@camp\.example"/);
  });

  for (const [who, email] of [
    ["someone not on the list", "stranger@camp.example"],
    ["someone whose role Shoresh doesn't know", "helper@camp.example"],
    ["someone listed twice", "twice@camp.example"],
    // K here is the Kelvin sign, which small letters would turn into a plain k.
    ["a look-alike letter", "loo\u212A@camp.example"],
    ["an email inside another", "xowner@camp.example"],
    ["an email that starts as the owner's", "owner@camp.example.evil.example"]
  ] as const) {
    it(`refused everywhere: ${who}`, async () => {
      for (const address of ["/me", "/people", "/nowhere"]) {
        const got = await send(server, address, as(email));
        assert.equal(got.text, no("notOnTheList"), address);
        assert.equal(got.status, 403);
      }
      const camp = await send(server, "/camp/read", as(email), "{}");
      assert.equal(camp.text, no("notOnTheList"));
    });
  }

  describe("a request that isn't from Shoresh's own page", () => {
    const cases: [string, () => Headers][] = [
      ["from another site", () => ({ origin: "https://elsewhere.example" })],
      ["from a page that hides where it is", () => ({ origin: "null" })],
      [
        "from an address that starts with this one's",
        () => ({ origin: `${server.url}.evil.example` })
      ],
      [
        "from this site's name on another port",
        () => ({ origin: "http://127.0.0.1:1" })
      ],
      [
        "a plain form on this very site",
        () => ({ "content-type": "application/x-www-form-urlencoded" })
      ],
      [
        "a form that sends JSON as plain text",
        () => ({ "content-type": "text/plain;charset=UTF-8" })
      ],
      [
        "a form with a file",
        () => ({ "content-type": "multipart/form-data; boundary=a" })
      ],
      [
        "a type that only mentions JSON",
        () => ({ "content-type": "text/plain; application/json" })
      ],
      ["no type", () => ({ "content-type": "" })]
    ];
    for (const [name, changes] of cases) {
      it(`refused: ${name}`, async () => {
        const headers = { ...as(OWNER), ...changes() };
        const got = await send(server, "/camp/read", headers, "{}");
        assert.equal(got.text, no("fromAnotherSite"));
        assert.equal(got.status, 403);
      });
    }

    it("refused: one that doesn't say where it is from", async () => {
      const headers = {
        ...token(server.access.signIn(OWNER)),
        "content-type": "application/json"
      };
      const got = await send(server, "/camp/read", headers, "{}");
      assert.equal(got.text, no("fromAnotherSite"));
    });

    it("is let in when its JSON names its letters too", async () => {
      const type = { "content-type": "application/json; charset=utf-8" };
      const headers = { ...as(OWNER), ...type };
      const got = await send(server, "/camp/read", headers, '{"what":"camp"}');
      assert.match(got.text, /^\{"answer":/);
    });

    it("no answer lets another site read it or ask first", async () => {
      const elsewhere = { ...as(OWNER), origin: "https://elsewhere.example" };
      const got = await send(server, "/me", elsewhere);
      assert.equal(got.headers.get("access-control-allow-origin"), null);
      const ask = await fetch(`${server.url}/camp/read`, {
        method: "OPTIONS",
        headers: elsewhere
      });
      assert.equal(ask.status, 405);
      assert.equal(ask.headers.get("access-control-allow-origin"), null);
    });
  });
});

describe("every address asks for a sign-in first", () => {
  for (const basePath of ["/", "/try"]) {
    it(`living at ${basePath}`, async () => {
      const server = await startLocal({ minutes: 2, basePath });
      try {
        const addresses = [
          "/",
          "/index.html",
          "/v/0123456789ab/app.js",
          "/v/0123456789ab/app.css",
          "/v/0123456789ab/core-worker.js",
          "/v/0123456789ab/engine.wasm",
          "/v/0123456789ab/files/inter-latin-400-normal.woff2",
          "/app/",
          "/camp/read",
          "/camp/save",
          "/week",
          "/me",
          "/people",
          "/records/read",
          "/records/save",
          "/nowhere",
          "/week/",
          "/robots.txt",
          "/try",
          "/try/",
          "/try/v/0123456789ab/app.js",
          "/try/v/0123456789ab/engine.wasm",
          "/try/camp/read",
          "/try/camp/save",
          "/try/week",
          "/try/me",
          "/try/people",
          "/try/records/read",
          "/try/records/save",
          "/tryout",
          "/try/../me",
          "//me",
          "/%6de",
          "/try%2Fme",
          "/cdn-cgi/access/certs"
        ];
        for (const address of addresses) {
          for (const method of ["GET", "POST", "PUT", "DELETE", "OPTIONS"]) {
            const response = await fetch(`${server.url}${address}`, { method });
            const text = await response.text();
            assert.equal(text, no("signInNeeded"), `${method} ${address}`);
            assert.equal(response.status, 403);
          }
        }
        const base = basePath === "/" ? "" : basePath;
        const me = await send(server, `${base}/me`, server.headers);
        assert.equal(me.status, 200);
        const outside = await send(
          server,
          basePath === "/" ? "/try/me" : "/me",
          server.headers
        );
        assert.equal(outside.status, 404);
      } finally {
        await server.stop();
      }
    });
  }
});

describe("missing or wrong settings let nobody in", () => {
  const cases: [string, Record<string, string | undefined>][] = [
    ["no team", { ACCESS_TEAM_DOMAIN: undefined }],
    [
      "a team that isn't Cloudflare's",
      {
        ACCESS_TEAM_DOMAIN: "https://made-up-camp.cloudflareaccess.com.example"
      }
    ],
    [
      "a team without https",
      { ACCESS_TEAM_DOMAIN: "http://made-up-camp.cloudflareaccess.com" }
    ],
    ["no audience", { ACCESS_AUD: undefined }],
    ["an audience cut short", { ACCESS_AUD: "a1a1" }],
    ["no owner", { OWNER_EMAIL: undefined }],
    ["everyone as owner", { OWNER_EMAIL: "everyone" }],
    ["a whole domain as owner", { OWNER_EMAIL: "*@camp.example" }],
    ["two owners", { OWNER_EMAIL: `${OWNER},${ADMIN}` }]
  ];
  for (const [name, settings] of cases) {
    it(name, async () => {
      const server = await startLocal({ minutes: 2, settings });
      try {
        const got = await send(server, "/me", server.headers);
        assert.equal(got.text, no("signInNotSetUp"));
        assert.equal(got.status, 503);
      } finally {
        await server.stop();
      }
    });
  }

  it("the Worker as it would be uploaded, with none set or no sign-in", async () => {
    for (const [settings, want] of [
      [
        {
          ACCESS_TEAM_DOMAIN: undefined,
          ACCESS_AUD: undefined,
          OWNER_EMAIL: undefined
        },
        no("signInNotSetUp")
      ],
      [{}, no("signInNeeded")]
    ] as const) {
      const server = await startLocal({
        minutes: 2,
        asUploaded: true,
        // Its own stand-ins' settings do nothing there: nobody is signed in for them.
        signsOwnerIn: true,
        settings
      });
      try {
        assert.equal((await send(server, "/me", {})).text, want);
      } finally {
        await server.stop();
      }
    }
  });
});
