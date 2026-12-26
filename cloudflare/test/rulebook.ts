/** The shared rulebook's week cases (rulebook/README.md), as the Worker is asked and must answer. */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const CASES = path.resolve(import.meta.dirname, "../../rulebook/cases");

type Fields = Record<string, unknown>;

function fieldsOf(value: unknown, what: string): Fields {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`${what} is not a record`);
  }
  return Object.fromEntries(Object.entries(value));
}

function listOf(value: unknown, what: string): unknown[] {
  if (!Array.isArray(value)) {
    throw new Error(`${what} is not a list`);
  }
  return value.map((entry: unknown) => entry);
}

function read(...file: string[]): Fields {
  const json: unknown = JSON.parse(
    readFileSync(path.join(CASES, ...file), "utf8")
  );
  return fieldsOf(json, file.join("/"));
}

/** JSON as the core writes it: every record's keys in order, no spaces. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, held: unknown) =>
    typeof held === "object" && held !== null && !Array.isArray(held)
      ? Object.fromEntries(
          Object.entries(held).sort(([a], [b]) => (a < b ? -1 : 1))
        )
      : held
  );
}

/**
 * Whether a day's item is an elective set placed on the week. The case files tell by the id's
 * shape; the core is told by its platform, as `placed: true` (rulebook/README.md, "The
 * exception"). As the Rust runner does, the test stands in for the platform.
 */
function isPlaced(item: Fields): boolean {
  const name = item["id"] ?? item["name"];
  return (
    item["kind"] === "E" &&
    typeof name === "string" &&
    /^[a-zA-Z0-9]{15}(?:[a-zA-Z0-9]{3})?$/.test(name)
  );
}

/** A week's days with every placed elective set marked. */
function marked(days: unknown): unknown {
  return Array.isArray(days)
    ? days.map((value: unknown) => {
        const day = fieldsOf(value, "a day");
        return Array.isArray(day["items"])
          ? {
              ...day,
              items: day["items"].map((entry: unknown) => {
                const item = fieldsOf(entry, "an item");
                return isPlaced(item) ? { ...item, placed: true } : item;
              })
            }
          : day;
      })
    : days;
}

/** The record with `days` (and the like) marked, where it has them. */
function withMarks(record: Fields, names: readonly string[]): Fields {
  return Object.fromEntries(
    Object.entries(record).map(([name, value]) => [
      name,
      names.includes(name) ? marked(value) : value
    ])
  );
}

export interface WeekCase {
  readonly id: string;
  /** The request's text. */
  readonly ask: string;
  /** The reply's text, to the byte. */
  readonly reply: string;
}

/** Each week case's count of the work its build did, by id: null where setup stopped it. */
export function workCounts(): Map<unknown, unknown> {
  return new Map(
    listOf(read("work.json")["work"], "work").map((entry) => {
      const [id, count] = listOf(entry, "a work entry");
      return [id, count];
    })
  );
}

export function weekFiles(): string[] {
  return readdirSync(path.join(CASES, "week"))
    .filter((name) => name.endsWith(".json"))
    .sort();
}

export function weekCases(
  file: string,
  work: Map<unknown, unknown>
): WeekCase[] {
  return listOf(read("week", file)["cases"], "cases").map((entry) => {
    const { id, camp, week } = fieldsOf(entry, "a case");
    if (typeof id !== "string" || !work.has(id)) {
      throw new Error(`${file}: a case has no id, or no count of its work`);
    }
    const count = work.get(id);
    return {
      id,
      ask: JSON.stringify({
        call: "generate",
        camp: withMarks(fieldsOf(camp, "a camp"), ["days", "imported"])
      }),
      reply: canonical({
        answer: {
          ...withMarks(fieldsOf(week, "a week"), ["days"]),
          ...(count === null ? {} : { ruleChecks: count })
        }
      })
    };
  });
}

/** Without `gone` and a time block's `kind`: the grid Salesforce sends has them, the core never reads them. */
export function plain(json: string): unknown {
  return JSON.parse(json, function (this: unknown, name, value: unknown) {
    return (name === "gone" && value === false) ||
      (name === "kind" && value === null)
      ? undefined
      : value;
  });
}
