/** What the family asks of the Rust core: the learned answers' rules, held there once (core/engine/src/learned.rs). */
import {
  readAs,
  record,
  typed,
  type Shape
} from "../../../../screens/records/shape.ts";
import type { CampInTab } from "./camp.ts";
import type { FullSetup } from "./setup-rows.ts";

export type Reply =
  | { readonly answer: unknown }
  | {
      readonly failure: {
        readonly kind: string;
        readonly problem?: {
          readonly says: string;
          readonly [about: string]: unknown;
        };
      };
    };

export type Ask = (call: string, fields: object) => Promise<Reply>;

/** One request to the core, and its reply read. A reply that isn't one stops the call. */
export const askerOf =
  ({ askCoreRaw }: Pick<CampInTab, "askCoreRaw">): Ask =>
  async (call, fields) => {
    const reply: unknown = JSON.parse(
      await askCoreRaw(JSON.stringify({ call, ...fields }))
    );
    if (typeof reply !== "object" || reply === null) {
      throw new Error(`the core's reply to ${call} isn't one`);
    }
    return reply as Reply;
  };

/**
 * What the core answered, read as `shape` says, or the sentence of why it refused. A reply of a
 * shape the core was never meant to give stops the call.
 */
export async function answered<T>(
  ask: Ask,
  call: string,
  fields: object,
  shape: Shape<T>
): Promise<{ readonly answer: T } | { readonly says: string }> {
  const reply = await ask(call, fields);
  if ("failure" in reply) {
    return { says: reply.failure.problem?.says ?? reply.failure.kind };
  }
  const read = readAs(shape, reply.answer);
  if ("failure" in read) {
    throw new Error(`the core's reply to ${call} isn't as expected`);
  }
  return { answer: read.answer };
}

interface Named {
  readonly id: string;
  readonly name: string;
}
const named = (rows: readonly Named[]): Named[] =>
  rows.map(({ id, name }) => ({ id, name }));

/**
 * The names the camp has set up now, as the core's learned screen reads them
 * (`learned_screen/spell.rs`: each record `{ id, name }`, a division also `noDivision`).
 */
export function namesOf(setup: FullSetup): object {
  return {
    programs: setup.programs.map((program) => {
      const its = <T extends { readonly program: string }>(
        rows: readonly T[]
      ): T[] => rows.filter((one) => one.program === program.id);
      return {
        program: { id: program.id, name: program.name },
        timeBlocks: named(its(setup.timeBlocks)),
        fixedActivities: named(its(setup.fixedActivities)),
        recurringActivities: named(its(setup.recurringActivities)),
        divisions: its(setup.divisions).map((division) => ({
          division: {
            id: division.id,
            name: division.name,
            noDivision: division.noDivision
          },
          groups: named(setup.groups.filter((g) => g.division === division.id))
        }))
      };
    }),
    locationTypes: named(setup.locationTypes),
    locations: named(setup.locations),
    activities: named(setup.activities),
    weeks: named(setup.weeks)
  };
}

/** A name as a question writes it, bars and backslashes escaped: the core's `keyPart`. */
export async function part(ask: Ask, value: string | null): Promise<string> {
  const said = await answered(
    ask,
    "keyPart",
    { value },
    record({ value: typed })
  );
  if ("says" in said) {
    throw new Error(`the core refused keyPart: ${said.says}`);
  }
  return said.answer.value;
}
