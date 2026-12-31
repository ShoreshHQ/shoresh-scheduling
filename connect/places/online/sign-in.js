/**
 * Signing in to a camp's online Shoresh as the person, once for each computer and camp, whichever
 * AI apps use it (docs/conversion/connector-online.md, decision 2). The sign-in is kept in the
 * computer's credential store, and in this program's memory while it runs; no token leaves this
 * file but to Access, to the camp and to that store. Every answer is { ok, ... }, with a `reason` and
 * one plain sentence when it isn't.
 */
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const access = require("./access");
const { listenForAnswer } = require("./browser");
const { inTurn, NO_TURN } = require("./turns");

const { Failed } = access;
const MINUTE = 60 * 1000;
// What a renewal can take: the store asked a few times, and Access once.
const RENEWAL = { hold: 3 * MINUTE, wait: 3 * MINUTE };

// Decision 6's words, on the page the person is left with.
const NAMES =
  "Your AI can read what's in Shoresh, campers' names included. What it reads goes to the AI company you chose.";

const SAID = {
  address:
    "That isn't a whole Shoresh web address: it starts with https:// and is the one your camp gave you.",
  "not-on":
    "Your camp hasn't turned on using an AI with Shoresh yet: ask the person who runs Shoresh at your camp.",
  "no-answer":
    "Your camp's Shoresh didn't answer: check that this computer is online, then try again.",
  closed:
    "You weren't signed in, because the sign-in was closed or turned down on its page.",
  "timed-out":
    "You weren't signed in, because the sign-in page wasn't finished in time: try again when you're ready.",
  refused:
    "Your camp's Shoresh didn't let you in: ask the person who runs Shoresh at your camp to check you're on its People list.",
  ended:
    "You're no longer signed in to your camp's Shoresh: sign in again, and if it doesn't let you in, ask the person who runs Shoresh at your camp.",
  "signed-out": "You're not signed in to your camp's Shoresh: sign in first.",
  clock:
    "This computer's date or time looks wrong, so it can't sign in safely: set them right, then try again.",
  elsewhere:
    "Your camp's Shoresh sent the sign-in somewhere unexpected, so Shoresh stopped: tell the person who runs Shoresh at your camp.",
  "no-browser":
    "Shoresh couldn't open your web browser to sign you in: try again from this computer's own screen.",
  "no-port":
    "Shoresh couldn't get this computer ready to sign you in: restart your AI app, then try again.",
  locked:
    "Shoresh couldn't open this computer's password store, where your sign-in is kept: unlock it and try again, or sign in again.",
  busy: "Another AI app on this computer is still signing in to Shoresh: finish there, then try again.",
  "not-removed":
    "Shoresh couldn't take your sign-in out of this computer's password store: unlock it and try again, or delete the one named Shoresh there.",
  unexpected:
    "Something went wrong in Shoresh, and nothing was done: try again."
};
const sorry = (reason) => ({ ok: false, reason, text: SAID[reason] });

/** Does the work; a failure becomes its reason and sentence, and nothing else of it is told. */
async function answered(work) {
  try {
    return await work();
  } catch (e) {
    return sorry(e instanceof Failed ? e.reason : "unexpected");
  }
}

/** Where turns are taken, the same for every AI app of this person. No token is ever in it. */
function sharedFolder(
  platform = process.platform,
  env = process.env,
  home = os.homedir()
) {
  if (platform === "darwin")
    return path.join(home, "Library", "Application Support", "Shoresh");
  if (platform === "win32")
    return path.join(
      env.LOCALAPPDATA || path.join(home, "AppData", "Local"),
      "Shoresh"
    );
  return path.join(
    env.XDG_STATE_HOME || path.join(home, ".local", "state"),
    "shoresh"
  );
}

/**
 * A camp's sign-in, at its whole https `address`. `store` keeps it (credential-store.js) and
 * `openBrowser(page)` answers whether the page was opened (browser.js); both are always given, so a
 * test can't reach the real ones by leaving one out.
 */
