/**
 * Seeded random synthetic elective runs with their campers' choices as the camp keeps them: the input
 * of the Rust core's `assignSeats` and `linkedGiven` with `saved`, asked of it and of today's Elective
 * Seats code (js/seatChoiceCalls.js) by `__tests__/seatChoices.test.js`.
 *
 * What a run holds: one to three days, named or numbered from any first day; time blocks called and
 * starting many ways; one to three divisions (or none), whose campers take their own time, each
 * offering given at some of them; linked choices for all divisions, only some or all but some, with
 * periods this week lacks, twice over, of something proposed or gone; and choices with a day and a time
 * block, half of one, neither, one the week lacks, twice alike, in and out of order, or not readable.
 * Ranks are whole numbers, or text of one (seatCamps.js says why no others; register 209).
 */
import { Draw } from "./draw";

const DAYS = [
  ["2027-07-04", "Sunday"],
  ["2027-07-05", "Monday"],
  ["2027-07-06", "Tuesday"],
  ["2027-07-07", "Wednesday"],
  ["2027-07-08", "Thursday"],
  ["2027-07-09", "Friday"],
  ["2027-07-10", "Saturday"]
];
const BLOCKS = [
  ["b1", "Period 1", "09:00"],
  ["b2", "Period 2", "12:30"],
  ["b3", "Block 2", "13:05"],
  ["b4", "3", "00:15"],
  ["b5", "Chugim", "14:00"],
  ["b6", " 1st  Péríod ", null],
  ["b7", "period-1", "09:00"],
  ["b8", "חוגים", "12:00"]
];
const ACTIVITIES = ["a1", "a2", "a3", "a4"];
const UNREADABLE = ["{}", "not a list", '[{"a":"a1"}', "[1]", "[[]]", '"a1"'];
const NOTHING = [null, "", "  \n", "\uFEFF", "[]", "[null]", '[{"n":"Gone"}]'];

const dayNumber = (day, first) => {
  const at = DAYS.findIndex(([date]) => date === day) || 7;
  return `Day ${((at - first + 7) % 7) + 1}`;
};

/** A day as a sheet may write it: mostly one of the run's. */
function dayWritten(r, times) {
  const { day, dayNumber: number } = r.pick(times);
  const name = DAYS.find(([date]) => date === day)[1];
  return r.pick([
    name,
    name,
    name,
    name.slice(0, 3),
    name.toUpperCase(),
    ` ${name}.`,
    number || name,
    number ? number.replace(" ", "").toLowerCase() : "Day 2",
    name.slice(0, 4),
    r.pick(DAYS)[1]
  ]);
}

/** A time block as a sheet may write it: its name, its number, its start; mostly one of the run's. */
function blockWritten(r, times) {
  const { blockName, startTime } = r.pick(times);
  const number = 1 + r.below(3);
  const clock = startTime || "10:00";
  return r.pick([
    blockName,
    blockName,
    blockName.toLowerCase(),
    String(number),
    `Period ${number}`,
    `BLOCK${number}`,
    ` block  ${number} `,
    `${Number(clock.slice(0, 2)) % 12 || 12}:${clock.slice(3)}`,
    clock,
    "Period Period 1",
    "!"
  ]);
}

function choiceOf(r, times, linkedChoices) {
  const activity = r.pick(ACTIVITIES);
  const choice = { n: `Choice ${activity}`, a: activity };
  if (r.chance(0.04)) choice.a = r.pick([null, ""]);
  if (linkedChoices.length && r.chance(0.35)) {
    choice.l = r.chance(0.9) ? r.pick(linkedChoices).id : "gone";
  }
  choice.k = r.pick(["ranked", "ranked", "cell", "unordered", "other"]);
  if (r.chance(0.9)) choice.r = r.chance(0.95) ? 1 + r.below(4) : "2";
  else if (r.chance(0.5)) choice.r = r.pick([null, 0]);
  const said = r.f();
  if (said < 0.55) {
    choice.d = dayWritten(r, times);
    choice.p = blockWritten(r, times);
  } else if (said < 0.62) {
    choice.d = dayWritten(r, times);
    if (r.chance(0.5)) choice.p = r.pick([null, ""]);
  } else if (said < 0.69) {
    choice.p = blockWritten(r, times);
  } else if (said < 0.75) {
    choice.d = null;
    choice.p = null;
  }
  return choice;
}

