/**
 * A list of names folded once (FoundByName.fold), for many lookups in it, by FoundByName's rule:
 * the places spelled exactly as asked; with none, the places that read the same; or none.
 * FoundByName.called is this for one lookup; an incoming batch keeps one for all its rows.
 */
public with sharing class FoldedNames {
  private List<String> names;
  private List<String> folds = new List<String>();

  public FoldedNames(List<String> names) {
    this.names = names;
    for (String each : names) {
      folds.add(FoundByName.fold(each));
    }
  }

  /** Where name is spelled exactly; with none, where it reads the same; or none. */
  public List<Integer> called(String name) {
    List<Integer> exact = new List<Integer>();
    List<Integer> alike = new List<Integer>();
    if (String.isBlank(name)) {
      return exact;
    }
    String folded = FoundByName.fold(name);
    for (Integer i = 0; i < names.size(); i++) {
      if (name.equals(names[i])) {
        exact.add(i);
      }
      if (String.isNotBlank(folded) && folds[i] == folded) {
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
    for (Integer i : FoundByName.called(names, name)) {
      found.add(names[i]);
    }
    return found;
  }
}
