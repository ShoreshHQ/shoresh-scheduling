/**
 * The camp's words as CampLabels.all() answers them: each of Shoresh's terms, the standard word and
 * the camp's own. The rules are CampLabels and CampWordRules (Apex), again.
 */
import type { CampWeek } from "../../../screens/records/records.ts";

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

export function labelsOf(camp: CampWeek): Readonly<Record<string, unknown>>[] {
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

/** A term in the middle of a sentence: the camp's own word as it wrote it, a standard one in lower case. */
export function inSentence(camp: CampWeek, term: string): string {
  const own = camp.campWords.find((word) => word.term === term)?.singular;
  const standard = TERMS.find(([one]) => one === term)?.[1] ?? term;
  return own ?? standard.toLowerCase();
}
