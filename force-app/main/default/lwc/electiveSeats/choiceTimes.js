/**
 * A camper's saved choices and the time each is for (ELECT-2.10; ADR 0017 choice 16): read three
 * ways, matched to the times a camper takes, and ranked at a time. Only chosen.js reads this file and
 * linked.js, so that a page whose engine is elsewhere can do without both. Pure: no server calls, no
 * clock, no chance.
 */
import { CELL_CHOICE, ORDERED_FALLBACK, UNORDERED_SET } from "c/electiveEngine";
import { foldName } from "c/importEngine";
import { weekdayName } from "c/dayNames";
import { dayLabel, shortClock } from "c/scheduleViews";
import { AWAY, CHOICES_READ } from "./chosenWords";
import { linkedOf, linkedRows } from "./linked";

// The choices' kinds as Bring in choices saves them (ADR 0017 choice 16).
const KIND = {
  ranked: ORDERED_FALLBACK,
  cell: CELL_CHOICE,
  unordered: UNORDERED_SET
};

/**
 * A camper's saved choices (Preference__c.Choices__c), read three ways (ELECT-2.10): none (blank,
 * or a list naming no activity), some, or can't be read (not a list of choices, as after an edit
 * outside Shoresh; Apex's CamperChoices.read says the same), which is never taken for none.
 * { outcome, choices }: the choices that name an activity.
 */
export function parseChoices(text) {
  // Blank, as Apex's CamperChoices.read reads it (String.isBlank).
  if (text === null || text === undefined || !String(text).trim()) {
    return { outcome: CHOICES_READ.NONE, choices: [] };
  }
  let list;
  try {
    list = JSON.parse(text);
  } catch {
    list = null;
  }
  // A list whose entries are choices (an empty entry names nothing, as Apex reads it).
  if (
    !Array.isArray(list) ||
    list.some((c) => c !== null && (typeof c !== "object" || Array.isArray(c)))
  ) {
    return { outcome: CHOICES_READ.UNREADABLE, choices: [] };
  }
  const choices = list.filter((c) => c && c.a);
  return {
    outcome: choices.length ? CHOICES_READ.SOME : CHOICES_READ.NONE,
    choices
  };
}

const DAY_WORDS = (day) => {
  const label = dayLabel(day);
  // A camper's choice may still name the weekday in a numbered-days season.
  const weekday = weekdayName(day);
  return [
    foldName(label.label),
    foldName(label.short),
    foldName(weekday),
    foldName(weekday.slice(0, 3))
  ];
};

/** "Period 2", "2" and "Block 2" are one period (desktop preferenceCoordinateKeys.js). */
function periodAliases(text) {
  const raw = String(text || "").trim();
  const out = [foldName(raw)];
  if (/^\d+$/.test(raw)) {
    out.push(foldName(`Period ${raw}`), foldName(`Block ${raw}`));
  }
  const bare = raw.replace(/^(period|block)\s*/i, "");
  if (bare !== raw && /^\d+$/.test(bare)) out.push(foldName(bare));
  return out;
}

/**
 * The time a choice is for: the camper's time on that day in that period (desktop
 * resolvePreferenceCoordinates.js). A choice for no day and period is for the whole week (null).
 * One whose day or period this schedule doesn't have is also used for the whole week, and said:
 * { timeKey: null, away: why (AWAY) }.
 */
export function timeOfChoice(run, camper, choice) {
  if (!choice.d && !choice.p) return { timeKey: null };
  if (!choice.d || !choice.p) return { timeKey: null, away: AWAY.HALF_SAID };
  const day = foldName(choice.d);
  const periods = periodAliases(choice.p);
  const found = run
    .timesOf(camper)
    .find(
      (t) =>
        DAY_WORDS(t.day).includes(day) &&
        (periods.includes(foldName(t.blockName)) ||
          (t.startTime && periods.includes(foldName(shortClock(t.startTime)))))
    );
  return found
    ? { timeKey: found.key }
    : { timeKey: null, away: AWAY.NOT_ON_SCHEDULE };
}

/** One camper's saved choices, each with its time: { outcome, choices: [{ choice, timeKey, away }] }. */
export function readChoices(run, camper) {
  const { outcome, choices } = parseChoices(camper.choices);
  return {
    outcome,
    choices: choices.map((choice) => ({
      choice,
      ...timeOfChoice(run, camper, choice)
    }))
  };
}

/**
 * Each camper's choices as the engine takes them (choices), as they were read (read: camper Id ->
 * readChoices), and the choices of a linked choice that doesn't cover the camper, counted as its
 * activity (uncovered: { camperId, linkedChoiceId }, once each). Choices that can't be read seat
 * the camper as having none (ELECT-2.10). Unordered choices are a tie among equals (rank 1, never an
 * order: desktop owner ruling 2026-09-29); a choice "left out" was never saved.
 */
export function choicesOf(run, linked = linkedOf(run)) {
  const choices = [];
  const uncovered = [];
  const read = new Map();
  const saidUncovered = new Set();
  run.campers.forEach((camper) => {
    const mine = readChoices(run, camper);
    read.set(camper.id, mine);
    mine.choices.forEach(({ choice: c, timeKey }) => {
      const base = {
        camperId: camper.id,
        key: c.a,
        timeId: timeKey,
        rank: c.k === "unordered" || c.r == null ? 1 : Number(c.r),
        rankKind: KIND[c.k] || null
      };
      // A linked choice named on the sheet (slice E8), or the activity it was saved as.
      const fromLinked = linkedRows(run, linked, camper, c, base);
      if (fromLinked && fromLinked.uncovered) {
        const once = `${camper.id}|${c.l}`;
        if (!saidUncovered.has(once)) {
          saidUncovered.add(once);
          uncovered.push({ camperId: camper.id, linkedChoiceId: c.l });
        }
      }
      choices.push(...(fromLinked ? fromLinked.rows : [base]));
    });
  });
  return { choices, read, uncovered };
}

/**
 * How a camper ranked an activity at a time (the engine's own rule: their choice for that time,
 * else their choice for the week, the best rank winning): { rank, kind } or null (not chosen).
 */
export function rankAt(choices, camperId, timeKey, activityId) {
  const better = (held, c) => {
    if (held == null || c.rank < held.rank) {
      return { rank: c.rank, kind: c.rankKind };
    }
    return held;
  };
  let atTime = null;
  let fallback = null;
  choices.forEach((c) => {
    if (c.camperId !== camperId || c.key !== activityId) return;
    if (c.timeId === timeKey) atTime = better(atTime, c);
    else if (c.timeId == null) fallback = better(fallback, c);
  });
  return atTime || fallback;
}
