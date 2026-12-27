/**
 * What the Rust core reads of campers' choices as the camp keeps them (its `assignSeats` and
 * `linkedGiven` asked with `saved`), answered by today's Elective Seats code (`c/electiveSeats`
 * chosen.js, `c/electiveEngine`), for the rulebook's cases (cases/seatChoices/cases.json; made by
 * harvest/makeSeatChoices.js, checked by __tests__/seatChoices.test.js) and the random runs
 * (differential/__tests__/seatChoices.test.js). ask: { call, input }, as the core's door takes it.
 */
import { numberedDay, setDayNaming } from "c/dayNames";
import { assignSeats, linkedGiven } from "c/electiveEngine";
import { chosenOf } from "../../force-app/main/default/lwc/electiveSeats/chosen";

/** The days numbered as the ask's times say, or named when they say no number. */
function nameDays(times) {
  setDayNaming(null);
  const one = times.find((time) => time.dayNumber);
  if (!one) return;
  for (let firstDay = 1; firstDay <= 7; firstDay++) {
    setDayNaming({ numbered: true, firstDay });
    if (numberedDay(one.day) === one.dayNumber) return;
  }
  throw new Error(`No week has ${one.day} as ${one.dayNumber}`);
}

/** The run (reading.js readRun) the ask was made of, in as much as choices are read from. */
export function runOf({ offerings, saved }) {
  const times = saved.times.map((time) => ({
    ...time,
    key: time.id,
    offeringIds: offerings
      .filter((one) => one.timeId === time.id)
      .map((one) => one.offeringId)
  }));
  const byKey = new Map(times.map((time) => [time.key, time]));
  return {
    view: { linkedChoices: saved.linkedChoices },
    times,
    campers: saved.campers,
    camperById: new Map(saved.campers.map((one) => [one.id, one])),
    offeringById: new Map(saved.offerings.map((one) => [one.id, one])),
    timesOf: (camper) => camper.times.map((id) => byKey.get(id))
  };
}

/** How a camper ranked each activity at the times they take: a row for each rank, with its times. */
function ranksOf(run, chosen, camper, offerings) {
  const activities = new Set([
    ...chosen.of(camper.id).choices.map(({ choice }) => choice.a),
    ...[...chosen.linked.values()].map(({ offering }) => offering.activityId),
    // Nothing else is ranked: a row for one would be a difference.
    ...offerings.map(({ activityId }) => activityId)
  ]);
  return [...activities].flatMap((activityId) => {
    const rows = [];
    run.timesOf(camper).forEach(({ key }) => {
      const ranked = chosen.rankAt(camper.id, key, activityId);
      if (!ranked) return;
      const { rank, kind } = ranked;
      const row = rows.find((one) => one.rank === rank && one.kind === kind);
      if (row) row.timeIds.push(key);
      else rows.push({ activityId, rank, kind, timeIds: [key] });
    });
    return rows;
  });
}

export function answerOf({ call, input }) {
  const { saved, ...rest } = input;
  nameDays(saved.times);
  try {
    const run = runOf(input);
    const chosen = chosenOf(run);
    const asked = { ...rest, ...chosen.asked };
    if (call === "assignSeats") return assignSeats(asked);
    return {
      ...linkedGiven(asked),
      campers: run.campers.map((camper) => {
        const { outcome, choices } = chosen.of(camper.id);
        return {
          id: camper.id,
          read: outcome,
          choices: choices.map(({ choice, timeKey, away }) => ({
            choice,
            timeId: timeKey,
            ...(away ? { away } : {})
          })),
          ranks: ranksOf(run, chosen, camper, input.offerings)
        };
      }),
      uncovered: chosen.uncovered,
      linked: [...chosen.linked].map(([id, { timeKeys }]) => ({
        id,
        timeIds: [...timeKeys]
      })),
      gaps: chosen.gaps
    };
  } finally {
    setDayNaming(null);
  }
}
