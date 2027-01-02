/**
 * Reads what came from outside (a request, a reply) into the types the rest works with, or says
 * which field was wrong. A record must have exactly its own fields: one more or one fewer means the
 * two sides disagree about it, and dropping it unsaid would lose what a camp typed.
 */
import { refused, type Failure } from "./failure.ts";

/** Reads one value; `at` is where it was, such as `days[0].rows[2]`. */
export type Shape<T> = (value: unknown, at: string) => T;
export type Of<S> = S extends Shape<infer T> ? T : never;

/** Thrown inside a reading and caught by `readAs`; it never leaves this file. */
class Unreadable extends Error {
  readonly says: string;
  readonly field: string;
  constructor(says: string, field: string) {
    super(says);
    this.says = says;
    this.field = field;
  }
}

function wrong(at: string): never {
  throw new Unreadable("requestMissing", at);
}

function isFields(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Whether it is a record with this field, whatever the field holds: which of two records it is. */
export function hasField(value: unknown, field: string): boolean {
  return isFields(value) && Object.hasOwn(value, field);
}

/**
 * Text of 1 to `most` characters, not all spaces, and none of them half an emoji: a camp's own
 * tables can't hold one, and would change it unsaid.
 */
export function text(most: number): Shape<string> {
  return (value, at) =>
    typeof value === "string" &&
    value.length <= most &&
    value.trim() !== "" &&
    value.isWellFormed()
      ? value
      : wrong(at);
}

/** Text just as someone typed it: any length, or blank; what is wrong with it is a rule's to say. */
export const typed: Shape<string> = (value, at) =>
  typeof value === "string" && value.isWellFormed() ? value : wrong(at);

/** What `shape` reads, or "" where nothing was typed. */
export function orBlank<T>(shape: Shape<T>): Shape<T | ""> {
  return (value, at) => (value === "" ? "" : shape(value, at));
}

/**
 * An id: opaque, compared exactly, never read for meaning. None has a "|" or a NUL in it: the core joins
 * ids with one or the other, so two cells or places could be taken for each other.
 */
export const id: Shape<string> = (value, at) =>
  /[|\0]/.test(text(100)(value, at)) ? wrong(at) : (value as string);

export function matching(pattern: RegExp): Shape<string> {
  return (value, at) =>
    typeof value === "string" && pattern.test(value) ? value : wrong(at);
}

/** A real calendar date, `2026-07-06`. */
export const date: Shape<string> = (value, at) => {
  const day = matching(/^\d{4}-\d{2}-\d{2}$/)(value, at);
  const time = Date.parse(`${day}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(day)
    ? day
    : wrong(at);
};

/** A clock time, `09:45`. */
export const clock = matching(/^(?:[01]\d|2[0-3]):[0-5]\d$/);

export function whole(least: number, most: number): Shape<number> {
  return (value, at) =>
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= least &&
    value <= most
      ? value
      : wrong(at);
}

export const yes: Shape<boolean> = (value, at) =>
  typeof value === "boolean" ? value : wrong(at);

/** Every word some field must be one of: the kept samples hold each (cloudflare/test/safe-updates.test.ts). */
export const LISTED = new Set<string>();

export function oneOf<const T extends string>(...words: T[]): Shape<T> {
  for (const word of words) {
    LISTED.add(word);
  }
  return (value, at) => words.find((word) => word === value) ?? wrong(at);
}

export const nothing: Shape<null> = (value, at) =>
  value === null ? null : wrong(at);

export function orNull<T>(shape: Shape<T>): Shape<T | null> {
  return (value, at) => (value === null ? null : shape(value, at));
}

export function list<T>(shape: Shape<T>, most: number): Shape<T[]> {
  return (value, at) =>
    Array.isArray(value) && value.length <= most
      ? value.map((entry: unknown, i) => shape(entry, `${at}[${String(i)}]`))
      : wrong(at);
}

/** A short row of texts, of one of these lengths. */
export function texts(...lengths: number[]): Shape<string[]> {
  return (value, at) => {
    const row = list(text(100), Math.max(...lengths))(value, at);
    return lengths.includes(row.length) ? row : wrong(at);
  };
}

type Shapes = Record<string, Shape<unknown>>;

/** The shape of a record: `fields` names them, `shapes` reads each. */
export type RecordShape<S extends Shapes> = Shape<{
  readonly [K in keyof S]: Of<S[K]>;
}> & { readonly fields: readonly string[]; readonly shapes: S };

/** A record with exactly these fields. */
export function record<S extends Shapes>(shapes: S): RecordShape<S> {
  const fields = Object.keys(shapes);
  const read: Shape<{ readonly [K in keyof S]: Of<S[K]> }> = (value, at) => {
    if (!isFields(value)) {
      return wrong(at);
    }
    const inside = (name: string): string =>
      at === "" ? name : `${at}.${name}`;
    const extra = Object.keys(value).find((name) => !fields.includes(name));
    if (extra !== undefined) {
      throw new Unreadable("unknownField", inside(extra));
    }
    // Every name is read with its own shape, so the record is S's; TypeScript can't follow a loop.
    return Object.fromEntries(
      Object.entries(shapes).map(([name, shape]) => [
        name,
        shape(value[name], inside(name))
      ])
    ) as { readonly [K in keyof S]: Of<S[K]> };
  };
  return Object.assign(read, { fields, shapes });
}

/** The same record with these fields as well, or read another way where it has them already. */
export function recordAnd<S extends Shapes, M extends Shapes>(
  base: { readonly shapes: S },
  more: M
): RecordShape<Omit<S, keyof M> & M> {
  return record({ ...base.shapes, ...more });
}

/** One of several records, told apart by the field `by`. */
export function kindsOf<S extends Record<string, Shape<unknown>>>(
  by: string,
  shapes: S
): Shape<Of<S[keyof S]>> {
  return (value, at) => {
    const kind = isFields(value) ? value[by] : undefined;
    const shape =
      typeof kind === "string" && Object.hasOwn(shapes, kind)
        ? shapes[kind]
        : undefined;
    return shape === undefined
      ? wrong(isFields(value) ? (at === "" ? by : `${at}.${by}`) : at)
      : (shape(value, at) as Of<S[keyof S]>);
  };
}

/** Taken as it is, for whoever reads it next. */
export const anything: Shape<unknown> = (value) => value;

/** The shape of the rest of a value written in this `format`; any other says `says`, and isn't read. */
export function ofFormat<T>(
  format: number,
  says: string,
  shape: Shape<T>
): Shape<T> {
  return (value, at) => {
    const { format: written, ...rest } = isFields(value) ? value : {};
    if (written !== format) {
      throw new Unreadable(says, "format");
    }
    return shape(rest, at);
  };
}

/** For a value that comes to more than is ever kept. */
export function tooBig(at: string): never {
  throw new Unreadable("requestTooBig", at);
}

export function readAs<T>(
  shape: Shape<T>,
  value: unknown
): { readonly answer: T } | { readonly failure: Failure } {
  try {
    return { answer: shape(value, "") };
  } catch (error) {
    if (error instanceof Unreadable) {
      return refused(error.says, { field: error.field });
    }
    throw error;
  }
}
