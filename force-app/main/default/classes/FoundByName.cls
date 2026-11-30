/**
 * The one way Shoresh finds a record a person, an AI or another system names (docs/protocol/api.md
 * API-1.25; architecture review 2026-11-30, #2). Its rule, everywhere a name is looked up:
 * - the ones spelled exactly as asked win;
 * - with none spelled so, the ones that read the same (fold: capitals, spaces and punctuation
 *   aside, "&" and "+" as "and");
 * - one found is the one; two or more are asked about naming each of them, never one picked
 *   (sameNameSaid); none is "no such", naming the ones there are (noneSaid).
 * Callers hand it only the records of the right camp and season (what the name is looked for
 * among is theirs to choose); seasons, whose names are their camp's own, are found by
 * SeasonNames.found. The connector's twin is connect/common.js foundByName; both pass
 * ShoreshRuleExamples.json's foundByName.
 */
public with sharing class FoundByName {
  /**
   * A name as camps type it (API-1.25): lower case, punctuation and spacing aside, "&" and "+" read
   * as "and". The import's foldName and the connector's foldName are the same rule; all three pass
   * ShoreshRuleExamples.json's foldedNames (RuleExamplesTest).
   */
  public static String fold(String name) {
    return name == null
      ? ''
      : name.toLowerCase()
          .replace('&', ' and ')
          .replace('+', ' and ')
          .replaceAll('[^\\p{L}\\p{N}]+', '');
  }

  /**
   * Where in names name is spelled exactly; with none, where it reads the same; or none (always,
   * for a blank name).
   */
  public static List<Integer> called(List<String> names, String name) {
    List<Integer> exact = new List<Integer>();
    List<Integer> alike = new List<Integer>();
    if (String.isBlank(name)) {
      return exact;
    }
    String folded = fold(name);
    for (Integer i = 0; i < names.size(); i++) {
      if (name.equals(names[i])) {
        exact.add(i);
      }
      if (String.isNotBlank(folded) && fold(names[i]) == folded) {
        alike.add(i);
      }
    }
    return exact.isEmpty() ? alike : exact;
  }

  /** The names at these places (as called gives them). */
  public static List<String> namesAt(List<String> names, List<Integer> at) {
    List<String> result = new List<String>();
    for (Integer i : at) {
      result.add(names[i]);
    }
    return result;
  }

  /** The names found (called), each once; a Set, so capitals count as in the exact spelling. */
  public static Set<String> namesFound(List<String> names, String name) {
    Set<String> found = new Set<String>();
    for (Integer i : called(names, name)) {
      found.add(names[i]);
    }
    return found;
  }

  /** The rows (by their Name) spelled exactly as name; with none, the ones that read the same. */
  public static List<SObject> called(List<SObject> rows, String name) {
    // Of the rows' own type, so a caller may cast it (List<Season__c>).
    List<SObject> result = rows.clone();
    result.clear();
    for (Integer i : called(namesOf(rows), name)) {
      result.add(rows[i]);
    }
    return result;
  }

  /**
   * Where the one name found is, or -1 when none is; two or more found are refused naming each
   * (things: what they are, plural, in the camp's words, CORE-1.0).
   */
  public static Integer at(List<String> names, String name, String things) {
    List<Integer> found = called(names, name);
    if (found.size() > 1) {
      throw new ShoreshException(sameNameSaid(namesAt(names, found), things));
    }
    return found.isEmpty() ? -1 : found[0];
  }

  /** The one row found, or null when none is; two or more found are refused naming each. */
  public static SObject oneOrNone(
    List<SObject> rows,
    String name,
    String things
  ) {
    Integer i = at(namesOf(rows), name, things);
    return i < 0 ? null : rows[i];
  }

  /**
   * The one row found, or refused: two or more naming each, none naming the ones there are; in
   * the camp words for term of the season this request found (CORE-1.0), read only when refusing.
   */
  public static SObject one(List<SObject> rows, String name, String term) {
    List<SObject> found = called(rows, name);
    if (found.size() == 1) {
      return found[0];
    }
    CampLabels words = wordsOfSeasonFound();
    if (!found.isEmpty()) {
      throw new ShoreshException(
        sameNameSaid(found, words.pluralInSentence(term))
      );
    }
    throw new ShoreshException(
      noneSaid(
        new List<String>{
          words.singularInSentence(term),
          words.pluralInSentence(term)
        },
        name,
        rows
      )
    );
  }

  /** The camp words of the season this request found (CORE-1.0), or the model's terms. */
  private static CampLabels wordsOfSeasonFound() {
    return OutgoingRows.used == null
      ? CampLabels.modelTermsOnly()
      : IncomingSeason.labelsOf(OutgoingRows.used.Id);
  }

  private static List<String> namesOf(List<SObject> rows) {
    List<String> names = new List<String>();
    for (SObject row : rows) {
      names.add((String) row.get('Name'));
    }
    return names;
  }

  /**
   * 'There is no program called "X" that you can see. The programs are …' (kinds: the kind,
   * singular then plural).
   */
  public static String noneSaid(
    List<String> kinds,
    String name,
    List<SObject> rows
  ) {
    return 'There is no ' +
      kinds[0] +
      ' called "' +
      name.left(80) +
      '" that you can see. ' +
      AgentWeeks.namesSaid(kinds[1], namesOf(rows));
  }

  /**
   * Two or more setup rows found for a name (programs: each one's program, blank for none): in
   * different programs, asked which program; otherwise each row named. words: the kind, singular
   * then plural, then the camp's Program word, then the name asked.
   */
  public static String manySaid(
    List<SObject> found,
    List<String> programs,
    List<String> words
  ) {
    Set<String> apart = new Set<String>(programs);
    if (apart.contains('') || apart.size() < found.size()) {
      return sameNameSaid(found, words[1]);
    }
    return 'More than one ' +
      words[0] +
      ' is called "' +
      words[3].left(80) +
      '". Say which ' +
      words[2] +
      ' (program): ' +
      String.join(programs, ', ') +
      '.';
  }

  /** sameNameSaid for rows, by their names. */
  public static String sameNameSaid(List<SObject> rows, String things) {
    return sameNameSaid(namesOf(rows), things);
  }

  /**
   * The question two or more found for one name ask: '"Teens" and "teens" are both programs with
   * that name, …' (each name, quoted), or 'There are 2 programs called "Teens", …' when they are
   * spelled alike.
   */
  public static String sameNameSaid(List<String> names, String things) {
    List<String> quoted = new List<String>();
    for (String name : names) {
      quoted.add('"' + name + '"');
    }
    String unsure = ', so Shoresh can\'t tell which you mean. Nothing was changed.';
    if (new Set<String>(quoted).size() == 1) {
      return 'There are ' +
        quoted.size() +
        ' ' +
        things +
        ' called ' +
        quoted[0] +
        unsure;
    }
    String last = quoted.remove(quoted.size() - 1);
    return String.join(quoted, ', ') +
      ' and ' +
      last +
      (quoted.size() == 1 ? ' are both ' : ' are all ') +
      things +
      ' with that name' +
      unsure;
  }
}
