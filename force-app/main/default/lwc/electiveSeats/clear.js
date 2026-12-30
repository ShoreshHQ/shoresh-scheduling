/**
 * End-of-season Clear, drawn as the schedule grid is (electives slice E10; repo ADR 0018 choices 55
 * to 58): a column a week, with rows for Campers, Choices, Seats and Draft / Final; what goes is
 * struck through, as anything removed is on the grid. Sets, Electives and Linked choices stay: plain
 * cells across every week, under a line. Picking one week strikes only that week. A row that is 0
 * in every week is left out.
 *
 * Exact (ElectiveClear): what is drawn going is what Clear removes. One week's campers that go are
 * only those no other week has; the rest are said beside them. Pure: from ElectiveClear.Picture.
 */
import { setsBesideElectives, shortDate } from "c/terms";

/** How many campers go with one week (those no other week has), or with the whole season (every one). */
export function campersGoing(picture, weekId) {
  if (!picture) return 0;
  if (!weekId) return picture.campers || 0;
  const week = picture.weeks.find((one) => one.weekId === weekId);
  return week ? week.campersOnlyHere : 0;
}

/**
 * The Clear in the background that a scope has, from each week's own (ELECT-5.17): the week asked
 * for (weekId), or for the whole season one still going in any week, else one that stopped. Weeks
 * that carry one job (else the same count, total and reason) are one Clear, so `name` is the week's
 * only when exactly one week has it: a season's Clear, on every week, names none. Null-safe: a week
 * with no marks, or a picture without them, has none.
 */
export function clearSave(picture, weekId) {
  const weeks = ((picture && picture.weeks) || []).filter(
    (week) => week.save && (!weekId || week.weekId === weekId)
  );
  const going = weeks.find((week) => !week.save.problem);
  const first = going || weeks[0];
  if (!first) return null;
  const same = weeks.filter((week) => oneClear(week.save, first.save));
  return { save: first.save, name: same.length === 1 ? first.name : null };
}

/** Whether two weeks' progress is one Clear: one job, else the same count, total and reason. */
function oneClear(a, b) {
  if (a.job || b.job) return a.job === b.job;
  return a.done === b.done && a.total === b.total && a.problem === b.problem;
}

/** "Oct 14", never on two lines in a narrow week. */
const wholeDate = (date) => shortDate(date).replace(" ", "\u00a0");

/** Whether any week has something in a row: a run's Draft or Final, or a count of what goes or stays. */
export function saysAnything(row, columns) {
  return columns.some(
    ({ has, [row]: part }) =>
      has && Boolean(part.state || part.count || part.stay)
  );
}

/** One week's cell in a row: its count (or Draft, Final), and what of it goes; empty for a week with nothing. */
export function clearCell(row, { key, has, going, [row]: part }) {
  const says = has && Boolean(part.words);
  const look = !says ? "empty" : going ? "going" : "";
  return {
    key: `${row}|${key}`,
    going: String(says && going),
    className: look ? `clear-cell clear-cell_${look}` : "clear-cell",
    words: says ? part.words : null,
    count: part.state || Number(part.count || 0).toLocaleString("en-US"),
    stay: part.stay == null ? null : part.stay.toLocaleString("en-US")
  };
}

/**
 * The picture for a scope: weekId (one week) or null (the whole season). Each week: its cells,
 * and whether it goes. What stays: each with how many.
 */
export function clearBoard(picture, weekId, t) {
  const weeks = (picture && picture.weeks) || [];
  const goes = (week) => !weekId || week.weekId === weekId;
  const totals = {
    campers: campersGoing(picture, weekId),
    choices: 0,
    seats: 0,
    runs: 0
  };
  const working = [];
  const workingEarlierWhy = [];
  const columns = weeks.map((week) => {
    const going = goes(week);
    const has = week.runs > 0 || week.campers > 0;
    // One week: its campers no other week has go; the rest stay.
    const campersGo = going
      ? weekId
        ? week.campersOnlyHere
        : week.campers
      : 0;
    const campersStay = week.campers - campersGo;
    if (going) {
      totals.choices += week.choices;
      totals.seats += week.seats;
      totals.runs += week.runs;
      working.push(...(week.working || []));
      workingEarlierWhy.push(...(week.workingEarlierWhy || []));
    }
    const final = ![...(week.working || []), ...(week.workingEarlier || [])]
      .length;
    const goneWord = going ? "goes" : "stays";
    // Never assigned or finalized: nothing to say.
    const unbuilt = final && !week.finals;
    return {
      key: week.weekId,
      name: week.name,
      picked: !!weekId && week.weekId === weekId,
      has,
      going: going && has,
      campers: {
        count: going ? campersGo : week.campers,
        stay: going && campersStay > 0 ? campersStay : null,
        words: `${week.name}, ${t.pIn("Camper")}: ${going ? campersGo : week.campers}, ${goneWord}${
          going && campersStay > 0 ? `; ${campersStay} stay` : ""
        }`
      },
      choices: {
        count: week.choices,
        words: `${week.name}, choices: ${week.choices}, ${goneWord}`
      },
      seats: {
        count: week.seats,
        words: `${week.name}, ${t.pIn("Seats")}: ${week.seats}, ${goneWord}`
      },
      runs: unbuilt
        ? { state: "", words: null }
        : {
            state: final
              ? `Final${week.lastFinalized ? ` · ${wholeDate(week.lastFinalized)}` : ""}`
              : "Draft",
            // Named, never "runs" (Greg's pick, 2026-11-12): the week's seats, draft or final.
            words: `${week.name}, ${t.pIn("Seats")}: ${final ? "Final" : "Draft"}, ${goneWord}`
          }
    };
  });
  const stays = [
    [
      "sets",
      setsBesideElectives(t, true)
        ? `${t.s("Elective")} Sets`
        : t.p("ElectiveSet"),
      (picture && picture.sets) || []
    ],
    ["offerings", t.pFirst("Elective"), (picture && picture.offerings) || []],
    ["linked", t.pFirst("LinkedChoice"), (picture && picture.linked) || []]
  ]
    .filter(([, , names]) => names.length > 0)
    .map(([key, label, names]) => ({
      key,
      label,
      count: names.length,
      words: `${label}: ${names.length}, stay`
    }));
  return {
    columns,
    totals,
    stays,
    working,
    workingEarlierWhy,
    nothing: totals.runs === 0 && totals.campers === 0 && totals.choices === 0
  };
}

/**
 * Why Clear would be refused, in its own words (ElectiveClear.refuseWorking), or null: seats
 * still being worked on, and any left on a schedule the week had published before, which the
 * server words (ELECT-2.12: ElectiveClearEarlier).
 */
export function workingWords(view) {
  if (!view) return null;
  const names = [...view.working].sort();
  const said = names.length
    ? [
        `"${names.join('", "')}" ${names.length === 1 ? "is" : "are"} still being worked on. Finalize first, then clear.`
      ]
    : [];
  return [...said, ...view.workingEarlierWhy].join(" ") || null;
}
