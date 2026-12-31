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
import type { GoingTo, Reverse } from "../storage/go-back.ts";
import { bytesOf } from "./body.ts";
import { HEADERS, refusal, refusalInWords } from "./replies.ts";

/** How far back Cloudflare's history goes. */
const MOST_BACK = 30 * 24 * 60 * 60 * 1000;
/** A request is one time or one bookmark. */
const MOST_BYTES = 1000;
/** The first stops the camp; the next finds it put back. The rest are for one that didn't answer. */
const TRIES = 4;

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
  goBackTo(bookmark: string): Promise<string | null>;
  /** False when the camp is back but this Shoresh can't read it. */
  finishGoingBack(person: Person): Promise<boolean>;
}

/** The object that holds the ways back (storage/camp.ts, `theWayBack`). */
interface Ways {
  keepReverse(reverse: Reverse): Promise<void>;
  keptReverses(): Promise<Reverse[]>;
}

/** What the address needs of the install: its setting, its owner and the two objects. */
export interface Back {
  /** `GO_BACK` (settings.ts). */
  readonly setting: string | undefined;
  readonly owner: string;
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

/**
 * `POST /camp/go-back`: `{"to": "2026-07-06T14:30:00Z"}`, the `reverse` an earlier one answered, or
 * `{"list": true}` for every way back that was kept, should an answer have been lost.
 */
export async function goBack(
  request: Request,
  person: Person,
  { setting, owner, camp, ways }: Back
): Promise<Response> {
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
    return Response.json(
      { answer: { reverses: await ways().keptReverses() } },
      { headers: HEADERS }
    );
  }
  const found = await camp().findPoint(to);
  if (found === null) {
    return cantGoThere();
  }
  // Kept before anything is restored: if no answer ever reaches the owner, the way back is there.
  const at = new Date().toISOString();
  try {
    await ways().keepReverse({ at, undo: found.now });
  } catch (error) {
    logFailure("A way back could not be kept", error);
    return refusalInWords(
      503,
      "cantKeepWayBack",
      "Shoresh couldn't keep a way back, so it changed nothing. Try again."
    );
  }
  const undo = await camp().goBackTo(found.target);
  if (undo === null) {
    return cantGoThere();
  }
  const reverse = { undo };
  // The exact moment, in place of the one just before it.
  try {
    await ways().keepReverse({ at, undo });
  } catch (error) {
    logFailure("The exact way back could not be kept", error);
  }
  let failed: unknown;
  for (let tries = 0; tries < TRIES; tries++) {
    try {
      const read = await camp().finishGoingBack(person);
      console.warn("The camp was put back to an earlier moment");
      return read
        ? Response.json({ answer: { reverse } }, { headers: HEADERS })
        : Response.json(
            {
              failure: {
                kind: "refused",
                problem: { says: "stillCantRead" },
                words:
                  "The camp was put back, and this Shoresh still can't read it. Choose an earlier time."
              },
              reverse
            },
            { status: 409, headers: HEADERS }
          );
    } catch (error) {
      // The first is the object stopping, as meant.
      failed = error;
    }
  }
  logFailure("The camp did not come back from being put back", failed);
  return Response.json(
    {
      failure: {
        kind: "unexplained",
        words:
          "Shoresh can't tell whether the camp was put back. Open it and look. Sending the reverse below takes it back."
      },
      reverse
    },
    { status: 500, headers: HEADERS }
  );
}
