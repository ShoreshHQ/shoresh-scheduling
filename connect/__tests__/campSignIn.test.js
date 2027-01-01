/**
 * @jest-environment <rootDir>/connect/__tests__/data/nodeEnvironment.js
 */
/**
 * Signing in to a camp's online Shoresh through Cloudflare Access (docs/conversion/
 * connector-online.md, decision 2), against a stand-in Access and stand-in credential tools: no
 * test reaches a real browser, credential store or web address.
 */
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const mockArguments = [];
jest.mock("child_process", () => {
  const real = jest.requireActual("child_process");
  return {
    ...real,
    // Only the stand-in tools, run by this Node: a mistake can't reach the real ones.
    execFile: (file, args, ...rest) => {
      mockArguments.push([file, ...args].join(" "));
      if (file !== process.execPath)
        throw new Error(`A test tried to start ${file}`);
      return real.execFile(file, args, ...rest);
    }
  };
});
// Jest gives a test a copy of process.env, so the home and temporary folders are set here.
let mockHome = null;
jest.mock("os", () => {
  const real = jest.requireActual("os");
  return {
    ...real,
    homedir: () => mockHome ?? real.homedir(),
    tmpdir: () => mockHome ?? real.tmpdir()
  };
});
const { execFile } = require("child_process");
const { campSignIn, sharedFolder } = require("../places/online/sign-in");
const { credentialStore } = require("../places/online/credential-store");
const { openBrowser } = require("../places/online/browser");
const { inTurn, NO_TURN, NO_FOLDER } = require("../places/online/turns");
const { standInAccess, TEAM } = require("./data/standInAccess");

const MINUTE = 60 * 1000;
const TOOL = path.join(__dirname, "data", "credentialTool.js");
const SYSTEMS = ["darwin", "win32", "linux"];
const NAMES =
  "Your AI can read what's in Shoresh, campers' names included. What it reads goes to the AI company you chose.";

let home, tools, folder, access, clock, printed, written;
beforeEach(async () => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "camp-sign-in-"));
  tools = fs.mkdtempSync(path.join(os.tmpdir(), "stand-in-tools-"));
  folder = path.join(home, "camp-scheduling");
  mockHome = home;
  mockArguments.length = 0;
  clock = Date.now();
  access = await standInAccess();
  printed = [];
  written = []; // every file written, wherever it is
  for (const write of ["writeFileSync", "appendFileSync", "writeFile"]) {
    const real = fs[write];
    jest.spyOn(fs, write).mockImplementation((file, text, ...rest) => {
      written.push(`${file} ${text}`);
      return real(file, text, ...rest);
    });
  }
  for (const stream of [process.stdout, process.stderr])
    jest.spyOn(stream, "write").mockImplementation((text) => {
      printed.push(String(text));
      return true;
    });
  for (const say of ["log", "info", "warn", "error", "debug"])
    jest
      .spyOn(console, say)
      .mockImplementation((...words) => printed.push(words.join(" ")));
});
afterEach(async () => {
  jest.restoreAllMocks();
  await access.close();
  mockHome = null;
  for (const made of [home, tools])
    fs.rmSync(made, { recursive: true, force: true });
});

const storeOn = (platform) =>
  credentialStore({
    platform,
    tool: [process.execPath, TOOL, platform, tools]
  });
/** One AI app's copy of the connector. */
const app = (more = {}) =>
  campSignIn({
    address: access.address,
    store: storeOn("linux"),
    openBrowser: access.browse,
    folder,
    fetch: access.fetch,
    now: () => clock,
    limit: 10 * 1000,
    ...more
  });
const keptNow = () =>
  fs.existsSync(path.join(tools, "kept.json"))
    ? Object.values(
        JSON.parse(fs.readFileSync(path.join(tools, "kept.json"), "utf8"))
      ).map((secret) =>
        Buffer.from(secret.replace("camp1.", ""), "base64url").toString()
      )
    : [];
const misbehave = (mode) => fs.writeFileSync(path.join(tools, "mode"), mode);
/** Changes what the store keeps, as something else on the computer could. */
const changeKept = (change) => {
  const file = path.join(tools, "kept.json");
  const all = JSON.parse(fs.readFileSync(file, "utf8"));
  for (const key of Object.keys(all))
    all[key] = `camp1.${Buffer.from(
      JSON.stringify({ ...JSON.parse(keptNow()[0]), ...change })
    ).toString("base64url")}`;
  fs.writeFileSync(file, JSON.stringify(all));
};
/** What each request to Access carried, by its form's field: a token's place in `access.issued`. */
const spent = (at, field) =>
  askedOf(at)
    .map((r) => new URLSearchParams(r.body).get(field))
    .filter(Boolean)
    .map((token) => access.issued.indexOf(token));
const askedOf = (at) => access.requests.filter((r) => r.url.pathname === at);

/** A token as it could be spelled. */
const forms = (token) => [
  token,
  encodeURIComponent(token),
  token.replace("oauth:", ""),
  // Inside longer text, base64 spells it one of three ways, by where it starts.
  ...[0, 1, 2].flatMap((before) => {
    const text = Buffer.from("\0".repeat(before) + token);
    return ["base64", "base64url"].map((way) =>
      text.toString(way).replace(/=+$/, "").slice(4, -4)
    );
  }),
  Buffer.from(token).toString("hex")
];

