// Keys whose standard word is not the key split into words, and those the same in the plural,
// as the server's picklist and CampLabels have them.
const STANDARD = { Seats: "Seat" };
const SAME_IN_PLURAL = new Set([
  "Availability",
  "GroupsAtOnce",
  "GroupsThatFit",
  "MinimumToRun",
  "TimesPerWeek"
]);

/** "TimeBlock" -> "Time block"; "Seats" -> "Seat". */
function standardWord(term) {
  if (STANDARD[term]) {
    return STANDARD[term];
  }
  const words = String(term || "").replace(/([a-z])([A-Z])/g, "$1 $2");
  return words.charAt(0) + words.slice(1).toLowerCase();
}

/**
 * The one English plural rule (CORE-1.35), as CampWordRules.pluralOf: "ies" after a consonant and
 * a small y, "es" after s, x, z, ch and sh, else "s". A word ending in a capital Y ("SKY", "CY")
 * takes a plain "s", as capitals stay as typed.
 */
function pluralOf(text) {
  if (/[^aeiou]y$/i.test(text) && !text.endsWith("Y")) {
    return `${text.slice(0, -1)}ies`;
  }
  if (/(s|x|z|ch|sh)$/i.test(text)) {
    return `${text}es`;
  }
  return `${text}s`;
}

// The words a name keeps small in the middle (scripts/wording-rule.js, SMALL_WORDS; terms.test.js pins them).
export const SMALL_WORDS = Object.freeze([
  "a",
  "an",
  "the",
  "and",
  "or",
  "of",
  "to",
  "for",
  "in",
  "on",
  "by"
]);

