/**
 * Who is asking. Shoresh signs nobody in: Cloudflare Access stands in front of it and gives each
 * request a signed token (Cf-Access-Jwt-Assertion). It is checked here on every request, as
 * https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/
 * says. Access's plain email header is never read: anyone who gets past Access can write one.
 */
import { Keys, signed, type Ask } from "./keys.ts";
import { emailOf } from "./people.ts";
import type { Settings } from "../settings.ts";

/** Why a sign-in was refused: for the Worker's own log, never for the person. */
export type Problem =
  | "no token"
  | "not a token"
  | "too long"
  | "another algorithm"
  | "signed by a key the team doesn't have"
  | "the team's keys can't be reached"
  | "the signature is wrong"
  | "from another team"
  | "for another app"
  | "expired"
  | "not valid yet"
  | "not a person";

/** Access's clock and this one may differ this much when a token has just been made. */
const CLOCKS_APART_S = 30;

/** The longest token read. Access's own are a few KB. */
const MOST_LETTERS = 16 * 1024;

function bytesOf(base64url: string): Uint8Array {
  const text = atob(base64url.replaceAll("-", "+").replaceAll("_", "/"));
  return Uint8Array.from(text, (letter) => letter.charCodeAt(0));
}

function recordIn(base64url: string): Partial<Record<string, unknown>> | null {
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(
      bytesOf(base64url)
    );
    const value: unknown = JSON.parse(text);
    return typeof value === "object" && value !== null
      ? Object.fromEntries(Object.entries(value))
      : null;
  } catch {
    return null;
  }
}

/** What is wrong with a genuine token's claims for this app now, or the email it is for. */
function readClaims(
  claims: Partial<Record<string, unknown>>,
  { team, audience }: Settings,
  now: number
): { email: string } | { problem: Problem } {
  const { iss, aud, exp, nbf } = claims;
  const seconds = now / 1000;
  if (iss !== team) {
    return { problem: "from another team" };
  }
  if (!(Array.isArray(aud) ? aud : [aud]).includes(audience)) {
    return { problem: "for another app" };
  }
  if (typeof exp !== "number" || exp <= seconds) {
    return { problem: "expired" };
  }
  if (
    nbf !== undefined &&
    (typeof nbf !== "number" || nbf > seconds + CLOCKS_APART_S)
  ) {
    return { problem: "not valid yet" };
  }
  // A program's sign-in (an Access service token) has no email.
  const email = emailOf(claims["email"]);
  return email === null ? { problem: "not a person" } : { email };
}

export class SignIn {
  readonly #keys: Keys;

  constructor(ask: Ask) {
    this.#keys = new Keys(ask);
  }

  /** The email Access signed this request in with, or why it isn't one. */
  async check(
    request: Request,
    settings: Settings,
    now: number
  ): Promise<{ email: string } | { problem: Problem }> {
    const token = request.headers.get("cf-access-jwt-assertion");
    if (token === null) {
      return { problem: "no token" };
    }
    if (token.length > MOST_LETTERS) {
      return { problem: "too long" };
    }
    const [, head, body, signature] =
      /^([\w-]+)\.([\w-]+)\.([\w-]+)$/.exec(token) ?? [];
    if (!head || !body || !signature) {
      return { problem: "not a token" };
    }
    const header = recordIn(head);
    const claims = recordIn(body);
    if (header === null || claims === null) {
      return { problem: "not a token" };
    }
    // "crit" names rules a reader must know to accept the token; none are known here.
    if (header["alg"] !== "RS256" || header["crit"] !== undefined) {
      return { problem: "another algorithm" };
    }
    const { kid } = header;
    if (typeof kid !== "string") {
      return { problem: "not a token" };
    }
    const key = await this.#keys.find(settings.team, kid, now);
    if (key === "unreachable") {
      return { problem: "the team's keys can't be reached" };
    }
    if (key === "unknown") {
      return { problem: "signed by a key the team doesn't have" };
    }
    const genuine = await signed(
      key,
      signatureOf(signature),
      new TextEncoder().encode(`${head}.${body}`)
    );
    return genuine
      ? readClaims(claims, settings, now)
      : { problem: "the signature is wrong" };
  }
}

/** The signature's bytes; none when it can't be read, which no key signs. */
function signatureOf(base64url: string): Uint8Array {
  try {
    return bytesOf(base64url);
  } catch {
    return new Uint8Array();
  }
}
