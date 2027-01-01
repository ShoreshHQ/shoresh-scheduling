/**
 * assign_elective_seats (API-1.67): Assign seats on the Elective seats screen, worked out here
 * exactly as the screen works it out. The run is read as the screen reads it (GET
 * /v1/assign_elective_seats: ElectiveSeatsController.openRun and the camp's words), the seats placed
 * with the screen's own modules (c/electiveSeats asking.js and c/electiveEngine,
 * shipped beside this file: planSeats), and
 * saved through the screen's own save (POST /v1/assign_elective_seats) with the run as the agent
 * read it (seen). Shoresh asks first (API-1.106): sent without confirm, nothing is saved and its
 * preview comes back as it is; the person's yes sends the same seats again with that confirm. The
 * answer is then the screen's own line, counted with its own board, or, while a large camp's
 * seats are still being written, Shoresh's own words saying so. The read behind that count is an
 * extra: where it can't be made, Shoresh's saved words say the count couldn't be read.
 */

const { changedSince } = require("./common");

// The seats are saved; only the count of them is missing.
const COUNT_UNREAD =
  "How many were placed couldn't be read this time: read_elective_seats_now shows the seats.";

async function assignElectiveSeats(
  capability,
  input,
  { read, send, extra, answer, load }
) {
  const fields = {};
  for (const field of ["season", "week", "elective_set"]) {
    if (input[field] !== undefined) fields[field] = input[field];
  }
  if (!String(input.seen ?? "").trim()) {
    return {
      ok: false,
      status: 400,
      text: "Send the seen read_elective_seats_now gave, so a change someone made since isn't replaced unseen."
    };
  }
  const readRun = () => read(capability.api, fields);
  const got = await readRun();
  if (got.status !== 200) return answer(got);
  const body = JSON.parse(got.body);
  const m = await load();
  if (
    `${body.view.run.id}:${body.view.revision}` !== String(input.seen).trim()
  ) {
    // Someone changed the seats since the agent read them: nothing was changed (409), in the
    // camp's Seat word (word walk W1).
    const seats = m.buildTerms(body.labels).pIn("Seats");
    return changedSince(
      `Someone changed the ${seats} since you read them, so nothing was changed. Read them again with read_elective_seats_now.`
    );
  }
  m.setDayNaming(body.dayNaming);
  const t = m.buildTerms(body.labels);
  const request = m.planSeats(body.view);
  const saved = await send(capability.api, {
    ...fields,
    seen: input.seen,
    seats: request.seats,
    dropped: request.dropped,
    closed: request.closedOfferingIds,
    ...(input.confirm === undefined ? {} : { confirm: input.confirm })
  });
  // Without confirm Shoresh saved nothing: its preview, to show the person.
  if (saved.status !== 200 || input.confirm === undefined) return answer(saved);
  // The screen's own line once saved: "Seats assigned: 18 of 20 placed."
  // An extra: the seats are saved, whatever becomes of this read.
  const after = await extra(null, async (at) => {
    const again = await at.read(capability.api, fields);
    return again.status === 200 ? JSON.parse(again.body) : null;
  });
  if (!after) {
    const done = answer(saved);
    return { ...done, text: `${done.text} ${COUNT_UNREAD}` };
  }
  // A large camp's seats are still being written (ADR 0018 choice 59): Shoresh's own words.
  if (after.view.save != null) return answer(saved);
  const board = m.buildBoard(m.readRun(after.view), t);
  return {
    ok: true,
    status: 200,
    text: `${board.counter.placed} of ${board.counter.total} placed.`
  };
}

module.exports = { assignElectiveSeats };
