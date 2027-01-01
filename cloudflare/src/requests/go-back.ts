/**
 * The address that puts a camp back to how it was at a time in the last 30 days
 * (storage/go-back.ts; docs/conversion/cloudflare.md, "Putting a camp back"). For its owner alone, and
 * only while the `GO_BACK` setting turns it on: nothing yet shows what would be taken back before the
 * yes. Nothing here opens the camp's tables, so it answers a camp that can't be read, which is when an
 * update has to be taken back.
 */
import {
  date,
  hasField,
  matching,
  readAs,
  record,
  text,
  yes,
  type Shape
} from "../../../screens/records/shape.ts";
import type { Person } from "../access/people.ts";
import { logFailure } from "../log.ts";
import type { Asked, GoingTo, Reverse } from "../storage/go-back.ts";
import { bytesOf } from "./body.ts";
import { HEADERS, refusal, refusalInWords } from "./replies.ts";

/** How far back Cloudflare's history goes. */
const MOST_BACK = 30 * 24 * 60 * 60 * 1000;
/** A request is one time or one bookmark. */
const MOST_BYTES = 1000;
/** For a camp that doesn't answer while it restarts. */
const TRIES = 4;

/** What a restore undoes, said wherever one happened or may have. */
const UNDONE =
  "Everything saved since that time is gone. The list of people went back too: anyone removed since then can get in again, and anyone added since then can't.";
/** A date and a time with its zone, such as `2026-07-06T14:30:00Z`: without one it could be any hour. */
const moment: Shape<string> = (value, at) => {
  const read = matching(
    /^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/
  )(value, at);
  date(read.slice(0, 10), at);
  return read;
};

const toList = record({ list: yes });
const toTime = record({ to: moment });
const toBookmark = record({ undo: text(200) });

/** The request read, or the no to answer it with. */
function goingTo(body: string): GoingTo | "list" | Response {
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return refusal(400, "requestNotJson");
  }
  if (hasField(json, "list")) {
    const asked = readAs(toList, json);
    return "failure" in asked
      ? Response.json(asked, { status: 400, headers: HEADERS })
      : "list";
  }
  const read = hasField(json, "undo")
    ? readAs(toBookmark, json)
    : readAs(toTime, json);
  if ("failure" in read) {
    return Response.json(read, { status: 400, headers: HEADERS });
  }
  if ("undo" in read.answer) {
    return { bookmark: read.answer.undo };
  }
  const time = Date.parse(read.answer.to);
  const ago = Date.now() - time;
  if (ago < 0) {
    return refusalInWords(400, "notYet", "That time hasn't come yet.");
  }
  return ago > MOST_BACK
    ? refusalInWords(
        400,
        "tooLongAgo",
        "Shoresh can only go back 30 days. Choose a later time."
      )
    : { time };
}

/** The camp's object, as this address reaches it (storage/camp.ts). */
interface Reached {
  findPoint(to: GoingTo): Promise<{ target: string; now: string } | null>;
  /** Never returns: the object restarts, and the way back `id` names says what happened. */
  goBackTo(bookmark: string, id: string): Promise<void>;
  /** False when the camp is back but this Shoresh can't read it. */
  finishGoingBack(person: Person): Promise<boolean>;
}

/** The object that holds the ways back (storage/camp.ts, `theWayBack`). */
interface Ways {
  claim(id: string, now: number): Promise<boolean>;
  release(id: string): Promise<void>;
  keepReverse(asked: Asked): Promise<void>;
  keptReverses(): Promise<Reverse[]>;
}

/** What the address needs of the install: its setting, its owner and the two objects. */
export interface Back {
  /** `GO_BACK` (settings.ts). */
  readonly setting: string | undefined;
  readonly owner: string;
  readonly now: () => number;
  /** The camp anew each time: a stopped object's stub can't be used again. */
  readonly camp: () => Reached;
  readonly ways: () => Ways;
}

const cantGoThere = (): Response =>
  refusalInWords(
    409,
    "cantGoBackThere",
    "Shoresh can't put the camp back to then. Nothing was changed."
  );

const cantKeepWayBack = (error: unknown): Response => {
  logFailure("A way back could not be kept", error);
  return refusalInWords(
    503,
    "cantKeepWayBack",
    "Shoresh couldn't keep a way back, so it changed nothing. Try again."
  );
};

