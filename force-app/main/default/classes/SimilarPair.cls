/**
 * A question about two similar names, "similar|<kind>|<fold>|<fold>|<name>|<name>" (c/learned
 * kinds.js similar, c/patterns keyParts): whether either name is one of the camp's. LearnedChoices
 * uses it to offer what the screen offers (MEMO-4.4).
 */
public with sharing class SimilarPair {
  /** Whether the question is about two similar names. */
  public static Boolean isSimilar(String question) {
    return !String.isBlank(question) &&
      'similar'.equals(question.substringBefore('|'));
  }

  /**
   * Whether either of the pair's names is among the camp's names, given in their loose form
   * (SetupNames.loose). The names are the file's own, else the folds (kinds.js: p[4] || p[2],
   * p[5] || p[3]).
   */
  public static Boolean hasCampName(String question, Set<String> campNames) {
    if (!isSimilar(question)) {
      return false;
    }
    List<String> parts = keyParts(question);
    for (
      String name : new List<String>{ pick(parts, 4, 2), pick(parts, 5, 3) }
    ) {
      // A blank name is no name (SetupNames never holds one), as the screen's `if (camp)`.
      String loose = SetupNames.loose(name);
      if (loose != '' && campNames.contains(loose)) {
        return true;
      }
    }
    return false;
  }

  // The part at first unless it is missing or empty, else the one at second (JavaScript's ||).
  private static String pick(
    List<String> parts,
    Integer first,
    Integer second
  ) {
    String one = first < parts.size() ? parts[first] : null;
    if (String.isNotEmpty(one)) {
      return one;
    }
    return second < parts.size() ? parts[second] : null;
  }

  /** A key's parts (c/patterns keyParts): a "\" takes the character after it as itself. */
  private static List<String> keyParts(String key) {
    List<String> parts = new List<String>();
    String part = '';
    Integer i = 0;
    while (i < key.length()) {
      String c = key.substring(i, i + 1);
      if (c == '\\' && i + 1 < key.length()) {
        i++;
        part += key.substring(i, i + 1);
      } else if (c == '|') {
        parts.add(part);
        part = '';
      } else {
        part += c;
      }
      i++;
    }
    parts.add(part);
    return parts;
  }
}
