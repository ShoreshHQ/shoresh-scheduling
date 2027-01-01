/**
 * The addresses an admin changes the camp's list of people with (requests.ts says who may ask). One
 * person a request, by one whole email. The owner named at install is on the list without being kept
 * on it (access/people.ts, `withOwner`), and nothing here changes them.
 */
import {
  readAs,
  record,
  text,
  type Shape
} from "../../../screens/records/shape.ts";
import { emailOf } from "../access/people.ts";
import { roleNamed } from "../access/roles.ts";
import type { Change, Changed } from "../storage/people.ts";
import { bytesOf } from "./body.ts";
import { answer, HEADERS, refusal, refusalInWords } from "./replies.ts";

/** One email and one role. */
const MOST_BYTES = 1000;
/** The longest email address there is. */
const email = text(254);

const named = record({ email });
const withRole = record({ email, role: text(20) });

/** The camp's object, as these addresses reach it (storage/camp.ts); null when it can't be done. */
export interface List {
  changePeople(change: Change): Promise<Changed | null>;
}

function read<T>(shape: Shape<T>, body: string): T | Response {
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return refusal(400, "requestNotJson");
  }
  const asked = readAs(shape, json);
  return "failure" in asked
    ? Response.json(asked, { status: 400, headers: HEADERS })
    : asked.answer;
}

const notAnEmail = (): Response =>
  refusalInWords(400, "notAnEmail", "That isn't an email address.");

/** The change a request asks for, or the no to answer it with. */
function changeIn(to: Change["to"], body: string): Change | Response {
  if (to === "remove") {
    const asked = read(named, body);
    if (asked instanceof Response) {
      return asked;
    }
    const who = emailOf(asked.email);
    return who === null ? notAnEmail() : { to, email: who };
  }
  const asked = read(withRole, body);
  if (asked instanceof Response) {
    return asked;
  }
  const who = emailOf(asked.email);
  if (who === null) {
    return notAnEmail();
  }
  const role = roleNamed(asked.role);
  return role === null
    ? refusal(400, "notARole", "role")
    : { to, email: who, role };
}

export async function changePeople(
  to: Change["to"],
  request: Request,
  owner: string,
  list: List
): Promise<Response> {
  const bytes = await bytesOf(request, MOST_BYTES);
  if (bytes === null) {
    return refusal(413, "requestTooBig");
  }
  const change = changeIn(to, new TextDecoder().decode(bytes));
  if (change instanceof Response) {
    return change;
  }
  const alreadyListed = (): Response =>
    refusalInWords(409, "alreadyListed", "They're already on the list.");
  if (change.email === owner) {
    return to === "add"
      ? alreadyListed()
      : refusalInWords(409, "ownerStays", "The owner can't be changed.");
  }
  const done = await list.changePeople(change);
  switch (done) {
    case "alreadyListed":
      return alreadyListed();
    case "notListed":
      return refusalInWords(404, "notListed", "They're not on the list.");
    case null:
      throw new Error("the camp's list of people can't be changed");
    default:
      return answer({ role: done.role });
  }
}
