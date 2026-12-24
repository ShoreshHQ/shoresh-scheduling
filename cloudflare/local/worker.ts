/**
 * The Worker as it runs on a developer's computer: the same Shoresh as src/worker.ts, with a made-up
 * list of people and the made-up Access in local/access.ts. Never uploaded: wrangler.jsonc names
 * src/worker.ts, which has none of this in it.
 */
import type { Listed } from "../src/people.ts";
import type { Env } from "../src/settings.ts";
import { answering } from "../src/requests.ts";

interface LocalEnv extends Env {
  /** Where the stand-in for Access publishes its keys. */
  readonly LOCAL_KEYS: string;
  /** The made-up people, as JSON (local/server.ts writes it). */
  readonly LOCAL_PEOPLE: string;
  /** `npm run dev` only: the token given to a request without one. */
  readonly LOCAL_SIGN_IN?: string;
}

const worker = answering<LocalEnv>({
  people: (env) => ({
    all: () => Promise.resolve(JSON.parse(env.LOCAL_PEOPLE) as Listed[])
  }),
  ask: (env) => (url, init) => {
    const { origin, pathname } = new URL(url);
    return origin === env.ACCESS_TEAM_DOMAIN
      ? fetch(env.LOCAL_KEYS + pathname, init)
      : Promise.reject(new Error("asked someone else for the keys"));
  },
  // A test can say it is later than it is, to see keys and sign-ins grow old.
  now: (request) =>
    Date.now() + Number(request.headers.get("x-local-seconds-later")) * 1000
});

export default {
  fetch(request, env) {
    const signedIn = new Request(request);
    if (
      env.LOCAL_SIGN_IN !== undefined &&
      !request.headers.has("cf-access-jwt-assertion")
    ) {
      signedIn.headers.set("cf-access-jwt-assertion", env.LOCAL_SIGN_IN);
    }
    return worker.fetch(signedIn, env);
  }
} satisfies ExportedHandler<LocalEnv>;
