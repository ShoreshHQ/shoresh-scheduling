/**
 * The camp's list of people in its own table (migrations.ts, `person`). Emails are matched whatever
 * their capitals: the column is NOCASE. Who may change it, and what is an email or a role, is the
 * caller's to check (requests/people.ts).
 */
import type { Listed, Person } from "../access/people.ts";

export type Change =
  | {
      readonly to: "add";
      readonly email: string;
      readonly role: Person["role"];
    }
  | {
      readonly to: "setRole";
      readonly email: string;
      readonly role: Person["role"];
    }
  | { readonly to: "remove"; readonly email: string };

/** Done, with the role on the row it wrote or took off; or why not. */
export type Changed = { readonly role: string } | "alreadyListed" | "notListed";

export function everyone(sql: SqlStorage): Listed[] {
  return sql
    .exec<{ email: string; role: string }>(
      `SELECT "email", "role" FROM "person" ORDER BY "email"`
    )
    .toArray();
}

/** One statement each: done whole, or not at all. */
export function changeList(sql: SqlStorage, change: Change): Changed {
  const { to, email } = change;
  const [query, ...values] =
    to === "add"
      ? [
          `INSERT INTO "person" ("email", "role") VALUES (?, ?) ON CONFLICT DO NOTHING RETURNING "role"`,
          email,
          change.role
        ]
      : to === "setRole"
        ? [
            `UPDATE "person" SET "role" = ? WHERE "email" = ? RETURNING "role"`,
            change.role,
            email
          ]
        : [`DELETE FROM "person" WHERE "email" = ? RETURNING "role"`, email];
  const [done] = sql.exec<{ role: string }>(query, ...values).toArray();
  if (done !== undefined) {
    return { role: done.role };
  }
  return to === "add" ? "alreadyListed" : "notListed";
}
