/**
 * A stand-in for Cloudflare Access on this computer: made-up keys, made each time it starts and
 * never written down, published where the Worker looks for a team's keys, and sign-ins signed with
 * them. Nothing here reaches Cloudflare.
 */
import { createSign, generateKeyPairSync, type KeyObject } from "node:crypto";
import { createServer, type ServerResponse } from "node:http";

export interface Pair {
  readonly kid: string;
  readonly publicKey: KeyObject;
  readonly privateKey: KeyObject;
}

export function newPair(kid: string): Pair {
  return { kid, ...generateKeyPairSync("rsa", { modulusLength: 2048 }) };
}

/** A key as Access publishes it. */
export function published({ kid, publicKey }: Pair): object {
  return {
    ...publicKey.export({ format: "jwk" }),
    kid,
    alg: "RS256",
    use: "sig"
  };
}

export function base64url(part: unknown): string {
  const text = typeof part === "string" ? part : JSON.stringify(part);
  return Buffer.from(text).toString("base64url");
}

/** A token signed as Access signs them, whatever its header and claims say. */
export function sign(pair: Pair, claims: unknown, header: object = {}): string {
  const head = { alg: "RS256", kid: pair.kid, typ: "JWT", ...header };
  const text = `${base64url(head)}.${base64url(claims)}`;
  const signature = createSign("RSA-SHA256").update(text).sign(pair.privateKey);
  return `${text}.${signature.toString("base64url")}`;
}

export interface LocalAccess {
  readonly url: string;
  readonly team: string;
  readonly audience: string;
  readonly pair: Pair;
  /** What a sign-in says about a person, in the fields Access uses. */
  readonly claims: (email: string, seconds?: number) => Record<string, unknown>;
  readonly signIn: (email: string, seconds?: number) => string;
  /** How it answers when asked for the keys; undefined is as it should. */
  answers: ((response: ServerResponse) => void) | undefined;
  /** How often it was asked. */
  asked: number;
  readonly stop: () => void;
}

export async function startAccess(): Promise<LocalAccess> {
  const pair = newPair("first");
  const team = "https://made-up-camp.cloudflareaccess.com";
  const audience = "a1".repeat(32);
  const server = createServer((request, response) => {
    access.asked++;
    if (access.answers !== undefined) {
      access.answers(response);
    } else if (request.url === "/cdn-cgi/access/certs") {
      response.end(JSON.stringify({ keys: [published(pair)] }));
    } else {
      response.writeHead(404).end();
    }
  });
  const port = await new Promise<number>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (address === null || typeof address === "string") {
        reject(new Error("no free port"));
      } else {
        resolve(address.port);
      }
    });
  });
  const claims: LocalAccess["claims"] = (email, seconds = 3600) => {
    const now = Math.floor(Date.now() / 1000);
    return {
      type: "app",
      iss: team,
      aud: [audience],
      sub: "made-up-person",
      email,
      iat: now,
      nbf: now,
      exp: now + seconds
    };
  };
  const access: LocalAccess = {
    url: `http://127.0.0.1:${String(port)}`,
    team,
    audience,
    pair,
    claims,
    signIn: (email, seconds) => sign(pair, claims(email, seconds)),
    answers: undefined,
    asked: 0,
    stop: () => {
      server.close();
      server.closeAllConnections();
    }
  };
  return access;
}
