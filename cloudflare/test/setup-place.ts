/** A camp with nothing in it in the real Worker, as the shared setup cases want one. */
import type { Day } from "../../screens/records/records.ts";
import type { SetupUnderTest } from "../../screens/records/test/setup-cases.ts";
import type { SetupWords } from "../../screens/setup/words.ts";
import type { LocalCamp } from "../local/camp.ts";
import type { Value } from "../local/tables.ts";
import type { Place } from "./place.ts";

const json = (value: Value | undefined): unknown =>
  JSON.parse(typeof value === "string" ? value : "null");

export function setupUnderTest(
  place: Place,
  words: SetupWords,
  local: LocalCamp = place.camp()
): SetupUnderTest {
  const query = async (
    text: string,
    ...values: Value[]
  ): Promise<Record<string, Value>[]> =>
    (await local.run({ query: text, values }))[0]?.rows ?? [];
  return {
    setup: local.setup,
    records: local.records,
    again: async () => {
      await local.restart();
      return local.setup;
    },
    words,
    schedules: async () => {
      const weeks = await query(
        `SELECT "season", "program", "week" FROM "schedule" ORDER BY "week"`
      );
      const days = await query(`SELECT * FROM "scheduleDay" ORDER BY "date"`);
      return weeks.map(({ season, program, week }) => ({
        season: String(season),
        program: String(program),
        week: String(week),
        days: days
          .filter((day) => day["week"] === week && day["season"] === season)
          .map(
            ({ date, blocks, groups, items, rows, locks }) =>
              ({
                date,
                blocks: json(blocks),
                groups: json(groups),
                items: json(items),
                rows: json(rows),
                locks: json(locks)
              }) as Day
          )
      }));
    },
    place: async (week, { id, name }) => {
      const [day] = await query(
        `SELECT "date", "rows" FROM "scheduleDay" WHERE "week" = ? ORDER BY "date"`,
        week
      );
      const [first = "", ...others] = json(day?.["rows"]) as string[];
      await query(
        `UPDATE "scheduleDay" SET "items" = ?, "rows" = ? WHERE "week" = ? AND "date" = ?`,
        JSON.stringify([{ kind: "A", id, name }]),
        JSON.stringify([`1${first}`, ...others]),
        week,
        day?.["date"] ?? null
      );
    },
    moveUnchecked: async (fixedActivity, timeBlock) => {
      await query(
        `UPDATE "fixedActivity" SET "timeBlock" = ?, "lastTimeBlock" = ? WHERE "id" = ?`,
        timeBlock,
        timeBlock,
        fixedActivity
      );
    }
  };
}
