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
const { inTurn, NO_TURN, NO_FOLDER } = require("./turns");

const { Failed } = access;
const MINUTE = 60 * 1000;
// The most of the camp's own answer that is read, as on Salesforce (sfProcess.js).
const MOST = 16 * 1024 * 1024;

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
  "not-revoked":
    "Your sign-in is off this computer, but your camp's Shoresh didn't confirm it is over: when you're online, press Disconnect again before you close your AI app, or ask the person who runs Shoresh at your camp to end it.",
  "no-folder":
    "Shoresh couldn't use its folder on this computer, so it can't sign you in safely: restart the computer, then try again.",
  "too-much":
    "Your camp's Shoresh answered with more than your AI can be given, so it can't tell whether that was done: look in Shoresh before trying again.",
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
    return path.join(home, "Library", "Application Support", "camp-scheduling");
  if (platform === "win32")
    return path.join(
      env.LOCALAPPDATA || path.join(home, "AppData", "Local"),
      "camp-scheduling"
    );
  return path.join(
    env.XDG_STATE_HOME || path.join(home, ".local", "state"),
    "camp-scheduling"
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
  most = MOST,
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

  // The most a turn at the sign-in can take: every step of the longest way through it, a renewal
  // that couldn't be stored and was disconnected meanwhile (renewed, keep). Tests count them.
  const hold = 7 * store.longest + 3 * timeout + 5000;
  const RENEWAL = { hold, wait: hold + 1000 };
  // And at the sign-in page: the person's time, seven requests, the browser, and two of those turns.
  const pageHold = limit + 7 * timeout + 10 * 1000 + 2 * (hold + RENEWAL.wait);
  const PAGE = { hold: pageHold, wait: pageHold + 1000 };

  // { access, at, until, began, ..., mark, stored }; `refresh` only when it isn't in the store.
  let held = null;
  const owed = new Set(); // sign-ins that are over, but Access hasn't said so yet
  let renewing = null;
  let signingIn = null;
  const dead = new Set(); // tokens refused, or replaced by a newer one: never tried again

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

  /** Changes the mark: what each AI app holds in memory from before is dropped. */
  function markSignedOut() {
    try {
      fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
      fs.writeFileSync(markFile, crypto.randomUUID(), { mode: 0o600 });
    } catch {
      // another AI app then learns of it from Access
    }
  }

  async function turn(what, times, work) {
    const done = await inTurn(folder, what, times, work);
    if (done === NO_TURN) throw new Failed("busy");
    if (done === NO_FOLDER) throw new Failed("no-folder");
    return done;
  }

  /** Ends a sign-in at Access; one Access didn't confirm is asked again at the next Disconnect. */
  async function end(kept) {
    const ended = await access.revoke(net, kept);
    if (ended) owed.delete(kept);
    else owed.add(kept);
    return ended;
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

  /**
   * Keeps a new sign-in, whole, or without its short-lived token where the store has little room.
   * A Disconnect since `since`, even one that finished while it was being saved, wins: the sign-in
   * is taken out again and ended. A renewal never replaces a later sign-in: that one is used.
   */
  async function keep(kept, since, renewal = false) {
    let isStored = false;
    if (mark() === since) {
      const later = renewal ? await stored().catch(() => null) : null;
      if (later?.began > kept.began) {
        held = null;
        await end(kept);
        return renewed();
      }
      const { host } = new URL(address);
      const { access: token, at, until, ...rest } = kept;
      isStored =
        (await store.write(name, JSON.stringify(kept), host)) ||
        (!!kept.refresh &&
          (await store.write(name, JSON.stringify(rest), host)));
      if (!isStored) await store.remove(name); // what was there is spent
    }
    if (mark() !== since) {
      held = null;
      const there = await stored().catch(() => null);
      if (there && there.refresh === kept.refresh) await store.remove(name);
      // An app may have read it from the store before it was taken out.
      if (isStored) markSignedOut();
      await end(kept);
      throw new Failed("signed-out");
    }
    const { refresh, ...rest } = kept;
    held = { ...(isStored ? rest : kept), mark: since, stored: isStored };
    return held;
  }

  const lasting = ({ access: token, refresh, seconds }) => ({
    access: token,
    ...(refresh && { refresh }),
    at: now(),
    // Renewed a little early, so it doesn't run out on the way.
    until: now() + Math.max(seconds - 30, seconds / 2) * 1000
  });

  /** Forgets a sign-in from before a Disconnect, and ends one that only this program has. */
  async function dropDisconnected() {
    if (!held || held.mark === mark()) return;
    const gone = held;
    held = null;
    if (!gone.stored) await end(gone);
  }

  /**
   * In its turn: what another AI app has renewed since, or else one renewal. A sign-in only this
   * program has, because the store wouldn't take it, is used before what the store still holds,
   * unless that is from a later sign-in.
   */
  async function renewed() {
    await dropDisconnected();
    const since = mark();
    const was = held;
    const own = held && !held.stored && held.mark === since ? held : null;
    const inStore = await stored().catch((e) => {
      if (own) return null; // locked, but not needed
      throw e;
    });
    const ours = !!own && !(inStore?.began > own.began);
    const kept = ours ? own : inStore;
    if (!kept) {
      held = null;
      throw new Failed(was?.mark === since ? "ended" : "signed-out");
    }
    if (own && !ours) await end(own);
    if (good(kept)) {
      const { refresh, ...rest } = kept;
      held = ours ? kept : { ...rest, mark: since, stored: true };
      return held;
    }
    let got;
    try {
      if (!kept.refresh) throw new Failed("ended");
      got = lasting(await access.renew(net, kept));
    } catch (e) {
      if (e instanceof Failed && e.reason === "ended") {
        dead.add(kept.refresh ?? kept.access);
        held = null;
        if (!ours) await store.remove(name);
      }
      throw e;
    }
    if (got.refresh && got.refresh !== kept.refresh) dead.add(kept.refresh);
    const { mark: m, stored: s, ...same } = kept;
    return keep({ ...same, ...got }, since, true);
  }

  /** The sign-in to use now, renewed when its time is up. */
  async function current() {
    await dropDisconnected();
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
        const fresh = {
          camp: address,
          client,
          resource: signIn.resource,
          token: signIn.token,
          revoke: signIn.revoke,
          began: now(),
          ...lasting(got)
        };
        await turn(name, RENEWAL, () => keep(fresh, since)).catch(async (e) => {
          // Given, but not to be used: keep ended it, unless its turn never came.
          if (e.reason !== "signed-out") await end(fresh);
          throw e;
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
    await turn(`${name}-page`, PAGE, async () => {
      try {
        await current(); // signed in already, here or by another AI app
      } catch (e) {
        if (["no-answer", "clock", "busy", "no-folder"].includes(e.reason))
          throw e;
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
            body,
            most,
            tooMuch: "too-much"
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

    /**
     * Takes the sign-in off this computer, for every AI app on it, and ends it at Access. The mark
     * comes first, so a renewal under way elsewhere sees it. It is done even where no turn can be
     * had: taking a sign-in away must never wait on one that hangs.
     */
    disconnect() {
      return answered(async () => {
        if (!address) throw new Failed("address");
        const takeAway = async () => {
          const inStore = await stored().catch(() => null);
          if (inStore) owed.add(inStore);
          if (held && !(inStore && held.stored)) owed.add(held);
          held = null;
          markSignedOut();
          return store.remove(name);
        };
        markSignedOut();
        let removed = await inTurn(folder, name, RENEWAL, takeAway);
        if (removed === NO_TURN || removed === NO_FOLDER)
          removed = await takeAway();
        let ended = true;
        for (const kept of [...owed]) ended = (await end(kept)) && ended;
        if (!removed) throw new Failed("not-removed");
        if (!ended) throw new Failed("not-revoked");
        return {
          ok: true,
          text: "Your AI is disconnected from your camp's Shoresh on this computer."
        };
      });
    }
  };
}

module.exports = { campSignIn, sharedFolder };
