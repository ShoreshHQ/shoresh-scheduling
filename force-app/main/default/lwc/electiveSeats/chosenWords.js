/**
 * What Elective seats says of the campers' choices and the linked choices (chosen.js), in words: the
 * ids and reasons come from the engine, or from today's reading of the run. Pure: no server calls, no
 * clock, no chance.
 */
import { spokenWeekday } from "c/dayNames";

const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday"
];

/** "Tuesday" for "2027-07-06", the same in every time zone and language. */
export function weekdayOf(day) {
  const [y, m, d] = String(day).split("-").map(Number);
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

/** The linked choice a seat came from: the Id before the division ("<Id>|<division>"). */
export function linkedIdOf(engineLinkedId) {
  return engineLinkedId ? String(engineLinkedId).split("|")[0] : null;
}

/** What reading a camper's saved choices found (ELECT-2.10). */
export const CHOICES_READ = {
  NONE: "none",
  SOME: "some",
  UNREADABLE: "unreadable"
};

/** Said wherever the choices, or some camper's, can't be read (ELECT-2.10, CORE-6.1). */
export const UNREAD = "Choices couldn't be read";

/** Why a choice for a day and period counts for the whole week. */
export const AWAY = {
  HALF_SAID: "halfSaid",
  NOT_ON_SCHEDULE: "notOnSchedule"
};

/** That a choice's day and period didn't match, in the camp's words. */
export function awayWords({ choice, away }, t) {
  if (away === AWAY.NOT_ON_SCHEDULE) {
    return `No session at ${choice.d} ${choice.p} on this schedule.`;
  }
  const period = t.sIn("TimeBlock");
  return `Day or ${period} missing: ${choice.d || "(no day)"} ${choice.p || `(no ${period})`}.`;
}

function timeWordsOf(time) {
  return `${spokenWeekday(weekdayOf(time.day))} ${time.startTime || time.blockName}`;
}

/** "at Thursday 12:30 for Seniors": a period by its weekday and its block's start or name. */
function missingWhere(run, period, division) {
  const block = run.times.find((t) => t.blockId === period.blockId);
  const when = block ? block.startTime || block.blockName : "that time";
  return `at ${spokenWeekday(period.weekday)} ${when}${division ? ` for ${division}` : ""}`;
}

/**
 * The periods a linked choice can't give a division (chosen.js gaps), as problems:
 * [{ key, ids, name, text }]. ids: the linked choices the problem is about.
 */
export function gapProblems(run, { linked, gaps }) {
  const divisionName = new Map(
    [...run.groups.values()].map((g) => [g.divisionId, g.divisionName])
  );
  return gaps.map(({ id, divisionId, weekday, blockId, why }) => {
    const { choice, offering } = linked.get(id);
    const where = missingWhere(
      run,
      { weekday, blockId },
      divisionName.get(divisionId)
    );
    return {
      key: `${why}|${id}|${divisionId}|${weekday}|${blockId}`,
      ids: [id],
      name: choice.name,
      text:
        why === "missing"
          ? `Not on this schedule ${where}`
          : `${offering.name} isn't offered ${where}`
    };
  });
}

/**
 * What the engine says became of the linked choices (c/electiveEngine linkedGiven), in names
 * (linked: chosen.js linked):
 * - problems, as gapProblems': a linked choice set aside because another of the same offering, kept
 *   as a set, shares a time with it (two offerings' may share: each takes its own offering's
 *   seats there, slice E9);
 * - split: [{ camperId, linkedChoiceId, name, reason, keptName?, timeKey? }], the campers who asked
 *   for one but can't have it as a set. The engine fills theirs one period at a time;
 * - unchecked: the engine gave no answer (given null or missing), so the two above are not known.
 */
export function namedGiven(run, linked, given) {
  if (!given) return { problems: [], split: [], unchecked: true };
  const { setAside, split } = given;
  const nameOfCopy = (copyId) => {
    const use = linked.get(linkedIdOf(copyId));
    return use ? use.choice.name : "";
  };
  return {
    unchecked: false,
    problems: setAside.map(({ id, keptId, timeId }) => {
      const time = run.timeByKey.get(timeId);
      return {
        key: `shared|${id}`,
        ids: [linkedIdOf(id)],
        name: nameOfCopy(id),
        text: `Shares ${time ? timeWordsOf(time) : "a time"} with "${nameOfCopy(keptId)}", which was kept as a set`,
        shared: true
      };
    }),
    split: split.map(({ camperId, id, reason, keptId, timeId }) => ({
      camperId,
      linkedChoiceId: linkedIdOf(id),
      name: nameOfCopy(id),
      reason,
      ...(keptId ? { keptName: nameOfCopy(keptId), timeKey: timeId } : {})
    }))
  };
}
