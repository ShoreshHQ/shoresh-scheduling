/*
 * Reading the text of one spreadsheet cell: times, days, and names.
 *
 * Parts adapted from Shoresh desktop (https://github.com/gfeitel1-maker/Scheduling-Project-,
 * Apache-2.0): src/ingest/orderTimeBlocks.js (the camp-day rule for times without AM or PM),
 * src/ingest/extractEntities.js (cleanCellValue, splitUnitAndGroup, splitDivisionWord),
 * src/ingest/scheduleShape.js (day abbreviations). See the NOTICE file at the repository root.
 */

import { weekdayNumbered } from "./engine.shoreshDayNames.shoreshDayNames.mjs";
import { cellText, numberedBlock } from "./engine.shoreshImportEngine.cellMeaning.mjs";

// One cell as text (a bare Excel time as "9:15"): the cell meaning both readers share.
export { cellText, numberedBlock };

// Every day Shoresh plans, Monday first: the order keys and saved records use.
export const WEEKDAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday"
];
// Monday to Friday: the days a camp runs when nothing says otherwise.
export const MONDAY_TO_FRIDAY = WEEKDAYS.slice(0, 5);
const DAY_ALIASES = {
  weds: "Wednesday",
  tues: "Tuesday",
  thur: "Thursday",
  thurs: "Thursday"
};

/** Spaces collapsed and trimmed. */
export function tidy(value) {
  return String(value === null || value === undefined ? "" : value)
    .replace(/\s+/g, " ")
    .trim();
}

/** The key two spellings share when they differ only in capitals and spacing. */
export function looseKey(value) {
  return tidy(value).toLowerCase();
}

