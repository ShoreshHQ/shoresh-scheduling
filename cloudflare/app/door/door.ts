/**
 * The door: what answers today's Apex calls on this page, over the camp this tab holds. Each family
 * of calls has a file of its own, and table.ts says which file is whose. A call nobody answers yet
 * is refused (calls.ts), never answered with something made up.
 */
import { isSafeAgain } from "./shared/again.ts";
import type { Door } from "./shared/calls.ts";
import type { CampInTab } from "./shared/camp.ts";
import { hereIn, type Here, type Row, type Wholes } from "./shared/here.ts";
import type { FILES } from "./table.ts";
import { setup } from "./setup.ts";
import { weeks } from "./weeks.ts";
import { handEdits } from "./hand-edits.ts";
import { versions } from "./versions.ts";
import { specialDays } from "./special-days.ts";
import { imports } from "./imports.ts";
import { electives } from "./electives.ts";
import { learned } from "./learned.ts";
import { settings } from "./settings.ts";

/** One family: the calls it answers, and its own part of the answers several share. */
export interface Family {
  readonly answers: Door;
  readonly parts?: {
    readonly [W in keyof Wholes]?: (about: Wholes[W]) => Row | Promise<Row>;
  };
}

export const FAMILIES: Readonly<
  Record<keyof typeof FILES, (here: Here) => Family>
> = {
  setup,
  weeks,
  "hand-edits": handEdits,
  versions,
  "special-days": specialDays,
  imports,
  electives,
  learned,
  settings
};

const isRow = (value: unknown): value is Row =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Two parts in one: what both have must itself be made of parts. */
function together(one: Row, other: Row): Row {
  const out: Record<string, unknown> = { ...one };
  for (const [name, value] of Object.entries(other)) {
    const before = out[name];
    if (!Object.hasOwn(out, name)) {
      out[name] = value;
    } else if (isRow(before) && isRow(value)) {
      out[name] = together(before, value);
    } else {
      throw new Error(`Two families both give ${name}.`);
    }
  }
  return out;
}

export function doorOver(
  camp: CampInTab,
  made: readonly ((here: Here) => Family)[] = Object.values(FAMILIES)
): Door {
  const here = hereIn(camp, async (which, about) => {
    const parts = await Promise.all(
      families.map(async ({ parts }) => (await parts?.[which]?.(about)) ?? {})
    );
    return parts.reduce(together, {});
  });
  const families = made.map((family) => family(here));
  const answers = families
    .map((family) => family.answers as Row)
    .reduce(together, {}) as Door;
  // No screen is told of anything that isn't written.
  return Object.fromEntries(
    Object.entries(answers).map(([name, answer]) => [
      name,
      (sent) => camp.whole(() => answer(sent), isSafeAgain(name, sent))
    ])
  );
}
