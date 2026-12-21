/**
 * The answers "What Shoresh has learned" may give a remembered question when it is changed there
 * (repo ADR 0021). A question's family is the start of its key (ADR 0006 §19-21): only families
 * whose answers are fixed words can be changed on that screen; those answered with a name (a
 * program, a division, a column) or a value (what was guessed, what was deleted) can only be
 * forgotten, so the next import asks again. Mirrors c/learned kinds.js, which shows them.
 */
public with sharing class LearnedChoices {
  private static final Set<String> KEEP_OR_CHANGE = new Set<String>{
    'keep',
    'change'
  };
  private static final Map<String, Set<String>> BY_FAMILY = new Map<String, Set<String>>{
    'kind' => new Set<String>{ 'fixed', 'recurring', 'activity' },
    'similar' => new Set<String>{ 'a', 'b', 'different' },
    'ampm' => new Set<String>{ 'morning', 'evening' },
    'tueThu' => new Set<String>{ 'Tuesday', 'Thursday' },
    'dash' => new Set<String>{ 'range', 'list' },
    'programDay' => new Set<String>{ 'add', 'drop' },
    'list' => new Set<String>{ 'one', 'several' }
  };

  /** Whether one of a similar pair's two names is the camp's (MEMO-4.4). */
  public enum PairNames {
    NEITHER,
    ONE_IS_CAMPS
  }

  /**
   * The answers a question may be changed to, or null when it can only be forgotten. A time
   * block's change is not offered: whether "change" was a choice depended on that file. A pair of
   * similar names with one the camp's is offered what the screen offers (c/learned kinds.js
   * similar): the "same" it has now (its "a", else "b", capitals counting) and "different". The
   * camp's names are the season's (SetupNames), read only for such a pair; the season is the one
   * the person has open (none: no names).
   */
  public static Set<String> allowed(
    String question,
    String current,
    Id seasonId
  ) {
    return allowed(question, current, namesOf(question, seasonId));
  }

  /** The same, told whether one of the pair's names is the camp's. */
  public static Set<String> allowed(
    String question,
    String current,
    PairNames names
  ) {
    String family = String.isBlank(question)
      ? ''
      : question.substringBefore('|');
    if (family == 'change') {
      return question.startsWith('change|block|') ? null : KEEP_OR_CHANGE;
    }
    if (family == 'similar' && names == PairNames.ONE_IS_CAMPS) {
      return new Set<String>{ 'a'.equals(current) ? 'a' : 'b', 'different' };
    }
    return BY_FAMILY.get(family);
  }

  /** ONE_IS_CAMPS when the question is a similar pair and one of its names is the season's. */
  public static PairNames namesOf(String question, Id seasonId) {
    if (!SimilarPair.isSimilar(question)) {
      return PairNames.NEITHER;
    }
    return namesOf(question, SetupNames.loose(seasonId));
  }

  /** The same with the season's names already read, in their loose form (SetupNames.loose). */
  public static PairNames namesOf(String question, Set<String> campNames) {
    return SimilarPair.hasCampName(question, campNames)
      ? PairNames.ONE_IS_CAMPS
      : PairNames.NEITHER;
  }
}