// A day said by its number (WEEK-2.6): "Day 3", "Day3", "DAY #3", "day-3". Never a bare number,
// never past a week's seven days ("Day 10" is not a day), and never "D3": camps name bunks so.
const DAY_NUMBER = /^day\s*[#._-]?\s*([1-7])(?!\d)[^\p{L}]*$/iu;
// "Day 3" inside a title ("Week 2 - Day 3", "Day 3 (rain plan)").
const DAY_NUMBER_IN = /(?<![\p{L}\d])day\s*[#._-]?\s*([1-7])(?!\d)/giu;

/** The number a cell says its day by ("Day 3"), or null. */
export function dayNumberOf(text) {
  const found = tidy(text).match(DAY_NUMBER);
  return found ? Number(found[1]) : null;
}

/**
 * "Day 3" in a title: { number, at, rest } (rest: the title without it), or null. Only where no
 * word is joined to it, so "Field Day 2" stays a name.
 */
export function dayNumberIn(title) {
  const text = tidy(title);
  for (const found of text.matchAll(DAY_NUMBER_IN)) {
    const gap = text.slice(0, found.index);
    // A word joined to it ("Field Day 2", "field-day-2") makes it part of a name; a separator
    // ("Camp - Day 3", "Week 2 Day 3") does not.
    if (!/\p{L}(?:[\s_]*|-)$/u.test(gap)) {
      const before = gap.replace(/[\s._-]+$/, "");
      return {
        number: Number(found[1]),
        at: found.index,
        rest: tidy(`${before} ${text.slice(found.index + found[0].length)}`)
      };
    }
  }
  return null;
}

/** A title with its "Day 3" taken out, as it is when it has none. */
export function withoutDayNumber(title) {
  const numbered = dayNumberIn(title);
  return numbered ? numbered.rest : tidy(title);
}

/**
 * The day a word names, written in full or shortened ("Mon", "Tues", "WED."), or by its number
 * ("Day 3": the camp's 3rd day of the week, WEEK-2.6), or null. Two letters at least, so a column
 * called "S" or "M" is not taken for a day.
 */
export function dayOf(text) {
  const number = dayNumberOf(text);
  if (number) {
    return weekdayNumbered(number);
  }
  const word = tidy(text)
    .toLowerCase()
    .replace(/[^a-z]/g, "");
  if (word.length < 2) {
    return null;
  }
  if (DAY_ALIASES[word]) {
    return DAY_ALIASES[word];
  }
  if (word.length < 3) {
    return null;
  }
  return WEEKDAYS.find((day) => day.toLowerCase().startsWith(word)) || null;
}

/**
 * INGEST-2.39: the day a heading cell names when it is a day and little else: "Monday",
 * "TUESDAY 6/30", "Wed - Rain plan", "Day 3", "Day 3 (Field)": up to three words after a day's
 * name, or two after its number, thirty characters at most. The day, or null. Both readers read a
 * day heading so (the schedule reader's row that starts the next grid, the choices planner's days).
 */
export function dayHeadingOf(text) {
  const cell = tidy(text);
  if (!cell || cell.length > 30) {
    return null;
  }
  // WEEK-2.6: a leading "Day 3" first, before its number is lost with the other non-letters.
  const numbered = dayNumberIn(cell);
  if (numbered && numbered.at === 0) {
    return numbered.rest.split(/[^A-Za-z]+/).filter(Boolean).length <= 2
      ? weekdayNumbered(numbered.number)
      : null;
  }
  const words = cell.split(/[^A-Za-z]+/).filter(Boolean);
  return words.length >= 1 && words.length <= 3 ? dayOf(words[0]) : null;
}

/**
 * Where a week of these days starts (0 = Monday ... 6 = Sunday): the first day after the longest
 * run of days off, so Sunday to Thursday starts on Sunday. Every day of the week: allDays.
 * WeekCalendar.firstDayOf does the same for the save.
 */
export function firstDayOf(days, allDays = 0) {
  const on = WEEKDAYS.map((d) => days.includes(d));
  let best = -1;
  let longest = 0;
  for (let i = 0; i < 7; i++) {
    let gap = 0;
    while (gap < 7 && on[i] && !on[(i + 6 - gap) % 7]) {
      gap++;
    }
    if (gap > longest) {
      best = i;
      longest = gap;
    }
  }
  return best < 0 ? allDays : best;
}

/** The days in the order a week of them runs: Sunday first for Sunday to Thursday. */
export function weekOrder(days) {
  const first = firstDayOf(days);
  return [...WEEKDAYS.slice(first), ...WEEKDAYS.slice(0, first)].filter((d) =>
    days.includes(d)
  );
}

/** The first day a title names among its words ("Monday - All Camp", "Week 2 Tue"), or null. */
function namedDayInTitle(title) {
  for (const word of tidy(title).split(/[^A-Za-z]+/)) {
    const day = word.length >= 3 ? dayOf(word) : null;
    if (day) {
      return day;
    }
  }
  return null;
}

/** The number a title gives its day by ("Week 2 - Day 3"), when it names no day by name; else null. */
export function titleDayNumber(title) {
  const numbered = namedDayInTitle(title) ? null : dayNumberIn(title);
  return numbered ? numbered.number : null;
}

/** The day a title names, by name ("Monday - All Camp", "Week 2 Tue") or number ("Day 3"), or null. */
export function dayInTitle(title) {
  const number = titleDayNumber(title);
  return number ? weekdayNumbered(number) : namedDayInTitle(title);
}

// ---------- times ----------

const TIME = /(\d{1,2})(?:[:.](\d{2}))?\s*(a\.?m\.?|p\.?m\.?|a|p)?(?![a-z\d])/i;
const TIME_GLOBAL = new RegExp(TIME.source, "gi");
const CLOCK = /\d{1,2}[:.]\d{2}|\d{1,2}\s*(am|pm|a\.m\.|p\.m\.)/i;

// A day camp's day (desktop orderTimeBlocks.js): a bare hour from 1 to 6 is the afternoon, 7 to
// 11 the morning, 12 noon. Only an hour of 13 or more is unambiguous 24-hour notation.
const MORNING_FROM_HOUR = 7;

function minutesOf(hourText, minuteText, meridiem, inheritPm) {
  const hour = Number(hourText);
  const minute = minuteText ? Number(minuteText) : 0;
  if (hour > 23 || minute > 59) {
    return null;
  }
  const mark = meridiem ? meridiem.toLowerCase().charAt(0) : null;
  if (mark) {
    return ((hour % 12) + (mark === "p" ? 12 : 0)) * 60 + minute;
  }
  if (hour >= 13 || hour === 0) {
    return hour * 60 + minute;
  }
  if (inheritPm !== undefined && inheritPm !== null) {
    return ((hour % 12) + (inheritPm ? 12 : 0)) * 60 + minute;
  }
  const afternoon = hour < MORNING_FROM_HOUR;
  return (afternoon ? hour + 12 : hour) * 60 + minute;
}

/** How many times a text writes ("9:30-9:40 Change 9:40 Swim": three). */
export function timeCount(text) {
  return timeTokens(text).length;
}

/** The times a text writes, each once, as written ("9:30-9:40 Change 9:40 Swim": 9:30, 9:40). */
export function timesWritten(text) {
  return [...new Set(timeTokens(text).map((m) => m[0].trim()))];
}

/** Whether the text holds a clock time ("9:00", "9am", "13:30"). */
export function hasClockTime(text) {
  return CLOCK.test(tidy(text));
}

// What follows a bare hour that starts a range: "9 - 9:45", "9-10am", "1 to 2pm".
const RANGE_NEXT =
  /^\s*(?:-|–|—|to)\s*\d{1,2}(?:[:.]\d{2}|\s*(?:a\.?m\.?|p\.?m\.?|a|p)(?![a-z]))/i;

function timeTokens(text) {
  const tokens = [];
  const clean = tidy(text);
  for (const match of clean.matchAll(TIME_GLOBAL)) {
    // A bare number with no minutes and no AM/PM is not a time ("Period 2"), unless it starts
    // a range whose other end is one ("9 - 9:45", "1-2pm").
    const startsRange = RANGE_NEXT.test(
      clean.slice(match.index + match[0].length)
    );
    // A bare hour ending a range whose start is a time ("10:20-11"): the end, 11:00.
    const prev = tokens[tokens.length - 1];
    const endsRange =
      tokens.length === 1 &&
      /^\s*(?:-|–|—|to)\s*$/i.test(
        clean.slice(prev.index + prev[0].length, match.index)
      );
    if (
      match[2] ||
      match[3] ||
      (tokens.length === 0 && startsRange) ||
      endsRange
    ) {
      tokens.push(match);
    }
  }
  return tokens;
}

/**
 * The start and end a label gives, as minutes after midnight: "9:00-9:45", "9 - 9:45am",
 * "1:30 – 2:15 PM", "Period 1 (9:00-9:45)". The end is null when only a start is written.
 * Returns null when the label holds no time.
 */
// "9-10", "12-1": a range of bare hours, at the end of a label, not after a word that numbers
// things ("Period 1 - 2").
const BARE_RANGE = /(^|[\s(])(\d{1,2})\s*(?:-|–|—|to)\s*(\d{1,2})\s*\)?\s*$/i;
const NUMBERING_WORD =
  /\b(periods?|blocks?|sessions?|activity|activities|perek|chugs?|chugim|bunks?|groups?|cabins?|tents?|teams?|weeks?|days?|grades?|ages?|rooms?|units?|levels?)\s*$/i;

function bareHourRange(text) {
  const clean = tidy(text);
  const match = clean.match(BARE_RANGE);
  if (
    !match ||
    NUMBERING_WORD.test(clean.slice(0, match.index + match[1].length))
  ) {
    return null;
  }
  const [from, to] = [Number(match[2]), Number(match[3])];
  if (from < 1 || from > 12 || to < 1 || to > 12) {
    return null;
  }
  const start = minutesOf(match[2], null, null);
  let end = minutesOf(match[3], null, null);
  if (end <= start) {
    end = minutesOf(match[3], null, start >= 12 * 60 ? "p" : null);
  }
  return end > start
    ? { start, end, guessedPm: from < MORNING_FROM_HOUR, bare: from < 12 }
    : null;
}

/**
 * The start and end a label gives, as minutes after midnight: "9:00-9:45", "9 - 9:45am",
 * "1:30 – 2:15 PM", "9-10", "Period 1 (9:00-9:45)". The end is null when only a start is
 * written. guessedPm: the start had no AM or PM and the camp-day rule made it the afternoon (a
 * timetable may still read it as early morning: structure.js). Null when the label holds no
 * time.
 */
export function timeRange(text) {
  const tokens = timeTokens(text);
  if (tokens.length === 0) {
    return bareHourRange(text);
  }
  const [first, second] = tokens;
  // "1:30 - 2:15 PM": the PM written once covers both ends.
  const endMark =
    second && second[3] ? second[3].toLowerCase().charAt(0) : null;
  const firstMark = first[3] ? null : endMark;
  let start = minutesOf(
    first[1],
    first[2],
    first[3],
    firstMark ? firstMark === "p" : undefined
  );
  let end = second ? minutesOf(second[1], second[2], second[3]) : null;
  if (start !== null && end !== null && firstMark === "p" && start > end) {
    // "11:30 - 12:15 PM": the start is still the morning.
    start -= 12 * 60;
  }
  if (start !== null && end !== null && end <= start && !second[3]) {
    end = minutesOf(second[1], second[2], start >= 12 * 60 ? "p" : null);
  }
  if (start === null) {
    return null;
  }
  const hour = Number(first[1]);
  const guessedPm =
    !first[3] && !firstMark && hour >= 1 && hour < MORNING_FROM_HOUR;
  // bare: no AM or PM settles the start, and it reads either way (not 12, not 24-hour).
  const bare = !first[3] && !firstMark && hour >= 1 && hour < 12;
  return {
    start,
    end: end !== null && end > start ? end : null,
    guessedPm,
    bare
  };
}

/** The label with its times taken out: "Period 1 (9:00-9:45)" -> "Period 1". */
export function withoutTimes(text) {
  let marked = tidy(text);
  for (const token of timeTokens(marked)) {
    marked = marked.replace(token[0], "\u2063");
  }
  return tidy(
    marked.replace(/\(?\s*\u2063\s*(?:(?:-|–|—|to)\s*\u2063?)?\s*\)?/g, " ")
  ).replace(/^[\s\-–—:,]+|[\s\-–—:,]+$/g, "");
}

/** "HH:mm" for minutes after midnight. */
export function clock(minutes) {
  const hours = Math.floor(minutes / 60);
  return `${String(hours).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

/** Minutes after midnight as "9:00 AM". */
export function clockText(minutes) {
  const hours = Math.floor(minutes / 60);
  return `${hours % 12 || 12}:${String(minutes % 60).padStart(2, "0")} ${hours < 12 ? "AM" : "PM"}`;
}

/** "9:00" / "1:30" for screens: 12-hour, no AM or PM (as camp schedules write it). */
export function shortClock(minutes) {
  const hours = Math.floor(minutes / 60) % 12 || 12;
  return `${hours}:${String(minutes % 60).padStart(2, "0")}`;
}

/**
 * Whether a row label names a time block: it holds a time, or starts with a numbered block
 * ("Period 3", "Block 2", "P1", "1st Period": INGEST-2.36).
 */
export function looksLikeBlockLabel(text) {
  const label = tidy(text);
  return !!label && (!!timeRange(label) || !!numberedBlock(label));
}

// Marks that may sit before a label's time: invisible direction marks (cells pasted from a
// right-to-left sheet), "~", an opening bracket.
const LEADING_MARKS = /^[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff~([\s]+/;
// What starts a note line: a bullet or a dash, or the word Note.
const BULLET = /^[•·‣▪◦●○■□➢►>*\-–—]/;
const NOTE_WORD = /^(notes?|nb|n\.b\.|please note)\b/i;
// A sentence: ";", or a full stop after a word of two lowercase letters or more and before a
// capital ("... in the gym. Bring water"), not an abbreviation ("p.m. Dining Hall", "Bldg. A").
const SENTENCE = /;|[a-z]{2,}\.\s+[A-Z]/;

/** Whether a label starts with its time block ("9:00-9:45", "(9:00-9:45)", "9-10", "Period 3"). */
export function labelStartsWithBlock(text) {
  const label = tidy(text).replace(LEADING_MARKS, "");
  if (!label) {
    return false;
  }
  if (numberedBlock(label)) {
    return true;
  }
  const tokens = timeTokens(label);
  if (tokens.length > 0) {
    return tokens[0].index === 0;
  }
  const bare = label.match(BARE_RANGE);
  return !!bare && bare.index === 0 && !!bareHourRange(label);
}

/**
 * INGEST-2.23: whether a label with a time in it, alone in its row, reads as a note rather than a
 * block's name: it does not start with its time, and it starts with a bullet, a dash or the word
 * Note, holds a sentence (";", or a full stop after a word and before a capital, not an
 * abbreviation such as "p.m."), or is more than five words once its times are taken out
 * ("• Early pickup group: leaves at 12:30 PM", "Note: the printed sheet said 11:00 PM"). A block named
 * first ("Lunch 12:00-12:30", "Lunch 12:00 p.m. Dining Hall") stays a block. The desktop never
 * reads a line that does not start with a time as a block (extractEntities.js); a blank
 * whole-camp row named first is kept here, as before.
 */
export function readsAsNote(text) {
  const label = tidy(text).replace(LEADING_MARKS, "");
  if (!label || labelStartsWithBlock(label)) {
    return false;
  }
  const words = withoutTimes(label);
  if (BULLET.test(label) || NOTE_WORD.test(words) || SENTENCE.test(words)) {
    return true;
  }
  return words.split(/\s+/).filter(Boolean).length > 5;
}

// ---------- names in cells ----------

// Not activities: a time on its own, "Block 2", a bare number, dashes, "Open".
const NOT_A_NAME = [
  /^\d{1,2}[:.]\d{2}/,
  /^(block|period)\s*\d*$/i,
  /^\d+$/,
  /^[-–—.\s?x]*$/i,
  /^(open|free|tbd|tba|n\/a|none)$/i,
  // Passing time between blocks (desktop periodSpan.js PASSING_TIME).
  /^(change|changeover|change[\s-]over|transition|passing(\s+time)?)[\s.!:]*$/i
];

/**
 * What a cell names, and where, if it says: "Swim (Pool)" -> { name: "Swim", place: "Pool" },
 * "Art @ Art room" -> { name: "Art", place: "Art room" }. Times written in the cell are left out
 * of the name ("Lunch 12:00" is Lunch). Null for an empty cell or one that names nothing.
 */
// Emoji and the marks that join or style them (Greg, 2026-10-28, level-5 decision 1).
// ©, ® and ™ are marks in a name ("Lego™ Club"), emoji only drawn as one (with U+FE0F).
const EMOJI =
  /(?:[\u00A9\u00AE\u2122]\uFE0F|(?![\u00A9\u00AE\u2122])\p{Extended_Pictographic}|[\u{1F1E6}-\u{1F1FF}]|[\u{1F3FB}-\u{1F3FF}]|\uFE0F|\u200D|\u20E3)+/gu;

/**
 * INGEST-2.20: a name with emoji in it ("🏊 Swim") without them: { text, emoji } ("Swim", "🏊"),
 * emoji "" when it has none. A cell that is only emoji keeps them (nothing else names it).
 */
function withoutEmoji(value) {
  const text = tidy(value);
  const found = text.match(EMOJI);
  const rest = tidy(text.replace(EMOJI, " "));
  return found && /[\p{L}\p{N}]/u.test(rest)
    ? { text: rest, emoji: found.join("") }
    : { text, emoji: "" };
}

/**
 * INGEST-2.25: a cell's name without the times it carries. A cell timed line by line ("9:30-9:40
 * Change / 9:40-10:10 Swim Lessons / 10:10-10:40 Open Swim / 10:40-10:55 Change")
 * is "Swim Lessons - Open Swim": "Change" standing alone between its times is the
 * passing time between the parts, as the desktop reads it (extractEntities.js stripTimes, which
 * drops it wherever the cell has a time). Here only a "Change" with nothing but times, dashes and
 * spaces on either side goes, so "Change/Gear Up 10:00", "Change of Pace 2:00" and "Change Over
 * 9:00" (passing time, NOT_A_NAME) keep their words.
 */
function withoutCellTimes(text) {
  let marked = tidy(text);
  const tokens = timeTokens(marked);
  if (tokens.length === 0) {
    return withoutTimes(text);
  }
  for (const token of tokens) {
    marked = marked.replace(token[0], "\u2063");
  }
  const alone = /(^|\u2063)([\s\-–—]*)change(?=[\s\-–—]*(?:\u2063|$))/gi;
  marked = marked.replace(alone, "$1$2 ");
  return tidy(
    marked.replace(/\(?\s*\u2063\s*(?:(?:-|–|—|to)\s*\u2063?)?\s*\)?/g, " ")
  )
    .replace(/(?:\s[-–—])+\s/g, " - ")
    .replace(/^[\s\-–—:,]+|[\s\-–—:,]+$/g, "");
}

/**
 * INGEST-2.34: the weeks a cell's name ends with ("Water Slide Weeks 2, 4-5"), as numbers,
 * each once and in order, and the name without them; null when it names no weeks. Ranges and
 * lists are read as written ("5-7" is 5, 6 and 7).
 */
const WEEKS_NOTE =
  /^(.*?\S)[\s,(\-–]+weeks?\s+(\d+(?:\s*(?:-|–|to)\s*\d+)?(?:\s*(?:,|&|and)\s*(?:weeks?\s+)?\d+(?:\s*(?:-|–|to)\s*\d+)?)*)\s*\)?$/i;

function weeksNote(text) {
  const found = text.match(WEEKS_NOTE);
  if (!found) {
    return null;
  }
  const weeks = new Set();
  for (const part of found[2].split(/\s*(?:,|&|and)\s*/i)) {
    const [from, to] = part
      .replace(/^weeks?\s+/i, "")
      .split(/\s*(?:-|–|to)\s*/i)
      .map(Number);
    const last = to || from;
    // A range written backwards or far too long is no week list.
    if (!from || last < from || last - from > 52) {
      return null;
    }
    for (let n = from; n <= last; n++) {
      weeks.add(n);
    }
  }
  return { text: found[1], weeks: [...weeks].sort((a, b) => a - b) };
}

export function cellName(value) {
  const plain = withoutEmoji(value);
  let text = plain.text;
  let note = weeksNote(text);
  if (note) {
    text = note.text;
  }
  let place = null;
  let bracket = false;
  const at = text.match(/^(.+?)\s+@\s+(.+)$/);
  const inBrackets = text.match(/^(.+?)\s*\(([^()]+)\)\s*$/);
  if (at) {
    text = at[1];
    place = tidy(at[2]);
  } else if (inBrackets && !hasClockTime(inBrackets[2])) {
    text = inBrackets[1];
    place = tidy(inBrackets[2]);
    bracket = true;
  }
  let name = withoutCellTimes(text).replace(/^[\s\-–—:*]+|[\s\-–—:*]+$/g, "");
  // Weeks written before a place or times ("Swim Week 1 (Pool)", "Art Weeks 2-3 @ Barn").
  if (!note) {
    note = weeksNote(name);
    if (note) {
      name = note.text;
    }
  }
  if (name.length < 2 || NOT_A_NAME.some((pattern) => pattern.test(name))) {
    return null;
  }
  return {
    name,
    place: place || null,
    // Where the place came from: "Art (Barn)" (INGEST-2.21), and any emoji left off.
    bracket: bracket && !!place,
    emoji: plain.emoji,
    // INGEST-2.34: the weeks its cell names, or null.
    weeks: note ? note.weeks : null
  };
}

/**
 * Group names listed in one cell of a by-activity schedule: "Bunk 1, Bunk 2", "Bunk 1 / Bunk 2",
 * one per line, or "Bunk 1 & Bunk 2". Not on "and", which can be part of a group's name.
 */
export function listedNames(value) {
  return String(value === null || value === undefined ? "" : value)
    .split(/\s*(?:[,;/\n]|\s&\s|\s\+\s)\s*/i)
    .map((part) => tidy(part))
    .filter((part) => part.length > 0 && !NOT_A_NAME.some((p) => p.test(part)));
}

// ---------- divisions from group names ----------

/**
 * A division named in a group's title (desktop splitUnitAndGroup and splitDivisionWord):
 * "Juniors - Bunk 1" -> { division: "Juniors", group: "Bunk 1" }; "Yeladim 3" ->
 * { division: "Yeladim", group: "Yeladim 3" }. The separator needs a space on one side, so
 * "2-3A" stays one group. Returns { division: null, group } when the title names none.
 */
export function divisionInTitle(title) {
  const text = tidy(title);
  const split = text.match(/^(.+?)(?:\s+[-–—:]\s*|[-–—:]\s+)(.+)$/);
  if (split && split[1].length >= 2 && /\p{L}/u.test(split[1])) {
    return { division: tidy(split[1]), group: tidy(split[2]) };
  }
  // Numbered ("Yeladim 3") or lettered with one letter of its own outside A to Z ("ניצנים א",
  // INGEST-2.14; "Schedule A" stays one name, as before).
  const numbered = text.match(
    /^([\p{L}][\p{L}\s']*?)\s+(\d+[A-Za-z]?|(?![A-Za-z])\p{L})$/u
  );
  if (numbered && !/^(bunk|group|cabin|tent|team)$/i.test(tidy(numbered[1]))) {
    return { division: tidy(numbered[1]), group: text };
  }
  return { division: null, group: text };
}

// Columns that are never groups (desktop NON_GROUP_HEADERS).
const NOT_GROUP_HEADERS = new Set([
  "notes",
  "note",
  "staff",
  "total",
  "totals",
  "time",
  "times",
  "period",
  "periods",
  "location",
  "locations",
  "room",
  "tbd",
  "n/a",
  "day",
  "block",
  "blocks"
]);

export function isNotAGroupColumn(header) {
  // WEEK-2.6: "Day 3" is a day, never a group.
  return (
    NOT_GROUP_HEADERS.has(looseKey(header)) || dayNumberOf(header) !== null
  );
}
