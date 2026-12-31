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
  type Shape
} from "../../../screens/records/shape.ts";
import type { Person } from "../access/people.ts";
import { logFailure } from "../log.ts";
import type { GoingTo } from "../storage/go-back.ts";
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

const toTime = record({ to: moment });
const toBookmark = record({ undo: text(200) });

/** The request read, or the no to answer it with. */
function goingTo(body: string): GoingTo | Response {
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return refusal(400, "requestNotJson");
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
  askToGoBack(to: GoingTo): Promise<string | null>;
  /** False when the camp is back but this Shoresh can't read it. */
  finishGoingBack(person: Person): Promise<boolean>;
}

/** What the address needs of the install: its setting, its owner and the camp. */
export interface Back {
  /** `GO_BACK` (settings.ts). */
  readonly setting: string | undefined;
  readonly owner: string;
  /** The camp anew each time: a stopped object's stub can't be used again. */
  readonly camp: () => Reached;
}

/** `POST /camp/go-back`: `{"to": "2026-07-06T14:30:00Z"}`, or the `reverse` an earlier one answered. */
export async function goBack(
  request: Request,
  person: Person,
  { setting, owner, camp }: Back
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
  const undo = await camp().askToGoBack(to);
  if (undo === null) {
    return refusalInWords(
      409,
      "cantGoBackThere",
      "Shoresh can't put the camp back to then. Nothing was changed."
    );
  }
  const reverse = { undo };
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
          "Shoresh can't tell whether the camp was put back. Send the same request again, and keep open pages from saving until it answers."
      },
      reverse
    },
    { status: 500, headers: HEADERS }
  );
}
