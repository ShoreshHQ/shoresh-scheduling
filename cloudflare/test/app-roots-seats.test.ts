/** Roots' table shown before its elective seats, on the app's page (app/page/roots-seats.ts). */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { rootsSeatsFrom, showWithSeats } from "../app/page/roots-seats.ts";

const TABLE = { shownWeekId: "w1" };
const SHORT = { seats: [], shortSeats: [{ name: "Ropes Course" }] };
const FULL = { seats: [], shortSeats: [] };

/** What is shown for a season, in order, when its seats are read so. */
async function shown(
  season: string,
  read: () => Promise<Record<string, unknown>>
): Promise<unknown[]> {
  const tables: unknown[] = [];
  rootsSeatsFrom((asked) => {
    assert.equal(asked, season);
    // The table was shown before anything was waited for.
    assert.equal(tables.length, 1);
    return read();
  });
  await showWithSeats(season, TABLE, (table) => tables.push(table));
  return tables;
}

describe("Roots' seats, after its table", () => {
  it("are shown when they come, and stay until they are read again", async () => {
    assert.deepEqual(await shown("one", () => Promise.resolve(SHORT)), [
      { ...TABLE, seatsComing: true },
      { ...TABLE, ...SHORT }
    ]);
    // The short elective isn't gone meanwhile, nor when the next read fails.
    assert.deepEqual(
      await shown("one", () => Promise.reject(new Error("no core"))),
      [
        { ...TABLE, ...SHORT, seatsComing: true },
        { ...TABLE, ...SHORT, seatsUnread: true }
      ]
    );
    assert.deepEqual(await shown("one", () => Promise.resolve(FULL)), [
      { ...TABLE, ...SHORT, seatsComing: true },
      { ...TABLE, ...FULL }
    ]);
  });

  it("are never another season's", async () => {
    await shown("two", () => Promise.resolve(SHORT));
    assert.deepEqual(
      await shown("three", () => Promise.reject(new Error("no core"))),
      [
        { ...TABLE, seatsComing: true },
        { ...TABLE, seatsUnread: true }
      ]
    );
    assert.deepEqual((await shown("two", () => Promise.resolve(FULL)))[0], {
      ...TABLE,
      ...SHORT,
      seatsComing: true
    });
  });
});