function campSignIn({
  address: given,
  store,
  openBrowser,
  folder = sharedFolder(),
  fetch = globalThis.fetch,
  timeout = 20 * 1000,
  limit = 5 * MINUTE,
  now = Date.now
}) {
  if (!store || !openBrowser)
    throw new Error("campSignIn needs a store and openBrowser.");
  const net = { fetch, timeout };
  let address = null;
  try {
    address = access.campAddress(given);
  } catch {
    // said by each action
  }
  const name = crypto
    .createHash("sha256")
    .update(address ?? "")
    .digest("hex")
    .slice(0, 32);
  // Changed by each Disconnect, so every AI app sees it at its next request (what it says is chance).
  const markFile = path.join(folder, `${name}.signed-out`);

  let held = null; // { access, at, until, ..., mark, stored }; `refresh` only when not stored
  let renewing = null;
  let signingIn = null;
  const dead = new Set(); // tokens the camp or Access refused: never tried again

  function mark() {
    try {
      return fs.readFileSync(markFile, "utf8");
    } catch {
      return "";
    }
  }

  const good = (kept) =>
    !!kept?.access &&
    !dead.has(kept.access) &&
    kept.at <= now() &&
    now() < kept.until;

  async function turn(what, times, work) {
    const done = await inTurn(folder, what, times, work);
    if (done === NO_TURN) throw new Failed("busy");
    return done;
  }

  /** What the store keeps for this camp, or null: anything unlike what we put there is nothing. */
  async function stored() {
    const { state, value } = await store.read(name);
    if (state === "failed") throw new Failed("locked");
    if (state !== "found") return null;
    try {
      const kept = JSON.parse(value);
      const ours =
        kept.camp === address &&
        access.expected(kept.token, address) &&
        (!kept.revoke || access.expected(kept.revoke, address)) &&
        !(kept.refresh ? dead.has(kept.refresh) : dead.has(kept.access));
      return ours ? kept : null;
    } catch {
      return null;
    }
  }

  /** Keeps a new sign-in, whole, or without its short-lived token where the store has little room. */
  async function keep(kept, since) {
    const host = new URL(address).host;
    const { access: token, at, until, ...lasting } = kept;
    const isStored =
      (await store.write(name, JSON.stringify(kept), host)) ||
      (!!kept.refresh &&
        (await store.write(name, JSON.stringify(lasting), host)));
    if (isStored) {
      const { refresh, ...rest } = kept;
      held = { ...rest, mark: since, stored: true };
    } else {
      await store.remove(name); // what was there is spent
      held = { ...kept, mark: since, stored: false };
    }
    return held;
  }

  const lasting = ({ access: token, refresh, seconds }) => ({
    access: token,
    ...(refresh && { refresh }),
    at: now(),
    // Renewed a little early, so it doesn't run out on the way.
    until: now() + Math.max(seconds - 30, seconds / 2) * 1000
  });

  /** In its turn: what another AI app has renewed since, or else one renewal. */
  async function renewed() {
    const since = mark();
    const inStore = await stored();
    const kept = inStore ?? (held && !held.stored ? held : null);
    if (!kept) {
      const was = held;
      held = null;
      throw new Failed(was ? "ended" : "signed-out");
    }
    if (good(kept)) {
      const { refresh, ...rest } = kept;
      held = inStore ? { ...rest, mark: since, stored: true } : kept;
      return held;
    }
    try {
      if (!kept.refresh) throw new Failed("ended");
      const got = lasting(await access.renew(net, kept));
      const { mark: m, stored: s, ...same } = kept;
      return await keep({ ...same, ...got }, since);
    } catch (e) {
      if (e instanceof Failed && e.reason === "ended") {
        dead.add(kept.refresh ?? kept.access);
        held = null;
        if (inStore) await store.remove(name);
      }
      throw e;
    }
  }

  /** The sign-in to use now, renewed when its time is up. */
  async function current() {
    if (held && held.mark !== mark()) held = null;
    if (good(held)) return held;
    renewing ??= turn(name, RENEWAL, renewed).finally(() => {
      renewing = null;
    });
    return renewing;
  }

  /** The camp turned down a sign-in just renewed: it is over, unless another app has a new one. */
  async function giveUp() {
    await turn(name, RENEWAL, async () => {
      const kept = await stored().catch(() => null);
      if (kept && dead.has(kept.access)) {
        if (kept.refresh) dead.add(kept.refresh);
        await store.remove(name);
      }
      held = null;
    });
    throw new Failed("ended");
  }

  async function throughTheBrowser() {
    const since = mark();
    const signIn = await access.findSignIn(net, address);
    const state = crypto.randomBytes(32).toString("base64url");
    const listener = await listenForAnswer(state, limit).catch(() => {
      throw new Failed("no-port");
    });
    try {
      const answerAt = listener.address;
      const client = await access.register(net, signIn, answerAt);
      const { verifier, challenge } = access.makePair();
      const page = access.signInPage(signIn, {
        client,
        answerAt,
        challenge,
        state
      });
      if (!(await openBrowser(page))) throw new Failed("no-browser");
      const answer = await listener.answer;
      if (!answer) throw new Failed("timed-out");
      try {
        const code = access.codeIn(answer.params, signIn);
        const got = await access.exchange(net, signIn, {
          client,
          answerAt,
          verifier,
          code
        });
        await turn(name, RENEWAL, () => {
          // Disconnected in another AI app while the page was open.
          if (mark() !== since) throw new Failed("signed-out");
          return keep(
            {
              camp: address,
              client,
              resource: signIn.resource,
              token: signIn.token,
              revoke: signIn.revoke,
              ...lasting(got)
            },
            since
          );
        });
      } catch (e) {
        const { text } = sorry(e instanceof Failed ? e.reason : "unexpected");
        await answer.show("You're not signed in", [text]);
        throw e;
      }
      await answer.show("You're signed in to Shoresh", [
        "You can close this page and go back to your AI.",
        NAMES
      ]);
    } finally {
      listener.close();
    }
  }

  async function signInOnce() {
    if (!address) throw new Failed("address");
    const times = { hold: limit + 3 * MINUTE, wait: limit + 3 * MINUTE };
    await turn(`${name}-page`, times, async () => {
      try {
        await current(); // signed in already, here or by another AI app
      } catch (e) {
        if (["no-answer", "clock", "busy"].includes(e.reason)) throw e;
        await throughTheBrowser();
      }
    });
    return {
      ok: true,
      text: held?.stored
        ? "You're signed in to your camp's Shoresh."
        : "You're signed in to your camp's Shoresh until your AI app closes, because this computer couldn't keep your sign-in."
    };
  }

  return {
    /** Signs the person in, in their browser unless this computer already is. */
    signIn() {
      signingIn ??= answered(signInOnce).finally(() => {
        signingIn = null;
      });
      return signingIn;
    },

    /**
     * Asks the camp, as the person: `at` is a path under the camp's address. Answers { ok: true,
     * status, body }, whatever the status. A sign-in the camp turns down is renewed and tried again at
     * most twice: 401 is Access's, given before the camp's Shoresh sees the request.
     */
    ask(at, { method = "GET", headers, body } = {}) {
      return answered(async () => {
        if (!address) throw new Failed("address");
        // Nowhere but under the camp's address, whatever the path says ("/../", "@another.host").
        const { href } = new URL(address + at);
        if (!at.startsWith("/") || !href.startsWith(`${address}/`))
          throw new Failed("elsewhere");
        for (let tries = 0; tries < 3; tries++) {
          const { access: token } = await current();
          const named = new Headers(headers);
          named.set("Authorization", `Bearer ${token}`);
          const said = await access.send(net, href, {
            method,
            headers: named,
            body
          });
          if (access.moved(said.status))
            throw new Failed(access.whyMoved(said, address));
          if (said.status !== 401)
            return { ok: true, status: said.status, body: said.body };
          dead.add(token);
        }
        return giveUp();
      });
    },

    /** Takes the sign-in off this computer, for every AI app on it, and tells Access it is over. */
    disconnect() {
      return answered(async () => {
        if (!address) throw new Failed("address");
        const { was, removed } = await turn(name, RENEWAL, async () => {
          const kept = (await stored().catch(() => null)) ?? held;
          held = null;
          try {
            fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
            fs.writeFileSync(markFile, crypto.randomUUID(), { mode: 0o600 });
          } catch {
            // another AI app then learns of it when its token runs out
          }
          return { was: kept, removed: await store.remove(name) };
        });
        if (was) await access.revoke(net, was);
        if (!removed) throw new Failed("not-removed");
        return {
          ok: true,
          text: "Your AI is disconnected from your camp's Shoresh on this computer."
        };
      });
    }
  };
}

module.exports = { campSignIn, sharedFolder };
