/**
 * Roots' elective seats (lwc/roots/seats.js) on this page: the Rust core counts them, and its file may
 * still be coming, so the table is shown at once and its seats when they come. app/build.ts puts this in
 * that file's place.
 */
import type { Row } from "../door/shared/here.ts";

type Read = (season: string) => Promise<Row>;
let read: Read = () => Promise.reject(new Error("nothing reads the seats"));
/** Where they are read from (start.ts). */
export function rootsSeatsFrom(from: Read): void {
  read = from;
}

/**
 * Each season's as last read, shown until they are read again, as the rest of the table is: a card for a
 * short elective isn't taken from the hand and dealt again each time Roots is shown.
 */
const last = new Map<string, Row>();

/**
 * Calls `show` with the table, `seatsComing`, then again with its seats, or with `seatsUnread`. Roots
 * doesn't wait for it, so a failure is shown, never thrown.
 */
export async function showWithSeats(
  season: string,
  table: Row,
  show: (table: Row) => void
): Promise<void> {
  const before = { ...table, ...last.get(season) };
  // Where none were ever read, their picture waits in grey (page.css) and claims no seats.
  // No page at all where its tests run.
  const page =
    typeof document === "undefined" ? undefined : document.body.dataset;
  if (page !== undefined && !last.has(season)) {
    page["seats"] = "coming";
  }
  show({ ...before, seatsComing: true });
  const seats = await read(season).catch(() => null);
  delete page?.["seats"];
  if (seats === null) {
    show({ ...before, seatsUnread: true });
    return;
  }
  last.set(season, seats);
  show({ ...table, ...seats });
}