describe("signing in", () => {
  it.each(SYSTEMS)(
    "signsInOnceAndAsksAsThePerson: with %s's store, one page in the browser, then the camp answers",
    async (platform) => {
      const one = app({ store: storeOn(platform) });
      expect(await one.ask("/read")).toMatchObject({
        ok: false,
        reason: "signed-out"
      });
      expect(await one.signIn()).toEqual({
        ok: true,
        text: "You're signed in to your camp's Shoresh."
      });
      expect(await one.ask("/read")).toEqual({
        ok: true,
        status: 200,
        body: '{"asked":"/read"}'
      });
      // Kept: the app closed and opened again, and another app, need no page.
      const other = app({ store: storeOn(platform) });
      expect((await other.ask("/read")).status).toBe(200);
      expect((await other.signIn()).ok).toBe(true);
      expect(access.pages).toBe(1);
      expect(access.renewals).toBe(0);
    }
  );

  it("proofIsSent: the page gets a state and a challenge, and the code is spent with the verifier it was made from", async () => {
    await app().signIn();
    const [page] = askedOf("/oauth/authorization");
    const [spent] = askedOf("/oauth/token");
    const asked = Object.fromEntries(page.url.searchParams);
    const { code_verifier: verifier } = Object.fromEntries(
      new URLSearchParams(spent.body)
    );
    expect(asked.state.length).toBeGreaterThanOrEqual(43);
    expect(verifier.length).toBeGreaterThanOrEqual(43);
    expect(asked.code_challenge).toBe(
      require("crypto")
        .createHash("sha256")
        .update(verifier)
        .digest("base64url")
    );
    // Cloudflare misreads any other first character.
    expect(asked.code_challenge).toMatch(/^[A-Za-z0-9]/);
    expect(page.url.href).not.toContain(verifier);
  });

  it("everyRequestNamesTheProgram", async () => {
    const one = app();
    await one.signIn();
    await one.ask("/read", {
      headers: { "user-agent": "", Authorization: "x" }
    });
    clock += 16 * MINUTE;
    await one.ask("/read");
    await one.disconnect();
    // All but the stand-in browser's own.
    const ours = access.requests.filter(
      (r) => r.url.pathname !== "/oauth/authorization"
    );
    expect(ours.length).toBeGreaterThanOrEqual(8);
    for (const { url, headers } of ours)
      expect([url.pathname, headers["user-agent"]]).toEqual([
        url.pathname,
        expect.stringMatching(/^Camp-Scheduling-Connector\//)
      ]);
  });

  it("onlyThisComputerCanAnswer: it listens on 127.0.0.1 alone, and stops once answered", async () => {
    const heard = [];
    const listen = http.Server.prototype.listen;
    jest.spyOn(http.Server.prototype, "listen").mockImplementation(function (
      ...args
    ) {
      this.on("listening", () => heard.push([this, this.address().address]));
      return listen.apply(this, args);
    });
    await app().signIn();
    expect(heard.map(([, at]) => at)).toEqual(["127.0.0.1"]);
    expect(heard[0][0].listening).toBe(false);
  });

  it("onlyTheRightAnswerIsHeard: a wrong or missing state, another host's name or another page is turned away, and the wait goes on", async () => {
    const turnedAway = [];
    const { ok } = await app({
      openBrowser: async (page) => {
        const said = await access.fetch(page, { redirect: "manual" });
        const back = said.headers.get("location");
        const right = new URL(back).searchParams.get("state");
        for (const wrong of [
          back.replace(right, "x".repeat(right.length)),
          back.replace(`state=${right}`, ""),
          `${back}&state=${right}`,
          back.replace("/answer", "/other"),
          back.replace("/answer", "//")
        ])
          turnedAway.push((await fetch(wrong)).status);
        turnedAway.push((await fetch(back, { method: "POST" })).status);
        turnedAway.push(
          await new Promise((resolve) => {
            http.get(back, { headers: { Host: "evil.example" } }, (r) => {
              r.resume();
              resolve(r.statusCode);
            });
          })
        );
        expect(askedOf("/oauth/token")).toHaveLength(0);
        access.visit(back);
        return true;
      }
    }).signIn();
    expect(turnedAway).toEqual([404, 404, 404, 404, 404, 404, 404]);
    expect(ok).toBe(true);
  });

  it("thePageAfterwards: says campers' names are read, and holds no code or token", async () => {
    await app().signIn();
    await app().disconnect();
    access.letIn = false;
    await app().signIn();
    expect(await access.pagesLeft()).toHaveLength(2);
    const [good, bad] = access.left;
    expect(good).toContain(NAMES);
    expect(bad).toContain("ask the person who runs Shoresh at your camp");
    const page = askedOf("/oauth/token").map((r) =>
      new URLSearchParams(r.body).get("code")
    );
    for (const secret of [...access.issued, ...page.filter(Boolean)])
      for (const html of access.left) expect(html).not.toContain(secret);
    expect(good + bad).not.toMatch(/<script|<a |<img|http/i);
  });

  it.each([
    "https://camp.example/connector",
    "https://ai.camp.example",
    "https://camp.example/connector/"
  ])(
    "aWholeAddress: %s works, and nothing outside it is asked as the person",
    async (address) => {
      await access.close();
      access = await standInAccess(address);
      const one = app();
      expect((await one.signIn()).ok).toBe(true);
      const base = new URL(address).pathname.replace(/\/$/, "");
      expect((await one.ask("/me")).body).toBe(`{"asked":"${base}/me"}`);
      const before = access.requests.length;
      for (const out of ["@evil.example/", ".evil.example/", "evil"])
        expect((await one.ask(out)).reason).toMatch(/elsewhere|unexpected/);
      if (base) expect((await one.ask("/../admin")).reason).toBe("elsewhere");
      expect(access.requests).toHaveLength(before);
    }
  );

  it("twoAppsAtOnce: started together, they open one page", async () => {
    const said = await Promise.all([app().signIn(), app().signIn()]);
    expect(said.map((s) => s.ok)).toEqual([true, true]);
    expect(access.pages).toBe(1);
  });
});

describe("staying signed in", () => {
  it("renewsQuietly: past 15 minutes, and again with the new renewal token", async () => {
    const one = app();
    await one.signIn();
    for (const renewals of [1, 2]) {
      clock += 16 * MINUTE;
      expect((await one.ask("/read")).status).toBe(200);
      expect(access.renewals).toBe(renewals);
    }
    expect(access.pages).toBe(1);
  });

  it("twoRenewingAtOnceSpendOne", async () => {
    const apps = [app(), app(), app()];
    await apps[0].signIn();
    for (const one of apps) await one.ask("/read");
    clock += 16 * MINUTE;
    const said = await Promise.all(
      apps.flatMap((one) => [one.ask("/read"), one.ask("/read")])
    );
    expect(said.map((s) => s.status)).toEqual([200, 200, 200, 200, 200, 200]);
    expect(access.renewals).toBe(1);
  });

  it("aClockSetBackRenews: a token from the future isn't trusted", async () => {
    const one = app();
    await one.signIn();
    clock -= 60 * MINUTE;
    expect((await one.ask("/read")).status).toBe(200);
    expect(access.renewals).toBe(1);
  });

  it("takenAway: after the person leaves the People list, one plain sentence, a few requests and nothing kept", async () => {
    const one = app();
    await one.signIn();
    access.letIn = false;
    const before = access.requests.length;
    const said = await one.ask("/read");
    expect(said).toEqual({
      ok: false,
      reason: "ended",
      text: "You're no longer signed in to your camp's Shoresh: sign in again, and if it doesn't let you in, ask the person who runs Shoresh at your camp."
    });
    expect(access.requests.length - before).toBeLessThanOrEqual(3);
    expect(keptNow()).toEqual([]);
    const after = access.requests.length;
    expect((await one.ask("/read")).ok).toBe(false);
    expect(access.requests).toHaveLength(after);
  });

  it("theCampRefusesEveryToken: it stops, forgets the sign-in, and signing in opens the page", async () => {
    const one = app();
    await one.signIn();
    access.works = false;
    const before = access.requests.length;
    expect((await one.ask("/read")).reason).toBe("ended");
    expect(access.requests.length - before).toBeLessThanOrEqual(5);
    expect(keptNow()).toEqual([]);
    access.works = true;
    expect((await one.signIn()).ok).toBe(true);
    expect(access.pages).toBe(2);
  });

  it("storeAndServerDisagree: a renewal already spent means signing in again, even if the store won't let go of it", async () => {
    const one = app();
    await one.signIn();
    access.endAllTokens();
    clock += 16 * MINUTE;
    misbehave("stuck");
    expect((await one.ask("/read")).reason).toBe("ended");
    expect(access.renewals).toBe(1);
    expect((await one.signIn()).ok).toBe(true);
    expect([access.pages, access.renewals]).toEqual([2, 1]);
    expect((await one.ask("/read")).status).toBe(200);
  });

  it("noAnswerKeepsTheSignIn: a renewal Access couldn't answer, or a firewall's page, loses nothing", async () => {
    const one = app();
    await one.signIn();
    clock += 16 * MINUTE;
    for (const status of [503, 403]) {
      access.change["/oauth/token"] = { status, headers: {}, body: "<html>" };
      expect((await one.ask("/read")).reason).toBe("no-answer");
      expect((await one.signIn()).reason).toBe("no-answer");
    }
    delete access.change["/oauth/token"];
    expect((await one.ask("/read")).status).toBe(200);
    expect(access.pages).toBe(1);
  });

  it.each(["locked", "forgets", "missing"])(
    "noStore (%s): the sign-in is in memory only, renews there, and says so",
    async (mode) => {
      if (mode !== "missing") misbehave(mode);
      const store =
        mode === "missing"
          ? credentialStore({ platform: "plan9" })
          : storeOn("linux");
      const one = app({ store });
      const said = await one.signIn();
      expect(said.ok).toBe(true);
      expect(said.text).toMatch(/until your AI app closes/);
      expect(keptNow()).toEqual([]);
      clock += 16 * MINUTE;
      expect((await one.ask("/read")).status).toBe(200);
      expect((await app({ store }).ask("/read")).reason).toBe(
        mode === "locked" ? "locked" : "signed-out"
      );
    }
  );

  it("lockedWhileRenewing: the replaced renewal token, still in the store, is never sent again", async () => {
    const real = access.fetch;
    const one = app({
      fetch: async (url, options) => {
        const said = await real(url, options);
        if (url.endsWith("/oauth/token")) misbehave("locked");
        return said;
      }
    });
    await app().signIn();
    clock += 16 * MINUTE;
    expect((await one.ask("/read")).status).toBe(200);
    misbehave("");
    clock += 16 * MINUTE;
    expect((await one.ask("/read")).status).toBe(200);
    expect(spent("/oauth/token", "refresh_token")).toEqual([1, 3]);
  });

  it("theNewestPersonWins: a sign-in the store wouldn't take is used before the older one it still holds", async () => {
    await app().signIn();
    misbehave("locked");
    clock += MINUTE;
    const two = app();
    expect((await two.signIn()).ok).toBe(true);
    misbehave("");
    clock += 16 * MINUTE;
    expect((await two.ask("/read")).status).toBe(200);
    expect(spent("/oauth/token", "refresh_token")).toEqual([3]);
  });

  it("theNewestPersonWins: a later sign-in in another app is used before our own, which is ended", async () => {
    misbehave("locked");
    const one = app();
    await one.signIn();
    misbehave("");
    clock += MINUTE;
    await app().signIn();
    clock += 16 * MINUTE;
    expect((await one.ask("/read")).status).toBe(200);
    expect(spent("/oauth/token", "refresh_token")).toEqual([3]);
    expect(spent("/oauth/revoke", "token")).toEqual([1]);
  });

  it.each([
    ["for another address", { token: "https://evil.example/token" }],
    ["to end it elsewhere", { revoke: "https://evil.example/revoke" }],
    ["for another camp", { camp: "https://other.example" }]
  ])("notOurs: a kept sign-in %s is nothing", async (what, change) => {
    await app().signIn();
    changeKept({ ...change, until: 0 });
    const before = access.requests.length;
    expect((await app().ask("/read")).reason).toBe("signed-out");
    expect(access.requests).toHaveLength(before);
  });

  it("aRenewalNamesTheCamp: the token asked for is for this camp alone (RFC 8707)", async () => {
    const one = app();
    await one.signIn();
    clock += 16 * MINUTE;
    await one.ask("/read");
    const forms = askedOf("/oauth/token").map((r) =>
      new URLSearchParams(r.body).get("resource")
    );
    expect(forms).toEqual(["https://camp.example", "https://camp.example"]);
  });

  it("tooMuch: an answer longer than an AI can be given is not read to its end", async () => {
    const one = app({ most: 50 });
    await one.signIn();
    access.change["/read"] = { status: 200, headers: {}, body: "x".repeat(50) };
    expect((await one.ask("/read")).ok).toBe(true);
    access.change["/read"].body += "x";
    expect(await one.ask("/read")).toMatchObject({
      ok: false,
      reason: "too-much"
    });
  });

  it("aTurnOutlastsItsWork: the longest renewal, every step as slow as it may be, ends within its turn", async () => {
    const kept = {}; // a store whose every call is counted, and may take `longest`
    const calls = [];
    let mode = "locked";
    const store = {
      longest: 100 * 1000,
      async read(key) {
        calls.push("read");
        if (mode === "locked") return { state: "failed" };
        return kept[key]
          ? { state: "found", value: kept[key] }
          : { state: "none" };
      },
      async write(key, value) {
        calls.push("write");
        if (mode !== "locked") kept[key] = value;
        // It says no, and meanwhile somebody disconnects.
        if (mode === "worst")
          fs.writeFileSync(path.join(folder, `${key}.signed-out`), "gone");
        return mode === "works";
      },
      async remove() {
        calls.push("remove");
        return true;
      }
    };
    const timeout = 9000;
    const one = app({ store, timeout });
    await one.signIn(); // in memory only
    mode = "works";
    clock += MINUTE;
    await app({ store }).signIn(); // a later one, which `one` finds
    mode = "worst";
    clock += 16 * MINUTE;
    calls.length = 0;
    written.length = 0;
    const before = access.requests.length;
    expect((await one.ask("/read")).reason).toBe("signed-out");
    const requests = access.requests.length - before;
    const until = Number(/\.(\d{13})\./.exec(written[0])[1]);
    expect(until - Date.now()).toBeGreaterThan(
      calls.length * store.longest + requests * timeout
    );
    // Those really were the longest way: every step of it.
    expect([requests, ...calls]).toEqual([
      ...[3, "read", "read", "write", "write", "remove", "read", "remove"]
    ]);
  });
});

/**
 * A renewal asked for and not yet answered, its turn over though its work isn't (the computer
 * slept): `answer` gives it two new tokens, and `late` is what the ask then says.
 */
async function renewalHeld(one) {
  let give;
  const asked = new Promise((arrived) => {
    access.change["/oauth/token"] = () => {
      delete access.change["/oauth/token"];
      arrived();
      return new Promise((resolve) => {
        give = resolve;
      });
    };
  });
  const late = one.ask("/read");
  await asked;
  endTurns();
  return {
    late,
    answer() {
      access.issued.push("oauth:late", "oauth:late-renewal");
      give({
        status: 200,
        headers: {},
        body: JSON.stringify({
          access_token: "oauth:late",
          refresh_token: "oauth:late-renewal",
          token_type: "bearer",
          expires_in: 900
        })
      });
    }
  };
}
const endTurns = () => {
  for (const file of fs.readdirSync(folder))
    if (file.endsWith(".turn")) fs.rmSync(path.join(folder, file));
};

describe("Disconnect", () => {
  it("removesIt: from the store, at Access, and for the other AI app at its next request", async () => {
    const [one, other] = [app(), app()];
    await one.signIn();
    await other.ask("/read");
    const before = askedOf("/read").length;
    expect(await one.disconnect()).toEqual({
      ok: true,
      text: "Your AI is disconnected from your camp's Shoresh on this computer."
    });
    expect(keptNow()).toEqual([]);
    expect(askedOf("/oauth/revoke")).toHaveLength(1);
    for (const each of [one, other])
      expect((await each.ask("/read")).reason).toBe("signed-out");
    expect(askedOf("/read")).toHaveLength(before);
    expect((await one.disconnect()).ok).toBe(true); // again: nothing to remove
  });

  it.each(["locked", "dismissed"])(
    "saysWhenItCouldNot: a store that is %s still holds it",
    async (mode) => {
      const one = app();
      await one.signIn();
      misbehave(mode);
      expect((await one.disconnect()).reason).toBe("not-removed");
      expect(keptNow()).toHaveLength(1);
    }
  );

  it("theLastingTokenIsEnded: what Access is told to end is the renewal token, not the short one", async () => {
    const one = app();
    await one.signIn();
    await one.disconnect();
    expect(spent("/oauth/revoke", "token")).toEqual([1]);
  });

  it("notConfirmed: when Access doesn't say it is over, that is said, and the next Disconnect asks again", async () => {
    const one = app();
    await one.signIn();
    access.change["/oauth/revoke"] = { status: 503, headers: {}, body: "" };
    const said = await one.disconnect();
    expect(said.reason).toBe("not-revoked");
    // Only this program remembers it: after the app closes, Disconnect can't ask again.
    expect(said.text).toMatch(
      /press Disconnect again before you close your AI app/
    );
    expect(keptNow()).toEqual([]);
    delete access.change["/oauth/revoke"];
    expect((await one.disconnect()).ok).toBe(true);
    expect(spent("/oauth/revoke", "token")).toEqual([1, 1]);
  });

  it("beatsALateRenewal: one that finishes after its turn ran out, a Disconnect done meanwhile, is taken out and ended", async () => {
    const [one, other] = [app(), app()];
    await one.signIn();
    clock += 16 * MINUTE;
    const { late, answer } = await renewalHeld(one);
    expect((await other.disconnect()).ok).toBe(true);
    answer();
    expect((await late).reason).toBe("signed-out");
    expect(keptNow()).toEqual([]);
    expect(spent("/oauth/revoke", "token")).toEqual([1, 3]);
  });

  it("aLaterSignInStays: a renewal that finishes after its turn ran out doesn't replace a sign-in made meanwhile", async () => {
    const one = app();
    await one.signIn();
    clock += 16 * MINUTE;
    const { late, answer } = await renewalHeld(one);
    // Something else on the computer took the entry, and the person signed in again in another app.
    fs.rmSync(path.join(tools, "kept.json"));
    clock += MINUTE;
    expect((await app().signIn()).ok).toBe(true);
    clock += 16 * MINUTE;
    answer();
    expect((await late).status).toBe(200);
    // Theirs is kept, and renewed since its time was up; ours is ended.
    expect(spent("/oauth/token", "refresh_token")).toEqual([1, 3]);
    expect(spent("/oauth/revoke", "token")).toEqual([5]);
    expect(JSON.parse(keptNow()[0]).refresh).toBe(access.issued[7]);
  });

  it("beatsALateRenewal: a Disconnect done while the renewal was being saved is not undone by it", async () => {
    const other = app();
    await other.signIn();
    clock += 16 * MINUTE;
    const store = storeOn("linux");
    const third = app();
    const said = await app({
      store: {
        ...store,
        async write(...args) {
          endTurns();
          expect((await other.disconnect()).ok).toBe(true);
          const done = await store.write(...args);
          // A third app reads it before it is taken out again.
          expect((await third.ask("/read")).status).toBe(200);
          return done;
        }
      }
    }).ask("/read");
    expect(said.reason).toBe("signed-out");
    expect(keptNow()).toEqual([]);
    expect(spent("/oauth/revoke", "token")).toEqual([1, 3]);
    const before = askedOf("/read").length;
    expect((await third.ask("/read")).reason).toBe("signed-out");
    expect(askedOf("/read")).toHaveLength(before);
  });

  it.each([
    ["before it asks", false],
    ["while it waits for its turn", true]
  ])(
    "endsWhatOnlyItHas: a sign-in kept in memory alone, disconnected in another app %s, is ended",
    async (when, waiting) => {
      misbehave("locked");
      const one = app();
      await one.signIn();
      misbehave("");
      if (!waiting) {
        expect((await app().disconnect()).ok).toBe(true);
        expect((await one.ask("/read")).reason).toBe("signed-out");
      } else {
        clock += 16 * MINUTE;
        const name = require("crypto")
          .createHash("sha256")
          .update(access.address)
          .digest("hex")
          .slice(0, 32);
        let asking, leaving;
        await inTurn(folder, name, { hold: MINUTE, wait: 0 }, () => {
          asking = one.ask("/read");
          leaving = app().disconnect();
        });
        expect((await asking).reason).toBe("signed-out");
        expect((await leaving).ok).toBe(true);
      }
      expect(spent("/oauth/revoke", "token")).toEqual([1]);
    }
  );

  it("theSearchItself: finds a token in every spelling it looks for, wherever it starts", () => {
    const token = `oauth:renewal-${"made up ".repeat(4)}`;
    for (const before of ["", "a", "ab", "abc"])
      for (const way of ["base64", "base64url", "hex"]) {
        const text = Buffer.from(`${before}${token}"}`).toString(way);
        expect([
          before,
          way,
          forms(token).some((f) => text.includes(f))
        ]).toEqual([before, way, true]);
      }
  });

  it("withNoTurn: where turns can't be had nobody is signed in, but a sign-in is still taken away", async () => {
    const one = app();
    await one.signIn();
    fs.rmSync(folder, { recursive: true });
    fs.writeFileSync(folder, "not a folder");
    expect((await one.disconnect()).ok).toBe(true);
    expect(keptNow()).toEqual([]);
    expect((await one.signIn()).reason).toBe("no-folder");
    expect(access.pages).toBe(1);
  });

  it("whileThePageIsOpen: finishing the page afterwards doesn't sign in again", async () => {
    const said = await app({
      openBrowser: async (page) => {
        await app().disconnect();
        return access.browse(page);
      }
    }).signIn();
    expect(said.reason).toBe("signed-out");
    expect(keptNow()).toEqual([]);
    // Its tokens were given all the same, so they are ended.
    expect(spent("/oauth/revoke", "token")).toEqual([1]);
  });
});

describe("what is refused, each in its own sentence", () => {
  it.each([
    "http://camp.example",
    "camp.example",
    "https://user:pass@camp.example",
    "https://camp.example?x=1",
    "https://camp.example/#x",
    "file:///etc/passwd",
    "",
    undefined
  ])("notAnAddress: %s", async (address) => {
    const one = app({ address });
    for (const said of [
      await one.signIn(),
      await one.ask("/read"),
      await one.disconnect()
    ])
      expect(said.reason).toBe("address");
    expect(access.requests).toHaveLength(0);
  });

  const evil = "https://evil.example";
  const ABOUT_CAMP = "/.well-known/cloudflare-access-protected-resource/";
  const to = (at) => ({ status: 302, headers: { Location: at }, body: "" });
  const pointing = (at) => ({
    status: 401,
    headers: { "WWW-Authenticate": `Bearer resource_metadata="${at}"` },
    body: ""
  });
  it.each([
    ["the camp sends us to another host", { "/": to(evil) }],
    ["its page is at another host", { "/": pointing(`${evil}/x`) }],
    ["its page is at Access, not the camp", { "/": pointing(`${TEAM}/x`) }],
    ["its page isn't https", { "/": pointing("http://camp.example/x") }],
    ["its page sends us on", { [ABOUT_CAMP]: to(evil) }],
    ["the camp is another", {}, { campAbout: { resource: evil } }],
    [
      "the camp is a longer name",
      {},
      { campAbout: { resource: "https://camp.example.evil.example" } }
    ],
    [
      "it is for another folder",
      {},
      { campAbout: { resource: "https://camp.example/other" } }
    ],
    [
      "its sign-in is elsewhere",
      {},
      { campAbout: { authorization_servers: [evil] } }
    ],
    [
      "its sign-in only looks like Cloudflare's",
      {},
      {
        campAbout: {
          authorization_servers: ["https://x.cloudflareaccess.com.evil.example"]
        }
      }
    ],
    ["the sign-in says it is another", {}, { about: { issuer: evil } }],
    ...[TEAM.replace("https://", ""), TEAM.replace("https", "http")].map(
      (at) => [
        `its sign-in is given without https: ${at}`,
        {},
        { campAbout: { authorization_servers: [at] } }
      ]
    ),
    ...[
      TEAM.replace("https", "http"),
      "another-team.cloudflareaccess.com",
      "evil.example"
    ].map((issuer) => [
      `the sign-in calls itself ${issuer}`,
      {},
      { about: { issuer } }
    ]),
    ...["authorization", "token", "registration", "revocation"].flatMap(
      (which) =>
        [
          `${evil}/x`,
          "https://another-team.cloudflareaccess.com/x",
          `${TEAM.replace("https", "http")}/x`
        ].map((at) => [
          `its ${which} address is ${at}`,
          {},
          { about: { [`${which}_endpoint`]: at } }
        ])
    ),
    ["registering sends us on", { "/oauth/registration": to(evil) }],
    ["the token's address sends us on", { "/oauth/token": to(evil) }],
    [
      "the token would break a header",
      {
        "/oauth/token": {
          status: 200,
          headers: {},
          body: '{"access_token":"oauth:a\\nb","token_type":"bearer"}'
        }
      }
    ]
  ])("somewhereUnexpected: %s", async (what, change, more = {}) => {
    Object.assign(access.change, change);
    Object.assign(access, more);
    const browse = jest.fn(access.browse);
    const said = await app({ openBrowser: browse }).signIn();
    expect(said.reason).toBe("elsewhere");
    expect(keptNow()).toEqual([]);
    if (!what.includes("the token")) expect(browse).not.toHaveBeenCalled();
  });

  it("aBareNameOnlyFromCloudflare: a camp that signs people in at its own address must give it whole", async () => {
    const at = (which) => `https://camp.example/oauth/${which}`;
    const about = {
      authorization_endpoint: at("authorization"),
      token_endpoint: at("token"),
      registration_endpoint: at("registration"),
      revocation_endpoint: at("revoke")
    };
    access.campAbout = { authorization_servers: ["https://camp.example"] };
    access.about = { ...about, issuer: "camp.example" };
    expect((await app().signIn()).reason).toBe("elsewhere");
    access.about = { ...about, issuer: "https://camp.example" };
    expect((await app().signIn()).ok).toBe(true);
  });

  it("anotherServersAnswer: an answer that names another sign-in server is refused (RFC 9207)", async () => {
    const said = await app({
      openBrowser: async (page) => {
        const r = await access.fetch(page, { redirect: "manual" });
        access.visit(`${r.headers.get("location")}&iss=${evil}`);
        return true;
      }
    }).signIn();
    expect(said.reason).toBe("elsewhere");
    expect(askedOf("/oauth/token")).toHaveLength(0);
  });

  it.each([
    ["two codes", {}, "&code=another", "refused"],
    ["the right server's name twice", {}, "&iss=NAME&iss=NAME", "refused"],
    [
      "no name, though the server promised one",
      { promised: true },
      "",
      "elsewhere"
    ],
    ["the promised name", { promised: true }, "&iss=NAME", undefined]
  ])(
    "oneOfEach: an answer with %s",
    async (what, { promised }, more, reason) => {
      if (promised)
        access.about = { authorization_response_iss_parameter_supported: true };
      const name = new URL(TEAM).host;
      const said = await app({
        openBrowser: async (page) => {
          const r = await access.fetch(page, { redirect: "manual" });
          access.visit(
            r.headers.get("location") + more.replaceAll("NAME", name)
          );
          return true;
        }
      }).signIn();
      expect(said.reason).toBe(reason);
      expect(askedOf("/oauth/token")).toHaveLength(reason ? 0 : 1);
    }
  );

  it("tooLongAnswer: a page about signing in that never ends is not believed", async () => {
    access.about = { more: "x".repeat(64 * 1024) };
    expect((await app().signIn()).reason).toBe("elsewhere");
  });

  it("eachFailureHasItsOwnPlainSentence", async () => {
    const answerWith = (error) => async (page) => {
      const back = new URL(new URL(page).searchParams.get("redirect_uri"));
      back.searchParams.set("error", error);
      back.searchParams.set("state", new URL(page).searchParams.get("state"));
      access.visit(back.href);
      return true;
    };
    const cut = (code) => async () => {
      throw Object.assign(new TypeError("fetch failed"), { cause: { code } });
    };
    const root = (change) => () => {
      access.change["/"] = change;
    };
    const cases = [
      ["not-on", {}, root(to(`${TEAM}/cdn-cgi/access/login`))],
      ["not-on", {}, root({ status: 200, headers: {}, body: "" })],
      [
        "not-on",
        {},
        () => (access.about = { registration_endpoint: undefined })
      ],
      [
        "not-on",
        {},
        () => (access.about = { code_challenge_methods_supported: ["plain"] })
      ],
      ["no-answer", { fetch: cut("ECONNREFUSED") }],
      ["no-answer", {}, root({ status: 502, headers: {}, body: "" })],
      [
        "no-answer",
        { timeout: 50 },
        () => (access.change["/"] = () => new Promise(() => {}))
      ],
      ["closed", { openBrowser: answerWith("access_denied") }],
      ["timed-out", { openBrowser: async () => true, limit: 50 }],
      ["refused", {}, () => (access.letIn = false)],
      ["refused", { openBrowser: answerWith("invalid_request") }],
      ["clock", { fetch: cut("CERT_NOT_YET_VALID") }],
      ["clock", { fetch: cut("CERT_HAS_EXPIRED") }],
      ["no-browser", { openBrowser: async () => false }]
    ];
    const sentences = {};
    for (const [reason, more, prepare] of cases) {
      Object.assign(access, { change: {}, about: {}, letIn: true });
      prepare?.();
      const said = await app(more).signIn();
      expect([reason, said.ok, said.reason]).toEqual([reason, false, reason]);
      sentences[reason] = said.text;
      expect(said.text).toMatch(/^[A-Z][^.]*\.$/); // one sentence
      expect(said.text).not.toMatch(
        /oauth|token|cloudflare|access\b|server|port|http|certificate|\d{3}/i
      );
    }
    const said = Object.values(sentences);
    expect(said).toHaveLength(7);
    expect(new Set(said).size).toBe(7);
  });
});

describe("the token is nowhere but the store", () => {
  /** Every file under the home, by name and content. */
  const files = (dir) =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(dir, entry.name);
      return entry.isDirectory()
        ? [full, ...files(full)]
        : [full, fs.readFileSync(full, "latin1")];
    });

  it.each(SYSTEMS)(
    "searchedEverywhere: %s, through signing in, renewing, being refused and disconnecting",
    async (platform) => {
      const store = storeOn(platform);
      const one = app({ store });
      const answers = [];
      const during = [];
      const look = () => during.push(...files(home));
      answers.push(await one.signIn());
      look();
      answers.push(await one.ask("/read"));
      clock += 16 * MINUTE;
      answers.push(await one.ask("/read"));
      look();
      access.change["/oauth/token"] = (r) => ({
        status: 500,
        headers: {},
        body: r.body // an unkind server says the token back
      });
      clock += 16 * MINUTE;
      answers.push(await one.ask("/read"));
      access.change = {};
      const throwing = app({
        store,
        fetch: async (url, { headers, body }) => {
          throw new Error(`${headers.get("authorization")} ${body}`);
        }
      });
      answers.push(await throwing.ask("/read"));
      answers.push(await one.ask("/read"));
      access.letIn = false;
      answers.push(await one.ask("/read"));
      access.letIn = true;
      answers.push(await one.signIn());
      answers.push(await one.disconnect());
      look();

      const places = {
        files: [...during, ...written],
        arguments: [
          ...mockArguments,
          fs.readFileSync(path.join(tools, "arguments.txt"), "utf8")
        ],
        "what was printed": printed,
        answers: [
          ...answers.map((a) => JSON.stringify(a)),
          require("util").inspect([one, throwing], { depth: 9 })
        ],
        "web addresses": access.requests.map((r) => r.url.href),
        pages: await access.pagesLeft()
      };
      expect(access.issued.length).toBeGreaterThanOrEqual(6);
      const found = Object.entries(places).flatMap(([place, texts]) => {
        expect([
          place,
          texts.length > 0 || place === "what was printed"
        ]).toEqual([place, true]);
        return access.issued.some((token) =>
          forms(token).some((f) => texts.some((text) => text.includes(f)))
        )
          ? [place]
          : [];
      });
      expect(found).toEqual([]);
    }
  );
});

