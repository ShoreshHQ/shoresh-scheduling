import { bunkName, rankAt } from "./seats";
import { askedFor } from "./asked";

const byName = (a, b) => (a.name || "").localeCompare(b.name || "", "en");

/**
 * One elective at one time, to work in (ELECT-6.8): who is placed there, who chose it and is
 * placed elsewhere then, who has no seat then, everyone else with that time (found by the search),
 * and the other electives offered then. cellKey: the board's cell.
 *
 * Returns null when the cell is gone, else { offeringId, name, when, day, blockId, count, seats,
 * over, groups: [{ key, heading, searched, people }], tiles }.
 */
export function electiveAt(run, board, cellKey, t) {
  const cells = board.offeringRows.flatMap((row) => row.cells);
  const cell = cells.find((one) => one.key === cellKey && one.offered);
  if (!cell) return null;
  const { column, offering } = cell;
  const { time } = column;

  const personOf = (camper) => {
    const placed = board.seatAt.get(`${camper.id}|${time.key}`);
    const at = placed && placed.offering;
    const asked = askedFor(run, board.seatAt, camper.id, t, time.key);
    return {
      key: camper.id,
      camperId: camper.id,
      name: camper.name,
      bunk: camper.group
        ? bunkName(run, camper.group.name, camper.groupId)
        : `No ${t.sIn("Group")}`,
      isPlaced: !!placed,
      isHere: !!at && at.id === offering.id,
      choseIt: !!rankAt(
        board.choices,
        camper.id,
        time.key,
        offering.activityId
      ),
      where: at ? at.name : "",
      locked: !!placed && !!placed.seat.locked,
      note: camper.comment || "",
      noChoices: asked.unreadable
        ? "Choices couldn't be read"
        : asked.none
          ? "No choices"
          : "",
      choices: asked.lists.flatMap((list) =>
        list.rows.map((row) => ({
          ...row,
          key: `${list.key}|${row.key}`,
          name: list.heading ? `${row.name} (${list.heading})` : row.name
        }))
      )
    };
  };
  const everyone = run.campers
    .filter((camper) => run.timesOf(camper).some(({ key }) => key === time.key))
    .map(personOf)
    .sort(byName);
  const group = (key, heading, is, searched = false) => ({
    key,
    heading,
    searched,
    people: everyone.filter(is)
  });
  const elsewhere = (one) => one.isPlaced && !one.isHere;

  return {
    offeringId: offering.id,
    name: offering.name,
    when: column.label,
    day: time.day,
    blockId: time.blockId,
    count: cell.count,
    seats: cell.seats,
    over: !!cell.over,
    groups: [
      group("here", "Placed Here", (one) => one.isHere),
      group(
        "chose",
        "Chose It, Placed Elsewhere",
        (one) => elsewhere(one) && one.choseIt
      ),
      group("none", "Not Placed", (one) => !one.isPlaced),
      group(
        "rest",
        "Placed Elsewhere",
        (one) => elsewhere(one) && !one.choseIt,
        true
      )
    ],
    tiles: cells
      .filter(
        (one) =>
          one.offered &&
          one.column.key === column.key &&
          one.offering.id !== offering.id
      )
      .map((one) => ({
        id: one.offering.id,
        name: one.offering.name,
        words:
          one.seats === null
            ? String(one.count)
            : `${one.count} of ${one.seats}`,
        over: !!one.over
      }))
  };
}
