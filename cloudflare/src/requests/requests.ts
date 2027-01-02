/**
 * Shoresh's Worker. Every request goes through `respond`: a genuine Access sign-in, then a person
 * Shoresh knows, then a role that may do what the address does. Nothing is answered before that.
 *
 * It answers only where it was told it runs, on this computer or put online by the deploy script:
 * `RUNS_ON` below, and README.md, "It can't go online by accident".
 */
import { insideBase } from "./base-path.ts";
import { theCamp, theWayBack, type Camp } from "../storage/camp.ts";
import type { Ask } from "../access/keys.ts";
import { isPastTheDay, logFailure } from "../log.ts";
import { fromOwnPage } from "../access/own-page.ts";
import { opensPage, PAGE_FILES, refusalPage } from "../page/page.ts";
import {
  listFrom,
  personWith,
  withOwner,
  type People,
  type Person
} from "../access/people.ts";
import { goBack, type Back } from "./go-back.ts";
import { changePeople } from "./people.ts";
import { answerRecords, pastTheDay } from "./records-door.ts";
import { MOST_SAVE_BYTES } from "../../../screens/records/kept-camp.ts";
import { answer, refusal, refusalInWords, unexplained } from "./replies.ts";
import { rightsOf, type Action } from "../access/roles.ts";
import { settingsOf, type Env } from "../settings.ts";
import { SignIn } from "../access/sign-in.ts";

/** What differs between a camp's Shoresh and one on a developer's computer. */
export interface Place<E extends Env> {
  readonly ask: (env: E) => Ask;
  readonly now: (request: Request) => number;
}

/** One address. A GET must never change anything: it isn't checked for coming from another site. */
interface Route {
  readonly method: "GET" | "POST";
  readonly needs: Action;
  readonly reply: (
    request: Request,
    /** From the checked sign-in, never from the request. */
    person: Person,
    kept: {
      readonly people: People;
      readonly camp: DurableObjectStub<Camp>;
      readonly owner: string;
      readonly back: Back;
    }
  ) => Response | Promise<Response>;
}

type Routes = ReadonlyMap<string | null, Route>;

/** One change to the list of people (./people.ts), for an admin alone. */
const listChange = (to: Parameters<typeof changePeople>[0]): Route => ({
  method: "POST",
  needs: "choosePeople",
  reply: (request, _person, { camp, owner }) =>
    changePeople(to, request, owner, camp)
});

/** Every address there is (test/who-may.test.ts lists them again, with what each needs). */
export const ROUTES: Routes = new Map<string, Route>([
  // The page's own files, carried in the Worker: signed in and let in, like everything else.
  ...[...PAGE_FILES].map(([address, reply]): [string, Route] => [
    address,
    { method: "GET", needs: "seeCamp", reply }
  ]),
  [
    // The whole camp: a POST, though it changes nothing: what to read is told in its body.
    "/camp/read",
    {
      method: "POST",
      needs: "seeCamp",
      reply: (request, _person, { camp }) =>
        answerRecords(request, async (sent) => {
          using streamed = await camp.readWhole(new TextDecoder().decode(sent));
          return await streamed.arrayBuffer();
        })
    }
  ],
  [
    "/camp/save",
    {
      method: "POST",
      needs: "changeCamp",
      reply: (request, person, { camp }) =>
        answerRecords(
          request,
          (sent) => camp.saveWhole(sent, person),
          MOST_SAVE_BYTES
        )
    }
  ],
  [
    // A camp file opened over the camp (storage/kept-camp.ts, `open`).
    "/camp/open",
    {
      method: "POST",
      needs: "openCampFile",
      reply: (request, person, { camp }) =>
        answerRecords(
          request,
          (sent) => camp.openWhole(sent, person),
          MOST_SAVE_BYTES
        )
    }
  ],
  [
    // The owner alone, and only when turned on: ./go-back.ts says both.
    "/camp/go-back",
    {
      method: "POST",
      needs: "choosePeople",
      reply: (request, person, { back }) => goBack(request, person, back)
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
      reply: async (_request, _person, { people }) => {
        const all = await people.all();
        // These two alone, whatever else is kept about a person.
        return answer(all.map(({ email, role }) => ({ email, role })));
      }
    }
  ],
  ["/people/add", listChange("add")],
  ["/people/role", listChange("setRole")],
  ["/people/remove", listChange("remove")]
]);

const ASK = "Ask whoever looks after Shoresh at your camp";

async function respond<E extends Env>(
  request: Request,
  env: E,
  place: Place<E>,
  signIn: SignIn
): Promise<Response> {
  if (env.RUNS_ON !== "this computer" && env.RUNS_ON !== "cloudflare") {
    return refusal(503, "notOnlineYet");
  }
  const settings = settingsOf(env);
  if (settings === null) {
    console.warn("Refused: a sign-in setting is missing or wrong (README.md)");
    return refusalInWords(
      503,
      "signInNotSetUp",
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
  // Both made for this request alone: neither the camp nor its list is held on to.
  const camp = theCamp(env);
  const listed = listFrom(camp);
  const person = await personWith(who.email, settings.owner, listed);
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
  return route.reply(request, person, {
    people: withOwner(settings.owner, listed),
    camp,
    owner: settings.owner,
    back: {
      setting: env.GO_BACK,
      owner: settings.owner,
      now: () => place.now(request),
      camp: () => theCamp(env),
      ways: () => theWayBack(env)
    }
  });
}

/** A no to someone opening an address in a browser: a page with the sentence, not the data. */
async function shown(response: Response): Promise<Response> {
  const { failure } = await response.json<{ failure: { words?: string } }>();
  return refusalPage(
    response.status,
    failure.words ??
      (response.status === 404
        ? "There's nothing at this address."
        : "Shoresh can't be used here.")
  );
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
        const response = await respond(request, env, place, signIn);
        return response.status >= 400 && opensPage(request)
          ? await shown(response)
          : response;
      } catch (error) {
        logFailure("A request failed", error);
        if (isPastTheDay(error)) {
          const response = pastTheDay();
          return opensPage(request) ? await shown(response) : response;
        }
        return opensPage(request)
          ? refusalPage(500, "Something went wrong. Try again.")
          : unexplained();
      }
    }
  };
}
