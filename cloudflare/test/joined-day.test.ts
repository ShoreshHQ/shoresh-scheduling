/**
 * A week saved with a time block or a group twice, once its days are joined (INGEST-4.20,
 * staticresources/JoinExamples.json), is built by the core with every locked cell as it was. The core
 * finds a cell by its group and time block, so on the days as they were saved it changes some.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
  generateRequest,
  type BuiltWeek
} from "../../screens/records/generate.ts";
import type { CampWeek, Day } from "../../screens/records/records.ts";
import { benchCamp } from "../local/made-up.ts";
import { answerTo } from "./engine.ts";

/** A day in the stored format (ScheduleGrid.cls). */
interface Stored {
  readonly b: readonly [id: string, name: string, start: string, end: string][];
  readonly g: readonly [id: string, name: string][];
  readonly i: readonly [kind: string, id: string, name: string][];
  readonly r: readonly string[];
}
interface Example {
  readonly name: string;
  readonly joined: Stored;
}
const { cases } = JSON.parse(
  readFileSync(
    path.resolve(
      import.meta.dirname,
      "../../force-app/main/default/staticresources/JoinExamples.json"
    ),
    "utf8"
  )
) as { cases: readonly Example[] };

const camp = benchCamp("small");

/** The day on each date of the made-up camp's week, every cell that holds something locked. */
function daysOf({ b, g, i, r }: Stored): Day[] {
  return camp.schedule.days.map(({ date }) => ({
    date,
    blocks: b.map(([id, name, startTime, endTime]) => ({
      id,
      name,
      startTime,
      endTime
    })),
    groups: g.map(([id, name]) => ({ id, name })),
    items: i.map(([kind, id, name]) => ({
      kind: kind as Day["items"][number]["kind"],
      id: id === "" ? null : id,
      name
    })),
    rows: [...r],
    locks: r.map((row) =>
      row
        .split(",")
        .map((cell) => (cell === "" ? "" : "1"))
        .join(",")
    )
  }));
}

/** The made-up camp with these days, and their time blocks, groups and activities as its setup. */
function campWith(days: Day[]): CampWeek {
  const [day] = days;
  const [group] = camp.groups;
  const [block] = camp.timeBlocks;
  const [activity] = camp.activities;
  assert.ok(day && group && block && activity);
  const once = <T extends { readonly id: string | null }>(
    all: readonly T[]
  ) => [...new Map(all.map((one) => [one.id, one])).values()];
  return {
    ...camp,
    groups: once(day.groups).map((one) => ({ ...group, ...one })),
    timeBlocks: once(day.blocks).map((one) => ({ ...block, ...one })),
    activities: ["swim", "art", "music"].map((id) => ({
      ...activity,
      id,
      name: id
    })),
    eligibilities: [],
    schedule: { ...camp.schedule, days }
  };
}

/** What each cell of a row holds, by its record, or its name with none: what carries on, too. */
function held(
  row: string,
  items: readonly { readonly id?: string | null; readonly name: string }[]
): string[] {
  let at = "";
  return row.split(",").map((cell) => {
    at = cell === "^" ? at : cell;
    const item = items[Number(at) - 1];
    return at === "" ? "" : (item?.id ?? item?.name ?? "?");
  });
}

describe("INGEST-4.20: a day saved with a time block or a group twice, joined", () => {
  assert.ok(cases.length > 0);
  for (const { name, joined } of cases) {
    it(`is built with its locked cells as they were: ${name}`, () => {
      const days = daysOf(joined);
      const built = answerTo(generateRequest(campWith(days), 1)) as BuiltWeek;
      assert.equal(built.days.length, days.length);
      days.forEach((day, d) => {
        day.rows.forEach((row, g) => {
          const now = held(
            built.days[d]?.rows[g] ?? "",
            built.days[d]?.items ?? []
          );
          held(row, day.items).forEach((was, b) => {
            if (was !== "") {
              assert.equal(
                now[b],
                was,
                `${day.date}, row ${String(g)}, cell ${String(b)}`
              );
            }
          });
        });
      });
    });
  }
});
