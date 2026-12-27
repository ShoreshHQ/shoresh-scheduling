import { ordinal, timeLabel, timeWords } from "./board";
import { CHOICES_READ, parseChoices, timeOfChoice } from "./choiceTimes";
import { bunkOf } from "./reading";
import { linkedOf } from "./linked";

/**
 * What a camper asked for, in order, with a tick on what they got (ELECT-6.7): the panel their
 * name opens, on every view. seatAt: the board's seats, by "camper|time".
 *
 * Returns { bunk, comment, none, unreadable, lists: [{ key, heading, rows: [{ key, rank, name, got, when,
 * spoken }] }] }: a list for the week, then one for each time they chose for by itself, under its
 * name. got: they are seated in it. when: at which times ("Tue 12:30"), only where their seats
 * differ from one time to another, so that a tick is never read as the whole week's.
 */
export function askedFor(run, seatAt, camperId, t) {
  const camper = run.camperById.get(camperId);
  const about = {
    bunk: bunkOf(run, camper, t),
    comment: camper.comment || ""
  };
  const read = parseChoices(camper.choices);
  if (read.outcome !== CHOICES_READ.SOME) {
    const unreadable = read.outcome === CHOICES_READ.UNREADABLE;
    return { ...about, none: !unreadable, unreadable, lists: [] };
  }
  const times = run.timesOf(camper);
  const gotAt = (time) => {
    const placed = seatAt.get(`${camperId}|${time.key}`);
    return placed && placed.offering ? placed.offering.activityId : null;
  };
  const linked = linkedOf(run).usable;
  // away: a day and time on the sheet that this schedule doesn't have, in the sheet's own words.
  const asked = read.choices.map((choice) => {
    const { timeKey, unmatched } = timeOfChoice(run, camper, choice, t);
    const away = unmatched
      ? [choice.d, choice.p].filter(Boolean).join(" ")
      : "";
    return { choice, timeKey, away };
  });
  // An activity chosen for one time by itself is that list's there, not the week's too.
  const byItself = new Set(
    asked.map(({ choice, timeKey }) => `${timeKey}|${choice.a}`)
  );

  const rowOf = ({ choice, timeKey }) => {
    const use = choice.l ? linked.get(choice.l) : null;
    const could = times.filter((time) => {
      if (timeKey) return time.key === timeKey;
      if (byItself.has(`${time.key}|${choice.a}`)) return false;
      return !use || use.timeKeys.has(time.key);
    });
    const got = could.filter((time) => gotAt(time) === choice.a);
    const everywhere = got.length === (use ? could : times).length;
    const said = timeKey || everywhere ? [] : got;
    const offering = run.offeringByActivity.get(choice.a);
    return {
      name: use ? use.choice.name : offering ? offering.name : choice.n || "",
      rank:
        choice.k === "unordered" || choice.r == null ? null : Number(choice.r),
      got: got.length > 0,
      when: said.map(timeLabel).join(", "),
      spoken: ["got it", ...said.map(timeWords)].join(", ")
    };
  };

  const headings = [
    { key: "week", timeKey: null, away: "", heading: "" },
    ...times.map(({ key }) => ({
      key,
      timeKey: key,
      away: "",
      heading: times.length > 1 ? timeLabel(run.timeByKey.get(key)) : ""
    })),
    ...[...new Set(asked.map((one) => one.away))]
      .filter(Boolean)
      .map((away) => ({ key: away, timeKey: null, away, heading: away }))
  ];
  const lists = headings
    .map(({ key, timeKey, away, heading }) => ({
      key,
      heading,
      rows: asked
        .filter((one) => one.timeKey === timeKey && one.away === away)
        .map(rowOf)
        .sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity) || 0)
        .map((row, i) => ({
          ...row,
          key: `${i}|${row.name}`,
          rank: row.rank === null ? "" : ordinal(row.rank)
        }))
    }))
    .filter(({ rows }) => rows.length);
  return { ...about, none: false, unreadable: false, lists };
}