const cantTell = (undo: string): Response =>
  Response.json(
    {
      failure: {
        kind: "unexplained",
        words: `Shoresh can't tell whether the camp was put back. Open it and look. If it was: ${UNDONE} Sending the reverse below takes it back.`
      },
      reverse: { undo }
    },
    { status: 500, headers: HEADERS }
  );

/** Puts the camp back, having the one turn at it. */
async function putBack(
  to: GoingTo,
  id: string,
  person: Person,
  { now, camp, ways }: Back
): Promise<Response> {
  const found = await camp().findPoint(to);
  if (found === null) {
    return cantGoThere();
  }
  // Kept before anything is restored: if no answer ever reaches the owner, the way back is there.
  try {
    await ways().keepReverse({
      id,
      at: new Date(now()).toISOString(),
      undo: found.now
    });
  } catch (error) {
    return cantKeepWayBack(error);
  }
  let failed: unknown;
  try {
    await camp().goBackTo(found.target, id);
  } catch (error) {
    // The object stopping, as meant, or the call not getting there: the way back says which.
    failed = error;
  }
  let kept: Reverse | undefined;
  try {
    kept = (await ways().keptReverses()).find((one) => one.id === id);
  } catch (error) {
    logFailure("What happened to a way back could not be read", error);
    return cantTell(found.now);
  }
  if (kept === undefined) {
    return cantGoThere();
  }
  // Tried even when nobody knows whether it went back: new revisions do no harm.
  let read: boolean | undefined;
  for (let tries = 0; read === undefined && tries < TRIES; tries++) {
    try {
      read = await camp().finishGoingBack(person);
    } catch (error) {
      failed = error;
    }
  }
  if (!kept.done || read === undefined) {
    logFailure("Whether the camp was put back can't be told", failed);
    return cantTell(kept.undo);
  }
  console.warn("The camp was put back to an earlier moment");
  const reverse = { undo: kept.undo };
  return read
    ? Response.json(
        { answer: { reverse, words: `The camp was put back. ${UNDONE}` } },
        { headers: HEADERS }
      )
    : Response.json(
        {
          failure: {
            kind: "refused",
            problem: { says: "stillCantRead" },
            words: `The camp was put back, and this Shoresh still can't read it. ${UNDONE} Choose an earlier time.`
          },
          reverse
        },
        { status: 409, headers: HEADERS }
      );
}

/**
 * `POST /camp/go-back`: `{"to": "2026-07-06T14:30:00Z"}`, the `reverse` an earlier one answered, or
 * `{"list": true}` for every way back that was kept, should an answer have been lost.
 */
export async function goBack(
  request: Request,
  person: Person,
  back: Back
): Promise<Response> {
  const { setting, owner, now, ways } = back;
  if (setting !== "on") {
    return refusalInWords(
      403,
      "goBackOff",
      "Putting the camp back to an earlier time isn't turned on here."
    );
  }
  if (person.email !== owner) {
    return refusalInWords(
      403,
      "ownerOnly",
      "Only the person Shoresh was installed for can put the camp back."
    );
  }
  const bytes = await bytesOf(request, MOST_BYTES);
  if (bytes === null) {
    return refusal(413, "requestTooBig");
  }
  const to = goingTo(new TextDecoder().decode(bytes));
  if (to instanceof Response) {
    return to;
  }
  if (to === "list") {
    const all = await ways().keptReverses();
    return Response.json(
      {
        answer: {
          reverses: all.map(({ at, undo, done }) => ({ at, undo, done }))
        }
      },
      { headers: HEADERS }
    );
  }
  const id = crypto.randomUUID();
  try {
    if (!(await ways().claim(id, now()))) {
      return refusalInWords(
        409,
        "goingBackNow",
        "The camp is already being put back. Wait two minutes, then open it and look."
      );
    }
  } catch (error) {
    return cantKeepWayBack(error);
  }
  try {
    return await putBack(to, id, person, back);
  } finally {
    try {
      await ways().release(id);
    } catch (error) {
      logFailure("The turn at putting the camp back wasn't let go", error);
    }
  }
}
