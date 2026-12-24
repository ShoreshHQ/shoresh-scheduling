/** The people a camp lets use Shoresh. Being let in by Cloudflare Access is not enough alone. */
import { roleNamed, type Role } from "./roles.ts";

/** One person as kept: the role is a word until `roleNamed` has read it. */
export interface Listed {
  readonly email: string;
  readonly role: string;
}

/** Where the list is kept: the camp's Durable Object, or a test's own. Throws when it can't be read. */
export interface People {
  all(): Promise<readonly Listed[]>;
}

/**
 * The list the camp keeps. It is read again for every request and never held on to, so someone taken
 * off it is refused at their next one.
 */
export function listFrom(camp: {
  people(): Promise<readonly Listed[] | null>;
}): People {
  return {
    all: async () => {
      const listed = await camp.people();
      if (listed === null) {
        throw new Error("the camp's list of people can't be read");
      }
      return listed;
    }
  };
}

export interface Person {
  readonly email: string;
  readonly role: Role;
}

/** One whole address: not a list, a domain or a pattern, so no setting can name "everyone". */
const EMAIL = /^[^\s@,;*?<>]+@[^\s@,;*?<>]+\.[^\s@,;*?<>]+$/;

/**
 * An email as Shoresh compares it, or null when it isn't one. Only A to Z are made small: making
 * every letter small turns some foreign letters into plain ones, and one person into another.
 */
export function emailOf(text: unknown): string | null {
  return typeof text === "string" && EMAIL.test(text)
    ? text.replace(/[A-Z]/g, (letter) => letter.toLowerCase())
    : null;
}

/**
 * The list with the owner named at install on it, always an admin whatever the list says, so a camp
 * can't lock itself out.
 */
export function withOwner(owner: string, people: People): People {
  return {
    all: async () => [
      { email: owner, role: "admin" },
      ...(await people.all()).filter(({ email }) => emailOf(email) !== owner)
    ]
  };
}

/**
 * Who has this email, or null for nobody Shoresh knows. The owner is known without the list, so one
 * that can't be read doesn't lock them out.
 */
export async function personWith(
  email: string,
  owner: string,
  people: People
): Promise<Person | null> {
  if (email === owner) {
    return { email, role: "admin" };
  }
  const [found, another] = (await people.all()).filter(
    (listed) => emailOf(listed.email) === email
  );
  // Listed twice is a slip, and may name two roles: nobody guesses which.
  if (found === undefined || another !== undefined) {
    return null;
  }
  const role = roleNamed(found.role);
  return role === null ? null : { email, role };
}
