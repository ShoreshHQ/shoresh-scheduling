import { toldApart } from "./reading";
import { askedFor } from "./asked";
import { UNREAD } from "./chosenWords";

const byName = (a, b) => (a.name || "").localeCompare(b.name || "", "en");
function wordsOf({ count, seats }) {
  return seats === null ? String(count) : `${count} of ${seats}`;
}
/** A tile over its seats says so to a reader, in the words its seat cell uses (no dot draws it). */
const tileOf = (t) => (cell) => ({
  id: cell.offering.id,
  name: cell.offering.name,
  words: wordsOf(cell),
  over: !!cell.over,
  overWords: cell.over ? `over its ${t.pIn("Seats")}` : ""
});

/**
 * One elective at one time, to work in (ELECT-6.8): who has no seat then, who is placed there, and
 * who chose it and is placed elsewhere; the search also finds everyone else placed then. cellKey:
 * the board's cell.
 *
 * Returns null when the cell is gone, else { offeringId, name, when, timeKey, day, blockId, own, people,
 * unread, tiles }: own is this elective as a tile, tiles the others offered then, in the board's
 * order. unread: what to say when nobody's choices are known, so nor is who chose it; else "".
 */
export function electiveAt(run, board, cellKey, t) {
  const cells = board.offeringRows.flatMap((row) => row.cells);
  const cell = cells.find((one) => one.key === cellKey && one.offered);
  if (!cell) return null;
  const { column, offering } = cell;
  const { time } = column;
  const apart = toldApart(run, t);

  const personOf = (camper) => {
    const placed = board.seatAt.get(`${camper.id}|${time.key}`);
    const at = placed && placed.offering;
    // A lock that no longer applies then: no seat there, but Assign leaves it be until unlocked.
    const isHeld = board.problems.stray.some(
      ({ camper: { id }, seat }) =>
        id === camper.id &&
        seat.day === time.day &&
        seat.blockId === time.blockId
    );
    return {
      camperId: camper.id,
      name: camper.name,
      apart: apart.get(camper.id) || "",
      isPlaced: !!placed,
      at: at ? at.id : null,
      choseIt: !!board.chosen.rankAt(camper.id, time.key, offering.activityId),
      locked: isHeld || (!!placed && !!placed.seat.locked)
    };
  };

  return {
    offeringId: offering.id,
    name: offering.name,
    when: column.label,
    timeKey: time.key,
    day: time.day,
    blockId: time.blockId,
    own: tileOf(t)(cell),
    people: run.campers
      .filter((camper) =>
        run.timesOf(camper).some(({ key }) => key === time.key)
      )
      .map(personOf)
      .sort(byName),
    unread: board.chosen.known ? "" : UNREAD,
    tiles: cells
      .filter(
        (one) =>
          one.offered &&
          one.column.key === column.key &&
          one.offering.id !== offering.id
      )
      .map(tileOf(t))
  };
}

/**
 * The camper's panel (asked.js) in the pop-out of one elective (at: electiveAt), with where they
 * are then when they are placed elsewhere and no tick already says it. Their list says the rest.
 */
export function askedAt(run, board, camperId, at, t) {
  const asked = askedFor(run, board.seatAt, camperId, t);
  const placed = board.seatAt.get(`${camperId}|${at.timeKey}`);
  const offering = placed && placed.offering;
  if (!offering || offering.id === at.offeringId) return { ...asked, now: "" };
  // A tick on what they asked for at another time says nothing of this one.
  const ticked = asked.lists
    .filter(({ key }) => key === "week" || key === at.timeKey)
    .some(({ rows }) =>
      rows.some(({ got, name }) => got && name === offering.name)
    );
  return { ...asked, now: ticked ? "" : `Now in ${offering.name}` };
}
