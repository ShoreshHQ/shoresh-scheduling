/**
 * The camp's Access team's public keys, which prove a sign-in is Access's own. Access changes them
 * every six weeks and names each by `kid`. They are kept in memory for an hour, and asked for again
 * at once when a sign-in names one not held.
 */

/** Asks the internet; the Worker's own `fetch`, or a stand-in on a developer's computer. */
export type Ask = (url: string, init: RequestInit) => Promise<Response>;

const KEEP_MS = 60 * 60_000;
/**
 * How long after an answer or a failure before asking again, so made-up `kid`s can't make it ask
 * again and again. It limits repeats, not requests that come at once (`find`).
 */
const REST_MS = 10_000;
/** How long Access may take, its whole answer included. There is no second try. */
const MOST_WAIT_MS = 3_000;

const ALGORITHM = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };

type Held = ReadonlyMap<string, CryptoKey>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** One published key, or null when it isn't an RSA key this can use. */
async function keyOf(entry: unknown): Promise<[string, CryptoKey] | null> {
  if (!isRecord(entry)) {
    return null;
  }
  const { kid, kty, n, e } = entry;
  if (
    typeof kid !== "string" ||
    kty !== "RSA" ||
    typeof n !== "string" ||
    typeof e !== "string"
  ) {
    return null;
  }
  try {
    const key = await crypto.subtle.importKey(
      "jwk",
      { kty, n, e },
      ALGORITHM,
      false,
      ["verify"]
    );
    return [kid, key];
  } catch {
    return null;
  }
}

export class Keys {
  readonly #ask: Ask;
  #held: Held = new Map();
  #heldSince = -Infinity;
  #askedAt = -Infinity;

  constructor(ask: Ask) {
    this.#ask = ask;
  }

  /** The team's key of this name; "unknown" when it has none, "unreachable" when it can't be told. */
  async find(
    team: string,
    kid: string,
    now: number
  ): Promise<CryptoKey | "unknown" | "unreachable"> {
    const fresh = now - this.#heldSince < KEEP_MS;
    const held = fresh ? this.#held.get(kid) : undefined;
    if (held !== undefined) {
      return held;
    }
    if (now - this.#askedAt < REST_MS) {
      return fresh ? "unknown" : "unreachable";
    }
    // The rest starts only when an answer is back. Requests that come before then ask for
    // themselves, once each: they can't wait on another request's answer in a Worker, and refusing
    // them would break a page's first load. So many made-up `kid`s sent at once ask as many times;
    // people whose key is held never get this far, and are let in meanwhile.
    const keys = await this.#published(team);
    this.#askedAt = now;
    if (keys === null) {
      return "unreachable";
    }
    this.#held = keys;
    this.#heldSince = now;
    return keys.get(kid) ?? "unknown";
  }

  /** The keys the team publishes now; null when there is no good answer in time. */
  async #published(team: string): Promise<Held | null> {
    try {
      const response = await this.#ask(`${team}/cdn-cgi/access/certs`, {
        redirect: "manual",
        signal: AbortSignal.timeout(MOST_WAIT_MS)
      });
      const body: unknown = response.ok ? await response.json() : null;
      if (!isRecord(body) || !Array.isArray(body["keys"])) {
        return null;
      }
      const keys = await Promise.all(body["keys"].map(keyOf));
      const good = new Map(keys.filter((key) => key !== null));
      return good.size === 0 ? null : good;
    } catch {
      return null;
    }
  }
}

/** Whether this key signed these bytes. The algorithm is the one above, never the sign-in's choice. */
export function signed(
  key: CryptoKey,
  signature: Uint8Array,
  bytes: Uint8Array
): Promise<boolean> {
  return crypto.subtle.verify(ALGORITHM, key, signature, bytes);
}