/** "Time block" -> "Time Block", "Minimum to run" -> "Minimum to Run": the rule for a heading or a button. */
function eachWordCapitalized(text) {
  const words = String(text).split(" ");
  return words
    .map((word, at) => {
      const middle = at > 0 && at < words.length - 1;
      return middle && SMALL_WORDS.includes(word)
        ? word
        : word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(" ");
}

/**
 * The camp's own words for model terms (decision 0006), for every Shoresh screen.
 * Built from the TermLabel list the server sends (CampLabels.all()).
 *
 * s('Group')   -> "Group" or the camp's "Bunk"     (headings, buttons, tabs, menu items)
 * p('Group')   -> "Groups" or "Bunks"
 *   Shoresh's own standard words keep the wording rule there (Greg, 2026-12-26: each word capitalized,
 *   "Time Blocks"); a camp's own typed word stays as typed. The rule is only for display.
 * sFirst / pFirst -> the start of a sentence or a line of data: the standard word as the server has it
 *   ("Time block", "Time blocks changed since it was saved"), a camp's word as typed
 * sIn / pIn    -> inside a sentence: model terms in lower case, camp labels exactly as typed
 * custom(term) -> whether the camp's own word stands for the term (typed, or followed, CORE-1.34)
 */
export function buildTerms(labels) {
  const byTerm = new Map((labels || []).map((row) => [row.term, row]));
  const own = (term) => {
    const row = byTerm.get(term);
    return row && row.isCustom ? row : null;
  };
  // CORE-1.36: an offering is said in the camp's Elective words ("Added 3 electives").
  const said = (term) => (term === "Offering" ? "Elective" : term);
  // CORE-1.34: a word the camp left standard follows the camp's word it belongs to.
  const followed = (term) => {
    if (own(term)) {
      return null;
    }
    if (term === "ElectiveSet" && own("Elective")) {
      const elective = own("Elective");
      return { singular: elective.singular, plural: elective.plural };
    }
    if ((term === "GroupsThatFit" || term === "GroupsAtOnce") && own("Group")) {
      const rest = term === "GroupsThatFit" ? "that fit" : "at once";
      const words = `${own("Group").plural} ${rest}`;
      // What Shoresh wrote after the camp's word keeps the wording rule on a heading or a button.
      const shownAs = `${own("Group").plural} ${eachWordCapitalized(rest)}`;
      return { singular: words, plural: words, shownAs };
    }
    return null;
  };
  const word = (asked, plural) => {
    const term = said(asked);
    const follows = followed(term);
    if (follows) {
      return plural ? follows.plural : follows.singular;
    }
    const row = byTerm.get(term);
    if (!row) {
      // Unknown until labels load: "TimeBlock" shows as "Time block" rather than nothing.
      const readable = standardWord(term);
      if (!plural) {
        return readable;
      }
      // As the server makes plurals: "Activity" -> "Activities", "Day" -> "Days".
      return SAME_IN_PLURAL.has(term) ? readable : pluralOf(readable);
    }
    return plural ? row.plural : row.singular;
  };
  const inSentence = (asked, plural) => {
    const term = said(asked);
    const text = word(term, plural);
    return own(term) || followed(term) ? text : text.toLowerCase();
  };
  const shown = (asked, plural) => {
    const term = said(asked);
    const text = word(term, plural);
    const follows = followed(term);
    if (follows && follows.shownAs) {
      return follows.shownAs;
    }
    return own(term) || follows ? text : eachWordCapitalized(text);
  };
  return {
    s: (term) => shown(term, false),
    p: (term) => shown(term, true),
    sFirst: (term) => word(term, false),
    pFirst: (term) => word(term, true),
    custom: (term) => Boolean(own(said(term)) || followed(said(term))),
    sIn: (term) => inSentence(term, false),
    pIn: (term) => inSentence(term, true)
  };
}

/**
 * Camp words no screen shows (word walk W1): left off Camp words, its worksheet and the AI's
 * read_camp_words (CampLabels.UNSHOWN). Their saved words stay.
 */
export const UNSHOWN_TERMS = Object.freeze([
  "Scheduler",
  "WeekException",
  "Preference",
  "Assignment",
  "DraftSchedule",
  "Placement",
  "Conflict",
  "Shortfall",
  "Lock",
  "Team",
  // Word walk W2: every screen says the camp's Elective word instead.
  "Offering"
]);

/**
 * The Elective set word where it would read the same as the Elective word beside it (a camp's
 * "Chugim" is followed by its sets, CORE-1.34): "Chug sets" ("Chug set" for one), so two rows
 * never read alike. Null when the two words already differ.
 */
export function setsBesideElectives(t, plural) {
  if (t.p("ElectiveSet") !== t.p("Elective")) {
    return null;
  }
  return `${t.s("Elective")} ${plural ? "sets" : "set"}`;
}

export const SHORT_DAYS = Object.freeze({
  Monday: "Mon",
  Tuesday: "Tue",
  Wednesday: "Wed",
  Thursday: "Thu",
  Friday: "Fri",
  Saturday: "Sat",
  Sunday: "Sun"
});

/** "a time block", "an Edah", "an hour", "a Unit": the article a word takes by its sound. */
export function article(word) {
  const vowelSound =
    /^(hour|honest|hono|heir)/i.test(word) ||
    (/^[aeiou]/i.test(word) &&
      !/^(uni|use|usu|uti|ure|one|once|eu|ewe)/i.test(word));
  return `${vowelSound ? "an" : "a"} ${word}`;
}

/**
 * Text compared by character code, never by locale: the same order in every browser and language
 * (the week engine's rule 1.1, INGEST-5.12).
 */
export function compareText(a, b) {
  const x = String(a == null ? "" : a);
  const y = String(b == null ? "" : b);
  if (x < y) {
    return -1;
  }
  return x > y ? 1 : 0;
}

/**
 * "Swim", "Swim and Archery", "Swim, Archery and Canoe": every list a sentence names, as the
 * desktop's joinEnglishList (runStateCopy.js); "" for none.
 */
export function listed(names) {
  return names.length < 3
    ? names.join(" and ")
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

export function capital(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");

/**
 * A short date, month first, on every screen (CORE-6.10): "2026-07-03" -> "Jul 3", never shifted
 * by a time zone; a moment in time -> the day it was where the person is. "" when it can't be read.
 */
export function shortDate(value) {
  const day = /^\d{4}-(\d{2})-(\d{2})$/.exec(String(value || ""));
  if (day) {
    const name = MONTHS[Number(day[1]) - 1];
    return name && Number(day[2]) ? `${name} ${Number(day[2])}` : "";
  }
  const date = new Date(value || NaN);
  return Number.isNaN(date.getTime())
    ? ""
    : `${MONTHS[date.getMonth()]} ${date.getDate()}`;
}

/**
 * A date with its year, as downloads write it: "2027-06-28" -> "Jun 28, 2027" (word walk
 * 2026-11-12: never the database's form). Anything else as it is.
 */
export function fullDate(value) {
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ""));
  const name = day && MONTHS[Number(day[2]) - 1];
  return name && Number(day[3])
    ? `${name} ${Number(day[3])}, ${day[1]}`
    : (value ?? "");
}

/**
 * The plural Camp words guesses for a camp's own word (wiki decision 56, camp-words-b): the
 * standard word's own plural when the word is the standard one ("Times per week"), else the
 * English rule the server uses for the standard words ("Activity" -> "Activities"), with "es"
 * after s, x, z, ch and sh ("Chug" -> "Chugs", "Lunch" -> "Lunches"). The desktop has no camp
 * words, so no rule of its own. Only a guess: the director types over it (Chug -> Chugim).
 */
export function guessPlural(word, standardSingular, standardPlural) {
  const text = (word || "").trim();
  if (!text) {
    return "";
  }
  if (
    standardSingular &&
    standardPlural &&
    text.toLowerCase() === standardSingular.toLowerCase()
  ) {
    // The standard word, perhaps in other capitals: its own plural, starting as the word does.
    return text.charAt(0) + standardPlural.slice(1);
  }
  if (
    standardSingular &&
    standardPlural &&
    standardSingular.toLowerCase() === standardPlural.toLowerCase()
  ) {
    // The standard word is the same in the plural, so the camp's word is too.
    return text;
  }
  return pluralOf(text);
}

/**
 * The elective seats screen's name: "Elective Seats", or the camp's "Chug spots" (word walk W1),
 * the camp's Seat word in its plural after the Elective word, each as the wording rule or the camp has it.
 */
export function electiveSeatsTitle(t) {
  return `${t.s("Elective")} ${t.p("Seats")}`;
}

/** A count with its unit, in the camp's words: "1 spot", "3 spots", "2 Edot". */
export function countOf(t, n, term) {
  return `${n} ${n === 1 ? t.sIn(term) : t.pIn(term)}`;
}

/**
 * A location's area of camp (ADR 0031 piece C) as the screens say it: "area", or "area of camp"
 * in a camp whose word for a location or a location type is Area, so two ideas never share a
 * word.
 */
export function areaWord(t) {
  const taken = ["Location", "LocationType"].some((term) =>
    ["area", "areas"].includes(
      // Capitals, spaces and punctuation aside, as a list's headings are matched.
      String(t.s(term) || "")
        .toLowerCase()
        .replace(/[^a-z]/g, "")
    )
  );
  return taken ? "area of camp" : "area";
}