function choicesOf(r, times, linkedChoices) {
  if (r.chance(0.05)) return r.pick(UNREADABLE);
  if (r.chance(0.07)) return r.pick(NOTHING);
  const list = Array.from({ length: 1 + r.below(6) }, () =>
    choiceOf(r, times, linkedChoices)
  );
  if (r.chance(0.2)) list.push({ ...r.pick(list), r: 1 + r.below(4) });
  if (r.chance(0.05)) list.push(null);
  return JSON.stringify(list);
}

/** One camp's run, as the core is asked of it. */
export function runOfSeed(seed) {
  const r = new Draw(seed);
  const some = (list, most) => {
    const from = r.below(list.length);
    const n = 1 + r.below(most);
    return [...list.slice(from), ...list.slice(0, from)].slice(0, n);
  };
  const divisions = r.pick([
    [null],
    ["d1"],
    ["d1", "d2"],
    ["d2", "d1", "d3"],
    ["d1", null]
  ]);
  const days = some(DAYS, 3).sort();
  const blocks = some(BLOCKS, 3);
  const first = r.chance(0.4) ? 1 + r.below(7) : null;

  const times = [];
  days.forEach(([day]) =>
    blocks.forEach(([blockId, blockName, startTime], blockOrder) =>
      divisions.forEach((divisionId, divisionOrder) => {
        if (r.chance(0.12)) return;
        times.push({
          id: `${day}|${blockId}|${divisionId}`,
          day,
          dayNumber: first && dayNumber(day, first),
          blockId,
          blockName,
          startTime,
          divisionId,
          order: { blockOrder, divisionOrder }
        });
      })
    )
  );
  if (!times.length) return runOfSeed(seed + 0x40000000);

  const proposed = r.chance(0.2) ? "o3" : null;
  const offerings = [];
  times.forEach(({ id }) =>
    ACTIVITIES.forEach((activityId, i) => {
      if (r.chance(0.25)) return;
      offerings.push({
        timeId: id,
        activityId,
        offeringId: `o${i + 1}`,
        key: activityId,
        name: `Activity ${i + 1}`,
        seats: r.pick([null, 1, 2, 5]),
        noLimit: r.chance(0.2),
        minimum: r.pick([null, null, null, 2])
      });
    })
  );

  const periodOf = () => {
    const [, weekday] = r.chance(0.85) ? r.pick(days) : r.pick(DAYS);
    const [blockId] = r.chance(0.9) ? r.pick(blocks) : r.pick(BLOCKS);
    return { weekday, blockId };
  };
  const linkedChoices = Array.from({ length: r.below(4) }, (_, i) => {
    const periods = Array.from({ length: r.below(5) }, periodOf);
    return {
      id: `lc${i + 1}`,
      name: `Linked ${i + 1}`,
      offeringId: r.pick(["o1", "o1", "o2", "o3", "o9", null]),
      appliesTo: r.pick(["All", "All", "OnlyThese", "AllExcept"]),
      divisionIds: divisions.filter((id) => id && r.chance(0.5)),
      periods
    };
  });

  const campers = Array.from({ length: 1 + r.below(8) }, (_, i) => {
    const division = r.pick(divisions);
    return {
      id: `c${i + 1}`,
      choices: choicesOf(r, times, linkedChoices),
      times: r.chance(0.04)
        ? []
        : times
            .filter((time) => time.divisionId === division)
            .map(({ id }) => id)
    };
  });
  // A lock that no longer fits holds its camper's time from the seating, never from their choices.
  const attendance = Object.fromEntries(
    campers.map((one) => [one.id, one.times.filter(() => !r.chance(0.05))])
  );
  const locks = campers.flatMap(({ id }) => {
    const [timeId] = attendance[id];
    const here = offerings.filter((one) => one.timeId === timeId);
    return here.length && r.chance(0.08)
      ? [{ camperId: id, timeId, activityId: r.pick(here).activityId }]
      : [];
  });
  return {
    campers: campers.map(({ id }) => ({ id })),
    times: times.map(({ id, day, order }) => ({ id, date: day, ...order })),
    offerings: offerings.filter((one) => one.offeringId !== proposed),
    attendance,
    locks,
    saved: {
      times: times.map((one) => ({ ...one, order: undefined })),
      campers,
      offerings: ACTIVITIES.map((activityId, i) => ({
        id: `o${i + 1}`,
        activityId
      })).filter((one) => one.id !== proposed),
      linkedChoices
    }
  };
}