describe("the credential store", () => {
  const key = "abc123";
  it.each(SYSTEMS)("keepsReadsAndRemoves: %s", async (platform) => {
    const store = storeOn(platform);
    expect(await store.read(key)).toEqual({ state: "none" });
    expect(await store.write(key, 'one "two" ü', "camp.example")).toBe(true);
    expect(await store.write(key, "second", "camp.example")).toBe(true);
    expect(await store.read(key)).toEqual({ state: "found", value: "second" });
    expect(await store.remove(key)).toBe(true);
    expect(await store.remove(key)).toBe(true);
    expect(await store.read(key)).toEqual({ state: "none" });
    expect(await store.write(key, "x".repeat(9000), "camp.example")).toBe(
      false
    );
    misbehave("forgets");
    expect(await store.write(key, "lost", "camp.example")).toBe(false);
    misbehave("locked");
    expect(await store.read(key)).toEqual({ state: "failed" });
    expect(await store.remove(key)).toBe(false);
  });

  it.each(SYSTEMS)(
    "aCampsNameIsOnlyAName: %s, nothing in it is read as a command",
    async (platform) => {
      const name = `x" -A -w "y'); evil #`;
      expect(await storeOn(platform).write(key, "value", name)).toBe(true);
      const given = fs.readFileSync(path.join(tools, "arguments.txt"), "utf8");
      expect(given).not.toMatch(/-A |y'\)|evil #/);
    }
  );

  it("staysOnThisComputer: Windows doesn't carry it to the person's other ones", async () => {
    await storeOn("win32").write(key, "value", "camp.example");
    const given = fs.readFileSync(path.join(tools, "arguments.txt"), "utf8");
    expect(given).toContain("item.Persist = 2;"); // CRED_PERSIST_LOCAL_MACHINE
  });

  it("theSystemsOwnTool: is started by its whole path, never looked for", async () => {
    for (const [platform, tool] of [
      ["darwin", "/usr/bin/security"],
      [
        "win32",
        "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe"
      ],
      ["linux", /^\/(usr|run)\/.*\/secret-tool$/]
    ]) {
      mockArguments.length = 0;
      await expect(
        credentialStore({ platform, env: {} }).read(key)
      ).rejects.toThrow("A test tried to start");
      expect(mockArguments[0].split(/ (?=find|lookup|-NoProfile)/)[0]).toEqual(
        typeof tool === "string" ? tool : expect.stringMatching(tool)
      );
    }
  });

  it("aStoreThatIsNotThere: is absent, not empty", async () => {
    const store = credentialStore({ platform: "freebsd" });
    expect(await store.read(key)).toEqual({ state: "absent" });
    expect(await store.write(key, "x", "camp.example")).toBe(false);
    expect(await store.remove(key)).toBe(true);
  });
});

describe("the browser", () => {
  it("opensOnlyHttps, by each system's own way, with the page as one argument", async () => {
    const page = "https://camp.example/?a=1&b=2";
    for (const [platform, file] of [
      ["darwin", "/usr/bin/open"],
      ["win32", "C:\\Windows\\System32\\rundll32.exe"],
      ["linux", "xdg-open"]
    ]) {
      const run = jest.fn((f, args, options, done) => done(null));
      expect(await openBrowser(page, { run, platform, env: {} })).toBe(true);
      expect(run.mock.calls[0][0]).toBe(file);
      expect(run.mock.calls[0][1].at(-1)).toBe(page);
      run.mockImplementation((f, args, options, done) => done(new Error("no")));
      expect(await openBrowser(page, { run, platform, env: {} })).toBe(false);
      run.mockClear();
      expect(await openBrowser("file:///x", { run, platform })).toBe(false);
      expect(run).not.toHaveBeenCalled();
    }
  });
});

describe("turns", () => {
  const times = { hold: MINUTE, wait: 5000 };
  const TURNS = require.resolve("../places/online/turns");

  it("oneAtATime: work in the same turn never overlaps", async () => {
    let inside = 0;
    let most = 0;
    await Promise.all(
      Array.from({ length: 8 }, () =>
        inTurn(folder, "camp", times, async () => {
          most = Math.max(most, ++inside);
          await new Promise((r) => setTimeout(r, 5));
          inside--;
        })
      )
    );
    expect(most).toBe(1);
    expect(fs.readdirSync(folder)).toEqual([]);
  });

  it("twoTakingAtOnce: another program that took its turn between our look and ours is seen, and we step back", async () => {
    fs.mkdirSync(folder, { recursive: true });
    const theirs = path.join(
      folder,
      `camp.${Date.now() + MINUTE}.${MINUTE}.${process.pid}.bb.turn`
    );
    const write = fs.writeFileSync;
    jest.spyOn(fs, "writeFileSync").mockImplementationOnce((...args) => {
      write(theirs, "");
      setTimeout(() => fs.rmSync(theirs, { force: true }), 150);
      return write(...args);
    });
    expect(
      await inTurn(folder, "camp", times, async () => fs.existsSync(theirs))
    ).toBe(false);
  });

  it("aHolderThatCrashed: its turn is nobody's, at once", async () => {
    // Another program takes a long turn, and is killed in it.
    const child = execFile(process.execPath, [
      "-e",
      `require(${JSON.stringify(TURNS)}).inTurn(${JSON.stringify(folder)}, "camp", { hold: 600000, wait: 0 }, () => { console.log("in"); return new Promise(() => setInterval(() => {}, 1000)); })`
    ]);
    const ended = new Promise((r) => child.on("exit", r));
    try {
      await new Promise((r) => child.stdout.once("data", r));
      expect(
        await inTurn(folder, "camp", { hold: MINUTE, wait: 200 }, () => "mine")
      ).toBe(NO_TURN);
    } finally {
      child.kill("SIGKILL");
      await ended;
    }
    expect(fs.readdirSync(folder)).toHaveLength(1);
    expect(await inTurn(folder, "camp", times, () => "mine")).toBe("mine");
  });

  it.each([
    ["its time is up", -1],
    ["its time can't be right", 24 * 60 * MINUTE]
  ])(
    "aHolderThatHangs: while its program still runs, %s, so it is nobody's",
    async (why, left) => {
      fs.mkdirSync(folder, { recursive: true });
      const file = `camp.${Date.now() + left}.${MINUTE}.${process.pid}.aa.turn`;
      fs.writeFileSync(path.join(folder, file), "");
      expect(
        await inTurn(folder, "camp", { hold: MINUTE, wait: 0 }, () => "mine")
      ).toBe("mine");
    }
  );

  it("aFileThatWontGo: a turn that is over, and can't be cleared away, neither gives nor takes a turn", async () => {
    // A real turn's file, as another program that has ended its turn left it.
    await inTurn(folder, "camp", { hold: 1, wait: 0 }, () => {
      const [file] = fs.readdirSync(folder);
      fs.writeFileSync(
        path.join(folder, file.replace(/\w+\.turn$/, "aa.turn")),
        ""
      );
    });
    await new Promise((r) => setTimeout(r, 5));
    const rm = fs.rmSync;
    jest.spyOn(fs, "rmSync").mockImplementation((file, options) => {
      if (String(file).endsWith(".aa.turn"))
        throw Object.assign(new Error("EPERM"), { code: "EPERM" });
      return rm(file, options);
    });
    let inside = 0;
    let most = 0;
    const work = async () => {
      most = Math.max(most, ++inside);
      await new Promise((r) => setTimeout(r, 50));
      inside--;
    };
    const said = await Promise.all(
      [1, 2, 3].map(() => inTurn(folder, "camp", times, work))
    );
    expect([most, said]).toEqual([1, [undefined, undefined, undefined]]);
  });

  it("aFolderRefusedForAMoment: our own file isn't left behind, and the work waits for a real turn", async () => {
    fs.mkdirSync(folder, { recursive: true });
    const read = fs.readdirSync;
    let looks = 0;
    jest.spyOn(fs, "readdirSync").mockImplementation((...args) => {
      if (++looks === 2) throw new Error("EPERM");
      return read(...args);
    });
    const during = await inTurn(folder, "camp", times, () => read(folder));
    expect(during).toHaveLength(1);
    expect(read(folder)).toEqual([]);
  });

  it("noFolder: with no folder to take turns in, the work isn't done", async () => {
    fs.writeFileSync(folder, "not a folder");
    const work = jest.fn();
    expect(await inTurn(folder, "camp", times, work)).toBe(NO_FOLDER);
    expect(work).not.toHaveBeenCalled();
  });

  // Windows keeps a person's own folders to them in its own way, not by these numbers.
  (process.platform === "win32" ? it.skip : it)(
    "onlyThePersonsOwn: nobody else on the computer can look into the folder",
    async () => {
      await app().disconnect();
      expect(fs.statSync(folder).mode & 0o077).toBe(0);
      for (const file of fs.readdirSync(folder))
        expect(fs.statSync(path.join(folder, file)).mode & 0o077).toBe(0);
      const other = path.join(home, "other");
      await inTurn(other, "camp", times, () => {});
      expect(fs.statSync(other).mode & 0o077).toBe(0);
    }
  );

  it("theFolder: is the person's own, the same for every AI app", () => {
    expect(sharedFolder("darwin", {}, "/h")).toBe(
      path.join("/h", "Library", "Application Support", "camp-scheduling")
    );
    expect(sharedFolder("linux", {}, "/h")).toBe(
      path.join("/h", ".local", "state", "camp-scheduling")
    );
    expect(sharedFolder("win32", { LOCALAPPDATA: "/l" }, "/h")).toBe(
      path.join("/l", "camp-scheduling")
    );
  });
});

// The connector's rules for running programs and code reach the folders under connect/places too
// (eslint.config.js).
describe("lint", () => {
  it("noShellUnderPlaces: a file there may start no shell and run no text as code", async () => {
    const { ESLint } = require("eslint");
    const root = path.join(__dirname, "..", "..");
    const lint = new ESLint({
      cwd: root,
      overrideConfigFile: true,
      overrideConfig: require("../../eslint.config.js")
    });
    const [said] = await lint.lintText(
      [
        'const { exec } = require("child_process");',
        'require("vm");',
        'exec("ls", { shell: true });',
        'eval("1");',
        'setTimeout("1", 1);',
        'new Function("1");'
      ].join("\n"),
      { filePath: path.join(root, "connect/places/online/made-up.js") }
    );
    expect(said.messages.map((m) => `${m.line} ${m.ruleId}`).sort()).toEqual([
      "1 no-restricted-syntax",
      "2 no-restricted-syntax",
      "3 no-restricted-syntax",
      "4 no-eval",
      "5 no-implied-eval",
      "6 no-new-func"
    ]);
  });
});
