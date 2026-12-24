/**
 * Shoresh's Worker. Every request goes through `respond`: a genuine Access sign-in, then a person
 * Shoresh knows, then a role that may do what the address does. Nothing is answered before that.
 *
 * It answers only on the computer it runs on: `RUNS_ON` below, and README.md, "It can't go online
 * by accident".
 */
import { insideBase } from "./base-path.ts";
import type { Ask } from "./keys.ts";
import { personWith, withOwner, type People, type Person } from "./people.ts";
import { answer, refusal, refusalInWords } from "./replies.ts";
import { rightsOf, type Action } from "./roles.ts";
import { settingsOf, type Env } from "./settings.ts";
import { SignIn } from "./sign-in.ts";
import { buildWeek } from "./week.ts";

/** What differs between a camp's Shoresh and one on a developer's computer. */
export interface Place<E extends Env> {
  readonly people: (env: E) => People;
  readonly ask: (env: E) => Ask;
  readonly now: (request: Request) => number;
}

/** One address. A GET must never change anything: it isn't checked for coming from another site. */
interface Route {
  readonly method: "GET" | "POST";
  readonly needs: Action;
  readonly reply: (
    request: Request,
    person: Person,
    people: People
  ) => Response | Promise<Response>;
}

const ROUTES: ReadonlyMap<string | null, Route> = new Map<string, Route>([
  [
    "/week",
    {
      method: "POST",
      needs: "changeCamp",
      reply: (request) => buildWeek(request)
    }
  ],
  [
    "/me",
    {
      method: "GET",
      needs: "seeCamp",
      reply: (_request, person) =>
        answer({ ...person, may: rightsOf(person.role) })
    }
  ],
  [
    "/people",
    {
      method: "GET",
      needs: "choosePeople",
      reply: async (_request, _person, people) => answer(await people.all())
    }
  ]
]);

/**
 * Whether Shoresh's own page sent this. A browser names the site a request comes from (Origin), and
 * a page can't change that. A plain form, even one on the same site outside the base path, can't
 * send JSON. A script running on the same site can do both (README.md, "Not defended").
 */
function fromOwnPage(request: Request): boolean {
  const type = request.headers.get("content-type") ?? "";
  return (
    request.headers.get("origin") === new URL(request.url).origin &&
    /^application\/json(?:;|$)/i.test(type)
  );
}

const ASK = "Ask whoever looks after Shoresh at your camp";

async function respond<E extends Env>(
  request: Request,
  env: E,
  place: Place<E>,
  signIn: SignIn
): Promise<Response> {
  if (env.RUNS_ON !== "this computer") {
    return refusal(503, "notOnlineYet");
  }
  const settings = settingsOf(env);
  if (settings === null) {
    console.warn("Refused: a sign-in setting is missing or wrong (README.md)");
    return refusalInWords(
      503,
      "notSetUp",
      `Shoresh isn't ready to use yet. ${ASK} to finish setting it up.`
    );
  }
  const who = await signIn.check(request, settings, place.now(request));
  if ("problem" in who) {
    console.warn(`Refused: ${who.problem}`);
    return who.problem === "the team's keys can't be reached"
      ? refusalInWords(
          503,
          "cantCheckSignIn",
          "Shoresh can't check your sign-in right now. Try again in a minute."
        )
      : refusalInWords(
          403,
          "signInNeeded",
          "Sign in to use Shoresh. If you just did, reload the page."
        );
  }
  const people = withOwner(settings.owner, place.people(env));
  const person = await personWith(who.email, people);
  if (person === null) {
    return refusalInWords(
      403,
      "notOnTheList",
      `You're signed in, but you don't have access to Shoresh. ${ASK} to add you.`
    );
  }
  const address = insideBase(env.BASE_PATH, new URL(request.url).pathname);
  const route = ROUTES.get(address);
  if (route === undefined) {
    return refusal(404, "noSuchAddress");
  }
  if (request.method !== route.method) {
    const response = refusal(405, "wrongMethod");
    response.headers.set("allow", route.method);
    return response;
  }
  if (route.method !== "GET" && !fromOwnPage(request)) {
    return refusalInWords(
      403,
      "fromAnotherSite",
      "That didn't come from Shoresh's own page, so nothing was done. Open Shoresh and try again."
    );
  }
  if (!rightsOf(person.role)[route.needs]) {
    return refusalInWords(
      403,
      "notAllowed",
      "Only a Shoresh admin at your camp can do that."
    );
  }
  return route.reply(request, person, people);
}

export function answering<E extends Env>(
  place: Place<E>
): { fetch(request: Request, env: E): Promise<Response> } {
  let signIn: SignIn | undefined;
  return {
    async fetch(request, env) {
      try {
        // Kept for the next request, with the team's keys it holds.
        signIn ??= new SignIn(place.ask(env));
        return await respond(request, env, place, signIn);
      } catch (error) {
        // What went wrong stays in the Worker's own log; the caller hears only that it did.
        console.error("A request failed:", error);
        return Response.json(
          { failure: { kind: "unexplained" } },
          { status: 500, headers: { "cache-control": "no-store" } }
        );
      }
    }
  };
}