/** What a long enough run must have come to, each at least once. */
export const MUST_REACH = [
  "choices none",
  "choices some",
  "choices unreadable",
  "a choice for its own time",
  "a choice for a time by the day's number",
  "a choice for a time by the block's number",
  "a choice for a time by its start",
  "a choice for the whole week",
  "a choice with half a time",
  "a choice for a time not on the schedule",
  "a rank for one time and another for the rest",
  "two choices alike",
  "a linked choice covering",
  "a linked choice not covering",
  "a linked choice for one time",
  "a linked choice missing a period",
  "a linked choice closed at a period",
  "a linked choice set aside",
  "a linked choice split",
  "a linked choice seated whole",
  "rank kind null"
];

/** Counts what this run came to. */
export function reached(input, given, seated, got) {
  const hit = (what, is) => is && got.set(what, (got.get(what) || 0) + 1);
  const timeOf = new Map(input.saved.times.map((one) => [one.id, one]));
  for (const camper of given.campers) {
    hit(`choices ${camper.read}`, true);
    const kept = camper.choices.map(({ choice }) => choice);
    hit(
      "two choices alike",
      kept.some((one, i) =>
        kept.some(
          (two, j) => i < j && ["a", "d", "p"].every((f) => one[f] === two[f])
        )
      )
    );
    const perActivity = camper.ranks.map((one) => one.activityId);
    hit(
      "a rank for one time and another for the rest",
      new Set(perActivity).size < perActivity.length
    );
    hit(
      "rank kind null",
      camper.ranks.some(({ kind }) => kind === null)
    );
    for (const { choice, timeId, away } of camper.choices) {
      const time = timeOf.get(timeId);
      hit("a choice for its own time", !!time);
      hit("a choice for the whole week", !time && !away);
      hit("a choice with half a time", away === "halfSaid");
      hit("a choice for a time not on the schedule", away === "notOnSchedule");
      hit(
        "a choice for a time by the day's number",
        !!time && /^day/i.test(choice.d)
      );
      hit(
        "a choice for a time by the block's number",
        !!time && /^\d+$/.test(choice.p)
      );
      hit("a choice for a time by its start", !!time && /:/.test(choice.p));
      hit("a linked choice for one time", !!time && !!choice.l);
    }
  }
  const uncovered = new Set(
    given.uncovered.map((one) => `${one.camperId} ${one.linkedChoiceId}`)
  );
  hit("a linked choice not covering", uncovered.size > 0);
  hit(
    "a linked choice covering",
    given.campers.some(({ id, choices }) =>
      choices.some(
        ({ choice }) =>
          given.linked.some((one) => one.id === choice.l) &&
          !uncovered.has(`${id} ${choice.l}`)
      )
    )
  );
  const gap = (why) => given.gaps.some((one) => one.why === why);
  hit("a linked choice missing a period", gap("missing"));
  hit("a linked choice closed at a period", gap("closed"));
  hit("a linked choice set aside", given.setAside.length > 0);
  hit("a linked choice split", given.split.length > 0);
  hit(
    "a linked choice seated whole",
    seated.seats.some((one) => one.linkedChoiceId)
  );
}
