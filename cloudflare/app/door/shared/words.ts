/**
 * The camp's words as CampLabels.all() answers them: each of Shoresh's terms, the standard word and
 * the camp's own. The rules are CampLabels and CampWordRules (Apex), again.
 */
import type { CampWeek } from "../../../../screens/records/records.ts";

/** CampLabel__c.ModelTerm__c's own list, in its order. */
export const TERMS: readonly (readonly [term: string, word: string])[] = [
  ["Scheduler", "Scheduler"],
  ["Camper", "Camper"],
  ["Season", "Season"],
  ["Week", "Week"],
  ["WeekException", "Week exception"],
  ["RainyDay", "Rainy day"],
  ["RainPlan", "Rain plan"],
  ["Program", "Program"],
  ["Division", "Division"],
  ["Group", "Group"],
  ["Availability", "Availability"],
  ["TimeBlock", "Time block"],
  ["DraftSchedule", "Draft schedule"],
  ["Version", "Version"],
  ["PublishedSchedule", "Published schedule"],
  ["Activity", "Activity"],
  ["Location", "Location"],
  ["LocationType", "Location type"],
  ["StaffMember", "Staff member"],
  ["Placement", "Placement"],
  ["Length", "Length"],
  ["TimesPerWeek", "Times per week"],
  ["Lock", "Lock"],
  ["Elective", "Elective"],
  ["ElectiveSet", "Elective set"],
  ["Offering", "Offering"],
  ["Preference", "Preference"],
  ["LinkedChoice", "Linked choice"],
  ["Assignment", "Assignment"],
  ["FixedActivity", "Fixed activity"],
  ["RecurringActivity", "Recurring activity"],
  ["SpecialEvent", "Special event"],
  ["Station", "Station"],
  ["Team", "Team"],
  ["SpecialDay", "Special day"],
  ["Trip", "Trip"],
  ["GroupsThatFit", "Groups that fit"],
  ["GroupsAtOnce", "Groups at once"],
  ["Seats", "Seat"],
  ["MinimumToRun", "Minimum to run"],
  ["Conflict", "Conflict"],
  ["Shortfall", "Shortfall"]
];

const SAME_IN_PLURAL = new Set([
  "Availability",
  "Groups at once",
  "Groups that fit",
  "Minimum to run",
  "Times per week"
]);

function pluralOf(word: string): string {
  const lower = word.toLowerCase();
  if (SAME_IN_PLURAL.has(word)) {
    return word;
  }
  if (lower.endsWith("y") && !/[aeiou]y$/.test(lower)) {
    return `${word.slice(0, -1)}ies`;
  }
  return /(?:s|x|z|ch|sh)$/.test(lower) ? `${word}es` : `${word}s`;
}

interface Label {
  readonly singular: string;
  readonly plural: string;
}

type Worded = Pick<CampWeek, "campWords">;

/** One term as CampLabels.TermLabel says it. */
interface TermLabel extends Label {
  readonly term: string;
  readonly modelSingular: string;
  readonly modelPlural: string;
  readonly isCustom: boolean;
  readonly labelId: string | null;
}

export function labelsOf(camp: Worded): TermLabel[] {
  const own = new Map<string, Label>(
    camp.campWords.map((word) => [word.term, word])
  );
  const followed = (term: string): Label | undefined => {
    if (term === "ElectiveSet") {
      return own.get("Elective");
    }
    const group = own.get("Group");
    if ((term === "GroupsThatFit" || term === "GroupsAtOnce") && group) {
      const words = `${group.plural} ${term === "GroupsThatFit" ? "that fit" : "at once"}`;
      return { singular: words, plural: words };
    }
    return undefined;
  };
  return TERMS.map(([term, word]) => {
    const model = { singular: word, plural: pluralOf(word) };
    const custom = own.get(term);
    const words = custom ?? followed(term) ?? model;
    return {
      term,
      modelSingular: model.singular,
      modelPlural: model.plural,
      singular: words.singular,
      plural: words.plural,
      isCustom: custom !== undefined,
      labelId: custom === undefined ? null : `label-${term}`
    };
  });
}

/** The camp's words in the ways a sentence uses them, as `c/terms` gives them (setup/words.ts). */
export interface Words {
  readonly s: (term: string) => string;
  readonly p: (term: string) => string;
  readonly sIn: (term: string) => string;
  readonly pIn: (term: string) => string;
  /** `sIn` with its article: "a time block", "an activity". */
  readonly aIn: (term: string) => string;
}

/** CampWordRules.withArticle. */
function withArticle(word: string): string {
  const isVowelSound =
    /^(?:hour|honest|hono|heir)/i.test(word) ||
    (/^[aeiou]/i.test(word) &&
      !/^(?:uni|use|usu|uti|ure|one|once|eu|ewe)/i.test(word));
  return `${isVowelSound ? "an" : "a"} ${word}`;
}

/** A standard word is in lower case inside a sentence; the camp's own is always as it wrote it. */
export function setupWordsOf(campWords: CampWeek["campWords"]): Words {
  const said = new Map(
    labelsOf({ campWords }).map((label) => [label.term, label])
  );
  const word = (term: string, of: keyof Label, inside: boolean): string => {
    const label = said.get(term);
    const isOwn = label?.singular !== label?.modelSingular || label?.isCustom;
    const text = label?.[of] ?? term;
    return inside && isOwn !== true ? text.toLowerCase() : text;
  };
  return {
    s: (term) => word(term, "singular", false),
    p: (term) => word(term, "plural", false),
    sIn: (term) => word(term, "singular", true),
    pIn: (term) => word(term, "plural", true),
    aIn: (term) => withArticle(word(term, "singular", true))
  };
}

/** "Week 1, Week 2 and Week 3". */
export const andList = (parts: readonly string[]): string =>
  parts.length < 2
    ? parts.join("")
    : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1) ?? ""}`;

/** A term in the middle of a sentence. */
export const inSentence = (camp: Worded, term: string): string =>
  setupWordsOf(camp.campWords).sIn(term);
